import { describe, expect, it } from 'vitest'
import { formatKind, presets } from '../src'

const p = presets('$')

describe('formatKind', () => {
  it('names the preset a code equals', () => {
    expect(formatKind(undefined, p)).toBe('General')
    expect(formatKind('General', p)).toBe('General')
    expect(formatKind(p.currency, p)).toBe('currency')
    expect(formatKind(p.dateTime, p)).toBe('dateTime')
  })

  it('sorts other codes into the nearest kind instead of showing the code', () => {
    expect(formatKind('#,##0', p)).toBe('number')
    expect(formatKind('0', p)).toBe('number')
    expect(formatKind('0.0', p)).toBe('number')
    expect(formatKind('#,##0;[Red]-#,##0', p)).toBe('number')
    expect(formatKind('0%', p)).toBe('percent')
    expect(formatKind('#,##0 "₽"', p)).toBe('currency')
    expect(formatKind('[$€-407] #,##0.00', p)).toBe('currency')
    expect(formatKind('dd.mm.yyyy', p)).toBe('date')
    expect(formatKind('d-mmm-yy', p)).toBe('date')
    expect(formatKind('mmm-yy', p)).toBe('date')
    expect(formatKind('h:mm AM/PM', p)).toBe('time')
    expect(formatKind('[h]:mm:ss', p)).toBe('time')
    expect(formatKind('m/d/yyyy h:mm', p)).toBe('dateTime')
    expect(formatKind('@', p)).toBe('text')
  })

  it('keeps unrecognisable codes custom', () => {
    expect(formatKind('"yes";"no"', p)).toBe('custom')
  })
})
