import type { IconSetName } from '../model/types'

export interface IconGlyph {
  glyph: string
  color: string
}

const RED = '#d9423b'
const AMBER = '#e6a100'
const GREEN = '#2e9e4f'
const GRAY = '#8a8f98'

/** The icon a conditional format shows: `index` counts from the lowest value. */
export function iconGlyph(set: IconSetName, index: number): IconGlyph {
  const count = Number(set[0])
  const i = Math.max(0, Math.min(count - 1, index))
  const top = i === count - 1
  const bottom = i === 0
  switch (set) {
    case '3Arrows':
    case '4Arrows':
    case '5Arrows':
      return { glyph: top ? '\u25B2' : bottom ? '\u25BC' : '\u25B6', color: top ? GREEN : bottom ? RED : AMBER }
    case '3ArrowsGray':
      return { glyph: top ? '\u25B2' : bottom ? '\u25BC' : '\u25B6', color: GRAY }
    case '3Flags':
      return { glyph: '\u2691', color: top ? GREEN : bottom ? RED : AMBER }
    case '3TrafficLights1':
      return { glyph: '\u25CF', color: top ? GREEN : bottom ? RED : AMBER }
    case '3Signs':
      return { glyph: top ? '\u25CF' : bottom ? '\u25C6' : '\u25B2', color: top ? GREEN : bottom ? RED : AMBER }
    case '3Symbols':
      return { glyph: top ? '\u2714' : bottom ? '\u2716' : '!', color: top ? GREEN : bottom ? RED : AMBER }
    case '4Rating':
    case '5Rating':
    case '5Quarters':
      return { glyph: ['\u25CB', '\u25D4', '\u25D1', '\u25D5', '\u25CF'][Math.round((i / (count - 1)) * 4)]!, color: GRAY }
  }
}

/** Stroke icons for the toolbar, drawn on a 24 by 24 grid. */
export const ICONS: Record<string, string> = {
  undo: 'M9 14 4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  alignLeft: 'M4 6h16 M4 10h10 M4 14h16 M4 18h10',
  alignCenter: 'M4 6h16 M7 10h10 M4 14h16 M7 18h10',
  alignRight: 'M4 6h16 M10 10h10 M4 14h16 M10 18h10',
  alignTop: 'M4 4h16 M12 20V8 M8 12l4-4 4 4',
  alignMiddle: 'M4 12h16 M12 3v6 M9 6l3 3 3-3 M12 21v-6 M9 18l3-3 3 3',
  alignBottom: 'M4 20h16 M12 4v12 M8 12l4 4 4-4',
  wrap: 'M4 6h16 M4 12h12a3 3 0 0 1 0 6h-4 M14 15.5 12 18l2 2.5 M4 18h4',
  merge: 'M4 5v14 M20 5v14 M8 12h8 M8 12l3-3 M8 12l3 3 M16 12l-3-3 M16 12l-3 3',
  borders: 'M4 4h16v16H4z M12 4v16 M4 12h16',
  fill: 'm5 13 7-8 7 8-7 6z M19 17.5c0 1.3-1 2.5-1 2.5s-1-1.2-1-2.5a1 1 0 0 1 2 0',
  freeze: 'M4 4h16v16H4z M4 10h16 M10 4v16',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z',
  conditional: 'M5 20V11 M12 20V4 M19 20v-6',
  validation: 'M4 4h16v16H4z M8 12l3 3 5-6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M21 21l-5-5',
  open: 'M12 15V3 M7 8l5-5 5 5 M4 21h16',
  save: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  chart: 'M4 20h16 M7 16v-5 M12 16V6 M17 16v-8',
  plus: 'M12 5v14 M5 12h14',
  clear: 'M5 19 19 5 M7 7h10 M12 7v10',
  chevron: 'm6 9 6 6 6-6',
  sheets: 'M4 4h16v16H4z M4 9h16 M9 4v16',
}
