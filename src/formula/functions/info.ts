import { NA, isError, isMatrix, isRange, scalarOf, toNumber, type Arg, type Ctx, type Scalar } from '../value'
import type { FnTable } from '../fn'

function first(a: Arg, ctx: Ctx): Scalar {
  return isRange(a) || isMatrix(a) ? scalarOf(a, ctx) : a
}

function test(f: (v: Scalar) => boolean): FnTable[string] {
  return { min: 1, max: 1, passErrors: true, eager: (a, ctx) => f(first(a[0]!, ctx)) }
}

export const infoFunctions: FnTable = {
  ISNUMBER: test((v) => typeof v === 'number'),
  ISTEXT: test((v) => typeof v === 'string'),
  ISNONTEXT: test((v) => typeof v !== 'string'),
  ISLOGICAL: test((v) => typeof v === 'boolean'),
  ISBLANK: test((v) => v === null),
  ISERROR: test((v) => isError(v)),
  ISERR: test((v) => isError(v) && v.code !== '#N/A'),
  ISNA: test((v) => isError(v) && v.code === '#N/A'),
  ISEVEN: { min: 1, max: 1, eager: (a, ctx) => {
    const n = toNumber(first(a[0]!, ctx), ctx.date1904)
    return isError(n) ? n : Math.trunc(Math.abs(n)) % 2 === 0
  } },
  ISODD: { min: 1, max: 1, eager: (a, ctx) => {
    const n = toNumber(first(a[0]!, ctx), ctx.date1904)
    return isError(n) ? n : Math.trunc(Math.abs(n)) % 2 === 1
  } },
  NA: { min: 0, max: 0, eager: () => NA },
  ISREF: { min: 1, max: 1, passErrors: true, eager: (a) => isRange(a[0]!) },
}
