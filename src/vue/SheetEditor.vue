<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import { csvToWorkbook, sheetToDelimited } from '../codec/csv'
import { readXlsx } from '../codec/xlsx-read'
import { writeXlsx } from '../codec/xlsx-write'
import type { FormatLocale } from '../format/numfmt'
import { Session, type ChangeEvent } from '../model/session'
import type { WorkbookJSON } from '../model/types'
import CfDialog from './CfDialog.vue'
import { SheetController } from './controller'
import FindBar from './FindBar.vue'
import FormulaBar from './FormulaBar.vue'
import { resolveLabels, type SheetLabels } from './labels'
import LinkDialog from './LinkDialog.vue'
import SheetGrid from './SheetGrid.vue'
import SheetMenu from './SheetMenu.vue'
import SheetTabs from './SheetTabs.vue'
import SheetToolbar from './SheetToolbar.vue'
import ValidationDialog from './ValidationDialog.vue'

const ALL_TOOLS = ['history', 'file', 'number', 'text', 'align', 'data'] as const

const props = withDefaults(
  defineProps<{
    /** The workbook as JSON. Changes made inside are sent back with `update:modelValue`. */
    modelValue?: WorkbookJSON
    /** Or a session you already hold, to work on it directly. */
    session?: Session
    readOnly?: boolean
    /** A language code for the interface: "en" and "ru" ship with the package. */
    locale?: string
    labels?: Partial<SheetLabels>
    formatLocale?: FormatLocale
    /** `false` hides the toolbar; a list picks groups: history, file, number, text, align, data. */
    toolbar?: boolean | readonly string[]
    formulaBar?: boolean
    tabs?: boolean
    statusBar?: boolean
    headers?: boolean
    /** The symbol the currency button writes. */
    currency?: string
    /** Used for downloads, without extension. */
    fileName?: string
    /** Keep the values saved in formulas instead of calculating them on opening. */
    trustCached?: boolean
    height?: string | number
  }>(),
  { toolbar: true, formulaBar: true, tabs: true, statusBar: true, headers: true, fileName: 'workbook', height: '100%' },
)

const emit = defineEmits<{
  'update:modelValue': [workbook: WorkbookJSON]
  change: [event: ChangeEvent]
  ready: [session: Session]
  error: [error: Error]
}>()

function createSession(): Session {
  try {
    if (props.session) return props.session
    return props.modelValue ? Session.fromJSON(props.modelValue, { trustCached: props.trustCached }) : Session.empty()
  } catch (e) {
    emit('error', e instanceof Error ? e : new Error(String(e)))
    return Session.empty()
  }
}

const dictionary = computed(() => resolveLabels(props.locale ?? (typeof document !== 'undefined' ? document.documentElement.lang : undefined), props.labels))

function createController(session: Session): SheetController {
  return new SheetController(session, { labels: dictionary.value, readOnly: props.readOnly, formatLocale: props.formatLocale, currency: props.currency })
}

const ctl = shallowRef<SheetController>(createController(createSession()))
const generation = ref(0)
let lastEmitted: WorkbookJSON | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function load(session: Session): void {
  ctl.value = createController(session)
  generation.value++
  emit('ready', session)
}

watch(
  ctl,
  (c, _old, onCleanup) => {
    const off = c.session.subscribe((e) => {
      emit('change', e)
      clearTimeout(timer)
      timer = setTimeout(() => {
        lastEmitted = c.session.toJSON()
        emit('update:modelValue', lastEmitted)
      }, 250)
    })
    onCleanup(() => {
      off()
      c.dispose()
    })
  },
  { immediate: true },
)

emit('ready', ctl.value.session)

watch(
  () => props.modelValue,
  (v) => {
    if (v && toRaw(v) !== lastEmitted) load(Session.fromJSON(v, { trustCached: props.trustCached }))
  },
)
watch(
  () => props.session,
  (s) => {
    if (s && s !== ctl.value.session) load(s)
  },
)
watch(
  () => props.readOnly,
  (v) => (ctl.value.readOnly.value = v === true),
)
watch(dictionary, (d) => (ctl.value.labels = d))
watch(
  () => props.formatLocale,
  (f) => {
    ctl.value.formatLocale = f
    ctl.value.version.value++
  },
)

