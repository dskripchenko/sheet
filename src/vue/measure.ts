import type { StyleJSON } from '../model/types'

export const DEFAULT_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
export const DEFAULT_SIZE = 11

let ctx: CanvasRenderingContext2D | null | undefined

function context(): CanvasRenderingContext2D | null {
  if (ctx === undefined) {
    try {
      ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    } catch {
      ctx = null
    }
  }
  return ctx
}

/** The CSS `font` shorthand for a cell style. */
export function fontOf(style: { bold?: boolean; italic?: boolean; size?: number; font?: string }): string {
  const family = style.font ? `"${style.font.replace(/["\\]/g, '')}", ${DEFAULT_FONT}` : DEFAULT_FONT
  return `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${style.size ?? DEFAULT_SIZE}pt ${family}`
}

/** How wide `text` draws in a cell style, in pixels. */
export function textWidth(text: string, style: StyleJSON): number {
  const c = context()
  if (!c) return text.length * (style.size ?? DEFAULT_SIZE) * 0.6
  c.font = fontOf(style)
  let widest = 0
  for (const line of text.split('\n')) widest = Math.max(widest, c.measureText(line).width)
  return widest
}
