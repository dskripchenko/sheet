import { parseTypedNumber } from '../format/input'
import { formatGeneral, formatValue, type FormatLocale } from '../format/numfmt'
import type { ErrorCode, HAlign, StyleJSON } from './types'
import type { Sheet, Workbook } from './workbook'

export interface CellView {
  /** What the cell shows. */
  text: string
  /** The colour a number format asked for, "RRGGBB". */
  color?: string
  style: StyleJSON
  /** The alignment the cell has in effect: its own, or by kind of value. */
  align: HAlign
  error?: ErrorCode
  /** A date or number did not fit its format; the sheet shows hashes. */
  hashes?: boolean
}

/** What a cell shows and how, with the number format applied. */
export function viewCell(wb: Workbook, sheet: Sheet, row: number, col: number, locale?: FormatLocale): CellView {
  const cell = sheet.get(row, col)
  const colStyle = cell === undefined ? (sheet.cols.get(col)?.s ?? 0) : cell.s
  const style = wb.styles.get(colStyle)
  if (!cell || (cell.v === undefined && cell.e === undefined)) return { text: '', style, align: style.align ?? 'left' }
  if (cell.e !== undefined) return { text: cell.e, style, align: style.align ?? 'center', error: cell.e }
  const v = cell.v!
  const align: HAlign = style.align ?? (typeof v === 'number' ? 'right' : typeof v === 'boolean' ? 'center' : 'left')
  if (typeof v === 'number') {
    const r = formatValue(v, style.format ?? 'General', { locale, date1904: wb.date1904 })
    const out: CellView = { text: r.text, style, align }
    if (r.color) out.color = r.color
    if (r.overflow) out.hashes = true
    return out
  }
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', style, align }
  const r = style.format && style.format !== 'General' ? formatValue(v, style.format, { locale }) : { text: v, color: undefined }
  const out: CellView = { text: r.text, style, align }
  if (r.color) out.color = r.color
  return out
}

/** The text to put in an editor for a cell: its formula, or its value as it would be typed. */
export function inputText(wb: Workbook, sheet: Sheet, row: number, col: number): string {
  const cell = sheet.get(row, col)
  if (!cell) return ''
  if (cell.f !== undefined) return '=' + cell.f
  if (cell.e !== undefined) return cell.e
  const v = cell.v
  if (v === undefined) return ''
  const style = wb.styles.get(cell.s)
  if (typeof v === 'number') {
    const fmt = style.format
    if (fmt && /%/.test(fmt) && !/"[^"]*%[^"]*"/.test(fmt)) return formatGeneral(Math.round(v * 1e13) / 1e11) + '%'
    if (fmt && fmt !== 'General') {
      const shown = formatValue(v, fmt, { date1904: wb.date1904 })
      if (/[ymdhs]/i.test(fmt) && shown.text !== '' && !shown.overflow) return shown.text
    }
    return String(Number(v.toPrecision(15)))
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  const ambiguous = /^[=']/.test(v) || /^(TRUE|FALSE)$/i.test(v) || /^#[A-Z/0!?]+$/.test(v) || parseTypedNumber(v, wb.date1904) !== undefined
  return ambiguous ? "'" + v : v
}
