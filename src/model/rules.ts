import { normalise, parseRange, rangeName, type Range } from './ref'
import { parseStyle } from './style'
import {
  ICON_SETS,
  RULE_OPERATORS,
  SheetError,
  VALIDATION_TYPES,
  type CfRuleJSON,
  type CfType,
  type IconSetName,
  type LinkJSON,
  type RuleOperator,
  type ValidationJSON,
  type ValidationType,
} from './types'

const CF_TYPES: readonly CfType[] = ['cell', 'expression', 'duplicates', 'unique', 'top', 'bottom', 'aboveAverage', 'belowAverage', 'text', 'blanks', 'errors', 'colorScale', 'dataBar', 'iconSet']
const COLOR = /^[0-9A-Fa-f]{6}$/
const MAX_RULES = 1000

/** Reads "A1:B2 D4" into ranges; `undefined` if any part is not a range. */
export function parseSqref(text: string): Range[] | undefined {
  const parts = text.trim().split(/\s+/)
  if (parts.length === 0 || parts[0] === '') return undefined
  const out: Range[] = []
  for (const p of parts) {
    const r = parseRange(p)
    if (!r) return undefined
    out.push(r)
  }
  return out
}

export function sqrefName(ranges: readonly Range[]): string {
  return ranges.map(rangeName).join(' ')
}

function obj(x: unknown, what: string): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new SheetError(`${what} must be an object`)
  return x as Record<string, unknown>
}

function text(x: unknown, what: string, max = 8192): string {
  if (typeof x !== 'string' || x.length > max) throw new SheetError(`${what} must be text of up to ${max} characters`)
  return x
}

function sqref(x: unknown, what: string): string {
  const s = text(x, `${what}.range`, 4096)
  const r = parseSqref(s)
  if (!r) throw new SheetError(`${what}.range is not a range`)
  return sqrefName(r.map(normalise))
}

function operator(x: unknown, what: string): RuleOperator {
  if (!(RULE_OPERATORS as readonly unknown[]).includes(x)) throw new SheetError(`${what}.operator is not known`)
  return x as RuleOperator
}

export function parseCfRule(x: unknown, i: number): CfRuleJSON {
  const where = `cf[${i}]`
  const o = obj(x, where)
  if (!(CF_TYPES as readonly unknown[]).includes(o.type)) throw new SheetError(`${where}.type is not known`)
  const type = o.type as CfType
  const out: CfRuleJSON = { range: sqref(o.range, where), type }
  if (type === 'cell') {
    out.operator = operator(o.operator, where)
    out.a = text(o.a, `${where}.a`)
    const two = out.operator === 'between' || out.operator === 'notBetween'
    if (two !== (o.b !== undefined)) throw new SheetError(`${where} takes ${two ? 'two operands' : 'one operand'}`)
    if (two) out.b = text(o.b, `${where}.b`)
  } else if (type === 'expression') out.formula = text(o.formula, `${where}.formula`)
  else if (type === 'text') out.text = text(o.text, `${where}.text`, 255)
  else if (type === 'top' || type === 'bottom') {
    if (!Number.isInteger(o.rank) || (o.rank as number) < 1 || (o.rank as number) > 1000) throw new SheetError(`${where}.rank must be 1 to 1000`)
    out.rank = o.rank as number
    if (o.percent === true) out.percent = true
  } else if (type === 'colorScale') {
    if (!Array.isArray(o.colors) || (o.colors.length !== 2 && o.colors.length !== 3) || !o.colors.every((c) => typeof c === 'string' && COLOR.test(c))) {
      throw new SheetError(`${where}.colors must be two or three colours`)
    }
    out.colors = (o.colors as string[]).map((c) => c.toUpperCase())
  } else if (type === 'dataBar') {
    if (o.color !== undefined) {
      if (typeof o.color !== 'string' || !COLOR.test(o.color)) throw new SheetError(`${where}.color must be a colour`)
      out.color = o.color.toUpperCase()
    }
  } else if (type === 'iconSet') {
    if (!(ICON_SETS as readonly unknown[]).includes(o.icons)) throw new SheetError(`${where}.icons is not known`)
    out.icons = o.icons as IconSetName
    if (o.reverse === true) out.reverse = true
  }
  if (o.style !== undefined) out.style = parseStyle(o.style)
  if (o.stop === true) out.stop = true
  return out
}

