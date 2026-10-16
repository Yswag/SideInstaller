// The `Account.sideconf` hand-off: the certificate, its private key and the anisette identity the
// account signed in with, in the shape SideStore's importer reads.
//
// Why it exists: SideStore can only sign with a certificate whose key it holds. Without this file it
// revokes the certificate that signed it and makes its own on first sign-in, which is the "Resign
// SideStore" prompt. The file is plaintext JSON in a Files-visible folder until it is imported, so
// the Apple ID password is deliberately not in it.
import { toBase64, utf8, type Bytes } from "../util"
import { buildPkcs12, type RsaJwk } from "../sign"

/** The name the importer looks for, relative to the app's Documents. */
export const SIDECONF_FILE_NAME = "Account.sideconf"

/** The format version SideStore's own import writes. */
export const SIDECONF_VERSION = "2.0"

export interface SideconfOptions {
  email: string
  /** The certificate's DER, as the portal handed it over. */
  certificateDer: Bytes
  /** The private key that belongs to it. */
  jwk: RsaJwk
  /** What the archive is protected with — and what the file tells the app it is. */
  password: string
  /** The anisette identity the token was issued to: 16 bytes, and the provisioned ADI blob. */
  anisetteIdentifier: Bytes
  anisetteAdiBlob: Bytes
}

/**
 * The JSON for `Documents/Account.sideconf`.
 *
 * `certType: "encrypted"` is the one that carries a PKCS#12 protected by `certificatePassword`;
 * `"unencrypted"` is the other value the importer knows.
 */
export function buildSideconf(options: SideconfOptions): string {
  const archive = buildPkcs12({
    certificateDer: options.certificateDer,
    jwk: options.jwk,
    password: options.password,
  })
  return JSON.stringify({
    version: SIDECONF_VERSION,
    email: options.email,
    certificateData: toBase64(archive),
    certType: "encrypted",
    certificatePassword: options.password,
    anisetteIdentifier: toBase64(options.anisetteIdentifier),
    anisetteAdiBlob: toBase64(options.anisetteAdiBlob),
  })
}

/** The same, as the bytes that go into the container. */
export function sideconfBytes(options: SideconfOptions): Bytes {
  return utf8(buildSideconf(options))
}
