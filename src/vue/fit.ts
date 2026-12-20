import { PX_PER_CHAR } from '../grid/layout'
import { keyOf, posOfKey } from '../model/ref'
import type { StyleJSON } from '../model/types'
import { isBlank, type Sheet, type Workbook } from '../model/workbook'
import { viewCell } from '../model/view'
import type { FormatLocale } from '../format/numfmt'
import { DEFAULT_SIZE, textWidth } from './measure'

/** Cell padding left and right in pixels, and the line height the stylesheet gives text, as a multiple of the font size. */
const PADDING = 6
const LINE = 1.25
const PX_PER_POINT = 96 / 72

/** How many lines `text` fills when it wraps within `width` pixels. */
export function wrappedLines(text: string, width: number, style: StyleJSON): number {
  let lines = 0
  for (const paragraph of text.split('\n')) {
    let used = 0
    let n = 1
    for (const word of paragraph.split(/(?<= )/)) {
      const w = textWidth(word, style)
      if (used > 0 && used + w > width) {
        n++
        used = 0
      }
      if (w > width) {
        // A word wider than the cell breaks wherever it has to.
        const extra = Math.ceil(w / width) - 1
        n += extra
        used = w - extra * width
      } else {
        used += w
      }
    }
    lines += n
  }
  return lines
}

/**
 * The heights, in pixels, rows need to show their text: wrapped text on as
 * many lines as it takes, and fonts larger than the default. Rows whose
 * height was set by hand are left alone, as Excel does, and so are merged
 * cells.
 */
export function fitRows(wb: Workbook, sheet: Sheet, locale?: FormatLocale): Map<number, number> {
  const out = new Map<number, number>()
  const merged = new Set<number>()
  for (const m of sheet.merges) merged.add(keyOf(m.r1, m.c1))
  const needs = new Map<number, boolean>()
  const check = (id: number): boolean => {
    let v = needs.get(id)
    if (v === undefined) {
      const s = wb.styles.get(id)
      v = s.wrap === true || (s.size ?? DEFAULT_SIZE) > DEFAULT_SIZE
      needs.set(id, v)
    }
    return v
  }
  for (const [key, cell] of sheet.cells) {
    if (!check(cell.s) || isBlank(cell) || merged.has(key)) continue
    const { row, col } = posOfKey(key)
    const info = sheet.rows.get(row)
    if (info?.h !== undefined || info?.hidden) continue
    const style = wb.styles.get(cell.s)
    const size = style.size ?? DEFAULT_SIZE
    let lines = 1
    if (style.wrap) {
      const width = Math.round(sheet.colWidth(col) * PX_PER_CHAR) - PADDING
      if (width <= 0 || sheet.isColHidden(col)) continue
      lines = wrappedLines(viewCell(wb, sheet, row, col, locale).text, width, style)
    }
    const px = lines * Math.ceil(size * PX_PER_POINT * LINE) + 2
    if (px > (out.get(row) ?? 0)) out.set(row, px)
  }
  return out
}
