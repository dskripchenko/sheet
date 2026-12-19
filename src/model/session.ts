import { clone } from './clone'
import { parseChart, MAX_CHARTS } from './chart'
import { Engine, type CellRef, type EngineOptions } from '../formula/engine'
import { adjustFormula, mapSpan, moveIndex, renameSheetInFormula, shiftFormula, type Structure } from '../formula/refs'
import { continueSeries } from './fill'
import { applyDelta, cellToData, colToData, dataToCell, clearingDeltas, feasible, invert, sameData, withBefore, type CellData, type Delta, type SheetProp } from './delta'
import { interpretInput, type Interpreted } from './interpret'
import { MAX_COLS, MAX_ROWS, intersects, keyOf, normalise, posOfKey, rangeSize, type Range } from './ref'
import { mergeStyle } from './style'
import { checkRuleCount, parseCfRule, parseLink, parseSqref, parseValidation, sqrefName } from './rules'
import { SheetError, type BorderJSON, type CfRuleJSON, type ChartJSON, type ColumnJSON, type DefinedNameJSON, type LinkJSON, type RowJSON, type StyleJSON, type ValidationJSON } from './types'
import { Workbook, checkSheetName, parseWorkbook, type Cell, type CellScalar, type Sheet } from './workbook'

export interface SessionOptions {
  engine?: EngineOptions
  /** How many edits can be undone. */
  historyLimit?: number
  /**
   * Keep the values formulas already have instead of calculating them all on
   * opening. Use it for a file another program calculated; formulas without a
   * value are calculated anyway.
   */
  trustCached?: boolean
}

export interface ChangeEvent {
  /** The cells whose value or look changed; empty when `structural`. */
  cells: CellRef[]
  /** Sheets, names, sizes or layout changed: redraw everything. */
  structural: boolean
  source: 'local' | 'undo' | 'redo' | 'remote'
}

/** A copied block of cells, ready to be pasted. */
export interface Clip {
  sheet: string
  range: Range
  cells: (CellData | undefined)[][]
  merges: Range[]
}

export type PasteMode = 'all' | 'values' | 'formats'
export type ClearWhat = 'contents' | 'formats' | 'all'
export type BorderMode = 'all' | 'outer' | 'inner' | 'top' | 'bottom' | 'left' | 'right' | 'none'

interface Tx {
  deltas: Delta[]
  refs: Map<number, CellRef>
  structural: boolean
  rebuild: boolean
}

const BULK = 250_000

/**
 * A workbook being edited: the model, its formula engine and the history of
 * changes. Every edit is a transaction that undoes as one step, and is a list
 * of {@link Delta}s that can be sent to another copy of the workbook.
 * Rows, columns and positions are zero-based.
 */
export class Session {
  readonly engine: Engine
  private undoStack: Delta[][] = []
  private redoStack: Delta[][] = []
  private tx: Tx | null = null
  private readonly listeners = new Set<(e: ChangeEvent) => void>()
  private readonly deltaListeners = new Set<(d: Delta[], source: ChangeEvent['source'], step: Delta[]) => void>()
  private quiet: { deltas: Delta[] } | null = null
  private readonly limit: number
  private readonly trust: boolean

  constructor(
    readonly workbook: Workbook,
    options: SessionOptions = {},
  ) {
    this.engine = new Engine(workbook, options.engine)
    this.limit = options.historyLimit ?? 200
    this.trust = options.trustCached === true
    this.engine.rebuild(this.trust ? 'missing' : 'all')
  }

  static fromJSON(json: unknown, options?: SessionOptions): Session {
    return new Session(parseWorkbook(json), options)
  }

  static empty(options?: SessionOptions): Session {
    return new Session(Workbook.empty(), options)
  }

  toJSON(): ReturnType<Workbook['toJSON']> {
    return this.workbook.toJSON()
  }

