/**
 * Date serial numbers as Excel counts them: days since the epoch, the time of
 * day in the fraction. The 1900 system carries Excel's mistake of treating
 * 1900 as a leap year, so serial 60 is the day that never was (29 February
 * 1900) and serials from 61 on are shifted by one.
 */
export interface DateParts {
  year: number
  /** 1 to 12. */
  month: number
  day: number
  /** 0 is Sunday. */
  weekday: number
  hour: number
  minute: number
  second: number
  millisecond: number
}

const DAY_MS = 86_400_000
const EPOCH_1900 = Date.UTC(1899, 11, 30)
const EPOCH_1904 = Date.UTC(1904, 0, 1)

/** Splits a serial into parts; `undefined` for a serial that no date has (negative, or past year 9999). */
export function serialToParts(serial: number, date1904 = false): DateParts | undefined {
  if (!Number.isFinite(serial) || serial < 0 || serial >= 2_958_466) return undefined
  let days = Math.floor(serial)
  let ms = Math.round((serial - days) * DAY_MS)
  if (ms >= DAY_MS) {
    days += 1
    ms -= DAY_MS
  }
  const time = {
    hour: Math.floor(ms / 3_600_000),
    minute: Math.floor(ms / 60_000) % 60,
    second: Math.floor(ms / 1000) % 60,
    millisecond: ms % 1000,
  }
  if (!date1904) {
    if (days === 60) return { year: 1900, month: 2, day: 29, weekday: 3, ...time }
    if (days === 0) return { year: 1900, month: 1, day: 0, weekday: 6, ...time }
  }
  const t = new Date((date1904 ? EPOCH_1904 : EPOCH_1900) + (!date1904 && days < 60 ? days + 1 : days) * DAY_MS)
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate(), weekday: t.getUTCDay(), ...time }
}

/** The serial of a calendar day (and time); `undefined` when the day does not exist. */
export function partsToSerial(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, date1904 = false): number | undefined {
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) return undefined
  const t = Date.UTC(year, month - 1, day)
  const d = new Date(t)
  if (year >= 0 && year < 100) d.setUTCFullYear(year)
  const ms = d.getTime()
  if (Number.isNaN(ms)) return undefined
  let days = Math.round((ms - (date1904 ? EPOCH_1904 : EPOCH_1900)) / DAY_MS)
  if (!date1904) {
    if (year === 1900 && month === 2 && day === 29) days = 60
    else if (days <= 60) days -= 1
  }
  if (days < 0 || days >= 2_958_466) return undefined
  return days + (hour * 3600 + minute * 60 + second) / 86400
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}
