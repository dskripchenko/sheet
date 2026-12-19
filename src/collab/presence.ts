import { MAX_COLS, MAX_ROWS } from '../model/ref'
import type { Presence } from './types'

const HEX = /^#[0-9a-fA-F]{6}$/
const int = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < max

/**
 * Presence comes from other people's browsers and is drawn into the page, so
 * both the server and the receiving editor keep only what is well formed: a
 * colour is a six-digit hex value, never a CSS function that could fetch a URL.
 */
export function cleanPresence(p: unknown): Presence | null {
  if (!p || typeof p !== 'object') return null
  const o = p as Record<string, unknown>
  if (typeof o.client !== 'string' || o.client === '' || o.client.length > 100) return null
  const out: Presence = { client: o.client }
  if (typeof o.user === 'string') out.user = o.user.slice(0, 100)
  if (typeof o.name === 'string') out.name = o.name.slice(0, 60)
  if (typeof o.color === 'string' && HEX.test(o.color)) out.color = o.color
  if (typeof o.sheet === 'string') out.sheet = o.sheet.slice(0, 31)
  const a = o.active as { row?: unknown; col?: unknown } | undefined
  if (a && int(a.row, MAX_ROWS) && int(a.col, MAX_COLS)) out.active = { row: a.row, col: a.col }
  if (Array.isArray(o.ranges)) {
    out.ranges = []
    for (const r of o.ranges.slice(0, 20) as Record<string, unknown>[]) {
      if (r && int(r.r1, MAX_ROWS) && int(r.c1, MAX_COLS) && int(r.r2, MAX_ROWS) && int(r.c2, MAX_COLS)) out.ranges.push({ r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 })
    }
  }
  if (typeof o.at === 'number') out.at = o.at
  return out
}
