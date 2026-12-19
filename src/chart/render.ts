import type { ChartData } from '../model/chart'
import type { ChartJSON } from '../model/types'

/** The colours series take in turn when they have none of their own. */
export const PALETTE: readonly string[] = ['4E79A7', 'F28E2B', 'E15759', '76B7B2', '59A14F', 'EDC948', 'B07AA1', 'FF9DA7', '9C755F', 'BAB0AC']

const FONT = 'font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif"'

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'))
}

const n = (v: number): string => String(Math.round(v * 100) / 100)

function shorten(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s
}

/** Round tick values covering [min, max] with about `count` steps. */
export function niceTicks(min: number, max: number, count = 5): { min: number; max: number; step: number; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, step: 0.2, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1] }
  if (min === max) {
    if (min === 0) max = 1
    else if (min > 0) min = 0
    else max = 0
  }
  const rough = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(rough))
  const f = rough / mag
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag
  const lo = Math.floor(min / step + 1e-9) * step
  const hi = Math.ceil(max / step - 1e-9) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2 && ticks.length < 100; v += step) ticks.push(Math.round(v / step) * step)
  return { min: lo, max: hi, step, ticks }
}

export function tickLabel(v: number): string {
  const a = Math.abs(v)
  if (a >= 1e9) return Number((v / 1e9).toPrecision(4)) + 'B'
  if (a >= 1e6) return Number((v / 1e6).toPrecision(4)) + 'M'
  if (a >= 1e4) return Number((v / 1e3).toPrecision(4)) + 'k'
  return String(Number(v.toPrecision(6)))
}

