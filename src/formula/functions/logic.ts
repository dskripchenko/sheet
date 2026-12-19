import { NA, NUM, VALUE, XError, compare, eachFilled, isError, isMatrix, isRange, scalarOf, type Arg, type Ctx, type Scalar } from '../value'
import { bool, type FnTable } from '../fn'

function truthValues(args: Arg[], ctx: Ctx): boolean[] | XError {
  const out: boolean[] = []
  for (const a of args) {
    if (isRange(a) || isMatrix(a)) {
      let err: XError | undefined
      eachFilled(a, ctx, (v) => {
        if (err) return
        if (isError(v)) err = v
        else if (typeof v === 'boolean') out.push(v)
        else if (typeof v === 'number') out.push(v !== 0)
      })
      if (err) return err
    } else {
      const b = bool(a, ctx)
      if (isError(b)) return b
      out.push(b)
    }
  }
  return out
}

export const logicFunctions: FnTable = {
  IF: { min: 2, max: 3, lazy: (nodes, ctx, ev) => {
    const c = scalarOf(ev(nodes[0]!), ctx)
    if (isError(c)) return c
    const t = bool(c, ctx)
    if (isError(t)) return t
    if (t) return ev(nodes[1]!)
    return nodes[2] ? ev(nodes[2]) : false
  } },
  IFS: { min: 2, max: 254, lazy: (nodes, ctx, ev) => {
    if (nodes.length % 2) return NA
    for (let i = 0; i < nodes.length; i += 2) {
      const c = scalarOf(ev(nodes[i]!), ctx)
      if (isError(c)) return c
      const t = bool(c, ctx)
      if (isError(t)) return t
      if (t) return ev(nodes[i + 1]!)
    }
    return NA
  } },
  IFERROR: { min: 2, max: 2, lazy: (nodes, ctx, ev) => {
    const v = ev(nodes[0]!)
    const s = scalarOf(v, ctx)
    return isError(s) ? ev(nodes[1]!) : v
  } },
  IFNA: { min: 2, max: 2, lazy: (nodes, ctx, ev) => {
    const v = ev(nodes[0]!)
    const s = scalarOf(v, ctx)
    return isError(s) && s.code === '#N/A' ? ev(nodes[1]!) : v
  } },
  AND: { min: 1, max: 255, eager: (a, ctx) => {
    const t = truthValues(a, ctx)
    return isError(t) ? t : t.length ? t.every(Boolean) : VALUE
  } },
  OR: { min: 1, max: 255, eager: (a, ctx) => {
    const t = truthValues(a, ctx)
    return isError(t) ? t : t.length ? t.some(Boolean) : VALUE
  } },
  XOR: { min: 1, max: 255, eager: (a, ctx) => {
    const t = truthValues(a, ctx)
    return isError(t) ? t : t.length ? t.filter(Boolean).length % 2 === 1 : VALUE
  } },
  NOT: { min: 1, max: 1, eager: (a, ctx) => {
    const t = bool(a[0]!, ctx)
    return isError(t) ? t : !t
  } },
  TRUE: { min: 0, max: 0, eager: () => true },
  FALSE: { min: 0, max: 0, eager: () => false },
  SWITCH: { min: 3, max: 254, lazy: (nodes, ctx, ev) => {
    const target = scalarOf(ev(nodes[0]!), ctx)
    if (isError(target)) return target
    const hasDefault = nodes.length % 2 === 0
    const end = hasDefault ? nodes.length - 1 : nodes.length
    for (let i = 1; i + 1 <= end; i += 2) {
      const v: Scalar = scalarOf(ev(nodes[i]!), ctx)
      if (isError(v)) return v
      if (compare(target, v) === 0) return ev(nodes[i + 1]!)
    }
    return hasDefault ? ev(nodes[nodes.length - 1]!) : NA
  } },
  CHOOSE: { min: 2, max: 255, lazy: (nodes, ctx, ev) => {
    const i = scalarOf(ev(nodes[0]!), ctx)
    if (isError(i)) return i
    if (typeof i !== 'number' && typeof i !== 'boolean' && typeof i !== 'string') return VALUE
    const n = Math.trunc(typeof i === 'number' ? i : Number(i))
    if (!Number.isFinite(n) || n < 1 || n >= nodes.length) return typeof i === 'string' && Number.isNaN(Number(i)) ? VALUE : NUM
    return ev(nodes[n]!)
  } },
}
