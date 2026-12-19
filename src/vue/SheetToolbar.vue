<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BorderMode } from '../model/session'
import type { SheetController } from './controller'
import { ICONS } from './icons'
import Popover from './Popover.vue'

const props = defineProps<{ ctl: SheetController; groups: readonly string[] }>()
const emit = defineEmits<{ (e: 'open', file: File): void; (e: 'save', kind: 'xlsx' | 'csv'): void }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)
const fileInput = ref<HTMLInputElement>()

const has = (g: string): boolean => props.groups.includes(g)
const ro = computed(() => ctl.readOnly.value)

const style = computed(() => {
  ctl.version.value
  ctl.selection.value
  return ctl.styleAt(ctl.active.row, ctl.active.col)
})

const formatKey = computed(() => {
  const code = style.value.format ?? 'General'
  if (code === 'General') return 'General'
  const found = Object.entries(ctl.presets).find(([, c]) => c === code)
  return found ? found[0] : 'custom'
})

function setFormat(ev: Event): void {
  const key = (ev.target as HTMLSelectElement).value
  if (key === 'custom') return
  ctl.setFormat(key === 'General' ? 'General' : ctl.presets[key as keyof typeof ctl.presets])
  ctl.focus()
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex, 16)
  const mix = (v: number): number => Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount))
  const r = mix((n >> 16) & 255)
  const g = mix((n >> 8) & 255)
  const b = mix(n & 255)
  return ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0').toUpperCase()
}

const HUES = ['980000', 'FF0000', 'FF9900', 'FFFF00', '00FF00', '00FFFF', '4A86E8', '0000FF', '9900FF', 'FF00FF']
const GRAYS = ['000000', '434343', '666666', '999999', 'B7B7B7', 'CCCCCC', 'D9D9D9', 'EFEFEF', 'F3F3F3', 'FFFFFF']
const palette = [GRAYS, ...[0.8, 0.6, 0.4, 0, -0.25].map((a) => HUES.map((h) => shade(h, a)))]

function applyColor(prop: 'color' | 'background', value: string | undefined, close: () => void): void {
  ctl.style({ [prop]: value })
  close()
  ctl.focus()
}

function customColor(prop: 'color' | 'background', ev: Event, close: () => void): void {
  applyColor(prop, (ev.target as HTMLInputElement).value.slice(1).toUpperCase(), close)
}

const BORDERS: { mode: BorderMode; label: () => string }[] = [
  { mode: 'all', label: () => t.value.borderAll },
  { mode: 'outer', label: () => t.value.borderOuter },
  { mode: 'inner', label: () => t.value.borderInner },
  { mode: 'top', label: () => t.value.borderTop },
  { mode: 'bottom', label: () => t.value.borderBottom },
  { mode: 'left', label: () => t.value.borderLeft },
  { mode: 'right', label: () => t.value.borderRight },
  { mode: 'none', label: () => t.value.borderNone },
]

function align(a: 'left' | 'center' | 'right'): void {
  ctl.style({ align: style.value.align === a ? undefined : a })
}

function valign(a: 'top' | 'middle' | 'bottom'): void {
  ctl.style({ valign: style.value.valign === a ? undefined : a })
}

function chooseFile(ev: Event): void {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  if (f) emit('open', f)
  input.value = ''
}

const canUndo = computed(() => (ctl.version.value, ctl.session.canUndo))
const canRedo = computed(() => (ctl.version.value, ctl.session.canRedo))
const filterOn = computed(() => (ctl.version.value, ctl.sheet.value.filter !== undefined))
const frozenOn = computed(() => (ctl.version.value, ctl.sheet.value.freeze.rows + ctl.sheet.value.freeze.cols > 0))
</script>

