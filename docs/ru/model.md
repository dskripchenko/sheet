# Модель

Всё, что делает редактор, идёт через модель, а в модели нет DOM. Её можно читать, менять и сохранять в любой среде JavaScript.

## JSON книги

Книга — обычный JSON. Ячейки хранятся разреженно и адресуются по имени A1; формулы записаны без ведущего `=` рядом со значением, которое они дали в последний раз.

```json
{
  "version": 1,
  "sheets": [
    {
      "name": "Sales",
      "cells": {
        "A1": { "v": "Region", "s": 1 },
        "B1": { "v": 120 },
        "B2": { "v": 80 },
        "B3": { "f": "SUM(B1:B2)", "v": 200 }
      },
      "cols": { "A": { "w": 18 } },
      "merges": ["A5:C5"],
      "freeze": { "rows": 1 },
      "charts": [{ "id": "chart1", "type": "column", "series": [{ "values": "Sales!$B$1:$B$2" }], "at": { "row": 4, "col": 0 }, "w": 480, "h": 288 }]
    }
  ],
  "styles": [{}, { "bold": true, "background": "DDEBF7" }]
}
```

- `styles` — список различных стилей; `s` ячейки — индекс в нём (`0`, стиль по умолчанию, можно не писать).
- У ячейки есть `v` (число, текст или логическое значение), либо `f` (формула) с последним значением, либо `e` (ошибка вроде `#DIV/0!`).
- У листа могут быть `rows`, `cols` (размеры, скрытие), `merges`, `cf` (условное форматирование), `validations`, `links`, `charts`, `freeze`, `filter`, `hidden`, `gridlines` и `tabColor`.
- У книги есть `names` (именованные диапазоны), `date1904` и `props`.

`parseWorkbook(json)` проверяет документ, который мог прийти откуда угодно, и возвращает `Workbook`; на всё неприемлемое (неизвестная версия, слишком много ячеек или листов, неверные ссылки и цвета) бросает `SheetError`. `workbook.toJSON()` пишет книгу обратно.

## Сессия

`Session` — книга в работе: модель, формульный движок и история. Каждый метод, меняющий книгу, — одна транзакция и один шаг отмены. Строки и столбцы нумеруются с нуля.

```ts
import { Session } from '@dskripchenko/sheet'

const s = Session.fromJSON(json)          // или Session.empty(), или new Session(workbook)
const sheet = s.workbook.sheets[0]!

s.setInput(sheet, 0, 1, '=SUM(A1:A9)')    // текст как его набрал бы человек: числа, даты, формулы
s.setValues(sheet, 1, 0, [['a', '1'], ['b', '2']])
s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 3 }, { bold: true, background: 'DDEBF7' })
s.insert(sheet, 'row', 3)                 // ссылки смещаются вместе с ячейками
s.sort(sheet, { r1: 1, c1: 0, r2: 9, c2: 2 }, [{ col: 1, ascending: false }])
s.batch(() => { /* несколько правок, один шаг отмены */ })
s.undo(); s.redo()

s.engine.valueAt(sheet, 0, 1)             // вычисленное значение
s.subscribe((e) => e.cells)               // какие ячейки изменились
```

Методы правки: `setInput`, `setValues`, `clear`, `styleRange`, `setBorders`, `merge`, `unmerge`, `setColWidth`, `setRowHeight`, `setHidden`, `setFreeze`, `setFilter`, `insert`, `remove`, `sort`, `fill`, `copy`, `paste`, `setConditionalFormats`, `setValidations`, `setLink`, `addChart`, `updateChart`, `removeChart`, `addSheet`, `removeSheet`, `renameSheet`, `moveSheet`, `setSheetProp`, `setNames`. Вставка и удаление строк и столбцов, переименование и удаление листов переписывают формулы, именованные диапазоны, проверки данных, условные форматы и ссылки диаграмм.

`SessionOptions`: `historyLimit` (по умолчанию 200 шагов), `trustCached` (оставить значения, уже записанные в файле, вместо пересчёта) и настройки `engine`.

## Формулы

Движок знает около 160 функций:

