// The detached CMS signature that goes in slot 0x10000.
//
// RFC 5652 SignedData, and the content it signs is the primary CodeDirectory blob. Four details
// decide whether a verifier accepts it:
//
//   - the inner content type is `id-data` (1.2.840.113549.1.7.1) and there is NO eContent: the
//     signature is detached, with the CodeDirectory supplied separately;
//   - `signedAttrs` is SIGNED in its `SET OF` form (tag 0x31) but STORED with the implicit
//     `[0]` tag (0xA0). Signing the stored form is the classic mistake and produces a signature
//     that verifies nowhere;
//   - `sid` must carry the issuer Name's exact DER and the serial number's exact INTEGER content,
//     not a re-encoding of the serial as a fresh integer;
//   - the messageDigest attribute is the digest of the content, which is what `openssl cms
//     -verify -content …` recomputes.
//
// Apple's own codesign adds proprietary attributes (1.2.840.113635.100.9.x). They are not written
// here, and nothing in this project has shown whether a device requires them — that is on the
// list of things only hardware can settle.
import type { Bytes } from "../util/bytes"
import { concat, fromHex } from "../util/bytes"
import { sha256 } from "../util/hash"
import {
  derContext, derEncode, derInteger, derOctetString, derOid, derSequence, derSet, derUtcTime,
} from "./der"
import { parseCertificateIdentity, type CertificateIdentity } from "./asn1"
import { OID_RSA_ENCRYPTION, type RsaPrivateKey, rsaSignSha256 } from "./rsa"

/** CMS content-type OIDs. */
export const OID = {
  signedData: "1.2.840.113549.1.7.2",
  data: "1.2.840.113549.1.7.1",
  sha256: "2.16.840.1.101.3.4.2.1",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingTime: "1.2.840.113549.1.9.5",
} as const

/** `AlgorithmIdentifier` with no parameters, which every algorithm here wants. */
function algorithm(oid: string): Bytes {
  return derSequence(derOid(oid))
}

/** `Attribute ::= SEQUENCE { attrType OID, attrValues SET OF value }`. */
function attribute(oid: string, ...values: Bytes[]): Bytes {
  return derSequence(derOid(oid), derSet(...values))
}

/** An INTEGER carrying content that is already correct, so no re-encoding happens. */
function integerFromContent(content: Bytes): Bytes {
  return derEncode(0x02, content)
}

export interface CmsOptions {
  /** The content being signed: the primary CodeDirectory blob. */
  content: Bytes
  /** The signer's certificate, DER. */
  certificate: Bytes
  /** Any intermediates and the root, DER, in any order. */
  chain?: Bytes[]
  privateKey: RsaPrivateKey
  /** Defaults to now. Fixed in tests so the output is reproducible. */
  signingTime?: Date
}

export interface CmsResult {
  /** The complete ContentInfo, ready to place in a blob wrapper. */
  cms: Bytes
  /** The signed attributes as they were signed, for tests to re-check. */
  signedAttributesDer: Bytes
  /** The digest that went into the messageDigest attribute. */
  contentDigest: Bytes
  identity: CertificateIdentity
}

/**
 * Builds a detached SignedData over `content`.
 *
 * The digest algorithm is SHA-256 and the signature algorithm is RSA PKCS#1 v1.5, which is what
 * Apple's developer certificates use.
 */
export function buildCmsSignature(options: CmsOptions): CmsResult {
  const identity = parseCertificateIdentity(options.certificate)
  const digest = sha256(options.content)
  const when = options.signingTime ?? new Date()

  // The signed attributes, in their SET OF form. This exact encoding is what gets signed.
  const signedAttributesDer = derSet(
    attribute(OID.contentType, derOid(OID.data)),
    attribute(OID.messageDigest, derOctetString(digest)),
    attribute(OID.signingTime, derUtcTime(when)),
  )

  const signature = rsaSignSha256(options.privateKey, signedAttributesDer)

  const certificates = [options.certificate, ...(options.chain ?? [])]
    .slice()
    .sort(compareBytes)

  const signerInfo = derSequence(
    derInteger(1),
    // sid: IssuerAndSerialNumber, both taken verbatim from the certificate.
    derSequence(identity.issuerDer, integerFromContent(identity.serialNumber)),
    algorithm(OID.sha256),
    // Stored with the implicit [0] tag; signed with the 0x31 tag above.
    derContext(0, signedAttributesDer.subarray(derHeaderLength(signedAttributesDer))),
    derSequence(derOid(OID_RSA_ENCRYPTION), derEncode(0x05, new Uint8Array(0))),
    derOctetString(signature),
  )

  const signedData = derSequence(
    derInteger(1),
    derSet(algorithm(OID.sha256)),
    // EncapsulatedContentInfo with no eContent: detached.
    derSequence(derOid(OID.data)),
    derContext(0, concat(...certificates)),
    derSet(signerInfo),
  )

  const cms = derSequence(
    derOid(OID.signedData),
    derContext(0, signedData),
  )

  return { cms, signedAttributesDer, contentDigest: digest, identity }
}

/** How many bytes the tag and length of an element occupy, so its content can be re-tagged. */
function derHeaderLength(element: Bytes): number {
  const first = element[1]
  return (first & 0x80) === 0 ? 2 : 2 + (first & 0x7f)
}

function compareBytes(a: Bytes, b: Bytes): number {
  const shorter = Math.min(a.length, b.length)
  for (let i = 0; i < shorter; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return a.length - b.length
}

/** Reads a certificate's identity without building anything, for callers that want to check it. */
export function certificateIdentity(certificateDer: Bytes): CertificateIdentity {
  return parseCertificateIdentity(certificateDer)
}
