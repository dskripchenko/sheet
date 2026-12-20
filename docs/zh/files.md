# 文件

文件在浏览器或 Node 中读写，不需要服务器。

## .xlsx

```ts
import { readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(arrayBuffer)
const bytes = await writeXlsx(workbook, { timestamp: Date.now() })   // 一个 Uint8Array
```

`readXlsx` 返回工作簿和 `warnings` 列表：文件中有、但模型无法容纳因而被丢弃的内容。打开文件后，编辑器会显示这些警告。给 `writeXlsx` 传入 `timestamp`，同一个工作簿就会得到相同的字节。

### 读写的内容

| | |
|---|---|
| 值和公式 | 数字、文本、布尔值、错误；公式连同其最近的值 |
| 样式 | 字体、颜色（包括主题色和色调）、填充、边框、对齐、换行、缩进、数字格式 |
| 布局 | 列宽和行高、隐藏的行和列、合并单元格、冻结窗格、自动筛选区域、标签颜色、网格线 |
| 规则 | 条件格式（单元格规则、表达式、最大和最小、平均值、重复值、文本、色阶、数据条、图标集）和数据验证（列表、数字、日期、长度、自定义公式） |
| 链接 | 外部和内部超链接 |
| 名称 | 定义的名称，包括工作表级名称 |
| 图表 | 柱形图、条形图、折线图、面积图、饼图、环形图和散点图，含数据系列引用、标题、图例、坐标轴标题、堆叠和平滑标志以及位置 |

### 被丢弃的内容

读取时会带警告跳过：图片、批注和批注线程、数据透视表、宏、其他类型的图表（雷达、气泡、股价、3D；组合图只保留第一种类型）、数据不是本工作簿区域的图表，以及筛选条件（被筛选隐藏的行保持隐藏，筛选菜单会根据这些行推断哪些项被取消勾选）。写入时同样不会产生这些。单元格的旋转会被保存，但编辑器不绘制。

Excel 以 `_xlfn.` 前缀保存的函数（`XLOOKUP`、`TEXTJOIN`、`IFS` 等）读写时都带该前缀。

### 限制

文件在被信任之前会先检查：压缩包条目最多 10 000 个，单个部件和解压后的总量分别最多 256 MiB 和 512 MiB，500 万个单元格，255 个工作表，XML 嵌套深度有限。加密文件和 Zip64 压缩包会被拒绝。可以用 `readXlsx(bytes, { limits: { maxTotalBytes: … } })` 调整 zip 限制。

### 按标准检验

软件包的输出在 CI 中按 ECMA-376 架构验证，工作簿（包括图表）由 LibreOffice 打开并转换。见 `.github/workflows/conformance.yml`。

## CSV 和 TSV

```ts
import { csvToWorkbook, sheetToDelimited, detectDelimiter } from '@dskripchenko/sheet'

const wb = csvToWorkbook(text, { delimiter: detectDelimiter(text), infer: true })
const csv = sheetToDelimited(wb.sheets[0]!, { delimiter: ';', formatted: true })
```

导入会识别数字、日期和布尔值（`infer: false` 则全部保留为文本）。以 `=` 开头的文本**不会**作为公式执行，除非你传入 `formulas: true`。导出写出单元格显示的内容（`formatted: true`，默认），并在电子表格会当作公式执行的文本前加一个撇号（`guard: true`），因此下载的文件在 Excel 中打开时不会执行任何东西。

在编辑器中，工具栏的文件按钮可打开 `.xlsx` 和 `.csv`（以及 `.tsv`），并保存为 `.xlsx` 或 `.csv`；组件提供 `exportXlsx()` 和 `exportCsv()`。
