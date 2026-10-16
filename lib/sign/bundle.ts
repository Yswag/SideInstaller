// Signing a whole bundle: rewrite the identifier, drop in the profile, seal the resources, sign the
// executable, and do the nested bundles first so the outer envelope covers their final bytes.
//
// The order is forced by what seals what:
//
//   1. nested bundles, because their files change and the outer envelope lists them;
//   2. `Info.plist`, because slot 1 hashes it;
//   3. `embedded.mobileprovision`;
//   4. `_CodeSignature/CodeResources`, which hashes everything above and is itself hashed into
//      slot 3;
//   5. the executable last, because signing it writes the CodeDirectory that references all of it.
import { Bytes } from "../util/bytes"
import { asDict, parsePlist, str, writeXml, type PlistDict } from "../util/plist"
import { attachSignature, codeSignatureOffset } from "./attach"
import { MachO } from "./macho"
import { buildCodeResources, type ResourceEntry } from "./coderesources"
import { buildCmsSignature } from "./cms"
import { buildDesignatedRequirement } from "./requirements"
import type { RsaPrivateKey } from "./rsa"
import { buildSignatureBlobs, EXEC_SEG_FLAGS_EXECUTABLE } from "./writer"
import {
  entitlementsFor, nestedBundleIdentifier, type ProvisioningProfile,
} from "./provisioning"

/** A directory that is itself a signable bundle. */
const BUNDLE_EXTENSIONS = [".app", ".appex", ".framework", ".bundle", ".xpc"]

export class BundleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BundleError"
  }
}

function fs(): any {
  const manager: any = (globalThis as any).FileManager
  if (manager === undefined) throw new BundleError("this build has no FileManager")
  return manager
}

/** Reads a file as bytes. The runtime's byte reader returns an ArrayBuffer despite its types. */
export function readBytes(path: string): Bytes {
  const raw = fs().readAsBytesSync(path)
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer)
}

/** Writes bytes. Sync on purpose: an unawaited async write is dropped when the script ends. */
export function writeBytes(path: string, bytes: Bytes): void {
  fs().writeAsBytesSync(path, bytes)
}

export function readPlistFile(path: string): PlistDict {
  return asDict(parsePlist(readBytes(path)))
}

/**
 * Sets `CFBundleIdentifier`, leaving every other key as it was.
 *
 * The dictionary is copied rather than mutated: rewriting a parsed `Info.plist` should not have a
 * side effect on the value the caller still holds.
 */
export function rewriteBundleIdentifier(info: PlistDict, identifier: string): PlistDict {
  const current = str(info, "CFBundleIdentifier")
  if (current === undefined) {
    throw new BundleError("this Info.plist has no CFBundleIdentifier to rewrite")
  }
  return { ...info, CFBundleIdentifier: identifier }
}

/** Whether a directory name is a bundle this signer should descend into. */
export function isBundleDirectory(name: string): boolean {
  return BUNDLE_EXTENSIONS.some(extension => name.endsWith(extension))
}

export interface BundleLayout {
  /** The executable, named by `CFBundleExecutable`. */
  executableName: string
  /** Resource files, relative paths, excluding the executable, `_CodeSignature`, and nested bundles. */
  resources: ResourceEntry[]
  /** Nested bundle directories, relative paths. Signed first, and NOT listed in the envelope. */
  nested: string[]
}

/**
 * Gathers a bundle's resource files and nested bundle directories.
 *
 * Separate from `inspectBundle` because the caller has to be able to gather *after* writing the
 * new `Info.plist` and the profile: an envelope built from a snapshot taken earlier would seal the
 * old bytes and omit the profile, and a device reports that as "a sealed resource is missing or
 * invalid".
 *
 * Nested bundle directories are returned separately and deliberately left OUT of `resources`: the
 * envelope lists a nested bundle as one entry rather than by recursing into it, and the exact shape
 * of that entry could not be measured from the artifacts available here. Listing the files inside
 * instead would be a guess, and a wrong guess about what is sealed is worse than a documented
 * omission.
 */
