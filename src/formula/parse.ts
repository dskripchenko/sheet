import { MAX_COLS, MAX_ROWS, colIndex } from '../model/ref'
import { ERROR_CODES, type ErrorCode } from '../model/types'
import { FormulaSyntaxError, type BinaryOp, type Node } from './ast'

type Tok =
  | { t: 'num'; v: number; at: number }
  | { t: 'str'; v: string; at: number }
  | { t: 'err'; v: ErrorCode; at: number }
  | { t: 'ref'; node: Node; at: number }
  | { t: 'id'; v: string; at: number }
  | { t: 'op'; v: string; at: number }
  | { t: 'end'; at: number }

const CELL = '\\$?[A-Za-z]{1,3}\\$?[0-9]{1,7}'
const COLS = '\\$?[A-Za-z]{1,3}'
const ROWS = '\\$?[0-9]{1,7}'
const BODY = `(?:${CELL}(?::${CELL})?|${COLS}:${COLS}|${ROWS}:${ROWS})`
const REF = new RegExp(`(?:(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!)?(${BODY})(?![A-Za-z0-9_.(!])`, 'y')
const NUMBER = /(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/y
const IDENT = /[A-Za-z_\\][A-Za-z0-9_.]*/y
const OPS = ['<>', '<=', '>=', '+', '-', '*', '/', '^', '&', '=', '<', '>', '%', '(', ')', ',', ';', '{', '}']

function cellOf(text: string): { row: number; col: number; rowAbs: boolean; colAbs: boolean } {
  const m = /^(\$?)([A-Za-z]+)(\$?)([0-9]+)$/.exec(text)!
  const col = colIndex(m[2]!)
  const row = Number(m[4]) - 1
  if (col === undefined || row < 0 || row >= MAX_ROWS) throw new FormulaSyntaxError('Not a valid cell', 0)
  return { row, col, colAbs: m[1] === '$', rowAbs: m[3] === '$' }
}

function refNode(sheet: string | undefined, body: string): Node {
  const parts = body.split(':')
  const withSheet = <T extends object>(n: T): T => (sheet === undefined ? n : { ...n, sheet })
  if (parts.length === 1) return { k: 'ref', ...withSheet({}), ...cellOf(parts[0]!) } as Node
  const [a, b] = parts as [string, string]
  if (/^\$?[0-9]+$/.test(a)) {
    const r1 = Number(a.replace('$', '')) - 1
    const r2 = Number(b.replace('$', '')) - 1
    if (r1 < 0 || r2 < 0 || r1 >= MAX_ROWS || r2 >= MAX_ROWS) throw new FormulaSyntaxError('Not a valid row', 0)
    return { k: 'range', ...withSheet({}), r1: Math.min(r1, r2), c1: 0, r2: Math.max(r1, r2), c2: MAX_COLS - 1, r1Abs: a.startsWith('$'), r2Abs: b.startsWith('$'), c1Abs: false, c2Abs: false }
  }
  if (!/[0-9]/.test(a)) {
    const c1 = colIndex(a.replace('$', ''))
    const c2 = colIndex(b.replace('$', ''))
    if (c1 === undefined || c2 === undefined) throw new FormulaSyntaxError('Not a valid column', 0)
    return { k: 'range', ...withSheet({}), r1: 0, c1: Math.min(c1, c2), r2: MAX_ROWS - 1, c2: Math.max(c1, c2), r1Abs: false, r2Abs: false, c1Abs: a.startsWith('$'), c2Abs: b.startsWith('$') }
  }
  const p = cellOf(a)
  const q = cellOf(b)
  return {
    k: 'range',
    ...withSheet({}),
    r1: Math.min(p.row, q.row),
    c1: Math.min(p.col, q.col),
    r2: Math.max(p.row, q.row),
    c2: Math.max(p.col, q.col),
    r1Abs: p.row <= q.row ? p.rowAbs : q.rowAbs,
    c1Abs: p.col <= q.col ? p.colAbs : q.colAbs,
    r2Abs: p.row <= q.row ? q.rowAbs : p.rowAbs,
    c2Abs: p.col <= q.col ? q.colAbs : p.colAbs,
  }
}

function lex(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++
      continue
    }
    if (c === '"') {
      let s = ''
      let j = i + 1
      for (;;) {
        if (j >= src.length) throw new FormulaSyntaxError('A string is not closed', i)
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            s += '"'
            j += 2
            continue
          }
          break
        }
        s += src[j]
        j++
      }
      out.push({ t: 'str', v: s, at: i })
      i = j + 1
      continue
    }
    if (c === '#') {
      const e = ERROR_CODES.find((code) => src.startsWith(code, i)) ?? (src.startsWith('#N/A', i) ? '#N/A' : undefined)
      if (!e) throw new FormulaSyntaxError('Unknown error value', i)
      out.push({ t: 'err', v: e, at: i })
      i += e.length
      continue
    }
    REF.lastIndex = i
    const rm = REF.exec(src)
    if (rm && (/[A-Za-z$]/.test(c) || /[0-9]/.test(c) || c === "'")) {
      const sheet = rm[1] !== undefined ? rm[1].replace(/''/g, "'") : rm[2]
      try {
        out.push({ t: 'ref', node: refNode(sheet, rm[3]!), at: i })
        i += rm[0].length
        continue
      } catch (e) {
        if (!(e instanceof FormulaSyntaxError)) throw e
        // Something like "A1048577" is not a reference; it may still be a name.
      }
    }
    if (/[0-9.]/.test(c)) {
      NUMBER.lastIndex = i
      const m = NUMBER.exec(src)
      if (!m) throw new FormulaSyntaxError('Unexpected "."', i)
      out.push({ t: 'num', v: Number(m[0]), at: i })
      i += m[0].length
      continue
    }
    IDENT.lastIndex = i
    const im = IDENT.exec(src)
    if (im) {
      out.push({ t: 'id', v: im[0], at: i })
      i += im[0].length
      continue
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (op) {
      out.push({ t: 'op', v: op, at: i })
      i += op.length
      continue
    }
    throw new FormulaSyntaxError(`Unexpected "${c}"`, i)
  }
  out.push({ t: 'end', at: src.length })
  return out
}

