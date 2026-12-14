export type ZipEntryType = "file" | "directory" | "symlink"

export interface ZipEntry {
  path: string
  type: ZipEntryType
  size: number
  modified: number
}

function archiveRuntime(): any {
  const value: any = (globalThis as any).Archive
  if (value === undefined) throw new Error("zip: this build has no Archive")
  return value
}

export function listZip(archivePath: string): ZipEntry[] {
  const archive = archiveRuntime().openForMode(archivePath, "read")
  return (archive.entries() as any[]).map(entry => ({
    path: String(entry.path),
    type: entry.type === "directory" || entry.type === "symlink" ? entry.type : "file",
    size: Number(entry.uncompressedSize ?? 0),
    modified: entry.fileAttributes?.modificationDate instanceof Date ? entry.fileAttributes.modificationDate.getTime() : 0,
  }))
}

export async function extractZipEntries(archivePath: string, paths: string[], destination: string): Promise<void> {
  const archive = archiveRuntime().openForMode(archivePath, "read")
  for (const path of paths) await archive.extractTo(path, `${destination}/${path}`)
}
