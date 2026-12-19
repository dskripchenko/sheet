import { MAX_COLS, MAX_ROWS, inRange, normalise, type Pos, type Range } from '../model/ref'
import type { Sheet } from '../model/workbook'
import type { GridLayout } from './layout'

export interface Selection {
  /** The selected ranges; the last one is the one being drawn or extended. */
  ranges: Range[]
  /** The corner of the last range that stays put while it is extended. */
  anchor: Pos
  /** The corner that moves. */
  focus: Pos
  /** The cell that has the cursor: typing goes here. */
  active: Pos
}

/** Grows a range until it holds every merged region it touches. */
export function expandMerges(sheet: Sheet, range: Range): Range {
  let r = normalise(range)
  for (let guard = 0; guard < 64; guard++) {
    let changed = false
    for (const m of sheet.merges) {
      if (m.r1 > r.r2 || m.r2 < r.r1 || m.c1 > r.c2 || m.c2 < r.c1) continue
      const n = { r1: Math.min(r.r1, m.r1), c1: Math.min(r.c1, m.c1), r2: Math.max(r.r2, m.r2), c2: Math.max(r.c2, m.c2) }
      if (n.r1 !== r.r1 || n.c1 !== r.c1 || n.r2 !== r.r2 || n.c2 !== r.c2) {
        r = n
        changed = true
      }
    }
    if (!changed) break
  }
  return r
}

/** The top left cell of the merged region that holds `p`, or `p` itself. */
export function anchorOf(sheet: Sheet, p: Pos): Pos {
  const m = sheet.mergeAt(p)
  return m ? { row: m.r1, col: m.c1 } : p
}

export function selectCell(sheet: Sheet, p: Pos): Selection {
  const a = anchorOf(sheet, p)
  return { ranges: [expandMerges(sheet, { r1: a.row, c1: a.col, r2: a.row, c2: a.col })], anchor: a, focus: a, active: a }
}

export function extendTo(sel: Selection, sheet: Sheet, p: Pos): Selection {
  const range = expandMerges(sheet, { r1: sel.anchor.row, c1: sel.anchor.col, r2: p.row, c2: p.col })
  return { ...sel, ranges: [...sel.ranges.slice(0, -1), range], focus: p }
}

/** Starts another range, as a click with the control key does. */
export function addCell(sel: Selection, sheet: Sheet, p: Pos): Selection {
  const a = anchorOf(sheet, p)
  return { ranges: [...sel.ranges, expandMerges(sheet, { r1: a.row, c1: a.col, r2: a.row, c2: a.col })], anchor: a, focus: a, active: a }
}

export function selectRows(from: number, to: number, keep?: Selection, cols = MAX_COLS): Selection {
  const range = { r1: Math.min(from, to), c1: 0, r2: Math.max(from, to), c2: cols - 1 }
  const p = { row: from, col: 0 }
  return { ranges: [...(keep?.ranges ?? []), range], anchor: p, focus: { row: to, col: 0 }, active: p }
}

export function selectCols(from: number, to: number, keep?: Selection, rows = MAX_ROWS): Selection {
  const range = { r1: 0, c1: Math.min(from, to), r2: rows - 1, c2: Math.max(from, to) }
  const p = { row: 0, col: from }
  return { ranges: [...(keep?.ranges ?? []), range], anchor: p, focus: { row: 0, col: to }, active: p }
}

export function selectAll(): Selection {
  const p = { row: 0, col: 0 }
  return { ranges: [{ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }], anchor: p, focus: p, active: p }
}

export function isSelected(sel: Selection, p: Pos): boolean {
  return sel.ranges.some((r) => inRange(r, p))
}

/** The range the person is working with: the last one. */
export function current(sel: Selection): Range {
  return sel.ranges[sel.ranges.length - 1]!
}

