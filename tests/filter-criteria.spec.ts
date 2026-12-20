import { describe, expect, it } from 'vitest'
import { Session } from '../src'
import { applyCriteria, criteriaFromHidden, type FilterCriteria } from '../src/grid/filter'

function table() {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  s.setValues(sheet, 0, 0, [
    ['Region', 'Status'],
    ['North', 'Open'],
    ['South', 'Closed'],
    ['North', 'Closed'],
    ['East', 'Open'],
  ])
  const range = { r1: 0, c1: 0, r2: 4, c2: 1 }
  s.setFilter(sheet, range)
  return { s, sheet, range }
}

describe('criteria worked out from hidden rows', () => {
  it('finds nothing while every row shows', () => {
    const { s, sheet, range } = table()
    expect(criteriaFromHidden(s, sheet, range).size).toBe(0)
  })

  it('finds the values a filter left out', () => {
    const { s, sheet, range } = table()
    applyCriteria(s, sheet, range, new Map([[0, new Set(['South', 'East'])]]) as FilterCriteria)
    const found = criteriaFromHidden(s, sheet, range)
    expect([...(found.get(0) ?? [])].sort()).toEqual(['East', 'South'])
    expect(found.has(1)).toBe(false)
  })

  it('does not count a value that still shows on another row', () => {
    const { s, sheet, range } = table()
    applyCriteria(s, sheet, range, new Map([[1, new Set(['Closed'])]]) as FilterCriteria)
    const found = criteriaFromHidden(s, sheet, range)
    expect([...(found.get(1) ?? [])]).toEqual(['Closed'])
    // North is on a hidden row and on a visible one, so it was not unticked.
    // South only shows on a hidden row, which the rows alone cannot tell from an unticked value.
    expect([...(found.get(0) ?? [])]).toEqual(['South'])
  })

  it('reapplying what was found leaves the rows as they are', () => {
    const { s, sheet, range } = table()
    applyCriteria(s, sheet, range, new Map([[0, new Set(['South'])]]) as FilterCriteria)
    const hidden = () => [1, 2, 3, 4].filter((r) => sheet.isRowHidden(r))
    const before = hidden()
    applyCriteria(s, sheet, range, criteriaFromHidden(s, sheet, range))
    expect(hidden()).toEqual(before)
  })
})
