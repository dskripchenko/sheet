<script setup lang="ts">
import { computed, ref } from 'vue'
import { rangeName } from '../model/ref'
import { parseCfRule, parseSqref } from '../model/rules'
import { ICON_SETS, RULE_OPERATORS, SheetError, type CfRuleJSON, type CfType, type IconSetName, type RuleOperator, type StyleJSON } from '../model/types'
import type { SheetController } from './controller'
import DialogShell from './DialogShell.vue'
import { iconGlyph } from './icons'

const props = defineProps<{ ctl: SheetController }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)

const rules = ref<CfRuleJSON[]>(ctl.sheet.value.cf.map((r) => ({ ...r })))
const range = ref(rangeName(ctl.bounded(ctl.activeRange)))
const type = ref<CfType>('cell')
const operator = ref<RuleOperator>('greaterThan')
const a = ref('')
const b = ref('')
const formula = ref('')
const text = ref('')
const rank = ref(10)
const percent = ref(false)
const colors = ref(['F8696B', 'FFEB84', '63BE7B'])
const threeColors = ref(true)
const barColor = ref('638EC6')
const icons = ref<IconSetName>('3Arrows')
const reverse = ref(false)
const stop = ref(false)
const fill = ref('FFC7CE')
const useFill = ref(true)
const font = ref('9C0006')
const useFont = ref(true)
const bold = ref(false)
const error = ref('')

const TYPES: { id: CfType; label: () => string }[] = [
  { id: 'cell', label: () => t.value.cfCell },
  { id: 'text', label: () => t.value.cfText },
  { id: 'expression', label: () => t.value.cfExpression },
  { id: 'duplicates', label: () => t.value.cfDuplicates },
  { id: 'unique', label: () => t.value.cfUnique },
  { id: 'top', label: () => t.value.cfTop },
  { id: 'bottom', label: () => t.value.cfBottom },
  { id: 'aboveAverage', label: () => t.value.cfAbove },
  { id: 'belowAverage', label: () => t.value.cfBelow },
  { id: 'blanks', label: () => t.value.cfBlanks },
  { id: 'errors', label: () => t.value.cfErrors },
  { id: 'colorScale', label: () => t.value.cfColorScale },
  { id: 'dataBar', label: () => t.value.cfDataBar },
  { id: 'iconSet', label: () => t.value.cfIconSet },
]
const OPERATORS: Record<RuleOperator, () => string> = {
  between: () => t.value.opBetween,
  notBetween: () => t.value.opNotBetween,
  equal: () => t.value.opEqual,
  notEqual: () => t.value.opNotEqual,
  lessThan: () => t.value.opLess,
  lessThanOrEqual: () => t.value.opLessEq,
  greaterThan: () => t.value.opGreater,
  greaterThanOrEqual: () => t.value.opGreaterEq,
}

const styled = computed(() => !['colorScale', 'dataBar', 'iconSet'].includes(type.value))

function summary(r: CfRuleJSON): string {
  const name = TYPES.find((x) => x.id === r.type)?.label() ?? r.type
  const detail = r.type === 'cell' ? ` ${OPERATORS[r.operator ?? 'equal']().toLowerCase()} ${r.a ?? ''}${r.b ? ' ; ' + r.b : ''}` : r.type === 'text' ? ` "${r.text ?? ''}"` : r.type === 'expression' ? ` =${r.formula ?? ''}` : r.type === 'top' || r.type === 'bottom' ? ` ${r.rank ?? 10}${r.percent ? '%' : ''}` : ''
  return `${r.range}: ${name}${detail}`
}

function build(): CfRuleJSON {
  const r: CfRuleJSON = { range: range.value, type: type.value }
  if (type.value === 'cell') {
    r.operator = operator.value
    r.a = a.value
    if (operator.value === 'between' || operator.value === 'notBetween') r.b = b.value
  } else if (type.value === 'expression') r.formula = formula.value
  else if (type.value === 'text') r.text = text.value
  else if (type.value === 'top' || type.value === 'bottom') {
    r.rank = rank.value
    if (percent.value) r.percent = true
  } else if (type.value === 'colorScale') r.colors = threeColors.value ? [...colors.value] : [colors.value[0]!, colors.value[2]!]
  else if (type.value === 'dataBar') r.color = barColor.value
  else if (type.value === 'iconSet') {
    r.icons = icons.value
    if (reverse.value) r.reverse = true
  }
  if (styled.value) {
    const s: StyleJSON = {}
    if (useFill.value) s.background = fill.value
    if (useFont.value) s.color = font.value
    if (bold.value) s.bold = true
    r.style = s
  }
  if (stop.value) r.stop = true
  return r
}

function add(): void {
  error.value = ''
  try {
    if (!parseSqref(range.value)) throw new SheetError(t.value.badRange)
    rules.value = [parseCfRule(build(), 0), ...rules.value]
  } catch (e) {
    error.value = e instanceof SheetError ? e.message : String(e)
  }
}

function move(i: number, d: number): void {
  const list = [...rules.value]
  const j = i + d
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j]!, list[i]!]
  rules.value = list
}

function save(): void {
  ctl.run(() => ctl.session.setConditionalFormats(ctl.sheet.value, rules.value))
  emit('close')
}

const hex = (v: string): string => '#' + v
const unhex = (e: Event): string => (e.target as HTMLInputElement).value.slice(1).toUpperCase()
const hasB = computed(() => operator.value === 'between' || operator.value === 'notBetween')
</script>

