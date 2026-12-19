import type { FormatLocale } from '../format/numfmt'
import { MAX_COLS, keyOf, posOfKey } from '../model/ref'
import type { ErrorCode } from '../model/types'
import type { Cell, Sheet, Workbook } from '../model/workbook'
import { FormulaSyntaxError, walk, type Node } from './ast'
import { evaluate, resultOf } from './eval'
import { FUNCTIONS } from './functions'
import { parseFormula } from './parse'
import { NAME, REF, XError, isError, type Ctx, type Scalar } from './value'

export interface EngineOptions {
  /** The time "now", in milliseconds since 1970. */
  now?: () => number
  /** A number from 0 up to but not including 1. */
  random?: () => number
  locale?: FormatLocale
}

export interface CellRef {
  sheet: Sheet
  row: number
  col: number
}

interface Dep {
  sheet: Sheet
  r1: number
  c1: number
  r2: number
  c2: number
}

interface RangeEntry extends Dep {
  owner: number
}

interface FormulaInfo extends CellRef {
  id: number
  ast: Node | null
  deps: Dep[]
  volatile: boolean
  ranges: RangeEntry[]
}

const ID_SPAN = 2 ** 35

function idOf(sheet: Sheet, row: number, col: number): number {
  return sheet.id * ID_SPAN + keyOf(row, col)
}

const ERROR_BY_CODE = new Map<string, XError>()

/**
 * Keeps the values of formulas right. It does not own the workbook: tell it
 * which cells changed and it calculates what depends on them.
 */
export class Engine {
  private readonly formulas = new Map<number, FormulaInfo>()
  private readonly dependents = new Map<number, Set<number>>()
  private readonly rangeDeps = new Map<number, Set<RangeEntry>>()
  private readonly formulaKeys = new Map<number, Set<number>>()
  private readonly volatile = new Set<number>()
  private readonly ast = new Map<string, Node | null>()
  private pending = new Set<number>()
  private computing = new Set<number>()
  private readonly options: Required<Pick<EngineOptions, 'now' | 'random'>> & { locale?: FormatLocale }

  constructor(
    readonly workbook: Workbook,
    options: EngineOptions = {},
  ) {
    this.options = { now: options.now ?? Date.now, random: options.random ?? Math.random, locale: options.locale }
  }

  /**
   * Reads every formula again and calculates them; call it after loading or after changing names or sheets.
   * With `missing`, a formula that already has a value keeps it, which is right for a file that another program calculated.
   */
  rebuild(mode: 'all' | 'missing' = 'all'): void {
    this.formulas.clear()
    this.dependents.clear()
    this.rangeDeps.clear()
    this.formulaKeys.clear()
    this.volatile.clear()
    for (const sheet of this.workbook.sheets) {
      for (const [key, cell] of sheet.cells) {
        if (cell.f === undefined) continue
        const { row, col } = posOfKey(key)
        this.register(sheet, row, col, cell.f)
      }
    }
    this.pending = new Set(this.formulas.keys())
    if (mode === 'missing') {
      for (const info of this.formulas.values()) {
        const cell = info.sheet.get(info.row, info.col)
        if (cell && (cell.v !== undefined || cell.e !== undefined)) this.pending.delete(info.id)
      }
    }
    this.run([...this.pending])
  }

