import type { CellScalar } from './workbook'

const DAYS = [
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
]
const MONTHS = [
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
]
const LISTS = [...DAYS, ...MONTHS]

function matchCase(sample: string, word: string): string {
  if (sample === sample.toUpperCase()) return word.toUpperCase()
  if (sample === sample.toLowerCase()) return word.toLowerCase()
  return word
}

function listIndex(text: string): { list: string[]; at: number } | undefined {
  for (const list of LISTS) {
    const at = list.findIndex((w) => w.toLowerCase() === text.toLowerCase())
    if (at >= 0) return { list, at }
  }
  return undefined
}

/**
 * Continues a run of values the way dragging the fill handle does: numbers
 * follow their linear trend, names of days and months go on around the list,
 * text that ends in a number counts up, and anything else repeats.
 * Returns the `count` values that come after `seed`, or `undefined` when the
 * seed is not a series and should simply repeat.
 */
export function continueSeries(seed: readonly CellScalar[], count: number, backwards = false): CellScalar[] | undefined {
  const n = seed.length
  if (n === 0) return undefined
  if (seed.every((v) => typeof v === 'number')) {
    if (n === 1) return undefined
    const xs = seed as number[]
    let sx = 0
    let sy = 0
    let sxy = 0
    let sxx = 0
    xs.forEach((y, i) => {
      sx += i
      sy += y
      sxy += i * y
      sxx += i * i
    })
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx)
    const icpt = (sy - slope * sx) / n
    const out: number[] = []
    for (let k = 1; k <= count; k++) {
      const i = backwards ? -k : n - 1 + k
      out.push(round(icpt + slope * i))
    }
    return out
  }
  if (seed.every((v) => typeof v === 'string')) {
    const words = seed as string[]
    const found = words.map(listIndex)
    if (found.every((f) => f !== undefined)) {
      const first = found[0]!
      if (found.every((f) => f!.list === first.list)) {
        const len = first.list.length
        const step = n > 1 ? found[1]!.at - found[0]!.at || 1 : 1
        const out: string[] = []
        for (let k = 1; k <= count; k++) {
          const i = backwards ? first.at - k * step : found[n - 1]!.at + k * step
          out.push(matchCase(words[0]!, first.list[((i % len) + len) % len]!))
        }
        return out
      }
    }
    const tail = words.map((w) => /^(.*?)(-?\d+)$/.exec(w))
    if (tail.every((m) => m !== null) && tail.every((m) => m![1] === tail[0]![1])) {
      const nums = tail.map((m) => Number(m![2]))
      const step = n > 1 ? nums[1]! - nums[0]! : 1
      const width = tail[n - 1]![2]!.replace('-', '').length
      const pad = tail[n - 1]![2]!.startsWith('0') ? width : 0
      const out: string[] = []
      for (let k = 1; k <= count; k++) {
        const v = backwards ? nums[0]! - k * step : nums[n - 1]! + k * step
        out.push(tail[0]![1]! + (pad ? String(Math.abs(v)).padStart(pad, '0') : String(v)))
      }
      return out
    }
  }
  return undefined
}

function round(x: number): number {
  return Math.round(x * 1e10) / 1e10
}
