import { formatGeneral, type FormatLocale } from '../format/numfmt'
import { parseTypedNumber } from '../format/input'
import type { Sheet } from '../model/workbook'
import type { ErrorCode } from '../model/types'

/** An error as a value inside a calculation. */
export class XError {
  constructor(readonly code: ErrorCode) {}
}

export const DIV0 = new XError('#DIV/0!')
export const NA = new XError('#N/A')
export const NAME = new XError('#NAME?')
export const NULL = new XError('#NULL!')
export const NUM = new XError('#NUM!')
export const REF = new XError('#REF!')
export const VALUE = new XError('#VALUE!')

/** A single value; `null` is an empty cell. */
export type Scalar = number | string | boolean | null | XError

export interface RangeArg {
  kind: 'range'
  sheet: Sheet
  r1: number
  c1: number
  r2: number
  c2: number
}

export interface MatrixArg {
  kind: 'matrix'
  rows: number
  cols: number
  /** Row by row. */
  data: Scalar[]
}

export type Arg = Scalar | RangeArg | MatrixArg

export const MAX_MATRIX = 1_000_000

export function isRange(a: Arg): a is RangeArg {
  return typeof a === 'object' && a !== null && 'kind' in a && a.kind === 'range'
}

export function isMatrix(a: Arg): a is MatrixArg {
  return typeof a === 'object' && a !== null && 'kind' in a && a.kind === 'matrix'
}

export function isError(a: unknown): a is XError {
  return a instanceof XError
}

export function matrix(rows: number, cols: number, data: Scalar[]): MatrixArg {
  return { kind: 'matrix', rows, cols, data }
}

/** What an operation needs from the world around the cell being calculated. */
export interface Ctx {
  sheet: Sheet
  row: number
  col: number
  /** The value of a cell, calculated if it needs to be. */
  cell(sheet: Sheet, row: number, col: number): Scalar
  sheetByName(name: string): Sheet | undefined
  /** A defined name, as formula text or a reference. */
  nameRef(name: string): string | undefined
  now(): number
  random(): number
  date1904: boolean
  locale?: FormatLocale
}

/** A number from a value, or an error; text is read as a person would type it. */
export function toNumber(v: Scalar, date1904 = false): number | XError {
  if (typeof v === 'number') return v
  if (v === null) return 0
  if (typeof v === 'boolean') return v ? 1 : 0
  if (typeof v === 'string') {
    const t = parseTypedNumber(v, date1904)
    return t ? t.value : VALUE
  }
  return v
}

export function toText(v: Scalar): string | XError {
  if (typeof v === 'string') return v
  if (v === null) return ''
  if (typeof v === 'number') return formatGeneral(v)
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return v
}

export function toBool(v: Scalar): boolean | XError {
  if (typeof v === 'boolean') return v
  if (v === null) return false
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') {
    const u = v.toUpperCase()
    if (u === 'TRUE') return true
    if (u === 'FALSE') return false
    return VALUE
  }
  return v
}

function rank(v: Scalar): number {
  return typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 0
}

/** Orders two values as Excel does: numbers, then text (ignoring case), then booleans; an empty cell matches a zero and an empty text. */
export function compare(a: Scalar, b: Scalar): number {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0
  const ra = rank(a)
  const rb = rank(b)
  if (ra !== rb) return ra - rb
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.toLowerCase()
    const y = b.toLowerCase()
    return x < y ? -1 : x > y ? 1 : 0
  }
  const x = a as number | boolean
  const y = b as number | boolean
  return x < y ? -1 : x > y ? 1 : 0
}

/** Every value of an argument, row by row. Ranges read only what the sheet has when they are large and sparse. */
export function valuesOf(a: Arg, ctx: Ctx): Scalar[] {
  if (isRange(a)) {
    const out: Scalar[] = []
    const rows = a.r2 - a.r1 + 1
    const cols = a.c2 - a.c1 + 1
    if (rows * cols > MAX_MATRIX) throw new RangeError('The range is too large for this function')
    for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) out.push(ctx.cell(a.sheet, r, c))
    return out
  }
  if (isMatrix(a)) return a.data
  return [a]
}

/**
 * Calls `fn` for the values of an argument. For a range it visits only the
 * cells that exist, so a whole column costs no more than its content; empty
 * cells are skipped.
 */
export function eachFilled(a: Arg, ctx: Ctx, fn: (v: Scalar, row: number, col: number) => void): void {
  if (isRange(a)) {
    const rows = a.r2 - a.r1 + 1
    const cols = a.c2 - a.c1 + 1
    const known = a.sheet.cells.size
    if (rows * cols <= known) {
      for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) {
        const v = ctx.cell(a.sheet, r, c)
        if (v !== null) fn(v, r, c)
      }
    } else {
      const hits: [number, number][] = []
      for (const key of a.sheet.cells.keys()) {
        const col = key % 16384
        const row = (key - col) / 16384
        if (row >= a.r1 && row <= a.r2 && col >= a.c1 && col <= a.c2) hits.push([row, col])
      }
      hits.sort((p, q) => p[0] - q[0] || p[1] - q[1])
      for (const [r, c] of hits) {
        const v = ctx.cell(a.sheet, r, c)
        if (v !== null) fn(v, r, c)
      }
    }
    return
  }
  if (isMatrix(a)) {
    a.data.forEach((v, i) => {
      if (v !== null) fn(v, Math.floor(i / a.cols), i % a.cols)
    })
    return
  }
  if (a !== null) fn(a, 0, 0)
}

export function shape(a: Arg): { rows: number; cols: number } {
  if (isRange(a)) return { rows: a.r2 - a.r1 + 1, cols: a.c2 - a.c1 + 1 }
  if (isMatrix(a)) return { rows: a.rows, cols: a.cols }
  return { rows: 1, cols: 1 }
}

export function toMatrix(a: Arg, ctx: Ctx): MatrixArg {
  if (isMatrix(a)) return a
  const { rows, cols } = shape(a)
  return matrix(rows, cols, valuesOf(a, ctx))
}

/** One value for a place that wants one: a single cell, or the cell of a row or column range that lines up with the formula. */
export function scalarOf(a: Arg, ctx: Ctx): Scalar {
  if (isRange(a)) {
    const { rows, cols } = shape(a)
    if (rows === 1 && cols === 1) return ctx.cell(a.sheet, a.r1, a.c1)
    if (cols === 1 && ctx.row >= a.r1 && ctx.row <= a.r2) return ctx.cell(a.sheet, ctx.row, a.c1)
    if (rows === 1 && ctx.col >= a.c1 && ctx.col <= a.c2) return ctx.cell(a.sheet, a.r1, ctx.col)
    return VALUE
  }
  if (isMatrix(a)) return a.data[0] ?? VALUE
  return a
}
