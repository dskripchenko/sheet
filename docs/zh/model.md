# 模型

编辑器做的一切都经由模型，而模型没有 DOM。你可以在任何 JavaScript 环境中读取、修改和保存它。

## 工作簿 JSON

工作簿是普通 JSON。单元格是稀疏的，按其 A1 名称寻址；公式不带开头的 `=`，写在它最近算出的值旁边。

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

- `styles` 是不同样式的列表；单元格的 `s` 是其中的索引（默认的 `0` 可省略）。
- 单元格有 `v`（数字、文本或布尔值），或 `f`（公式）及其最近的值，或 `e`（错误，如 `#DIV/0!`）。
- 工作表还可以带有 `rows`、`cols`（尺寸、隐藏）、`merges`、`cf`（条件格式）、`validations`、`links`、`charts`、`freeze`、`filter`、`hidden`、`gridlines` 和 `tabColor`。
- 工作簿有 `names`（定义的名称）、`date1904` 和 `props`。

`parseWorkbook(json)` 校验可能来自任何地方的文档并返回 `Workbook`；遇到任何不合法的内容（未知版本、单元格或工作表过多、引用或颜色格式错误）会抛出 `SheetError`。`workbook.toJSON()` 把它写回去。

## 会话

`Session` 是正在编辑的工作簿：模型、它的公式引擎和历史。每个修改工作簿的方法都是一次事务，也是一步撤销。行和列从零开始。

```ts
import { Session } from '@dskripchenko/sheet'

const s = Session.fromJSON(json)          // 或 Session.empty()，或 new Session(workbook)
const sheet = s.workbook.sheets[0]!

s.setInput(sheet, 0, 1, '=SUM(A1:A9)')    // 人手输入的文本：数字、日期、公式
s.setValues(sheet, 1, 0, [['a', '1'], ['b', '2']])
s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 3 }, { bold: true, background: 'DDEBF7' })
s.insert(sheet, 'row', 3)                 // 引用随单元格移动
s.sort(sheet, { r1: 1, c1: 0, r2: 9, c2: 2 }, [{ col: 1, ascending: false }])
s.batch(() => { /* 多处修改，一步撤销 */ })
s.undo(); s.redo()

s.engine.valueAt(sheet, 0, 1)             // 计算出的值
s.subscribe((e) => e.cells)               // 哪些单元格变了
```

修改方法：`setInput`、`setValues`、`clear`、`styleRange`、`setBorders`、`merge`、`unmerge`、`setColWidth`、`setRowHeight`、`setHidden`、`setFreeze`、`setFilter`、`insert`、`remove`、`sort`、`fill`、`copy`、`paste`、`setConditionalFormats`、`setValidations`、`setLink`、`addChart`、`updateChart`、`removeChart`、`addSheet`、`removeSheet`、`renameSheet`、`moveSheet`、`setSheetProp`、`setNames`。插入和删除行列、重命名和删除工作表时，会改写公式、定义的名称、数据验证、条件格式和图表引用。

`SessionOptions`：`historyLimit`（默认 200 步）、`trustCached`（保留文件已有的值而不重新计算）以及 `engine` 选项。

## 公式

引擎支持约 160 个函数：