- **Математика.** `ABS`, `ACOS`, `ASIN`, `ATAN`, `ATAN2`, `CEILING`, `COS`, `DEGREES`, `EVEN`, `EXP`, `FACT`, `FLOOR`, `GCD`, `INT`, `LCM`, `LN`, `LOG`, `LOG10`, `MOD`, `MROUND`, `ODD`, `PI`, `POWER`, `PRODUCT`, `QUOTIENT`, `RADIANS`, `RAND`, `RANDBETWEEN`, `ROUND`, `ROUNDDOWN`, `ROUNDUP`, `SIGN`, `SIN`, `SQRT`, `SUBTOTAL`, `SUM`, `SUMIF`, `SUMIFS`, `SUMPRODUCT`, `SUMSQ`, `TAN`, `TRUNC`
- **Статистика.** `AVERAGE`, `AVERAGEIF`, `AVERAGEIFS`, `CORREL`, `COUNT`, `COUNTA`, `COUNTBLANK`, `COUNTIF`, `COUNTIFS`, `LARGE`, `MAX`, `MAXIFS`, `MEDIAN`, `MIN`, `MINIFS`, `MODE`, `PERCENTILE`, `QUARTILE`, `RANK`, `SMALL`, `STDEV`, `STDEV.P`, `STDEV.S`, `VAR`, `VAR.P`, `VAR.S`
- **Текст.** `CHAR`, `CLEAN`, `CODE`, `CONCAT`, `CONCATENATE`, `EXACT`, `FIND`, `LEFT`, `LEN`, `LOWER`, `MID`, `NUMBERVALUE`, `PROPER`, `REPLACE`, `REPT`, `RIGHT`, `SEARCH`, `SUBSTITUTE`, `T`, `TEXT`, `TEXTJOIN`, `TRIM`, `UNICHAR`, `UNICODE`, `UPPER`, `VALUE`
- **Логика и сведения.** `AND`, `FALSE`, `IF`, `IFERROR`, `IFNA`, `IFS`, `ISBLANK`, `ISERR`, `ISERROR`, `ISEVEN`, `ISLOGICAL`, `ISNA`, `ISNONTEXT`, `ISNUMBER`, `ISODD`, `ISREF`, `ISTEXT`, `N`, `NA`, `NOT`, `OR`, `SWITCH`, `TRUE`, `XOR`
- **Поиск и ссылки.** `ADDRESS`, `CHOOSE`, `COLUMN`, `COLUMNS`, `HLOOKUP`, `INDEX`, `INDIRECT`, `LOOKUP`, `MATCH`, `OFFSET`, `ROW`, `ROWS`, `TRANSPOSE`, `VLOOKUP`, `XLOOKUP`, `XMATCH`
- **Дата и время.** `DATE`, `DATEDIF`, `DATEVALUE`, `DAY`, `DAYS`, `EDATE`, `EOMONTH`, `HOUR`, `MINUTE`, `MONTH`, `NETWORKDAYS`, `NOW`, `SECOND`, `TIME`, `TIMEVALUE`, `TODAY`, `WEEKDAY`, `WEEKNUM`, `WORKDAY`, `YEAR`
- **Финансы.** `FV`, `IRR`, `NPER`, `NPV`, `PMT`, `PV`

Список даёт `FUNCTION_NAMES`. Ссылки бывают относительными и абсолютными, указывать на другие листы (`'Мой лист'!A1`) и использовать именованные диапазоны. Формула, ссылающаяся на себя напрямую или через другие, даёт `#REF!`. Динамические массивы (растекание результата по ячейкам) не поддерживаются.

`parseFormula`, `printFormula`, `mapNodes` и `walk` открывают синтаксическое дерево; `shiftFormula` и `adjustFormula` переписывают ссылки так, как это делают копирование со вставкой и вставка строк.

## Форматы чисел

`formatValue(value, code, options)` выводит число по коду числового формата Excel: `0.00`, `#,##0`, `0%`, `0.00E+00`, `# ?/?`, даты и время (`yyyy-mm-dd`, `h:mm AM/PM`, `[h]:mm`), текстовые секции, условия (`[>100]`), цвета (`[Red]`) и валюту. `isDateFormat` отличает код даты от кода числа. `FormatLocale` задаёт разделители и названия месяцев и дней; `EN` — по умолчанию.

## Проверка данных и условные форматы

Правила — данные листа (`validations`, `cf`), их вычисляют `checkInput`, `listItems`, `validationAt` и `CfEvaluator`. Проверка данных: список (значения или диапазон), целое число, десятичное, дата, время, длина текста, своя формула, с сообщениями об ошибке и подсказками ввода. Условные форматы: правила по значению, выражения, дубликаты и уникальные, наибольшие и наименьшие, выше и ниже среднего, текст, пустые, ошибки, цветовые шкалы, гистограммы и наборы значков.

## Диаграммы

Диаграмма хранит ссылки, а не числа: она перерисовывается при изменении ячеек.

```ts
s.addChart(sheet, {
  id: 'sales',
  type: 'column',                     // column, bar, line, area, pie, doughnut, scatter
  title: 'Продажи по регионам',
  series: [{ nameRef: 'Sales!$B$1', values: 'Sales!$B$2:$B$9', categories: 'Sales!$A$2:$A$9' }],
  at: { row: 11, col: 0 },            // левая верхняя ячейка, при необходимости с dx и dy в пикселях
  w: 480,
  h: 288,
  legend: 'bottom',
})
s.updateChart(sheet, 'sales', { title: '' })   // пустой заголовок убирает его
```

`chartData(workbook, engine, sheet, chart)` возвращает то, что показывает диаграмма (подписи и числа; скрытые строки и столбцы пропускаются), а `renderChart(chart, data, { width, height })` рисует её строкой SVG цвета текста страницы. `seriesFromRange` и `detectOptions` строят ряды по блоку ячеек так, как это делает диалог.

Ограничения: 50 диаграмм на лист, 40 рядов в диаграмме, 5 000 точек в ряду.

## Дельты

Каждая правка — список значений `Delta`: небольших записей о том, что изменилось, со старым и новым значением. Отмена применяет их в обратную сторону; при совместной работе рассылаются вызовы, которые их породили. `session.onDeltas` наблюдает за ними, а `session.applyRemote(deltas)` применяет чужие.
