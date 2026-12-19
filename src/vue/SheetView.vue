<script setup lang="ts">
import type { FormatLocale } from '../format/numfmt'
import type { Session } from '../model/session'
import type { WorkbookJSON } from '../model/types'
import type { SheetLabels } from './labels'
import SheetEditor from './SheetEditor.vue'

defineProps<{
  modelValue?: WorkbookJSON
  session?: Session
  locale?: string
  labels?: Partial<SheetLabels>
  formatLocale?: FormatLocale
  tabs?: boolean
  headers?: boolean
  formulaBar?: boolean
  height?: string | number
}>()
</script>

<template>
  <SheetEditor v-bind="$props" :read-only="true" :toolbar="false" :status-bar="false" />
</template>