export function collectResources(bundlePath: string, executableName: string): {
  resources: ResourceEntry[]
  nested: string[]
} {
  const manager = fs()
  const resources: ResourceEntry[] = []
  const nested: string[] = []

  const walk = (relative: string) => {
    const absolute = relative === "" ? bundlePath : `${bundlePath}/${relative}`
    // Sorted so the walk does not depend on the order the file system happens to report.
    const names = (manager.readDirectorySync(absolute) as string[]).slice().sort()
    for (const name of names) {
      if (name === "." || name === "..") continue
      if (name === "_CodeSignature" || name === "CodeResources") continue
      const childRelative = relative === "" ? name : `${relative}/${name}`
      if (manager.isDirectorySync(`${bundlePath}/${childRelative}`)) {
        if (isBundleDirectory(name)) nested.push(childRelative)
        else walk(childRelative)
        continue
      }
      if (childRelative === executableName) continue // sealed by the CodeDirectory, not here
      resources.push({ path: childRelative, bytes: readBytes(`${bundlePath}/${childRelative}`) })
    }
  }
  walk("")

  resources.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  nested.sort()
  return { resources, nested }
}

/** What a bundle contains right now: the executable name plus everything `collectResources` finds. */
export function inspectBundle(bundlePath: string): BundleLayout {
  const info = readPlistFile(`${bundlePath}/Info.plist`)
  const executableName = str(info, "CFBundleExecutable")
  if (executableName === undefined) {
    throw new BundleError(`${bundlePath}/Info.plist has no CFBundleExecutable`)
  }
  return { executableName, ...collectResources(bundlePath, executableName) }
}

export interface SignBundleOptions {
  /** Profile to sign this bundle with. */
  profile: ProvisioningProfile
  /** The signer's certificate, DER. */
  certificate: Bytes
  chain?: Bytes[]
  privateKey: RsaPrivateKey
  /** The identifier to give this bundle. */
  identifier: string
  /** Fixed in tests so the output is reproducible. */
  signingTime?: Date
  /**
   * The profile a nested bundle should be signed with. Defaults to the same profile, which is only
   * right when that profile's identifier is a wildcard.
   */
  profileForNested?: (bundleIdentifier: string) => ProvisioningProfile
  /** Called after each bundle is signed, for progress. */
  onBundle?: (path: string, identifier: string) => void
}

export interface SignedBundle {
  path: string
  identifier: string
  /** The identifier this bundle had before, so nested ones can be re-derived. */
  originalIdentifier: string
  cdhash: string
  nested: SignedBundle[]
}

/**
 * Signs a bundle in place.
 *
 * `originalHostIdentifier` and `originalIdentifier` let a nested bundle work out what its new
 * identifier should be, since a plugin's identifier is derived from its host's rather than chosen.
 */
export function signBundle(
  bundlePath: string,
  options: SignBundleOptions,
  originalHostIdentifier?: string,
  originalIdentifier?: string,
): SignedBundle {
  // The executable name and the nested bundles come from the Info.plist as it is now; the
  // resource list is gathered AFTER the writes below, because the envelope has to seal the bytes
  // that will actually be in the bundle.
  const infoBefore = readPlistFile(`${bundlePath}/Info.plist`)
  const executableName = str(infoBefore, "CFBundleExecutable")
  if (executableName === undefined) {
    throw new BundleError(`${bundlePath}/Info.plist has no CFBundleExecutable`)
  }
  const wasIdentifier = str(infoBefore, "CFBundleIdentifier")
  if (wasIdentifier === undefined) {
    throw new BundleError(`${bundlePath}/Info.plist has no CFBundleIdentifier`)
  }
  const nestedBefore = collectResources(bundlePath, executableName).nested

  const identifier = originalHostIdentifier !== undefined && originalIdentifier !== undefined
    ? nestedBundleIdentifier(options.identifier, originalHostIdentifier, originalIdentifier)
    : options.identifier

  // 1. nested bundles first, so the outer envelope sees their final bytes.
  const nested: SignedBundle[] = nestedBefore.map(relative =>
    signBundle(`${bundlePath}/${relative}`, options, identifier, wasIdentifier))

  // 2. Info.plist, because slot 1 hashes it.
  const infoAfter = rewriteBundleIdentifier(infoBefore, identifier)
  const infoBytes = new TextEncoder().encode(writeXml(infoAfter))
  writeBytes(`${bundlePath}/Info.plist`, infoBytes)

  // 3. the profile the entitlements come from.
  writeBytes(`${bundlePath}/embedded.mobileprovision`, options.profile.raw)

  // 4. the resource envelope, gathered now that the bundle is in its final shape.
  const layout = collectResources(bundlePath, executableName)
  const envelope = buildCodeResources(layout.resources)
  const envelopeBytes = new TextEncoder().encode(writeXml(envelope.envelope))
  const codeSignatureDir = `${bundlePath}/_CodeSignature`
  if (!fs().existsSync(codeSignatureDir)) fs().createDirectorySync(codeSignatureDir, true)
  writeBytes(`${codeSignatureDir}/CodeResources`, envelopeBytes)

  // 5. the executable, last.
  const executablePath = `${bundlePath}/${executableName}`
  const entitlements = entitlementsFor(options.profile, identifier)
  const signed = signExecutable(executablePath, {
    entitlements,
    infoPlist: infoBytes,
    codeResources: envelopeBytes,
    certificate: options.certificate,
    chain: options.chain,
    privateKey: options.privateKey,
    identifier,
    ...(options.signingTime !== undefined ? { signingTime: options.signingTime } : {}),
  })

  options.onBundle?.(bundlePath, identifier)

  return {
    path: bundlePath,
    identifier,
    originalIdentifier: wasIdentifier,
    cdhash: signed.cdhash,
    nested,
  }
}