/** Moves one cell in a direction, hopping over hidden rows and columns and merged regions. */
export function step(sheet: Sheet, layout: GridLayout, from: Pos, dRow: number, dCol: number): Pos {
  const m = sheet.mergeAt(from)
  let row = from.row
  let col = from.col
  if (dRow > 0) row = (m ? m.r2 : row) + 1
  else if (dRow < 0) row = (m ? m.r1 : row) - 1
  if (dCol > 0) col = (m ? m.c2 : col) + 1
  else if (dCol < 0) col = (m ? m.c1 : col) - 1
  row = Math.min(Math.max(row, 0), layout.rows - 1)
  col = Math.min(Math.max(col, 0), layout.cols - 1)
  if (dRow !== 0 && layout.rowHeight(row) === 0) row = layout.visibleRow(row, dRow > 0 ? 1 : -1)
  if (dCol !== 0 && layout.colWidth(col) === 0) col = layout.visibleCol(col, dCol > 0 ? 1 : -1)
  return anchorOf(sheet, { row, col })
}

export function move(sel: Selection, sheet: Sheet, layout: GridLayout, dRow: number, dCol: number, extend: boolean): Selection {
  if (extend) return extendTo(sel, sheet, step(sheet, layout, sel.focus, dRow, dCol))
  return selectCell(sheet, step(sheet, layout, sel.active, dRow, dCol))
}

function filled(sheet: Sheet, row: number, col: number): boolean {
  const c = sheet.get(row, col)
  return !!c && (c.v !== undefined || c.f !== undefined || c.e !== undefined)
}

/** Where Ctrl and an arrow go: to the end of a run of filled cells, or to the next filled cell, or to the edge of the sheet. */
export function jump(sheet: Sheet, layout: GridLayout, from: Pos, dRow: number, dCol: number): Pos {
  let row = from.row
  let col = from.col
  const lastRow = layout.rows - 1
  const lastCol = layout.cols - 1
  const inside = (r: number, c: number): boolean => r >= 0 && r <= lastRow && c >= 0 && c <= lastCol
  const nr = row + dRow
  const nc = col + dCol
  if (!inside(nr, nc)) return from
  if (filled(sheet, row, col) && filled(sheet, nr, nc)) {
    while (inside(row + dRow, col + dCol) && filled(sheet, row + dRow, col + dCol)) {
      row += dRow
      col += dCol
    }
    return { row, col }
  }
  row = nr
  col = nc
  while (!filled(sheet, row, col) && inside(row + dRow, col + dCol)) {
    row += dRow
    col += dCol
  }
  return { row, col }
}

export function jumpSelection(sel: Selection, sheet: Sheet, layout: GridLayout, dRow: number, dCol: number, extend: boolean): Selection {
  if (extend) return extendTo(sel, sheet, jump(sheet, layout, sel.focus, dRow, dCol))
  return selectCell(sheet, jump(sheet, layout, sel.active, dRow, dCol))
}

/**
 * Moves the cursor through the selection, as Enter and Tab do when more than
 * one cell is selected: down (or right) and wrapping to the next column (or
 * row) of the range. With a single cell selected the selection itself moves.
 */
export function advance(sel: Selection, sheet: Sheet, layout: GridLayout, axis: 'row' | 'col', backwards: boolean): Selection {
  const r = current(sel)
  const single = r.r1 === r.r2 && r.c1 === r.c2
  const dir = backwards ? -1 : 1
  if (single || sel.ranges.length > 1 || (axis === 'row' ? r.r2 - r.r1 + 1 : r.c2 - r.c1 + 1) < 1) {
    return move(sel, sheet, layout, axis === 'row' ? dir : 0, axis === 'col' ? dir : 0, false)
  }
  let row = sel.active.row
  let col = sel.active.col
  if (axis === 'row') {
    row += dir
    if (row > r.r2) {
      row = r.r1
      col = col + 1 > r.c2 ? r.c1 : col + 1
    } else if (row < r.r1) {
      row = r.r2
      col = col - 1 < r.c1 ? r.c2 : col - 1
    }
  } else {
    col += dir
    if (col > r.c2) {
      col = r.c1
      row = row + 1 > r.r2 ? r.r1 : row + 1
    } else if (col < r.c1) {
      col = r.c2
      row = row - 1 < r.r1 ? r.r2 : row - 1
    }
  }
  return { ...sel, active: { row, col } }
}

/** A short name for a selection: "B2" or "B2:D5". */
export function describe(range: Range): { rows: number; cols: number } {
  return { rows: range.r2 - range.r1 + 1, cols: range.c2 - range.c1 + 1 }
}
