import { clone } from './clone'
import type { Range } from './ref'
import { mergeStyle } from './style'
import type { CfRuleJSON, ChartJSON, ColumnJSON, DefinedNameJSON, ErrorCode, LinkJSON, RowJSON, StyleJSON, ValidationJSON } from './types'
import { keyOf, posOfKey } from './ref'
import { MAX_SHEETS, Sheet, type Cell, type CellScalar, type Workbook } from './workbook'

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
  | { t: 'charts'; sheet: string; before: ChartJSON[]; after: ChartJSON[] }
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

/**
 * The change with its `before` read from the workbook as it is now. A change
 * taken from history or from another copy may have been made against another
 * state; taking it back must restore what is really there.
 */
export function withBefore(wb: Workbook, d: Delta): Delta {
  switch (d.t) {
    case 'names':
      return { ...d, before: wb.names.map((n) => ({ ...n })) }
    case 'removeSheet': {
      const s = wb.sheet(d.name)
      if (!s) return d
      const props: SheetProps = {}
      if (s.hidden) props.hidden = true
      if (!s.gridlines) props.gridlines = false
      if (s.tabColor) props.tabColor = s.tabColor
      return { ...d, at: wb.sheets.indexOf(s), props }
    }
    case 'addSheet':
    case 'rename':
    case 'moveSheet':
      return d
    default:
  }
  const sheet = wb.sheet(d.sheet)
  if (!sheet) return d
  switch (d.t) {
    case 'cell': {
      const out: Delta = { ...d }
      const before = cellToData(wb, sheet.get(d.row, d.col))
      if (before) out.before = before
      else delete out.before
      return out
    }
    case 'col': {
      const out: Delta = { ...d }
      const before = colToData(wb, sheet.cols.get(d.col))
      if (before) out.before = before
      else delete out.before
      return out
    }
    case 'row': {
      const out: Delta = { ...d }
      const before = sheet.rows.get(d.row)
      if (before) out.before = { ...before }
      else delete out.before
      return out
    }
    case 'merges':
      return { ...d, before: sheet.merges.map((r) => ({ ...r })) }
    case 'cf':
      return { ...d, before: clone(sheet.cf) }
    case 'validations':
      return { ...d, before: clone(sheet.validations) }
    case 'charts':
      return { ...d, before: clone(sheet.charts) }
    case 'link': {
      const out: Delta = { ...d }
      const before = sheet.links.get(keyOf(d.row, d.col))
      if (before) out.before = { ...before }
      else delete out.before
      return out
    }
    case 'freeze':
      return { ...d, before: { ...sheet.freeze } }
    case 'filter': {
      const out: Delta = { ...d }
      if (sheet.filter) out.before = { ...sheet.filter }
      else delete out.before
      return out
    }
    case 'prop': {
      const before = d.prop === 'tabColor' ? sheet.tabColor : d.prop === 'hidden' ? sheet.hidden : sheet.gridlines
      return { ...d, before }
    }
  }
}

/**
 * The changes that empty a sheet. A removed sheet is emptied first so that
 * taking the removal back also brings its content back.
 */
export function clearingDeltas(wb: Workbook, name: string): Delta[] {
  const sheet = wb.sheet(name)
  if (!sheet) return []
  const out: Delta[] = []
  for (const [key, cell] of sheet.cells) {
    const p = posOfKey(key)
    out.push({ t: 'cell', sheet: name, row: p.row, col: p.col, before: cellToData(wb, cell) })
  }
  for (const [col, c] of sheet.cols) out.push({ t: 'col', sheet: name, col, before: colToData(wb, c) })
  for (const [row, r] of sheet.rows) out.push({ t: 'row', sheet: name, row, before: { ...r } })
  for (const [key, l] of sheet.links) {
    const p = posOfKey(key)
    out.push({ t: 'link', sheet: name, row: p.row, col: p.col, before: { ...l } })
  }
  if (sheet.merges.length) out.push({ t: 'merges', sheet: name, before: sheet.merges.map((r) => ({ ...r })), after: [] })
  if (sheet.cf.length) out.push({ t: 'cf', sheet: name, before: clone(sheet.cf), after: [] })
  if (sheet.validations.length) out.push({ t: 'validations', sheet: name, before: clone(sheet.validations), after: [] })
  if (sheet.charts.length) out.push({ t: 'charts', sheet: name, before: clone(sheet.charts), after: [] })
  if (sheet.freeze.rows || sheet.freeze.cols) out.push({ t: 'freeze', sheet: name, before: { ...sheet.freeze }, after: { rows: 0, cols: 0 } })
  if (sheet.filter) out.push({ t: 'filter', sheet: name, before: { ...sheet.filter } })
  return out
}

/**
 * Whether a change can be made to this workbook. A batch of exact changes
 * (an undo, or one from another copy) may have been made against a workbook
 * that has since lost or gained a sheet; applying it would break the
 * workbook, so such a batch is dropped as a whole.
 */
export function feasible(wb: Workbook, d: Delta): boolean {
  switch (d.t) {
    case 'addSheet':
      return !wb.sheet(d.name) && wb.sheets.length < MAX_SHEETS
    case 'removeSheet':
      return wb.sheets.length > 1 && !!wb.sheet(d.name)
    case 'rename':
      return !!wb.sheet(d.from) && (d.from.toLowerCase() === d.to.toLowerCase() || !wb.sheet(d.to))
    case 'moveSheet':
      return d.from >= 0 && d.from < wb.sheets.length && d.to >= 0 && d.to < wb.sheets.length
    case 'names':
      return true
    default:
      return !!wb.sheet(d.sheet)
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
      const sheet = wb.adopt(new Sheet(d.name))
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
    case 'charts':
      sheet.charts = d.after.map((c) => clone(c))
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
