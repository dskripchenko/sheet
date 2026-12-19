import { colName } from '../../model/ref'
import { parseFormula } from '../parse'
import { FormulaSyntaxError, type Node } from '../ast'
import { NA, REF, VALUE, XError, compare, isError, isRange, matrix, scalarOf, shape, valuesOf, type Arg, type Ctx, type RangeArg, type Scalar } from '../value'
import { bool, grid, hasWildcard, int, num, optional, text, wildcard, type Evaluate, type FnTable } from '../fn'

/** The cells a reference node names, or undefined for any other node. */
export function nodeRange(node: Node, ctx: Ctx): RangeArg | XError | undefined {
  if (node.k !== 'ref' && node.k !== 'range') return undefined
  const sheet = node.sheet === undefined ? ctx.sheet : ctx.sheetByName(node.sheet)
  if (!sheet) return REF
  return node.k === 'ref'
    ? { kind: 'range', sheet, r1: node.row, c1: node.col, r2: node.row, c2: node.col }
    : { kind: 'range', sheet, r1: node.r1, c1: node.c1, r2: node.r2, c2: node.c2 }
}

function matches(v: Scalar, x: Scalar, mode: 'exact' | 'wild'): boolean {
  if (mode === 'wild' && typeof x === 'string' && typeof v === 'string' && hasWildcard(x)) return wildcard(x).test(v)
  if (v === null || x === null) return v === x
  if (isError(v) || isError(x)) return isError(v) && isError(x) && v.code === x.code
  return compare(v, x) === 0 && typeof v === typeof x
}

/** Where a value is in a list: exact, or the nearest at or below (ascending lists) or at or above (descending lists). */
function locate(list: Scalar[], x: Scalar, type: 1 | 0 | -1): number {
  if (type === 0) return list.findIndex((v) => matches(v, x, 'wild'))
  let best = -1
  for (let i = 0; i < list.length; i++) {
    const v = list[i]!
    if (v === null || isError(v) || typeof v !== typeof x) continue
    const c = compare(v, x)
    if (type === 1 ? c <= 0 : c >= 0) {
      if (best < 0 || (type === 1 ? compare(v, list[best]!) >= 0 : compare(v, list[best]!) <= 0)) best = i
      if (c === 0) return i
    }
  }
  return best
}

function vector(a: Arg, ctx: Ctx): Scalar[] | XError {
  const s = shape(a)
  if (s.rows !== 1 && s.cols !== 1) return NA
  return valuesOf(a, ctx)
}

function pick(a: Arg, row: number, col: number, ctx: Ctx): Arg {
  if (isRange(a)) {
    const s = shape(a)
    if (row < 0 || col < 0 || row > s.rows || col > s.cols) return REF
    if (row === 0 && col === 0) return a
    const r1 = row === 0 ? a.r1 : a.r1 + row - 1
    const r2 = row === 0 ? a.r2 : r1
    const c1 = col === 0 ? a.c1 : a.c1 + col - 1
    const c2 = col === 0 ? a.c2 : c1
    return { ...a, r1, c1, r2, c2 }
  }
  const g = grid(a, ctx)
  if (row < 0 || col < 0 || row > g.rows || col > g.cols) return REF
  const rows = row === 0 ? g.rows : 1
  const cols = col === 0 ? g.cols : 1
  const data: Scalar[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) data.push(g.at(row === 0 ? r : row - 1, col === 0 ? c : col - 1))
  return rows === 1 && cols === 1 ? (data[0] ?? null) : matrix(rows, cols, data)
}

function directional(byRow: boolean): FnTable[string] {
  return {
    min: 3,
    max: 4,
    eager: (a, ctx) => {
      const key = scalarOf(a[0]!, ctx)
      const g = grid(a[1]!, ctx)
      const idx = int(a[2]!, ctx)
      const approx = optional(a, 3, (v) => bool(v, ctx), true)
      if (isError(key)) return key
      if (isError(idx)) return idx
      if (isError(approx)) return approx
      const span = byRow ? g.cols : g.rows
      if (idx < 1) return VALUE
      if (idx > span) return REF
      const keys: Scalar[] = []
      for (let i = 0; i < (byRow ? g.rows : g.cols); i++) keys.push(byRow ? g.at(i, 0) : g.at(0, i))
      const at = locate(keys, key, approx ? 1 : 0)
      if (at < 0) return NA
      return byRow ? g.at(at, idx - 1) : g.at(idx - 1, at)
    },
  }
}

