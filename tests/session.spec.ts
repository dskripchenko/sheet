import { describe, expect, it } from 'vitest'
import { Session, parseRange, SheetError, type Delta, type Range } from '../src'

const R = (s: string): Range => parseRange(s)!

function mk(cells: Record<string, string> = {}): Session {
  const s = Session.empty()
  const sh = s.workbook.sheets[0]!
  for (const [ref, text] of Object.entries(cells)) {
    const r = R(ref)
    s.setInput(sh, r.r1, r.c1, text)
  }
  return s
}

const val = (s: Session, ref: string, sheet = 0): unknown => {
  const r = R(ref)
  const c = s.workbook.sheets[sheet]!.get(r.r1, r.c1)
  return c?.e ?? c?.v
}
const formula = (s: Session, ref: string): string | undefined => {
  const r = R(ref)
  return s.workbook.sheets[0]!.get(r.r1, r.c1)?.f
}

describe('input and history', () => {
  it('recalculates dependents and undoes in one step', () => {
    const s = mk({ A1: '2', A2: '3', A3: '=A1+A2' })
    expect(val(s, 'A3')).toBe(5)
    s.setInput(s.workbook.sheets[0]!, 0, 0, '10')
    expect(val(s, 'A3')).toBe(13)
    s.undo()
    expect(val(s, 'A3')).toBe(5)
    expect(val(s, 'A1')).toBe(2)
    s.redo()
    expect(val(s, 'A3')).toBe(13)
  })

  it('refuses a broken formula and changes nothing', () => {
    const s = mk({ A1: '1' })
    const r = s.setInput(s.workbook.sheets[0]!, 0, 0, '=1+')
    expect(r.kind).toBe('invalid')
    expect(val(s, 'A1')).toBe(1)
  })

  it('gives a typed date its format and a percentage its meaning', () => {
    const s = mk({ A1: '2024-03-05', B1: '12%' })
    expect(s.workbook.styles.get(s.workbook.sheets[0]!.get(0, 0)!.s).format).toBeDefined()
    expect(val(s, 'B1')).toBeCloseTo(0.12)
  })

  it('rolls back a batch that throws', () => {
    const s = mk({ A1: '1' })
    expect(() =>
      s.batch(() => {
        s.setInput(s.workbook.sheets[0]!, 0, 0, '5')
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(val(s, 'A1')).toBe(1)
    expect(s.canUndo).toBe(true)
  })

  it('groups a batch into one undo step', () => {
    const s = mk()
    const sh = s.workbook.sheets[0]!
    s.batch(() => {
      s.setInput(sh, 0, 0, '1')
      s.setInput(sh, 1, 0, '2')
    })
    s.undo()
    expect(val(s, 'A1')).toBeUndefined()
    expect(val(s, 'A2')).toBeUndefined()
  })
})

describe('structure', () => {
  it('inserts rows and keeps formulas pointing at the same cells', () => {
    const s = mk({ A1: '1', A2: '2', A3: '=SUM(A1:A2)', B1: '=A2' })
    const sh = s.workbook.sheets[0]!
    s.insert(sh, 'row', 1, 2)
    expect(formula(s, 'A5')).toBe('SUM(A1:A4)')
    expect(formula(s, 'B1')).toBe('A4')
    expect(val(s, 'A5')).toBe(3)
    s.undo()
    expect(formula(s, 'A3')).toBe('SUM(A1:A2)')
    expect(val(s, 'A3')).toBe(3)
  })

  it('deletes columns, turning lost references into errors', () => {
    const s = mk({ A1: '1', B1: '2', C1: '=A1+B1' })
    const sh = s.workbook.sheets[0]!
    s.remove(sh, 'col', 1)
    expect(formula(s, 'B1')).toBe('A1+#REF!')
    expect(val(s, 'B1')).toBe('#REF!')
    s.undo()
    expect(val(s, 'C1')).toBe(3)
  })

  it('moves column widths and merges with the cells', () => {
    const s = mk({ B1: 'x' })
    const sh = s.workbook.sheets[0]!
    s.setColWidth(sh, [1], 20)
    s.merge(sh, R('B2:C3'))
    s.insert(sh, 'col', 0, 1)
    expect(sh.colWidth(2)).toBe(20)
    expect(sh.merges[0]).toEqual(R('C2:D3'))
    expect(val(s, 'C1')).toBe('x')
  })

  it('adjusts formulas on other sheets', () => {
    const s = mk({ A1: '5', A2: '6' })
    const two = s.addSheet('Data')
    s.setInput(two, 0, 0, '=Sheet1!A2')
    s.insert(s.workbook.sheets[0]!, 'row', 0, 1)
    expect(two.get(0, 0)!.f).toBe('Sheet1!A3')
    expect(val(s, 'A1', 1)).toBe(6)
  })
})

describe('rules and links', () => {
  it('shifts conditional formats, validations and links with the rows', () => {
    const s = mk({ A1: '1' })
    const sh = s.workbook.sheets[0]!
    s.setConditionalFormats(sh, [{ range: 'B2:B5', type: 'cell', operator: 'greaterThan', a: '$A$3', style: { bold: true } }])
    s.setValidations(sh, [{ range: 'C3', type: 'list', items: ['a', 'b'] }])
    s.setLink(sh, 3, 0, { url: 'https://example.com' })
    s.insert(sh, 'row', 0, 2)
    expect(sh.cf[0]).toMatchObject({ range: 'B4:B7', a: '$A$5' })
    expect(sh.validations[0]!.range).toBe('C5')
    expect(sh.links.get(5 * 16384)).toBeDefined()
    s.remove(sh, 'row', 3, 2)
    expect(sh.cf[0]!.range).toBe('B4:B5')
    expect(sh.validations).toHaveLength(0)
    s.undo()
    s.undo()
    expect(sh.cf[0]!.range).toBe('B2:B5')
    expect(sh.links.get(3 * 16384)).toBeDefined()
  })

  it('refuses rules it does not understand and unsafe link addresses', () => {
    const s = mk()
    const sh = s.workbook.sheets[0]!
    expect(() => s.setConditionalFormats(sh, [{ range: 'A1', type: 'cell', operator: 'between', a: '1' }])).toThrow(SheetError)
    expect(() => s.setLink(sh, 0, 0, { url: 'javascript:alert(1)' })).toThrow(SheetError)
    expect(() => s.setLink(sh, 0, 0, { url: 'java\nscript:alert(1)' })).toThrow(SheetError)
  })
})

describe('sheets', () => {
  it('renames a sheet inside formulas', () => {
    const s = mk({ A1: '4' })
    const two = s.addSheet('Calc')
    s.setInput(two, 0, 0, '=Sheet1!A1*2')
    s.renameSheet(s.workbook.sheets[0]!, 'Input')
    expect(two.get(0, 0)!.f).toBe('Input!A1*2')
    expect(val(s, 'A1', 1)).toBe(8)
    s.undo()
    expect(two.get(0, 0)!.f).toBe('Sheet1!A1*2')
  })

  it('brings a removed sheet back with its cells', () => {
    const s = mk({ A1: '1' })
    const two = s.addSheet('Two')
    s.setInput(two, 2, 2, 'kept')
    s.setColWidth(two, [0], 30)
    s.removeSheet(two)
    expect(s.workbook.sheets).toHaveLength(1)
    s.undo()
    const back = s.workbook.sheet('Two')!
    expect(back.get(2, 2)?.v).toBe('kept')
    expect(back.colWidth(0)).toBe(30)
  })

  it('will not remove the last sheet', () => {
    const s = mk()
    expect(() => s.removeSheet(s.workbook.sheets[0]!)).toThrow(SheetError)
  })
})

describe('data', () => {
  it('sorts rows and keeps row-relative formulas right', () => {
    const s = mk({ A1: '3', B1: '=A1*10', A2: '1', B2: '=A2*10', A3: '2', B3: '=A3*10' })
    s.sort(s.workbook.sheets[0]!, R('A1:B3'), [{ col: 0, ascending: true }])
    expect([val(s, 'A1'), val(s, 'A2'), val(s, 'A3')]).toEqual([1, 2, 3])
    expect([val(s, 'B1'), val(s, 'B2'), val(s, 'B3')]).toEqual([10, 20, 30])
    expect(formula(s, 'B1')).toBe('A1*10')
  })

  it('keeps blanks last in both directions and honours a header', () => {
    const s = mk({ A1: 'h', A2: 'b', A4: 'a', A5: 'c' })
    const sh = s.workbook.sheets[0]!
    s.sort(sh, R('A1:A5'), [{ col: 0, ascending: false }], true)
    expect([val(s, 'A1'), val(s, 'A2'), val(s, 'A3'), val(s, 'A4'), val(s, 'A5')]).toEqual(['h', 'c', 'b', 'a', undefined])
  })

  it('fills a number series, a month run and a formula', () => {
    const s = mk({ A1: '1', A2: '2', B1: 'Jan', C1: '=A1*2', D1: 'Item 1' })
    const sh = s.workbook.sheets[0]!
    s.fill(sh, R('A1:A2'), 'down', 3)
    expect([val(s, 'A3'), val(s, 'A4'), val(s, 'A5')]).toEqual([3, 4, 5])
    s.fill(sh, R('B1'), 'down', 1)
    expect(val(s, 'B2')).toBe('Feb')
    s.fill(sh, R('C1'), 'down', 2)
    expect(formula(s, 'C3')).toBe('A3*2')
    s.fill(sh, R('D1'), 'down', 2)
    expect(val(s, 'D3')).toBe('Item 3')
  })

  it('continues month names around the year', () => {
    const s = mk({ A1: 'Nov', A2: 'Dec' })
    s.fill(s.workbook.sheets[0]!, R('A1:A2'), 'down', 2)
    expect([val(s, 'A3'), val(s, 'A4')]).toEqual(['Jan', 'Feb'])
  })
})

describe('clipboard', () => {
  it('copies with relative formulas shifted and styles kept', () => {
    const s = mk({ A1: '1', B1: '=A1+1' })
    const sh = s.workbook.sheets[0]!
    s.styleRange(sh, R('B1'), { bold: true })
    const clip = s.copy(sh, R('B1'))
    s.paste(clip, sh, R('B3'))
    expect(formula(s, 'B3')).toBe('A3+1')
    expect(s.workbook.styles.get(sh.get(2, 1)!.s).bold).toBe(true)
  })

  it('cuts without rewriting formulas and empties the source', () => {
    const s = mk({ A1: '1', A2: '=A1+1' })
    const sh = s.workbook.sheets[0]!
    const clip = s.copy(sh, R('A2'))
    s.paste(clip, sh, R('C5'), { cut: true })
    expect(formula(s, 'C5')).toBe('A1+1')
    expect(sh.get(1, 0)).toBeUndefined()
  })

  it('pastes values only and formats only', () => {
    const s = mk({ A1: '=1+1' })
    const sh = s.workbook.sheets[0]!
    s.styleRange(sh, R('A1'), { italic: true })
    const clip = s.copy(sh, R('A1'))
    s.paste(clip, sh, R('B1'), { mode: 'values' })
    expect(sh.get(0, 1)).toMatchObject({ v: 2 })
    expect(sh.get(0, 1)!.f).toBeUndefined()
    s.paste(clip, sh, R('C1'), { mode: 'formats' })
    expect(s.workbook.styles.get(sh.get(0, 2)!.s).italic).toBe(true)
    expect(sh.get(0, 2)!.v).toBeUndefined()
  })

  it('tiles a clip over a larger selection', () => {
    const s = mk({ A1: 'x' })
    const sh = s.workbook.sheets[0]!
    s.paste(s.copy(sh, R('A1')), sh, R('B1:B4'))
    expect(val(s, 'B4')).toBe('x')
  })
})

describe('formats', () => {
  it('styles a whole column through the column style', () => {
    const s = mk({ A2: '1' })
    const sh = s.workbook.sheets[0]!
    s.styleRange(sh, R('A:A'), { bold: true })
    expect(s.workbook.styles.get(sh.cols.get(0)!.s!).bold).toBe(true)
    expect(s.workbook.styles.get(sh.get(1, 0)!.s).bold).toBe(true)
    s.setInput(sh, 5, 0, 'new')
    expect(s.workbook.styles.get(sh.get(5, 0)!.s).bold).toBe(true)
  })

  it('draws and removes borders', () => {
    const s = mk()
    const sh = s.workbook.sheets[0]!
    s.setBorders(sh, R('A1:B2'), 'outer')
    expect(s.workbook.styles.get(sh.get(0, 0)!.s).border).toEqual({ top: { style: 'thin' }, left: { style: 'thin' } })
    expect(sh.get(1, 1) && s.workbook.styles.get(sh.get(1, 1)!.s).border).toEqual({ bottom: { style: 'thin' }, right: { style: 'thin' } })
    s.setBorders(sh, R('A1:B2'), 'none')
    expect(sh.get(0, 0)).toBeUndefined()
  })

  it('refuses sorting through merged cells', () => {
    const s = mk({ A1: '1' })
    const sh = s.workbook.sheets[0]!
    s.merge(sh, R('A2:B2'))
    expect(() => s.sort(sh, R('A1:B3'), [{ col: 0, ascending: true }])).toThrow(SheetError)
  })
})

describe('sync', () => {
  it('carries edits to another copy through deltas, undo and redo included', () => {
    const a = mk({ A1: '1', A2: '=A1+1' })
    const b = Session.fromJSON(a.toJSON())
    const sent: Delta[][] = []
    a.onDeltas((d) => sent.push(d))
    const sh = a.workbook.sheets[0]!
    a.setInput(sh, 0, 0, '40')
    a.styleRange(sh, R('A1'), { bold: true })
    a.insert(sh, 'row', 0, 1)
    a.undo()
    for (const d of sent) b.applyRemote(JSON.parse(JSON.stringify(d)) as Delta[])
    expect(b.toJSON()).toEqual(a.toJSON())
    expect(val(b, 'A2')).toBe(41)
  })
})

describe('events', () => {
  it('reports the cells a change reached', () => {
    const s = mk({ A1: '1', A2: '=A1' })
    const seen: string[] = []
    s.subscribe((e) => seen.push(`${e.structural}:${e.cells.length}`))
    s.setInput(s.workbook.sheets[0]!, 0, 0, '2')
    expect(seen).toEqual(['false:2'])
  })
})