  /**
   * Recalculates after the given cells changed their content (value, formula
   * or both) and returns every cell whose value changed, the given ones among
   * them. A cell given with no formula any more is forgotten by the engine.
   */
  recalc(changed: CellRef[]): CellRef[] {
    const dirty = new Set<number>()
    const roots: number[] = []
    const result = new Map<number, CellRef>()
    for (const c of changed) {
      const id = idOf(c.sheet, c.row, c.col)
      const cell = c.sheet.get(c.row, c.col)
      if (cell?.f !== undefined) this.register(c.sheet, c.row, c.col, cell.f)
      else this.unregister(id)
      result.set(id, c)
      roots.push(id)
    }
    const queue = [...roots]
    const visit = (id: number): void => {
      if (dirty.has(id) || !this.formulas.has(id)) return
      dirty.add(id)
      queue.push(id)
    }
    for (const id of roots) visit(id)
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!
      const sheetId = Math.floor(id / ID_SPAN)
      const key = id - sheetId * ID_SPAN
      for (const d of this.dependents.get(id) ?? []) visit(d)
      const entries = this.rangeDeps.get(sheetId)
      if (entries) {
        const pos = posOfKey(key)
        for (const e of entries) if (pos.row >= e.r1 && pos.row <= e.r2 && pos.col >= e.c1 && pos.col <= e.c2) visit(e.owner)
      }
    }
    for (const v of this.volatile) visit(v)
    const ids = [...dirty]
    this.pending = dirty
    const before = new Map<number, string>()
    for (const id of ids) before.set(id, this.snapshot(this.formulas.get(id)!))
    this.run(ids)
    for (const id of ids) {
      const info = this.formulas.get(id)!
      if (before.get(id) !== this.snapshot(info)) result.set(id, info)
    }
    return [...result.values()]
  }

  /** The value of a cell as a calculation sees it. */
  valueAt(sheet: Sheet, row: number, col: number): Scalar {
    return this.read(sheet, row, col)
  }

  /** Calculates a formula that is not in a cell, as if it were written in the cell at `row`, `col`. A formula that does not parse gives #NAME?. */
  evaluateAt(formula: string, sheet: Sheet, row: number, col: number): Scalar {
    const ast = this.parse(formula.startsWith('=') ? formula.slice(1) : formula)
    if (!ast) return NAME
    const ctx = this.context({ sheet, row, col })
    return resultOf(evaluate(ast, ctx), ctx)
  }

  /** The syntax error of a cell's formula, if it has one. */
  syntaxError(sheet: Sheet, row: number, col: number): FormulaSyntaxError | undefined {
    const cell = sheet.get(row, col)
    if (cell?.f === undefined) return undefined
    try {
      parseFormula(cell.f)
    } catch (e) {
      if (e instanceof FormulaSyntaxError) return e
      throw e
    }
    return undefined
  }

  private snapshot(c: CellRef): string {
    const cell = c.sheet.get(c.row, c.col)
    return cell ? (cell.e ?? `${typeof cell.v}:${String(cell.v)}`) : ''
  }

  private parse(text: string): Node | null {
    let n = this.ast.get(text)
    if (n === undefined) {
      try {
        n = parseFormula(text)
      } catch (e) {
        if (!(e instanceof FormulaSyntaxError)) throw e
        n = null
      }
      if (this.ast.size > 5000) this.ast.clear()
      this.ast.set(text, n)
    }
    return n
  }

  private resolveName(name: string, sheet: Sheet): string | undefined {
    const lower = name.toLowerCase()
    const names = this.workbook.names
    const local = names.find((n) => n.name.toLowerCase() === lower && n.sheet !== undefined && n.sheet.toLowerCase() === sheet.name.toLowerCase())
    return (local ?? names.find((n) => n.name.toLowerCase() === lower && n.sheet === undefined))?.ref
  }

  private depsOf(ast: Node, owner: Sheet, depth = 0): { deps: Dep[]; volatile: boolean } {
    const deps: Dep[] = []
    let volatile = false
    const add = (sheetName: string | undefined, r1: number, c1: number, r2: number, c2: number): void => {
      const sheet = sheetName === undefined ? owner : this.workbook.sheet(sheetName)
      if (sheet) deps.push({ sheet, r1, c1, r2, c2 })
    }
    walk(ast, (n) => {
      if (n.k === 'ref') add(n.sheet, n.row, n.col, n.row, n.col)
      else if (n.k === 'range') add(n.sheet, n.r1, n.c1, n.r2, n.c2)
      else if (n.k === 'call') {
        if (FUNCTIONS[n.name]?.volatile) volatile = true
      } else if (n.k === 'name' && depth < 8) {
        const ref = this.resolveName(n.name, owner)
        const target = ref === undefined ? null : this.parse(ref)
        if (target) {
          const inner = this.depsOf(target, owner, depth + 1)
          deps.push(...inner.deps)
          if (inner.volatile) volatile = true
        }
      }
    })
    return { deps, volatile }
  }

  private register(sheet: Sheet, row: number, col: number, text: string): void {
    const id = idOf(sheet, row, col)
    this.unregister(id)
    const ast = this.parse(text)
    const { deps, volatile } = ast ? this.depsOf(ast, sheet) : { deps: [], volatile: false }
    const info: FormulaInfo = { sheet, row, col, id, ast, deps, volatile, ranges: [] }
    for (const d of deps) {
      if (d.r1 === d.r2 && d.c1 === d.c2) {
        const pid = idOf(d.sheet, d.r1, d.c1)
        let set = this.dependents.get(pid)
        if (!set) this.dependents.set(pid, (set = new Set()))
        set.add(id)
      } else {
        const entry: RangeEntry = { ...d, owner: id }
        info.ranges.push(entry)
        let set = this.rangeDeps.get(d.sheet.id)
        if (!set) this.rangeDeps.set(d.sheet.id, (set = new Set()))
        set.add(entry)
      }
    }
    if (volatile) this.volatile.add(id)
    let keys = this.formulaKeys.get(sheet.id)
    if (!keys) this.formulaKeys.set(sheet.id, (keys = new Set()))
    keys.add(keyOf(row, col))
    this.formulas.set(id, info)
  }

  private unregister(id: number): void {
    const info = this.formulas.get(id)
    if (!info) return
    for (const d of info.deps) {
      if (d.r1 === d.r2 && d.c1 === d.c2) {
        const pid = idOf(d.sheet, d.r1, d.c1)
        const set = this.dependents.get(pid)
        set?.delete(id)
        if (set && set.size === 0) this.dependents.delete(pid)
      }
    }
    for (const e of info.ranges) this.rangeDeps.get(e.sheet.id)?.delete(e)
    this.volatile.delete(id)
    this.formulaKeys.get(info.sheet.id)?.delete(keyOf(info.row, info.col))
    this.formulas.delete(id)
  }

  /** The formula cells that `info` reads and that are among `dirty`. */
  private *precedents(info: FormulaInfo, dirty: Set<number>, dirtyKeys: Map<number, number[]>): Generator<number> {
    for (const d of info.deps) {
      if (d.r1 === d.r2 && d.c1 === d.c2) {
        const id = idOf(d.sheet, d.r1, d.c1)
        if (dirty.has(id)) yield id
        continue
      }
      const area = (d.r2 - d.r1 + 1) * (d.c2 - d.c1 + 1)
      const keys = dirtyKeys.get(d.sheet.id) ?? []
      if (keys.length <= area) {
        for (const key of keys) {
          const col = key % MAX_COLS
          const row = (key - col) / MAX_COLS
          if (row >= d.r1 && row <= d.r2 && col >= d.c1 && col <= d.c2) yield d.sheet.id * ID_SPAN + key
        }
      } else {
        for (let r = d.r1; r <= d.r2; r++) for (let c = d.c1; c <= d.c2; c++) {
          const id = idOf(d.sheet, r, c)
          if (dirty.has(id)) yield id
        }
      }
    }
  }

  private run(ids: number[]): void {
    const dirty = new Set(ids)
    const dirtyKeys = new Map<number, number[]>()
    for (const id of dirty) {
      const sheetId = Math.floor(id / ID_SPAN)
      let list = dirtyKeys.get(sheetId)
      if (!list) dirtyKeys.set(sheetId, (list = []))
      list.push(id - sheetId * ID_SPAN)
    }
    const order: number[] = []
    const state = new Map<number, 1 | 2>()
    const cyclic = new Set<number>()
    for (const root of ids) {
      if (state.has(root)) continue
      const stack: { id: number; it: Generator<number> }[] = [{ id: root, it: this.precedents(this.formulas.get(root)!, dirty, dirtyKeys) }]
      state.set(root, 1)
      while (stack.length) {
        const top = stack[stack.length - 1]!
        const next = top.it.next()
        if (next.done) {
          stack.pop()
          state.set(top.id, 2)
          order.push(top.id)
          continue
        }
        const p = next.value
        const st = state.get(p)
        if (st === 2) continue
        if (st === 1) {
          let inLoop = false
          for (const frame of stack) {
            if (frame.id === p) inLoop = true
            if (inLoop) cyclic.add(frame.id)
          }
          continue
        }
        const pi = this.formulas.get(p)
        if (!pi) continue
        state.set(p, 1)
        stack.push({ id: p, it: this.precedents(pi, dirty, dirtyKeys) })
      }
    }
    for (const id of order) {
      if (!this.pending.has(id)) continue
      if (cyclic.has(id)) this.store(this.formulas.get(id)!, REF)
      else this.calculate(id)
    }
    this.pending.clear()
  }

  private store(c: CellRef, value: Scalar): void {
    const prev = c.sheet.get(c.row, c.col)
    const cell: Cell = { s: prev?.s ?? 0 }
    if (prev?.f !== undefined) cell.f = prev.f
    if (isError(value)) cell.e = value.code
    else if (value !== null) cell.v = value
    c.sheet.cells.set(keyOf(c.row, c.col), cell)
    this.pending.delete(idOf(c.sheet, c.row, c.col))
  }

  private calculate(id: number): void {
    const info = this.formulas.get(id)
    if (!info) return
    this.pending.delete(id)
    this.computing.add(id)
    try {
      if (!info.ast) {
        this.store(info, NAME)
        return
      }
      const ctx = this.context(info)
      this.store(info, resultOf(evaluate(info.ast, ctx), ctx))
    } finally {
      this.computing.delete(id)
    }
  }

  private read(sheet: Sheet, row: number, col: number): Scalar {
    const id = idOf(sheet, row, col)
    if (this.pending.has(id)) {
      if (this.computing.has(id)) return REF
      this.calculate(id)
    }
    const cell = sheet.get(row, col)
    if (!cell) return null
    if (cell.e !== undefined) return errorValue(cell.e)
    return cell.v ?? null
  }

  private context(info: CellRef): Ctx {
    return {
      sheet: info.sheet,
      row: info.row,
      col: info.col,
      cell: (sheet, row, col) => this.read(sheet, row, col),
      sheetByName: (name) => this.workbook.sheet(name),
      nameRef: (name) => this.resolveName(name, info.sheet),
      now: this.options.now,
      random: this.options.random,
      date1904: this.workbook.date1904,
      locale: this.options.locale,
    }
  }
}

function errorValue(code: ErrorCode): XError {
  let e = ERROR_BY_CODE.get(code)
  if (!e) ERROR_BY_CODE.set(code, (e = new XError(code)))
  return e
}
