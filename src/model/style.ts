import { BORDER_LINES, SheetError, type BorderJSON, type HAlign, type StyleJSON, type VAlign } from './types'

const COLOR = /^[0-9A-Fa-f]{6}$/
const SIDES = ['top', 'right', 'bottom', 'left'] as const
const HALIGN: readonly HAlign[] = ['left', 'center', 'right', 'justify']
const VALIGN: readonly VAlign[] = ['top', 'middle', 'bottom']

function bool(x: unknown, what: string): boolean {
  if (typeof x !== 'boolean') throw new SheetError(`${what} must be true or false`)
  return x
}

function color(x: unknown, what: string): string {
  if (typeof x !== 'string' || !COLOR.test(x)) throw new SheetError(`${what} must be a colour such as "1F4E78"`)
  return x.toUpperCase()
}

function parseBorder(x: unknown, what: string): BorderJSON {
  if (typeof x !== 'object' || x === null) throw new SheetError(`${what} must be an object`)
  const o = x as Record<string, unknown>
  if (typeof o.style !== 'string' || !(BORDER_LINES as readonly string[]).includes(o.style)) {
    throw new SheetError(`${what}.style is not a known line`)
  }
  const out: BorderJSON = { style: o.style as BorderJSON['style'] }
  if (o.color !== undefined) out.color = color(o.color, `${what}.color`)
  return out
}

/** Checks a style from outside and returns a clean copy that holds only known fields. */
export function parseStyle(x: unknown): StyleJSON {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new SheetError('A style must be an object')
  const o = x as Record<string, unknown>
  const out: StyleJSON = {}
  for (const k of ['bold', 'italic', 'underline', 'strike', 'wrap'] as const) {
    if (o[k] !== undefined && bool(o[k], k)) out[k] = true
  }
  if (o.font !== undefined) {
    if (typeof o.font !== 'string' || o.font === '' || o.font.length > 100) throw new SheetError('font must be a name')
    out.font = o.font
  }
  if (o.size !== undefined) {
    if (typeof o.size !== 'number' || !(o.size >= 1 && o.size <= 409)) throw new SheetError('size must be between 1 and 409')
    out.size = o.size
  }
  if (o.color !== undefined) out.color = color(o.color, 'color')
  if (o.background !== undefined) out.background = color(o.background, 'background')
  if (o.border !== undefined) {
    if (typeof o.border !== 'object' || o.border === null) throw new SheetError('border must be an object')
    const b = o.border as Record<string, unknown>
    const border: NonNullable<StyleJSON['border']> = {}
    for (const side of SIDES) if (b[side] !== undefined) border[side] = parseBorder(b[side], `border.${side}`)
    if (Object.keys(border).length) out.border = border
  }
  if (o.align !== undefined) {
    if (!(HALIGN as readonly unknown[]).includes(o.align)) throw new SheetError('align is not known')
    out.align = o.align as HAlign
  }
  if (o.valign !== undefined) {
    if (!(VALIGN as readonly unknown[]).includes(o.valign)) throw new SheetError('valign is not known')
    out.valign = o.valign as VAlign
  }
  if (o.indent !== undefined) {
    if (!Number.isInteger(o.indent) || (o.indent as number) < 0 || (o.indent as number) > 250) throw new SheetError('indent must be a whole number from 0 to 250')
    if (o.indent) out.indent = o.indent as number
  }
  if (o.rotate !== undefined) {
    if (typeof o.rotate !== 'number' || !Number.isInteger(o.rotate) || o.rotate < -90 || o.rotate > 90) throw new SheetError('rotate must be a whole number from -90 to 90')
    if (o.rotate) out.rotate = o.rotate
  }
  if (o.format !== undefined) {
    if (typeof o.format !== 'string' || o.format.length > 255) throw new SheetError('format must be a number format code')
    if (o.format !== 'General') out.format = o.format
  }
  return out
}

/** Merges `patch` into `base`; a field set to `undefined` in the patch is removed. */
export function mergeStyle(base: StyleJSON, patch: Partial<StyleJSON>): StyleJSON {
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === false || (k === 'format' && v === 'General')) delete out[k]
    else if (k === 'border' && base.border) out[k] = { ...base.border, ...(v as object) }
    else out[k] = v
  }
  const border = out.border as Record<string, unknown> | undefined
  if (border) {
    for (const side of SIDES) if (border[side] === undefined) delete border[side]
    if (Object.keys(border).length === 0) delete out.border
  }
  return out as StyleJSON
}

/** A stable text for a style, equal for styles that mean the same. */
export function styleKey(s: StyleJSON): string {
  return JSON.stringify(s, (_k, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
    }
    return v
  })
}

/** Distinct styles, each stored once; index 0 is always the empty style. */
export class StyleTable {
  private items: StyleJSON[] = [{}]
  private index = new Map<string, number>([['{}', 0]])

  get size(): number {
    return this.items.length
  }

  get(i: number): StyleJSON {
    return this.items[i] ?? this.items[0]!
  }

  /** The index for a style, adding it if it is new. */
  intern(style: StyleJSON): number {
    const key = styleKey(style)
    const found = this.index.get(key)
    if (found !== undefined) return found
    this.items.push(style)
    this.index.set(key, this.items.length - 1)
    return this.items.length - 1
  }

  toJSON(): StyleJSON[] {
    return this.items.map((s) => ({ ...s }))
  }

  static from(list: StyleJSON[]): StyleTable {
    const t = new StyleTable()
    t.items = []
    t.index = new Map()
    list.forEach((s, i) => {
      t.items.push(s)
      const key = styleKey(s)
      if (!t.index.has(key)) t.index.set(key, i)
    })
    if (!t.items.length) t.intern({})
    return t
  }
}
