import { MAX_COLS, MAX_ROWS, colName } from '../model/ref'
import type { ErrorCode } from '../model/types'

export type BinaryOp = '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<>' | '<' | '>' | '<=' | '>='

export interface RefNode {
  k: 'ref'
  sheet?: string
  row: number
  col: number
  rowAbs: boolean
  colAbs: boolean
}

export interface RangeNode {
  k: 'range'
  sheet?: string
  r1: number
  c1: number
  r2: number
  c2: number
  r1Abs: boolean
  c1Abs: boolean
  r2Abs: boolean
  c2Abs: boolean
}

export type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'err'; v: ErrorCode }
  | { k: 'empty' }
  | RefNode
  | RangeNode
  | { k: 'name'; name: string }
  | { k: 'neg'; a: Node }
  | { k: 'pos'; a: Node }
  | { k: 'pct'; a: Node }
  | { k: 'bin'; op: BinaryOp; a: Node; b: Node }
  | { k: 'call'; name: string; args: Node[] }
  | { k: 'array'; rows: Node[][] }

export class FormulaSyntaxError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message)
    this.name = 'FormulaSyntaxError'
  }
}

function sheetPrefix(name: string | undefined): string {
  if (name === undefined) return ''
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !/^[A-Za-z]{1,3}[0-9]+$/.test(name) ? name + '!' : "'" + name.replace(/'/g, "''") + "'!"
}

function cellText(row: number, col: number, rowAbs: boolean, colAbs: boolean): string {
  return (colAbs ? '$' : '') + colName(col) + (rowAbs ? '$' : '') + (row + 1)
}

export function printRange(n: RangeNode): string {
  const prefix = sheetPrefix(n.sheet)
  if (n.r1 === 0 && n.r2 === MAX_ROWS - 1) return `${prefix}${n.c1Abs ? '$' : ''}${colName(n.c1)}:${n.c2Abs ? '$' : ''}${colName(n.c2)}`
  if (n.c1 === 0 && n.c2 === MAX_COLS - 1) return `${prefix}${n.r1Abs ? '$' : ''}${n.r1 + 1}:${n.r2Abs ? '$' : ''}${n.r2 + 1}`
  return `${prefix}${cellText(n.r1, n.c1, n.r1Abs, n.c1Abs)}:${cellText(n.r2, n.c2, n.r2Abs, n.c2Abs)}`
}

const PRECEDENCE: Record<BinaryOp, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 }

/** The formula text for a tree, without the leading "=". */
export function printFormula(node: Node, parent = 0): string {
  switch (node.k) {
    case 'num':
      return String(node.v)
    case 'str':
      return '"' + node.v.replace(/"/g, '""') + '"'
    case 'bool':
      return node.v ? 'TRUE' : 'FALSE'
    case 'err':
      return node.v
    case 'empty':
      return ''
    case 'ref':
      return sheetPrefix(node.sheet) + cellText(node.row, node.col, node.rowAbs, node.colAbs)
    case 'range':
      return printRange(node)
    case 'name':
      return node.name
    case 'neg':
      return '-' + printFormula(node.a, 6)
    case 'pos':
      return '+' + printFormula(node.a, 6)
    case 'pct':
      return printFormula(node.a, 7) + '%'
    case 'bin': {
      const p = PRECEDENCE[node.op]
      const text = printFormula(node.a, p) + node.op + printFormula(node.b, p + 1)
      return p < parent ? '(' + text + ')' : text
    }
    case 'call':
      return node.name + '(' + node.args.map((a) => printFormula(a)).join(',') + ')'
    case 'array':
      return '{' + node.rows.map((r) => r.map((c) => printFormula(c)).join(',')).join(';') + '}'
  }
}

/**
 * Parentheses are kept as written by the parser only through precedence, so a
 * tree printed and parsed again is the same tree.
 */
export function mapNodes(node: Node, fn: (n: Node) => Node): Node {
  let inner: Node
  switch (node.k) {
    case 'neg':
    case 'pos':
    case 'pct':
      inner = { ...node, a: mapNodes(node.a, fn) }
      break
    case 'bin':
      inner = { ...node, a: mapNodes(node.a, fn), b: mapNodes(node.b, fn) }
      break
    case 'call':
      inner = { ...node, args: node.args.map((a) => mapNodes(a, fn)) }
      break
    case 'array':
      inner = { ...node, rows: node.rows.map((r) => r.map((c) => mapNodes(c, fn))) }
      break
    default:
      inner = node
  }
  return fn(inner)
}

export function walk(node: Node, fn: (n: Node) => void): void {
  fn(node)
  switch (node.k) {
    case 'neg':
    case 'pos':
    case 'pct':
      walk(node.a, fn)
      break
    case 'bin':
      walk(node.a, fn)
      walk(node.b, fn)
      break
    case 'call':
      node.args.forEach((a) => walk(a, fn))
      break
    case 'array':
      node.rows.forEach((r) => r.forEach((c) => walk(c, fn)))
      break
  }
}
