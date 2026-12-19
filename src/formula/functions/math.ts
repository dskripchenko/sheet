import {
  NA,
  NUM,
  VALUE,
  XError,
  isError,
  isMatrix,
  isRange,
  matrix,
  shape,
  valuesOf,
  type Arg,
  type Ctx,
  type Scalar,
} from '../value'
import { criterion, divide, finite, int, num, numbers, optional, roundTo, type FnTable, type Rounding } from '../fn'
import { DIV0 } from '../value'

function unary(name: string, f: (x: number) => number): [string, FnTable[string]] {
  return [
    name,
    {
      min: 1,
      max: 1,
      eager: (a, ctx) => {
        const x = num(a[0]!, ctx)
        return isError(x) ? x : finite(f(x))
      },
    },
  ]
}

function rounding(mode: Rounding): FnTable[string] {
  return {
    min: 2,
    max: 2,
    eager: (a, ctx) => {
      const x = num(a[0]!, ctx)
      const d = int(a[1]!, ctx)
      if (isError(x)) return x
      if (isError(d)) return d
      return roundTo(x, d, mode)
    },
  }
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b]
  return a
}

/** The cells of two same-shaped arguments, pairwise. */
function pairs(a: Arg, b: Arg, ctx: Ctx): [Scalar, Scalar][] | XError {
  const sa = shape(a)
  const sb = shape(b)
  if (sa.rows !== sb.rows || sa.cols !== sb.cols) return VALUE
  const va = valuesOf(a, ctx)
  const vb = valuesOf(b, ctx)
  return va.map((x, i) => [x, vb[i] ?? null])
}

/** The positions that meet every (range, criterion) pair of the arguments. */
function conditional(args: Arg[], ctx: Ctx): number[] | XError {
  const tests: { values: Scalar[]; test: (v: Scalar) => boolean }[] = []
  let size: { rows: number; cols: number } | undefined
  for (let i = 0; i + 1 < args.length; i += 2) {
    const r = args[i]!
    if (!isRange(r) && !isMatrix(r)) return VALUE
    const s = shape(r)
    if (size && (size.rows !== s.rows || size.cols !== s.cols)) return VALUE
    size = s
    const crit = args[i + 1]!
    const c = isRange(crit) || isMatrix(crit) ? (valuesOf(crit, ctx)[0] ?? null) : crit
    if (isError(c)) return c
    tests.push({ values: valuesOf(r, ctx), test: criterion(c, ctx) })
  }
  const n = tests[0]?.values.length ?? 0
  const rows: number[] = []
  for (let k = 0; k < n; k++) if (tests.every((t) => t.test(t.values[k] ?? null))) rows.push(k)
  return rows
}

function aggregateIf(kind: 'sum' | 'avg' | 'max' | 'min', multi: boolean): FnTable[string] {
  return {
    min: multi ? 3 : 2,
    max: multi ? 255 : 3,
    eager: (a, ctx) => {
      const sumArg = multi ? a[0]! : (a[2] ?? a[0]!)
      const rest = multi ? a.slice(1) : [a[0]!, a[1]!]
      if (rest.length % 2) return VALUE
      const idx = conditional(rest, ctx)
      if (isError(idx)) return idx
      // A sum range of another size is read from its top left corner at the size of the criteria range.
      const sz = shape(rest[0]!)
      const values = isRange(sumArg) ? valuesOf({ ...sumArg, r2: sumArg.r1 + sz.rows - 1, c2: sumArg.c1 + sz.cols - 1 }, ctx) : valuesOf(sumArg, ctx)
      const picked: number[] = []
      for (const k of idx) {
        const v = values[k]
        if (isError(v)) return v
        if (typeof v === 'number') picked.push(v)
      }
      if (kind === 'sum') return picked.reduce((s, x) => s + x, 0)
      if (kind === 'avg') return picked.length ? picked.reduce((s, x) => s + x, 0) / picked.length : DIV0
      if (!picked.length) return 0
      return kind === 'max' ? Math.max(...picked) : Math.min(...picked)
    },
  }
}

function sortedNumbers(args: Arg[], ctx: Ctx): number[] | XError {
  const nums = numbers(args, ctx)
  return isError(nums) ? nums : nums.sort((x, y) => x - y)
}

function percentile(sorted: number[], p: number): number {
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo)
}

function variance(nums: number[], sample: boolean): number | XError {
  const n = nums.length
  if (n < (sample ? 2 : 1)) return DIV0
  const mean = nums.reduce((s, x) => s + x, 0) / n
  return nums.reduce((s, x) => s + (x - mean) ** 2, 0) / (sample ? n - 1 : n)
}

