/**
 * IPA unpacking.
 */

export interface UnpackedIpa {
  /** The .app bundle directory (Payload/AppName.app) */
  appPath: string
  /** App bundle name (e.g., "SideStore.app") */
  bundleName: string
  /** Work directory root */
  workDir: string
}

/**
 * Unpack an IPA to a work directory.
 * 
 * @param ipaPath - Path to the .ipa file
 * @param workDir - Directory to extract into (will be created if it doesn't exist)
 * @returns The unpacked app bundle path and metadata
 * 
 * Structure after unpacking:
 * ```
 * <workDir>/Payload/AppName.app/              ← main bundle
 * <workDir>/Payload/AppName.app/PlugIns/*.appex
 * <workDir>/Payload/AppName.app/Frameworks/*.framework
 * ```
 */
export async function unpackIpa(ipaPath: string, workDir: string): Promise<UnpackedIpa> {
  const FileManager = (globalThis as any).FileManager
  if (!FileManager) throw new Error("FileManager not available")
  
  const fm = FileManager.iCloud()

  // Create work directory if needed
  if (!(await fm.exists(workDir))) {
    await fm.mkdir(workDir)
  }

  // Unzip the IPA
  await fm.unzipSync(ipaPath, workDir)

  // Find the .app bundle in Payload/
  const payloadDir = fm.joinPath(workDir, "Payload")
  if (!(await fm.exists(payloadDir))) {
    throw new Error(`IPA does not contain a Payload directory: ${ipaPath}`)
  }

  const entries = await fm.listDirectory(payloadDir)
  const appEntry = entries.find((name: string) => name.endsWith(".app"))
  
  if (!appEntry) {
    throw new Error(`No .app bundle found in Payload/: ${payloadDir}`)
  }

  const appPath = fm.joinPath(payloadDir, appEntry)
  
  return {
    appPath,
    bundleName: appEntry,
    workDir,
  }
}
