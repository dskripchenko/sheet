import { de } from './labels-de'
import { zh } from './labels-zh'

/**
 * Interface strings. English, Russian, German and Chinese ship with the package; a host passes
 * `labels` to override any of them, or a whole dictionary for another
 * language.
 */
export interface SheetLabels {
  undo: string
  redo: string
  bold: string
  italic: string
  underline: string
  strike: string
  textColor: string
  fillColor: string
  borders: string
  borderAll: string
  borderOuter: string
  borderInner: string
  borderTop: string
  borderBottom: string
  borderLeft: string
  borderRight: string
  borderNone: string
  alignLeft: string
  alignCenter: string
  alignRight: string
  alignTop: string
  alignMiddle: string
  alignBottom: string
  wrap: string
  merge: string
  unmerge: string
  numberFormat: string
  formatGeneral: string
  formatNumber: string
  formatCurrency: string
  formatPercent: string
  formatDate: string
  formatTime: string
  formatDateTime: string
  formatText: string
  decimalsMore: string
  decimalsLess: string
  freeze: string
  freezeRow: string
  freezeCol: string
  freezeBoth: string
  unfreeze: string
  filter: string
  sortAsc: string
  sortDesc: string
  clearFormat: string
  formulaBar: string
  nameBox: string
  cut: string
  copy: string
  paste: string
  pasteValues: string
  pasteFormats: string
  insertRowAbove: string
  insertRowBelow: string
  insertColLeft: string
  insertColRight: string
  deleteRows: string
  deleteCols: string
  hideRows: string
  hideCols: string
  showHidden: string
  clearContents: string
  clearAll: string
  resizeColumn: string
  addSheet: string
  renameSheet: string
  deleteSheet: string
  duplicateSheet: string
  hideSheet: string
  sheetColor: string
  moveLeft: string
  moveRight: string
  sheets: string
  count: string
  sum: string
  average: string
  min: string
  max: string
  find: string
  replace: string
  findNext: string
  replaceAll: string
  findPlaceholder: string
  replacePlaceholder: string
  matchCase: string
  noMatches: string
  replaced: (n: number) => string
  conditionalFormat: string
  validation: string
  link: string
  open: string
  saveXlsx: string
  saveCsv: string
  chart: string
  ok: string
  cancel: string
  apply: string
  remove: string
  add: string
  close: string
  filterSearch: string
  selectAll: string
  clear: string
  blanks: string
  invalidFormula: (message: string) => string
  mergedReference: (cell: string, merged: string, anchor: string) => string
  merged: string
  cannotSortMerged: string
  cannotEditLocked: string
  openFailed: (message: string) => string
  connecting: string
  online: string
  offline: (unsent: number) => string
  reloaded: string
  you: string
  openWarnings: (list: string) => string
  grid: string
  dropdown: string
  validationFailed: string
  confirmDeleteSheet: (name: string) => string
  cfCell: string
  cfText: string
  cfExpression: string
  cfDuplicates: string
  cfUnique: string
  cfTop: string
  cfBottom: string
  cfAbove: string
  cfBelow: string
  cfBlanks: string
  cfErrors: string
  cfColorScale: string
  cfDataBar: string
  cfIconSet: string
  opBetween: string
  opNotBetween: string
  opEqual: string
  opNotEqual: string
  opLess: string
  opLessEq: string
  opGreater: string
  opGreaterEq: string
  badRange: string
  rangeLabel: string
  ruleType: string
  condition: string
  value: string
  valueTo: string
  formula: string
  containsText: string
  rank: string
  percent: string
  lowColor: string
  midColor: string
  highColor: string
  barColor: string
  iconSet: string
  reverse: string
  format: string
  stopIfTrue: string
  rules: string
  noRules: string
  moveUp: string
  moveDown: string
  copyOneRange: string
  findPrev: string
  invalidUrl: string
  linkText: string
  linkUrl: string
  linkPlace: string
  linkTip: string
  removeLink: string
  insertChart: string
  chartType: string
  chartColumn: string
  chartBar: string
  chartLine: string
  chartArea: string
  chartPie: string
  chartDoughnut: string
  chartScatter: string
  chartTitle: string
  chartXTitle: string
  chartYTitle: string
  chartLegend: string
  legendRight: string
  legendBottom: string
  legendTop: string
  legendNone: string
  chartStacked: string
  chartSmooth: string
  chartDataRange: string
  chartHeaderRow: string
  chartLabelCol: string
  chartByRows: string
  chartBuild: string
  chartSeries: string
  chartSeriesName: string
  chartSeriesValues: string
  chartSeriesCats: string
  chartAddSeries: string
  chartNeedSeries: string
  pasteBlocked: string
  showSheet: (name: string) => string
  save: string
  customColor: string
  vList: string
  vWhole: string
  vDecimal: string
  vDate: string
  vTime: string
  vLength: string
  vCustom: string
  allow: string
  listItems: string
  listSource: string
  dropdownInCell: string
  allowBlank: string
  errorAlert: string
  alertStop: string
  alertWarning: string
  alertInfo: string
  alertTitle: string
  alertMessage: string
  inputPrompt: string
}

