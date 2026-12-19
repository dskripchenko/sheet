import { clone } from './clone'
import type { Range } from './ref'
import { mergeStyle } from './style'
import type { CfRuleJSON, ColumnJSON, DefinedNameJSON, ErrorCode, LinkJSON, RowJSON, StyleJSON, ValidationJSON } from './types'
import { keyOf } from './ref'
import { Sheet, type Cell, type CellScalar, type Workbook } from './workbook'

/**
 * A cell as a change carries it. The style is spelled out, not an index into
 * the style table, so that another copy of the workbook can apply it.
 */
export interface CellData {
  v?: CellScalar
  f?: string
  e?: ErrorCode
  st?: StyleJSON
}

export interface ColumnData {
  w?: number
  hidden?: boolean
  st?: StyleJSON
}

export type SheetProp = 'hidden' | 'gridlines' | 'tabColor'

/**
 * One reversible change to a workbook. Every edit is a list of these: the same
 * list undoes the edit, redoes it, and carries it to another copy of the
 * workbook. Sheets are named by their name at the moment of the change.
 */
export type Delta =
  | { t: 'cell'; sheet: string; row: number; col: number; before?: CellData; after?: CellData }
  | { t: 'col'; sheet: string; col: number; before?: ColumnData; after?: ColumnData }
  | { t: 'row'; sheet: string; row: number; before?: RowJSON; after?: RowJSON }
  | { t: 'merges'; sheet: string; before: Range[]; after: Range[] }
  | { t: 'cf'; sheet: string; before: CfRuleJSON[]; after: CfRuleJSON[] }
  | { t: 'validations'; sheet: string; before: ValidationJSON[]; after: ValidationJSON[] }
  | { t: 'link'; sheet: string; row: number; col: number; before?: LinkJSON; after?: LinkJSON }
  | { t: 'freeze'; sheet: string; before: { rows: number; cols: number }; after: { rows: number; cols: number } }
  | { t: 'filter'; sheet: string; before?: Range; after?: Range }
  | { t: 'prop'; sheet: string; prop: SheetProp; before: boolean | string | undefined; after: boolean | string | undefined }
  | { t: 'addSheet'; name: string; at: number; props?: SheetProps }
  | { t: 'removeSheet'; name: string; at: number; props?: SheetProps }
  | { t: 'rename'; from: string; to: string }
  | { t: 'moveSheet'; from: number; to: number }
  | { t: 'names'; before: DefinedNameJSON[]; after: DefinedNameJSON[] }

export interface SheetProps {
  hidden?: boolean
  gridlines?: boolean
  tabColor?: string
}

export function cellToData(wb: Workbook, c: Cell | undefined): CellData | undefined {
  if (!c) return undefined
  const d: CellData = {}
  if (c.v !== undefined) d.v = c.v
  if (c.f !== undefined) d.f = c.f
  if (c.e !== undefined) d.e = c.e
  if (c.s) d.st = wb.styles.get(c.s)
  return d
}

export function dataToCell(wb: Workbook, d: CellData | undefined): Cell | undefined {
  if (!d) return undefined
  const c: Cell = { s: d.st ? wb.styles.intern(d.st) : 0 }
  if (d.v !== undefined) c.v = d.v
  if (d.f !== undefined) c.f = d.f
  if (d.e !== undefined) c.e = d.e
  return c
}

export function sameData(a: CellData | undefined, b: CellData | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.v === b.v && a.f === b.f && a.e === b.e && JSON.stringify(a.st ?? null) === JSON.stringify(b.st ?? null)
}

export function colToData(wb: Workbook, c: ColumnJSON | undefined): ColumnData | undefined {
  if (!c) return undefined
  const d: ColumnData = {}
  if (c.w !== undefined) d.w = c.w
  if (c.hidden) d.hidden = true
  if (c.s) d.st = wb.styles.get(c.s)
  return d
}

