import { serialToParts, type DateParts } from './serial'

/** Names and separators for one language. */
export interface FormatLocale {
  decimal: string
  thousands: string
  months: readonly string[]
  monthsShort: readonly string[]
  days: readonly string[]
  daysShort: readonly string[]
  am: string
  pm: string
}

export const EN: FormatLocale = {
  decimal: '.',
  thousands: ',',
  months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  daysShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  am: 'AM',
  pm: 'PM',
}

export interface FormatOptions {
  locale?: FormatLocale
  date1904?: boolean
}

export interface FormatResult {
  text: string
  /** "RRGGBB" when the format names a colour such as [Red]. */
  color?: string
  /** The number did not fit the format (a negative date), so a sheet shows hashes. */
  overflow?: boolean
}

type Cmp = '<' | '<=' | '>' | '>=' | '=' | '<>'
type DateKind = 'y' | 'M' | 'd' | 'h' | 'm' | 's' | 'ampm' | 'eh' | 'em' | 'es'

type Tok =
  | { t: 'lit'; s: string }
  | { t: 'digit'; c: '0' | '#' | '?' }
  | { t: 'point' }
  | { t: 'comma' }
  | { t: 'percent' }
  | { t: 'exp'; plus: boolean }
  | { t: 'slash' }
  | { t: 'text' }
  | { t: 'general' }
  | { t: 'date'; k: DateKind; n: number; short?: boolean }
  | { t: 'subsec'; n: number }

interface Section {
  tokens: Tok[]
  cond?: { op: Cmp; value: number }
  color?: string
  isDate: boolean
}

const COLORS: Record<string, string> = {
  black: '000000',
  blue: '0000FF',
  cyan: '00FFFF',
  green: '00FF00',
  magenta: 'FF00FF',
  red: 'FF0000',
  white: 'FFFFFF',
  yellow: 'FFFF00',
}

function tokenize(src: string): Section {
  const tokens: Tok[] = []
  const section: Section = { tokens, isDate: false }
  let i = 0
  const lastDate = (): Extract<Tok, { t: 'date' }> | undefined => {
    for (let j = tokens.length - 1; j >= 0; j--) {
      const t = tokens[j]!
      if (t.t === 'date') return t
      if (t.t !== 'lit') return undefined
    }
    return undefined
  }
  while (i < src.length) {
    const c = src[i]!
    const lower = c.toLowerCase()
    if (c === '"') {
      const end = src.indexOf('"', i + 1)
      const stop = end < 0 ? src.length : end
      tokens.push({ t: 'lit', s: src.slice(i + 1, stop) })
      i = stop + 1
    } else if (c === '\\') {
      if (i + 1 < src.length) tokens.push({ t: 'lit', s: src[i + 1]! })
      i += 2
    } else if (c === '_') {
      tokens.push({ t: 'lit', s: ' ' })
      i += 2
    } else if (c === '*') {
      i += 2
    } else if (c === '[') {
      const end = src.indexOf(']', i)
      const stop = end < 0 ? src.length : end
      const body = src.slice(i + 1, stop)
      i = stop + 1
      const name = body.toLowerCase()
      let m: RegExpExecArray | null
      if (COLORS[name]) section.color = COLORS[name]
      else if ((m = /^([<>=]=?|<>)\s*(-?[0-9]*\.?[0-9]+)$/.exec(body))) section.cond = { op: m[1] as Cmp, value: Number(m[2]) }
      else if ((m = /^(h+|m+|s+)$/i.exec(body))) tokens.push({ t: 'date', k: ('e' + m[1]![0]!.toLowerCase()) as DateKind, n: m[1]!.length })
      else if ((m = /^\$([^-\]]*)/.exec(body))) {
        if (m[1]) tokens.push({ t: 'lit', s: m[1] })
      }
    } else if (c === '0' || c === '#' || c === '?') {
      tokens.push({ t: 'digit', c })
      i++
    } else if (c === '.') {
      const prev = lastDate()
      if (prev && (prev.k === 's' || prev.k === 'es') && src[i + 1] === '0') {
        let n = 0
        while (src[i + 1 + n] === '0') n++
        tokens.push({ t: 'subsec', n })
        i += 1 + n
      } else {
        tokens.push({ t: 'point' })
        i++
      }
    } else if (c === ',') {
      tokens.push({ t: 'comma' })
      i++
    } else if (c === '%') {
      tokens.push({ t: 'percent' })
      i++
    } else if ((c === 'E' || c === 'e') && (src[i + 1] === '+' || src[i + 1] === '-')) {
      tokens.push({ t: 'exp', plus: src[i + 1] === '+' })
      i += 2
    } else if (c === '/') {
      tokens.push({ t: 'slash' })
      i++
    } else if (c === '@') {
      tokens.push({ t: 'text' })
      i++
    } else if (lower === 'g' && /^general/i.test(src.slice(i, i + 7))) {
      tokens.push({ t: 'general' })
      i += 7
    } else if (lower === 'a' && /^(am\/pm|a\/p)/i.test(src.slice(i, i + 5))) {
      const short = /^a\/p/i.test(src.slice(i, i + 3)) && !/^am\/pm/i.test(src.slice(i, i + 5))
      tokens.push({ t: 'date', k: 'ampm', n: 1, short })
      i += short ? 3 : 5
    } else if (lower === 'y' || lower === 'd' || lower === 'h' || lower === 's' || lower === 'm') {
      let n = 1
      while (src[i + n]?.toLowerCase() === lower) n++
      const k: DateKind = lower === 'm' ? 'M' : (lower as DateKind)
      tokens.push({ t: 'date', k, n })
      i += n
    } else {
      tokens.push({ t: 'lit', s: c })
      i++
    }
  }
  const dates = tokens.filter((t): t is Extract<Tok, { t: 'date' }> => t.t === 'date')
  section.isDate = dates.length > 0
  // "m" is a month unless it sits next to hours or seconds.
  dates.forEach((t, k) => {
    if (t.k !== 'M') return
    const prev = dates[k - 1]
    const next = dates[k + 1]
    if ((prev && (prev.k === 'h' || prev.k === 'eh')) || (next && (next.k === 's' || next.k === 'es'))) t.k = 'm'
  })
  return section
}

