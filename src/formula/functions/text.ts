import { formatValue } from '../../format/numfmt'
import { parseTypedNumber } from '../../format/input'
import { VALUE, XError, isError, isMatrix, isRange, valuesOf, type Arg, type Ctx, type Scalar } from '../value'
import { bool, hasWildcard, int, optional, text, wildcard, type FnTable } from '../fn'
import { toText } from '../value'

const MAX_TEXT = 32_767

function limit(s: string): string | XError {
  return s.length > MAX_TEXT ? VALUE : s
}

function textOf(a: Arg, ctx: Ctx): string | XError {
  return text(a, ctx)
}

function joinAll(args: Arg[], ctx: Ctx, delimiter: string, skipEmpty: boolean): string | XError {
  const parts: string[] = []
  for (const a of args) {
    for (const v of isRange(a) || isMatrix(a) ? valuesOf(a, ctx) : [a as Scalar]) {
      const t = toText(v)
      if (isError(t)) return t
      if (!(skipEmpty && t === '')) parts.push(t)
    }
  }
  return limit(parts.join(delimiter))
}

function find(a: Arg[], ctx: Ctx, insensitive: boolean): number | XError {
  const needle = textOf(a[0]!, ctx)
  const hay = textOf(a[1]!, ctx)
  const start = optional(a, 2, (v) => int(v, ctx), 1)
  if (isError(needle)) return needle
  if (isError(hay)) return hay
  if (isError(start)) return start
  if (start < 1 || start > hay.length + 1) return VALUE
  let at: number
  if (insensitive && hasWildcard(needle)) {
    const re = new RegExp(wildcard(needle).source.slice(1, -1), 'i')
    const m = re.exec(hay.slice(start - 1))
    at = m ? m.index + start - 1 : -1
  } else if (insensitive) at = hay.toLowerCase().indexOf(needle.toLowerCase(), start - 1)
  else at = hay.indexOf(needle, start - 1)
  return at < 0 ? VALUE : at + 1
}

function proper(s: string): string {
  return s.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase())
}

