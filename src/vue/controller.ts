import { ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import type { Presence } from '../collab/types'
import { parseDelimited } from '../codec/csv'
import type { FormatLocale } from '../format/numfmt'
import { rangeToHtml } from '../grid/clipboard'
import { findCells, replaceIn, type FindOptions } from '../grid/find'
import { applyCriteria, criteriaFromHidden, type FilterCriteria } from '../grid/filter'
import { changeDecimals, presets, type FormatPresets } from '../grid/formats'
import { GridLayout } from '../grid/layout'
import { currentRegion } from '../grid/region'
import { advance, current, extendTo, jump, move, selectAll, selectCell, selectCols, selectRows, type Selection } from '../grid/selection'
import { CfEvaluator, type CfResult } from '../model/cf'
import { interpretInput } from '../model/interpret'
import { isSafeUrl } from '../model/rules'
import { MAX_COLS, MAX_ROWS, colName, keyOf, inRange, normalise, posOfKey, rangeName, type Pos, type Range } from '../model/ref'
import { Session, type BorderMode, type ChangeEvent, type Clip, type PasteMode } from '../model/session'
import { chartData } from '../model/chart'
import { parseFormula } from '../formula/parse'
import { walk } from '../formula/ast'
import { SheetError, type ChartJSON, type LinkJSON, type StyleJSON } from '../model/types'
import { renderChart } from '../chart/render'
import { checkInput, listItems, validationAt } from '../model/validation'
import { inputText, viewCell, type CellView } from '../model/view'
import { Workbook, type Sheet } from '../model/workbook'
import { rangeToTSV } from '../codec/csv'
import { fitRows } from './fit'
import { DEFAULT_SIZE, textWidth } from './measure'
import { isErrorValue } from './values'
import type { SheetLabels } from './labels'

export interface EditState {
  sheet: Sheet
  row: number
  col: number
  text: string
  /** Where the person is typing: in the cell or in the formula bar. */
  from: 'grid' | 'bar'
  /** Enter mode: arrow keys leave the cell. Edit mode: they move the caret. */
  mode: 'enter' | 'edit'
}

export interface RenderCell extends CellView {
  bar?: CfResult['bar']
  icon?: CfResult['icon']
  link?: LinkJSON
}

export interface MenuState {
  x: number
  y: number
  kind: 'cell' | 'row' | 'col' | 'corner'
}

export interface DropdownState {
  row: number
  col: number
  x: number
  y: number
  width: number
  items: string[]
}

export interface FilterMenuState {
  col: number
  x: number
  y: number
}

export type DialogName = 'conditional' | 'validation' | 'link' | 'chart' | null

export interface ControllerOptions {
  labels: SheetLabels
  readOnly?: boolean
  formatLocale?: FormatLocale
  currency?: string
  /** Called to ask a yes/no question; defaults to the browser's `confirm`. */
  confirm?: (message: string) => boolean
}

interface ClipState {
  clip: Clip
  text: string
  cut: boolean
}

const norm = (t: string): string => t.replace(/\r\n?/g, '\n').replace(/\n$/, '')

/**
 * Everything the editor remembers besides the workbook: which sheet is open,
 * the selection, a cell being edited, the clipboard and the dialogs. The
 * components only draw this and call it.
 */
export class SheetController {
  readonly version = ref(0)
  readonly layoutStamp = ref(0)
  readonly readOnly: Ref<boolean>
  readonly sheet: ShallowRef<Sheet>
  readonly selection: ShallowRef<Selection>
  readonly layout: ShallowRef<GridLayout>
  readonly edit = shallowRef<EditState | null>(null)
  readonly editSeq = ref(0)
  readonly clipMark = shallowRef<{ sheet: Sheet; range: Range; cut: boolean } | null>(null)
  readonly dragPreview = shallowRef<Range | null>(null)
  readonly guide = shallowRef<{ axis: 'col' | 'row'; at: number } | null>(null)
  readonly menu = shallowRef<MenuState | null>(null)
  readonly dropdown = shallowRef<DropdownState | null>(null)
  readonly filterMenu = shallowRef<FilterMenuState | null>(null)
  readonly dialog = ref<DialogName>(null)
  readonly selectedChart = ref<string | null>(null)
  /** A chart being moved or resized, drawn in its new place until the edit is made. */
  readonly chartDraft = shallowRef<{ id: string; x: number; y: number; w: number; h: number } | null>(null)
  /** The chart the dialog edits; `null` makes a new one. */
  chartEditing: string | null = null
  readonly message = ref('')
  /** Other people in the workbook (collaboration); the overlay draws them. */
  readonly peers = shallowRef<Presence[]>([])
  readonly find = ref({ open: false, replace: false, needle: '', by: '', matchCase: false, index: -1, count: 0 })
  readonly presets: FormatPresets
  private readonly labelRef: ShallowRef<SheetLabels>
  formatLocale: FormatLocale | undefined
  /** The grid fills these in so that commands can scroll and focus. */
  reveal: (p: Pos) => void = () => undefined
  focus: () => void = () => undefined
  /** The formula bar's text area, so that picking cells can write into it while it has the focus. */
  barInput: HTMLTextAreaElement | null = null
  confirm: (message: string) => boolean

  readonly cf: CfEvaluator
  private views = new Map<number, RenderCell>()
  private chartSvgs = new Map<string, { stamp: string; svg: string }>()
  private selections = new Map<number, Selection>()
  private filters = new Map<number, FilterCriteria>()
  private clip: ClipState | null = null
  private hits: Pos[] = []
  private messageTimer: ReturnType<typeof setTimeout> | undefined
  private readonly stop: () => void

  constructor(
    readonly session: Session,
    options: ControllerOptions,
  ) {
    this.labelRef = shallowRef(options.labels)
    this.formatLocale = options.formatLocale
    this.presets = presets(options.currency)
    this.readOnly = ref(options.readOnly === true)
    this.confirm = options.confirm ?? ((m) => (typeof globalThis.confirm === 'function' ? globalThis.confirm(m) : true))
    this.cf = new CfEvaluator(session.engine)
    const first = session.workbook.sheets.find((s) => !s.hidden) ?? session.workbook.sheets[0]!
    this.sheet = shallowRef(first)
    this.layout = shallowRef(this.newLayout(first))
    this.selection = shallowRef(selectCell(first, { row: 0, col: 0 }))
    this.stop = session.subscribe((e) => this.onChange(e))
  }

  get labels(): SheetLabels {
    return this.labelRef.value
  }

  set labels(value: SheetLabels) {
    this.labelRef.value = value
  }

  dispose(): void {
    this.stop()
    clearTimeout(this.messageTimer)
  }

  get wb(): Workbook {
    return this.session.workbook
  }

  private newLayout(sheet: Sheet): GridLayout {
    return new GridLayout(sheet, { fit: (s) => fitRows(this.wb, s, this.formatLocale) })
  }

  // Reacting to changes

  private onChange(e: ChangeEvent): void {
    if (e.source !== 'local') this.filters.clear()
    this.cf.invalidate()
    this.views.clear()
    const wb = this.wb
    if (!wb.sheets.includes(this.sheet.value)) {
      // Repeating edits on top of another person's change replaces Sheet objects; the open sheet is the one with the same name.
      const same = wb.sheet(this.sheet.value.name)
      if (same) this.reopen(same)
      else this.openSheet(wb.sheets.find((s) => !s.hidden) ?? wb.sheets[0]!)
      return
    }
    const layout = this.layout.value
    let relayout = e.structural
    if (!relayout) {
      for (const c of e.cells) {
        if (c.sheet !== this.sheet.value) continue
        if (c.row >= layout.rows - 10 || c.col >= layout.cols - 3 || layout.fitted?.has(c.row) || this.growsRow(c.row, c.col)) {
          relayout = true
          break
        }
      }
    }
    if (relayout) this.relayout()
    if (this.find.value.open) this.refind(false)
    this.version.value++
  }

  /** Whether the cell is styled so that the height of its row follows it. */
  private growsRow(row: number, col: number): boolean {
    const st = this.styleAt(row, col)
    return st.wrap === true || (st.size ?? DEFAULT_SIZE) > DEFAULT_SIZE
  }

  // Charts

  /** Where a chart sits in the grid, in pixels from the top left cell. */
  chartBox(chart: ChartJSON): { x: number; y: number; w: number; h: number } {
    const l = this.layout.value
    const col = Math.min(chart.at.col, Math.max(0, l.cols - 1))
    const row = Math.min(chart.at.row, Math.max(0, l.rows - 1))
    return { x: l.colX(col) + (chart.at.dx ?? 0), y: l.rowY(row) + (chart.at.dy ?? 0), w: chart.w, h: chart.h }
  }

  /** The picture of a chart at the size it is shown. */
  chartSvg(chart: ChartJSON, w: number, h: number): string {
    const stamp = `${this.version.value}|${w}|${h}|${JSON.stringify(chart)}`
    const hit = this.chartSvgs.get(chart.id)
    if (hit && hit.stamp === stamp) return hit.svg
    const svg = renderChart(chart, chartData(this.wb, this.session.engine, this.sheet.value, chart), { width: w, height: h })
    this.chartSvgs.set(chart.id, { stamp, svg })
    return svg
  }

  /** Moves and resizes a chart; `x` and `y` count pixels from the top left cell. */
  placeChart(id: string, x: number, y: number, w: number, h: number): void {
    const l = this.layout.value
    const col = l.colAt(Math.max(0, x))
    const row = l.rowAt(Math.max(0, y))
    const at: ChartJSON['at'] = { row, col }
    const dx = Math.round(Math.max(0, x) - l.colX(col))
    const dy = Math.round(Math.max(0, y) - l.rowY(row))
    if (dx > 0) at.dx = Math.min(4000, dx)
    if (dy > 0) at.dy = Math.min(4000, dy)
    this.run(() => this.session.updateChart(this.sheet.value, id, { at, w: Math.round(Math.min(4000, Math.max(80, w))), h: Math.round(Math.min(4000, Math.max(60, h))) }))
  }

  removeChart(id: string): void {
    if (this.run(() => this.session.removeChart(this.sheet.value, id)) && this.selectedChart.value === id) this.selectedChart.value = null
  }

  openChart(id: string | null): void {
    if (this.readOnly.value) {
      if (id === null) this.notify(this.labels.cannotEditLocked)
      return
    }
    this.chartEditing = id
    this.dialog.value = 'chart'
  }

  relayout(): void {
    this.layout.value.refresh()
    this.layoutStamp.value++
  }

  notify(message: string): void {
    this.message.value = message
    clearTimeout(this.messageTimer)
    if (message) this.messageTimer = setTimeout(() => (this.message.value = ''), 4000)
  }

  /** Runs an edit: refused when read-only, and a refusal from the model becomes a notice. */
  run(fn: () => void): boolean {
    if (this.readOnly.value) {
      this.notify(this.labels.cannotEditLocked)
      return false
    }
    try {
      fn()
      return true
    } catch (e) {
      if (e instanceof SheetError) {
        this.notify(e.message)
        return false
      }
      throw e
    }
  }

  undo(): void {
    if (this.readOnly.value) return this.notify(this.labels.cannotEditLocked)
    this.session.undo()
  }

  redo(): void {
    if (this.readOnly.value) return this.notify(this.labels.cannotEditLocked)
    this.session.redo()
  }

  // Cells

  view(row: number, col: number): RenderCell {
    const key = keyOf(row, col)
    let v = this.views.get(key)
    if (v) return v
    const sheet = this.sheet.value
    const base = viewCell(this.wb, sheet, row, col, this.formatLocale)
    v = base
    if (sheet.cf.length) {
      const r = this.cf.at(sheet, row, col)
      if (r) {
        v = { ...base }
        if (r.style) {
          const st = { ...base.style, ...r.style }
          if (r.style.border) st.border = { ...base.style.border, ...r.style.border }
          v.style = st
        }
        if (r.bar) v.bar = r.bar
        if (r.icon) v.icon = r.icon
      }
    }
    const link = sheet.links.size ? sheet.links.get(key) : undefined
    if (link) {
      if (v === base) v = { ...base }
      v.link = link
    }
    this.views.set(key, v)
    return v
  }

  /** The stored style of a cell, without conditional formats. */
  styleAt(row: number, col: number): StyleJSON {
    const sheet = this.sheet.value
    return this.wb.styles.get(sheet.get(row, col)?.s ?? sheet.cols.get(col)?.s ?? 0)
  }

  get active(): Pos {
    return this.selection.value.active
  }

  get activeRange(): Range {
    return current(this.selection.value)
  }

  /** A range without the parts past the visible sheet, for whole-row and whole-column selections. */
  bounded(range: Range): Range {
    const l = this.layout.value
    const used = this.sheet.value.extent()
    return {
      r1: range.r1,
      c1: range.c1,
      r2: Math.min(range.r2, Math.max(l.rows - 1, used?.r2 ?? 0)),
      c2: Math.min(range.c2, Math.max(l.cols - 1, used?.c2 ?? 0)),
    }
  }

  inputOf(row: number, col: number): string {
    return inputText(this.wb, this.sheet.value, row, col)
  }

  // Selection and navigation

  select(sel: Selection): void {
    this.selection.value = sel
    this.selectedChart.value = null
    this.menu.value = null
    this.dropdown.value = null
    this.filterMenu.value = null
  }

  selectAt(p: Pos, extend = false, add = false): void {
    const sheet = this.sheet.value
    if (extend) this.select(extendTo(this.selection.value, sheet, p))
    else if (add) this.select({ ...selectCell(sheet, p), ranges: [...this.selection.value.ranges, selectCell(sheet, p).ranges[0]!] })
    else this.select(selectCell(sheet, p))
  }

  moveBy(dRow: number, dCol: number, extend: boolean, ctrl = false): void {
    const sheet = this.sheet.value
    const layout = this.layout.value
    const sel = this.selection.value
    let next: Selection
    if (ctrl) {
      const from = extend ? sel.focus : sel.active
      const to = jump(sheet, layout, from, dRow, dCol)
      next = extend ? extendTo(sel, sheet, to) : selectCell(sheet, to)
    } else next = move(sel, sheet, layout, dRow, dCol, extend)
    this.select(next)
    this.reveal(next.focus)
  }

  moveTo(p: Pos, extend = false): void {
    const sheet = this.sheet.value
    const q = { row: Math.max(0, Math.min(p.row, this.layout.value.rows - 1)), col: Math.max(0, Math.min(p.col, this.layout.value.cols - 1)) }
    this.select(extend ? extendTo(this.selection.value, sheet, q) : selectCell(sheet, q))
    this.reveal(q)
  }

  page(direction: 1 | -1, rows: number, extend: boolean): void {
    this.moveBy(direction * rows, 0, extend)
  }

  /** Enter, Tab and their Shift forms when no cell is being edited. */
  step(axis: 'row' | 'col', backwards: boolean): void {
    const next = advance(this.selection.value, this.sheet.value, this.layout.value, axis, backwards)
    this.select(next)
    this.reveal(next.active)
  }

  selectEntireRows(from: number, to: number, keep = false): void {
    this.select(selectRows(from, to, keep ? this.selection.value : undefined))
  }

  selectEntireCols(from: number, to: number, keep = false): void {
    this.select(selectCols(from, to, keep ? this.selection.value : undefined))
  }

  /** Ctrl+A: the block around the cell first, then everything. */
  selectEverything(): void {
    const sheet = this.sheet.value
    const sel = this.selection.value
    const region = currentRegion(sheet, sel.active)
    const r = current(sel)
    const single = r.r1 === r.r2 && r.c1 === r.c2
    const grows = single && !(region.r1 === region.r2 && region.c1 === region.c2)
    if (grows) this.select({ ranges: [region], anchor: { row: region.r1, col: region.c1 }, focus: { row: region.r2, col: region.c2 }, active: sel.active })
    else this.select({ ...selectAll(), active: sel.active })
  }

  goTo(text: string): boolean {
    const t = text.trim()
    if (!t) return false
    const named = this.wb.names.find((n) => n.name.toLowerCase() === t.toLowerCase())
    const ref = named?.ref ?? t
    const m = /^(?:(?:'((?:[^']|'')+)'|([^!']+))!)?\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(ref)
    if (!m) return false
    const sheetName = (m[1] ?? m[2])?.replace(/''/g, "'")
    const target = sheetName ? this.wb.sheet(sheetName) : this.sheet.value
    if (!target) return false
    const toCol = (s: string): number => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
    const a = { row: Number(m[4]) - 1, col: toCol(m[3]!) }
    const b = m[5] ? { row: Number(m[6]) - 1, col: toCol(m[5]) } : a
    if (a.row < 0 || b.row < 0 || a.row >= MAX_ROWS || b.row >= MAX_ROWS || a.col >= MAX_COLS || b.col >= MAX_COLS) return false
    if (target !== this.sheet.value) this.openSheet(target)
    this.select(extendTo(selectCell(target, a), target, b))
    this.reveal(a)
    return true
  }

  /** The name box text: the cell, or the size of a larger selection. */
  get selectionName(): string {
    const r = this.activeRange
    if (r.r1 === r.r2 && r.c1 === r.c2) return colName(r.c1) + (r.r1 + 1)
    if (r.r1 === 0 && r.r2 === MAX_ROWS - 1) return colName(r.c1) + ':' + colName(r.c2)
    if (r.c1 === 0 && r.c2 === MAX_COLS - 1) return r.r1 + 1 + ':' + (r.r2 + 1)
    return rangeName(r)
  }

  // Sheets

  openSheet(sheet: Sheet): void {
    if (this.edit.value) this.commitEdit(null)
    this.selections.set(this.sheet.value.id, this.selection.value)
    this.sheet.value = sheet
    this.layout.value = this.newLayout(sheet)
    this.selection.value = this.selections.get(sheet.id) ?? selectCell(sheet, { row: 0, col: 0 })
    this.clipMark.value = null
    this.menu.value = null
    this.dropdown.value = null
    this.filterMenu.value = null
    this.cf.invalidate()
    this.views.clear()
    this.layoutStamp.value++
    this.version.value++
    if (this.find.value.open) this.refind(false)
  }

  /** Switches to a new object for the sheet that is open, keeping the selection and the scroll. */
  private reopen(sheet: Sheet): void {
    const old = this.sheet.value
    const editing = this.edit.value
    if (editing && editing.sheet === old) this.edit.value = { ...editing, sheet }
    const mark = this.clipMark.value
    if (mark && mark.sheet === old) this.clipMark.value = { ...mark, sheet }
    this.sheet.value = sheet
    this.layout.value = this.newLayout(sheet)
    this.cf.invalidate()
    this.views.clear()
    this.layoutStamp.value++
    this.version.value++
    if (this.find.value.open) this.refind(false)
  }

  addSheet(): void {
    this.run(() => {
      const s = this.session.addSheet()
      this.openSheet(s)
    })
  }

  renameSheet(sheet: Sheet, name: string): boolean {
    if (name === sheet.name) return true
    return this.run(() => this.session.renameSheet(sheet, name))
  }

  deleteSheet(sheet: Sheet): void {
    if (this.readOnly.value) return this.notify(this.labels.cannotEditLocked)
    if (!this.confirm(this.labels.confirmDeleteSheet(sheet.name))) return
    this.run(() => {
      const wb = this.wb
      const i = wb.sheets.indexOf(sheet)
      this.session.removeSheet(sheet)
      this.filters.delete(sheet.id)
      const next = wb.sheets[Math.min(i, wb.sheets.length - 1)]!
      if (this.sheet.value === sheet || !wb.sheets.includes(this.sheet.value)) this.openSheet(next.hidden ? (wb.sheets.find((s) => !s.hidden) ?? next) : next)
    })
  }

  duplicateSheet(sheet: Sheet): void {
    this.run(() => {
      const wb = this.wb
      let name = sheet.name.slice(0, 27) + ' (2)'
      for (let i = 3; wb.sheet(name); i++) name = sheet.name.slice(0, 26) + ` (${i})`
      let copy!: Sheet
      this.session.batch(() => {
        copy = this.session.addSheet(name, wb.sheets.indexOf(sheet) + 1)
        const used = sheet.extent()
        if (used) this.session.paste(this.session.copy(sheet, used), copy, { r1: used.r1, c1: used.c1, r2: used.r1, c2: used.c1 })
        for (const [c, info] of sheet.cols) if (info.w !== undefined) this.session.setColWidth(copy, [c], info.w)
        for (const [r, info] of sheet.rows) if (info.h !== undefined) this.session.setRowHeight(copy, [r], info.h)
        this.session.setFreeze(copy, sheet.freeze.rows, sheet.freeze.cols)
        if (sheet.cf.length) this.session.setConditionalFormats(copy, sheet.cf)
        if (sheet.validations.length) this.session.setValidations(copy, sheet.validations)
        if (sheet.tabColor) this.session.setSheetProp(copy, 'tabColor', sheet.tabColor)
      })
      this.openSheet(copy)
    })
  }

  hideSheet(sheet: Sheet): void {
    this.run(() => {
      this.session.setSheetProp(sheet, 'hidden', true)
      if (this.sheet.value === sheet) this.openSheet(this.wb.sheets.find((s) => !s.hidden)!)
    })
  }

  showSheet(sheet: Sheet): void {
    this.run(() => this.session.setSheetProp(sheet, 'hidden', undefined))
  }

  moveSheet(sheet: Sheet, delta: number): void {
    const i = this.wb.sheets.indexOf(sheet)
    const to = Math.max(0, Math.min(this.wb.sheets.length - 1, i + delta))
    if (to !== i) this.run(() => this.session.moveSheet(sheet, to))
  }

  setTabColor(sheet: Sheet, color: string | undefined): void {
    this.run(() => this.session.setSheetProp(sheet, 'tabColor', color))
  }

  // Editing a cell

  /** Starts editing the active cell. `text` replaces what the cell holds, as typing over it does. */
  startEdit(options: { text?: string; mode?: 'enter' | 'edit'; from?: 'grid' | 'bar' } = {}): boolean {
    if (this.edit.value) return true
    if (this.readOnly.value) {
      this.notify(this.labels.cannotEditLocked)
      return false
    }
    const { row, col } = this.active
    this.dropdown.value = null
    this.menu.value = null
    this.edit.value = {
      sheet: this.sheet.value,
      row,
      col,
      text: options.text ?? this.inputOf(row, col),
      from: options.from ?? 'grid',
      mode: options.mode ?? (options.text === undefined ? 'edit' : 'enter'),
    }
    this.editSeq.value++
    this.reveal({ row, col })
    return true
  }

  updateEdit(text: string): void {
    const e = this.edit.value
    if (e && e.text !== text) this.edit.value = { ...e, text }
  }

  setEditMode(mode: 'enter' | 'edit'): void {
    const e = this.edit.value
    if (e && e.mode !== mode) this.edit.value = { ...e, mode }
  }

  cancelEdit(): void {
    if (!this.edit.value) return
    this.edit.value = null
    this.editSeq.value++
    this.focus()
  }

  /**
   * Stores what was typed. A formula that does not parse, or a value the
   * cell's validation refuses, keeps the editor open and returns false.
   * `then` says where the cursor goes next.
   */
  commitEdit(then: 'down' | 'up' | 'right' | 'left' | null): boolean {
    const e = this.edit.value
    if (!e) return true
    const { sheet, row, col, text } = e
    const unchanged = text === this.inputOf(row, col)
    if (!unchanged) {
      const it = interpretInput(text, this.wb.date1904)
      if (it.kind === 'invalid') {
        this.notify(this.labels.invalidFormula(it.message))
        return false
      }
      const check = checkInput(this.session.engine, sheet, row, col, text, it)
      if (!check.ok) {
        const message = check.message || this.labels.validationFailed
        if (check.severity === 'stop') {
          this.notify(message)
          return false
        }
        if (check.severity === 'warning' && !this.confirm(message)) return false
      }
      if (!this.run(() => void this.session.setInput(sheet, row, col, text))) {
        this.edit.value = null
        this.editSeq.value++
        return false
      }
      this.clipMark.value = null
      if (text.startsWith('=')) this.noteMergedReferences(sheet, text)
    }
    this.edit.value = null
    this.editSeq.value++
    if (then) {
      const sel = this.selection.value
      const next =
        then === 'down' || then === 'up'
          ? advance(sel, this.sheet.value, this.layout.value, 'row', then === 'up')
          : advance(sel, this.sheet.value, this.layout.value, 'col', then === 'left')
      this.select(next)
      this.reveal(next.active)
    }
    this.focus()
    return true
  }

  /**
   * A merged range keeps its value in its top left cell and leaves the rest
   * empty. A formula that reads one of the empty cells gets nothing, which is
   * easy to miss, so say so.
   */
  private noteMergedReferences(sheet: Sheet, text: string): void {
    let tree
    try {
      tree = parseFormula(text.slice(1))
    } catch {
      return
    }
    const found: string[] = []
    walk(tree, (n) => {
      if (n.k !== 'ref' || found.length) return
      const target = n.sheet === undefined ? sheet : this.wb.sheets.find((s) => s.name.toLowerCase() === n.sheet!.toLowerCase())
      const m = target?.mergeAt({ row: n.row, col: n.col })
      if (m && (m.r1 !== n.row || m.c1 !== n.col)) {
        found.push(this.labels.mergedReference(colName(n.col) + (n.row + 1), rangeName(m), colName(m.c1) + (m.r1 + 1)))
      }
    })
    if (found[0]) this.notify(found[0])
  }

  /** The items of a list validation on the active cell, when there is one with a drop-down. */
  dropdownItems(row: number, col: number): string[] | undefined {
    const rule = validationAt(this.sheet.value, row, col)
    if (!rule || rule.type !== 'list' || rule.dropdown === false) return undefined
    return listItems(this.session.engine, this.sheet.value, rule, row, col)
  }

  pick(row: number, col: number, text: string): void {
    this.selection.value = selectCell(this.sheet.value, { row, col })
    this.dropdown.value = null
    this.run(() => void this.session.setInput(this.sheet.value, row, col, text))
    this.focus()
  }

  // Content

  clearSelection(what: 'contents' | 'formats' | 'all' = 'contents'): void {
    this.run(() => {
      const sheet = this.sheet.value
      this.session.batch(() => {
        for (const r of this.selection.value.ranges) this.session.clear(sheet, this.bounded(r), what)
      })
    })
  }

  // Clipboard

  copySelection(cut: boolean): { text: string; html: string } | undefined {
    const sheet = this.sheet.value
    const range = this.bounded(this.activeRange)
    if (this.selection.value.ranges.length > 1) {
      this.notify(this.labels.copyOneRange)
      return undefined
    }
    if (cut && this.readOnly.value) {
      this.notify(this.labels.cannotEditLocked)
      return undefined
    }
    const text = rangeToTSV(this.wb, sheet, range)
    this.clip = { clip: this.session.copy(sheet, range), text: norm(text), cut }
    this.clipMark.value = { sheet, range, cut }
    return { text, html: rangeToHtml(this.wb, sheet, range, this.formatLocale) }
  }

  paste(text: string, mode: PasteMode = 'all'): void {
    if (this.readOnly.value) return this.notify(this.labels.cannotEditLocked)
    const sheet = this.sheet.value
    const target = this.activeRange
    const norml = norm(text)
    this.run(() => {
      let out: Range
      if (this.clip && this.clip.text === norml) {
        const cut = this.clip.cut
        out = this.session.paste(this.clip.clip, sheet, { r1: target.r1, c1: target.c1, r2: target.r2, c2: target.c2 }, { mode, cut })
        if (cut) {
          this.clip = null
          this.clipMark.value = null
        }
      } else {
        if (mode === 'formats') return
        const rows = parseDelimited(norml, { delimiter: '\t' })
        if (rows.length === 0) return
        out = this.session.setValues(sheet, target.r1, target.c1, rows)
        this.clipMark.value = null
      }
      this.select({ ranges: [out], anchor: { row: out.r1, col: out.c1 }, focus: { row: out.r2, col: out.c2 }, active: { row: out.r1, col: out.c1 } })
    })
  }

  /** Ctrl+D and Ctrl+R: the first row or column of the selection copied over the rest. */
  fillSelection(direction: 'down' | 'right'): void {
    const r = this.bounded(this.activeRange)
    const sheet = this.sheet.value
    if (direction === 'down' && r.r2 > r.r1) this.run(() => void this.session.fill(sheet, { ...r, r2: r.r1 }, 'down', r.r2 - r.r1))
    if (direction === 'right' && r.c2 > r.c1) this.run(() => void this.session.fill(sheet, { ...r, c2: r.c1 }, 'right', r.c2 - r.c1))
  }

  /** Follows a hyperlink: an address opens in a new tab, a place in the workbook is selected. */
  openLink(link: LinkJSON): void {
    if (link.url) {
      if (isSafeUrl(link.url)) globalThis.open?.(link.url, '_blank', 'noopener,noreferrer')
    } else if (link.ref) this.goTo(link.ref)
  }

  // Formatting

  private eachRange(fn: (r: Range) => void): void {
    this.run(() => this.session.batch(() => this.selection.value.ranges.forEach(fn)))
  }

  toggle(prop: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap'): void {
    const on = !!this.styleAt(this.active.row, this.active.col)[prop]
    this.style({ [prop]: on ? undefined : true })
  }

  style(patch: Partial<StyleJSON>): void {
    const sheet = this.sheet.value
    this.eachRange((r) => this.session.styleRange(sheet, r.r1 === 0 && r.r2 === MAX_ROWS - 1 ? r : this.bounded(r), patch))
  }

  setFormat(code: string): void {
    this.style({ format: code })
  }

  decimals(by: number): void {
    const { row, col } = this.active
    this.setFormat(changeDecimals(this.styleAt(row, col).format, by))
  }

  borders(mode: BorderMode): void {
    const sheet = this.sheet.value
    this.eachRange((r) => this.session.setBorders(sheet, this.bounded(r), mode))
  }

  toggleMerge(): void {
    const sheet = this.sheet.value
    const r = this.activeRange
    const m = sheet.mergeAt(this.active)
    this.run(() => {
      if (m) this.session.unmerge(sheet, r)
      else if (r.r1 !== r.r2 || r.c1 !== r.c2) this.session.merge(sheet, this.bounded(r))
    })
    this.select({ ...this.selection.value })
  }

  get isMerged(): boolean {
    return this.sheet.value.mergeAt(this.active) !== undefined
  }

  // Rows and columns

  private axisRange(axis: 'row' | 'col'): { from: number; count: number } {
    const r = this.activeRange
    return axis === 'row' ? { from: r.r1, count: r.r2 - r.r1 + 1 } : { from: r.c1, count: r.c2 - r.c1 + 1 }
  }

  insert(axis: 'row' | 'col', after: boolean): void {
    const { from, count } = this.axisRange(axis)
    this.run(() => this.session.insert(this.sheet.value, axis, after ? from + count : from, Math.min(count, 1000)))
  }

  remove(axis: 'row' | 'col'): void {
    const { from, count } = this.axisRange(axis)
    this.run(() => this.session.remove(this.sheet.value, axis, from, count))
  }

  hide(axis: 'row' | 'col'): void {
    const { from, count } = this.axisRange(axis)
    this.run(() => this.session.setHidden(this.sheet.value, axis, Array.from({ length: Math.min(count, 10_000) }, (_, i) => from + i), true))
  }

  showHidden(axis: 'row' | 'col'): void {
    const sheet = this.sheet.value
    const r = this.activeRange
    const from = axis === 'row' ? Math.max(0, r.r1 - 1) : Math.max(0, r.c1 - 1)
    const to = axis === 'row' ? r.r2 + 1 : r.c2 + 1
    const list: number[] = []
    for (let i = from; i <= to; i++) if (axis === 'row' ? sheet.isRowHidden(i) : sheet.isColHidden(i)) list.push(i)
    if (list.length) this.run(() => this.session.setHidden(sheet, axis, list, false))
  }

  setColWidthPx(cols: number[], px: number): void {
    this.run(() => this.session.setColWidth(this.sheet.value, cols, Math.max(0, Math.min(255, px / 7))))
  }

  setRowHeightPx(rows: number[], px: number): void {
    this.run(() => this.session.setRowHeight(this.sheet.value, rows, Math.max(0, Math.min(409, (px * 72) / 96))))
  }

  /** Widens or narrows columns to fit what they hold. */
  autosize(cols: number[]): void {
    const sheet = this.sheet.value
    const widths = new Map<number, number>(cols.map((c) => [c, 24]))
    let n = 0
    for (const key of sheet.cells.keys()) {
      if (++n > 200_000) break
      const col = key % MAX_COLS
      if (!widths.has(col)) continue
      const v = this.view((key - col) / MAX_COLS, col)
      if (v.text === '') continue
      const px = textWidth(v.text, v.style) + 12 + (v.icon ? 14 : 0)
      if (px > widths.get(col)!) widths.set(col, px)
    }
    this.run(() => this.session.batch(() => widths.forEach((px, c) => this.session.setColWidth(sheet, [c], Math.min(px, 600) / 7))))
  }

  /** The columns a column selection covers, or just `col`. */
  colsOf(col: number): number[] {
    const out: number[] = []
    for (const r of this.selection.value.ranges) {
      if (r.r1 === 0 && r.r2 === MAX_ROWS - 1 && col >= r.c1 && col <= r.c2) for (let c = r.c1; c <= Math.min(r.c2, r.c1 + 1000); c++) out.push(c)
    }
    return out.length ? out : [col]
  }

  rowsOf(row: number): number[] {
    const out: number[] = []
    for (const r of this.selection.value.ranges) {
      if (r.c1 === 0 && r.c2 === MAX_COLS - 1 && row >= r.r1 && row <= r.r2) for (let i = r.r1; i <= Math.min(r.r2, r.r1 + 10_000); i++) out.push(i)
    }
    return out.length ? out : [row]
  }

  freeze(mode: 'row' | 'col' | 'both' | 'none'): void {
    const r = this.activeRange
    const sheet = this.sheet.value
    const rows = mode === 'row' ? r.r2 + 1 : mode === 'both' ? this.active.row + 1 : 0
    const cols = mode === 'col' ? r.c2 + 1 : mode === 'both' ? this.active.col + 1 : 0
    this.run(() => this.session.setFreeze(sheet, rows, cols))
  }

  // Data

  sortSelection(ascending: boolean, byCol?: number): void {
    const sheet = this.sheet.value
    let r = this.bounded(this.activeRange)
    if (r.r1 === r.r2 && r.c1 === r.c2) r = sheet.filter ?? currentRegion(sheet, this.active)
    const col = byCol ?? this.active.col
    if (col < r.c1 || col > r.c2) return
    let header = sheet.filter !== undefined && sheet.filter.r1 === r.r1
    if (!header && r.r2 > r.r1) {
      let texts = 0
      let nums = 0
      for (let c = r.c1; c <= r.c2; c++) {
        const a = sheet.get(r.r1, c)
        const b = sheet.get(r.r1 + 1, c)
        if (typeof a?.v === 'string') texts++
        if (typeof b?.v === 'number') nums++
      }
      header = texts > 0 && texts === r.c2 - r.c1 + 1 && nums > 0
    }
    this.run(() => this.session.sort(sheet, r, [{ col, ascending }], header))
  }

  // Filter

  get filterCriteria(): FilterCriteria {
    const id = this.sheet.value.id
    let c = this.filters.get(id)
    if (!c) {
      const range = this.sheet.value.filter
      c = range ? criteriaFromHidden(this.session, this.sheet.value, range, this.formatLocale) : new Map()
      this.filters.set(id, c)
    }
    return c
  }

  toggleFilter(): void {
    const sheet = this.sheet.value
    if (sheet.filter) {
      const range = sheet.filter
      this.run(() => {
        this.session.batch(() => {
          applyCriteria(this.session, sheet, range, new Map(), this.formatLocale)
          this.session.setFilter(sheet, undefined)
        })
      })
      this.filters.delete(sheet.id)
      return
    }
    let r = this.bounded(this.activeRange)
    if (r.r1 === r.r2 && r.c1 === r.c2) r = currentRegion(sheet, this.active)
    if (r.r1 === r.r2) return
    this.run(() => this.session.setFilter(sheet, r))
  }

  setColumnFilter(col: number, excluded: Set<string>): void {
    const sheet = this.sheet.value
    const range = sheet.filter
    if (!range) return
    const criteria = this.filterCriteria
    if (excluded.size) criteria.set(col, excluded)
    else criteria.delete(col)
    this.run(() => applyCriteria(this.session, sheet, range, criteria, this.formatLocale))
    this.filterMenu.value = null
  }

  // Find

  openFind(replace: boolean): void {
    this.find.value = { ...this.find.value, open: true, replace }
    this.refind(false)
  }

  closeFind(): void {
    this.find.value = { ...this.find.value, open: false }
    this.focus()
  }

  setFind(patch: Partial<{ needle: string; by: string; matchCase: boolean }>): void {
    this.find.value = { ...this.find.value, ...patch }
    this.refind(true)
  }

  private refind(jumpTo: boolean): void {
    const f = this.find.value
    const options: FindOptions = { matchCase: f.matchCase }
    this.hits = findCells(this.wb, this.sheet.value, f.needle, options, this.formatLocale)
    let index = -1
    if (this.hits.length) {
      const a = this.active
      index = this.hits.findIndex((h) => h.row === a.row && h.col === a.col)
      if (index < 0) index = Math.max(0, this.hits.findIndex((h) => h.row > a.row || (h.row === a.row && h.col > a.col)))
      if (!jumpTo && f.index >= 0 && f.index < this.hits.length) index = f.index
    }
    this.find.value = { ...f, count: this.hits.length, index }
    if (jumpTo && index >= 0) this.showHit(index)
  }

  private showHit(i: number): void {
    const h = this.hits[i]
    if (!h) return
    this.select(selectCell(this.sheet.value, h))
    this.reveal(h)
  }

  findStep(dir: 1 | -1): void {
    if (!this.hits.length) return
    const f = this.find.value
    const i = ((f.index < 0 ? (dir > 0 ? -1 : 0) : f.index) + dir + this.hits.length) % this.hits.length
    this.find.value = { ...f, index: i }
    this.showHit(i)
  }

  private replaceAt(h: Pos): boolean {
    const f = this.find.value
    const text = this.inputOf(h.row, h.col)
    if (text.startsWith('=')) return false
    const next = replaceIn(text, f.needle, f.by, f.matchCase)
    if (next === undefined) return false
    this.session.setInput(this.sheet.value, h.row, h.col, next)
    return true
  }

  replaceCurrent(): void {
    const h = this.hits[this.find.value.index]
    if (!h) return
    if (this.run(() => this.replaceAt(h))) this.findStep(1)
  }

  replaceAll(): void {
    let n = 0
    const hits = [...this.hits]
    this.run(() => this.session.batch(() => hits.forEach((h) => (this.replaceAt(h) ? n++ : 0))))
    this.notify(this.labels.replaced(n))
  }

  // Links

  setLink(link: LinkJSON | undefined, text?: string): void {
    const { row, col } = this.active
    const sheet = this.sheet.value
    this.run(() =>
      this.session.batch(() => {
        const cell = sheet.get(row, col)
        if (text && (!cell || (cell.v === undefined && cell.f === undefined))) this.session.setInput(sheet, row, col, text)
        this.session.setLink(sheet, row, col, link)
      }),
    )
  }

  // Status

  /** Count, sum and the rest over the selected numbers, for the status bar. */
  status(): { count: number; numbers: number; sum: number; min: number; max: number } | undefined {
    const sheet = this.sheet.value
    const ranges = this.selection.value.ranges
    if (ranges.length === 1 && ranges[0]!.r1 === ranges[0]!.r2 && ranges[0]!.c1 === ranges[0]!.c2) return undefined
    let count = 0
    let numbers = 0
    let sum = 0
    let min = Infinity
    let max = -Infinity
    for (const [key, cell] of sheet.cells) {
      if (cell.v === undefined && cell.f === undefined && cell.e === undefined) continue
      const p = posOfKey(key)
      if (!ranges.some((r) => inRange(r, p)) || sheet.isRowHidden(p.row) || sheet.isColHidden(p.col)) continue
      count++
      const v = cell.f !== undefined || cell.e !== undefined ? this.session.engine.valueAt(sheet, p.row, p.col) : cell.v
      if (typeof v === 'number' && !isErrorValue(v)) {
        numbers++
        sum += v
        min = Math.min(min, v)
        max = Math.max(max, v)
      }
    }
    return count ? { count, numbers, sum, min, max } : undefined
  }

  /** Whether a position is in a range of the selection. */
  isSelected(p: Pos): boolean {
    return this.selection.value.ranges.some((r) => inRange(normalise(r), p))
  }
}
