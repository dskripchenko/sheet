import { parseCharts } from './chart'
import { clone } from './clone'
import { MAX_COLS, MAX_ROWS, colIndex, colName, keyOf, normalise, parseCell, parseRange, posOfKey, rangeName, type Pos, type Range } from './ref'
import { checkRuleCount, parseCfRule, parseLink, parseValidation } from './rules'
import { StyleTable, parseStyle, styleKey } from './style'
import {
  SheetError,
  isErrorCode,
  type CellJSON,
  type CfRuleJSON,
  type ChartJSON,
  type ColumnJSON,
  type LinkJSON,
  type ValidationJSON,
  type DefinedNameJSON,
  type ErrorCode,
  type RowJSON,
  type SheetJSON,
  type StyleJSON,
  type WorkbookJSON,
} from './types'

/** The width of a column nobody sized, in the unit files use: 64 pixels at 7 pixels to a character. */
export const DEFAULT_COLUMN_WIDTH = 64 / 7
export const DEFAULT_ROW_HEIGHT = 15
export const MAX_SHEETS = 255
const MAX_CELLS = 5_000_000
const BAD_SHEET_NAME = /[[\]:*?/\\]/

export type CellScalar = number | string | boolean

/** What a cell holds in memory. `s` is always set; 0 is the default style. */
export interface Cell {
  v?: CellScalar
  f?: string
  e?: ErrorCode
  s: number
}

export function isBlank(c: Cell | undefined): boolean {
  return !c || (c.v === undefined && c.f === undefined && c.e === undefined)
}


export class Sheet {
  /** Identifies the sheet within its workbook for as long as the program runs, through renames and moves; it is not saved. */
  id = 0
  readonly cells = new Map<number, Cell>()
  readonly cols = new Map<number, ColumnJSON>()
  readonly rows = new Map<number, RowJSON>()
  merges: Range[] = []
  cf: CfRuleJSON[] = []
  validations: ValidationJSON[] = []
  charts: ChartJSON[] = []
  links = new Map<number, LinkJSON>()
  freeze = { rows: 0, cols: 0 }
  filter?: Range
  hidden = false
  gridlines = true
  tabColor?: string

  constructor(public name: string) {}

  get(row: number, col: number): Cell | undefined {
    return this.cells.get(keyOf(row, col))
  }

  /** Stores a cell, or removes it when `cell` is `undefined` or empty and unstyled. */
  set(row: number, col: number, cell: Cell | undefined): void {
    const key = keyOf(row, col)
    if (!cell || (isBlank(cell) && cell.s === 0)) this.cells.delete(key)
    else this.cells.set(key, cell)
  }

  /** The smallest range holding every cell that has content or a style; `undefined` for an empty sheet. */
  extent(): Range | undefined {
    let r: Range | undefined
    for (const key of this.cells.keys()) {
      const { row, col } = posOfKey(key)
      r = r ? { r1: Math.min(r.r1, row), c1: Math.min(r.c1, col), r2: Math.max(r.r2, row), c2: Math.max(r.c2, col) } : { r1: row, c1: col, r2: row, c2: col }
    }
    return r
  }

  /** The smallest range holding every cell that has a value or a formula. */
  usedRange(): Range | undefined {
    let r: Range | undefined
    for (const [key, cell] of this.cells) {
      if (isBlank(cell)) continue
      const { row, col } = posOfKey(key)
      r = r ? { r1: Math.min(r.r1, row), c1: Math.min(r.c1, col), r2: Math.max(r.r2, row), c2: Math.max(r.c2, col) } : { r1: row, c1: col, r2: row, c2: col }
    }
    return r
  }

  colWidth(col: number): number {
    return this.cols.get(col)?.w ?? DEFAULT_COLUMN_WIDTH
  }

  rowHeight(row: number): number {
    return this.rows.get(row)?.h ?? DEFAULT_ROW_HEIGHT
  }

  isColHidden(col: number): boolean {
    return this.cols.get(col)?.hidden === true
  }

  isRowHidden(row: number): boolean {
    return this.rows.get(row)?.hidden === true
  }

  /** The merged range that has this cell as its top left corner or contains it. */
  mergeAt(p: Pos): Range | undefined {
    return this.merges.find((m) => p.row >= m.r1 && p.row <= m.r2 && p.col >= m.c1 && p.col <= m.c2)
  }
}

export class Workbook {
  sheets: Sheet[] = []
  private lastSheetId = 0
  styles = new StyleTable()
  names: DefinedNameJSON[] = []
  date1904 = false
  props: { title?: string; creator?: string } = {}