  /** Calls `fn` after every change; returns the function that stops it. */
  subscribe(fn: (e: ChangeEvent) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Calls `fn` with the changes of every edit, undo and redo, to send them elsewhere. */
  onDeltas(fn: (d: Delta[], source: ChangeEvent['source'], step: Delta[]) => void): () => void {
    this.deltaListeners.add(fn)
    return () => this.deltaListeners.delete(fn)
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  /** Runs an edit inside the current step; if it throws, only its own changes are taken back before the error goes on. */
  attempt(fn: () => void): void {
    const tx = this.tx
    if (!tx) return this.transact(fn)
    const mark = tx.deltas.length
    try {
      fn()
    } catch (e) {
      for (const d of tx.deltas.splice(mark).reverse()) applyDelta(this.workbook, invert(d))
      this.engine.rebuild()
      throw e
    }
  }

  /** Runs several edits as one step of history. */
  batch<T>(fn: () => T): T {
    return this.transact(fn)
  }

  undo(): boolean {
    const step = this.undoStack.pop()
    if (!step) return false
    const inverse = [...step].reverse().map(invert)
    this.replay(inverse, 'undo', step)
    this.redoStack.push(step)
    return true
  }

  redo(): boolean {
    const step = this.redoStack.pop()
    if (!step) return false
    this.replay(step, 'redo', step)
    this.undoStack.push(step)
    return true
  }

  /**
   * Runs edits that must not enter the history or be announced, and returns
   * the changes they made. Used to repeat edits on top of a changed workbook.
   */
  silently<T>(fn: () => T): { result: T; deltas: Delta[] } {
    const outer = this.quiet
    const mine = { deltas: [] as Delta[] }
    this.quiet = mine
    try {
      const result = fn()
      return { result, deltas: mine.deltas }
    } finally {
      this.quiet = outer
    }
  }

  /** Applies changes that came from another copy of the workbook. They do not enter the history. */
  applyRemote(deltas: Delta[]): Delta[] {
    return this.replay(deltas, 'remote')
  }

  /** Applies changes made elsewhere or earlier; returns them with what they replaced read from this workbook. */
  private replay(deltas: Delta[], source: ChangeEvent['source'], step: Delta[] = deltas): Delta[] {
    const tx: Tx = { deltas: [], refs: new Map(), structural: false, rebuild: false }
    for (const d of deltas) {
      const real = withBefore(this.workbook, d)
      if (!feasible(this.workbook, real)) {
        for (const done of tx.deltas.reverse()) applyDelta(this.workbook, invert(done))
        return []
      }
      if (real.t === 'removeSheet') for (const c of clearingDeltas(this.workbook, real.name)) this.record(tx, c)
      this.record(tx, real)
    }
    this.settle(tx, source)
    if (source !== 'remote') for (const l of this.deltaListeners) l(tx.deltas, source, step)
    return tx.deltas
  }

  private record(tx: Tx, d: Delta): void {
    const a = applyDelta(this.workbook, d)
    tx.deltas.push(d)
    if (a.cell) tx.refs.set(a.cell.sheet.id * 2 ** 35 + keyOf(a.cell.row, a.cell.col), a.cell)
    if (a.structural) tx.structural = true
    if (a.rebuild) tx.rebuild = true
  }

  private settle(tx: Tx, source: ChangeEvent['source']): void {
    if (tx.deltas.length === 0) return
    let cells: CellRef[] = []
    if (tx.rebuild) {
      const removed = tx.deltas.some((d) => d.t === 'removeSheet' || d.t === 'addSheet')
      this.engine.rebuild(this.trust && !removed ? 'missing' : 'all')
      if (this.trust && !removed) cells = this.engine.recalc([...tx.refs.values()])
    } else cells = this.engine.recalc([...tx.refs.values()])
    const e: ChangeEvent = { cells, structural: tx.structural, source }
    for (const l of this.listeners) l(e)
  }

  private transact<T>(fn: () => T): T {
    if (this.tx) return fn()
    const tx: Tx = { deltas: [], refs: new Map(), structural: false, rebuild: false }
    this.tx = tx
    let result: T
    try {
      result = fn()
    } catch (e) {
      this.tx = null
      for (const d of [...tx.deltas].reverse()) applyDelta(this.workbook, invert(d))
      if (tx.deltas.length) this.engine.rebuild()
      throw e
    }
    this.tx = null
    if (this.quiet) {
      this.quiet.deltas.push(...tx.deltas)
      this.settle(tx, 'remote')
    } else if (tx.deltas.length) {
      this.undoStack.push(tx.deltas)
      if (this.undoStack.length > this.limit) this.undoStack.shift()
      this.redoStack = []
      this.settle(tx, 'local')
      for (const l of this.deltaListeners) l(tx.deltas, 'local', tx.deltas)
    }
    return result
  }

  private rec(d: Delta): void {
    this.record(this.tx!, d)
  }

  private put(sheet: Sheet, row: number, col: number, next: Cell | undefined): void {
    if (row < 0 || col < 0 || row >= MAX_ROWS || col >= MAX_COLS) return
    const wb = this.workbook
    const before = cellToData(wb, sheet.get(row, col))
    const after = cellToData(wb, next && (next.v !== undefined || next.f !== undefined || next.e !== undefined || next.s !== 0) ? next : undefined)
    if (sameData(before, after)) return
    const d: Delta = { t: 'cell', sheet: sheet.name, row, col }
    if (before) d.before = before
    if (after) d.after = after
    this.rec(d)
  }

  private baseStyle(sheet: Sheet, row: number, col: number): number {
    return sheet.get(row, col)?.s ?? sheet.cols.get(col)?.s ?? 0
  }

  // Content

  /** Types `text` into a cell the way a person would. A formula that does not parse is refused and nothing changes. */
  setInput(sheet: Sheet, row: number, col: number, text: string): Interpreted {
    const it = interpretInput(text, this.workbook.date1904)
    if (it.kind === 'invalid') return it
    this.transact(() => this.write(sheet, row, col, it))
    return it
  }

  private write(sheet: Sheet, row: number, col: number, it: Interpreted): void {
    const wb = this.workbook
    let s = this.baseStyle(sheet, row, col)
    const cell: Cell = { s }
    if (it.kind === 'text') cell.v = it.v
    else if (it.kind === 'boolean') cell.v = it.v
    else if (it.kind === 'error') cell.e = it.e
    else if (it.kind === 'formula') cell.f = it.f
    else if (it.kind === 'number') {
      cell.v = it.v
      const style = wb.styles.get(s)
      if (it.format && (!style.format || style.format === 'General')) s = cell.s = wb.styles.intern(mergeStyle(style, { format: it.format }))
    }
    this.put(sheet, row, col, it.kind === 'empty' ? { s } : cell)
  }

  /** Puts a block of typed text into the sheet, as pasting from a text source does. Text that fails as a formula stays text. */
  setValues(sheet: Sheet, row: number, col: number, rows: readonly (readonly string[])[]): Range {
    let width = 1
    this.transact(() => {
      rows.forEach((line, i) => {
        width = Math.max(width, line.length)
        line.forEach((text, j) => {
          const it = interpretInput(text, this.workbook.date1904)
          this.write(sheet, row + i, col + j, it.kind === 'invalid' ? { kind: 'text', v: text } : it)
        })
      })
    })
    return { r1: row, c1: col, r2: Math.min(MAX_ROWS - 1, row + Math.max(rows.length, 1) - 1), c2: Math.min(MAX_COLS - 1, col + width - 1) }
  }

  clear(sheet: Sheet, range: Range, what: ClearWhat = 'contents'): void {
    const r = normalise(range)
    this.transact(() => {
      for (const [key, cell] of [...sheet.cells]) {
        const p = posOfKey(key)
        if (p.row < r.r1 || p.row > r.r2 || p.col < r.c1 || p.col > r.c2) continue
        if (what === 'all') this.put(sheet, p.row, p.col, undefined)
        else if (what === 'contents') this.put(sheet, p.row, p.col, { s: cell.s })
        else {
          const next: Cell = { s: 0 }
          if (cell.v !== undefined) next.v = cell.v
          if (cell.f !== undefined) next.f = cell.f
          if (cell.e !== undefined) next.e = cell.e
          this.put(sheet, p.row, p.col, next)
        }
      }
      if (what !== 'contents' && r.r1 === 0 && r.r2 === MAX_ROWS - 1) {
        for (const [c, info] of [...sheet.cols]) {
          if (c >= r.c1 && c <= r.c2 && info.s) this.patchCol(sheet, c, (x) => delete x.s)
        }
      }
    })
  }

  // Formats

  /** Changes the style of a range; a field set to `undefined` in `patch` is removed. */
  styleRange(sheet: Sheet, range: Range, patch: Partial<StyleJSON>): void {
    const r = normalise(range)
    const wb = this.workbook
    const apply = (s: number): number => wb.styles.intern(mergeStyle(wb.styles.get(s), patch))
    this.transact(() => {
      if (r.r1 === 0 && r.r2 === MAX_ROWS - 1) {
        for (let c = r.c1; c <= r.c2; c++) {
          const cur = sheet.cols.get(c)?.s ?? 0
          const next = apply(cur)
          if (next !== cur) this.patchCol(sheet, c, (x) => (next ? (x.s = next) : delete x.s))
        }
      }
      if (rangeSize(r) > BULK) {
        for (const [key, cell] of [...sheet.cells]) {
          const p = posOfKey(key)
          if (p.row >= r.r1 && p.row <= r.r2 && p.col >= r.c1 && p.col <= r.c2) this.put(sheet, p.row, p.col, { ...cell, s: apply(cell.s) })
        }
        return
      }
      for (let row = r.r1; row <= r.r2; row++) {
        for (let col = r.c1; col <= r.c2; col++) {
          const cell = sheet.get(row, col)
          if (r.r1 === 0 && r.r2 === MAX_ROWS - 1 && !cell) continue
          this.put(sheet, row, col, { ...cell, s: apply(cell?.s ?? sheet.cols.get(col)?.s ?? 0) })
        }
      }
    })
  }

  /** Draws borders in a range: `all` every line, `outer` the frame, `none` removes them all. */
  setBorders(sheet: Sheet, range: Range, mode: BorderMode, line: BorderJSON = { style: 'thin' }): void {
    const r = normalise(range)
    this.transact(() => {
      for (let row = r.r1; row <= r.r2; row++) {
        for (let col = r.c1; col <= r.c2; col++) {
          const b: NonNullable<StyleJSON['border']> = {}
          const top = row === r.r1
          const bottom = row === r.r2
          const left = col === r.c1
          const right = col === r.c2
          const set = (side: 'top' | 'right' | 'bottom' | 'left', on: boolean): void => {
            if (on) b[side] = line
          }
          if (mode === 'none') {
            this.styleRange(sheet, { r1: row, c1: col, r2: row, c2: col }, { border: { top: undefined, right: undefined, bottom: undefined, left: undefined } })
            continue
          }
          if (mode === 'all') (['top', 'right', 'bottom', 'left'] as const).forEach((s) => set(s, true))
          if (mode === 'outer') {
            set('top', top)
            set('bottom', bottom)
            set('left', left)
            set('right', right)
          }
          if (mode === 'inner') {
            set('top', !top)
            set('bottom', !bottom)
            set('left', !left)
            set('right', !right)
          }
          if (mode === 'top') set('top', top)
          if (mode === 'bottom') set('bottom', bottom)
          if (mode === 'left') set('left', left)
          if (mode === 'right') set('right', right)
          if (Object.keys(b).length) this.styleRange(sheet, { r1: row, c1: col, r2: row, c2: col }, { border: b })
        }
      }
    })
  }

  merge(sheet: Sheet, range: Range): void {
    const r = normalise(range)
    if (r.r1 === r.r2 && r.c1 === r.c2) return
    this.transact(() => {
      for (let row = r.r1; row <= r.r2; row++) {
        for (let col = r.c1; col <= r.c2; col++) {
          if (row === r.r1 && col === r.c1) continue
          const cell = sheet.get(row, col)
          if (cell) this.put(sheet, row, col, { s: cell.s })
        }
      }
      this.setMerges(sheet, [...sheet.merges.filter((m) => !intersects(m, r)), r])
    })
  }

  unmerge(sheet: Sheet, range: Range): void {
    const r = normalise(range)
    this.transact(() => this.setMerges(sheet, sheet.merges.filter((m) => !intersects(m, r))))
  }

  private setMerges(sheet: Sheet, after: Range[]): void {
    const before = sheet.merges
    if (JSON.stringify(before) === JSON.stringify(after)) return
    this.rec({ t: 'merges', sheet: sheet.name, before: before.map((m) => ({ ...m })), after })
  }

  // Layout

  private patchCol(sheet: Sheet, col: number, fn: (c: ColumnJSON) => unknown): void {
    const old = sheet.cols.get(col)
    const next: ColumnJSON = { ...old }
    fn(next)
    const empty = Object.keys(next).length === 0
    const before = colToData(this.workbook, old)
    const after = empty ? undefined : colToData(this.workbook, next)
    if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) return
    const d: Delta = { t: 'col', sheet: sheet.name, col }
    if (before) d.before = before
    if (after) d.after = after
    this.rec(d)
  }

  private patchRow(sheet: Sheet, row: number, fn: (c: RowJSON) => unknown): void {
    const old = sheet.rows.get(row)
    const next: RowJSON = { ...old }
    fn(next)
    const empty = Object.keys(next).length === 0
    if (JSON.stringify(old ?? null) === JSON.stringify(empty ? null : next)) return
    const d: Delta = { t: 'row', sheet: sheet.name, row }
    if (old) d.before = { ...old }
    if (!empty) d.after = next
    this.rec(d)
  }

  /** Sets the width in characters; `undefined` restores the default. */
  setColWidth(sheet: Sheet, cols: readonly number[], width: number | undefined): void {
    if (width !== undefined && !(width >= 0 && width <= 255)) throw new SheetError('A column is 0 to 255 characters wide')
    this.transact(() => {
      for (const c of cols) this.patchCol(sheet, c, (x) => (width === undefined ? delete x.w : (x.w = width)))
    })
  }

  /** Sets the height in points; `undefined` restores the default. */
  setRowHeight(sheet: Sheet, rows: readonly number[], height: number | undefined): void {
    if (height !== undefined && !(height >= 0 && height <= 409)) throw new SheetError('A row is 0 to 409 points high')
    this.transact(() => {
      for (const r of rows) this.patchRow(sheet, r, (x) => (height === undefined ? delete x.h : (x.h = height)))
    })
  }

  setHidden(sheet: Sheet, axis: 'row' | 'col', indices: readonly number[], hidden: boolean): void {
    this.transact(() => {
      for (const i of indices) {
        if (axis === 'col') this.patchCol(sheet, i, (x) => (hidden ? (x.hidden = true) : delete x.hidden))
        else this.patchRow(sheet, i, (x) => (hidden ? (x.hidden = true) : delete x.hidden))
      }
    })
  }

  setFreeze(sheet: Sheet, rows: number, cols: number): void {
    if (sheet.freeze.rows === rows && sheet.freeze.cols === cols) return
    this.transact(() => this.rec({ t: 'freeze', sheet: sheet.name, before: { ...sheet.freeze }, after: { rows, cols } }))
  }

  setFilter(sheet: Sheet, range: Range | undefined): void {
    if (JSON.stringify(sheet.filter ?? null) === JSON.stringify(range ? normalise(range) : null)) return
    this.transact(() => {
      const d: Delta = { t: 'filter', sheet: sheet.name }
      if (sheet.filter) d.before = { ...sheet.filter }
      if (range) d.after = normalise(range)
      this.rec(d)
    })
  }

  // Rows and columns

  insert(sheet: Sheet, axis: 'row' | 'col', at: number, count = 1): void {
    if (count < 1) return
    this.transact(() => this.restructure(sheet, { axis, at, count }))
  }

  remove(sheet: Sheet, axis: 'row' | 'col', at: number, count = 1): void {
    if (count < 1) return
    this.transact(() => this.restructure(sheet, { axis, at, count: -count }))
  }

  private restructure(sheet: Sheet, s: Structure): void {
    const wb = this.workbook
    const limit = s.axis === 'row' ? MAX_ROWS : MAX_COLS
    const adjust = (f: string, owner: Sheet): string => adjustFormula(f, owner.name, sheet.name, s)

    for (const other of wb.sheets) {
      if (other === sheet) continue
      for (const [key, cell] of [...other.cells]) {
        if (cell.f === undefined) continue
        const f = adjust(cell.f, other)
        if (f !== cell.f) {
          const p = posOfKey(key)
          this.put(other, p.row, p.col, { ...cell, f })
        }
      }
    }

    const entries = [...sheet.cells]
    const next = new Map<number, Cell>()
    for (const [key, cell] of entries) {
      const p = posOfKey(key)
      const i = moveIndex(s.axis === 'row' ? p.row : p.col, s)
      if (i === undefined || i >= limit) continue
      const moved = s.axis === 'row' ? keyOf(i, p.col) : keyOf(p.row, i)
      next.set(moved, cell.f === undefined ? cell : { ...cell, f: adjust(cell.f, sheet) })
    }
    const wbRef = this.workbook
    for (const [key, cell] of entries) {
      const n = next.get(key)
      if (n && sameData(cellToData(wbRef, cell), cellToData(wbRef, n))) continue
      const p = posOfKey(key)
      this.put(sheet, p.row, p.col, undefined)
    }
    for (const [key, cell] of next) {
      if (sheet.cells.has(key)) continue
      const p = posOfKey(key)
      this.put(sheet, p.row, p.col, cell)
    }

    if (s.axis === 'col') {
      const old = new Map(sheet.cols)
      const moved = new Map<number, ColumnJSON>()
      for (const [c, info] of old) {
        const i = moveIndex(c, s)
        if (i !== undefined && i < MAX_COLS) moved.set(i, info)
      }
      for (const c of new Set([...old.keys(), ...moved.keys()])) {
        const before = old.get(c)
        const after = moved.get(c)
        if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) continue
        const d: Delta = { t: 'col', sheet: sheet.name, col: c }
        const b = colToData(wb, before)
        const a = colToData(wb, after)
        if (b) d.before = b
        if (a) d.after = a
        this.rec(d)
      }
    } else {
      const old = new Map(sheet.rows)
      const moved = new Map<number, RowJSON>()
      for (const [r, info] of old) {
        const i = moveIndex(r, s)
        if (i !== undefined && i < MAX_ROWS) moved.set(i, info)
      }
      for (const r of new Set([...old.keys(), ...moved.keys()])) {
        const before = old.get(r)
        const after = moved.get(r)
        if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) continue
        const d: Delta = { t: 'row', sheet: sheet.name, row: r }
        if (before) d.before = { ...before }
        if (after) d.after = { ...after }
        this.rec(d)
      }
    }

