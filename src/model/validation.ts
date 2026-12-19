import type { Engine } from '../formula/engine'
import { parseFormula } from '../formula/parse'
import { isError, type Scalar } from '../formula/value'
import type { Interpreted } from './interpret'
import { inRange, keyOf, type Range } from './ref'
import { parseSqref } from './rules'
import type { RuleOperator, ValidationJSON } from './types'
import type { Sheet } from './workbook'

export interface ValidationResult {
  ok: boolean
  rule?: ValidationJSON
  /** What to tell the person; empty when the rule gave no message. */
  message?: string
  /** `stop` refuses the input; `warning` and `information` let them go on. */
  severity?: 'stop' | 'warning' | 'information'
}

/** The first rule whose range holds the cell. */
export function validationAt(sheet: Sheet, row: number, col: number): ValidationJSON | undefined {
  const pos = { row, col }
  return sheet.validations.find((v) => (parseSqref(v.range) ?? []).some((r: Range) => inRange(r, pos)))
}

function cmp(op: RuleOperator, v: number, a: number, b: number): boolean {
  switch (op) {
    case 'between':
      return v >= a && v <= b
    case 'notBetween':
      return v < a || v > b
    case 'equal':
      return v === a
    case 'notEqual':
      return v !== a
    case 'lessThan':
      return v < a
    case 'lessThanOrEqual':
      return v <= a
    case 'greaterThan':
      return v > a
    case 'greaterThanOrEqual':
      return v >= a
  }
}

function numberOf(x: Scalar): number | undefined {
  return typeof x === 'number' ? x : undefined
}

/** The items a list validation offers for a cell. */
export function listItems(engine: Engine, sheet: Sheet, rule: ValidationJSON, row: number, col: number): string[] {
  if (rule.items) return rule.items
  if (!rule.source) return []
  let ast
  try {
    ast = parseFormula(rule.source)
  } catch {
    return []
  }
  if (ast.k === 'range' || ast.k === 'ref') {
    const owner = ast.sheet === undefined ? sheet : engine.workbook.sheet(ast.sheet)
    if (!owner) return []
    const r = ast.k === 'ref' ? { r1: ast.row, c1: ast.col, r2: ast.row, c2: ast.col } : ast
    const items: string[] = []
    for (let rr = r.r1; rr <= Math.min(r.r2, r.r1 + 10_000); rr++) {
      for (let cc = r.c1; cc <= r.c2; cc++) {
        const v = engine.valueAt(owner, rr, cc)
        if (v !== null && !isError(v)) items.push(typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v))
      }
    }
    return items
  }
  const v = engine.evaluateAt(rule.source, sheet, row, col)
  return v === null || isError(v) ? [] : String(v).split(',')
}

/**
 * Checks what is about to be put in a cell against the rule that governs it.
 * `typed` is the text as typed; `input` is what that means as a value.
 */
export function checkInput(engine: Engine, sheet: Sheet, row: number, col: number, typed: string, input: Interpreted): ValidationResult {
  const rule = validationAt(sheet, row, col)
  if (!rule) return { ok: true }
  const fail = (): ValidationResult => {
    const r: ValidationResult = { ok: false, rule, severity: rule.error?.style ?? 'stop' }
    r.message = rule.error?.message ?? 'The value does not match what this cell accepts.'
    return r
  }
  if (input.kind === 'empty') return rule.allowBlank === false ? fail() : { ok: true, rule }
  if (rule.type === 'list') {
    const items = listItems(engine, sheet, rule, row, col)
    const hit = rule.items ? items.includes(typed) : items.some((i) => i.toLowerCase() === typed.toLowerCase())
    return hit ? { ok: true, rule } : fail()
  }
  if (rule.type === 'length') {
    const a = numberOf(engine.evaluateAt(rule.a ?? '0', sheet, row, col)) ?? 0
    const b = rule.b === undefined ? 0 : (numberOf(engine.evaluateAt(rule.b, sheet, row, col)) ?? 0)
    return cmp(rule.operator ?? 'between', typed.length, a, b) ? { ok: true, rule } : fail()
  }
  if (rule.type === 'custom') {
    const key = keyOf(row, col)
    const prev = sheet.cells.get(key)
    const tentative = { s: prev?.s ?? 0, ...(input.kind === 'number' ? { v: input.v } : input.kind === 'boolean' ? { v: input.v } : { v: typed }) }
    sheet.cells.set(key, tentative)
    try {
      const v = engine.evaluateAt(rule.a ?? 'TRUE', sheet, row, col)
      return v === true || (typeof v === 'number' && v !== 0) ? { ok: true, rule } : fail()
    } finally {
      if (prev) sheet.cells.set(key, prev)
      else sheet.cells.delete(key)
    }
  }
  if (input.kind !== 'number') return fail()
  const a = numberOf(engine.evaluateAt(rule.a ?? '0', sheet, row, col))
  const b = rule.b === undefined ? 0 : numberOf(engine.evaluateAt(rule.b, sheet, row, col))
  if (a === undefined || b === undefined) return { ok: true, rule }
  if (rule.type === 'whole' && !Number.isInteger(input.v)) return fail()
  if (rule.type === 'time' && (input.v < 0 || input.v >= 1)) return cmp(rule.operator ?? 'between', input.v % 1, a, b) ? { ok: true, rule } : fail()
  return cmp(rule.operator ?? 'between', input.v, a, b) ? { ok: true, rule } : fail()
}
