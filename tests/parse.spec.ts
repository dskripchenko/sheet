import { describe, expect, it } from 'vitest'
import { FormulaSyntaxError, parseFormula, printFormula } from '../src/formula'

const round = (s: string) => printFormula(parseFormula(s))

describe('formula parser', () => {
  it('prints what it parsed', () => {
    for (const s of ['1+2*3', '(1+2)*3', 'SUM(A1:B2,C3)', 'IF(A1>0,"yes","no")', '-A1^2', 'A1&" "&B1', "'My Sheet'!A1+Sheet2!$B$2", 'SUM(A:A)', 'SUM(1:3)', '50%', '{1,2;3,4}', 'IF(A1,,2)', '2^-2', '1-(2-3)', '1-2-3', '2^3^2']) {
      expect(round(s)).toBe(s)
    }
  })

  it('knows precedence and associativity', () => {
    expect(parseFormula('1+2*3')).toEqual({ k: 'bin', op: '+', a: { k: 'num', v: 1 }, b: { k: 'bin', op: '*', a: { k: 'num', v: 2 }, b: { k: 'num', v: 3 } } })
    expect(parseFormula('-2^2')).toMatchObject({ k: 'bin', op: '^', a: { k: 'neg' } })
    expect(parseFormula('1=1&"a"')).toMatchObject({ k: 'bin', op: '=', b: { k: 'bin', op: '&' } })
    expect(round('(1+2)*3')).toBe('(1+2)*3')
    expect(parseFormula('1-2-3')).toMatchObject({ op: '-', a: { op: '-' } })
  })

  it('reads references, anchors and sheets', () => {
    expect(parseFormula('$B$2')).toEqual({ k: 'ref', row: 1, col: 1, rowAbs: true, colAbs: true })
    expect(parseFormula("'It''s'!A1")).toMatchObject({ k: 'ref', sheet: "It's" })
    expect(parseFormula('A1:C5')).toMatchObject({ k: 'range', r1: 0, c1: 0, r2: 4, c2: 2 })
    expect(parseFormula('C5:A1')).toMatchObject({ k: 'range', r1: 0, c1: 0, r2: 4, c2: 2 })
    expect(parseFormula('A:A')).toMatchObject({ k: 'range', r1: 0, r2: 1_048_575 })
    expect(parseFormula('LOG10(100)')).toMatchObject({ k: 'call', name: 'LOG10' })
    expect(parseFormula('Rate*2')).toMatchObject({ k: 'bin', a: { k: 'name', name: 'Rate' } })
    expect(parseFormula('TRUE')).toEqual({ k: 'bool', v: true })
    expect(parseFormula('#N/A')).toEqual({ k: 'err', v: '#N/A' })
    expect(parseFormula('=1')).toEqual({ k: 'num', v: 1 })
  })

  it('numbers', () => {
    expect(parseFormula('1.5e3')).toEqual({ k: 'num', v: 1500 })
    expect(parseFormula('.5')).toEqual({ k: 'num', v: 0.5 })
    expect(parseFormula('"a""b"')).toEqual({ k: 'str', v: 'a"b' })
  })

  it('refuses nonsense with a position', () => {
    for (const s of ['', '1+', '(1', 'SUM(1', '"abc', '1 2', '#WRONG', '1+*2', '{1,2;3}', '@', 'A1:']) {
      expect(() => parseFormula(s), s).toThrow(FormulaSyntaxError)
    }
    expect(() => parseFormula('1+*2')).toThrowError(/Unexpected "\*"/)
    expect(() => parseFormula('('.repeat(100) + '1' + ')'.repeat(100))).toThrow(/nested too deeply/)
  })
})
