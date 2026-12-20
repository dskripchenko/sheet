# Быстрый старт

## Установка

```bash
npm install @dskripchenko/sheet vue
```

`vue` — необязательная peer-зависимость: ядро (`@dskripchenko/sheet`) работает без неё, компоненты лежат в `@dskripchenko/sheet/vue`.

## Редактор

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({ version: 1, sheets: [{ name: 'Лист1' }] })
</script>

<template>
  <SheetEditor v-model="book" locale="ru" style="height: 480px" />
</template>
```

`v-model` хранит книгу как JSON. Правки внутри редактора отправляются обратно (с задержкой 250 мс), а новое значение снаружи заменяет книгу. Редактор занимает всю высоту своего блока, поэтому задайте её (свойство `height` или CSS).

Чтобы получить готовый файл, вызовите открытые методы:

```vue
<SheetEditor ref="editor" v-model="book" />
<button @click="download">Сохранить</button>
```

```ts
const editor = ref<InstanceType<typeof SheetEditor>>()
async function download() {
  const bytes = await editor.value!.exportXlsx()
  // Uint8Array с файлом .xlsx
}
```

`SheetView` — тот же компонент, закрытый для редактирования и без панели инструментов.

## Ядро

В ядре нет DOM и зависимостей. Оно читает и пишет файлы, хранит модель и пересчитывает формулы:

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(bytes)   // warnings перечисляет то, что было в файле и не вошло в модель
const session = new Session(workbook)
const sheet = workbook.sheets[0]!

session.setInput(sheet, 0, 0, '=1+2')   // строка 0, столбец 0 — это A1
session.engine.valueAt(sheet, 0, 0)     // 3
session.undo()

const json = session.toJSON()           // обычный JSON
const file = await writeXlsx(session.workbook)
```

Строки и столбцы в API нумеруются с нуля; имена вроде `B7` и `A1:C3` используются в JSON и формулах.

## Темы

Цвета берутся из токенов `@dskripchenko/ui`, если страница их загружает, иначе используется нейтральная светлая палитра. Чтобы оформить один редактор, переопределите переменные на `.dsk-sheet`:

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

Ещё есть переменные `--dsk-sheet-panel`, `--dsk-sheet-muted`, `--dsk-sheet-solid`, `--dsk-sheet-accent-text`, `--dsk-sheet-danger`, `--dsk-sheet-link`. Для тёмной страницы задайте им тёмные значения (или подключите тёмную тему `@dskripchenko/ui`, за которой они следуют).

## Языки

С пакетом поставляются английский, русский, немецкий и китайский (`locale="en"`, `"ru"`, `"de"`, `"zh"`). Отдельные строки меняются через `labels`, а для другого языка можно передать словарь целиком:

```vue
<SheetEditor v-model="book" locale="fr" :labels="fr" />
```

```ts
import { en, type SheetLabels } from '@dskripchenko/sheet/vue'
const fr: SheetLabels = { ...en, undo: 'Annuler', redo: 'Rétablir' /* … */ }
```

Вид чисел, дат и валют задаёт `formatLocale` (разделители десятичных и разрядов, названия месяцев и дней); по умолчанию английский.
