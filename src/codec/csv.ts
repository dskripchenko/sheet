import { interpretInput } from '../model/interpret'
import { normalise, type Range } from '../model/ref'
import { SheetError } from '../model/types'
import { viewCell } from '../model/view'
import { Workbook, type Cell, type Sheet } from '../model/workbook'
import type { FormatLocale } from '../format/numfmt'

const MAX_CSV_CELLS = 5_000_000

export interface ParseOptions {
  /** One character; detected from the first lines when left out. */
  delimiter?: string
}

/** Detects comma, semicolon, tab or pipe from the first lines of text, ignoring what sits inside quotes. */
export function detectDelimiter(text: string): string {
  const sample = text.slice(0, 8192)
  const lines: string[] = []
  let line = ''
  let quoted = false
  for (const ch of sample) {
    if (ch === '"') quoted = !quoted
    if (!quoted && (ch === '\n' || ch === '\r')) {
      if (line) lines.push(line)
      line = ''
      if (lines.length >= 5) break
    } else line += ch
  }
  if (line && lines.length < 5) lines.push(line)
  let best = ','
  let bestScore = 0
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map((l) => {
      let n = 0
      let q = false
      for (const ch of l) {
        if (ch === '"') q = !q
        else if (!q && ch === d) n++
      }
      return n
    })
    if (counts.length === 0 || counts[0] === 0) continue
    const consistent = counts.every((c) => c === counts[0])
    const score = (consistent ? 1000 : 0) + counts[0]!
    if (score > bestScore) {
      best = d
      bestScore = score
    }
  }
  return best
}

/**
 * Splits delimited text into rows of fields (RFC 4180): quoted fields may
 * hold the delimiter, line breaks and doubled quotes. A byte order mark is
 * dropped and a trailing empty line ignored.
 */
export function parseDelimited(input: string, options: ParseOptions = {}): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const d = options.delimiter ?? detectDelimiter(text)
  if (d.length !== 1 || d === '"' || d === '\n' || d === '\r') throw new SheetError('The delimiter is one character')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let any = false
  let cells = 0
  const endField = (): void => {
    row.push(field)
    field = ''
    if (++cells > MAX_CSV_CELLS) throw new SheetError('The text holds too many cells')
  }
  const endRow = (): void => {
    endField()
    rows.push(row)
    row = []
    any = false
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      any = true
    } else if (ch === d) {
      endField()
      any = true
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else {
      field += ch
      any = true
    }
  }
  if (any || field !== '') endRow()
  return rows
}

export interface ImportOptions extends ParseOptions {
  /** Name of the sheet. */
  sheetName?: string
  /** Turn numbers, dates, TRUE and FALSE into values. Defaults to true. */
  infer?: boolean
  /** Read text starting with "=" as formulas. Off by default: a file from elsewhere should not run formulas. */
  formulas?: boolean
}

/** Builds a workbook of one sheet from CSV text. */
export function csvToWorkbook(text: string, options: ImportOptions = {}): Workbook {
  const wb = Workbook.empty(options.sheetName ?? 'Sheet1')
  const sheet = wb.sheets[0]!
  const rows = parseDelimited(text, options)
  const infer = options.infer !== false
  rows.forEach((fields, r) => {
    fields.forEach((raw, c) => {
      if (raw === '') return
      const cell: Cell = { s: 0 }
      const it = infer ? interpretInput(raw, false) : { kind: 'text' as const, v: raw }
      if (it.kind === 'number') {
        cell.v = it.v
        if (it.format) cell.s = wb.styles.intern({ format: it.format })
      } else if (it.kind === 'boolean') cell.v = it.v
      else if (it.kind === 'formula' && options.formulas) cell.f = it.f
      else cell.v = raw
      sheet.set(r, c, cell)
    })
  })
  return wb
}

export interface ExportOptions {
  delimiter?: string
  /** Write what the cells show (dates and numbers as formatted) instead of the raw values. Defaults to true. */
  formatted?: boolean
  /** Which part of the sheet; the used range when left out. */
  range?: Range
  /** The line ending. Defaults to "\r\n". */
  eol?: string
  /** Put an apostrophe before text that a spreadsheet would run as a formula. Defaults to true. */
  guard?: boolean
  locale?: FormatLocale
}

function field(value: string, d: string, guard: boolean, isText: boolean): string {
  let v = value
  if (guard && isText && /^[=+\-@\t\r]/.test(v)) v = "'" + v
  if (v === '' || !(v.includes(d) || /["\r\n]/.test(v) || /^\s|\s$/.test(v))) return v
  return '"' + v.replace(/"/g, '""') + '"'
}

/** The text of a range of a sheet as delimited fields. */
export function sheetToDelimited(wb: Workbook, sheet: Sheet, options: ExportOptions = {}): string {
  const d = options.delimiter ?? ','
  const eol = options.eol ?? '\r\n'
  const guard = options.guard !== false
  const formatted = options.formatted !== false
  const r = options.range ? normalise(options.range) : sheet.usedRange()
  if (!r) return ''
  const lines: string[] = []
  for (let row = r.r1; row <= r.r2; row++) {
    const fields: string[] = []
    for (let col = r.c1; col <= r.c2; col++) {
      const cell = sheet.get(row, col)
      if (!cell || (cell.v === undefined && cell.e === undefined)) {
        fields.push('')
        continue
      }
      const isText = typeof cell.v === 'string'
      if (formatted) fields.push(field(viewCell(wb, sheet, row, col, options.locale).text, d, guard, isText))
      else fields.push(field(cell.e ?? (typeof cell.v === 'boolean' ? (cell.v ? 'TRUE' : 'FALSE') : String(cell.v)), d, guard, isText))
    }
    lines.push(fields.join(d))
  }
  return lines.join(eol)
}

/** A range as tab-separated text, the form the clipboard takes between spreadsheets. */
export function rangeToTSV(wb: Workbook, sheet: Sheet, range: Range): string {
  return sheetToDelimited(wb, sheet, { delimiter: '\t', range, eol: '\n', guard: false })
}
