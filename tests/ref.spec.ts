import { describe, expect, it } from 'vitest'
import { colIndex, colName, keyOf, parseCell, parseRange, posOfKey, rangeName } from '../src/model/ref'

describe('references', () => {
  it('converts columns both ways', () => {
    expect(colName(0)).toBe('A')
    expect(colName(25)).toBe('Z')
    expect(colName(26)).toBe('AA')
    expect(colName(701)).toBe('ZZ')
    expect(colName(702)).toBe('AAA')
    expect(colName(16383)).toBe('XFD')
    for (const c of [0, 1, 25, 26, 51, 52, 701, 702, 16383]) expect(colIndex(colName(c))).toBe(c)
    expect(colIndex('XFE')).toBeUndefined()
    expect(colIndex('A1')).toBeUndefined()
    expect(() => colName(16384)).toThrow(RangeError)
  })

  it('parses cells with and without anchors', () => {
    expect(parseCell('B2')).toEqual({ row: 1, col: 1, colAbs: false, rowAbs: false })
    expect(parseCell('$AA$10')).toEqual({ row: 9, col: 26, colAbs: true, rowAbs: true })
    expect(parseCell('A0')).toBeUndefined()
    expect(parseCell('A1048577')).toBeUndefined()
    expect(parseCell('XFE1')).toBeUndefined()
    expect(parseCell('SUM')).toBeUndefined()
  })

  it('parses ranges, normalises corners and whole columns', () => {
    expect(parseRange('C5:A1')).toEqual({ r1: 0, c1: 0, r2: 4, c2: 2 })
    expect(parseRange('B2')).toEqual({ r1: 1, c1: 1, r2: 1, c2: 1 })
    expect(parseRange('A:C')).toEqual({ r1: 0, c1: 0, r2: 1_048_575, c2: 2 })
    expect(parseRange('2:3')).toEqual({ r1: 1, c1: 0, r2: 2, c2: 16_383 })
    expect(parseRange('A1:B2:C3')).toBeUndefined()
    expect(parseRange('x')).toBeUndefined()
    expect(rangeName({ r1: 0, c1: 0, r2: 4, c2: 2 })).toBe('A1:C5')
    expect(rangeName({ r1: 3, c1: 3, r2: 3, c2: 3 })).toBe('D4')
  })

  it('keys are reversible', () => {
    for (const [r, c] of [[0, 0], [5, 16383], [1_048_575, 16_383], [123, 45]] as const) {
      expect(posOfKey(keyOf(r, c))).toEqual({ row: r, col: c })
    }
  })
})
