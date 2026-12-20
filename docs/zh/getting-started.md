# 入门

## 安装

```bash
npm install @dskripchenko/sheet vue
```

`vue` 是可选的对等依赖：内核（`@dskripchenko/sheet`）不需要它，组件位于 `@dskripchenko/sheet/vue`。

## 编辑器

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({ version: 1, sheets: [{ name: 'Sheet1' }] })
</script>

<template>
  <SheetEditor v-model="book" locale="en" style="height: 480px" />
</template>
```

`v-model` 以 JSON 形式保存工作簿。内部的修改会回传（防抖 250 毫秒）；外部给出新值会替换工作簿。编辑器会填满其容器的高度，所以要给它一个高度（`height` 属性或 CSS）。

要交出现成的文件，使用暴露的方法：

```vue
<SheetEditor ref="editor" v-model="book" />
<button @click="download">Save</button>
```

```ts
const editor = ref<InstanceType<typeof SheetEditor>>()
async function download() {
  const bytes = await editor.value!.exportXlsx()
  // 包含 .xlsx 文件的 Uint8Array
}
```

`SheetView` 是同一个组件，锁定为只读且没有工具栏。

## 内核

内核没有 DOM，也没有依赖。它读写文件、保存模型并重新计算公式：

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(bytes)   // warnings 列出文件中有但被丢弃的内容
const session = new Session(workbook)
const sheet = workbook.sheets[0]!

session.setInput(sheet, 0, 0, '=1+2')   // 第 0 行第 0 列是 A1
session.engine.valueAt(sheet, 0, 0)     // 3
session.undo()

const json = session.toJSON()           // 普通 JSON 形式
const file = await writeXlsx(session.workbook)
```

API 中的行和列一律从零开始；`B7`、`A1:C3` 这样的名称用于 JSON 和公式。

## 主题

页面加载了 `@dskripchenko/ui` 的令牌时，颜色取自其中，否则回退到中性的浅色调色板。要给某个编辑器换样式，在 `.dsk-sheet` 上覆盖变量：

```css
.dsk-sheet {
  --dsk-sheet-accent: #0d9488;
  --dsk-sheet-bg: #fff;
  --dsk-sheet-head: #f1f5f9;
  --dsk-sheet-border: #cbd5e1;
  --dsk-sheet-grid: #e2e8f0;
  --dsk-sheet-text: #0f172a;
}
```

其他变量：`--dsk-sheet-panel`、`--dsk-sheet-muted`、`--dsk-sheet-solid`、`--dsk-sheet-accent-text`、`--dsk-sheet-danger`、`--dsk-sheet-link`。深色页面请把它们设为深色值（或加载 `@dskripchenko/ui` 的深色主题，它们会跟随）。

## 语言

软件包自带英文、俄文、德文和中文（`locale="en"`、`"ru"`、`"de"`、`"zh"`）。用 `labels` 修改个别字符串，或为其他语言传入整套字典：

```vue
<SheetEditor v-model="book" locale="fr" :labels="fr" />
```

```ts
import { en, type SheetLabels } from '@dskripchenko/sheet/vue'
const fr: SheetLabels = { ...en, undo: 'Annuler', redo: 'Rétablir' /* … */ }
```

数字、日期和货币的显示遵循 `formatLocale`（小数点和千位分隔符、月份和星期名称）；默认为英文。
