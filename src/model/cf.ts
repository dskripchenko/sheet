import type { Engine } from '../formula/engine'
import { shiftFormula } from '../formula/refs'
import { isError, type Scalar } from '../formula/value'
import { inRange, posOfKey, type Pos, type Range } from './ref'
import { parseSqref } from './rules'
import type { CfRuleJSON, IconSetName, RuleOperator, StyleJSON } from './types'
import type { Sheet } from './workbook'

export interface CfResult {
  /** Font, fill and border changes to lay over the cell's own style. */
  style?: StyleJSON
  /** A data bar: how much of the cell it fills, 0 to 1, and its colour. */
  bar?: { fraction: number; color: string }
  /** An icon, counted from the lowest value up (the set name and the position in the set). */
  icon?: { set: IconSetName; index: number }
}

interface Numbers {
  values: number[]
  sorted: number[]
  min: number
  max: number
  average: number
}

interface RuleState {
  ranges: Range[]
  numbers?: Numbers
  counts?: Map<string, number>
  operands?: Map<string, Scalar>
}

function num(v: Scalar): number | undefined {
  return typeof v === 'number' ? v : undefined
}

function compare(a: Scalar, b: Scalar): number | undefined {
  if (a === null || isError(a) || b === null || isError(b)) return undefined
  const rank = (x: number | string | boolean): number => (typeof x === 'number' ? 0 : typeof x === 'string' ? 1 : 2)
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (typeof a === 'number') return a - (b as number)
  if (typeof a === 'string') return a.toLowerCase().localeCompare((b as string).toLowerCase())
  return Number(a) - Number(b as boolean)
}

function matches(op: RuleOperator, v: Scalar, a: Scalar, b: Scalar): boolean {
  if (v === null || isError(v)) return false
  const ca = compare(v, a)
  if (ca === undefined) return op === 'notEqual'
  switch (op) {
    case 'equal':
      return ca === 0
    case 'notEqual':
      return ca !== 0
    case 'lessThan':
      return ca < 0
    case 'lessThanOrEqual':
      return ca <= 0
    case 'greaterThan':
      return ca > 0
    case 'greaterThanOrEqual':
      return ca >= 0
    case 'between':
    case 'notBetween': {
      const cb = compare(v, b)
      const inside = ca >= 0 && cb !== undefined && cb <= 0
      return op === 'between' ? inside : !inside
    }
  }
}

