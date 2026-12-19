import type { ErrorCode } from '../model/types'
import { FormulaSyntaxError, type BinaryOp, type Node } from './ast'
import { FUNCTIONS } from './functions'
import { nodeRange } from './functions/lookup'
import { parseFormula } from './parse'
import {
  DIV0,
  MAX_MATRIX,
  NA,
  NAME,
  NULL,
  NUM,
  REF,
  VALUE,
  XError,
  compare,
  isError,
  isRange,
  matrix,
  scalarOf,
  shape,
  toMatrix,
  toNumber,
  toText,
  type Arg,
  type Ctx,
  type Scalar,
} from './value'

const ERRORS: Record<ErrorCode, XError> = {
  '#DIV/0!': DIV0,
  '#N/A': NA,
  '#NAME?': NAME,
  '#NULL!': NULL,
  '#NUM!': NUM,
  '#REF!': REF,
  '#VALUE!': VALUE,
}

const names = new Map<string, Node | null>()
const MAX_NAME_DEPTH = 16

function parseCached(text: string): Node | null {
  let n = names.get(text)
  if (n === undefined) {
    try {
      n = parseFormula(text)
    } catch (e) {
      if (!(e instanceof FormulaSyntaxError)) throw e
      n = null
    }
    if (names.size > 1000) names.clear()
    names.set(text, n)
  }
  return n
}

function isSingle(a: Arg): boolean {
  const s = shape(a)
  return s.rows * s.cols === 1
}

function arith(op: BinaryOp, a: Scalar, b: Scalar, ctx: Ctx): Scalar {
  if (isError(a)) return a
  if (isError(b)) return b
  if (op === '&') {
    const x = toText(a)
    const y = toText(b)
    if (isError(x)) return x
    if (isError(y)) return y
    return x.length + y.length > 32_767 ? VALUE : x + y
  }
  if (op === '=' || op === '<>' || op === '<' || op === '>' || op === '<=' || op === '>=') {
    const c = compare(a, b)
    const equal = c === 0
    switch (op) {
      case '=':
        return equal
      case '<>':
        return !equal
      case '<':
        return c < 0
      case '>':
        return c > 0
      case '<=':
        return c <= 0
      default:
        return c >= 0
    }
  }
  const x = toNumber(a, ctx.date1904)
  const y = toNumber(b, ctx.date1904)
  if (isError(x)) return x
  if (isError(y)) return y
  let r: number
  switch (op) {
    case '+':
      r = x + y
      break
    case '-':
      r = x - y
      break
    case '*':
      r = x * y
      break
    case '/':
      if (y === 0) return DIV0
      r = x / y
      break
    default:
      if (x === 0 && y === 0) return NUM
      if (x === 0 && y < 0) return DIV0
      r = Math.pow(x, y)
  }
  return Number.isFinite(r) ? r : NUM
}

function broadcast(a: Arg, b: Arg, ctx: Ctx, f: (x: Scalar, y: Scalar) => Scalar): Arg {
  if (isSingle(a) && isSingle(b)) return f(scalarOf(a, ctx), scalarOf(b, ctx))
  const ma = toMatrix(a, ctx)
  const mb = toMatrix(b, ctx)
  const rows = ma.rows === mb.rows ? ma.rows : ma.rows === 1 ? mb.rows : mb.rows === 1 ? ma.rows : Math.max(ma.rows, mb.rows)
  const cols = ma.cols === mb.cols ? ma.cols : ma.cols === 1 ? mb.cols : mb.cols === 1 ? ma.cols : Math.max(ma.cols, mb.cols)
  if (rows * cols > MAX_MATRIX) return VALUE
  const data: Scalar[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ar = ma.rows === 1 ? 0 : r
      const ac = ma.cols === 1 ? 0 : c
      const br = mb.rows === 1 ? 0 : r
      const bc = mb.cols === 1 ? 0 : c
      if (ar >= ma.rows || ac >= ma.cols || br >= mb.rows || bc >= mb.cols) data.push(NA)
      else data.push(f(ma.data[ar * ma.cols + ac] ?? null, mb.data[br * mb.cols + bc] ?? null))
    }
  }
  return matrix(rows, cols, data)
}

function mapArg(a: Arg, ctx: Ctx, f: (x: Scalar) => Scalar): Arg {
  if (isSingle(a)) return f(scalarOf(a, ctx))
  const m = toMatrix(a, ctx)
  return matrix(m.rows, m.cols, m.data.map(f))
}

function callArg(node: Node, ctx: Ctx, depth: number): Arg {
  // A cell reference given to a function stays a reference, so SUM can tell A1 from a typed-in value.
  if (node.k === 'ref') return nodeRange(node, ctx) as Arg
  return evaluate(node, ctx, depth)
}

/** Evaluates a formula tree in the context of one cell. */
export function evaluate(node: Node, ctx: Ctx, depth = 0): Arg {
  switch (node.k) {
    case 'num':
    case 'str':
    case 'bool':
      return node.v
    case 'err':
      return ERRORS[node.v]
    case 'empty':
      return null
    case 'ref': {
      const sheet = node.sheet === undefined ? ctx.sheet : ctx.sheetByName(node.sheet)
      return sheet ? ctx.cell(sheet, node.row, node.col) : REF
    }
    case 'range':
      return nodeRange(node, ctx) as Arg
    case 'name': {
      if (depth > MAX_NAME_DEPTH) return REF
      const text = ctx.nameRef(node.name)
      if (text === undefined) return NAME
      const target = parseCached(text)
      return target ? evaluate(target, ctx, depth + 1) : NAME
    }
    case 'neg':
      return mapArg(evaluate(node.a, ctx, depth), ctx, (x) => (isError(x) ? x : arith('-', 0, x, ctx)))
    case 'pos':
      return evaluate(node.a, ctx, depth)
    case 'pct':
      return mapArg(evaluate(node.a, ctx, depth), ctx, (x) => (isError(x) ? x : arith('/', x, 100, ctx)))
    case 'bin': {
      const a = evaluate(node.a, ctx, depth)
      const b = evaluate(node.b, ctx, depth)
      return broadcast(a, b, ctx, (x, y) => arith(node.op, x, y, ctx))
    }
    case 'array': {
      const rows = node.rows.length
      const cols = node.rows[0]!.length
      const data: Scalar[] = []
      for (const r of node.rows) for (const c of r) data.push(scalarOf(evaluate(c, ctx, depth), ctx))
      return matrix(rows, cols, data)
    }
    case 'call': {
      const def = FUNCTIONS[node.name]
      if (!def) return NAME
      if (node.args.length < def.min || node.args.length > def.max) return VALUE
      try {
        if (def.lazy) return def.lazy(node.args, ctx, (n) => evaluate(n, ctx, depth))
        const args = node.args.map((n) => callArg(n, ctx, depth))
        if (!def.passErrors) {
          for (const a of args) {
            const v = isRange(a) && isSingle(a) ? ctx.cell(a.sheet, a.r1, a.c1) : a
            if (isError(v)) return v
          }
        }
        return def.eager!(args, ctx)
      } catch (e) {
        if (e instanceof RangeError) return VALUE
        throw e
      }
    }
  }
}

/** The value a cell shows for a formula's result: one value, an empty reference as zero. */
export function resultOf(a: Arg, ctx: Ctx): Scalar {
  const v = scalarOf(a, ctx)
  if (v === null) return 0
  if (typeof v === 'number' && !Number.isFinite(v)) return NUM
  return v
}