  /** Gives a new sheet its id; ids are not reused, so a removed sheet's id never names another sheet. */
  adopt(sheet: Sheet): Sheet {
    sheet.id = ++this.lastSheetId
    return sheet
  }

  sheet(name: string): Sheet | undefined {
    const n = name.toLowerCase()
    return this.sheets.find((s) => s.name.toLowerCase() === n)
  }

  indexOf(name: string): number {
    const n = name.toLowerCase()
    return this.sheets.findIndex((s) => s.name.toLowerCase() === n)
  }

  addSheet(name: string, at?: number): Sheet {
    checkSheetName(name, this.sheets.map((s) => s.name))
    if (this.sheets.length >= MAX_SHEETS) throw new SheetError(`A workbook holds at most ${MAX_SHEETS} sheets`)
    const sheet = this.adopt(new Sheet(name))
    this.sheets.splice(at ?? this.sheets.length, 0, sheet)
    return sheet
  }

  /** The style a cell has. */
  styleOf(cell: Cell | undefined): StyleJSON {
    return this.styles.get(cell?.s ?? 0)
  }

  /** A name for a new sheet: "Sheet1", "Sheet2", … */
  freshSheetName(base = 'Sheet'): string {
    for (let i = this.sheets.length + 1; ; i++) {
      const name = base + i
      if (!this.sheet(name)) return name
    }
  }

  toJSON(): WorkbookJSON {
    const out: WorkbookJSON = { version: 1, sheets: this.sheets.map((s) => sheetToJSON(s)) }
    if (this.styles.size > 1) out.styles = this.styles.toJSON()
    if (this.names.length) out.names = this.names.map((n) => ({ ...n }))
    if (this.date1904) out.date1904 = true
    if (Object.keys(this.props).length) out.props = { ...this.props }
    return out
  }

  static empty(sheetName = 'Sheet1'): Workbook {
    const wb = new Workbook()
    wb.addSheet(sheetName)
    return wb
  }
}

export function checkSheetName(name: string, existing: readonly string[] = []): void {
  if (name.length < 1 || name.length > 31) throw new SheetError('A sheet name has 1 to 31 characters')
  if (BAD_SHEET_NAME.test(name)) throw new SheetError('A sheet name cannot contain [ ] : * ? / \\')
  if (name.startsWith("'") || name.endsWith("'")) throw new SheetError("A sheet name cannot start or end with '")
  if (existing.some((n) => n.toLowerCase() === name.toLowerCase())) throw new SheetError(`There is already a sheet named "${name}"`)
}

function sheetToJSON(s: Sheet): SheetJSON {
  const out: SheetJSON = { name: s.name }
  const keys = [...s.cells.keys()].sort((a, b) => a - b)
  if (keys.length) {
    out.cells = {}
    for (const key of keys) {
      const { row, col } = posOfKey(key)
      const c = s.cells.get(key)!
      const j: CellJSON = {}
      if (c.v !== undefined) j.v = c.v
      if (c.f !== undefined) j.f = c.f
      if (c.e !== undefined) j.e = c.e
      if (c.s) j.s = c.s
      out.cells[colName(col) + (row + 1)] = j
    }
  }
  if (s.cols.size) {
    out.cols = {}
    for (const [c, info] of [...s.cols].sort(([a], [b]) => a - b)) out.cols[colName(c)] = { ...info }
  }
  if (s.rows.size) {
    out.rows = {}
    for (const [r, info] of [...s.rows].sort(([a], [b]) => a - b)) out.rows[String(r + 1)] = { ...info }
  }
  if (s.merges.length) out.merges = s.merges.map(rangeName)
  if (s.cf.length) out.cf = s.cf.map((r) => clone(r))
  if (s.validations.length) out.validations = s.validations.map((v) => clone(v))
  if (s.charts.length) out.charts = s.charts.map((c) => clone(c))
  if (s.links.size) {
    out.links = {}
    for (const [key, link] of [...s.links].sort(([a], [b]) => a - b)) {
      const { row, col } = posOfKey(key)
      out.links[colName(col) + (row + 1)] = { ...link }
    }
  }
  if (s.freeze.rows || s.freeze.cols) {
    out.freeze = {}
    if (s.freeze.rows) out.freeze.rows = s.freeze.rows
    if (s.freeze.cols) out.freeze.cols = s.freeze.cols
  }
  if (s.filter) out.filter = rangeName(s.filter)
  if (s.hidden) out.hidden = true
  if (!s.gridlines) out.gridlines = false
  if (s.tabColor) out.tabColor = s.tabColor
  return out
}