function lerp(a: string, b: string, t: number): string {
  const p = (c: string, i: number): number => parseInt(c.slice(i, i + 2), 16)
  return [0, 2, 4]
    .map((i) =>
      Math.round(p(a, i) + (p(b, i) - p(a, i)) * Math.max(0, Math.min(1, t)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()
}

/** Whether a value counts as true where a formula decides. */
function truthy(v: Scalar): boolean {
  return v === true || (typeof v === 'number' && v !== 0)
}

/**
 * Works out what the conditional formats of a sheet do to a cell. Statistics
 * a rule needs (the minimum, the ranks, the duplicates) are gathered once per
 * rule; call {@link invalidate} when cells change.
 */
export class CfEvaluator {
  private state = new Map<CfRuleJSON, RuleState>()

  constructor(private readonly engine: Engine) {}

  invalidate(): void {
    this.state.clear()
  }

  private stateOf(rule: CfRuleJSON): RuleState {
    let s = this.state.get(rule)
    if (!s) this.state.set(rule, (s = { ranges: parseSqref(rule.range) ?? [] }))
    return s
  }

  private cellsOf(sheet: Sheet, ranges: Range[]): { pos: Pos; v: Scalar }[] {
    const out: { pos: Pos; v: Scalar }[] = []
    for (const [key, cell] of sheet.cells) {
      const pos = posOfKey(key)
      if (!ranges.some((r) => inRange(r, pos))) continue
      out.push({ pos, v: cell.e !== undefined ? this.engine.valueAt(sheet, pos.row, pos.col) : (cell.v ?? null) })
    }
    return out
  }

  private numbers(sheet: Sheet, st: RuleState): Numbers {
    if (!st.numbers) {
      const values = this.cellsOf(sheet, st.ranges)
        .map((c) => num(c.v))
        .filter((v): v is number => v !== undefined)
      const sorted = [...values].sort((a, b) => a - b)
      const sum = values.reduce((a, b) => a + b, 0)
      st.numbers = { values, sorted, min: sorted[0] ?? 0, max: sorted[sorted.length - 1] ?? 0, average: values.length ? sum / values.length : 0 }
    }
    return st.numbers
  }

  private counts(sheet: Sheet, st: RuleState): Map<string, number> {
    if (!st.counts) {
      st.counts = new Map()
      for (const c of this.cellsOf(sheet, st.ranges)) {
        if (c.v === null || isError(c.v)) continue
        const k = typeof c.v === 'string' ? 's' + c.v.toLowerCase() : typeof c.v + String(c.v)
        st.counts.set(k, (st.counts.get(k) ?? 0) + 1)
      }
    }
    return st.counts
  }

  private operand(sheet: Sheet, st: RuleState, text: string, row: number, col: number, origin: Pos): Scalar {
    const shifted = shiftFormula(text, row - origin.row, col - origin.col)
    const key = shifted
    st.operands ??= new Map()
    if (shifted === text && st.operands.has(key)) return st.operands.get(key)!
    const v = this.engine.evaluateAt(shifted, sheet, row, col)
    if (shifted === text) st.operands.set(key, v)
    return v
  }

  /** What the formats do to one cell; `undefined` when none applies. */
  at(sheet: Sheet, row: number, col: number): CfResult | undefined {
    if (sheet.cf.length === 0) return undefined
    let out: CfResult | undefined
    const pos = { row, col }
    for (const rule of sheet.cf) {
      const st = this.stateOf(rule)
      const range = st.ranges.find((r) => inRange(r, pos))
      if (!range) continue
      const origin = { row: st.ranges[0]!.r1, col: st.ranges[0]!.c1 }
      const cell = sheet.get(row, col)
      const v: Scalar = cell ? (cell.e !== undefined ? this.engine.valueAt(sheet, row, col) : (cell.v ?? null)) : null
      let hit = false
      const result: CfResult = {}
      switch (rule.type) {
        case 'cell': {
          const a = this.operand(sheet, st, rule.a ?? '0', row, col, origin)
          const b = rule.b === undefined ? null : this.operand(sheet, st, rule.b, row, col, origin)
          hit = matches(rule.operator ?? 'equal', v, a, b)
          break
        }
        case 'expression':
          hit = truthy(this.operand(sheet, st, rule.formula ?? 'FALSE', row, col, origin))
          break
        case 'duplicates':
        case 'unique': {
          if (v === null || isError(v)) break
          const k = typeof v === 'string' ? 's' + v.toLowerCase() : typeof v + String(v)
          const n = this.counts(sheet, st).get(k) ?? 0
          hit = rule.type === 'duplicates' ? n > 1 : n === 1
          break
        }
        case 'top':
        case 'bottom': {
          const n = num(v)
          if (n === undefined) break
          const { sorted } = this.numbers(sheet, st)
          const count = rule.percent ? Math.max(1, Math.floor((sorted.length * (rule.rank ?? 1)) / 100)) : Math.min(rule.rank ?? 1, sorted.length)
          hit = rule.type === 'top' ? n >= sorted[sorted.length - count]! : n <= sorted[count - 1]!
          break
        }
        case 'aboveAverage':
        case 'belowAverage': {
          const n = num(v)
          if (n === undefined) break
          const avg = this.numbers(sheet, st).average
          hit = rule.type === 'aboveAverage' ? n > avg : n < avg
          break
        }
        case 'text':
          hit = typeof v === 'string' && v.toLowerCase().includes((rule.text ?? '').toLowerCase())
          break
        case 'blanks':
          hit = v === null || (typeof v === 'string' && v.trim() === '')
          break
        case 'errors':
          hit = isError(v)
          break
        case 'colorScale': {
          const n = num(v)
          if (n === undefined) break
          const { min, max, sorted } = this.numbers(sheet, st)
          const colors = rule.colors ?? []
          const span = max - min
          const t = span === 0 ? 0 : (n - min) / span
          let color: string
          if (colors.length === 3) {
            const mid = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)]! : min
            const lower = mid - min
            const upper = max - mid
            color = n <= mid ? lerp(colors[0]!, colors[1]!, lower === 0 ? 0 : (n - min) / lower) : lerp(colors[1]!, colors[2]!, upper === 0 ? 0 : (n - mid) / upper)
          } else color = lerp(colors[0] ?? 'FFFFFF', colors[1] ?? 'FFFFFF', t)
          result.style = { background: color }
          hit = true
          break
        }
        case 'dataBar': {
          const n = num(v)
          if (n === undefined) break
          const { min, max } = this.numbers(sheet, st)
          const span = max - min
          result.bar = { fraction: span === 0 ? 1 : Math.max(0.05, (n - min) / span), color: rule.color ?? '638EC6' }
          hit = true
          break
        }
        case 'iconSet': {
          const n = num(v)
          if (n === undefined) break
          const { min, max } = this.numbers(sheet, st)
          const count = Number((rule.icons ?? '3Arrows')[0])
          const pct = max === min ? 100 : ((n - min) / (max - min)) * 100
          let idx = 0
          for (let i = 1; i < count; i++) if (pct >= Math.floor((100 * i) / count)) idx = i
          result.icon = { set: rule.icons ?? '3Arrows', index: rule.reverse ? count - 1 - idx : idx }
          hit = true
          break
        }
      }
      if (!hit) continue
      if (rule.style) result.style = { ...rule.style, ...result.style }
      if (!out) out = {}
      if (result.style) out.style = { ...result.style, ...out.style }
      if (result.bar && !out.bar) out.bar = result.bar
      if (result.icon && !out.icon) out.icon = result.icon
      if (rule.stop) break
    }
    return out
  }
}
