import { describe, expect, it } from 'vitest'
import { GridLayout } from '../src/grid/layout'
import { Session } from '../src'
import { fitRows, wrappedLines } from '../src/vue/fit'

function setup() {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  return { s, sheet, wb: s.workbook }
}

const LONG = 'one two three four five six seven eight nine ten eleven twelve'

describe('row heights that follow the content', () => {
  it('counts the lines a text wraps to', () => {
    expect(wrappedLines('short', 500, {})).toBe(1)
    expect(wrappedLines('a\nb\nc', 500, {})).toBe(3)
    expect(wrappedLines(LONG, 120, {})).toBeGreaterThan(3)
    expect(wrappedLines('x'.repeat(200), 100, {})).toBeGreaterThan(1)
  })

  it('makes a wrapped row taller and leaves other rows alone', () => {
    const { s, sheet, wb } = setup()
    s.setInput(sheet, 0, 0, LONG)
    s.setInput(sheet, 1, 0, LONG)
    s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 0 }, { wrap: true })
    const fit = fitRows(wb, sheet)
    expect(fit.get(0)).toBeGreaterThan(40)
    expect(fit.has(1)).toBe(false)
  })

  it('does not touch a row whose height was set, or a merged cell', () => {
    const { s, sheet, wb } = setup()
    s.setInput(sheet, 0, 0, LONG)
    s.setInput(sheet, 2, 0, LONG)
    s.styleRange(sheet, { r1: 0, c1: 0, r2: 2, c2: 0 }, { wrap: true })
    s.setRowHeight(sheet, [0], 30)
    s.merge(sheet, { r1: 2, c1: 0, r2: 3, c2: 1 })
    expect(fitRows(wb, sheet).size).toBe(0)
  })

  it('grows a row for a larger font', () => {
    const { s, sheet, wb } = setup()
    s.setInput(sheet, 0, 0, 'Title')
    s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 0 }, { size: 24 })
    expect(fitRows(wb, sheet).get(0)).toBeGreaterThan(30)
  })

  it('lays the rows out with the fitted heights', () => {
    const { s, sheet, wb } = setup()
    s.setInput(sheet, 0, 0, LONG)
    s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 0 }, { wrap: true })
    const plain = new GridLayout(sheet)
    const fitted = new GridLayout(sheet, { fit: (sh) => fitRows(wb, sh) })
    expect(plain.rowHeight(0)).toBe(20)
    expect(fitted.rowHeight(0)).toBeGreaterThan(40)
    expect(fitted.rowHeight(1)).toBe(20)
    expect(fitted.rowY(1)).toBe(fitted.rowHeight(0))
  })
})
