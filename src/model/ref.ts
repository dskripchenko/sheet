/** Limits of an Excel sheet; the core refuses to go past them. */
export const MAX_ROWS = 1_048_576
export const MAX_COLS = 16_384

/** A zero-based cell position. */
export interface Pos {
  row: number
  col: number
}

/** An inclusive, normalised range: `r1 <= r2` and `c1 <= c2`. */
export interface Range {
  r1: number
  c1: number
  r2: number
  c2: number
}

/** "A" is 0, "Z" is 25, "AA" is 26. */
export function colName(col: number): string {
  if (!Number.isInteger(col) || col < 0 || col >= MAX_COLS) throw new RangeError(`Column ${col} is out of range`)
  let n = col + 1
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** The inverse of {@link colName}; `undefined` for anything that is not a column. */
export function colIndex(name: string): number | undefined {
  if (!/^[A-Za-z]{1,3}$/.test(name)) return undefined
  let n = 0
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1 < MAX_COLS ? n - 1 : undefined
}

export function posName(p: Pos): string {
  return colName(p.col) + (p.row + 1)
}

const CELL = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})$/

export interface ParsedCell extends Pos {
  colAbs: boolean
  rowAbs: boolean
}

/** Parses "B2" or "$B$2"; `undefined` when it is not a cell reference or is out of range. */
export function parseCell(text: string): ParsedCell | undefined {
  const m = CELL.exec(text)
  if (!m) return undefined
  const col = colIndex(m[2]!)
  const row = Number(m[4]) - 1
  if (col === undefined || row < 0 || row >= MAX_ROWS) return undefined
  return { row, col, colAbs: m[1] === '$', rowAbs: m[3] === '$' }
}

/**
 * Parses "A1", "A1:C5", "A:C" (whole columns) and "2:5" (whole rows). Whole
 * columns and rows are clamped to the extent of the sheet.
 */
export function parseRange(text: string): Range | undefined {
  const parts = text.split(':')
  if (parts.length === 1) {
    const c = parseCell(parts[0]!)
    return c ? { r1: c.row, c1: c.col, r2: c.row, c2: c.col } : undefined
  }
  if (parts.length !== 2) return undefined
  const [a, b] = parts as [string, string]
  const ca = parseCell(a)
  const cb = parseCell(b)
  if (ca && cb) return normalise({ r1: ca.row, c1: ca.col, r2: cb.row, c2: cb.col })
  const colA = colIndex(a.replace('$', ''))
  const colB = colIndex(b.replace('$', ''))
  if (colA !== undefined && colB !== undefined) return normalise({ r1: 0, c1: colA, r2: MAX_ROWS - 1, c2: colB })
  if (/^\$?[0-9]+$/.test(a) && /^\$?[0-9]+$/.test(b)) {
    const ra = Number(a.replace('$', '')) - 1
    const rb = Number(b.replace('$', '')) - 1
    if (ra < 0 || rb < 0 || ra >= MAX_ROWS || rb >= MAX_ROWS) return undefined
    return normalise({ r1: ra, c1: 0, r2: rb, c2: MAX_COLS - 1 })
  }
  return undefined
}

export function normalise(r: Range): Range {
  return { r1: Math.min(r.r1, r.r2), c1: Math.min(r.c1, r.c2), r2: Math.max(r.r1, r.r2), c2: Math.max(r.c1, r.c2) }
}

export function rangeName(r: Range): string {
  if (r.r1 === r.r2 && r.c1 === r.c2) return colName(r.c1) + (r.r1 + 1)
  return `${colName(r.c1)}${r.r1 + 1}:${colName(r.c2)}${r.r2 + 1}`
}

export function inRange(r: Range, p: Pos): boolean {
  return p.row >= r.r1 && p.row <= r.r2 && p.col >= r.c1 && p.col <= r.c2
}

export function intersects(a: Range, b: Range): boolean {
  return a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2
}

export function rangeSize(r: Range): number {
  return (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1)
}

/** One number for a position, for use as a map key. */
export function keyOf(row: number, col: number): number {
  return row * MAX_COLS + col
}

export function posOfKey(key: number): Pos {
  const col = key % MAX_COLS
  return { row: (key - col) / MAX_COLS, col }
}
