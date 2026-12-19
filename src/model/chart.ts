import type { Engine } from '../formula/engine'
import { parseFormula } from '../formula/parse'
import { MAX_COLS, MAX_ROWS, type Range } from './ref'
import { CHART_TYPES, SheetError, type ChartJSON, type ChartSeriesJSON } from './types'
import { viewCell } from './view'
import type { Sheet, Workbook } from './workbook'

const COLOR = /^[0-9A-Fa-f]{6}$/
const ID = /^[A-Za-z0-9_-]{1,40}$/
export const MAX_CHARTS = 50
export const MAX_SERIES = 40
const MAX_POINTS = 5000

function text(x: unknown, what: string, max: number): string {
  if (typeof x !== 'string' || x.length > max) throw new SheetError(`${what} must be text of up to ${max} characters`)
  return x
}

function int(x: unknown, what: string, min: number, max: number): number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < min || x > max) throw new SheetError(`${what} must be a whole number from ${min} to ${max}`)
  return x
}

function range(x: unknown, what: string): string {
  const s = text(x, what, 300)
  let ast
  try {
    ast = parseFormula(s)
  } catch {
    throw new SheetError(`${what} must be a range such as Sheet1!A1:B9`)
  }
  if (ast.k !== 'range' && ast.k !== 'ref') throw new SheetError(`${what} must be a range such as Sheet1!A1:B9`)
  return s
}

function parseSeries(x: unknown, where: string): ChartSeriesJSON {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new SheetError(`${where} must be an object`)
  const o = x as Record<string, unknown>
  const out: ChartSeriesJSON = { values: range(o.values, `${where}.values`) }
  if (o.name !== undefined) out.name = text(o.name, `${where}.name`, 255)
  if (o.nameRef !== undefined) out.nameRef = range(o.nameRef, `${where}.nameRef`)
  if (o.categories !== undefined) out.categories = range(o.categories, `${where}.categories`)
  if (o.color !== undefined) {
    if (typeof o.color !== 'string' || !COLOR.test(o.color)) throw new SheetError(`${where}.color must be a colour`)
    out.color = o.color.toUpperCase()
  }
  return out
}

/** Checks a chart that may come from anywhere and returns a clean copy. */
export function parseChart(x: unknown, where = 'chart'): ChartJSON {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new SheetError(`${where} must be an object`)
  const o = x as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID.test(o.id)) throw new SheetError(`${where}.id must be letters, digits, - or _`)
  if (typeof o.type !== 'string' || !(CHART_TYPES as readonly string[]).includes(o.type)) throw new SheetError(`${where}.type is not a chart type`)
  if (!Array.isArray(o.series) || o.series.length > MAX_SERIES) throw new SheetError(`${where}.series must be a list of up to ${MAX_SERIES}`)
  const at = o.at as Record<string, unknown> | undefined
  if (typeof at !== 'object' || at === null) throw new SheetError(`${where}.at must be a position`)
  const out: ChartJSON = {
    id: o.id,
    type: o.type as ChartJSON['type'],
    series: o.series.map((s, i) => parseSeries(s, `${where}.series[${i}]`)),
    at: { row: int(at.row, `${where}.at.row`, 0, MAX_ROWS - 1), col: int(at.col, `${where}.at.col`, 0, MAX_COLS - 1) },
    w: int(o.w, `${where}.w`, 80, 4000),
    h: int(o.h, `${where}.h`, 60, 4000),
  }
  if (at.dx !== undefined) out.at.dx = int(at.dx, `${where}.at.dx`, 0, 4000)
  if (at.dy !== undefined) out.at.dy = int(at.dy, `${where}.at.dy`, 0, 4000)
  // An empty title means none, so an edit can clear one with a value that survives JSON.
  for (const k of ['title', 'xTitle', 'yTitle'] as const) {
    if (o[k] === undefined) continue
    const v = text(o[k], `${where}.${k}`, 255)
    if (v !== '') out[k] = v
  }
  if (o.stacked === true) out.stacked = true
  if (o.smooth === true) out.smooth = true
  if (o.legend !== undefined) {
    if (o.legend !== 'right' && o.legend !== 'bottom' && o.legend !== 'top' && o.legend !== 'none') throw new SheetError(`${where}.legend is not a position`)
    out.legend = o.legend
  }
  return out
}

