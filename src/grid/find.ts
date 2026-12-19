import type { Pos } from '../model/ref'
import { posOfKey } from '../model/ref'
import type { Sheet, Workbook } from '../model/workbook'
import { inputText, viewCell } from '../model/view'
import type { FormatLocale } from '../format/numfmt'

export interface FindOptions {
  matchCase?: boolean
  /** Search formulas as typed instead of what cells show. */
  formulas?: boolean
}

/** Every cell of a sheet whose text holds `needle`, in reading order. */
export function findCells(wb: Workbook, sheet: Sheet, needle: string, options: FindOptions = {}, locale?: FormatLocale): Pos[] {
  if (needle === '') return []
  const n = options.matchCase ? needle : needle.toLowerCase()
  const hits: Pos[] = []
  for (const [key, cell] of sheet.cells) {
    if (cell.v === undefined && cell.f === undefined && cell.e === undefined) continue
    const p = posOfKey(key)
    const t = options.formulas ? inputText(wb, sheet, p.row, p.col) : viewCell(wb, sheet, p.row, p.col, locale).text
    if ((options.matchCase ? t : t.toLowerCase()).includes(n)) hits.push(p)
  }
  return hits.sort((a, b) => a.row - b.row || a.col - b.col)
}

/** `text` with every occurrence of `needle` replaced, or `undefined` when it holds none. */
export function replaceIn(text: string, needle: string, by: string, matchCase = false): string | undefined {
  if (needle === '') return undefined
  const hay = matchCase ? text : text.toLowerCase()
  const n = matchCase ? needle : needle.toLowerCase()
  if (!hay.includes(n)) return undefined
  let out = ''
  let i = 0
  for (;;) {
    const j = hay.indexOf(n, i)
    if (j < 0) break
    out += text.slice(i, j) + by
    i = j + n.length
  }
  return out + text.slice(i)
}