function sheetAndRef(text: string, ctx: Ctx, ev: Evaluate): Arg {
  let node: Node
  try {
    node = parseFormula(text)
  } catch (e) {
    if (e instanceof FormulaSyntaxError) return REF
    throw e
  }
  if (node.k !== 'ref' && node.k !== 'range' && node.k !== 'name') return REF
  const v = ev(node)
  return isError(v) && v.code === '#NAME?' ? REF : v
}

export const lookupFunctions: FnTable = {
  VLOOKUP: directional(true),
  HLOOKUP: directional(false),
  MATCH: { min: 2, max: 3, eager: (a, ctx) => {
    const key = scalarOf(a[0]!, ctx)
    const list = vector(a[1]!, ctx)
    const type = optional(a, 2, (v) => num(v, ctx), 1)
    if (isError(key)) return key
    if (isError(list)) return list
    if (isError(type)) return type
    const at = locate(list, key, type > 0 ? 1 : type < 0 ? -1 : 0)
    return at < 0 ? NA : at + 1
  } },
  XMATCH: { min: 2, max: 4, eager: (a, ctx) => {
    const key = scalarOf(a[0]!, ctx)
    const list = vector(a[1]!, ctx)
    const mode = optional(a, 2, (v) => num(v, ctx), 0)
    const dir = optional(a, 3, (v) => num(v, ctx), 1)
    if (isError(key)) return key
    if (isError(list)) return list
    if (isError(mode)) return mode
    if (isError(dir)) return dir
    const at = findMode(list, key, mode, dir)
    return at < 0 ? NA : at + 1
  } },
  XLOOKUP: { min: 3, max: 6, lazy: (nodes, ctx, ev) => {
    const key = scalarOf(ev(nodes[0]!), ctx)
    const look = ev(nodes[1]!)
    const ret = ev(nodes[2]!)
    if (isError(key)) return key
    const list = vector(look, ctx)
    if (isError(list)) return list
    const modeV = nodes[4] && nodes[4].k !== 'empty' ? num(ev(nodes[4]), ctx) : 0
    const dirV = nodes[5] && nodes[5].k !== 'empty' ? num(ev(nodes[5]), ctx) : 1
    if (isError(modeV)) return modeV
    if (isError(dirV)) return dirV
    const at = findMode(list, key, modeV, dirV)
    if (at < 0) return nodes[3] && nodes[3].k !== 'empty' ? ev(nodes[3]) : NA
    const s = shape(look)
    const rs = shape(ret)
    if (s.cols === 1 && rs.rows === s.rows) return pick(ret, at + 1, 0, ctx)
    if (s.rows === 1 && rs.cols === s.cols) return pick(ret, 0, at + 1, ctx)
    return VALUE
  } },
  LOOKUP: { min: 2, max: 3, eager: (a, ctx) => {
    const key = scalarOf(a[0]!, ctx)
    const list = vector(a[1]!, ctx)
    if (isError(key)) return key
    if (isError(list)) return list
    const at = locate(list, key, 1)
    if (at < 0) return NA
    const out = a[2] === undefined ? list : vector(a[2], ctx)
    if (isError(out)) return out
    return out[at] ?? NA
  } },
  INDEX: { min: 2, max: 3, eager: (a, ctx) => {
    const row = int(a[1]!, ctx)
    const col = a[2] === undefined || a[2] === null ? undefined : int(a[2], ctx)
    if (isError(row)) return row
    if (isError(col)) return col
    const s = shape(a[0]!)
    let r = row
    let c = col ?? 0
    if (col === undefined && s.rows === 1 && s.cols > 1) {
      c = row
      r = 0
    } else if (col === undefined && s.cols === 1) c = 0
    else if (col === undefined) c = 0
    const out = pick(a[0]!, r, c, ctx)
    return out
  } },
  ROW: { min: 0, max: 1, lazy: (nodes, ctx) => {
    if (!nodes[0]) return ctx.row + 1
    const r = nodeRange(nodes[0], ctx)
    return r === undefined ? VALUE : isError(r) ? r : r.r1 + 1
  } },
  COLUMN: { min: 0, max: 1, lazy: (nodes, ctx) => {
    if (!nodes[0]) return ctx.col + 1
    const r = nodeRange(nodes[0], ctx)
    return r === undefined ? VALUE : isError(r) ? r : r.c1 + 1
  } },
  ROWS: { min: 1, max: 1, eager: (a) => shape(a[0]!).rows },
  COLUMNS: { min: 1, max: 1, eager: (a) => shape(a[0]!).cols },
  OFFSET: { min: 3, max: 5, volatile: true, lazy: (nodes, ctx, ev) => {
    const base = nodeRange(nodes[0]!, ctx)
    if (base === undefined) return VALUE
    if (isError(base)) return base
    const dr = num(ev(nodes[1]!), ctx)
    const dc = num(ev(nodes[2]!), ctx)
    const h = nodes[3] && nodes[3].k !== 'empty' ? num(ev(nodes[3]), ctx) : base.r2 - base.r1 + 1
    const w = nodes[4] && nodes[4].k !== 'empty' ? num(ev(nodes[4]), ctx) : base.c2 - base.c1 + 1
    for (const x of [dr, dc, h, w]) if (isError(x)) return x
    const r1 = base.r1 + Math.trunc(dr as number)
    const c1 = base.c1 + Math.trunc(dc as number)
    const hh = Math.trunc(h as number)
    const ww = Math.trunc(w as number)
    if (r1 < 0 || c1 < 0 || hh < 1 || ww < 1 || r1 + hh > 1_048_576 || c1 + ww > 16_384) return REF
    return { kind: 'range', sheet: base.sheet, r1, c1, r2: r1 + hh - 1, c2: c1 + ww - 1 }
  } },
  INDIRECT: { min: 1, max: 2, volatile: true, lazy: (nodes, ctx, ev) => {
    const t = text(ev(nodes[0]!), ctx)
    if (isError(t)) return t
    return sheetAndRef(t, ctx, ev)
  } },
  ADDRESS: { min: 2, max: 5, eager: (a, ctx) => {
    const row = int(a[0]!, ctx)
    const col = int(a[1]!, ctx)
    const abs = optional(a, 2, (v) => int(v, ctx), 1)
    const a1 = optional(a, 3, (v) => bool(v, ctx), true)
    const sheet = a[4] === undefined || a[4] === null ? undefined : text(a[4], ctx)
    if (isError(row)) return row
    if (isError(col)) return col
    if (isError(abs)) return abs
    if (isError(a1)) return a1
    if (isError(sheet)) return sheet
    if (row < 1 || col < 1 || col > 16_384 || row > 1_048_576 || abs < 1 || abs > 4) return VALUE
    const rowAbs = abs === 1 || abs === 2
    const colAbs = abs === 1 || abs === 3
    const prefix = sheet === undefined ? '' : /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet) ? sheet + '!' : "'" + sheet.replace(/'/g, "''") + "'!"
    const ref = a1 ? (colAbs ? '$' : '') + colName(col - 1) + (rowAbs ? '$' : '') + row : 'R' + (rowAbs ? row : '[' + row + ']') + 'C' + (colAbs ? col : '[' + col + ']')
    return prefix + ref
  } },
}

function findMode(list: Scalar[], key: Scalar, mode: number, dir: number): number {
  const order = dir < 0 ? [...list.keys()].reverse() : [...list.keys()]
  if (mode === 0) return order.find((i) => matches(list[i]!, key, 'exact')) ?? -1
  if (mode === 2) return order.find((i) => matches(list[i]!, key, 'wild')) ?? -1
  let best = -1
  for (const i of order) {
    const v = list[i]!
    if (v === null || isError(v) || typeof v !== typeof key) continue
    const c = compare(v, key)
    if (c === 0) return i
    if (mode < 0 ? c < 0 : c > 0) if (best < 0 || (mode < 0 ? compare(v, list[best]!) > 0 : compare(v, list[best]!) < 0)) best = i
  }
  return best
}