export interface SignExecutableOptions {
  /** What the app is allowed to do, normally taken from the profile. */
  entitlements: PlistDict
  /** `Info.plist`, for slot 1. */
  infoPlist: Bytes
  /** `_CodeSignature/CodeResources`, for slot 3. */
  codeResources: Bytes
  certificate: Bytes
  chain?: Bytes[]
  privateKey: RsaPrivateKey
  identifier: string
  signingTime?: Date
}

/**
 * Signs one Mach-O in place: requirements, entitlements, the resource envelope, a CMS over the
 * primary CodeDirectory, and the signature appended to the file.
 *
 * The blobs are built twice on purpose. The CMS signs the primary CodeDirectory, and the
 * CodeDirectory does not depend on the CMS — a CMS is a sibling blob in the superblob — so the
 * first build produces the CodeDirectory, the CMS is made over it, and the second build emits the
 * superblob with the CMS in place. Both builds must be given identical inputs, so they are made
 * from one options object here.
 */
export function signExecutable(path: string, options: SignExecutableOptions): { cdhash: string } {
  const file = readBytes(path)
  const macho = MachO.parse(file)

  const text = macho.segments.find(segment => segment.name === "__TEXT")
  if (text === undefined) throw new BundleError("this Mach-O has no __TEXT segment")

  // Where the signature will go, which is what `codeLimit` must be.
  const location = codeSignatureOffset(macho)
  if (!location.exists) {
    throw new BundleError(
      `${path} has no LC_CODE_SIGNATURE to replace; adding one needs a new load command, which ` +
      `this does not do`,
    )
  }
  const codeLimit = location.offset

  const requirement = buildDesignatedRequirement({ identifier: options.identifier })

  const blobsFor = (cms: Bytes | null) => buildSignatureBlobs({
    identifier: options.identifier,
    entitlements: options.entitlements,
    requirements: requirement,
    codeLimit,
    executableSegment: {
      base: text.fileOffset,
      limit: text.fileSize,
      flags: EXEC_SEG_FLAGS_EXECUTABLE,
    },
    cms,
    flags: 0,
    file,
    infoPlist: options.infoPlist,
    codeResources: options.codeResources,
  })

  const provisional = blobsFor(null)
  const cms = buildCmsSignature({
    content: provisional.primaryCodeDirectory,
    certificate: options.certificate,
    ...(options.chain !== undefined ? { chain: options.chain } : {}),
    privateKey: options.privateKey,
    ...(options.signingTime !== undefined ? { signingTime: options.signingTime } : {}),
  })
  const blobs = blobsFor(cms.cms)

  const attached = attachSignature({ file, signature: blobs.superblob })
  if (attached.codeLimit !== codeLimit) {
    throw new BundleError(
      `the signature landed at ${attached.codeLimit} but the CodeDirectory hashed ${codeLimit}; ` +
      `the file would not verify`,
    )
  }

  writeBytes(path, attached.file)
  return { cdhash: blobs.cdhashSHA1 }
}