<template>
  <DialogShell :title="t.conditionalFormat" wide @close="emit('close')">
    <section class="dsk-sheet__form">
      <label>{{ t.rangeLabel }}<input v-model="range" class="dsk-sheet__field" spellcheck="false" /></label>
      <label>
        {{ t.ruleType }}
        <select v-model="type" class="dsk-sheet__select">
          <option v-for="x in TYPES" :key="x.id" :value="x.id">{{ x.label() }}</option>
        </select>
      </label>
      <template v-if="type === 'cell'">
        <label>
          {{ t.condition }}
          <select v-model="operator" class="dsk-sheet__select">
            <option v-for="o in RULE_OPERATORS" :key="o" :value="o">{{ OPERATORS[o]() }}</option>
          </select>
        </label>
        <label>{{ t.value }}<input v-model="a" class="dsk-sheet__field" spellcheck="false" /></label>
        <label v-if="hasB">{{ t.valueTo }}<input v-model="b" class="dsk-sheet__field" spellcheck="false" /></label>
      </template>
      <label v-else-if="type === 'expression'">{{ t.formula }}<input v-model="formula" class="dsk-sheet__field" placeholder="A1>B1" spellcheck="false" /></label>
      <label v-else-if="type === 'text'">{{ t.containsText }}<input v-model="text" class="dsk-sheet__field" spellcheck="false" /></label>
      <template v-else-if="type === 'top' || type === 'bottom'">
        <label>{{ t.rank }}<input v-model.number="rank" type="number" min="1" class="dsk-sheet__field" /></label>
        <label class="dsk-sheet__opt"><input v-model="percent" type="checkbox" /> {{ t.percent }}</label>
      </template>
      <template v-else-if="type === 'colorScale'">
        <label class="dsk-sheet__opt">{{ t.lowColor }}<input type="color" :value="hex(colors[0]!)" @change="colors[0] = unhex($event)" /></label>
        <label class="dsk-sheet__opt"><input v-model="threeColors" type="checkbox" />{{ t.midColor }}<input type="color" :disabled="!threeColors" :value="hex(colors[1]!)" @change="colors[1] = unhex($event)" /></label>
        <label class="dsk-sheet__opt">{{ t.highColor }}<input type="color" :value="hex(colors[2]!)" @change="colors[2] = unhex($event)" /></label>
      </template>
      <label v-else-if="type === 'dataBar'" class="dsk-sheet__opt">{{ t.barColor }}<input type="color" :value="hex(barColor)" @change="barColor = unhex($event)" /></label>
      <template v-else-if="type === 'iconSet'">
        <label>
          {{ t.iconSet }}
          <select v-model="icons" class="dsk-sheet__select">
            <option v-for="s in ICON_SETS" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
        <span class="dsk-sheet__iconpreview">
          <span v-for="i in Number(icons[0])" :key="i" :style="{ color: iconGlyph(icons, i - 1).color }">{{ iconGlyph(icons, i - 1).glyph }}</span>
        </span>
        <label class="dsk-sheet__opt"><input v-model="reverse" type="checkbox" /> {{ t.reverse }}</label>
      </template>
      <fieldset v-if="styled" class="dsk-sheet__fieldset">
        <legend>{{ t.format }}</legend>
        <label class="dsk-sheet__opt"><input v-model="useFill" type="checkbox" />{{ t.fillColor }}<input type="color" :value="hex(fill)" @change="fill = unhex($event)" /></label>
        <label class="dsk-sheet__opt"><input v-model="useFont" type="checkbox" />{{ t.textColor }}<input type="color" :value="hex(font)" @change="font = unhex($event)" /></label>
        <label class="dsk-sheet__opt"><input v-model="bold" type="checkbox" />{{ t.bold }}</label>
      </fieldset>
      <label class="dsk-sheet__opt"><input v-model="stop" type="checkbox" /> {{ t.stopIfTrue }}</label>
      <p v-if="error" class="dsk-sheet__error" role="alert">{{ error }}</p>
      <div><button type="button" class="dsk-sheet__text-btn" @click="add">{{ t.add }}</button></div>
    </section>
    <h3 class="dsk-sheet__subhead">{{ t.rules }}</h3>
    <p v-if="!rules.length" class="dsk-sheet__muted">{{ t.noRules }}</p>
    <ol class="dsk-sheet__rules">
      <li v-for="(r, i) in rules" :key="i">
        <span class="dsk-sheet__ruletext">{{ summary(r) }}</span>
        <button type="button" class="dsk-sheet__btn" :aria-label="t.moveUp" :disabled="i === 0" @click="move(i, -1)">&#x25B2;</button>
        <button type="button" class="dsk-sheet__btn" :aria-label="t.moveDown" :disabled="i === rules.length - 1" @click="move(i, 1)">&#x25BC;</button>
        <button type="button" class="dsk-sheet__btn" :aria-label="t.remove" @click="rules.splice(i, 1)">&#x2715;</button>
      </li>
    </ol>
    <template #footer>
      <button type="button" class="dsk-sheet__text-btn" @click="emit('close')">{{ t.cancel }}</button>
      <button type="button" class="dsk-sheet__text-btn is-primary" @click="save">{{ t.apply }}</button>
    </template>
  </DialogShell>
</template>
