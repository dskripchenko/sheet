# @dskripchenko/sheet

> 🌐 [English](../../README.md) · [Deutsch](../de/README.md) · [Русский](../ru/README.md) · **中文**

[![CI](https://github.com/dskripchenko/sheet/actions/workflows/ci.yml/badge.svg)](https://github.com/dskripchenko/sheet/actions/workflows/ci.yml)
[![Conformance](https://github.com/dskripchenko/sheet/actions/workflows/conformance.yml/badge.svg)](https://github.com/dskripchenko/sheet/actions/workflows/conformance.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)

浏览器里的电子表格：带公式、数字格式、图表和真正的 `.xlsx` 导入导出的虚拟化网格，提供 Vue 3 组件，以及无依赖、无 DOM 的纯 TypeScript 内核。MIT 许可，没有付费版本。

它是为嵌入其他产品而做的：管理后台里管理数据的控件、Wiki 页面上的宏、文档里的表格。编辑器做的每一件事都是对模型的一条命令，可以用代码驱动，而模型就是普通 JSON。

## 功能

- **网格。** 虚拟化的行和列、冻结窗格、合并单元格、调整大小、隐藏、选择单元格/行/列、填充柄、复制粘贴（包括与 Excel 和 Google Sheets 互通）、查找替换、排序、筛选、撤销与重做。
- **公式。** 约 160 个函数：数学、文本、逻辑、查找（`XLOOKUP`、`INDEX`/`MATCH`）、日期、统计、财务；区域、绝对引用、其他工作表、定义的名称。
- **格式。** 字体、颜色、边框、对齐、自动换行、数字格式（日期、百分比、货币、分数、条件和颜色）、条件格式（规则、色阶、数据条、图标集）、带下拉列表的数据验证、超链接。
- **图表。** 柱形图、条形图、折线图、面积图、饼图、环形图和散点图随单元格变化，以 SVG 绘制；在编辑器中可以移动、缩放和编辑。
- **文件。** 直接在浏览器中读写 `.xlsx`（无需服务器），包括样式、公式、图表、数据验证和条件格式；CSV 和 TSV 导入导出。输出在 CI 中按 ECMA-376 架构验证，并用 LibreOffice 打开。
- **协作。** 多人编辑同一个工作簿；服务器给修改排序，所有副本收敛一致，可看到他人的光标和选区。内置 HTTP 长轮询；服务端逻辑是一个小巧、与框架无关的类。
- **可嵌入。** 通过 CSS 变量实现浅色和深色主题，英文、俄文、德文和中文界面（每个字符串都可覆盖，可添加语言），只读模式，键盘和屏幕阅读器支持。
- **零依赖。** 内核不导入任何东西；Vue 部分只需要 `vue`。外来的工作簿在限制下读取（压缩炸弹、XML 嵌套、单元格数量）。

## 安装

```bash
npm install @dskripchenko/sheet vue
```

## 快速开始

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({
  version: 1,
  sheets: [{ name: 'Sales', cells: { A1: { v: 'Q1' }, B1: { v: 120 }, B2: { v: 80 }, B3: { f: 'SUM(B1:B2)' } } }],
})
</script>

<template>
  <SheetEditor v-model="book" locale="en" style="height: 480px" />
</template>
```

不使用 Vue：

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(await file.arrayBuffer())
const session = new Session(workbook)
const sheet = workbook.sheets[0]!
session.setInput(sheet, 0, 3, '=SUM(B1:B3)') // D1
session.undo()
const bytes = await writeXlsx(session.workbook)
```

## 文档

| | |
|---|---|
| [入门](getting-started.md) | 安装、编辑器、内核、主题和语言 |
| [编辑器](editor.md) | 属性、事件、方法、键盘、只读模式 |
| [模型](model.md) | 工作簿 JSON、会话及其命令、公式、格式、图表 |
| [文件](files.md) | `.xlsx` 和 CSV：保留什么、不保留什么、限制 |
| [协作](collaboration.md) | Provider、HTTP 约定、服务器、在线状态 |

## 状态

该软件包尚未发布；等它接入为之而做的产品后，才会发布第一个版本。在此之前，以 `main` 分支为准。

## 许可证

[MIT](../../LICENSE)