export const textFunctions: FnTable = {
  CONCATENATE: { min: 1, max: 255, eager: (a, ctx) => joinAll(a, ctx, '', false) },
  CONCAT: { min: 1, max: 255, eager: (a, ctx) => joinAll(a, ctx, '', false) },
  TEXTJOIN: { min: 3, max: 255, eager: (a, ctx) => {
    const d = textOf(a[0]!, ctx)
    const skip = bool(a[1]!, ctx)
    if (isError(d)) return d
    if (isError(skip)) return skip
    return joinAll(a.slice(2), ctx, d, skip)
  } },
  LEN: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : [...s].length
  } },
  LEFT: { min: 1, max: 2, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const n = optional(a, 1, (v) => int(v, ctx), 1)
    if (isError(s)) return s
    if (isError(n)) return n
    return n < 0 ? VALUE : [...s].slice(0, n).join('')
  } },
  RIGHT: { min: 1, max: 2, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const n = optional(a, 1, (v) => int(v, ctx), 1)
    if (isError(s)) return s
    if (isError(n)) return n
    if (n < 0) return VALUE
    const chars = [...s]
    return n === 0 ? '' : chars.slice(-n).join('')
  } },
  MID: { min: 3, max: 3, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const start = int(a[1]!, ctx)
    const n = int(a[2]!, ctx)
    if (isError(s)) return s
    if (isError(start)) return start
    if (isError(n)) return n
    return start < 1 || n < 0 ? VALUE : [...s].slice(start - 1, start - 1 + n).join('')
  } },
  UPPER: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : s.toUpperCase()
  } },
  LOWER: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : s.toLowerCase()
  } },
  PROPER: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : proper(s)
  } },
  TRIM: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : s.replace(/ +/g, ' ').replace(/^ | $/g, '')
  } },
  CLEAN: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    // eslint-disable-next-line no-control-regex
    return isError(s) ? s : s.replace(/[\u0000-\u001f]/g, '')
  } },
  SUBSTITUTE: { min: 3, max: 4, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const from = textOf(a[1]!, ctx)
    const to = textOf(a[2]!, ctx)
    const which = optional(a, 3, (v) => int(v, ctx), 0)
    if (isError(s)) return s
    if (isError(from)) return from
    if (isError(to)) return to
    if (isError(which)) return which
    if (from === '') return s
    if (which === 0) return limit(s.split(from).join(to))
    if (which < 0) return VALUE
    let at = -1
    for (let i = 0; i < which; i++) {
      at = s.indexOf(from, at + 1)
      if (at < 0) return s
    }
    return limit(s.slice(0, at) + to + s.slice(at + from.length))
  } },
  REPLACE: { min: 4, max: 4, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const start = int(a[1]!, ctx)
    const n = int(a[2]!, ctx)
    const to = textOf(a[3]!, ctx)
    if (isError(s)) return s
    if (isError(start)) return start
    if (isError(n)) return n
    if (isError(to)) return to
    if (start < 1 || n < 0) return VALUE
    const chars = [...s]
    return limit(chars.slice(0, start - 1).join('') + to + chars.slice(start - 1 + n).join(''))
  } },
  FIND: { min: 2, max: 3, eager: (a, ctx) => find(a, ctx, false) },
  SEARCH: { min: 2, max: 3, eager: (a, ctx) => find(a, ctx, true) },
  REPT: { min: 2, max: 2, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const n = int(a[1]!, ctx)
    if (isError(s)) return s
    if (isError(n)) return n
    if (n < 0) return VALUE
    return s.length * n > MAX_TEXT ? VALUE : s.repeat(n)
  } },
  EXACT: { min: 2, max: 2, eager: (a, ctx) => {
    const x = textOf(a[0]!, ctx)
    const y = textOf(a[1]!, ctx)
    if (isError(x)) return x
    if (isError(y)) return y
    return x === y
  } },
  TEXT: { min: 2, max: 2, eager: (a, ctx) => {
    const v = a[0] === undefined ? null : a[0]
    const fmt = textOf(a[1]!, ctx)
    if (isError(fmt)) return fmt
    const value = isRange(v) || isMatrix(v) ? (valuesOf(v, ctx)[0] ?? null) : v
    if (isError(value)) return value
    return formatValue(value, fmt, { locale: ctx.locale, date1904: ctx.date1904 }).text
  } },
  VALUE: { min: 1, max: 1, eager: (a, ctx) => {
    const v = a[0]!
    const s = isRange(v) || isMatrix(v) ? (valuesOf(v, ctx)[0] ?? null) : v
    if (typeof s === 'number') return s
    if (s === null) return 0
    if (isError(s)) return s
    if (typeof s !== 'string') return VALUE
    const t = parseTypedNumber(s, ctx.date1904)
    return t ? t.value : VALUE
  } },
  NUMBERVALUE: { min: 1, max: 3, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    const dec = optional(a, 1, (v) => textOf(v, ctx), '.')
    const grp = optional(a, 2, (v) => textOf(v, ctx), ',')
    if (isError(s)) return s
    if (isError(dec)) return dec
    if (isError(grp)) return grp
    let t = s.replace(/\s/g, '')
    if (grp) t = t.split(grp).join('')
    if (dec !== '.') t = t.split(dec).join('.')
    let pct = 0
    while (t.endsWith('%')) {
      t = t.slice(0, -1)
      pct++
    }
    if (t === '') return 0
    const n = Number(t)
    return Number.isFinite(n) && /^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$/.test(t) ? n / 100 ** pct : VALUE
  } },
  CHAR: { min: 1, max: 1, eager: (a, ctx) => {
    const n = int(a[0]!, ctx)
    return isError(n) ? n : n < 1 || n > 255 ? VALUE : String.fromCharCode(n)
  } },
  CODE: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : s === '' ? VALUE : s.charCodeAt(0)
  } },
  UNICHAR: { min: 1, max: 1, eager: (a, ctx) => {
    const n = int(a[0]!, ctx)
    return isError(n) ? n : n < 1 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? VALUE : String.fromCodePoint(n)
  } },
  UNICODE: { min: 1, max: 1, eager: (a, ctx) => {
    const s = textOf(a[0]!, ctx)
    return isError(s) ? s : s === '' ? VALUE : s.codePointAt(0)!
  } },
  T: { min: 1, max: 1, eager: (a, ctx) => {
    const v = a[0]!
    const s = isRange(v) || isMatrix(v) ? (valuesOf(v, ctx)[0] ?? null) : v
    return typeof s === 'string' ? s : isError(s) ? s : ''
  } },
  N: { min: 1, max: 1, eager: (a, ctx) => {
    const v = a[0]!
    const s = isRange(v) || isMatrix(v) ? (valuesOf(v, ctx)[0] ?? null) : v
    return typeof s === 'number' ? s : typeof s === 'boolean' ? (s ? 1 : 0) : isError(s) ? s : 0
  } },
}
