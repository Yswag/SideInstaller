let holders = 0

export function holdPython(): () => void {
  holders++
  let released = false
  return () => {
    if (released) return
    released = true
    holders--
  }
}

export function pythonHeld(): boolean {
  return holders > 0
}
