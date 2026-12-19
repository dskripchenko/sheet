import { DIV0, NUM, isError, type Arg, type Ctx, type XError } from '../value'
import { numbers, num, optional, type FnTable } from '../fn'

function pmt(rate: number, nper: number, pv: number, fv: number, type: number): number {
  if (rate === 0) return -(pv + fv) / nper
  const f = Math.pow(1 + rate, nper)
  return -(rate * (pv * f + fv)) / ((1 + rate * type) * (f - 1))
}

function fv(rate: number, nper: number, pmtv: number, pv: number, type: number): number {
  if (rate === 0) return -(pv + pmtv * nper)
  const f = Math.pow(1 + rate, nper)
  return -(pv * f + pmtv * (1 + rate * type) * ((f - 1) / rate))
}

function args(a: Arg[], ctx: Ctx, count: number): number[] | XError {
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const x = optional(a, i, (v) => num(v, ctx), 0)
    if (isError(x)) return x
    out.push(x)
  }
  return out
}

function npv(rate: number, flows: number[]): number {
  return flows.reduce((s, c, i) => s + c / Math.pow(1 + rate, i + 1), 0)
}

export const financialFunctions: FnTable = {
  PMT: { min: 3, max: 5, eager: (a, ctx) => {
    const v = args(a, ctx, 5)
    if (isError(v)) return v
    const [rate, nper, pv, f, type] = v as [number, number, number, number, number]
    return nper === 0 ? NUM : pmt(rate, nper, pv, f, type ? 1 : 0)
  } },
  FV: { min: 3, max: 5, eager: (a, ctx) => {
    const v = args(a, ctx, 5)
    if (isError(v)) return v
    const [rate, nper, p, pv, type] = v as [number, number, number, number, number]
    return fv(rate, nper, p, pv, type ? 1 : 0)
  } },
  PV: { min: 3, max: 5, eager: (a, ctx) => {
    const v = args(a, ctx, 5)
    if (isError(v)) return v
    const [rate, nper, p, f, type] = v as [number, number, number, number, number]
    if (rate === 0) return -(f + p * nper)
    const g = Math.pow(1 + rate, nper)
    return -(f + p * (1 + rate * (type ? 1 : 0)) * ((g - 1) / rate)) / g
  } },
  NPER: { min: 3, max: 5, eager: (a, ctx) => {
    const v = args(a, ctx, 5)
    if (isError(v)) return v
    const [rate, p, pv, f, type] = v as [number, number, number, number, number]
    const t = type ? 1 : 0
    if (rate === 0) return p === 0 ? NUM : -(pv + f) / p
    const num1 = p * (1 + rate * t) - f * rate
    const den = pv * rate + p * (1 + rate * t)
    if (den === 0 || num1 / den <= 0) return NUM
    return Math.log(num1 / den) / Math.log(1 + rate)
  } },
  NPV: { min: 2, max: 255, eager: (a, ctx) => {
    const rate = num(a[0]!, ctx)
    const flows = numbers(a.slice(1), ctx)
    if (isError(rate)) return rate
    if (isError(flows)) return flows
    return rate === -1 ? DIV0 : npv(rate, flows)
  } },
  IRR: { min: 1, max: 2, eager: (a, ctx) => {
    const flows = numbers([a[0]!], ctx)
    const guess = optional(a, 1, (v) => num(v, ctx), 0.1)
    if (isError(flows)) return flows
    if (isError(guess)) return guess
    if (!flows.some((x) => x > 0) || !flows.some((x) => x < 0)) return NUM
    let r = guess
    for (let i = 0; i < 100; i++) {
      let f = 0
      let d = 0
      flows.forEach((c, t) => {
        f += c / Math.pow(1 + r, t)
        d -= (t * c) / Math.pow(1 + r, t + 1)
      })
      if (d === 0) return NUM
      const next = r - f / d
      if (!Number.isFinite(next) || next <= -1) return NUM
      if (Math.abs(next - r) < 1e-10) return next
      r = next
    }
    return NUM
  } },
}
