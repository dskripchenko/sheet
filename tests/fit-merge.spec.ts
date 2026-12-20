import { describe, expect, it } from 'vitest'
import { formatGeneral, formatGeneralFit } from '../src/format/numfmt'
import { parseRange, Session } from '../src'
import { SheetController } from '../src/vue/controller'
import { en } from '../src/vue/labels'

const R = (s: string) => parseRange(s)!
const chars = (n: number) => (s: string) => s.length <= n

describe('General in a narrow cell', () => {
  it('keeps the whole text when it fits', () => {
    expect(formatGeneralFit(48023 / 2345, chars(11))).toBe(formatGeneral(48023 / 2345))
  })

  it('gives up decimals until it fits', () => {
    expect(formatGeneralFit(48023 / 2345, chars(8))).toBe('20.47889')
    expect(formatGeneralFit(48023 / 2345, chars(5))).toBe('20.48')
    expect(formatGeneralFit(48023 / 2345, chars(2))).toBe('20')
    expect(formatGeneralFit(-48023 / 2345, chars(7))).toBe('-20.479')
  })

  it('uses the locale decimal sign', () => {
    expect(formatGeneralFit(20.478891, chars(5), { decimal: ',', thousands: ' ', currency: '$' } as never)).toBe('20,48')
  })

  it('turns to scientific for a whole part that is too long, and to hashes when even that fails', () => {
    expect(formatGeneralFit(123456789, chars(7))).toBe('1.2E+08')
    expect(formatGeneralFit(123456789, chars(2))).toBeUndefined()
  })

  it('does not round a small number to zero', () => {
    expect(formatGeneralFit(0.00012345, chars(4))).not.toBe('0')
  })
})

describe('a formula that reads an empty part of merged cells', () => {
  function make() {
    const s = Session.empty()
    const sh = s.workbook.sheets[0]!
    const ctl = new SheetController(s, { labels: en })
    const put = (ref: string, text: string) => {
      const r = R(ref)
      s.setInput(sh, r.r1, r.c1, text)
    }
    put('J9', '45678')
    put('K9', '2345')
    put('J10', '=J9+K9')
    s.merge(sh, R('J10:K10'))
    const type = (ref: string, text: string) => {
      const r = R(ref)
      ctl.select({ ...ctl.selection.value, active: { row: r.r1, col: r.c1 }, anchor: { row: r.r1, col: r.c1 }, ranges: [R(ref)] } as never)
      ctl.startEdit({ text })
      ctl.commitEdit(null)
    }
    return { ctl, type }
  }

  it('says where the value is', () => {
    const { ctl, type } = make()
    type('J11', '=K10/K9')
    expect(ctl.message.value).toBe('K10 is part of the merged cells J10:K10: their value is kept in J10, so K10 is empty')
    ctl.dispose()
  })

  it('stays quiet when the formula reads the first cell', () => {
    const { ctl, type } = make()
    type('J11', '=J10/K9')
    expect(ctl.message.value).toBe('')
    ctl.dispose()
  })
})