function splitSections(code: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  let bracket = false
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!
    if (c === '\\' && !quoted) {
      cur += c + (code[i + 1] ?? '')
      i++
      continue
    }
    if (c === '"') quoted = !quoted
    else if (!quoted && c === '[') bracket = true
    else if (!quoted && c === ']') bracket = false
    if (c === ';' && !quoted && !bracket) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out
}

const cache = new Map<string, Section[]>()

function sectionsOf(code: string): Section[] {
  let s = cache.get(code)
  if (!s) {
    s = splitSections(code).slice(0, 4).map(tokenize)
    if (cache.size > 500) cache.clear()
    cache.set(code, s)
  }
  return s
}

/** True when the format shows a date or a time; the reader and the editor use it to tell dates from numbers. */
export function isDateFormat(code: string): boolean {
  if (code === '' || code === 'General') return false
  return sectionsOf(code)[0]!.isDate
}

/** The formats that Excel numbers in files instead of spelling out. */
export const BUILTIN_FORMATS: Readonly<Record<number, string>> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'm/d/yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yyyy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
  49: '@',
}

// ---------------------------------------------------------------- numbers

/** 0.d1d2d3… × 10^exp with 15 significant digits, as Excel keeps them. */
function decimalDigits(v: number): { digits: string; exp: number } {
  const [mant, e] = v.toExponential(14).split('e') as [string, string]
  return { digits: mant.replace('.', ''), exp: Number(e) + 1 }
}

function increment(s: string): string {
  const a = s.split('')
  let i = a.length - 1
  while (i >= 0) {
    if (a[i] === '9') {
      a[i] = '0'
      i--
    } else {
      a[i] = String(Number(a[i]) + 1)
      return a.join('')
    }
  }
  return '1' + a.join('')
}