onBeforeUnmount(() => clearTimeout(timer))

const tools = computed(() => (props.toolbar === false ? [] : props.toolbar === true ? ALL_TOOLS : props.toolbar))
const cssHeight = computed(() => (typeof props.height === 'number' ? props.height + 'px' : props.height))

const stats = computed(() => {
  ctl.value.version.value
  ctl.value.selection.value
  const s = ctl.value.status()
  if (!s) return ''
  const t = ctl.value.labels
  const fmt = new Intl.NumberFormat(props.locale, { maximumFractionDigits: 4 })
  const parts = [`${t.count}: ${s.count}`]
  if (s.numbers) parts.push(`${t.sum}: ${fmt.format(s.sum)}`, `${t.average}: ${fmt.format(s.sum / s.numbers)}`, `${t.min}: ${fmt.format(s.min)}`, `${t.max}: ${fmt.format(s.max)}`)
  return parts.join('   ')
})

// Files

async function openFile(file: File): Promise<void> {
  try {
    const bytes = await file.arrayBuffer()
    const name = file.name.toLowerCase()
    let session: Session
    if (/\.(csv|tsv|txt)$/.test(name)) session = new Session(csvToWorkbook(new TextDecoder().decode(bytes)))
    else {
      const result = await readXlsx(bytes)
      session = new Session(result.workbook, { trustCached: true })
      if (result.warnings.length) {
        load(session)
        ctl.value.notify(ctl.value.labels.openWarnings([...new Set(result.warnings.map((w) => String(w)))].slice(0, 5).join('; ')))
        return
      }
    }
    load(session)
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e))
    ctl.value.notify(ctl.value.labels.openFailed(err.message))
    emit('error', err)
  }
}

function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function exportXlsx(): Promise<Uint8Array> {
  return writeXlsx(ctl.value.wb)
}

function exportCsv(): string {
  return sheetToDelimited(ctl.value.wb, ctl.value.sheet.value)
}

async function save(kind: 'xlsx' | 'csv'): Promise<void> {
  try {
    if (kind === 'xlsx') download(new Uint8Array(await exportXlsx()), props.fileName + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    else download('\uFEFF' + exportCsv(), props.fileName + '.csv', 'text/csv;charset=utf-8')
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e))
    ctl.value.notify(err.message)
    emit('error', err)
  }
}

function closeDialog(): void {
  ctl.value.dialog.value = null
  ctl.value.focus()
}

defineExpose({
  get controller() {
    return ctl.value
  },
  get session() {
    return ctl.value.session
  },
  toJSON: () => ctl.value.session.toJSON(),
  exportXlsx,
  exportCsv,
  openFile,
})
</script>

<template>
  <div class="dsk-sheet" :class="{ 'is-readonly': ctl.readOnly.value }" :style="{ height: cssHeight }">
    <SheetToolbar v-if="tools.length" :key="generation" :ctl="ctl" :groups="tools" @open="openFile" @save="save" />
    <FormulaBar v-if="formulaBar" :key="generation" :ctl="ctl" />
    <div class="dsk-sheet__body">
      <SheetGrid :key="generation" :ctl="ctl" :headers="headers" />
      <FindBar v-if="ctl.find.value.open" :key="generation" :ctl="ctl" />
      <div v-if="ctl.message.value" class="dsk-sheet__toast" role="status">{{ ctl.message.value }}</div>
    </div>
    <div v-if="tabs || statusBar" class="dsk-sheet__foot">
      <SheetTabs v-if="tabs" :key="generation" :ctl="ctl" />
      <span v-if="statusBar" class="dsk-sheet__status" aria-live="off">{{ stats }}</span>
    </div>
    <SheetMenu :key="generation" :ctl="ctl" />
    <CfDialog :key="generation" v-if="ctl.dialog.value === 'conditional'" :ctl="ctl" @close="closeDialog" />
    <ValidationDialog :key="generation" v-if="ctl.dialog.value === 'validation'" :ctl="ctl" @close="closeDialog" />
    <LinkDialog :key="generation" v-if="ctl.dialog.value === 'link'" :ctl="ctl" @close="closeDialog" />
  </div>
</template>
