import { describe, expect, it } from 'vitest'
import { GridLayout, Session, advance, expandMerges, extendTo, jump, move, selectCell, parseRange } from '../src'

function setup(cells: Record<string, string> = {}): { s: Session; layout: GridLayout } {
  const s = Session.empty()
  const sh = s.workbook.sheets[0]!
  for (const [ref, text] of Object.entries(cells)) {
    const r = parseRange(ref)!
    s.setInput(sh, r.r1, r.c1, text)
  }
  return { s, layout: new GridLayout(sh) }
}

describe('layout', () => {
  it('places columns and rows by their sizes and finds them by pixel', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    s.setColWidth(sh, [1], 20)
    s.setRowHeight(sh, [0], 30)
    layout.refresh()
    expect(layout.colX(0)).toBe(0)
    expect(layout.colWidth(0)).toBe(64)
    expect(layout.colX(2)).toBe(64 + 140)
    expect(layout.colAt(70)).toBe(1)
    expect(layout.colAt(64 + 140)).toBe(2)
    expect(layout.rowHeight(0)).toBe(40)
    expect(layout.rowAt(41)).toBe(1)
    expect(layout.rowAt(-5)).toBe(0)
  })

  it('gives hidden rows and columns no room', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    s.setHidden(sh, 'col', [1], true)
    s.setHidden(sh, 'row', [2], true)
    layout.refresh()
    expect(layout.colWidth(1)).toBe(0)
    expect(layout.colX(2)).toBe(layout.colX(1))
    expect(layout.rowAt(layout.rowY(2) + 1)).toBe(3)
    expect(layout.visibleCol(1)).toBe(2)
    expect(layout.visibleRow(2, -1)).toBe(1)
  })

  it('makes room past the content and grows on request', () => {
    const { s, layout } = setup({ AA200: 'x' })
    expect(layout.rows).toBeGreaterThan(200)
    expect(layout.cols).toBeGreaterThan(27)
    const rows = layout.rows
    layout.grow(50, 0)
    expect(layout.rows).toBe(rows + 50)
    void s
  })
})

describe('selection', () => {
  it('moves by cell and extends from the anchor', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    let sel = selectCell(sh, { row: 2, col: 2 })
    sel = move(sel, sh, layout, 1, 0, false)
    expect(sel.active).toEqual({ row: 3, col: 2 })
    sel = move(sel, sh, layout, 0, 1, true)
    sel = move(sel, sh, layout, 1, 0, true)
    expect(sel.ranges).toEqual([{ r1: 3, c1: 2, r2: 4, c2: 3 }])
    expect(sel.active).toEqual({ row: 3, col: 2 })
  })

  it('stops at the edges', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    expect(move(selectCell(sh, { row: 0, col: 0 }), sh, layout, -1, -1, false).active).toEqual({ row: 0, col: 0 })
  })

  it('treats a merged region as one cell', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    s.merge(sh, parseRange('B2:C3')!)
    expect(expandMerges(sh, parseRange('C3')!)).toEqual(parseRange('B2:C3'))
    const sel = selectCell(sh, { row: 2, col: 2 })
    expect(sel.active).toEqual({ row: 1, col: 1 })
    expect(move(sel, sh, layout, 1, 0, false).active).toEqual({ row: 3, col: 1 })
    expect(move(sel, sh, layout, 0, 1, false).active).toEqual({ row: 1, col: 3 })
    expect(extendTo(selectCell(sh, { row: 0, col: 0 }), sh, { row: 1, col: 1 }).ranges[0]).toEqual(parseRange('A1:C3'))
  })

  it('skips hidden rows', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    s.setHidden(sh, 'row', [1, 2], true)
    layout.refresh()
    expect(move(selectCell(sh, { row: 0, col: 0 }), sh, layout, 1, 0, false).active.row).toBe(3)
  })

  it('jumps along runs of data like Ctrl and an arrow', () => {
    const { s, layout } = setup({ A1: '1', A2: '2', A3: '3', A6: '9' })
    const sh = s.workbook.sheets[0]!
    expect(jump(sh, layout, { row: 0, col: 0 }, 1, 0)).toEqual({ row: 2, col: 0 })
    expect(jump(sh, layout, { row: 2, col: 0 }, 1, 0)).toEqual({ row: 5, col: 0 })
    expect(jump(sh, layout, { row: 5, col: 0 }, 1, 0).row).toBe(layout.rows - 1)
    expect(jump(sh, layout, { row: 5, col: 0 }, -1, 0)).toEqual({ row: 2, col: 0 })
    expect(jump(sh, layout, { row: 0, col: 0 }, 0, 1).col).toBe(layout.cols - 1)
  })

  it('walks through a selection with Enter and Tab', () => {
    const { s, layout } = setup()
    const sh = s.workbook.sheets[0]!
    let sel = extendTo(selectCell(sh, { row: 0, col: 0 }), sh, { row: 1, col: 1 })
    sel = advance(sel, sh, layout, 'row', false)
    expect(sel.active).toEqual({ row: 1, col: 0 })
    sel = advance(sel, sh, layout, 'row', false)
    expect(sel.active).toEqual({ row: 0, col: 1 })
    sel = advance(sel, sh, layout, 'col', false)
    expect(sel.active).toEqual({ row: 1, col: 0 })
    expect(sel.ranges).toEqual([parseRange('A1:B2')])
  })
})
