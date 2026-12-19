import { describe, expect, it } from 'vitest'
import { CfEvaluator, Session, checkInput, interpretInput, listItems, parseRange, type CfRuleJSON, type ValidationJSON } from '../src'

function book(values: (string | number)[][], cf: CfRuleJSON[] = [], validations: ValidationJSON[] = []): { s: Session; cfe: CfEvaluator } {
  const s = Session.empty()
  const sh = s.workbook.sheets[0]!
  values.forEach((row, r) => row.forEach((v, c) => s.setInput(sh, r, c, String(v))))
  s.setConditionalFormats(sh, cf)
  s.setValidations(sh, validations)
  return { s, cfe: new CfEvaluator(s.engine) }
}

describe('conditional formats', () => {
  it('applies a cell rule with an operand that is a reference', () => {
    const { s, cfe } = book([[5, 10], [20, 10]], [{ range: 'A1:A2', type: 'cell', operator: 'greaterThan', a: '$B$1', style: { bold: true } }])
    const sh = s.workbook.sheets[0]!
    expect(cfe.at(sh, 0, 0)).toBeUndefined()
    expect(cfe.at(sh, 1, 0)?.style).toEqual({ bold: true })
  })

  it('moves a relative expression with the cell', () => {
    const { s, cfe } = book([[1, 5], [9, 5]], [{ range: 'A1:A2', type: 'expression', formula: 'A1>B1', style: { italic: true } }])
    const sh = s.workbook.sheets[0]!
    expect(cfe.at(sh, 0, 0)).toBeUndefined()
    expect(cfe.at(sh, 1, 0)?.style).toEqual({ italic: true })
  })

  it('colours a scale between its ends', () => {
    const { s, cfe } = book([[0], [50], [100]], [{ range: 'A1:A3', type: 'colorScale', colors: ['000000', 'FFFFFF'] }])
    const sh = s.workbook.sheets[0]!
    expect(cfe.at(sh, 0, 0)?.style?.background).toBe('000000')
    expect(cfe.at(sh, 1, 0)?.style?.background).toBe('808080')
    expect(cfe.at(sh, 2, 0)?.style?.background).toBe('FFFFFF')
  })

  it('finds duplicates, top values and icon positions', () => {
    const { s, cfe } = book(
      [['a'], ['A'], ['b'], [1], [2], [3]],
      [
        { range: 'A1:A3', type: 'duplicates', style: { bold: true } },
        { range: 'A4:A6', type: 'top', rank: 1, style: { italic: true } },
        { range: 'A4:A6', type: 'iconSet', icons: '3Arrows' },
      ],
    )
    const sh = s.workbook.sheets[0]!
    expect(cfe.at(sh, 1, 0)?.style).toEqual({ bold: true })
    expect(cfe.at(sh, 2, 0)).toBeUndefined()
    expect(cfe.at(sh, 5, 0)).toMatchObject({ style: { italic: true }, icon: { index: 2 } })
    expect(cfe.at(sh, 3, 0)?.icon?.index).toBe(0)
  })

  it('lets earlier rules win and honours stop', () => {
    const { s, cfe } = book(
      [[5]],
      [
        { range: 'A1', type: 'cell', operator: 'equal', a: '5', style: { color: 'FF0000' }, stop: true },
        { range: 'A1', type: 'cell', operator: 'equal', a: '5', style: { color: '00FF00', bold: true } },
      ],
    )
    expect(cfe.at(s.workbook.sheets[0]!, 0, 0)?.style).toEqual({ color: 'FF0000' })
  })
})

describe('validation', () => {
  const check = (s: Session, ref: string, typed: string): ReturnType<typeof checkInput> => {
    const p = parseRange(ref)!
    return checkInput(s.engine, s.workbook.sheets[0]!, p.r1, p.c1, typed, interpretInput(typed))
  }

  it('checks lists, numbers and blanks', () => {
    const { s } = book([], [], [
      { range: 'A1', type: 'list', items: ['Open', 'Closed'], error: { message: 'Pick one' } },
      { range: 'B1', type: 'whole', operator: 'between', a: '1', b: '10', allowBlank: false },
      { range: 'C1', type: 'length', operator: 'lessThanOrEqual', a: '3' },
      { range: 'D1', type: 'custom', a: 'ISNUMBER(D1)' },
    ])
    expect(check(s, 'A1', 'Open').ok).toBe(true)
    expect(check(s, 'A1', 'Nope')).toMatchObject({ ok: false, message: 'Pick one', severity: 'stop' })
    expect(check(s, 'B1', '5').ok).toBe(true)
    expect(check(s, 'B1', '5.5').ok).toBe(false)
    expect(check(s, 'B1', '11').ok).toBe(false)
    expect(check(s, 'B1', '').ok).toBe(false)
    expect(check(s, 'C1', 'abc').ok).toBe(true)
    expect(check(s, 'C1', 'abcd').ok).toBe(false)
    expect(check(s, 'D1', '3').ok).toBe(true)
    expect(check(s, 'D1', 'x').ok).toBe(false)
    expect(check(s, 'E1', 'anything').ok).toBe(true)
  })

  it('takes list items from a range', () => {
    const { s } = book([['x'], ['y']], [], [{ range: 'B1', type: 'list', source: '$A$1:$A$2' }])
    const rule = s.workbook.sheets[0]!.validations[0]!
    expect(listItems(s.engine, s.workbook.sheets[0]!, rule, 0, 1)).toEqual(['x', 'y'])
    expect(check(s, 'B1', 'Y').ok).toBe(true)
  })
})