/** Rounds half away from zero at `decimals` places, on the decimal text and not on the binary value. */
function roundParts(v: number, decimals: number): { int: string; frac: string } {
  if (v === 0) return { int: '0', frac: '0'.repeat(decimals) }
  const { digits, exp } = decimalDigits(v)
  let int: string
  let frac: string
  if (exp <= 0) {
    int = '0'
    frac = '0'.repeat(-exp) + digits
  } else {
    int = digits.slice(0, exp).padEnd(exp, '0')
    frac = digits.slice(exp)
  }
  if (frac.length > decimals) {
    const up = frac[decimals]! >= '5'
    let all = int + frac.slice(0, decimals)
    if (up) all = increment(all)
    int = all.slice(0, all.length - decimals) || '0'
    frac = all.slice(all.length - decimals)
    if (decimals === 0) frac = ''
  } else frac = frac.padEnd(decimals, '0')
  return { int: int.replace(/^0+(?=.)/, ''), frac }
}

/** The text of "General": up to eleven characters, scientific for the very large and very small. */
export function formatGeneral(v: number, locale: FormatLocale = EN): string {
  if (v === 0) return '0'
  const abs = Math.abs(v)
  let s: string
  if (abs >= 1e11 || abs < 1e-4) {
    s = abs.toExponential(5).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2').toUpperCase()
  } else if (abs >= 1) {
    const intDigits = Math.floor(Math.log10(abs)) + 1
    const { int, frac } = roundParts(abs, Math.max(0, 10 - intDigits))
    s = int + (frac.replace(/0+$/, '') ? '.' + frac.replace(/0+$/, '') : '')
  } else {
    s = String(Number(abs.toPrecision(10)))
    if (/e/.test(s)) s = abs.toFixed(10).replace(/0+$/, '')
  }
  s = s.replace('.', locale.decimal)
  return v < 0 ? '-' + s : s
}

/**
 * "General" squeezed into a cell: as Excel does, it gives up decimals one at a
 * time until the text fits, then turns to scientific notation. Undefined when
 * nothing fits, so the sheet shows hashes.
 */
export function formatGeneralFit(v: number, fits: (text: string) => boolean, locale: FormatLocale = EN): string | undefined {
  const full = formatGeneral(v, locale)
  if (fits(full)) return full
  if (!Number.isFinite(v)) return undefined
  const abs = Math.abs(v)
  if (abs >= 1e-4 && abs < 1e11) {
    for (let d = 9; d >= 0; d--) {
      const rounded = Number(v.toFixed(d))
      if (rounded === 0) break
      const text = formatGeneral(rounded, locale)
      if (text !== full && fits(text)) return text
    }
  }
  for (let k = 4; k >= 0; k--) {
    const text = v.toExponential(k).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2').toUpperCase().replace('.', locale.decimal)
    if (fits(text)) return text
  }
  return undefined
}