<template>
  <div class="dsk-sheet__toolbar" role="toolbar" :aria-label="t.grid">
    <template v-if="has('history')">
      <button type="button" class="dsk-sheet__btn" :title="t.undo + ' (Ctrl+Z)'" :aria-label="t.undo" :disabled="ro || !canUndo" @mousedown.prevent @click="ctl.undo()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.undo" /></svg>
      </button>
      <button type="button" class="dsk-sheet__btn" :title="t.redo + ' (Ctrl+Y)'" :aria-label="t.redo" :disabled="ro || !canRedo" @mousedown.prevent @click="ctl.redo()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.redo" /></svg>
      </button>
      <span class="dsk-sheet__vsep" />
    </template>
    <template v-if="has('file')">
      <input ref="fileInput" type="file" class="dsk-sheet__file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" tabindex="-1" @change="chooseFile" />
      <button type="button" class="dsk-sheet__btn" :title="t.open" :aria-label="t.open" @mousedown.prevent @click="fileInput?.click()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.open" /></svg>
      </button>
      <Popover :label="t.save">
        <template #trigger><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.save" /></svg></template>
        <template #default="{ close }">
          <button type="button" class="dsk-sheet__item" @click="(emit('save', 'xlsx'), close())"><span class="dsk-sheet__label">{{ t.saveXlsx }}</span></button>
          <button type="button" class="dsk-sheet__item" @click="(emit('save', 'csv'), close())"><span class="dsk-sheet__label">{{ t.saveCsv }}</span></button>
        </template>
      </Popover>
      <span class="dsk-sheet__vsep" />
    </template>
    <template v-if="has('number')">
      <select class="dsk-sheet__select" :value="formatKey" :disabled="ro" :title="t.numberFormat" :aria-label="t.numberFormat" @change="setFormat">
        <option value="General">{{ t.formatGeneral }}</option>
        <option value="number">{{ t.formatNumber }}</option>
        <option value="currency">{{ t.formatCurrency }}</option>
        <option value="percent">{{ t.formatPercent }}</option>
        <option value="date">{{ t.formatDate }}</option>
        <option value="time">{{ t.formatTime }}</option>
        <option value="dateTime">{{ t.formatDateTime }}</option>
        <option value="text">{{ t.formatText }}</option>
        <option v-if="formatKey === 'custom'" value="custom">{{ style.format }}</option>
      </select>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :title="t.decimalsLess" :aria-label="t.decimalsLess" :disabled="ro" @mousedown.prevent @click="ctl.decimals(-1)">.0</button>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :title="t.decimalsMore" :aria-label="t.decimalsMore" :disabled="ro" @mousedown.prevent @click="ctl.decimals(1)">.00</button>
      <span class="dsk-sheet__vsep" />
    </template>
    <template v-if="has('text')">
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :class="{ 'is-on': style.bold }" :title="t.bold + ' (Ctrl+B)'" :aria-label="t.bold" :aria-pressed="!!style.bold" :disabled="ro" @mousedown.prevent @click="ctl.toggle('bold')"><b>B</b></button>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :class="{ 'is-on': style.italic }" :title="t.italic + ' (Ctrl+I)'" :aria-label="t.italic" :aria-pressed="!!style.italic" :disabled="ro" @mousedown.prevent @click="ctl.toggle('italic')"><i>I</i></button>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :class="{ 'is-on': style.underline }" :title="t.underline + ' (Ctrl+U)'" :aria-label="t.underline" :aria-pressed="!!style.underline" :disabled="ro" @mousedown.prevent @click="ctl.toggle('underline')"><u>U</u></button>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :class="{ 'is-on': style.strike }" :title="t.strike" :aria-label="t.strike" :aria-pressed="!!style.strike" :disabled="ro" @mousedown.prevent @click="ctl.toggle('strike')"><s>S</s></button>
      <Popover :label="t.textColor" :disabled="ro">
        <template #trigger><span class="dsk-sheet__colored"><span class="dsk-sheet__glyph">A</span><span class="dsk-sheet__bar-under" :style="{ background: '#' + (style.color ?? '000000') }" /></span></template>
        <template #default="{ close }">
          <div class="dsk-sheet__palette">
            <button v-for="c in palette.flat()" :key="c" type="button" class="dsk-sheet__sw" :style="{ background: '#' + c }" :title="'#' + c" :aria-label="'#' + c" @click="applyColor('color', c, close)" />
          </div>
          <button type="button" class="dsk-sheet__item" @click="applyColor('color', undefined, close)"><span class="dsk-sheet__label">{{ t.clear }}</span></button>
          <label class="dsk-sheet__opt">{{ t.customColor }} <input type="color" :value="'#' + (style.color ?? '000000')" @change="customColor('color', $event, close)" /></label>
        </template>
      </Popover>
      <Popover :label="t.fillColor" :disabled="ro">
        <template #trigger><span class="dsk-sheet__colored"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.fill" /></svg><span class="dsk-sheet__bar-under" :style="{ background: '#' + (style.background ?? 'FFFFFF') }" /></span></template>
        <template #default="{ close }">
          <div class="dsk-sheet__palette">
            <button v-for="c in palette.flat()" :key="c" type="button" class="dsk-sheet__sw" :style="{ background: '#' + c }" :title="'#' + c" :aria-label="'#' + c" @click="applyColor('background', c, close)" />
          </div>
          <button type="button" class="dsk-sheet__item" @click="applyColor('background', undefined, close)"><span class="dsk-sheet__label">{{ t.clear }}</span></button>
          <label class="dsk-sheet__opt">{{ t.customColor }} <input type="color" :value="'#' + (style.background ?? 'FFFFFF')" @change="customColor('background', $event, close)" /></label>
        </template>
      </Popover>
      <Popover :label="t.borders" :disabled="ro">
        <template #trigger><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.borders" /></svg></template>
        <template #default="{ close }">
          <button v-for="b in BORDERS" :key="b.mode" type="button" class="dsk-sheet__item" @click="(ctl.borders(b.mode), close(), ctl.focus())"><span class="dsk-sheet__label">{{ b.label() }}</span></button>
        </template>
      </Popover>
      <span class="dsk-sheet__vsep" />
    </template>
    <template v-if="has('align')">
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.align === 'left' }" :title="t.alignLeft" :aria-label="t.alignLeft" :disabled="ro" @mousedown.prevent @click="align('left')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.alignLeft" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.align === 'center' }" :title="t.alignCenter" :aria-label="t.alignCenter" :disabled="ro" @mousedown.prevent @click="align('center')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.alignCenter" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.align === 'right' }" :title="t.alignRight" :aria-label="t.alignRight" :disabled="ro" @mousedown.prevent @click="align('right')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.alignRight" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.valign === 'top' }" :title="t.alignTop" :aria-label="t.alignTop" :disabled="ro" @mousedown.prevent @click="valign('top')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.alignTop" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.valign === 'middle' }" :title="t.alignMiddle" :aria-label="t.alignMiddle" :disabled="ro" @mousedown.prevent @click="valign('middle')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.alignMiddle" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.valign === 'bottom' }" :title="t.alignBottom" :aria-label="t.alignBottom" :disabled="ro" @mousedown.prevent @click="valign('bottom')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.alignBottom" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': style.wrap }" :title="t.wrap" :aria-label="t.wrap" :aria-pressed="!!style.wrap" :disabled="ro" @mousedown.prevent @click="ctl.toggle('wrap')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.wrap" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': ctl.isMerged }" :title="ctl.isMerged ? t.unmerge : t.merge" :aria-label="ctl.isMerged ? t.unmerge : t.merge" :disabled="ro" @mousedown.prevent @click="ctl.toggleMerge()"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.merge" /></svg></button>
      <span class="dsk-sheet__vsep" />
    </template>
    <template v-if="has('data')">
      <Popover :label="t.freeze" :active="frozenOn" :disabled="ro">
        <template #trigger><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.freeze" /></svg></template>
        <template #default="{ close }">
          <button type="button" class="dsk-sheet__item" @click="(ctl.freeze('row'), close())"><span class="dsk-sheet__label">{{ t.freezeRow }}</span></button>
          <button type="button" class="dsk-sheet__item" @click="(ctl.freeze('col'), close())"><span class="dsk-sheet__label">{{ t.freezeCol }}</span></button>
          <button type="button" class="dsk-sheet__item" @click="(ctl.freeze('both'), close())"><span class="dsk-sheet__label">{{ t.freezeBoth }}</span></button>
          <button type="button" class="dsk-sheet__item" :disabled="!frozenOn" @click="(ctl.freeze('none'), close())"><span class="dsk-sheet__label">{{ t.unfreeze }}</span></button>
        </template>
      </Popover>
      <button type="button" class="dsk-sheet__btn" :class="{ 'is-on': filterOn }" :title="t.filter" :aria-label="t.filter" :aria-pressed="filterOn" :disabled="ro" @mousedown.prevent @click="ctl.toggleFilter()"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.filter" /></svg></button>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :title="t.sortAsc" :aria-label="t.sortAsc" :disabled="ro" @mousedown.prevent @click="ctl.sortSelection(true)">A&#x2193;</button>
      <button type="button" class="dsk-sheet__btn dsk-sheet__glyph" :title="t.sortDesc" :aria-label="t.sortDesc" :disabled="ro" @mousedown.prevent @click="ctl.sortSelection(false)">Z&#x2193;</button>
      <button type="button" class="dsk-sheet__btn" :title="t.conditionalFormat" :aria-label="t.conditionalFormat" :disabled="ro" @mousedown.prevent @click="ctl.dialog.value = 'conditional'"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.conditional" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :title="t.validation" :aria-label="t.validation" :disabled="ro" @mousedown.prevent @click="ctl.dialog.value = 'validation'"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.validation" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :title="t.insertChart" :aria-label="t.insertChart" :disabled="ro" @mousedown.prevent @click="ctl.openChart(null)"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.chart" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :title="t.link + ' (Ctrl+K)'" :aria-label="t.link" :disabled="ro" @mousedown.prevent @click="ctl.dialog.value = 'link'"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.link" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :title="t.clearFormat" :aria-label="t.clearFormat" :disabled="ro" @mousedown.prevent @click="ctl.clearSelection('formats')"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.clear" /></svg></button>
      <button type="button" class="dsk-sheet__btn" :title="t.find + ' (Ctrl+F)'" :aria-label="t.find" @mousedown.prevent @click="ctl.openFind(false)"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.find" /></svg></button>
    </template>
  </div>
</template>
