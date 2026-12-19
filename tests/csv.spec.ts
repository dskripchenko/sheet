import { describe, expect, it } from 'vitest'
import { csvToWorkbook, detectDelimiter, parseDelimited, parseRange, sheetToDelimited, Workbook } from '../src'

describe('csv', () => {
  it('parses quotes, embedded line breaks and doubled quotes', () => {
    expect(parseDelimited('a,"b,c","d ""q""\nx"\r\n1,2,3\r\n')).toEqual([
      ['a', 'b,c', 'd "q"\nx'],
      ['1', '2', '3'],
    ])
  })

  it('keeps empty fields and a final empty field', () => {
    expect(parseDelimited('a,,\n,b,')).toEqual([
      ['a', '', ''],
      ['', 'b', ''],
    ])
  })

  it('drops a byte order mark', () => {
    expect(parseDelimited('\uFEFFa;b')).toEqual([['a', 'b']])
  })

  it('detects the delimiter', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';')
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t')
    expect(detectDelimiter('"a;b",c\n1,2')).toBe(',')
  })

  it('imports typed values and refuses formulas by default', () => {
    const wb = csvToWorkbook('n,t,d,b,f\n12.5,hello,2024-01-31,TRUE,=1+1')
    const s = wb.sheets[0]!
    expect(s.get(1, 0)!.v).toBe(12.5)
    expect(s.get(1, 1)!.v).toBe('hello')
    expect(typeof s.get(1, 2)!.v).toBe('number')
    expect(s.get(1, 3)!.v).toBe(true)
    expect(s.get(1, 4)).toMatchObject({ v: '=1+1' })
    expect(s.get(1, 4)!.f).toBeUndefined()
  })

  it('exports with quoting and guards text that would run as a formula', () => {
    const wb = Workbook.empty()
    const s = wb.sheets[0]!
    s.set(0, 0, { s: 0, v: 'a,b' })
    s.set(0, 1, { s: 0, v: '=cmd()' })
    s.set(0, 2, { s: 0, v: -5 })
    s.set(1, 0, { s: 0, v: 'say "hi"' })
    expect(sheetToDelimited(wb, s)).toBe('"a,b",\'=cmd(),-5\r\n"say ""hi""",,')
    expect(sheetToDelimited(wb, s, { guard: false, range: parseRange('B1')! })).toBe('=cmd()')
  })

  it('round-trips', () => {
    const text = 'a,b\n1,"x\ny"\n'
    const wb = csvToWorkbook(text)
    expect(sheetToDelimited(wb, wb.sheets[0]!, { eol: '\n' })).toBe('a,b\n1,"x\ny"')
  })
})
