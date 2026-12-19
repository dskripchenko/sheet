import { invert, type Delta } from '../model/delta'
import { Session } from '../model/session'
import { SheetError } from '../model/types'
import type { Sheet } from '../model/workbook'
import type { Batch, Call } from './types'

/**
 * The editing methods of {@link Session} that travel as calls. Anything not
 * listed here is refused, so a batch cannot reach other methods.
 */
export const EDIT_METHODS: ReadonlySet<string> = new Set([
  'setInput',
  'setValues',
  'clear',
  'styleRange',
  'setBorders',
  'merge',
  'unmerge',
  'setColWidth',
  'setRowHeight',
  'setHidden',
  'setFreeze',
  'setFilter',
  'insert',
  'remove',
  'setConditionalFormats',
  'setValidations',
  'setLink',
  'addChart',
  'updateChart',
  'removeChart',
  'sort',
  'fill',
  'paste',
  'addSheet',
  'removeSheet',
  'renameSheet',
  'moveSheet',
  'setSheetProp',
  'setNames',
])

const MAX_DEPTH = 12
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])

/** Arguments as JSON: a sheet becomes its name. */
export function encodeArg(v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) throw new SheetError('An argument is nested too deeply')
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map((x) => encodeArg(x, depth + 1))
  if (typeof (v as Sheet).name === 'string' && (v as Sheet).cells instanceof Map) return { $sheet: (v as Sheet).name }
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = encodeArg(x, depth + 1)
  return out
}

export function decodeArg(session: Session, v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) throw new SheetError('An argument is nested too deeply')
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map((x) => decodeArg(session, x, depth + 1))
  const o = v as Record<string, unknown>
  const keys = Object.keys(o)
  if (keys.length === 1 && keys[0] === '$sheet') {
    const sheet = session.workbook.sheet(String(o.$sheet))
    if (!sheet) throw new SheetError('No sheet named ' + String(o.$sheet))
    return sheet
  }
  const out: Record<string, unknown> = {}
  for (const k of keys) if (!FORBIDDEN.has(k)) out[k] = decodeArg(session, o[k], depth + 1)
  return out
}

export function encodeCall(m: string, args: readonly unknown[]): Call {
  return { m, a: args.map((a) => encodeArg(a)) }
}

/** Runs a call; a call that fails (the copy differs from the sender's) changes nothing. */
export function runCall(session: Session, call: Call): boolean {
  if (!EDIT_METHODS.has(call.m) || !Array.isArray(call.a)) return false
  try {
    const args = call.a.map((a) => decodeArg(session, a))
    session.attempt(() => (session as unknown as Record<string, (...a: unknown[]) => unknown>)[call.m]!(...args))
    return true
  } catch (e) {
    if (e instanceof SheetError || e instanceof RangeError || e instanceof TypeError) return false
    throw e
  }
}

/**
 * Applies a batch from the server's order to a session without touching its
 * history; returns the changes made.
 */
export function applyBatch(session: Session, batch: Batch): Delta[] {
  if (batch.deltas) return session.applyRemote(batch.deltas)
  const calls = batch.calls ?? []
  return session.silently(() => {
    session.batch(() => {
      for (const c of calls) runCall(session, c)
    })
  }).deltas
}

/** The changes that take back `deltas`, in the order to apply them. */
export function inverseOf(deltas: readonly Delta[]): Delta[] {
  return [...deltas].reverse().map(invert)
}