function formatNumberSection(abs: number, tokens: Tok[], locale: FormatLocale): string {
  let scale = 0
  let percent = 0
  let thousands = false
  const kinds: ('thousands' | 'scale' | 'drop')[] = []
  tokens.forEach((t, i) => {
    if (t.t === 'percent') percent++
    if (t.t !== 'comma') return
    const before = tokens.slice(0, i).some((x) => x.t === 'digit')
    const after = tokens.slice(i + 1).some((x) => x.t === 'digit')
    if (before && after) {
      thousands = true
      kinds[i] = 'thousands'
    } else if (before) {
      scale++
      kinds[i] = 'scale'
    } else kinds[i] = 'drop'
  })
  let v = abs * Math.pow(100, percent) / Math.pow(1000, scale)

  const slash = tokens.findIndex((t) => t.t === 'slash')
  const expAt = tokens.findIndex((t) => t.t === 'exp')
  if (slash >= 0 && expAt < 0 && tokens.slice(0, slash).some((t) => t.t === 'digit')) return formatFraction(v, tokens, slash)

  const pointAt = tokens.findIndex((t) => t.t === 'point')
  const intEnd = expAt >= 0 ? (pointAt >= 0 && pointAt < expAt ? pointAt : expAt) : pointAt >= 0 ? pointAt : tokens.length
  const fracEnd = expAt >= 0 ? expAt : tokens.length
  const intIdx: number[] = []
  const fracIdx: number[] = []
  tokens.forEach((t, i) => {
    if (t.t !== 'digit') return
    if (i < intEnd) intIdx.push(i)
    else if (pointAt >= 0 && i > pointAt && i < fracEnd) fracIdx.push(i)
  })
  const decimals = fracIdx.length

  let expText = ''
  if (expAt >= 0) {
    const nInt = Math.max(1, intIdx.length)
    let e = 0
    if (v !== 0) {
      e = decimalDigits(v).exp - 1 - (nInt - 1)
      if (roundParts(v / Math.pow(10, e), decimals).int.length > nInt) e++
      v = v / Math.pow(10, e)
    }
    const places = tokens.slice(expAt + 1).filter((t) => t.t === 'digit').length
    const t = tokens[expAt] as { t: 'exp'; plus: boolean }
    expText = 'E' + (e < 0 ? '-' : t.plus ? '+' : '') + String(Math.abs(e)).padStart(Math.max(places, 1), '0')
  }

  const { int, frac } = roundParts(v, decimals)
  const ds = int === '0' ? '' : int
  const n = intIdx.length
  const parts: string[] = new Array(n).fill('')
  for (let k = n - 1, taken = 0; k >= 0; k--) {
    const kind = (tokens[intIdx[k]!] as { c: string }).c
    const pad = kind === '0' ? '0' : kind === '?' ? ' ' : ''
    if (k === 0) {
      const rest = ds.slice(0, Math.max(0, ds.length - taken))
      parts[k] = rest !== '' ? rest : pad
    } else {
      const at = ds.length - taken - 1
      if (at >= 0) {
        parts[k] = ds[at]!
        taken++
      } else parts[k] = pad
    }
  }
  // Grouping needs the final run of integer digits, so it is applied to the joined parts.
  const joined = parts.join('')
  const digitCount = joined.length
  let seen = 0
  const grouped = parts.map((p) => {
    let out = ''
    for (const ch of p) {
      seen++
      out += ch
      const fromRight = digitCount - seen
      if (thousands && fromRight > 0 && fromRight % 3 === 0 && ch !== ' ') out += locale.thousands
    }
    return out
  })

  let lastNeeded = -1
  for (let k = 0; k < decimals; k++) {
    const kind = (tokens[fracIdx[k]!] as { c: string }).c
    if (kind === '0' || frac[k] !== '0') lastNeeded = k
  }

  let out = ''
  let ii = 0
  let fi = 0
  if (n === 0 && ds !== '' && pointAt >= 0) out += ds
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    if (t.t === 'digit') {
      if (i < intEnd) out += grouped[ii++] ?? ''
      else if (pointAt >= 0 && i > pointAt && i < fracEnd) {
        const k = fi++
        out += k <= lastNeeded ? frac[k]! : t.c === '?' ? ' ' : ''
      }
    } else if (t.t === 'lit') out += t.s
    else if (t.t === 'point') out += locale.decimal
    else if (t.t === 'percent') out += '%'
    else if (t.t === 'exp') {
      out += expText
      break
    } else if (t.t === 'slash') out += '/'
    else if (t.t === 'comma' && kinds[i] === 'drop') out += locale.thousands
  }
  const tail = expAt >= 0 ? tokens.slice(expAt + 1).filter((t) => t.t === 'lit').map((t) => (t as { s: string }).s).join('') : ''
  return out + tail
}

