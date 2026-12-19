<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { printRange } from '../formula/ast'
import { parseFormula } from '../formula/parse'
import { currentRegion } from '../grid/region'
import { detectOptions, seriesFromRange, type SeriesOptions } from '../model/chart-range'
import { freshChartId } from '../model/chart'
import { normalise, parseRange, type Range } from '../model/ref'
import { CHART_TYPES, SheetError, type ChartJSON, type ChartSeriesJSON, type ChartType } from '../model/types'
import type { SheetController } from './controller'
import DialogShell from './DialogShell.vue'

const props = defineProps<{ ctl: SheetController }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)
const sheet = ctl.sheet.value
const existing = ctl.chartEditing === null ? undefined : sheet.charts.find((c) => c.id === ctl.chartEditing)

const valueAt = (row: number, col: number): string | number | boolean | null => {
  const v = ctl.session.engine.valueAt(sheet, row, col)
  return v as string | number | boolean | null
}

interface Row {
  name: string
  values: string
  categories: string
  color?: string
}

const rowOf = (s: ChartSeriesJSON): Row => ({ name: s.nameRef ?? s.name ?? '', values: s.values, categories: s.categories ?? '', ...(s.color ? { color: s.color } : {}) })

let region: Range
const sel = ctl.bounded(ctl.activeRange)
if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) region = normalise(sel)
else region = currentRegion(sheet, ctl.active)

const type = ref<ChartType>(existing?.type ?? 'column')
const title = ref(existing?.title ?? '')
const xTitle = ref(existing?.xTitle ?? '')
const yTitle = ref(existing?.yTitle ?? '')
const legend = ref<'right' | 'bottom' | 'top' | 'none'>(existing?.legend ?? 'right')
const stacked = ref(existing?.stacked === true)
const smooth = ref(existing?.smooth === true)
const rangeText = ref(printRangeOf(region))
const opts = reactive<SeriesOptions>(existing ? { header: true, categories: true, byRows: false } : { ...detectOptions(region, valueAt), byRows: false })
const rows = ref<Row[]>(existing ? existing.series.map(rowOf) : seriesFromRange(sheet, region, opts, valueAt).map(rowOf))
const error = ref('')

function printRangeOf(r: Range): string {
  return printRange({ k: 'range', r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2, r1Abs: false, c1Abs: false, r2Abs: false, c2Abs: false })
}

const TYPE_LABEL: Record<ChartType, () => string> = {
  column: () => t.value.chartColumn,
  bar: () => t.value.chartBar,
  line: () => t.value.chartLine,
  area: () => t.value.chartArea,
  pie: () => t.value.chartPie,
  doughnut: () => t.value.chartDoughnut,
  scatter: () => t.value.chartScatter,
}

const round = computed(() => type.value === 'pie' || type.value === 'doughnut')
const canStack = computed(() => type.value === 'column' || type.value === 'bar' || type.value === 'line' || type.value === 'area')
const canSmooth = computed(() => type.value === 'line' || type.value === 'scatter')

function build(): void {
  error.value = ''
  const r = parseRange(rangeText.value.replace(/\$/g, '').replace(/^.*!/, ''))
  if (!r) {
    error.value = t.value.chartNeedSeries
    return
  }
  const g = normalise(r)
  rows.value = seriesFromRange(sheet, g, opts, valueAt).map(rowOf)
}

function detect(): void {
  const r = parseRange(rangeText.value.replace(/\$/g, '').replace(/^.*!/, ''))
  if (!r) return
  Object.assign(opts, detectOptions(normalise(r), valueAt))
  build()
}

/** A reference the person typed, tied to this sheet when it names none, and fixed in place. */
function ref_(text: string): string {
  const s = text.trim()
  const ast = parseFormula(s)
  if (ast.k === 'ref') return printRange({ k: 'range', sheet: ast.sheet ?? sheet.name, r1: ast.row, c1: ast.col, r2: ast.row, c2: ast.col, r1Abs: true, c1Abs: true, r2Abs: true, c2Abs: true })
  if (ast.k === 'range') return printRange({ ...ast, sheet: ast.sheet ?? sheet.name, r1Abs: true, c1Abs: true, r2Abs: true, c2Abs: true })
  throw new SheetError(`"${s}" is not a range`)
}

function isRef(text: string): boolean {
  try {
    const a = parseFormula(text.trim())
    return a.k === 'ref' || a.k === 'range'
  } catch {
    return false
  }
}

function addRow(): void {
  rows.value.push({ name: '', values: '', categories: rows.value[0]?.categories ?? '' })
}

