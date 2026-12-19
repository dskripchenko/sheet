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
