import type { Pos, Range } from '../model/ref'
import { isBlank, type Sheet } from '../model/workbook'

function filledIn(sheet: Sheet, r1: number, c1: number, r2: number, c2: number): boolean {
  for (let r = Math.max(r1, 0); r <= r2; r++) {
    for (let c = Math.max(c1, 0); c <= c2; c++) if (!isBlank(sheet.get(r, c))) return true
  }
  return false
}

/**
 * The block of filled cells around a position, bounded by blank rows and
 * columns: what Ctrl+A and the filter button work on. A blank cell with
 * nothing around it gives itself.
 */
export function currentRegion(sheet: Sheet, p: Pos): Range {
  let r: Range = { r1: p.row, c1: p.col, r2: p.row, c2: p.col }
  const used = sheet.usedRange()
  if (!used) return r
  for (;;) {
    let grew = false
    if (r.r1 > 0 && filledIn(sheet, r.r1 - 1, r.c1 - 1, r.r1 - 1, Math.min(r.c2 + 1, used.c2))) {
      r = { ...r, r1: r.r1 - 1 }
      grew = true
    }
    if (r.r2 < used.r2 && filledIn(sheet, r.r2 + 1, r.c1 - 1, r.r2 + 1, Math.min(r.c2 + 1, used.c2))) {
      r = { ...r, r2: r.r2 + 1 }
      grew = true
    }
    if (r.c1 > 0 && filledIn(sheet, r.r1 - 1, r.c1 - 1, Math.min(r.r2 + 1, used.r2), r.c1 - 1)) {
      r = { ...r, c1: r.c1 - 1 }
      grew = true
    }
    if (r.c2 < used.c2 && filledIn(sheet, r.r1 - 1, r.c2 + 1, Math.min(r.r2 + 1, used.r2), r.c2 + 1)) {
      r = { ...r, c2: r.c2 + 1 }
      grew = true
    }
    if (!grew) return r
  }
}