function dataToCol(wb: Workbook, d: ColumnData): ColumnJSON {
  const c: ColumnJSON = {}
  if (d.w !== undefined) c.w = d.w
  if (d.hidden) c.hidden = true
  if (d.st) c.s = wb.styles.intern(mergeStyle({}, d.st))
  return c
}

export function invert(d: Delta): Delta {
  switch (d.t) {
    case 'addSheet':
      return { ...d, t: 'removeSheet' }
    case 'removeSheet':
      return { ...d, t: 'addSheet' }
    case 'rename':
      return { t: 'rename', from: d.to, to: d.from }
    case 'moveSheet':
      return { t: 'moveSheet', from: d.to, to: d.from }
    default:
      return { ...d, before: d.after, after: d.before } as Delta
  }
}

export interface Applied {
  /** The sheet and cell, for a delta that changed a cell. */
  cell?: { sheet: Sheet; row: number; col: number }
  /** The change is not to one cell's content: sizes, layout, rules; the view must redraw. */
  structural: boolean
  /** Formulas must be read again: sheets or names changed. */
  rebuild?: boolean
}

/** Makes a change to the workbook. A change to a sheet that is not there is ignored. */
export function applyDelta(wb: Workbook, d: Delta): Applied {
  switch (d.t) {
    case 'addSheet': {
      const sheet = new Sheet(d.name)
      Object.assign(sheet, d.props ?? {})
      wb.sheets.splice(Math.min(d.at, wb.sheets.length), 0, sheet)
      return { structural: true, rebuild: true }
    }
    case 'removeSheet': {
      const i = wb.indexOf(d.name)
      if (i >= 0) wb.sheets.splice(i, 1)
      return { structural: true, rebuild: true }
    }
    case 'rename': {
      const s = wb.sheet(d.from)
      if (s) s.name = d.to
      return { structural: true, rebuild: true }
    }
    case 'moveSheet': {
      const [s] = wb.sheets.splice(d.from, 1)
      if (s) wb.sheets.splice(d.to, 0, s)
      return { structural: true, rebuild: true }
    }
    case 'names':
      wb.names = d.after.map((n) => ({ ...n }))
      return { structural: true, rebuild: true }
    default:
  }
  const sheet = wb.sheet(d.sheet)
  if (!sheet) return { structural: false }
  switch (d.t) {
    case 'cell': {
      sheet.set(d.row, d.col, dataToCell(wb, d.after))
      return { cell: { sheet, row: d.row, col: d.col }, structural: false }
    }
    case 'col':
      if (d.after) sheet.cols.set(d.col, dataToCol(wb, d.after))
      else sheet.cols.delete(d.col)
      return { structural: true }
    case 'row':
      if (d.after) sheet.rows.set(d.row, { ...d.after })
      else sheet.rows.delete(d.row)
      return { structural: true }
    case 'merges':
      sheet.merges = d.after.map((r) => ({ ...r }))
      return { structural: true }
    case 'cf':
      sheet.cf = d.after.map((r) => clone(r))
      return { structural: true }
    case 'validations':
      sheet.validations = d.after.map((v) => clone(v))
      return { structural: true }
    case 'link': {
      const key = keyOf(d.row, d.col)
      if (d.after) sheet.links.set(key, { ...d.after })
      else sheet.links.delete(key)
      return { structural: true }
    }
    case 'freeze':
      sheet.freeze = { ...d.after }
      return { structural: true }
    case 'filter':
      if (d.after) sheet.filter = { ...d.after }
      else delete sheet.filter
      return { structural: true }
    case 'prop': {
      const target = sheet as unknown as Record<string, unknown>
      if (d.after === undefined) {
        if (d.prop === 'gridlines') sheet.gridlines = true
        else if (d.prop === 'hidden') sheet.hidden = false
        else delete target[d.prop]
      } else target[d.prop] = d.after
      return { structural: true }
    }
  }
}
