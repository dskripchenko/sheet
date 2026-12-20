import { formatValue } from '../format/numfmt'
import type { Range } from '../model/ref'
import type { Session } from '../model/session'
import type { Sheet } from '../model/workbook'
import type { FormatLocale } from '../format/numfmt'

/** The distinct values a column of a filtered range holds, as the filter menu lists them. */
export interface FilterValue {
  /** What the cell shows; blank cells are the empty string. */
  text: string
  count: number
}

/** For each column, the shown values the filter lets through is every value except these. */
export type FilterCriteria = Map<number, Set<string>>

function shown(session: Session, sheet: Sheet, row: number, col: number, locale?: FormatLocale): string {
  const cell = sheet.get(row, col)
  if (!cell) return ''
  const v = session.engine.valueAt(sheet, row, col)
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') return String(v)
  if (typeof v === 'number') {
    const fmt = session.workbook.styles.get(cell.s).format ?? 'General'
    return formatValue(v, fmt, { locale, date1904: session.workbook.date1904 }).text
  }
  return typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v)
}

/** The values of a column below the header row, sorted, with how often each occurs. */
export function columnValues(session: Session, sheet: Sheet, range: Range, col: number, locale?: FormatLocale): FilterValue[] {
  const counts = new Map<string, number>()
  for (let r = range.r1 + 1; r <= range.r2; r++) {
    const t = shown(session, sheet, r, col, locale)
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  const list = [...counts].map(([text, count]) => ({ text, count }))
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  return list.sort((a, b) => (a.text === '' ? 1 : b.text === '' ? -1 : collator.compare(a.text, b.text)))
}

/**
 * What a filter that was applied earlier must have excluded, worked out from
 * the rows it left hidden: a value is excluded in a column when it shows up
 * only in hidden rows. A file does not say which values were unticked, so this
 * is how the menu knows after a file is opened, or after undo.
 */
export function criteriaFromHidden(session: Session, sheet: Sheet, range: Range, locale?: FormatLocale): FilterCriteria {
  const out: FilterCriteria = new Map()
  const hidden: number[] = []
  const visible: number[] = []
  for (let r = range.r1 + 1; r <= range.r2; r++) (sheet.isRowHidden(r) ? hidden : visible).push(r)
  if (!hidden.length) return out
  for (let c = range.c1; c <= range.c2; c++) {
    const seen = new Set<string>()
    for (const r of visible) seen.add(shown(session, sheet, r, c, locale))
    const gone = new Set<string>()
    for (const r of hidden) {
      const t = shown(session, sheet, r, c, locale)
      if (!seen.has(t)) gone.add(t)
    }
    if (gone.size) out.set(c, gone)
  }
  return out
}

/** Hides the rows below the header that a criterion rules out, and shows the rest. */
export function applyCriteria(session: Session, sheet: Sheet, range: Range, criteria: FilterCriteria, locale?: FormatLocale): void {
  const hide: number[] = []
  const show: number[] = []
  for (let r = range.r1 + 1; r <= range.r2; r++) {
    let out = false
    for (const [col, excluded] of criteria) {
      if (excluded.size && excluded.has(shown(session, sheet, r, col, locale))) {
        out = true
        break
      }
    }
    if (out && !sheet.isRowHidden(r)) hide.push(r)
    else if (!out && sheet.isRowHidden(r)) show.push(r)
  }
  session.batch(() => {
    if (hide.length) session.setHidden(sheet, 'row', hide, true)
    if (show.length) session.setHidden(sheet, 'row', show, false)
  })
}