function fact(n: number): number {
  let r = 1
  for (let i = 2; i <= n; i++) r *= i
  return r
}

export const mathFunctions: FnTable = {
  SUM: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : n.reduce((s, x) => s + x, 0)
  } },
  PRODUCT: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : n.length ? n.reduce((s, x) => s * x, 1) : 0
  } },
  SUMSQ: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : n.reduce((s, x) => s + x * x, 0)
  } },
  AVERAGE: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : divide(n.reduce((s, x) => s + x, 0), n.length)
  } },
  MAX: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : n.length ? n.reduce((m, x) => (x > m ? x : m), -Infinity) : 0
  } },
  MIN: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : n.length ? n.reduce((m, x) => (x < m ? x : m), Infinity) : 0
  } },
  MEDIAN: { min: 1, max: 255, eager: (a, ctx) => {
    const n = sortedNumbers(a, ctx)
    if (isError(n)) return n
    if (!n.length) return NUM
    const mid = n.length >> 1
    return n.length % 2 ? n[mid]! : (n[mid - 1]! + n[mid]!) / 2
  } },
  MODE: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    if (isError(n)) return n
    const counts = new Map<number, number>()
    for (const x of n) counts.set(x, (counts.get(x) ?? 0) + 1)
    let best: number | undefined
    let top = 1
    for (const x of n) if ((counts.get(x) ?? 0) > top) {
      top = counts.get(x)!
      best = x
    }
    return best ?? NA
  } },
  COUNT: { min: 1, max: 255, passErrors: true, eager: (a, ctx) => {
    let c = 0
    for (const x of a) {
      if (isRange(x) || isMatrix(x)) valuesOf(x, ctx).forEach((v) => { if (typeof v === 'number') c++ })
      else if (typeof x === 'number' || typeof x === 'boolean') c++
      else if (typeof x === 'string' && !isError(num(x, ctx))) c++
    }
    return c
  } },
  COUNTA: { min: 1, max: 255, passErrors: true, eager: (a, ctx) => {
    let c = 0
    for (const x of a) {
      if (isRange(x) || isMatrix(x)) valuesOf(x, ctx).forEach((v) => { if (v !== null) c++ })
      else c++
    }
    return c
  } },
  COUNTBLANK: { min: 1, max: 1, eager: (a, ctx) => {
    const s = shape(a[0]!)
    return valuesOf(a[0]!, ctx).filter((v) => v === null || v === '').length + (s.rows * s.cols - valuesOf(a[0]!, ctx).length)
  } },
  COUNTIF: { min: 2, max: 2, eager: (a, ctx) => {
    const sel = conditional(a, ctx)
    return isError(sel) ? sel : sel.length
  } },
  COUNTIFS: { min: 2, max: 255, eager: (a, ctx) => {
    if (a.length % 2) return VALUE
    const sel = conditional(a, ctx)
    return isError(sel) ? sel : sel.length
  } },
  SUMIF: aggregateIf('sum', false),
  SUMIFS: aggregateIf('sum', true),
  AVERAGEIF: aggregateIf('avg', false),
  AVERAGEIFS: aggregateIf('avg', true),
  MAXIFS: aggregateIf('max', true),
  MINIFS: aggregateIf('min', true),
  SUMPRODUCT: { min: 1, max: 255, eager: (a, ctx) => {
    const lists: Scalar[][] = []
    const first = shape(a[0]!)
    for (const x of a) {
      const s = shape(x)
      if (s.rows !== first.rows || s.cols !== first.cols) return VALUE
      lists.push(valuesOf(x, ctx))
    }
    let sum = 0
    for (let i = 0; i < lists[0]!.length; i++) {
      let p = 1
      for (const l of lists) {
        const v = l[i]
        if (isError(v)) return v
        p *= typeof v === 'number' ? v : 0
      }
      sum += p
    }
    return sum
  } },
  LARGE: { min: 2, max: 2, eager: (a, ctx) => {
    const n = sortedNumbers([a[0]!], ctx)
    const k = int(a[1]!, ctx)
    if (isError(n)) return n
    if (isError(k)) return k
    return k < 1 || k > n.length ? NUM : n[n.length - k]!
  } },
  SMALL: { min: 2, max: 2, eager: (a, ctx) => {
    const n = sortedNumbers([a[0]!], ctx)
    const k = int(a[1]!, ctx)
    if (isError(n)) return n
    if (isError(k)) return k
    return k < 1 || k > n.length ? NUM : n[k - 1]!
  } },
  RANK: { min: 2, max: 3, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const n = numbers([a[1]!], ctx)
    const order = optional(a, 2, (v) => num(v, ctx), 0)
    if (isError(x)) return x
    if (isError(n)) return n
    if (isError(order)) return order
    if (!n.includes(x)) return NA
    return 1 + n.filter((v) => (order ? v < x : v > x)).length
  } },
  PERCENTILE: { min: 2, max: 2, eager: (a, ctx) => {
    const n = sortedNumbers([a[0]!], ctx)
    const p = num(a[1]!, ctx)
    if (isError(n)) return n
    if (isError(p)) return p
    return !n.length || p < 0 || p > 1 ? NUM : percentile(n, p)
  } },
  QUARTILE: { min: 2, max: 2, eager: (a, ctx) => {
    const n = sortedNumbers([a[0]!], ctx)
    const q = int(a[1]!, ctx)
    if (isError(n)) return n
    if (isError(q)) return q
    return !n.length || q < 0 || q > 4 ? NUM : percentile(n, q / 4)
  } },
  STDEV: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    if (isError(n)) return n
    const v = variance(n, true)
    return isError(v) ? v : Math.sqrt(v)
  } },
  'STDEV.S': { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    if (isError(n)) return n
    const v = variance(n, true)
    return isError(v) ? v : Math.sqrt(v)
  } },
  'STDEV.P': { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    if (isError(n)) return n
    const v = variance(n, false)
    return isError(v) ? v : Math.sqrt(v)
  } },
  VAR: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : variance(n, true)
  } },
  'VAR.S': { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : variance(n, true)
  } },
  'VAR.P': { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    return isError(n) ? n : variance(n, false)
  } },
  CORREL: { min: 2, max: 2, eager: (a, ctx) => {
    const p = pairs(a[0]!, a[1]!, ctx)
    if (isError(p)) return p
    const xs: number[] = []
    const ys: number[] = []
    for (const [x, y] of p) if (typeof x === 'number' && typeof y === 'number') {
      xs.push(x)
      ys.push(y)
    }
    const n = xs.length
    if (n < 2) return DIV0
    const mx = xs.reduce((s, v) => s + v, 0) / n
    const my = ys.reduce((s, v) => s + v, 0) / n
    let sxy = 0
    let sxx = 0
    let syy = 0
    for (let i = 0; i < n; i++) {
      sxy += (xs[i]! - mx) * (ys[i]! - my)
      sxx += (xs[i]! - mx) ** 2
      syy += (ys[i]! - my) ** 2
    }
    return sxx === 0 || syy === 0 ? DIV0 : sxy / Math.sqrt(sxx * syy)
  } },
  SUBTOTAL: { min: 2, max: 255, eager: (a, ctx) => {
    const code = int(a[0]!, ctx)
    if (isError(code)) return code
    const n = numbers(a.slice(1), ctx, false)
    if (isError(n)) return n
    const base = code > 100 ? code - 100 : code
    const sum = n.reduce((s, x) => s + x, 0)
    switch (base) {
      case 1: return divide(sum, n.length)
      case 2: return n.length
      case 3: return a.slice(1).reduce<number>((c, x) => c + valuesOf(x, ctx).filter((v) => v !== null).length, 0)
      case 4: return n.length ? Math.max(...n) : 0
      case 5: return n.length ? Math.min(...n) : 0
      case 6: return n.reduce((s, x) => s * x, 1)
      case 7: { const v = variance(n, true); return isError(v) ? v : Math.sqrt(v) }
      case 8: { const v = variance(n, false); return isError(v) ? v : Math.sqrt(v) }
      case 9: return sum
      case 10: return variance(n, true)
      case 11: return variance(n, false)
      default: return VALUE
    }
  } },
  ABS: unary('ABS', Math.abs)[1],
  SQRT: { min: 1, max: 1, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    return isError(x) ? x : x < 0 ? NUM : Math.sqrt(x)
  } },
  EXP: unary('EXP', Math.exp)[1],
  LN: { min: 1, max: 1, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    return isError(x) ? x : x <= 0 ? NUM : Math.log(x)
  } },
  LOG10: { min: 1, max: 1, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    return isError(x) ? x : x <= 0 ? NUM : Math.log10(x)
  } },
  LOG: { min: 1, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const base = optional(a, 1, (v) => num(v, ctx), 10)
    if (isError(x)) return x
    if (isError(base)) return base
    if (x <= 0 || base <= 0 || base === 1) return NUM
    return Math.log(x) / Math.log(base)
  } },
  SIN: unary('SIN', Math.sin)[1],
  COS: unary('COS', Math.cos)[1],
  TAN: unary('TAN', Math.tan)[1],
  ASIN: unary('ASIN', Math.asin)[1],
  ACOS: unary('ACOS', Math.acos)[1],
  ATAN: unary('ATAN', Math.atan)[1],
  DEGREES: unary('DEGREES', (x) => (x * 180) / Math.PI)[1],
  RADIANS: unary('RADIANS', (x) => (x * Math.PI) / 180)[1],
  ATAN2: { min: 2, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const y = num(a[1]!, ctx)
    if (isError(x)) return x
    if (isError(y)) return y
    return x === 0 && y === 0 ? DIV0 : Math.atan2(y, x)
  } },
  PI: { min: 0, max: 0, eager: () => Math.PI },
  SIGN: unary('SIGN', Math.sign)[1],
  INT: unary('INT', Math.floor)[1],
  TRUNC: { min: 1, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const d = optional(a, 1, (v) => int(v, ctx), 0)
    if (isError(x)) return x
    if (isError(d)) return d
    return roundTo(x, d, 'down')
  } },
  ROUND: rounding('nearest'),
  ROUNDUP: rounding('up'),
  ROUNDDOWN: rounding('down'),
  MROUND: { min: 2, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const m = num(a[1]!, ctx)
    if (isError(x)) return x
    if (isError(m)) return m
    if (m === 0) return 0
    if (x * m < 0) return NUM
    return Math.round(x / m) * m
  } },
  CEILING: { min: 1, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const s = optional(a, 1, (v) => num(v, ctx), 1)
    if (isError(x)) return x
    if (isError(s)) return s
    if (s === 0) return 0
    if (x > 0 && s < 0) return NUM
    return Math.ceil(x / s) * s
  } },
  FLOOR: { min: 1, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const s = optional(a, 1, (v) => num(v, ctx), 1)
    if (isError(x)) return x
    if (isError(s)) return s
    if (s === 0) return DIV0
    if (x > 0 && s < 0) return NUM
    return Math.floor(x / s) * s
  } },
  EVEN: { min: 1, max: 1, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    return isError(x) ? x : Math.sign(x) * 2 * Math.ceil(Math.abs(x) / 2)
  } },
  ODD: { min: 1, max: 1, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    if (isError(x)) return x
    const r = Math.ceil(Math.abs(x))
    return Math.sign(x) * (r % 2 ? r : r + 1) || 1
  } },
  MOD: { min: 2, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const d = num(a[1]!, ctx)
    if (isError(x)) return x
    if (isError(d)) return d
    return d === 0 ? DIV0 : x - d * Math.floor(x / d)
  } },
  QUOTIENT: { min: 2, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const d = num(a[1]!, ctx)
    if (isError(x)) return x
    if (isError(d)) return d
    return d === 0 ? DIV0 : Math.trunc(x / d)
  } },
  POWER: { min: 2, max: 2, eager: (a, ctx) => {
    const x = num(a[0]!, ctx)
    const y = num(a[1]!, ctx)
    if (isError(x)) return x
    if (isError(y)) return y
    if (x === 0 && y === 0) return NUM
    if (x === 0 && y < 0) return DIV0
    return finite(Math.pow(x, y))
  } },
  FACT: { min: 1, max: 1, eager: (a, ctx) => {
    const x = int(a[0]!, ctx)
    return isError(x) ? x : x < 0 || x > 170 ? NUM : fact(x)
  } },
  GCD: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    if (isError(n)) return n
    if (n.some((x) => x < 0)) return NUM
    return n.map(Math.trunc).reduce(gcd, 0)
  } },
  LCM: { min: 1, max: 255, eager: (a, ctx) => {
    const n = numbers(a, ctx)
    if (isError(n)) return n
    if (n.some((x) => x < 0)) return NUM
    return n.map(Math.trunc).reduce((l, x) => (l === 0 || x === 0 ? 0 : (l / gcd(l, x)) * x), 1)
  } },
  RAND: { min: 0, max: 0, volatile: true, eager: (_a, ctx) => ctx.random() },
  RANDBETWEEN: { min: 2, max: 2, volatile: true, eager: (a, ctx) => {
    const lo = num(a[0]!, ctx)
    const hi = num(a[1]!, ctx)
    if (isError(lo)) return lo
    if (isError(hi)) return hi
    const l = Math.ceil(lo)
    const h = Math.floor(hi)
    return l > h ? NUM : l + Math.floor(ctx.random() * (h - l + 1))
  } },
  TRANSPOSE: { min: 1, max: 1, eager: (a, ctx) => {
    const s = shape(a[0]!)
    const v = valuesOf(a[0]!, ctx)
    const out: Scalar[] = []
    for (let c = 0; c < s.cols; c++) for (let r = 0; r < s.rows; r++) out.push(v[r * s.cols + c] ?? null)
    return matrix(s.cols, s.rows, out)
  } },
}
