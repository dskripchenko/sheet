import { describe, expect, it } from 'vitest'
import { adjustFormula, renameSheetInFormula, shiftFormula } from '../src/formula/refs'

describe('shiftFormula', () => {
  it('moves relative references and keeps anchored ones', () => {
    expect(shiftFormula('A1+B2', 1, 1)).toBe('B2+C3')
    expect(shiftFormula('$A$1+A$1+$A1', 2, 3)).toBe('$A$1+D$1+$A3')
    expect(shiftFormula('SUM(A1:B2)', 3, 0)).toBe('SUM(A4:B5)')
    expect(shiftFormula("'S 1'!A1", 1, 0)).toBe("'S 1'!A2")
    expect(shiftFormula('SUM(A:A)', 0, 2)).toBe('SUM(C:C)')
    expect(shiftFormula('SUM(1:2)', 5, 0)).toBe('SUM(6:7)')
    expect(shiftFormula('A1', -1, 0)).toBe('#REF!')
    expect(shiftFormula('"A1"&A1', 1, 0)).toBe('"A1"&A2')
    expect(shiftFormula('1+', 1, 0)).toBe('1+')
  })
})

describe('adjustFormula', () => {
  const ins = (f: string, at: number, count = 1, axis: 'row' | 'col' = 'row') => adjustFormula(f, 'S', 'S', { axis, at, count })
  it('inserting', () => {
    expect(ins('A1+A5', 2)).toBe('A1+A6')
    expect(ins('SUM(A1:A5)', 2)).toBe('SUM(A1:A6)')
    expect(ins('SUM(A1:A5)', 0)).toBe('SUM(A2:A6)')
    expect(ins('SUM(A3:A5)', 4)).toBe('SUM(A3:A6)')
    expect(ins('SUM(A3:A5)', 5)).toBe('SUM(A3:A5)')
    expect(ins('A1+C1', 1, 2, 'col')).toBe('A1+E1')
    expect(ins('SUM(A:A)', 3)).toBe('SUM(A:A)')
  })
  it('deleting', () => {
    expect(ins('A5', 1, -2)).toBe('A3')
    expect(ins('A2', 1, -1)).toBe('#REF!')
    expect(ins('SUM(A1:A5)', 1, -2)).toBe('SUM(A1:A3)')
    expect(ins('SUM(A2:A3)', 1, -2)).toBe('SUM(#REF!)')
    expect(ins('SUM(A2:A5)', 0, -3)).toBe('SUM(A1:A2)')
    expect(ins('SUM(A1:A5)', 3, -5)).toBe('SUM(A1:A3)')
    expect(ins('B1', 0, -1, 'col')).toBe('A1')
  })
  it('only touches the sheet that changed', () => {
    expect(adjustFormula('Other!A5+A5', 'S', 'S', { axis: 'row', at: 0, count: 1 })).toBe('Other!A5+A6')
    expect(adjustFormula('Other!A5+A5', 'S', 'Other', { axis: 'row', at: 0, count: 1 })).toBe('Other!A6+A5')
    expect(adjustFormula('S!A5', 'Other', 'S', { axis: 'row', at: 0, count: 1 })).toBe('S!A6')
  })
  it('renames a sheet', () => {
    expect(renameSheetInFormula('Old!A1+SUM(old!B1:B2)+A1', 'Old', 'New sheet')).toBe("'New sheet'!A1+SUM('New sheet'!B1:B2)+A1")
  })
})