    const span = (r: Range): Range | undefined => {
      if (s.axis === 'row') {
        const m = mapSpan(r.r1, r.r2, MAX_ROWS, s)
        return m && { ...r, r1: m[0], r2: m[1] }
      }
      const m = mapSpan(r.c1, r.c2, MAX_COLS, s)
      return m && { ...r, c1: m[0], c2: m[1] }
    }
    const merges = sheet.merges.map(span).filter((r): r is Range => r !== undefined && (r.r1 !== r.r2 || r.c1 !== r.c2))
    this.setMerges(sheet, merges)
    if (sheet.filter) {
      const f = span(sheet.filter)
      if (JSON.stringify(f ?? null) !== JSON.stringify(sheet.filter)) this.setFilter(sheet, f)
    }
    const fr = sheet.freeze
    const frozen = s.axis === 'row' ? fr.rows : fr.cols
    if (frozen > 0) {
      let nf = frozen
      if (s.count > 0 && s.at < frozen) nf = frozen + s.count
      if (s.count < 0) nf = frozen - Math.max(0, Math.min(frozen, s.at - s.count) - s.at)
      if (nf !== frozen) this.setFreeze(sheet, s.axis === 'row' ? nf : fr.rows, s.axis === 'col' ? nf : fr.cols)
    }
    this.restructureRules(sheet, s, span, adjust)
    this.restructureCharts(sheet, s)
    const names = wb.names.map((n) => ({ ...n, ref: adjustFormula(n.ref, n.sheet ?? '', sheet.name, s) }))
    if (JSON.stringify(names) !== JSON.stringify(wb.names)) this.rec({ t: 'names', before: wb.names.map((n) => ({ ...n })), after: names })
  }

  // Rules and links

  /** Replaces the conditional formats of a sheet. Earlier rules take precedence. */
  setConditionalFormats(sheet: Sheet, rules: readonly CfRuleJSON[]): void {
    const after = rules.map((r, i) => parseCfRule(r, i))
    checkRuleCount(after.length, 'conditional formats')
    this.transact(() => this.rec({ t: 'cf', sheet: sheet.name, before: clone(sheet.cf), after }))
  }

  setValidations(sheet: Sheet, rules: readonly ValidationJSON[]): void {
    const after = rules.map((r, i) => parseValidation(r, i))
    checkRuleCount(after.length, 'validations')
    this.transact(() => this.rec({ t: 'validations', sheet: sheet.name, before: clone(sheet.validations), after }))
  }

  /** Puts a hyperlink on a cell, or removes it when `link` is `undefined`. */
  setLink(sheet: Sheet, row: number, col: number, link: LinkJSON | undefined): void {
    const after = link ? parseLink(link, 'link') : undefined
    const before = sheet.links.get(keyOf(row, col))
    if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) return
    this.transact(() => {
      const d: Delta = { t: 'link', sheet: sheet.name, row, col }
      if (before) d.before = { ...before }
      if (after) d.after = after
      this.rec(d)
    })
  }

  private restructureRules(sheet: Sheet, s: Structure, span: (r: Range) => Range | undefined, adjust: (f: string, owner: Sheet) => string): void {
    const spans = (sqref: string): string | undefined => {
      const kept = (parseSqref(sqref) ?? []).map(span).filter((r): r is Range => r !== undefined)
      return kept.length ? sqrefName(kept) : undefined
    }
    const fix = (f: string | undefined): string | undefined => (f === undefined ? undefined : adjust(f, sheet))
    const cf: CfRuleJSON[] = []
    for (const rule of sheet.cf) {
      const range = spans(rule.range)
      if (range === undefined) continue
      const next: CfRuleJSON = { ...rule, range }
      for (const k of ['a', 'b', 'formula'] as const) if (rule[k] !== undefined) next[k] = fix(rule[k])
      cf.push(next)
    }
    if (JSON.stringify(cf) !== JSON.stringify(sheet.cf)) this.rec({ t: 'cf', sheet: sheet.name, before: clone(sheet.cf), after: cf })
    const validations: ValidationJSON[] = []
    for (const rule of sheet.validations) {
      const range = spans(rule.range)
      if (range === undefined) continue
      const next: ValidationJSON = { ...rule, range }
      for (const k of ['a', 'b', 'source'] as const) if (rule[k] !== undefined) next[k] = fix(rule[k])
      validations.push(next)
    }
    if (JSON.stringify(validations) !== JSON.stringify(sheet.validations)) {
      this.rec({ t: 'validations', sheet: sheet.name, before: clone(sheet.validations), after: validations })
    }
    const arrivals: { row: number; col: number; link: LinkJSON }[] = []
    for (const [key, link] of [...sheet.links]) {
      const p = posOfKey(key)
      const i = moveIndex(s.axis === 'row' ? p.row : p.col, s)
      const to = i === undefined ? undefined : s.axis === 'row' ? { row: i, col: p.col } : { row: p.row, col: i }
      if (to && to.row === p.row && to.col === p.col) continue
      this.rec({ t: 'link', sheet: sheet.name, row: p.row, col: p.col, before: { ...link } })
      if (to && to.row < MAX_ROWS && to.col < MAX_COLS) arrivals.push({ ...to, link })
    }
    for (const a of arrivals) this.rec({ t: 'link', sheet: sheet.name, row: a.row, col: a.col, after: { ...a.link } })
  }

  // Charts

  private setCharts(sheet: Sheet, after: ChartJSON[]): void {
    this.transact(() => this.rec({ t: 'charts', sheet: sheet.name, before: clone(sheet.charts), after }))
  }

  /** Puts a chart on a sheet. Its `id` must not be in use. */
  addChart(sheet: Sheet, chart: ChartJSON): ChartJSON {
    const c = parseChart(chart)
    if (sheet.charts.some((x) => x.id === c.id)) throw new SheetError(`There is already a chart "${c.id}"`)
    if (sheet.charts.length >= MAX_CHARTS) throw new SheetError(`A sheet holds at most ${MAX_CHARTS} charts`)
    this.setCharts(sheet, [...clone(sheet.charts), c])
    return c
  }

  /** Changes parts of a chart. The change is made to the chart as it is when this runs, so edits to different parts by different people both stay. */
  updateChart(sheet: Sheet, id: string, patch: Partial<Omit<ChartJSON, 'id'>>): void {
    const i = sheet.charts.findIndex((c) => c.id === id)
    if (i < 0) throw new SheetError(`There is no chart "${id}"`)
    const next = parseChart({ ...clone(sheet.charts[i]!), ...patch, id })
    if (JSON.stringify(next) === JSON.stringify(sheet.charts[i])) return
    const after = clone(sheet.charts)
    after[i] = next
    this.setCharts(sheet, after)
  }

  removeChart(sheet: Sheet, id: string): void {
    if (!sheet.charts.some((c) => c.id === id)) return
    this.setCharts(
      sheet,
      sheet.charts.filter((c) => c.id !== id).map((c) => clone(c)),
    )
  }

  /** Repoints charts after rows or columns moved: the cells they plot, and where the charts stand on `sheet`. */
  private restructureCharts(sheet: Sheet, s: Structure): void {
    for (const owner of this.workbook.sheets) {
      if (owner.charts.length === 0) continue
      const fix = (f: string | undefined): string | undefined => (f === undefined ? undefined : adjustFormula(f, owner.name, sheet.name, s))
      const after = owner.charts.map((c) => {
        const next: ChartJSON = { ...clone(c), series: c.series.map((se) => ({ ...se })) }
        for (const se of next.series) {
          se.values = fix(se.values)!
          if (se.categories !== undefined) se.categories = fix(se.categories)
          if (se.nameRef !== undefined) se.nameRef = fix(se.nameRef)
        }
        if (owner === sheet) {
          const i = moveIndex(s.axis === 'row' ? c.at.row : c.at.col, s)
          const moved = i === undefined ? Math.max(0, s.at) : i
          next.at = s.axis === 'row' ? { ...next.at, row: Math.min(moved, MAX_ROWS - 1) } : { ...next.at, col: Math.min(moved, MAX_COLS - 1) }
        }
        return next
      })
      if (JSON.stringify(after) !== JSON.stringify(owner.charts)) this.rec({ t: 'charts', sheet: owner.name, before: clone(owner.charts), after })
    }
  }

  // Data
  /** Sorts the rows of a range by one or more columns (given as absolute column numbers). Blank cells always go last. */
  sort(sheet: Sheet, range: Range, keys: readonly { col: number; ascending: boolean }[], header = false): void {
    const r = normalise(range)
    if (sheet.merges.some((m) => intersects(m, r))) throw new SheetError('A range with merged cells cannot be sorted')
    const first = r.r1 + (header ? 1 : 0)
    if (first >= r.r2 || keys.length === 0) return
    const rows: number[] = []
    for (let row = first; row <= r.r2; row++) rows.push(row)
    const rank = (c: Cell | undefined): number => {
      if (!c || (c.v === undefined && c.e === undefined)) return 4
      if (c.e !== undefined) return 3
      return typeof c.v === 'number' ? 0 : typeof c.v === 'string' ? 1 : 2
    }
    const sorted = [...rows].sort((a, b) => {
      for (const k of keys) {
        const ca = sheet.get(a, k.col)
        const cb = sheet.get(b, k.col)
        const ra = rank(ca)
        const rb = rank(cb)
        if (ra === 4 || rb === 4) {
          if (ra !== rb) return ra === 4 ? 1 : -1
          continue
        }
        let d: number
        if (ra !== rb) d = ra - rb
        else if (ra === 0) d = (ca!.v as number) - (cb!.v as number)
        else if (ra === 1) d = (ca!.v as string).toLowerCase().localeCompare((cb!.v as string).toLowerCase())
        else if (ra === 2) d = Number(ca!.v) - Number(cb!.v)
        else d = String(ca!.e).localeCompare(String(cb!.e))
        if (d !== 0) return k.ascending ? d : -d
      }
      return a - b
    })
    const snapshot = new Map<number, (Cell | undefined)[]>()
    for (const row of rows) {
      const line: (Cell | undefined)[] = []
      for (let c = r.c1; c <= r.c2; c++) line.push(sheet.get(row, c))
      snapshot.set(row, line)
    }
    this.transact(() => {
      sorted.forEach((src, i) => {
        const dst = first + i
        if (src === dst) return
        snapshot.get(src)!.forEach((cell, j) => {
          const moved = cell && cell.f !== undefined ? { ...cell, f: shiftFormula(cell.f, dst - src, 0) } : cell
          this.put(sheet, dst, r.c1 + j, moved)
        })
      })
    })
  }

  /** Continues the cells of `source` by `count` rows or columns in a direction, as dragging the fill handle does. Returns the range that was filled. */
  fill(sheet: Sheet, source: Range, direction: 'down' | 'up' | 'right' | 'left', count: number): Range {
    const r = normalise(source)
    const vertical = direction === 'down' || direction === 'up'
    const forward = direction === 'down' || direction === 'right'
    const length = vertical ? r.r2 - r.r1 + 1 : r.c2 - r.c1 + 1
    const lines = vertical ? r.c2 - r.c1 + 1 : r.r2 - r.r1 + 1
    const start = vertical ? r.r1 : r.c1
    const end = vertical ? r.r2 : r.c2
    const limit = vertical ? MAX_ROWS : MAX_COLS
    const at = (line: number, i: number): [number, number] => (vertical ? [i, r.c1 + line] : [r.r1 + line, i])
    const max = forward ? Math.min(count, limit - 1 - end) : Math.min(count, start)
    if (max < 1) return r
    this.transact(() => {
      for (let line = 0; line < lines; line++) {
        const seedCells: (Cell | undefined)[] = []
        for (let i = start; i <= end; i++) seedCells.push(sheet.get(...at(line, i)))
        const plain = seedCells.every((c) => c !== undefined && c.f === undefined && c.e === undefined && c.v !== undefined)
        const series = plain ? continueSeries(seedCells.map((c) => c!.v as CellScalar), max, !forward) : undefined
        for (let k = 1; k <= max; k++) {
          const srcIdx = forward ? (k - 1) % length : length - 1 - ((k - 1) % length)
          const src = seedCells[srcIdx]
          const dstI = forward ? end + k : start - k
          const [row, col] = at(line, dstI)
          if (!src) {
            this.put(sheet, row, col, undefined)
            continue
          }
          const next: Cell = { s: src.s }
          if (series) next.v = series[k - 1]!
          else if (src.f !== undefined) {
            const delta = dstI - (start + srcIdx)
            next.f = shiftFormula(src.f, vertical ? delta : 0, vertical ? 0 : delta)
          } else {
            if (src.v !== undefined) next.v = src.v
            if (src.e !== undefined) next.e = src.e
          }
          this.put(sheet, row, col, next)
        }
      }
    })
    return vertical
      ? forward
        ? { ...r, r2: r.r2 + max }
        : { ...r, r1: r.r1 - max }
      : forward
        ? { ...r, c2: r.c2 + max }
        : { ...r, c1: r.c1 - max }
  }

  // Clipboard

  copy(sheet: Sheet, range: Range): Clip {
    const r = normalise(range)
    const cells: (CellData | undefined)[][] = []
    for (let row = r.r1; row <= r.r2; row++) {
      const line: (CellData | undefined)[] = []
      for (let col = r.c1; col <= r.c2; col++) line.push(cellToData(this.workbook, sheet.get(row, col)))
      cells.push(line)
    }
    const merges = sheet.merges.filter((m) => m.r1 >= r.r1 && m.r2 <= r.r2 && m.c1 >= r.c1 && m.c2 <= r.c2).map((m) => ({ ...m }))
    return { sheet: sheet.name, range: r, cells, merges }
  }

  /**
   * Pastes a clip with its top left corner at the top left of `target`; when
   * `target` is a whole multiple of the clip, the clip is repeated to fill it.
   * With `cut`, the source is emptied and formulas keep pointing where they did.
   * Returns the range that was written.
   */
  paste(clip: Clip, sheet: Sheet, target: Range, options: { mode?: PasteMode; cut?: boolean } = {}): Range {
    const mode = options.mode ?? 'all'
    const t = normalise(target)
    const h = clip.cells.length
    const w = h ? clip.cells[0]!.length : 0
    if (h === 0 || w === 0) return t
    const wb = this.workbook
    const tileRows = (t.r2 - t.r1 + 1) % h === 0 ? (t.r2 - t.r1 + 1) / h : 1
    const tileCols = (t.c2 - t.c1 + 1) % w === 0 ? (t.c2 - t.c1 + 1) / w : 1
    const out: Range = {
      r1: t.r1,
      c1: t.c1,
      r2: Math.min(MAX_ROWS - 1, t.r1 + h * tileRows - 1),
      c2: Math.min(MAX_COLS - 1, t.c1 + w * tileCols - 1),
    }
    const origin = wb.sheet(clip.sheet)
    this.transact(() => {
      if (options.cut && origin) this.clear(origin, clip.range, 'all')
      for (let tr = 0; tr < tileRows; tr++) {
        for (let tc = 0; tc < tileCols; tc++) {
          const baseRow = t.r1 + tr * h
          const baseCol = t.c1 + tc * w
          for (let i = 0; i < h; i++) {
            for (let j = 0; j < w; j++) {
              const row = baseRow + i
              const col = baseCol + j
              if (row >= MAX_ROWS || col >= MAX_COLS) continue
              const src = clip.cells[i]![j]
              const dest = sheet.get(row, col)
              let next: Cell | undefined
              if (mode === 'formats') {
                const st = src?.st ? wb.styles.intern(src.st) : 0
                next = { ...dest, s: st }
              } else if (mode === 'values') {
                next = { s: dest?.s ?? 0 }
                if (src?.v !== undefined) next.v = src.v
                if (src?.e !== undefined) next.e = src.e
              } else {
                next = dataToCell(wb, src)
                if (next && next.f !== undefined && !options.cut) {
                  next.f = shiftFormula(next.f, row - (clip.range.r1 + i), col - (clip.range.c1 + j))
                }
              }
              this.put(sheet, row, col, next)
            }
          }
          if (mode === 'all' && clip.merges.length) {
            const shifted = clip.merges.map((m) => ({
              r1: m.r1 - clip.range.r1 + baseRow,
              r2: m.r2 - clip.range.r1 + baseRow,
              c1: m.c1 - clip.range.c1 + baseCol,
              c2: m.c2 - clip.range.c1 + baseCol,
            }))
            const block = { r1: baseRow, c1: baseCol, r2: baseRow + h - 1, c2: baseCol + w - 1 }
            this.setMerges(sheet, [...sheet.merges.filter((m) => !intersects(m, block)), ...shifted])
          }
        }
      }
    })
    return out
  }

  // Sheets

  addSheet(name?: string, at?: number): Sheet {
    const wb = this.workbook
    const n = name ?? wb.freshSheetName()
    checkSheetName(n, wb.sheets.map((s) => s.name))
    this.transact(() => this.rec({ t: 'addSheet', name: n, at: at ?? wb.sheets.length }))
    return wb.sheet(n)!
  }

  removeSheet(sheet: Sheet): void {
    const wb = this.workbook
    if (wb.sheets.length <= 1) throw new SheetError('A workbook needs at least one sheet')
    if (wb.sheets.filter((s) => !s.hidden && s !== sheet).length === 0) throw new SheetError('A workbook needs a visible sheet')
    this.transact(() => {
      for (const d of clearingDeltas(wb, sheet.name)) this.rec(d)
      const props: { hidden?: boolean; gridlines?: boolean; tabColor?: string } = {}
      if (sheet.hidden) props.hidden = true
      if (!sheet.gridlines) props.gridlines = false
      if (sheet.tabColor) props.tabColor = sheet.tabColor
      this.rec({ t: 'removeSheet', name: sheet.name, at: wb.sheets.indexOf(sheet), props })
    })
  }

  renameSheet(sheet: Sheet, name: string): void {
    const wb = this.workbook
    if (name === sheet.name) return
    checkSheetName(name, wb.sheets.filter((s) => s !== sheet).map((s) => s.name))
    const from = sheet.name
    this.transact(() => {
      this.rec({ t: 'rename', from, to: name })
      for (const other of wb.sheets) {
        for (const [key, cell] of [...other.cells]) {
          if (cell.f === undefined) continue
          const f = renameSheetInFormula(cell.f, from, name)
          if (f !== cell.f) {
            const p = posOfKey(key)
            this.put(other, p.row, p.col, { ...cell, f })
          }
        }
      }
      for (const owner of wb.sheets) {
        if (owner.charts.length === 0) continue
        const fix = (f: string | undefined): string | undefined => (f === undefined ? undefined : renameSheetInFormula(f, from, name))
        const after = owner.charts.map((c) => ({ ...clone(c), series: c.series.map((se) => ({ ...se, values: fix(se.values)!, ...(se.categories !== undefined ? { categories: fix(se.categories) } : {}), ...(se.nameRef !== undefined ? { nameRef: fix(se.nameRef) } : {}) })) }))
        if (JSON.stringify(after) !== JSON.stringify(owner.charts)) this.rec({ t: 'charts', sheet: owner.name === from ? name : owner.name, before: clone(owner.charts), after })
      }
      const names = wb.names.map((n) => {
        const out: DefinedNameJSON = { ...n, ref: renameSheetInFormula(n.ref, from, name) }
        if (n.sheet !== undefined && n.sheet.toLowerCase() === from.toLowerCase()) out.sheet = name
        return out
      })
      if (JSON.stringify(names) !== JSON.stringify(wb.names)) this.rec({ t: 'names', before: wb.names.map((n) => ({ ...n })), after: names })
    })
  }

  moveSheet(sheet: Sheet, to: number): void {
    const from = this.workbook.sheets.indexOf(sheet)
    const target = Math.max(0, Math.min(this.workbook.sheets.length - 1, to))
    if (from === target) return
    this.transact(() => this.rec({ t: 'moveSheet', from, to: target }))
  }

  setSheetProp(sheet: Sheet, prop: SheetProp, value: boolean | string | undefined): void {
    if (prop === 'hidden' && value === true && this.workbook.sheets.every((s) => s === sheet || s.hidden)) throw new SheetError('A workbook needs a visible sheet')
    if (prop === 'tabColor' && value !== undefined && !/^[0-9A-Fa-f]{6}$/.test(String(value))) throw new SheetError('tabColor must be a colour')
    const before = prop === 'tabColor' ? sheet.tabColor : prop === 'hidden' ? sheet.hidden : sheet.gridlines
    const after = typeof value === 'string' ? value.toUpperCase() : value
    if (before === after) return
    this.transact(() => this.rec({ t: 'prop', sheet: sheet.name, prop, before, after }))
  }

  setNames(names: readonly DefinedNameJSON[]): void {
    this.transact(() => this.rec({ t: 'names', before: this.workbook.names.map((n) => ({ ...n })), after: names.map((n) => ({ ...n })) }))
  }
}