export function parseCharts(x: unknown): ChartJSON[] {
  if (!Array.isArray(x)) throw new SheetError('charts must be a list')
  if (x.length > MAX_CHARTS) throw new SheetError(`A sheet holds at most ${MAX_CHARTS} charts`)
  const seen = new Set<string>()
  return x.map((c, i) => {
    const chart = parseChart(c, `charts[${i}]`)
    if (seen.has(chart.id)) throw new SheetError(`Two charts have the id "${chart.id}"`)
    seen.add(chart.id)
    return chart
  })
}

/** An id not used by the sheet's charts. */
export function freshChartId(charts: readonly ChartJSON[]): string {
  for (let i = charts.length + 1; ; i++) if (!charts.some((c) => c.id === 'chart' + i)) return 'chart' + i
}

// What a chart plots

export interface ChartSeriesData {
  name: string
  /** One value per category; `null` where the cell is not a number. */
  values: (number | null)[]
  color?: string
}

export interface ChartData {
  /** The labels along the category axis. */
  categories: string[]
  /** For a scatter chart: the X value of every point. */
  xs: (number | null)[]
  series: ChartSeriesData[]
}

export function resolveRange(wb: Workbook, ref: string, owner: Sheet): { sheet: Sheet; range: Range } | undefined {
  let ast
  try {
    ast = parseFormula(ref)
  } catch {
    return undefined
  }
  if (ast.k !== 'range' && ast.k !== 'ref') return undefined
  const sheet = ast.sheet === undefined ? owner : wb.sheet(ast.sheet)
  if (!sheet) return undefined
  return { sheet, range: ast.k === 'ref' ? { r1: ast.row, c1: ast.col, r2: ast.row, c2: ast.col } : { r1: ast.r1, c1: ast.c1, r2: ast.r2, c2: ast.c2 } }
}

interface At {
  sheet: Sheet
  row: number
  col: number
}

function cellsOf(r: { sheet: Sheet; range: Range }): At[] {
  const out: At[] = []
  const { range, sheet } = r
  for (let row = range.r1; row <= range.r2; row++) {
    for (let col = range.c1; col <= range.c2; col++) {
      if (out.length >= MAX_POINTS) return out
      if (sheet.rows.get(row)?.hidden || sheet.cols.get(col)?.hidden) continue
      out.push({ sheet, row, col })
    }
  }
  return out
}

/** Reads the numbers and labels a chart shows from the cells it points to. Hidden rows and columns are left out, as a spreadsheet does. */
export function chartData(wb: Workbook, engine: Engine, owner: Sheet, chart: ChartJSON): ChartData {
  const numberAt = (c: At): number | null => {
    const v = engine.valueAt(c.sheet, c.row, c.col)
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const textAt = (c: At): string => viewCell(wb, c.sheet, c.row, c.col).text
  const series: ChartSeriesData[] = []
  let categories: string[] = []
  let xs: (number | null)[] = []
  let longest = 0
  chart.series.forEach((s, i) => {
    const r = resolveRange(wb, s.values, owner)
    const values = r ? cellsOf(r).map(numberAt) : []
    longest = Math.max(longest, values.length)
    let name = s.name ?? `Series ${i + 1}`
    if (s.nameRef) {
      const n = resolveRange(wb, s.nameRef, owner)
      const first = n && cellsOf(n)[0]
      if (first) name = textAt(first) || name
    }
    series.push({ name, values, ...(s.color ? { color: s.color } : {}) })
    if (categories.length === 0) {
      const cats = s.categories ? resolveRange(wb, s.categories, owner) : undefined
      if (cats) {
        const cells = cellsOf(cats)
        categories = cells.map(textAt)
        xs = cells.map(numberAt)
      }
    }
  })
  const n = Math.max(longest, categories.length)
  while (categories.length < n) categories.push(String(categories.length + 1))
  while (xs.length < n) xs.push(xs.length + 1)
  return { categories: categories.slice(0, n), xs: xs.slice(0, n), series }
}