function curve(points: [number, number][]): string {
  if (points.length < 3) return points.map(([x, y], i) => (i ? 'L' : 'M') + n(x) + ' ' + n(y)).join('')
  let d = 'M' + n(points[0]![0]) + ' ' + n(points[0]![1])
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]!
    const p1 = points[i]!
    const p2 = points[i + 1]!
    const p3 = points[i + 2] ?? p2
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`
  }
  return d
}

export interface RenderOptions {
  /** Overrides the chart's own size. */
  width?: number
  height?: number
}

/**
 * Draws a chart as SVG. Text and lines use `currentColor`, so the chart
 * follows the colour of the element it sits in; series use their own colours.
 * Every piece of text from the workbook is escaped.
 */
export function renderChart(chart: ChartJSON, data: ChartData, options: RenderOptions = {}): string {
  const W = options.width ?? chart.w
  const H = options.height ?? chart.h
  const out: string[] = []
  const text = (x: number, y: number, s: string, opts: { anchor?: string; size?: number; weight?: string; opacity?: number; rotate?: number } = {}): void => {
    const rot = opts.rotate ? ` transform="rotate(${opts.rotate} ${n(x)} ${n(y)})"` : ''
    out.push(`<text x="${n(x)}" y="${n(y)}" fill="currentColor" ${FONT} font-size="${opts.size ?? 11}"${opts.weight ? ` font-weight="${opts.weight}"` : ''}${opts.opacity ? ` fill-opacity="${opts.opacity}"` : ''} text-anchor="${opts.anchor ?? 'start'}"${rot}>${escapeXml(s)}</text>`)
  }
  const color = (i: number, own?: string): string => '#' + (own ?? PALETTE[i % PALETTE.length]!)
  const pie = chart.type === 'pie' || chart.type === 'doughnut'
  const scatter = chart.type === 'scatter'
  const horizontal = chart.type === 'bar'

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escapeXml(chart.title ?? 'Chart')}">`)

  const series = pie ? data.series.slice(0, 1) : data.series
  const hasData = series.some((s) => s.values.some((v) => v !== null))
  let top = 8
  let left = 8
  let right = W - 8
  let bottom = H - 8
  if (chart.title) {
    text(W / 2, 22, shorten(chart.title, Math.floor(W / 7)), { anchor: 'middle', size: 14, weight: '600' })
    top = 34
  }

  // Legend
  const legendItems = pie ? data.categories.map((c, i) => ({ label: c, color: color(i) })) : series.map((s, i) => ({ label: s.name, color: color(i, s.color) }))
  const placement = chart.legend ?? 'right'
  if (placement !== 'none' && legendItems.length > (pie ? 0 : 1)) {
    const labelW = Math.min(150, Math.max(...legendItems.map((l) => l.label.length)) * 6.2 + 8)
    if (placement === 'right') {
      const x0 = right - labelW - 18
      legendItems.slice(0, Math.max(1, Math.floor((bottom - top) / 18))).forEach((l, i) => {
        out.push(`<rect x="${n(x0)}" y="${n(top + i * 18 + 3)}" width="10" height="10" rx="2" fill="${l.color}"/>`)
        text(x0 + 16, top + i * 18 + 12, shorten(l.label, 22))
      })
      right = x0 - 10
    } else {
      const y = placement === 'top' ? top + 12 : bottom - 4
      const items = legendItems.slice(0, 12)
      const total = items.reduce((a, l) => a + Math.min(150, l.label.length * 6.2 + 8) + 24, 0)
      let x = Math.max(left, (W - total) / 2)
      for (const l of items) {
        out.push(`<rect x="${n(x)}" y="${n(y - 9)}" width="10" height="10" rx="2" fill="${l.color}"/>`)
        text(x + 15, y, shorten(l.label, 22))
        x += Math.min(150, l.label.length * 6.2 + 8) + 24
      }
      if (placement === 'top') top += 22
      else bottom -= 22
    }
  }

  if (!hasData) {
    text((left + right) / 2, (top + bottom) / 2, 'No data', { anchor: 'middle', opacity: 0.6 })
    out.push('</svg>')
    return out.join('')
  }

  if (pie) {
    const s = series[0]!
    const values = s.values.map((v) => (v !== null && v > 0 ? v : 0))
    const total = values.reduce((a, b) => a + b, 0)
    const cx = (left + right) / 2
    const cy = (top + bottom) / 2
    const r = Math.max(10, Math.min(right - left, bottom - top) / 2 - 14)
    const inner = chart.type === 'doughnut' ? r * 0.55 : 0
    if (total === 0) {
      text(cx, cy, 'No data', { anchor: 'middle', opacity: 0.6 })
    } else {
      let a0 = -Math.PI / 2
      values.forEach((v, i) => {
        if (v === 0) return
        const share = v / total
        const a1 = a0 + share * Math.PI * 2
        const label = `${data.categories[i] ?? i + 1}: ${tickLabel(v)} (${Math.round(share * 1000) / 10}%)`
        const p = (rad: number, a: number): string => `${n(cx + rad * Math.cos(a))} ${n(cy + rad * Math.sin(a))}`
        let d: string
        if (share > 0.9999) d = inner ? `M${p(r, 0)}A${n(r)} ${n(r)} 0 1 1 ${p(r, Math.PI)}A${n(r)} ${n(r)} 0 1 1 ${p(r, 0)}M${p(inner, 0)}A${n(inner)} ${n(inner)} 0 1 0 ${p(inner, Math.PI)}A${n(inner)} ${n(inner)} 0 1 0 ${p(inner, 0)}Z` : `M${p(r, 0)}A${n(r)} ${n(r)} 0 1 1 ${p(r, Math.PI)}A${n(r)} ${n(r)} 0 1 1 ${p(r, 0)}Z`
        else {
          const large = a1 - a0 > Math.PI ? 1 : 0
          d = inner ? `M${p(r, a0)}A${n(r)} ${n(r)} 0 ${large} 1 ${p(r, a1)}L${p(inner, a1)}A${n(inner)} ${n(inner)} 0 ${large} 0 ${p(inner, a0)}Z` : `M${n(cx)} ${n(cy)}L${p(r, a0)}A${n(r)} ${n(r)} 0 ${large} 1 ${p(r, a1)}Z`
        }
        out.push(`<path d="${d}" fill="${color(i)}" stroke="var(--dsk-sh-bg, #fff)" stroke-width="1.5" fill-rule="evenodd"><title>${escapeXml(label)}</title></path>`)
        if (share >= 0.05) {
          const mid = (a0 + a1) / 2
          const lr = inner ? (r + inner) / 2 : r * 0.65
          out.push(`<text x="${n(cx + lr * Math.cos(mid))}" y="${n(cy + lr * Math.sin(mid) + 4)}" fill="#fff" ${FONT} font-size="11" font-weight="600" text-anchor="middle" pointer-events="none">${Math.round(share * 100)}%</text>`)
        }
        a0 = a1
      })
    }
    out.push('</svg>')
    return out.join('')
  }

  // Axes
  const count = data.categories.length
  const stacked = chart.stacked === true && (chart.type === 'column' || chart.type === 'bar' || chart.type === 'area')
  let vMin = Infinity
  let vMax = -Infinity
  if (stacked) {
    for (let i = 0; i < count; i++) {
      let pos = 0
      let neg = 0
      for (const s of series) {
        const v = s.values[i] ?? 0
        if (v >= 0) pos += v
        else neg += v
      }
      vMin = Math.min(vMin, neg, 0)
      vMax = Math.max(vMax, pos, 0)
    }
  } else {
    for (const s of series) for (const v of s.values) if (v !== null) {
      vMin = Math.min(vMin, v)
      vMax = Math.max(vMax, v)
    }
    if (chart.type === 'column' || chart.type === 'bar' || chart.type === 'area') {
      vMin = Math.min(vMin, 0)
      vMax = Math.max(vMax, 0)
    }
  }
  const vAxis = niceTicks(vMin, vMax, Math.max(3, Math.min(8, Math.floor((horizontal ? right - left : bottom - top) / 50))))
  let xAxis: ReturnType<typeof niceTicks> | undefined
  if (scatter) {
    const xs = data.xs.filter((x): x is number => x !== null)
    xAxis = niceTicks(Math.min(...xs), Math.max(...xs), 6)
  }

  const yLabelW = horizontal ? Math.min(110, Math.max(...data.categories.map((c) => Math.min(c.length, 16))) * 6 + 10) : Math.max(...vAxis.ticks.map((t) => tickLabel(t).length)) * 6.4 + 10
  if (chart.yTitle) left += 16
  left += yLabelW
  if (chart.xTitle) bottom -= 16
  const xLabelH = horizontal ? 18 : 22
  bottom -= xLabelH
  right -= 6
  top += 6
  const pw = Math.max(20, right - left)
  const ph = Math.max(20, bottom - top)

  if (chart.yTitle) text(14, (top + bottom) / 2, shorten(chart.yTitle, 30), { anchor: 'middle', rotate: -90 })
  if (chart.xTitle) text((left + right) / 2, H - 10, shorten(chart.xTitle, 40), { anchor: 'middle' })

  const vPos = (v: number): number => (horizontal ? left + ((v - vAxis.min) / (vAxis.max - vAxis.min)) * pw : bottom - ((v - vAxis.min) / (vAxis.max - vAxis.min)) * ph)

  // Grid and value axis
  for (const t of vAxis.ticks) {
    const p = vPos(t)
    if (horizontal) out.push(`<line x1="${n(p)}" y1="${n(top)}" x2="${n(p)}" y2="${n(bottom)}" stroke="currentColor" stroke-opacity="${t === 0 ? 0.45 : 0.12}"/>`)
    else out.push(`<line x1="${n(left)}" y1="${n(p)}" x2="${n(right)}" y2="${n(p)}" stroke="currentColor" stroke-opacity="${t === 0 ? 0.45 : 0.12}"/>`)
    if (horizontal) text(p, bottom + 14, tickLabel(t), { anchor: 'middle', opacity: 0.75 })
    else text(left - 6, p + 4, tickLabel(t), { anchor: 'end', opacity: 0.75 })
  }

  if (scatter && xAxis) {
    const xp = (v: number): number => left + ((v - xAxis!.min) / (xAxis!.max - xAxis!.min)) * pw
    for (const t of xAxis.ticks) {
      out.push(`<line x1="${n(xp(t))}" y1="${n(top)}" x2="${n(xp(t))}" y2="${n(bottom)}" stroke="currentColor" stroke-opacity="0.08"/>`)
      text(xp(t), bottom + 15, tickLabel(t), { anchor: 'middle', opacity: 0.75 })
    }
    series.forEach((s, si) => {
      const c = color(si, s.color)
      s.values.forEach((v, i) => {
        const x = data.xs[i]
        if (v === null || x === null || x === undefined) return
        out.push(`<circle cx="${n(xp(x))}" cy="${n(vPos(v))}" r="4" fill="${c}" fill-opacity="0.85"><title>${escapeXml(`${s.name}: (${tickLabel(x)}, ${tickLabel(v)})`)}</title></circle>`)
      })
    })
    out.push('</svg>')
    return out.join('')
  }

  // Category axis
  const band = (horizontal ? ph : pw) / Math.max(1, count)
  const labelWidth = Math.max(...data.categories.map((c) => Math.min(c.length, 14)), 1) * 6.2
  const every = horizontal ? Math.max(1, Math.ceil(14 / band)) : Math.max(1, Math.ceil((labelWidth + 6) / band))
  data.categories.forEach((c, i) => {
    const mid = (i + 0.5) * band
    if (i % every !== 0) return
    if (horizontal) text(left - 6, top + mid + 4, shorten(c, 16), { anchor: 'end', opacity: 0.75 })
    else text(left + mid, bottom + 15, shorten(c, 14), { anchor: 'middle', opacity: 0.75 })
  })
  if (horizontal) out.push(`<line x1="${n(left)}" y1="${n(top)}" x2="${n(left)}" y2="${n(bottom)}" stroke="currentColor" stroke-opacity="0.45"/>`)
  else out.push(`<line x1="${n(left)}" y1="${n(bottom)}" x2="${n(right)}" y2="${n(bottom)}" stroke="currentColor" stroke-opacity="0.45"/>`)

  const label = (si: number, i: number, v: number): string => `${series[si]!.name}, ${data.categories[i] ?? i + 1}: ${tickLabel(v)}`

  if (chart.type === 'column' || chart.type === 'bar') {
    const groups = stacked ? 1 : series.length
    const gap = band * 0.2
    const bw = Math.max(1, (band - gap) / groups)
    const pos = new Array<number>(count).fill(0)
    const neg = new Array<number>(count).fill(0)
    series.forEach((s, si) => {
      const c = color(si, s.color)
      s.values.forEach((v, i) => {
        if (v === null) return
        let from = 0
        let to = v
        if (stacked) {
          const run = v >= 0 ? pos : neg
          from = run[i]!
          run[i] = from + v
          to = run[i]!
        }
        const a = vPos(from)
        const b = vPos(to)
        const lo = Math.min(a, b)
        const len = Math.max(Math.abs(a - b), v === 0 ? 0 : 1)
        const off = (stacked ? 0 : si * bw) + gap / 2
        if (horizontal) out.push(`<rect x="${n(lo)}" y="${n(top + i * band + off)}" width="${n(len)}" height="${n(bw)}" fill="${c}"><title>${escapeXml(label(si, i, v))}</title></rect>`)
        else out.push(`<rect x="${n(left + i * band + off)}" y="${n(lo)}" width="${n(bw)}" height="${n(len)}" fill="${c}"><title>${escapeXml(label(si, i, v))}</title></rect>`)
      })
    })
  } else {
    const cum = new Array<number>(count).fill(0)
    series.forEach((s, si) => {
      const c = color(si, s.color)
      const pts: [number, number][] = []
      const tops: [number, number][] = []
      const bases: [number, number][] = []
      s.values.forEach((v, i) => {
        if (v === null) return
        const x = left + (i + 0.5) * band
        const from = stacked ? cum[i]! : 0
        if (stacked) cum[i] = from + v
        pts.push([x, vPos(stacked ? cum[i]! : v)])
        tops.push([x, vPos(stacked ? cum[i]! : v)])
        bases.push([x, vPos(from)])
      })
      if (pts.length === 0) return
      if (chart.type === 'area') {
        const line = chart.smooth ? curve(tops) : tops.map(([x, y], i) => (i ? 'L' : 'M') + n(x) + ' ' + n(y)).join('')
        const back = [...bases].reverse().map(([x, y]) => 'L' + n(x) + ' ' + n(y)).join('')
        out.push(`<path d="${line}${back}Z" fill="${c}" fill-opacity="0.45" stroke="none"/>`)
        out.push(`<path d="${line}" fill="none" stroke="${c}" stroke-width="2"/>`)
      } else {
        out.push(`<path d="${chart.smooth ? curve(pts) : pts.map(([x, y], i) => (i ? 'L' : 'M') + n(x) + ' ' + n(y)).join('')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`)
        s.values.forEach((v, i) => {
          if (v === null) return
          out.push(`<circle cx="${n(left + (i + 0.5) * band)}" cy="${n(vPos(v))}" r="3.5" fill="${c}"><title>${escapeXml(label(si, i, v))}</title></circle>`)
        })
      }
    })
  }
  out.push('</svg>')
  return out.join('')
}