function obj(x: unknown, what: string): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new SheetError(`${what} must be an object`)
  return x as Record<string, unknown>
}

function num(x: unknown, what: string, min: number, max: number): number {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max) throw new SheetError(`${what} must be a number from ${min} to ${max}`)
  return x
}

function parseCellJSON(x: unknown, where: string, styleCount: number): Cell {
  const o = obj(x, where)
  const cell: Cell = { s: 0 }
  if (o.v !== undefined) {
    if (typeof o.v === 'number') {
      if (!Number.isFinite(o.v)) throw new SheetError(`${where}.v must be a finite number`)
    } else if (typeof o.v !== 'string' && typeof o.v !== 'boolean') throw new SheetError(`${where}.v must be a number, a string or a boolean`)
    cell.v = o.v
  }
  if (o.f !== undefined) {
    if (typeof o.f !== 'string' || o.f === '' || o.f.length > 8192) throw new SheetError(`${where}.f must be a formula of up to 8192 characters`)
    cell.f = o.f
  }
  if (o.e !== undefined) {
    if (!isErrorCode(o.e)) throw new SheetError(`${where}.e is not an error value`)
    cell.e = o.e
    delete cell.v
  }
  if (o.s !== undefined) {
    if (!Number.isInteger(o.s) || (o.s as number) < 0 || (o.s as number) >= styleCount) throw new SheetError(`${where}.s is not a known style`)
    cell.s = o.s as number
  }
  return cell
}

function parseSheet(x: unknown, i: number, styleCount: number, taken: string[], budget: { cells: number }): Sheet {
  const o = obj(x, `sheets[${i}]`)
  if (typeof o.name !== 'string') throw new SheetError(`sheets[${i}].name must be text`)
  checkSheetName(o.name, taken)
  const sheet = new Sheet(o.name)
  if (o.cells !== undefined) {
    for (const [ref, c] of Object.entries(obj(o.cells, `sheets[${i}].cells`))) {
      const p = parseCell(ref)
      if (!p || p.colAbs || p.rowAbs) throw new SheetError(`"${ref}" is not a cell name`)
      if (++budget.cells > MAX_CELLS) throw new SheetError(`A workbook holds at most ${MAX_CELLS} cells`)
      sheet.cells.set(keyOf(p.row, p.col), parseCellJSON(c, `${o.name}!${ref}`, styleCount))
    }
  }
  if (o.cols !== undefined) {
    for (const [name, c] of Object.entries(obj(o.cols, 'cols'))) {
      const col = colIndex(name)
      if (col === undefined) throw new SheetError(`"${name}" is not a column`)
      const co = obj(c, `cols.${name}`)
      const info: ColumnJSON = {}
      if (co.w !== undefined) info.w = num(co.w, `cols.${name}.w`, 0, 255)
      if (co.hidden === true) info.hidden = true
      if (co.s !== undefined) info.s = num(co.s, `cols.${name}.s`, 0, styleCount - 1)
      sheet.cols.set(col, info)
    }
  }
  if (o.rows !== undefined) {
    for (const [name, r] of Object.entries(obj(o.rows, 'rows'))) {
      const row = Number(name) - 1
      if (!Number.isInteger(row) || row < 0 || row >= MAX_ROWS) throw new SheetError(`"${name}" is not a row`)
      const ro = obj(r, `rows.${name}`)
      const info: RowJSON = {}
      if (ro.h !== undefined) info.h = num(ro.h, `rows.${name}.h`, 0, 409)
      if (ro.hidden === true) info.hidden = true
      sheet.rows.set(row, info)
    }
  }
  if (o.merges !== undefined) {
    if (!Array.isArray(o.merges)) throw new SheetError('merges must be a list')
    for (const m of o.merges) {
      const r = typeof m === 'string' ? parseRange(m) : undefined
      if (!r || (r.r1 === r.r2 && r.c1 === r.c2)) throw new SheetError(`"${String(m)}" is not a range to merge`)
      if (sheet.merges.some((e) => e.r1 <= r.r2 && r.r1 <= e.r2 && e.c1 <= r.c2 && r.c1 <= e.c2)) throw new SheetError(`"${String(m)}" overlaps another merged range`)
      sheet.merges.push(r)
    }
  }
  if (o.cf !== undefined) {
    if (!Array.isArray(o.cf)) throw new SheetError('cf must be a list')
    checkRuleCount(o.cf.length, 'conditional formats')
    sheet.cf = o.cf.map((r, k) => parseCfRule(r, k))
  }
  if (o.validations !== undefined) {
    if (!Array.isArray(o.validations)) throw new SheetError('validations must be a list')
    checkRuleCount(o.validations.length, 'validations')
    sheet.validations = o.validations.map((v, k) => parseValidation(v, k))
  }
  if (o.charts !== undefined) sheet.charts = parseCharts(o.charts)
  if (o.links !== undefined) {
    for (const [ref, l] of Object.entries(obj(o.links, 'links'))) {
      const p = parseCell(ref)
      if (!p || p.colAbs || p.rowAbs) throw new SheetError(`"${ref}" is not a cell name`)
      sheet.links.set(keyOf(p.row, p.col), parseLink(l, `links.${ref}`))
    }
  }
  if (o.freeze !== undefined) {
    const fo = obj(o.freeze, 'freeze')
    sheet.freeze = { rows: fo.rows === undefined ? 0 : num(fo.rows, 'freeze.rows', 0, MAX_ROWS - 1), cols: fo.cols === undefined ? 0 : num(fo.cols, 'freeze.cols', 0, MAX_COLS - 1) }
  }
  if (o.filter !== undefined) {
    const r = typeof o.filter === 'string' ? parseRange(o.filter) : undefined
    if (!r) throw new SheetError('filter must be a range')
    sheet.filter = normalise(r)
  }
  if (o.hidden === true) sheet.hidden = true
  if (o.gridlines === false) sheet.gridlines = false
  if (o.tabColor !== undefined) {
    if (typeof o.tabColor !== 'string' || !/^[0-9A-Fa-f]{6}$/.test(o.tabColor)) throw new SheetError('tabColor must be a colour')
    sheet.tabColor = o.tabColor.toUpperCase()
  }
  return sheet
}

