import { describe, expect, it } from 'vitest'
import { formatGeneral, formatValue, isDateFormat } from '../src/format/numfmt'
import { partsToSerial, serialToParts } from '../src/format/serial'

const f = (v: number | string | boolean, code: string) => formatValue(v, code).text

describe('number formats', () => {
  it('General', () => {
    expect(formatGeneral(0)).toBe('0')
    expect(formatGeneral(12)).toBe('12')
    expect(formatGeneral(-1.5)).toBe('-1.5')
    expect(formatGeneral(0.1 + 0.2)).toBe('0.3')
    expect(formatGeneral(123456789.123)).toBe('123456789.1')
    expect(formatGeneral(1234567890123)).toBe('1.23457E+12')
    expect(formatGeneral(0.000000001234)).toBe('1.234E-09')
    expect(formatGeneral(0.00001234)).toBe('1.234E-05')
    expect(formatGeneral(0.0001234)).toBe('0.0001234')
    expect(f(3.14159, 'General')).toBe('3.14159')
  })

  it('digits, decimals and rounding on the decimal text', () => {
    expect(f(1234.567, '0')).toBe('1235')
    expect(f(1.005, '0.00')).toBe('1.01')
    expect(f(2.5, '0')).toBe('3')
    expect(f(0.5, '#.00')).toBe('.50')
    expect(f(0, '#.##')).toBe('.')
    expect(f(5, '000')).toBe('005')
    expect(f(3.1, '0.0#')).toBe('3.1')
    expect(f(3.14159, '0.0#')).toBe('3.14')
    expect(f(7, '0.0?')).toBe('7.0 ')
    expect(f(0.999, '0.0')).toBe('1.0')
    expect(f(999.999, '0.00')).toBe('1000.00')
  })

  it('thousands, scaling and percent', () => {
    expect(f(1234567.891, '#,##0.00')).toBe('1,234,567.89')
    expect(f(1234, '#,##0')).toBe('1,234')
    expect(f(12, '#,##0')).toBe('12')
    expect(f(5, '0,000')).toBe('0,005')
    expect(f(1234567, '0,')).toBe('1235')
    expect(f(1234567, '0.0,,')).toBe('1.2')
    expect(f(0.256, '0%')).toBe('26%')
    expect(f(0.12345, '0.00%')).toBe('12.35%')
  })

  it('literals and sections', () => {
    expect(f(1234.5, '"$"#,##0.00')).toBe('$1,234.50')
    expect(f(5, '0 "units"')).toBe('5 units')
    expect(f(-5, '#,##0;(#,##0)')).toBe('(5)')
    expect(f(5, '#,##0;(#,##0)')).toBe('5')
    expect(f(0, '0;-0;"zero"')).toBe('zero')
    expect(f(-3, '0')).toBe('-3')
    expect(f(-3, '0;0')).toBe('3')
    expect(f(1234, '[$€-407]#,##0')).toBe('€1,234')
    expect(f('abc', '@')).toBe('abc')
    expect(f('abc', '"Name: "@')).toBe('Name: abc')
    expect(f('abc', '0.00')).toBe('abc')
    expect(f(true, '0')).toBe('TRUE')
    expect(f(-0.001, '0.00')).toBe('0.00')
  })

  it('colours and conditions', () => {
    expect(formatValue(-5, '0;[Red]-0')).toEqual({ text: '-5', color: 'FF0000' })
    expect(f(150, '[>100]"big";"small"')).toBe('big')
    expect(f(50, '[>100]"big";"small"')).toBe('small')
  })

  it('scientific', () => {
    expect(f(12345.678, '0.00E+00')).toBe('1.23E+04')
    expect(f(0.000123, '0.0E+0')).toBe('1.2E-4')
    expect(f(9.999, '0.0E+00')).toBe('1.0E+01')
    expect(f(0, '0.00E+00')).toBe('0.00E+00')
  })

  it('fractions', () => {
    expect(f(1.5, '# ?/?')).toBe('1 1/2')
    expect(f(0.333333, '# ?/?')).toBe(' 1/3')
    expect(f(2, '# ?/?')).toBe('2    ')
    expect(f(1.25, '# ??/??')).toBe('1  1/4 ')
    expect(f(0.75, '?/?')).toBe('3/4')
    expect(f(1.3, '# ?/8')).toBe('1 2/8')
  })

  it('dates and times', () => {
    const d = partsToSerial(2024, 3, 5, 14, 7, 9)!
    expect(f(d, 'yyyy-mm-dd')).toBe('2024-03-05')
    expect(f(d, 'd/m/yy')).toBe('5/3/24')
    expect(f(d, 'dddd, mmmm d, yyyy')).toBe('Tuesday, March 5, 2024')
    expect(f(d, 'ddd mmm')).toBe('Tue Mar')
    expect(f(d, 'h:mm:ss')).toBe('14:07:09')
    expect(f(d, 'h:mm AM/PM')).toBe('2:07 PM')
    expect(f(d, 'hh:mm A/P')).toBe('02:07 P')
    expect(f(d, 'mm/dd/yyyy hh:mm')).toBe('03/05/2024 14:07')
    expect(f(d, 'mmmmm')).toBe('M')
    expect(f(0.5, 'h AM/PM')).toBe('12 PM')
    expect(f(0.999999, 'hh:mm:ss')).toBe('00:00:00')
    expect(f(0.99999, 'hh:mm:ss')).toBe('23:59:59')
    expect(f(1.5, '[h]:mm')).toBe('36:00')
    expect(f(0.0123, 'mm:ss.00')).toBe('17:42.72')
    expect(formatValue(-1, 'yyyy-mm-dd')).toEqual({ text: '', overflow: true })
    expect(isDateFormat('yyyy-mm-dd')).toBe(true)
    expect(isDateFormat('0.00')).toBe(false)
    expect(isDateFormat('[Red]0;-0')).toBe(false)
    expect(isDateFormat('General')).toBe(false)
    expect(isDateFormat('h:mm')).toBe(true)
    expect(isDateFormat('"d"0')).toBe(false)
  })

  it('1900 and 1904 date systems', () => {
    expect(serialToParts(1)).toMatchObject({ year: 1900, month: 1, day: 1 })
    expect(serialToParts(59)).toMatchObject({ year: 1900, month: 2, day: 28 })
    expect(serialToParts(60)).toMatchObject({ year: 1900, month: 2, day: 29 })
    expect(serialToParts(61)).toMatchObject({ year: 1900, month: 3, day: 1 })
    expect(serialToParts(45000)).toMatchObject({ year: 2023, month: 3, day: 15 })
    expect(serialToParts(0, true)).toMatchObject({ year: 1904, month: 1, day: 1 })
    expect(partsToSerial(1900, 2, 28)).toBe(59)
    expect(partsToSerial(1900, 3, 1)).toBe(61)
    expect(partsToSerial(2023, 3, 15)).toBe(45000)
    expect(partsToSerial(1904, 1, 1, 0, 0, 0, true)).toBe(0)
    expect(partsToSerial(2023, 2, 30)).toBeDefined()
    expect(serialToParts(-1)).toBeUndefined()
  })
})
