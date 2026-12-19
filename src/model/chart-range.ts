import { printFormula, printRange } from '../formula/ast'
import { normalise, type Range } from './ref'
import type { ChartSeriesJSON } from './types'
import { MAX_SERIES } from './chart'
import type { Sheet } from './workbook'

type Scalar = string | number | boolean | null | undefined

export interface SeriesOptions {
  /** The first row (or column, when series run in rows) holds the series names. */
  header: boolean
  /** The first column (or row) holds the labels along the axis. */
  categories: boolean
  /** Series run along rows instead of down columns. */
  byRows?: boolean
}

/** The text of a reference to a range, fixed in place and qualified by the sheet, as a chart keeps it. */
export function chartRef(sheet: Sheet, r: Range): string {
  if (r.r1 === r.r2 && r.c1 === r.c2) return printFormula({ k: 'ref', sheet: sheet.name, row: r.r1, col: r.c1, rowAbs: true, colAbs: true })
  return printRange({ k: 'range', sheet: sheet.name, r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2, r1Abs: true, c1Abs: true, r2Abs: true, c2Abs: true })
}

/** Guesses whether a block has a header row and a label column: text where the data has numbers. */
export function detectOptions(r: Range, valueAt: (row: number, col: number) => Scalar): SeriesOptions {
  const range = normalise(r)
  const isText = (v: Scalar): boolean => typeof v === 'string' && v !== ''
  const isNumber = (v: Scalar): boolean => typeof v === 'number'
  const rows = range.r2 - range.r1 + 1
  const cols = range.c2 - range.c1 + 1
  let header = false
  if (rows > 1) {
    let text = 0
    let below = 0
    for (let c = range.c1; c <= range.c2; c++) {
      if (isText(valueAt(range.r1, c))) text++
      if (isNumber(valueAt(range.r1 + 1, c))) below++
    }
    header = text > 0 && below > 0 && text >= below - 1
  }
  let categories = false
  if (cols > 1) {
    const start = range.r1 + (header ? 1 : 0)
    let text = 0
    let total = 0
    for (let i = start; i <= range.r2; i++) {
      const v = valueAt(i, range.c1)
      if (v === undefined || v === null || v === '') continue
      total++
      if (isText(v)) text++
    }
    categories = total > 0 && text === total
  }
  return { header, categories }
}

/** The series for a block of cells. */
export function seriesFromRange(sheet: Sheet, r: Range, opts: SeriesOptions, valueAt?: (row: number, col: number) => Scalar): ChartSeriesJSON[] {
  const g = normalise(r)
  // A series with no number in it would draw nothing; a column of names or statuses is not one.
  const numeric = (b: Range): boolean => {
    if (!valueAt) return true
    for (let i = b.r1; i <= b.r2; i++) for (let j = b.c1; j <= b.c2; j++) if (typeof valueAt(i, j) === 'number') return true
    return false
  }
  const out: ChartSeriesJSON[] = []
  if (!opts.byRows) {
    const r1 = g.r1 + (opts.header ? 1 : 0)
    if (r1 > g.r2) return out
    const first = g.c1 + (opts.categories ? 1 : 0)
    const cat = opts.categories ? chartRef(sheet, { r1, c1: g.c1, r2: g.r2, c2: g.c1 }) : undefined
    for (let c = first; c <= g.c2 && out.length < MAX_SERIES; c++) {
      if (!numeric({ r1, c1: c, r2: g.r2, c2: c })) continue
      const s: ChartSeriesJSON = { values: chartRef(sheet, { r1, c1: c, r2: g.r2, c2: c }) }
      if (opts.header) s.nameRef = chartRef(sheet, { r1: g.r1, c1: c, r2: g.r1, c2: c })
      if (cat) s.categories = cat
      out.push(s)
    }
  } else {
    const c1 = g.c1 + (opts.header ? 1 : 0)
    if (c1 > g.c2) return out
    const first = g.r1 + (opts.categories ? 1 : 0)
    const cat = opts.categories ? chartRef(sheet, { r1: g.r1, c1, r2: g.r1, c2: g.c2 }) : undefined
    for (let row = first; row <= g.r2 && out.length < MAX_SERIES; row++) {
      if (!numeric({ r1: row, c1, r2: row, c2: g.c2 })) continue
      const s: ChartSeriesJSON = { values: chartRef(sheet, { r1: row, c1, r2: row, c2: g.c2 }) }
      if (opts.header) s.nameRef = chartRef(sheet, { r1: row, c1: g.c1, r2: row, c2: g.c1 })
      if (cat) s.categories = cat
      out.push(s)
    }
  }
  return out
}
