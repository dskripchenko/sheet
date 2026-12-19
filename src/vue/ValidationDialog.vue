<script setup lang="ts">
import { computed, ref } from 'vue'
import { rangeName } from '../model/ref'
import { parseValidation } from '../model/rules'
import { RULE_OPERATORS, SheetError, VALIDATION_TYPES, type RuleOperator, type ValidationJSON, type ValidationType } from '../model/types'
import { validationAt } from '../model/validation'
import type { SheetController } from './controller'
import DialogShell from './DialogShell.vue'

const props = defineProps<{ ctl: SheetController }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)

const existing = validationAt(ctl.sheet.value, ctl.active.row, ctl.active.col)
const type = ref<ValidationType>(existing?.type ?? 'list')
const operator = ref<RuleOperator>(existing?.operator ?? 'between')
const a = ref(existing?.a ?? '')
const b = ref(existing?.b ?? '')
const listMode = ref<'items' | 'source'>(existing?.source ? 'source' : 'items')
const items = ref(existing?.items?.join(', ') ?? '')
const source = ref(existing?.source ?? '')
const allowBlank = ref(existing?.allowBlank !== false)
const dropdown = ref(existing?.dropdown !== false)
const errStyle = ref<'stop' | 'warning' | 'information'>(existing?.error?.style ?? 'stop')
const errTitle = ref(existing?.error?.title ?? '')
const errMessage = ref(existing?.error?.message ?? '')
const promptTitle = ref(existing?.prompt?.title ?? '')
const promptMessage = ref(existing?.prompt?.message ?? '')
const error = ref('')

const TYPE_LABEL: Record<ValidationType, () => string> = {
  list: () => t.value.vList,
  whole: () => t.value.vWhole,
  decimal: () => t.value.vDecimal,
  date: () => t.value.vDate,
  time: () => t.value.vTime,
  length: () => t.value.vLength,
  custom: () => t.value.vCustom,
}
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
const hasB = computed(() => operator.value === 'between' || operator.value === 'notBetween')
const range = existing ? existing.range : rangeName(ctl.bounded(ctl.activeRange))

function save(): void {
  error.value = ''
  const rule: ValidationJSON = { range, type: type.value }
  if (type.value === 'list') {
    if (listMode.value === 'items') rule.items = items.value.split(',').map((s) => s.trim()).filter((s) => s !== '')
    else rule.source = source.value.replace(/^=/, '')
    if (!dropdown.value) rule.dropdown = false
  } else if (type.value === 'custom') rule.a = a.value.replace(/^=/, '')
  else {
    rule.operator = operator.value
    rule.a = a.value
    if (hasB.value) rule.b = b.value
  }
  if (!allowBlank.value) rule.allowBlank = false
  if (errMessage.value) rule.error = { message: errMessage.value, style: errStyle.value, ...(errTitle.value ? { title: errTitle.value } : {}) }
  if (promptMessage.value) rule.prompt = { message: promptMessage.value, ...(promptTitle.value ? { title: promptTitle.value } : {}) }
  try {
    const checked = parseValidation(rule, 0)
    const others = ctl.sheet.value.validations.filter((v) => v !== existing)
    ctl.run(() => ctl.session.setValidations(ctl.sheet.value, [checked, ...others]))
    emit('close')
  } catch (e) {
    error.value = e instanceof SheetError ? e.message : String(e)
  }
}

function remove(): void {
  ctl.run(() => ctl.session.setValidations(ctl.sheet.value, ctl.sheet.value.validations.filter((v) => v !== existing)))
  emit('close')
}
</script>

<template>
  <DialogShell :title="t.validation" @close="emit('close')">
    <section class="dsk-sheet__form">
      <label>{{ t.rangeLabel }}<input class="dsk-sheet__field" :value="range" readonly /></label>
      <label>
        {{ t.allow }}
        <select v-model="type" class="dsk-sheet__select">
          <option v-for="v in VALIDATION_TYPES" :key="v" :value="v">{{ TYPE_LABEL[v]() }}</option>
        </select>
      </label>
      <template v-if="type === 'list'">
        <label class="dsk-sheet__opt"><input v-model="listMode" type="radio" value="items" /> {{ t.listItems }}</label>
        <input v-model="items" class="dsk-sheet__field" :disabled="listMode !== 'items'" placeholder="A, B, C" spellcheck="false" />
        <label class="dsk-sheet__opt"><input v-model="listMode" type="radio" value="source" /> {{ t.listSource }}</label>
        <input v-model="source" class="dsk-sheet__field" :disabled="listMode !== 'source'" placeholder="Sheet2!A1:A9" spellcheck="false" />
        <label class="dsk-sheet__opt"><input v-model="dropdown" type="checkbox" /> {{ t.dropdownInCell }}</label>
      </template>
      <template v-else-if="type === 'custom'">
        <label>{{ t.formula }}<input v-model="a" class="dsk-sheet__field" placeholder="A1>0" spellcheck="false" /></label>
      </template>
      <template v-else>
        <label>
          {{ t.condition }}
          <select v-model="operator" class="dsk-sheet__select">
            <option v-for="o in RULE_OPERATORS" :key="o" :value="o">{{ OPERATORS[o]() }}</option>
          </select>
        </label>
        <label>{{ t.value }}<input v-model="a" class="dsk-sheet__field" spellcheck="false" /></label>
        <label v-if="hasB">{{ t.valueTo }}<input v-model="b" class="dsk-sheet__field" spellcheck="false" /></label>
      </template>
      <label class="dsk-sheet__opt"><input v-model="allowBlank" type="checkbox" /> {{ t.allowBlank }}</label>
      <fieldset class="dsk-sheet__fieldset">
        <legend>{{ t.errorAlert }}</legend>
        <select v-model="errStyle" class="dsk-sheet__select" :aria-label="t.errorAlert">
          <option value="stop">{{ t.alertStop }}</option>
          <option value="warning">{{ t.alertWarning }}</option>
          <option value="information">{{ t.alertInfo }}</option>
        </select>
        <input v-model="errTitle" class="dsk-sheet__field" :placeholder="t.alertTitle" :aria-label="t.alertTitle" />
        <input v-model="errMessage" class="dsk-sheet__field" :placeholder="t.alertMessage" :aria-label="t.alertMessage" />
      </fieldset>
      <fieldset class="dsk-sheet__fieldset">
        <legend>{{ t.inputPrompt }}</legend>
        <input v-model="promptTitle" class="dsk-sheet__field" :placeholder="t.alertTitle" :aria-label="t.alertTitle" />
        <input v-model="promptMessage" class="dsk-sheet__field" :placeholder="t.alertMessage" :aria-label="t.alertMessage" />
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
