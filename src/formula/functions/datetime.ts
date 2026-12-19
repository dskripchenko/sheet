import { parseTypedNumber } from '../../format/input'
import { partsToSerial, serialToParts, isLeapYear, type DateParts } from '../../format/serial'
import { NUM, VALUE, XError, isError, type Arg, type Ctx } from '../value'
import { int, num, numbers, optional, text, type FnTable } from '../fn'

function parts(a: Arg, ctx: Ctx): DateParts | XError {
  const n = num(a, ctx)
  if (isError(n)) return n
  return serialToParts(n, ctx.date1904) ?? NUM
}

function serialOf(y: number, m: number, d: number, ctx: Ctx): number | XError {
  return partsToSerial(y, m, d, 0, 0, 0, ctx.date1904) ?? NUM
}

function daysInMonth(y: number, m: number): number {
  return m === 2 ? (isLeapYear(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31
}

/** The serial `months` away from a date, in the same day of the month or the last one that exists. */
function addMonths(serial: number, months: number, ctx: Ctx, endOfMonth: boolean): number | XError {
  const p = serialToParts(Math.floor(serial), ctx.date1904)
  if (!p) return NUM
  const total = p.year * 12 + (p.month - 1) + months
  const y = Math.floor(total / 12)
  const m = (total % 12 + 12) % 12 + 1
  const d = endOfMonth ? daysInMonth(y, m) : Math.min(p.day, daysInMonth(y, m))
  return serialOf(y, m, d, ctx)
}

/** Days from the start to the end, counted as whole 1900-system serials. */
function weekdayOf(serial: number, ctx: Ctx): number | undefined {
  return serialToParts(Math.floor(serial), ctx.date1904)?.weekday
}

function holidaySet(a: Arg | undefined, ctx: Ctx): Set<number> | XError {
  const set = new Set<number>()
  if (a === undefined) return set
  const list = numbers([a], ctx)
  if (isError(list)) return list
  list.forEach((x) => set.add(Math.floor(x)))
  return set
}

function isWorkday(serial: number, holidays: Set<number>, ctx: Ctx): boolean {
  const w = weekdayOf(serial, ctx)
  return w !== undefined && w !== 0 && w !== 6 && !holidays.has(serial)
}

function datedif(s: number, e: number, unit: string, ctx: Ctx): number | XError {
  const a = serialToParts(s, ctx.date1904)
  const b = serialToParts(e, ctx.date1904)
  if (!a || !b || s > e) return NUM
  let months = (b.year - a.year) * 12 + (b.month - a.month)
  if (b.day < a.day) months--
  switch (unit) {
    case 'Y':
      return Math.floor(months / 12)
    case 'M':
      return months
    case 'D':
      return e - s
    case 'MD': {
      if (b.day >= a.day) return b.day - a.day
      const prevMonth = b.month === 1 ? 12 : b.month - 1
      const prevYear = b.month === 1 ? b.year - 1 : b.year
      return daysInMonth(prevYear, prevMonth) - a.day + b.day
    }
    case 'YM':
      return ((months % 12) + 12) % 12
    case 'YD': {
      const anniversary = partsToSerial(b.year, a.month, Math.min(a.day, daysInMonth(b.year, a.month)), 0, 0, 0, ctx.date1904)
      if (anniversary === undefined) return NUM
      if (anniversary <= e) return e - anniversary
      const prev = partsToSerial(b.year - 1, a.month, Math.min(a.day, daysInMonth(b.year - 1, a.month)), 0, 0, 0, ctx.date1904)
      return prev === undefined ? NUM : e - prev
    }
    default:
      return NUM
  }
}

/** The local date and time now, as a serial. */
function nowSerial(ctx: Ctx): number {
  const d = new Date(ctx.now())
  return partsToSerial(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds() + d.getMilliseconds() / 1000, ctx.date1904) ?? 0
}

function weekStart(type: number): number | undefined {
  const starts: Record<number, number> = { 1: 0, 2: 1, 11: 1, 12: 2, 13: 3, 14: 4, 15: 5, 16: 6, 17: 0 }
  return starts[type]
}

export const dateFunctions: FnTable = {
  TODAY: { min: 0, max: 0, volatile: true, eager: (_a, ctx) => Math.floor(nowSerial(ctx)) },
  NOW: { min: 0, max: 0, volatile: true, eager: (_a, ctx) => nowSerial(ctx) },
  DATE: { min: 3, max: 3, eager: (a, ctx) => {
    const y = int(a[0]!, ctx)
    const m = int(a[1]!, ctx)
    const d = int(a[2]!, ctx)
    if (isError(y)) return y
    if (isError(m)) return m
    if (isError(d)) return d
    const year = y >= 0 && y < 1900 ? y + 1900 : y
    const total = year * 12 + (m - 1)
    const yy = Math.floor(total / 12)
    const mm = ((total % 12) + 12) % 12 + 1
    const base = partsToSerial(yy, mm, 1, 0, 0, 0, ctx.date1904)
    return base === undefined || year < 0 ? NUM : base + d - 1
  } },
  TIME: { min: 3, max: 3, eager: (a, ctx) => {
    const h = int(a[0]!, ctx)
    const m = int(a[1]!, ctx)
    const s = int(a[2]!, ctx)
    if (isError(h)) return h
    if (isError(m)) return m
    if (isError(s)) return s
    const t = (h * 3600 + m * 60 + s) / 86400
    return t < 0 ? NUM : t % 1
  } },
  YEAR: { min: 1, max: 1, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    return isError(p) ? p : p.year
  } },
  MONTH: { min: 1, max: 1, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    return isError(p) ? p : p.month
  } },
  DAY: { min: 1, max: 1, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    return isError(p) ? p : p.day
  } },
  HOUR: { min: 1, max: 1, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    return isError(p) ? p : p.hour
  } },
  MINUTE: { min: 1, max: 1, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    return isError(p) ? p : p.minute
  } },
  SECOND: { min: 1, max: 1, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    return isError(p) ? p : p.second
  } },
  WEEKDAY: { min: 1, max: 2, eager: (a, ctx) => {
    const p = parts(a[0]!, ctx)
    const type = optional(a, 1, (v) => int(v, ctx), 1)
    if (isError(p)) return p
    if (isError(type)) return type
    if (type === 1) return p.weekday + 1
    if (type === 2) return ((p.weekday + 6) % 7) + 1
    if (type === 3) return (p.weekday + 6) % 7
    const start = weekStart(type)
    return start === undefined ? NUM : ((p.weekday - start + 7) % 7) + 1
  } },
  WEEKNUM: { min: 1, max: 2, eager: (a, ctx) => {
    const n = num(a[0]!, ctx)
    const type = optional(a, 1, (v) => int(v, ctx), 1)
    if (isError(n)) return n
    if (isError(type)) return type
    const p = serialToParts(Math.floor(n), ctx.date1904)
    if (!p) return NUM
    if (type === 21) {
      const thursday = new Date(Date.UTC(p.year, p.month - 1, p.day))
      thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7))
      const first = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4))
      return 1 + Math.round(((thursday.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7)
    }
    const start = type === 1 ? 0 : type === 2 ? 1 : weekStart(type)
    if (start === undefined) return NUM
    const jan1 = partsToSerial(p.year, 1, 1, 0, 0, 0, ctx.date1904)!
    const jan1Day = serialToParts(jan1, ctx.date1904)!.weekday
    const offset = (jan1Day - start + 7) % 7
    return Math.floor((Math.floor(n) - jan1 + offset) / 7) + 1
  } },
  EDATE: { min: 2, max: 2, eager: (a, ctx) => {
    const n = num(a[0]!, ctx)
    const m = int(a[1]!, ctx)
    if (isError(n)) return n
    if (isError(m)) return m
    return addMonths(n, m, ctx, false)
  } },
  EOMONTH: { min: 2, max: 2, eager: (a, ctx) => {
    const n = num(a[0]!, ctx)
    const m = int(a[1]!, ctx)
    if (isError(n)) return n
    if (isError(m)) return m
    return addMonths(n, m, ctx, true)
  } },
  DAYS: { min: 2, max: 2, eager: (a, ctx) => {
    const e = num(a[0]!, ctx)
    const s = num(a[1]!, ctx)
    if (isError(e)) return e
    if (isError(s)) return s
    return Math.floor(e) - Math.floor(s)
  } },
  DATEDIF: { min: 3, max: 3, eager: (a, ctx) => {
    const s = num(a[0]!, ctx)
    const e = num(a[1]!, ctx)
    const u = text(a[2]!, ctx)
    if (isError(s)) return s
    if (isError(e)) return e
    if (isError(u)) return u
    return datedif(Math.floor(s), Math.floor(e), u.toUpperCase(), ctx)
  } },
  NETWORKDAYS: { min: 2, max: 3, eager: (a, ctx) => {
    const s = num(a[0]!, ctx)
    const e = num(a[1]!, ctx)
    const h = holidaySet(a[2], ctx)
    if (isError(s)) return s
    if (isError(e)) return e
    if (isError(h)) return h
    const lo = Math.floor(Math.min(s, e))
    const hi = Math.floor(Math.max(s, e))
    if (hi - lo > 100_000) return NUM
    let n = 0
    for (let d = lo; d <= hi; d++) if (isWorkday(d, h, ctx)) n++
    return s <= e ? n : -n
  } },
  WORKDAY: { min: 2, max: 3, eager: (a, ctx) => {
    const s = num(a[0]!, ctx)
    const n = int(a[1]!, ctx)
    const h = holidaySet(a[2], ctx)
    if (isError(s)) return s
    if (isError(n)) return n
    if (isError(h)) return h
    if (Math.abs(n) > 100_000) return NUM
    let d = Math.floor(s)
    const step = n < 0 ? -1 : 1
    for (let left = Math.abs(n); left > 0; ) {
      d += step
      if (isWorkday(d, h, ctx)) left--
    }
    return d
  } },
  DATEVALUE: { min: 1, max: 1, eager: (a, ctx) => {
    const s = text(a[0]!, ctx)
    if (isError(s)) return s
    const t = parseTypedNumber(s, ctx.date1904)
    return t ? Math.floor(t.value) : VALUE
  } },
  TIMEVALUE: { min: 1, max: 1, eager: (a, ctx) => {
    const s = text(a[0]!, ctx)
    if (isError(s)) return s
    const t = parseTypedNumber(s, ctx.date1904)
    return t ? t.value % 1 : VALUE
  } },
}