export const en: SheetLabels = {
  undo: 'Undo',
  redo: 'Redo',
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strike: 'Strikethrough',
  textColor: 'Text colour',
  fillColor: 'Fill colour',
  borders: 'Borders',
  borderAll: 'All borders',
  borderOuter: 'Outside borders',
  borderInner: 'Inside borders',
  borderTop: 'Top border',
  borderBottom: 'Bottom border',
  borderLeft: 'Left border',
  borderRight: 'Right border',
  borderNone: 'No borders',
  alignLeft: 'Align left',
  alignCenter: 'Align centre',
  alignRight: 'Align right',
  alignTop: 'Align top',
  alignMiddle: 'Align middle',
  alignBottom: 'Align bottom',
  wrap: 'Wrap text',
  merge: 'Merge cells',
  unmerge: 'Unmerge cells',
  numberFormat: 'Number format',
  formatGeneral: 'General',
  formatNumber: 'Number',
  formatCurrency: 'Currency',
  formatPercent: 'Percent',
  formatDate: 'Date',
  formatTime: 'Time',
  formatDateTime: 'Date and time',
  formatText: 'Plain text',
  decimalsMore: 'More decimal places',
  decimalsLess: 'Fewer decimal places',
  freeze: 'Freeze panes',
  freezeRow: 'Freeze up to this row',
  freezeCol: 'Freeze up to this column',
  freezeBoth: 'Freeze up to this cell',
  unfreeze: 'Unfreeze',
  filter: 'Filter',
  sortAsc: 'Sort A to Z',
  sortDesc: 'Sort Z to A',
  clearFormat: 'Clear formatting',
  formulaBar: 'Formula',
  nameBox: 'Cell or range',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  pasteValues: 'Paste values only',
  pasteFormats: 'Paste formatting only',
  insertRowAbove: 'Insert row above',
  insertRowBelow: 'Insert row below',
  insertColLeft: 'Insert column left',
  insertColRight: 'Insert column right',
  deleteRows: 'Delete rows',
  deleteCols: 'Delete columns',
  hideRows: 'Hide rows',
  hideCols: 'Hide columns',
  showHidden: 'Show hidden',
  clearContents: 'Clear contents',
  clearAll: 'Clear all',
  resizeColumn: 'Fit to data',
  addSheet: 'Add sheet',
  renameSheet: 'Rename',
  deleteSheet: 'Delete',
  duplicateSheet: 'Duplicate',
  hideSheet: 'Hide',
  sheetColor: 'Tab colour',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  sheets: 'Sheets',
  count: 'Count',
  sum: 'Sum',
  average: 'Average',
  min: 'Min',
  max: 'Max',
  find: 'Find',
  replace: 'Replace',
  findNext: 'Find next',
  replaceAll: 'Replace all',
  findPlaceholder: 'Find',
  replacePlaceholder: 'Replace with',
  matchCase: 'Match case',
  noMatches: 'No matches',
  replaced: (n) => `${n} replaced`,
  conditionalFormat: 'Conditional formatting',
  validation: 'Data validation',
  link: 'Link',
  open: 'Open file',
  saveXlsx: 'Download .xlsx',
  saveCsv: 'Download .csv',
  chart: 'Chart',
  ok: 'OK',
  cancel: 'Cancel',
  apply: 'Apply',
  remove: 'Remove',
  add: 'Add',
  close: 'Close',
  filterSearch: 'Search',
  selectAll: 'Select all',
  clear: 'Clear',
  blanks: '(Blanks)',
  invalidFormula: (m) => `The formula is not valid: ${m}`,
  mergedReference: (cell, merged, anchor) => `${cell} is part of the merged cells ${merged}: their value is kept in ${anchor}, so ${cell} is empty`,
  merged: 'Merged cells',
  cannotSortMerged: 'A range with merged cells cannot be sorted',
  cannotEditLocked: 'This sheet is read only',
  openFailed: (m) => `The file could not be opened: ${m}`,
  connecting: 'Connecting\u2026',
  online: 'Online',
  offline: (n) => (n > 0 ? `Offline, ${n} unsent` : 'Offline'),
  reloaded: 'The workbook was out of date and has been loaded again',
  you: 'you',
  openWarnings: (l) => `Some content was not imported: ${l}`,
  grid: 'Spreadsheet',
  dropdown: 'Show choices',
  validationFailed: 'The value is not allowed here',
  confirmDeleteSheet: (n) => `Delete the sheet "${n}"?`,
  cfCell: 'Cell value',
  cfText: 'Text contains',
  cfExpression: 'Formula',
  cfDuplicates: 'Duplicates',
  cfUnique: 'Unique values',
  cfTop: 'Top',
  cfBottom: 'Bottom',
  cfAbove: 'Above average',
  cfBelow: 'Below average',
  cfBlanks: 'Blank cells',
  cfErrors: 'Errors',
  cfColorScale: 'Colour scale',
  cfDataBar: 'Data bar',
  cfIconSet: 'Icon set',
  opBetween: 'between',
  opNotBetween: 'not between',
  opEqual: 'equal to',
  opNotEqual: 'not equal to',
  opLess: 'less than',
  opLessEq: 'less than or equal to',
  opGreater: 'greater than',
  opGreaterEq: 'greater than or equal to',
  badRange: 'That is not a valid range',
  rangeLabel: 'Apply to range',
  ruleType: 'Rule',
  condition: 'Condition',
  value: 'Value',
  valueTo: 'And',
  formula: 'Formula',
  containsText: 'Text',
  rank: 'Count',
  percent: 'Percent',
  lowColor: 'Lowest value',
  midColor: 'Midpoint',
  highColor: 'Highest value',
  barColor: 'Bar colour',
  iconSet: 'Icons',
  reverse: 'Reverse order',
  format: 'Formatting',
  stopIfTrue: 'Stop if true',
  rules: 'Rules',
  noRules: 'No rules yet',
  moveUp: 'Move up',
  moveDown: 'Move down',
  copyOneRange: 'Copying works on one range at a time',
  findPrev: 'Previous',
  invalidUrl: 'Enter an address that starts with http, https or mailto',
  linkText: 'Text to show',
  linkUrl: 'Web address',
  linkPlace: 'Place in this workbook',
  linkTip: 'Tooltip',
  removeLink: 'Remove link',
  insertChart: 'Insert chart',
  chartType: 'Type',
  chartColumn: 'Column',
  chartBar: 'Bar',
  chartLine: 'Line',
  chartArea: 'Area',
  chartPie: 'Pie',
  chartDoughnut: 'Doughnut',
  chartScatter: 'Scatter',
  chartTitle: 'Title',
  chartXTitle: 'Horizontal axis title',
  chartYTitle: 'Vertical axis title',
  chartLegend: 'Legend',
  legendRight: 'Right',
  legendBottom: 'Bottom',
  legendTop: 'Top',
  legendNone: 'None',
  chartStacked: 'Stacked',
  chartSmooth: 'Smooth lines',
  chartDataRange: 'Data range',
  chartHeaderRow: 'First row holds series names',
  chartLabelCol: 'First column holds labels',
  chartByRows: 'Series in rows',
  chartBuild: 'Build series',
  chartSeries: 'Series',
  chartSeriesName: 'Name or cell',
  chartSeriesValues: 'Values',
  chartSeriesCats: 'Labels',
  chartAddSeries: 'Add series',
  chartNeedSeries: 'Add at least one series with values.',
  pasteBlocked: 'The browser did not allow reading the clipboard. Use Ctrl+V',
  showSheet: (n) => `Show "${n}"`,
  save: 'Save',
  customColor: 'Custom',
  vList: 'List',
  vWhole: 'Whole number',
  vDecimal: 'Decimal',
  vDate: 'Date',
  vTime: 'Time',
  vLength: 'Text length',
  vCustom: 'Custom formula',
  allow: 'Allow',
  listItems: 'Items, separated by commas',
  listSource: 'Range with the items',
  dropdownInCell: 'Show a drop-down in the cell',
  allowBlank: 'Ignore blank',
  errorAlert: 'When the value is wrong',
  alertStop: 'Refuse it',
  alertWarning: 'Warn',
  alertInfo: 'Inform',
  alertTitle: 'Title',
  alertMessage: 'Message',
  inputPrompt: 'Hint when the cell is selected',
}

