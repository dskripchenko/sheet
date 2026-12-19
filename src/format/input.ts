import { partsToSerial } from './serial'

export interface TypedNumber {
  value: number
  /** A number format the cell should get when it has none, so that what was typed is how it shows. */
  format?: string
}

const NUM = /^[+-]?(?:[0-9]+(?:,[0-9]{3})*|[0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/
const TIME = /^([0-9]{1,2}):([0-9]{2})(?::([0-9]{2})(?:\.[0-9]+)?)?\s*(AM|PM|am|pm)?$/

function time(t: string): { fraction: number; seconds: boolean } | undefined {
  const m = TIME.exec(t)
  if (!m) return undefined
  let h = Number(m[1])
  const mi = Number(m[2])
  const s = m[3] === undefined ? 0 : Number(m[3])
  if (m[4]) {
    if (h < 1 || h > 12) return undefined
    h = (h % 12) + (m[4].toLowerCase() === 'pm' ? 12 : 0)
  }
  if (h > 23 && !(h === 24 && mi === 0 && s === 0)) return undefined
  if (mi > 59 || s > 59) return undefined
  return { fraction: (h * 3600 + mi * 60 + s) / 86400, seconds: m[3] !== undefined }
}

function day(y: number, m: number, d: number, date1904: boolean): number | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined
  const dt = new Date(Date.UTC(2000, m - 1, d))
  if (y >= 0 && y < 100) return undefined
  const check = new Date(Date.UTC(y, m - 1, d))
  if (check.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined
  return partsToSerial(y, m, d, 0, 0, 0, date1904)
}

/**
 * Reads what a person typed into a cell as a number, a percentage, a date or
 * a time, or returns `undefined` when it is plain text. Slashes are read
 * month first, dots day first, and a dash only in the year-first form.
 */
export function parseTypedNumber(input: string, date1904 = false): TypedNumber | undefined {
  const text = input.trim()
  if (text === '') return undefined
  if (NUM.test(text) && /[0-9]/.test(text)) {
    const grouped = text.includes(',')
    const value = Number(text.replace(/,/g, ''))
    if (!Number.isFinite(value)) return undefined
    return grouped ? { value, format: /\./.test(text) ? '#,##0.00' : '#,##0' } : { value }
  }
  let m = /^([+-]?[0-9]+(?:\.[0-9]+)?)\s*%$/.exec(text)
  if (m) return { value: Number(m[1]) / 100, format: m[1]!.includes('.') ? '0.00%' : '0%' }
  m = /^([+-]?)\$\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)$/.exec(text)
  if (m) return { value: (m[1] === '-' ? -1 : 1) * Number(m[2]!.replace(/,/g, '')), format: '"$"#,##0.00' }

  const t = time(text)
  if (t) return { value: t.fraction, format: /am|pm/i.test(text) ? (t.seconds ? 'h:mm:ss AM/PM' : 'h:mm AM/PM') : t.seconds ? 'h:mm:ss' : 'h:mm' }

  const parts = text.split(/\s+/)
  const datePart = parts[0]!
  const timePart = parts.length > 1 ? parts.slice(1).join(' ') : undefined
  let serial: number | undefined
  let format: string | undefined
  if ((m = /^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})$/.exec(datePart))) {
    serial = day(Number(m[1]), Number(m[2]), Number(m[3]), date1904)
    format = 'yyyy-mm-dd'
  } else if ((m = /^([0-9]{1,2})\/([0-9]{1,2})\/([0-9]{4})$/.exec(datePart))) {
    serial = day(Number(m[3]), Number(m[1]), Number(m[2]), date1904)
    format = 'm/d/yyyy'
  } else if ((m = /^([0-9]{1,2})\.([0-9]{1,2})\.([0-9]{4})$/.exec(datePart))) {
    serial = day(Number(m[3]), Number(m[2]), Number(m[1]), date1904)
    format = 'dd.mm.yyyy'
  }
  if (serial === undefined || format === undefined) return undefined
  if (timePart === undefined) return { value: serial, format }
  const tt = time(timePart)
  if (!tt) return undefined
  return { value: serial + tt.fraction, format: format + (tt.seconds ? ' h:mm:ss' : ' h:mm') }
}
