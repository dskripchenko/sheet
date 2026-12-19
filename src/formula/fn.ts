import type { Node } from './ast'
import {
  DIV0,
  NUM,
  XError,
  eachFilled,
  isError,
  isMatrix,
  isRange,
  scalarOf,
  shape,
  toBool,
  toNumber,
  toText,
  valuesOf,
  type Arg,
  type Ctx,
  type Scalar,
} from './value'

export type Evaluate = (n: Node) => Arg

export interface FnDef {
  min: number
  max: number
  /** Gives a different answer without any input changing (NOW, RAND); such a cell is calculated on every change. */
  volatile?: boolean
  /** Receives errors in its arguments instead of passing the first one on. */
  passErrors?: boolean
  eager?: (args: Arg[], ctx: Ctx) => Arg
  /** Chooses for itself which arguments to evaluate (IF, IFERROR). */
  lazy?: (nodes: Node[], ctx: Ctx, ev: Evaluate) => Arg
}

export type FnTable = Record<string, FnDef>

export function num(a: Arg, ctx: Ctx): number | XError {
  return toNumber(scalarOf(a, ctx), ctx.date1904)
}

export function text(a: Arg, ctx: Ctx): string | XError {
  return toText(scalarOf(a, ctx))
}

export function bool(a: Arg, ctx: Ctx): boolean | XError {
  return toBool(scalarOf(a, ctx))
}

/** A whole number, truncated toward zero. */
export function int(a: Arg, ctx: Ctx): number | XError {
  const n = num(a, ctx)
  return isError(n) ? n : Math.trunc(n)
}

export function optional<T>(args: Arg[], i: number, f: (a: Arg) => T, otherwise: T): T {
  const a = args[i]
  return a === undefined || a === null ? otherwise : f(a)
}

/**
 * The numbers among the arguments, the way SUM and its relatives take them:
 * text and booleans typed straight into the call count when they read as
 * numbers, but those found in a range are skipped. An error anywhere is returned.
 */
export function numbers(args: Arg[], ctx: Ctx, countDirect = true): number[] | XError {
  const out: number[] = []
  for (const a of args) {
    if (isRange(a) || isMatrix(a)) {
      let err: XError | undefined
      eachFilled(a, ctx, (v) => {
        if (err) return
        if (isError(v)) err = v
        else if (typeof v === 'number') out.push(v)
      })
      if (err) return err
    } else if (a === null) {
      continue
    } else if (isError(a)) return a
    else if (typeof a === 'number') out.push(a)
    else if (countDirect) {
      const n = toNumber(a, ctx.date1904)
      if (isError(n)) return n
      out.push(n)
    }
  }
  return out
}

/** The values of every argument, flattened, with empty cells left out. */
export function filled(args: Arg[], ctx: Ctx): Scalar[] {
  const out: Scalar[] = []
  for (const a of args) eachFilled(a, ctx, (v) => out.push(v))
  return out
}

export function finite(n: number): number | XError {
  return Number.isFinite(n) ? n : NUM
}

export function divide(a: number, b: number): number | XError {
  return b === 0 ? DIV0 : a / b
}

/** x scaled by a power of ten, without the binary noise that 1.005 * 100 carries. */
export function scale10(x: number, n: number): number {
  if (x === 0) return 0
  const [m, e] = Math.abs(x).toExponential(14).split('e') as [string, string]
  return Math.sign(x) * Number(m + 'e' + (Number(e) + n))
}

export type Rounding = 'nearest' | 'up' | 'down'

export function roundTo(x: number, digits: number, mode: Rounding): number {
  const scaled = scale10(x, digits)
  const r = mode === 'nearest' ? Math.sign(scaled) * Math.round(Math.abs(scaled)) : mode === 'up' ? Math.sign(scaled) * Math.ceil(Math.abs(scaled)) : Math.trunc(scaled)
  return scale10(r, -digits)
}

/** A wildcard pattern ("a*", "?b", "~*") as a regular expression. */
export function wildcard(pattern: string): RegExp {
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!
    if (c === '~' && i + 1 < pattern.length) re += pattern[++i]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    else if (c === '*') re += '[\\s\\S]*'
    else if (c === '?') re += '[\\s\\S]'
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp('^' + re + '$', 'i')
}

export const hasWildcard = (s: string): boolean => /[*?~]/.test(s)

/** The test a COUNTIF-style criterion stands for: ">5", "a*", "<>x", 3. */
export function criterion(c: Scalar, ctx: Ctx): (v: Scalar) => boolean {
  if (typeof c === 'number') return (v) => typeof v === 'number' && v === c
  if (typeof c === 'boolean') return (v) => v === c
  if (c === null) return (v) => v === null || v === 0
  if (isError(c)) return (v) => isError(v) && v.code === c.code
  const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(c)!
  const op = m[1] ?? '='
  const rest = m[2]!
  const asNumber = rest.trim() === '' ? undefined : toNumber(rest, ctx.date1904)
  const numeric = typeof asNumber === 'number' ? asNumber : undefined
  if (numeric !== undefined && op !== '=' && op !== '<>') {
    return (v) => {
      if (typeof v !== 'number') return false
      return op === '<' ? v < numeric : op === '>' ? v > numeric : op === '<=' ? v <= numeric : v >= numeric
    }
  }
  if (op === '<' || op === '>' || op === '<=' || op === '>=') {
    const lower = rest.toLowerCase()
    return (v) => {
      if (typeof v !== 'string') return false
      const s = v.toLowerCase()
      return op === '<' ? s < lower : op === '>' ? s > lower : op === '<=' ? s <= lower : s >= lower
    }
  }
  const eq = (v: Scalar): boolean => {
    if (rest === '') return v === null || v === ''
    if (numeric !== undefined && typeof v === 'number') return v === numeric
    if (typeof v === 'string') return hasWildcard(rest) ? wildcard(rest).test(v) : v.toLowerCase() === rest.toLowerCase()
    if (typeof v === 'boolean') return rest.toUpperCase() === (v ? 'TRUE' : 'FALSE')
    return false
  }
  if (op === '<>') return (v) => !eq(v)
  return eq
}

/** All the values of an argument as a grid of rows, for functions that care about position. */
export function grid(a: Arg, ctx: Ctx): { rows: number; cols: number; at(r: number, c: number): Scalar } {
  const { rows, cols } = shape(a)
  if (isRange(a)) return { rows, cols, at: (r, c) => ctx.cell(a.sheet, a.r1 + r, a.c1 + c) }
  const data = valuesOf(a, ctx)
  return { rows, cols, at: (r, c) => data[r * cols + c] ?? null }
}
