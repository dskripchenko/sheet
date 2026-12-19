import { MAX_COLS, MAX_ROWS } from '../model/ref'
import { mapNodes, printFormula, type Node, type RangeNode, type RefNode } from './ast'
import { parseFormula } from './parse'

const REF_ERROR: Node = { k: 'err', v: '#REF!' }

function shiftCell(n: RefNode, dRow: number, dCol: number): Node {
  const row = n.rowAbs ? n.row : n.row + dRow
  const col = n.colAbs ? n.col : n.col + dCol
  if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return REF_ERROR
  return { ...n, row, col }
}

function shiftRange(n: RangeNode, dRow: number, dCol: number): Node {
  const whole = { rows: n.r1 === 0 && n.r2 === MAX_ROWS - 1, cols: n.c1 === 0 && n.c2 === MAX_COLS - 1 }
  const r1 = whole.rows || n.r1Abs ? n.r1 : n.r1 + dRow
  const r2 = whole.rows || n.r2Abs ? n.r2 : n.r2 + dRow
  const c1 = whole.cols || n.c1Abs ? n.c1 : n.c1 + dCol
  const c2 = whole.cols || n.c2Abs ? n.c2 : n.c2 + dCol
  if (r1 < 0 || r2 >= MAX_ROWS || c1 < 0 || c2 >= MAX_COLS) return REF_ERROR
  return { ...n, r1, r2, c1, c2 }
}

/**
 * The formula as it reads when copied `dRow` rows down and `dCol` columns
 * right: relative references move, anchored ones ($A$1) stay. A reference
 * that would leave the sheet becomes #REF!. Text that does not parse comes
 * back unchanged.
 */
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  if (dRow === 0 && dCol === 0) return formula
  let ast: Node
  try {
    ast = parseFormula(formula)
  } catch {
    return formula
  }
  return printFormula(
    mapNodes(ast, (n) => (n.k === 'ref' ? shiftCell(n, dRow, dCol) : n.k === 'range' ? shiftRange(n, dRow, dCol) : n)),
  )
}

export interface Structure {
  axis: 'row' | 'col'
  /** Where rows or columns come in or go out. */
  at: number
  /** More than zero inserts `count` rows or columns before `at`; less than zero deletes `-count` of them from `at`. */
  count: number
}

/** Moves one end of a span for a change; `undefined` when what it pointed at is gone. */
export function moveIndex(i: number, s: Structure): number | undefined {
  if (s.count > 0) return i >= s.at ? i + s.count : i
  const n = -s.count
  if (i < s.at) return i
  if (i < s.at + n) return undefined
  return i - n
}

/** Where the span `lo`..`hi` ends up after a change, or `undefined` when it is gone. */
export function mapSpan(lo: number, hi: number, limit: number, s: Structure): [number, number] | undefined {
  if (lo === 0 && hi === limit - 1) return [lo, hi]
  if (s.count > 0) return [moveIndex(lo, s)!, Math.min(limit - 1, moveIndex(hi, s)!)]
  const n = -s.count
  if (hi < s.at) return [lo, hi]
  if (lo >= s.at + n) return [lo - n, hi - n]
  if (lo >= s.at && hi < s.at + n) return undefined
  const newLo = lo < s.at ? lo : s.at
  const newHi = hi >= s.at + n ? hi - n : s.at - 1
  return newLo > newHi ? undefined : [newLo, newHi]
}

/**
 * Rewrites a formula for rows or columns inserted into or deleted from the
 * sheet `target`. `owner` is the sheet the formula sits on, which is where
 * references without a sheet name point.
 */
export function adjustFormula(formula: string, owner: string, target: string, s: Structure): string {
  let ast: Node
  try {
    ast = parseFormula(formula)
  } catch {
    return formula
  }
  const lower = target.toLowerCase()
  const hits = (sheet: string | undefined): boolean => (sheet ?? owner).toLowerCase() === lower
  let changed = false
  const out = mapNodes(ast, (n) => {
    if (n.k === 'ref' && hits(n.sheet)) {
      if (s.axis === 'row') {
        const row = moveIndex(n.row, s)
        changed = true
        return row === undefined ? REF_ERROR : { ...n, row }
      }
      const col = moveIndex(n.col, s)
      changed = true
      return col === undefined ? REF_ERROR : { ...n, col }
    }
    if (n.k === 'range' && hits(n.sheet)) {
      changed = true
      if (s.axis === 'row') {
        const span = mapSpan(n.r1, n.r2, MAX_ROWS, s)
        return span ? { ...n, r1: span[0], r2: span[1] } : REF_ERROR
      }
      const span = mapSpan(n.c1, n.c2, MAX_COLS, s)
      return span ? { ...n, c1: span[0], c2: span[1] } : REF_ERROR
    }
    return n
  })
  return changed ? printFormula(out) : formula
}

/** Renames a sheet in the references of a formula. */
export function renameSheetInFormula(formula: string, from: string, to: string): string {
  let ast: Node
  try {
    ast = parseFormula(formula)
  } catch {
    return formula
  }
  let changed = false
  const out = mapNodes(ast, (n) => {
    if ((n.k === 'ref' || n.k === 'range') && n.sheet !== undefined && n.sheet.toLowerCase() === from.toLowerCase()) {
      changed = true
      return { ...n, sheet: to }
    }
    return n
  })
  return changed ? printFormula(out) : formula
}