- **数学。** `ABS`、`ACOS`、`ASIN`、`ATAN`、`ATAN2`、`CEILING`、`COS`、`DEGREES`、`EVEN`、`EXP`、`FACT`、`FLOOR`、`GCD`、`INT`、`LCM`、`LN`、`LOG`、`LOG10`、`MOD`、`MROUND`、`ODD`、`PI`、`POWER`、`PRODUCT`、`QUOTIENT`、`RADIANS`、`RAND`、`RANDBETWEEN`、`ROUND`、`ROUNDDOWN`、`ROUNDUP`、`SIGN`、`SIN`、`SQRT`、`SUBTOTAL`、`SUM`、`SUMIF`、`SUMIFS`、`SUMPRODUCT`、`SUMSQ`、`TAN`、`TRUNC`
- **统计。** `AVERAGE`、`AVERAGEIF`、`AVERAGEIFS`、`CORREL`、`COUNT`、`COUNTA`、`COUNTBLANK`、`COUNTIF`、`COUNTIFS`、`LARGE`、`MAX`、`MAXIFS`、`MEDIAN`、`MIN`、`MINIFS`、`MODE`、`PERCENTILE`、`QUARTILE`、`RANK`、`SMALL`、`STDEV`、`STDEV.P`、`STDEV.S`、`VAR`、`VAR.P`、`VAR.S`
- **文本。** `CHAR`、`CLEAN`、`CODE`、`CONCAT`、`CONCATENATE`、`EXACT`、`FIND`、`LEFT`、`LEN`、`LOWER`、`MID`、`NUMBERVALUE`、`PROPER`、`REPLACE`、`REPT`、`RIGHT`、`SEARCH`、`SUBSTITUTE`、`T`、`TEXT`、`TEXTJOIN`、`TRIM`、`UNICHAR`、`UNICODE`、`UPPER`、`VALUE`
- **逻辑与信息。** `AND`、`FALSE`、`IF`、`IFERROR`、`IFNA`、`IFS`、`ISBLANK`、`ISERR`、`ISERROR`、`ISEVEN`、`ISLOGICAL`、`ISNA`、`ISNONTEXT`、`ISNUMBER`、`ISODD`、`ISREF`、`ISTEXT`、`N`、`NA`、`NOT`、`OR`、`SWITCH`、`TRUE`、`XOR`
- **查找与引用。** `ADDRESS`、`CHOOSE`、`COLUMN`、`COLUMNS`、`HLOOKUP`、`INDEX`、`INDIRECT`、`LOOKUP`、`MATCH`、`OFFSET`、`ROW`、`ROWS`、`TRANSPOSE`、`VLOOKUP`、`XLOOKUP`、`XMATCH`
- **日期与时间。** `DATE`、`DATEDIF`、`DATEVALUE`、`DAY`、`DAYS`、`EDATE`、`EOMONTH`、`HOUR`、`MINUTE`、`MONTH`、`NETWORKDAYS`、`NOW`、`SECOND`、`TIME`、`TIMEVALUE`、`TODAY`、`WEEKDAY`、`WEEKNUM`、`WORKDAY`、`YEAR`
- **财务。** `FV`、`IRR`、`NPER`、`NPV`、`PMT`、`PV`

`FUNCTION_NAMES` 列出全部函数。引用可以是相对或绝对的，可指向其他工作表（`'My Sheet'!A1`），也可使用定义的名称。直接或经由其他单元格引用自身的公式结果为 `#REF!`。不支持动态数组（把结果溢出到多个单元格）。

`parseFormula`、`printFormula`、`mapNodes` 和 `walk` 暴露语法树；`shiftFormula` 和 `adjustFormula` 按复制粘贴和插入行时的方式改写引用。

## 数字格式

`formatValue(value, code, options)` 按 Excel 数字格式代码输出数字：`0.00`、`#,##0`、`0%`、`0.00E+00`、`# ?/?`、日期和时间（`yyyy-mm-dd`、`h:mm AM/PM`、`[h]:mm`）、文本段、条件（`[>100]`）、颜色（`[Red]`）和货币。`isDateFormat` 区分日期代码和数字代码。`FormatLocale` 带有小数点和千位分隔符以及月份和星期名称；默认为 `EN`。

## 数据验证与条件格式

规则是工作表的数据（`validations`、`cf`），由 `checkInput`、`listItems`、`validationAt` 和 `CfEvaluator` 求值。数据验证：列表（条目或区域）、整数、小数、日期、时间、文本长度、自定义公式，并带有错误和输入提示。条件格式：数值规则、表达式、重复值和唯一值、最大和最小、高于和低于平均值、文本、空白单元格、错误、色阶、数据条和图标集。

## 图表

图表保存的是引用而不是数字；单元格变化时会重绘。

```ts
s.addChart(sheet, {
  id: 'sales',
  type: 'column',                     // column、bar、line、area、pie、doughnut、scatter
  title: 'Sales by region',
  series: [{ nameRef: 'Sales!$B$1', values: 'Sales!$B$2:$B$9', categories: 'Sales!$A$2:$A$9' }],
  at: { row: 11, col: 0 },            // 左上角单元格，可带像素的 dx 和 dy
  w: 480,
  h: 288,
  legend: 'bottom',
})
s.updateChart(sheet, 'sales', { title: '' })   // 空标题即移除标题
```

`chartData(workbook, engine, sheet, chart)` 返回图表显示的内容（标签和数字；隐藏的行和列被排除），`renderChart(chart, data, { width, height })` 把它绘制为 SVG 字符串，使用页面的文字颜色。`seriesFromRange` 和 `detectOptions` 像对话框一样从一块单元格构建数据系列。

限制：每个工作表 50 个图表，每个图表 40 个数据系列，每个系列 5 000 个点。

## Delta

每次修改都是一组 `Delta`：描述变了什么的小记录，带有旧值和新值。撤销是反向应用它们；协作发送的是产生它们的调用。`session.onDeltas` 可观察它们，`session.applyRemote(deltas)` 应用他人的 delta。
