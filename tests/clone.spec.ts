import { describe, expect, it } from 'vitest'
import { Session } from '../src'
import { clone } from '../src/model/clone'

describe('clone', () => {
  it('copies data that structuredClone refuses (proxies)', () => {
    const rule = new Proxy({ type: 'cell', range: 'A1:A3' }, {})
    expect(() => structuredClone(rule)).toThrow()
    expect(clone(rule)).toEqual({ type: 'cell', range: 'A1:A3' })
  })

  it('serialises a workbook whose input objects are proxies', () => {
    const json = new Proxy(
      {
        version: 1,
        sheets: [{ name: 'S', cells: { A1: { v: 1 } }, validations: [{ range: 'A1', type: 'list', items: ['a'] }] }],
      },
      {},
    )
    const session = Session.fromJSON(json as never)
    expect(session.toJSON().sheets[0]!.validations).toHaveLength(1)
  })
})
