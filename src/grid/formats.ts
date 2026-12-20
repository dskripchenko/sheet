import { isDateFormat } from '../format/numfmt'

/** Number format codes the toolbar offers. */
export interface FormatPresets {
  number: string
  currency: string
  percent: string
  date: string
  time: string
  dateTime: string
  text: string
}

export function presets(currencySymbol = '$'): FormatPresets {
  return {
    number: '#,##0.00',
    currency: `"${currencySymbol.replace(/"/g, '')}"#,##0.00`,
    percent: '0.00%',
    date: 'yyyy-mm-dd',
    time: 'hh:mm:ss',
    dateTime: 'yyyy-mm-dd hh:mm',
    text: '@',
  }
}

/** Which toolbar choice describes a format code: a preset, or the nearest kind of data for any other code. */
export function formatKind(code: string | undefined, p: FormatPresets): keyof FormatPresets | 'General' | 'custom' {
  if (!code || code === 'General') return 'General'
  for (const key of Object.keys(p) as (keyof FormatPresets)[]) if (p[key] === code) return key
  const first = code.split(';')[0]!
  if (first === '@') return 'text'
  const bare = first.replace(/"[^"]*"/g, '').replace(/\\./g, '')
  const symbols = /\[\$[^\]]*\]/.test(bare)
  const plain = bare.replace(/\[[^\]]*\]/g, '')
  if (isDateFormat(code)) {
    const time = /[hs]/i.test(plain) || /AM\/PM/i.test(plain)
    const date = /[yd]/i.test(plain) || /mmm/i.test(plain) || (!time && /m/i.test(plain))
    return date && time ? 'dateTime' : time ? 'time' : 'date'
  }
  if (plain.includes('%')) return 'percent'
  if (symbols || /[$€£¥₽]/.test(first)) return 'currency'
  if (/[0#?]/.test(plain)) return 'number'
  return 'custom'
}

/** The format after adding (or, with a negative `by`, removing) decimal places. */
export function changeDecimals(code: string | undefined, by: number): string {
  const current = code && code !== 'General' ? code : undefined
  if (!current) return by > 0 ? '0.0' : 'General'
  const first = current.split(';')[0]!
  const m = /\.(0+)/.exec(first)
  const places = m ? m[1]!.length : 0
  const next = Math.max(0, Math.min(15, places + by))
  if (next === places) return current
  const sections = current.split(';')
  const out = sections.map((section) => {
    if (/[ymdhs]/i.test(section.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, ''))) return section
    if (m || /\.0+/.test(section)) {
      return next === 0 ? section.replace(/\.0+/, '') : section.replace(/\.0+/, '.' + '0'.repeat(next))
    }
    if (next === 0) return section
    const idx = section.search(/[0#](?!.*[0#])/)
    if (idx < 0) return section
    return section.slice(0, idx + 1) + '.' + '0'.repeat(next) + section.slice(idx + 1)
  })
  return out.join(';')
}
