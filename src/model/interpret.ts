import { parseTypedNumber } from '../format/input'
import { FormulaSyntaxError } from '../formula/ast'
import { parseFormula } from '../formula/parse'
import { isErrorCode, type ErrorCode } from './types'

export type Interpreted =
  | { kind: 'empty' }
  | { kind: 'text'; v: string }
  | { kind: 'number'; v: number; format?: string }
  | { kind: 'boolean'; v: boolean }
  | { kind: 'error'; e: ErrorCode }
  | { kind: 'formula'; f: string }
  | { kind: 'invalid'; message: string; position: number }

/**
 * What typing `text` into a cell means: a formula after "=", a number, a
 * date, a percentage, TRUE or FALSE, an error value, or text. A leading
 * apostrophe forces text.
 */
export function interpretInput(text: string, date1904 = false): Interpreted {
  if (text === '') return { kind: 'empty' }
  if (text.startsWith("'")) return { kind: 'text', v: text.slice(1) }
  if (text.startsWith('=') && text.length > 1) {
    try {
      parseFormula(text)
    } catch (e) {
      if (e instanceof FormulaSyntaxError) return { kind: 'invalid', message: e.message, position: e.position }
      throw e
    }
    return { kind: 'formula', f: text.slice(1) }
  }
  const t = text.trim()
  const up = t.toUpperCase()
  if (up === 'TRUE') return { kind: 'boolean', v: true }
  if (up === 'FALSE') return { kind: 'boolean', v: false }
  if (isErrorCode(up)) return { kind: 'error', e: up }
  const n = parseTypedNumber(text, date1904)
  if (n) return n.format ? { kind: 'number', v: n.value, format: n.format } : { kind: 'number', v: n.value }
  return { kind: 'text', v: text }
}