function formatFraction(v: number, tokens: Tok[], slash: number): string {
  let numStart = slash
  while (numStart > 0 && tokens[numStart - 1]!.t === 'digit') numStart--
  const numTokens = tokens.slice(numStart, slash) as { t: 'digit'; c: string }[]
  let denEnd = slash + 1
  const denTokens: Tok[] = []
  while (denEnd < tokens.length && (tokens[denEnd]!.t === 'digit' || (tokens[denEnd]!.t === 'lit' && /^[0-9]+$/.test((tokens[denEnd] as { s: string }).s)))) denTokens.push(tokens[denEnd++]!)
  const fixed = denTokens.length && denTokens.every((t) => t.t === 'lit') ? Number(denTokens.map((t) => (t as { s: string }).s).join('')) : 0
  const denWidth = denTokens.length
  const wholeTokens = tokens.slice(0, numStart).filter((t) => t.t === 'digit') as { t: 'digit'; c: string }[]
  const hasWhole = wholeTokens.length > 0
  const whole = hasWhole ? Math.floor(v) : 0
  const rest = v - whole
  const maxDen = fixed || Math.pow(10, denWidth) - 1
  let bn = 0
  let bd = 1
  if (fixed) {
    bd = fixed
    bn = Math.round(rest * fixed)
  } else {
    let best = Infinity
    for (let d = 1; d <= maxDen; d++) {
      const nn = Math.round(rest * d)
      const err = Math.abs(rest - nn / d)
      if (err < best - 1e-12) {
        best = err
        bn = nn
        bd = d
      }
      if (err < 1e-12) break
    }
  }
  let w = whole
  if (hasWhole && bn === bd) {
    w += 1
    bn = 0
  }
  const pad = (s: string, kind: string, width: number): string => (kind === '0' ? s.padStart(width, '0') : kind === '?' ? s.padStart(width, ' ') : s)
  let out = ''
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    if (i === numStart) {
      if (hasWhole && bn === 0) {
        out += ' '.repeat(numTokens.length + 1 + denWidth)
      } else {
        out += pad(String(bn), numTokens[0]?.c ?? '#', numTokens.length) + '/' + (fixed ? String(fixed) : String(bd).padEnd(denWidth, ' '))
      }
      i = denEnd - 1
    } else if (t.t === 'digit' && i < numStart) {
      const idx = wholeTokens.indexOf(t as { t: 'digit'; c: string })
      if (idx === 0) out += w === 0 && t.c === '#' ? '' : pad(String(w), t.c, wholeTokens.length)
    } else if (t.t === 'lit') out += t.s
  }
  return out
}

// ------------------------------------------------------------------ dates

function formatDateSection(serial: number, tokens: Tok[], locale: FormatLocale, date1904: boolean): string | undefined {
  const subsec = tokens.some((t) => t.t === 'subsec')
  let days = Math.floor(serial)
  let ms = Math.round((serial - days) * 86_400_000)
  if (!subsec) ms = Math.round(ms / 1000) * 1000
  if (ms >= 86_400_000) {
    days++
    ms -= 86_400_000
  }
  const needsDate = tokens.some((t) => t.t === 'date' && (t.k === 'y' || t.k === 'M' || t.k === 'd'))
  let p: DateParts | undefined
  if (needsDate || tokens.some((t) => t.t === 'date' && !t.k.startsWith('e'))) {
    p = serialToParts(days + ms / 86_400_000, date1904)
    if (!p) return undefined
  }
  const twelve = tokens.some((t) => t.t === 'date' && t.k === 'ampm')
  const total = serial * 86_400
  let out = ''
  for (const t of tokens) {
    if (t.t === 'lit') out += t.s
    else if (t.t === 'slash') out += '/'
    else if (t.t === 'point') out += '.'
    else if (t.t === 'comma') out += ','
    else if (t.t === 'subsec') out += '.' + String(p?.millisecond ?? 0).padStart(3, '0').slice(0, t.n).padEnd(t.n, '0')
    else if (t.t === 'general') out += formatGeneral(serial, locale)
    else if (t.t === 'date') {
      switch (t.k) {
        case 'y':
          out += t.n <= 2 ? String(p!.year % 100).padStart(2, '0') : String(p!.year).padStart(4, '0')
          break
        case 'M':
          out += t.n === 1 ? p!.month : t.n === 2 ? String(p!.month).padStart(2, '0') : t.n === 3 ? locale.monthsShort[p!.month - 1] : t.n === 4 ? locale.months[p!.month - 1] : locale.months[p!.month - 1]![0]
          break
        case 'd':
          out += t.n === 1 ? p!.day : t.n === 2 ? String(p!.day).padStart(2, '0') : t.n === 3 ? locale.daysShort[p!.weekday] : locale.days[p!.weekday]
          break
        case 'h': {
          const h = twelve ? p!.hour % 12 || 12 : p!.hour
          out += t.n === 1 ? h : String(h).padStart(2, '0')
          break
        }
        case 'm':
          out += t.n === 1 ? p!.minute : String(p!.minute).padStart(2, '0')
          break
        case 's':
          out += t.n === 1 ? p!.second : String(p!.second).padStart(2, '0')
          break
        case 'ampm':
          out += t.short ? (p!.hour < 12 ? 'A' : 'P') : p!.hour < 12 ? locale.am : locale.pm
          break
        case 'eh':
          out += String(Math.floor(total / 3600)).padStart(t.n, '0')
          break
        case 'em':
          out += String(Math.floor(total / 60)).padStart(t.n, '0')
          break
        case 'es':
          out += String(Math.round(total)).padStart(t.n, '0')
          break
      }
    }
  }
  return out
}

