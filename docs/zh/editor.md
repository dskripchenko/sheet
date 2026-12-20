# 编辑器

`SheetEditor` 是完整的电子表格：工具栏、编辑栏、网格、工作表标签和状态栏。

## 属性

| 属性 | 类型 | |
|---|---|---|
| `modelValue` | `WorkbookJSON` | 工作簿。修改通过 `update:modelValue` 回传。 |
| `session` | `Session` | 或者传入你持有的会话，直接在其上操作。 |
| `readOnly` | `boolean` | 锁定编辑。仍可选择和复制单元格。 |
| `locale` | `string` | 界面语言：`en` 或 `ru`。 |
| `labels` | `Partial<SheetLabels>` | 覆盖界面字符串。 |
| `formatLocale` | `FormatLocale` | 小数点和千位分隔符、月份和星期名称。 |
| `toolbar` | `boolean \| string[]` | `false` 隐藏；列表选择分组：`history`、`file`、`number`、`text`、`align`、`data`。 |
| `formulaBar` | `boolean` | 显示编辑栏（默认 `true`）。 |
| `tabs` | `boolean` | 显示工作表标签（默认 `true`）。 |
| `statusBar` | `boolean` | 显示所选区域的求和、平均值和计数（默认 `true`）。 |
| `headers` | `boolean` | 显示列字母和行号（默认 `true`）。 |
| `currency` | `string` | 货币按钮所应用的符号。 |
| `fileName` | `string` | 下载时使用的文件名。 |
| `trustCached` | `boolean` | 加载时使用文件中缓存的公式值而不重新计算。 |
| `height` | `string \| number` | 编辑器的高度。 |
| `provider` | `SheetProvider` | 协作；见[协作](collaboration.md)。 |
| `user` | `{ id, name, color }` | 你是谁，用于在线状态。 |

## 事件

| 事件 | 载荷 |
|---|---|
| `update:modelValue` | 以 JSON 表示的工作簿，经防抖。 |
| `change` | 一个 `ChangeEvent`：哪些单元格变了、结构是否变了。 |
| `ready` | `Session`，在编辑器持有会话之后触发。 |
| `error` | 打开或保存文件时的错误。 |
| `status` | 设置了 `provider` 时的连接状态。 |

## 暴露的成员

`controller`、`session`、`toJSON()`、`exportXlsx()`、`exportCsv()` 和 `openFile(file)`。controller 是各组件所绘制的对象：打开的工作表、选区、正在编辑的单元格、对话框。工具栏调用的就是它的方法（`ctl.toggle('bold')`、`ctl.insert('row', false)`、`ctl.openChart(null)`）。

## 用户可以做什么

- **编辑。** 在单元格或编辑栏中输入，`F2` 进入编辑，`Alt+Enter` 换行。输入公式时点击单元格会插入其引用。带列表验证的单元格会出现下拉列表。
- **选择。** 点击、拖动、`Shift` 点击，`Ctrl` 点击选择多个区域；点击表头选择整列或整行；左上角选择全部。
- **移动。** 方向键、`Tab`、`Enter`、`PageUp`/`PageDown`、`Home`、`Ctrl+Home`、`Ctrl+End`，`Ctrl`+方向键跳到数据边缘。
- **格式。** `Ctrl+B`、`Ctrl+I`、`Ctrl+U`、`Ctrl+5`（删除线）、数字格式、颜色、边框、对齐、换行、合并。未手动设置高度的行会随换行文本和大字号自动增高。
- **数据。** 填充柄以及 `Ctrl+D` / `Ctrl+R`、排序、筛选、查找替换（`Ctrl+F`、`Ctrl+H`）、链接（`Ctrl+K`）、条件格式、验证。
- **图表。** 图表按钮打开对话框；选中一块单元格时会建议数据系列。点击图表选中，拖动移动，用手柄缩放，双击编辑，`Delete` 删除。
- **文件。** 打开 `.xlsx` 和 `.csv`；另存为 `.xlsx` 或 CSV。打开后会显示警告，说明文件中有哪些编辑器无法容纳的内容。
- **历史。** `Ctrl+Z`、`Ctrl+Y`。一次用户操作是一步。

## 只读

`readOnly` 锁定的是模型，而不是视图：锁定的编辑器仍可滚动、选择、复制、跟随链接和切换工作表。通过 controller 尝试修改时会显示提示，而不是悄悄失败。

## 尺寸与性能

DOM 中只有可见的单元格加上一圈余量，所以工作表的大小不影响绘制的开销。公式引擎只重新计算依赖于改动的单元格。