/**
 * Builds a workbook from JSON that may come from anywhere. It refuses what it
 * does not understand instead of guessing, and returns a copy: later changes to
 * the input do not reach the workbook.
 */
export function parseWorkbook(input: unknown): Workbook {
  const o = obj(input, 'A workbook')
  if (o.version !== 1) throw new SheetError('Unsupported workbook version')
  if (!Array.isArray(o.sheets) || o.sheets.length < 1) throw new SheetError('A workbook needs at least one sheet')
  if (o.sheets.length > MAX_SHEETS) throw new SheetError(`A workbook holds at most ${MAX_SHEETS} sheets`)

  const wb = new Workbook()
  const rawStyles = o.styles === undefined ? [{}] : o.styles
  if (!Array.isArray(rawStyles) || rawStyles.length < 1 || rawStyles.length > 65_000) throw new SheetError('styles must be a list')
  const styles = rawStyles.map((s) => parseStyle(s))
  if (styleKey(styles[0]!) !== '{}') throw new SheetError('styles[0] must be the empty style')
  wb.styles = StyleTable.from(styles)
  if (wb.styles.size !== styles.length) throw new SheetError('styles must not repeat')

  const budget = { cells: 0 }
  const taken: string[] = []
  o.sheets.forEach((s: unknown, i: number) => {
    const sheet = parseSheet(s, i, styles.length, taken, budget)
    taken.push(sheet.name)
    wb.sheets.push(wb.adopt(sheet))
  })
  if (wb.sheets.every((s) => s.hidden)) throw new SheetError('A workbook needs a visible sheet')

  if (o.names !== undefined) {
    if (!Array.isArray(o.names)) throw new SheetError('names must be a list')
    for (const n of o.names) {
      const no = obj(n, 'A name')
      if (typeof no.name !== 'string' || !/^[A-Za-z_\\][A-Za-z0-9_.]*$/.test(no.name) || parseCell(no.name)) throw new SheetError('A defined name is not valid')
      if (typeof no.ref !== 'string' || no.ref === '') throw new SheetError('A defined name needs a reference')
      const out: DefinedNameJSON = { name: no.name, ref: no.ref }
      if (typeof no.sheet === 'string') out.sheet = no.sheet
      wb.names.push(out)
    }
  }
  if (o.date1904 === true) wb.date1904 = true
  if (o.props !== undefined) {
    const po = obj(o.props, 'props')
    if (typeof po.title === 'string') wb.props.title = po.title
    if (typeof po.creator === 'string') wb.props.creator = po.creator
  }
  return wb
}