export const ru: SheetLabels = {
  undo: 'Отменить',
  redo: 'Повторить',
  bold: 'Жирный',
  italic: 'Курсив',
  underline: 'Подчёркнутый',
  strike: 'Зачёркнутый',
  textColor: 'Цвет текста',
  fillColor: 'Цвет заливки',
  borders: 'Границы',
  borderAll: 'Все границы',
  borderOuter: 'Внешние границы',
  borderInner: 'Внутренние границы',
  borderTop: 'Верхняя граница',
  borderBottom: 'Нижняя граница',
  borderLeft: 'Левая граница',
  borderRight: 'Правая граница',
  borderNone: 'Без границ',
  alignLeft: 'По левому краю',
  alignCenter: 'По центру',
  alignRight: 'По правому краю',
  alignTop: 'По верхнему краю',
  alignMiddle: 'По середине',
  alignBottom: 'По нижнему краю',
  wrap: 'Перенос текста',
  merge: 'Объединить ячейки',
  unmerge: 'Разъединить ячейки',
  numberFormat: 'Формат числа',
  formatGeneral: 'Общий',
  formatNumber: 'Число',
  formatCurrency: 'Валюта',
  formatPercent: 'Процент',
  formatDate: 'Дата',
  formatTime: 'Время',
  formatDateTime: 'Дата и время',
  formatText: 'Текст',
  decimalsMore: 'Больше знаков после запятой',
  decimalsLess: 'Меньше знаков после запятой',
  freeze: 'Закрепить области',
  freezeRow: 'Закрепить до этой строки',
  freezeCol: 'Закрепить до этого столбца',
  freezeBoth: 'Закрепить до этой ячейки',
  unfreeze: 'Снять закрепление',
  filter: 'Фильтр',
  sortAsc: 'Сортировка от А до Я',
  sortDesc: 'Сортировка от Я до А',
  clearFormat: 'Очистить форматирование',
  formulaBar: 'Формула',
  nameBox: 'Ячейка или диапазон',
  cut: 'Вырезать',
  copy: 'Копировать',
  paste: 'Вставить',
  pasteValues: 'Вставить только значения',
  pasteFormats: 'Вставить только формат',
  insertRowAbove: 'Вставить строку выше',
  insertRowBelow: 'Вставить строку ниже',
  insertColLeft: 'Вставить столбец слева',
  insertColRight: 'Вставить столбец справа',
  deleteRows: 'Удалить строки',
  deleteCols: 'Удалить столбцы',
  hideRows: 'Скрыть строки',
  hideCols: 'Скрыть столбцы',
  showHidden: 'Показать скрытые',
  clearContents: 'Очистить содержимое',
  clearAll: 'Очистить всё',
  resizeColumn: 'По ширине данных',
  addSheet: 'Добавить лист',
  renameSheet: 'Переименовать',
  deleteSheet: 'Удалить',
  duplicateSheet: 'Дублировать',
  hideSheet: 'Скрыть',
  sheetColor: 'Цвет ярлычка',
  moveLeft: 'Сдвинуть влево',
  moveRight: 'Сдвинуть вправо',
  sheets: 'Листы',
  count: 'Количество',
  sum: 'Сумма',
  average: 'Среднее',
  min: 'Мин',
  max: 'Макс',
  find: 'Найти',
  replace: 'Заменить',
  findNext: 'Найти далее',
  replaceAll: 'Заменить все',
  findPlaceholder: 'Найти',
  replacePlaceholder: 'Заменить на',
  matchCase: 'С учётом регистра',
  noMatches: 'Совпадений нет',
  replaced: (n) => `Заменено: ${n}`,
  conditionalFormat: 'Условное форматирование',
  validation: 'Проверка данных',
  link: 'Ссылка',
  open: 'Открыть файл',
  saveXlsx: 'Скачать .xlsx',
  saveCsv: 'Скачать .csv',
  chart: 'Диаграмма',
  ok: 'ОК',
  cancel: 'Отмена',
  apply: 'Применить',
  remove: 'Удалить',
  add: 'Добавить',
  close: 'Закрыть',
  filterSearch: 'Поиск',
  selectAll: 'Выбрать все',
  clear: 'Очистить',
  blanks: '(Пустые)',
  invalidFormula: (m) => `Формула неверна: ${m}`,
  mergedReference: (cell, merged, anchor) => `${cell} входит в объединённые ячейки ${merged}: значение хранится в ${anchor}, а ${cell} пуста`,
  merged: 'Объединённые ячейки',
  cannotSortMerged: 'Диапазон с объединёнными ячейками нельзя сортировать',
  cannotEditLocked: 'Лист доступен только для чтения',
  openFailed: (m) => `Не удалось открыть файл: ${m}`,
  connecting: 'Подключение\u2026',
  online: 'На связи',
  offline: (n) => (n > 0 ? `Нет связи, не отправлено: ${n}` : 'Нет связи'),
  reloaded: 'Книга устарела и загружена заново',
  you: 'вы',
  openWarnings: (l) => `Часть содержимого не импортирована: ${l}`,
  grid: 'Таблица',
  dropdown: 'Показать варианты',
  validationFailed: 'Такое значение здесь не разрешено',
  confirmDeleteSheet: (n) => `Удалить лист «${n}»?`,
  cfCell: 'Значение ячейки',
  cfText: 'Текст содержит',
  cfExpression: 'Формула',
  cfDuplicates: 'Повторяющиеся значения',
  cfUnique: 'Уникальные значения',
  cfTop: 'Наибольшие',
  cfBottom: 'Наименьшие',
  cfAbove: 'Выше среднего',
  cfBelow: 'Ниже среднего',
  cfBlanks: 'Пустые ячейки',
  cfErrors: 'Ошибки',
  cfColorScale: 'Цветовая шкала',
  cfDataBar: 'Гистограмма',
  cfIconSet: 'Набор значков',
  opBetween: 'между',
  opNotBetween: 'вне диапазона',
  opEqual: 'равно',
  opNotEqual: 'не равно',
  opLess: 'меньше',
  opLessEq: 'меньше или равно',
  opGreater: 'больше',
  opGreaterEq: 'больше или равно',
  badRange: 'Некорректный диапазон',
  rangeLabel: 'Диапазон',
  ruleType: 'Правило',
  condition: 'Условие',
  value: 'Значение',
  valueTo: 'И',
  formula: 'Формула',
  containsText: 'Текст',
  rank: 'Количество',
  percent: 'Процент',
  lowColor: 'Наименьшее',
  midColor: 'Среднее',
  highColor: 'Наибольшее',
  barColor: 'Цвет полосы',
  iconSet: 'Значки',
  reverse: 'Обратный порядок',
  format: 'Оформление',
  stopIfTrue: 'Остановить, если истина',
  rules: 'Правила',
  noRules: 'Правил пока нет',
  moveUp: 'Вверх',
  moveDown: 'Вниз',
  copyOneRange: 'Копировать можно только один диапазон',
  findPrev: 'Предыдущее',
  invalidUrl: 'Введите адрес, который начинается с http, https или mailto',
  linkText: 'Текст ссылки',
  linkUrl: 'Адрес в интернете',
  linkPlace: 'Место в этой книге',
  linkTip: 'Подсказка',
  removeLink: 'Удалить ссылку',
  insertChart: 'Вставить диаграмму',
  chartType: 'Тип',
  chartColumn: 'Столбчатая',
  chartBar: 'Линейчатая',
  chartLine: 'График',
  chartArea: 'С областями',
  chartPie: 'Круговая',
  chartDoughnut: 'Кольцевая',
  chartScatter: 'Точечная',
  chartTitle: 'Заголовок',
  chartXTitle: 'Подпись горизонтальной оси',
  chartYTitle: 'Подпись вертикальной оси',
  chartLegend: 'Легенда',
  legendRight: 'Справа',
  legendBottom: 'Снизу',
  legendTop: 'Сверху',
  legendNone: 'Нет',
  chartStacked: 'С накоплением',
  chartSmooth: 'Сглаженные линии',
  chartDataRange: 'Диапазон данных',
  chartHeaderRow: 'Первая строка - названия рядов',
  chartLabelCol: 'Первый столбец - подписи',
  chartByRows: 'Ряды в строках',
  chartBuild: 'Построить ряды',
  chartSeries: 'Ряды данных',
  chartSeriesName: 'Имя или ячейка',
  chartSeriesValues: 'Значения',
  chartSeriesCats: 'Подписи',
  chartAddSeries: 'Добавить ряд',
  chartNeedSeries: 'Добавьте хотя бы один ряд со значениями.',
  pasteBlocked: 'Браузер не разрешил читать буфер обмена. Нажмите Ctrl+V',
  showSheet: (n) => `Показать «${n}»`,
  save: 'Сохранить',
  customColor: 'Другой цвет',
  vList: 'Список',
  vWhole: 'Целое число',
  vDecimal: 'Число',
  vDate: 'Дата',
  vTime: 'Время',
  vLength: 'Длина текста',
  vCustom: 'Формула',
  allow: 'Разрешить',
  listItems: 'Значения через запятую',
  listSource: 'Диапазон со значениями',
  dropdownInCell: 'Показывать список в ячейке',
  allowBlank: 'Пропускать пустые',
  errorAlert: 'Если значение не подходит',
  alertStop: 'Не принимать',
  alertWarning: 'Предупредить',
  alertInfo: 'Сообщить',
  alertTitle: 'Заголовок',
  alertMessage: 'Сообщение',
  inputPrompt: 'Подсказка при выборе ячейки',
}

export const LOCALES: Record<string, SheetLabels> = { en, ru, de, zh }

/** The strings for a language code such as "ru" or "ru-RU", with `overrides` on top. */
export function resolveLabels(locale: string | undefined, overrides?: Partial<SheetLabels>): SheetLabels {
  const code = (locale ?? '').toLowerCase().split(/[-_]/)[0] ?? ''
  return { ...(LOCALES[code] ?? en), ...overrides }
}