const MAX_DEPTH = 64

/** Parses a formula, with or without the leading "=". */
export function parseFormula(source: string): Node {
  const src = source.startsWith('=') ? source.slice(1) : source
  if (src.trim() === '') throw new FormulaSyntaxError('The formula is empty', 0)
  const toks = lex(src)
  let p = 0
  let depth = 0
  const peek = (): Tok => toks[p]!
  const isOp = (v: string): boolean => {
    const t = peek()
    return t.t === 'op' && t.v === v
  }
  const eat = (v: string): void => {
    if (!isOp(v)) throw new FormulaSyntaxError(`Expected "${v}"`, peek().at)
    p++
  }

  function comparison(): Node {
    let left = concat()
    for (;;) {
      const t = peek()
      if (t.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) {
        p++
        left = { k: 'bin', op: t.v as BinaryOp, a: left, b: concat() }
      } else return left
    }
  }
  function concat(): Node {
    let left = additive()
    while (isOp('&')) {
      p++
      left = { k: 'bin', op: '&', a: left, b: additive() }
    }
    return left
  }
  function additive(): Node {
    let left = term()
    for (;;) {
      const t = peek()
      if (t.t === 'op' && (t.v === '+' || t.v === '-')) {
        p++
        left = { k: 'bin', op: t.v, a: left, b: term() }
      } else return left
    }
  }
  function term(): Node {
    let left = power()
    for (;;) {
      const t = peek()
      if (t.t === 'op' && (t.v === '*' || t.v === '/')) {
        p++
        left = { k: 'bin', op: t.v, a: left, b: power() }
      } else return left
    }
  }
  function power(): Node {
    let left = unary()
    while (isOp('^')) {
      p++
      left = { k: 'bin', op: '^', a: left, b: unary() }
    }
    return left
  }
  function unary(): Node {
    if (isOp('-')) {
      p++
      return { k: 'neg', a: unary() }
    }
    if (isOp('+')) {
      p++
      return { k: 'pos', a: unary() }
    }
    return postfix()
  }
  function postfix(): Node {
    let n = primary()
    while (isOp('%')) {
      p++
      n = { k: 'pct', a: n }
    }
    return n
  }
  function args(): Node[] {
    const list: Node[] = []
    if (isOp(')')) return list
    for (;;) {
      if (isOp(',') || isOp(')')) list.push({ k: 'empty' })
      else list.push(comparison())
      if (isOp(',')) {
        p++
        continue
      }
      return list
    }
  }
  function primary(): Node {
    if (++depth > MAX_DEPTH) throw new FormulaSyntaxError('The formula is nested too deeply', peek().at)
    try {
      const t = peek()
      switch (t.t) {
        case 'num':
          p++
          return { k: 'num', v: t.v }
        case 'str':
          p++
          return { k: 'str', v: t.v }
        case 'err':
          p++
          return { k: 'err', v: t.v }
        case 'ref':
          p++
          return t.node
        case 'id': {
          p++
          if (isOp('(')) {
            p++
            const list = args()
            eat(')')
            return { k: 'call', name: t.v.toUpperCase(), args: list }
          }
          const up = t.v.toUpperCase()
          if (up === 'TRUE') return { k: 'bool', v: true }
          if (up === 'FALSE') return { k: 'bool', v: false }
          return { k: 'name', name: t.v }
        }
        case 'op':
          if (t.v === '(') {
            p++
            const inner = comparison()
            eat(')')
            return inner
          }
          if (t.v === '{') {
            p++
            const rows: Node[][] = [[]]
            for (;;) {
              rows[rows.length - 1]!.push(comparison())
              if (isOp(',')) p++
              else if (isOp(';')) {
                p++
                rows.push([])
              } else break
            }
            eat('}')
            if (rows.some((r) => r.length !== rows[0]!.length)) throw new FormulaSyntaxError('The rows of an array differ in length', t.at)
            return { k: 'array', rows }
          }
          throw new FormulaSyntaxError(`Unexpected "${t.v}"`, t.at)
        default:
          throw new FormulaSyntaxError('The formula ends too early', t.at)
      }
    } finally {
      depth--
    }
  }

  const node = comparison()
  const rest = peek()
  if (rest.t !== 'end') throw new FormulaSyntaxError(rest.t === 'op' ? `Unexpected "${rest.v}"` : 'Unexpected text', rest.at)
  return node
}
