import type { Range } from '../model/ref'

/**
 * A rectangle of cells drawn in its own layer. The grid has four: the body,
 * the frozen rows, the frozen columns and the frozen corner; the last three
 * also carry the headers. Indices are inclusive; a pane with `r2 < r1` or
 * `c2 < c1` holds no cells.
 */
export interface Pane {
  key: 'main' | 'top' | 'left' | 'corner'
  r1: number
  r2: number
  c1: number
  c2: number
}

export function paneRange(p: Pane): Range {
  return { r1: p.r1, c1: p.c1, r2: p.r2, c2: p.c2 }
}

export function isEmpty(p: Pane): boolean {
  return p.r2 < p.r1 || p.c2 < p.c1
}