export function parseValidation(x: unknown, i: number): ValidationJSON {
  const where = `validations[${i}]`
  const o = obj(x, where)
  if (!(VALIDATION_TYPES as readonly unknown[]).includes(o.type)) throw new SheetError(`${where}.type is not known`)
  const type = o.type as ValidationType
  const out: ValidationJSON = { range: sqref(o.range, where), type }
  if (type === 'list') {
    if (o.items !== undefined) {
      if (!Array.isArray(o.items) || o.items.length === 0 || !o.items.every((s) => typeof s === 'string')) throw new SheetError(`${where}.items must be a list of text`)
      out.items = o.items as string[]
      if (out.items.some((s) => s.includes(',')) || out.items.join(',').length > 255) throw new SheetError(`${where}.items cannot hold commas, and they take 255 characters in all; use a source range instead`)
    } else out.source = text(o.source, `${where}.source`)
  } else if (type === 'custom') out.a = text(o.a, `${where}.a`)
  else {
    out.operator = operator(o.operator, where)
    out.a = text(o.a, `${where}.a`)
    const two = out.operator === 'between' || out.operator === 'notBetween'
    if (two !== (o.b !== undefined)) throw new SheetError(`${where} takes ${two ? 'two operands' : 'one operand'}`)
    if (two) out.b = text(o.b, `${where}.b`)
  }
  if (o.allowBlank === false) out.allowBlank = false
  if (o.dropdown === false) out.dropdown = false
  if (o.error !== undefined) {
    const e = obj(o.error, `${where}.error`)
    out.error = { message: text(e.message, `${where}.error.message`, 255) }
    if (e.title !== undefined) out.error.title = text(e.title, `${where}.error.title`, 32)
    if (e.style !== undefined) {
      if (e.style !== 'stop' && e.style !== 'warning' && e.style !== 'information') throw new SheetError(`${where}.error.style is not known`)
      out.error.style = e.style
    }
  }
  if (o.prompt !== undefined) {
    const p = obj(o.prompt, `${where}.prompt`)
    out.prompt = { message: text(p.message, `${where}.prompt.message`, 255) }
    if (p.title !== undefined) out.prompt.title = text(p.title, `${where}.prompt.title`, 32)
  }
  return out
}

const SAFE_URL = /^(https?:|mailto:|tel:|ftp:|\/|#|\.\.?\/)/i

/** Whether a link address is one a page may follow: web, mail, phone or relative, never `javascript:` or `data:`. */
export function isSafeUrl(url: string): boolean {
  // Browsers ignore control characters and spaces inside a URL, so "java\nscript:" still runs.
  const u = Array.from(url).filter((ch) => ch.charCodeAt(0) > 32).join('')
  return SAFE_URL.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u)
}

export function parseLink(x: unknown, where: string): LinkJSON {
  const o = obj(x, where)
  const out: LinkJSON = {}
  if (o.url !== undefined) {
    out.url = text(o.url, `${where}.url`, 2083)
    if (!isSafeUrl(out.url)) throw new SheetError(`${where}.url is not an address a link may have`)
  }
  if (o.ref !== undefined) out.ref = text(o.ref, `${where}.ref`, 255)
  if (out.url === undefined && out.ref === undefined) throw new SheetError(`${where} needs a url or a ref`)
  if (o.tip !== undefined) out.tip = text(o.tip, `${where}.tip`, 255)
  return out
}

export function checkRuleCount(n: number, what: string): void {
  if (n > MAX_RULES) throw new SheetError(`A sheet holds at most ${MAX_RULES} ${what}`)
}
