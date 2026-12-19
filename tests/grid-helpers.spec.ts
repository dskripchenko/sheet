import { describe, expect, it } from 'vitest'
import { Session } from '../src/model/session'
import { Workbook } from '../src/model/workbook'
import { currentRegion } from '../src/grid/region'
import { changeDecimals, presets } from '../src/grid/formats'
import { findCells, replaceIn } from '../src/grid/find'
import { applyCriteria, columnValues } from '../src/grid/filter'
import { rangeToHtml } from '../src/grid/clipboard'

function sessionWith(rows: string[][], at = { row: 0, col: 0 }): Session {
  const s = new Session(Workbook.empty())
  s.setValues(s.workbook.sheets[0]!, at.row, at.col, rows)
  return s
}

describe('currentRegion', () => {
  it('stops at blank rows and columns', () => {
    const s = sessionWith([['a', 'b'], ['c', 'd']], { row: 1, col: 1 })
    s.setValues(s.workbook.sheets[0]!, 6, 6, [['far']])
    const sheet = s.workbook.sheets[0]!
    expect(currentRegion(sheet, { row: 2, col: 2 })).toEqual({ r1: 1, c1: 1, r2: 2, c2: 2 })
    expect(currentRegion(sheet, { row: 6, col: 6 })).toEqual({ r1: 6, c1: 6, r2: 6, c2: 6 })
  })

  it('follows a staircase of cells', () => {
    const s = sessionWith([['1'], ['2']])
    s.setValues(s.workbook.sheets[0]!, 1, 1, [['3']])
    expect(currentRegion(s.workbook.sheets[0]!, { row: 0, col: 0 })).toEqual({ r1: 0, c1: 0, r2: 1, c2: 1 })
  })
})

describe('changeDecimals', () => {
  it('adds and removes places', () => {
    expect(changeDecimals(undefined, 1)).toBe('0.0')
    expect(changeDecimals('0.0', 1)).toBe('0.00')
    expect(changeDecimals('0.00', -1)).toBe('0.0')
    expect(changeDecimals('0.0', -1)).toBe('0')
    expect(changeDecimals('#,##0', 1)).toBe('#,##0.0')
    expect(changeDecimals('0.00%', -2)).toBe('0%')
    expect(changeDecimals('0', -1)).toBe('0')
  })

  it('leaves dates alone', () => {
    expect(changeDecimals('yyyy-mm-dd', 1)).toBe('yyyy-mm-dd')
  })

  it('writes a currency format with a safe symbol', () => {
    expect(presets('€').currency).toBe('"€"#,##0.00')
    expect(presets('a"b').currency).toBe('"ab"#,##0.00')
  })
})

describe('find and replace', () => {
  it('finds what cells show, in reading order', () => {
    const s = sessionWith([['Apple', '1'], ['pineapple', '2']])
    const sheet = s.workbook.sheets[0]!
    expect(findCells(s.workbook, sheet, 'apple')).toEqual([{ row: 0, col: 0 }, { row: 1, col: 0 }])
    expect(findCells(s.workbook, sheet, 'apple', { matchCase: true })).toEqual([{ row: 1, col: 0 }])
    expect(findCells(s.workbook, sheet, '')).toEqual([])
  })

  it('replaces every occurrence', () => {
    expect(replaceIn('a-b-a', 'a', 'x')).toBe('x-b-x')
    expect(replaceIn('A', 'a', 'x', true)).toBeUndefined()
    expect(replaceIn('abc', '', 'x')).toBeUndefined()
  })
})

describe('filter', () => {
  it('lists values and hides rows', () => {
    const s = sessionWith([['h'], ['b'], ['a'], ['b'], ['']])
    const sheet = s.workbook.sheets[0]!
    const range = { r1: 0, c1: 0, r2: 4, c2: 0 }
    expect(columnValues(s, sheet, range, 0)).toEqual([{ text: 'a', count: 1 }, { text: 'b', count: 2 }, { text: '', count: 1 }])
    applyCriteria(s, sheet, range, new Map([[0, new Set(['b'])]]))
    expect([1, 2, 3, 4].map((r) => sheet.isRowHidden(r))).toEqual([true, false, true, false])
    applyCriteria(s, sheet, range, new Map())
    expect([1, 2, 3, 4].map((r) => sheet.isRowHidden(r))).toEqual([false, false, false, false])
  })
})

describe('rangeToHtml', () => {
  it('escapes text and carries style', () => {
    const s = sessionWith([['<b>&']])
    const sheet = s.workbook.sheets[0]!
    s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true, background: 'FFFF00' })
    const html = rangeToHtml(s.workbook, sheet, { r1: 0, c1: 0, r2: 0, c2: 0 })
    expect(html).toContain('&lt;b&gt;&amp;')
    expect(html).toContain('font-weight:bold')
    expect(html).toContain('background:#FFFF00')
  })
})