function save(): void {
  error.value = ''
  try {
    const series: ChartSeriesJSON[] = rows.value
      .filter((r) => r.values.trim() !== '')
      .map((r) => {
        const s: ChartSeriesJSON = { values: ref_(r.values) }
        const name = r.name.trim()
        if (name !== '') {
          if (isRef(name)) s.nameRef = ref_(name)
          else s.name = name
        }
        if (r.categories.trim() !== '') s.categories = ref_(r.categories)
        if (r.color) s.color = r.color
        return s
      })
    if (series.length === 0) throw new SheetError(t.value.chartNeedSeries)
    const common = {
      type: type.value,
      title: title.value,
      xTitle: round.value ? '' : xTitle.value,
      yTitle: round.value ? '' : yTitle.value,
      legend: legend.value,
      stacked: canStack.value && stacked.value,
      smooth: canSmooth.value && smooth.value,
      series,
    }
    if (existing) {
      ctl.run(() => ctl.session.updateChart(sheet, existing.id, common))
    } else {
      const at: ChartJSON['at'] = { row: Math.max(sheet.freeze.rows, region.r1), col: Math.max(sheet.freeze.cols, region.c2 + 2) }
      const chart: ChartJSON = { id: freshChartId(sheet.charts), ...common, at, w: 480, h: 288 }
      if (ctl.run(() => ctl.session.addChart(sheet, chart))) ctl.selectedChart.value = chart.id
    }
    emit('close')
  } catch (e) {
    error.value = e instanceof SheetError ? e.message : e instanceof Error ? e.message : String(e)
  }
}

function remove(): void {
  if (existing) ctl.removeChart(existing.id)
  emit('close')
}
</script>

<template>
  <DialogShell :title="existing ? t.chart : t.insertChart" wide @close="emit('close')">
    <section class="dsk-sheet__form">
      <div class="dsk-sheet__cols">
        <label>
          {{ t.chartType }}
          <select v-model="type" class="dsk-sheet__select">
            <option v-for="c in CHART_TYPES" :key="c" :value="c">{{ TYPE_LABEL[c]() }}</option>
          </select>
        </label>
        <label>
          {{ t.chartLegend }}
          <select v-model="legend" class="dsk-sheet__select">
            <option value="right">{{ t.legendRight }}</option>
            <option value="bottom">{{ t.legendBottom }}</option>
            <option value="top">{{ t.legendTop }}</option>
            <option value="none">{{ t.legendNone }}</option>
          </select>
        </label>
      </div>
      <label>{{ t.chartTitle }}<input v-model="title" class="dsk-sheet__field" maxlength="255" /></label>
      <div v-if="!round" class="dsk-sheet__cols">
        <label>{{ t.chartXTitle }}<input v-model="xTitle" class="dsk-sheet__field" maxlength="255" /></label>
        <label>{{ t.chartYTitle }}<input v-model="yTitle" class="dsk-sheet__field" maxlength="255" /></label>
      </div>
      <div class="dsk-sheet__cols">
        <label v-if="canStack" class="dsk-sheet__opt"><input v-model="stacked" type="checkbox" /> {{ t.chartStacked }}</label>
        <label v-if="canSmooth" class="dsk-sheet__opt"><input v-model="smooth" type="checkbox" /> {{ t.chartSmooth }}</label>
      </div>
      <fieldset class="dsk-sheet__fieldset">
        <legend>{{ t.chartDataRange }}</legend>
        <div class="dsk-sheet__cols is-wide-first">
          <input v-model="rangeText" class="dsk-sheet__field" spellcheck="false" :aria-label="t.chartDataRange" @change="detect" />
          <button type="button" class="dsk-sheet__text-btn" @click="build">{{ t.chartBuild }}</button>
        </div>
        <label class="dsk-sheet__opt"><input v-model="opts.header" type="checkbox" /> {{ t.chartHeaderRow }}</label>
        <label class="dsk-sheet__opt"><input v-model="opts.categories" type="checkbox" /> {{ t.chartLabelCol }}</label>
        <label class="dsk-sheet__opt"><input v-model="opts.byRows" type="checkbox" /> {{ t.chartByRows }}</label>
      </fieldset>
      <fieldset class="dsk-sheet__fieldset">
        <legend>{{ t.chartSeries }}</legend>
        <div v-for="(r, i) in rows" :key="i" class="dsk-sheet__seriesrow">
          <input v-model="r.name" class="dsk-sheet__field" :placeholder="t.chartSeriesName" :aria-label="t.chartSeriesName" spellcheck="false" />
          <input v-model="r.values" class="dsk-sheet__field" :placeholder="t.chartSeriesValues" :aria-label="t.chartSeriesValues" spellcheck="false" />
          <input v-model="r.categories" class="dsk-sheet__field" :placeholder="t.chartSeriesCats" :aria-label="t.chartSeriesCats" spellcheck="false" />
          <button type="button" class="dsk-sheet__btn" :aria-label="t.remove" :title="t.remove" @click="rows.splice(i, 1)">&#x2715;</button>
        </div>
        <div><button type="button" class="dsk-sheet__text-btn" @click="addRow">{{ t.chartAddSeries }}</button></div>
      </fieldset>
      <p v-if="error" class="dsk-sheet__error" role="alert">{{ error }}</p>
    </section>
    <template #footer>
      <button v-if="existing" type="button" class="dsk-sheet__text-btn is-danger" @click="remove">{{ t.remove }}</button>
      <button type="button" class="dsk-sheet__text-btn" @click="emit('close')">{{ t.cancel }}</button>
      <button type="button" class="dsk-sheet__text-btn is-primary" @click="save">{{ t.apply }}</button>
    </template>
  </DialogShell>
</template>