// ---------------------------------------------------------------- choosing

function matches(cond: { op: Cmp; value: number }, v: number): boolean {
  switch (cond.op) {
    case '<':
      return v < cond.value
    case '<=':
      return v <= cond.value
    case '>':
      return v > cond.value
    case '>=':
      return v >= cond.value
    case '=':
      return v === cond.value
    default:
      return v !== cond.value
  }
}

function pickSection(sections: Section[], v: number): { section: Section; showMinus: boolean } {
  const numeric = sections.filter((s) => !s.tokens.some((t) => t.t === 'text') || s.tokens.some((t) => t.t !== 'text' && t.t !== 'lit'))
  const count = Math.min(numeric.length, 3)
  for (let i = 0; i < count; i++) {
    const s = numeric[i]!
    let ok: boolean
    if (s.cond) ok = matches(s.cond, v)
    else if (i === count - 1) ok = true
    else if (i === 0) ok = count === 2 ? v >= 0 : v > 0
    else ok = v < 0
    if (ok) return { section: s, showMinus: v < 0 && (count === 1 || (i === 0 && !!s.cond) || (!!s.cond && i > 0)) }
  }
  return { section: numeric[count - 1] ?? sections[0]!, showMinus: v < 0 }
}

/**
 * Formats a cell value with an Excel number format code. Text goes through the
 * text section when there is one; booleans print as TRUE and FALSE whatever the format.
 */
export function formatValue(value: number | string | boolean | null | undefined, code: string, options: FormatOptions = {}): FormatResult {
  const locale = options.locale ?? EN
  if (value === null || value === undefined) return { text: '' }
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE' }
  const sections = code === '' || code === 'General' ? [tokenize('General')] : sectionsOf(code)

  if (typeof value === 'string') {
    const textSection = sections.find((s) => s.tokens.some((t) => t.t === 'text'))
    if (!textSection) return { text: value }
    const out = textSection.tokens.map((t) => (t.t === 'text' ? value : t.t === 'lit' ? t.s : '')).join('')
    return textSection.color ? { text: out, color: textSection.color } : { text: out }
  }

  if (!Number.isFinite(value)) return { text: '#NUM!' }
  const { section, showMinus } = pickSection(sections, value)
  const result = (text: string, overflow = false): FormatResult => {
    const r: FormatResult = { text }
    if (section.color) r.color = section.color
    if (overflow) r.overflow = true
    return r
  }
  if (section.isDate) {
    if (value < 0) return result('', true)
    const text = formatDateSection(value, section.tokens, locale, options.date1904 ?? false)
    return text === undefined ? result('', true) : result(text)
  }
  if (section.tokens.some((t) => t.t === 'general')) {
    return result(section.tokens.map((t) => (t.t === 'general' ? formatGeneral(value, locale) : t.t === 'lit' ? t.s : '')).join(''))
  }
  const body = formatNumberSection(Math.abs(value), section.tokens, locale)
  const minus = showMinus && Number(body.replace(/[^0-9]/g, '')) !== 0 ? '-' : ''
  return result(minus + body)
}
