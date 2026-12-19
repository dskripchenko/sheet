<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import { SheetSync } from '../collab/client'
import { cleanPresence } from '../collab/presence'
import type { ConnectionStatus, Presence, SheetProvider } from '../collab/types'
import { csvToWorkbook, sheetToDelimited } from '../codec/csv'
import { readXlsx } from '../codec/xlsx-read'
import { writeXlsx } from '../codec/xlsx-write'
import type { FormatLocale } from '../format/numfmt'
import { Session, type ChangeEvent } from '../model/session'
import type { WorkbookJSON } from '../model/types'
import CfDialog from './CfDialog.vue'
import ChartDialog from './ChartDialog.vue'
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
    /** Edit together with others: a transport to the server (see `httpProvider`, `MemoryHub`). `modelValue` is then not used after the first load. */
    provider?: SheetProvider
    /** Who you are to the others: shown on your cursor. */
    user?: { id?: string; name?: string; color?: string }
  }>(),
  { toolbar: true, formulaBar: true, tabs: true, statusBar: true, headers: true, fileName: 'workbook', height: '100%' },
)

const emit = defineEmits<{
  'update:modelValue': [workbook: WorkbookJSON]
  change: [event: ChangeEvent]
  ready: [session: Session]
  error: [error: Error]
  /** The connection to the server changed (with a provider). */
  status: [status: ConnectionStatus]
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

function createController(session: Session, locked = false): SheetController {
  return new SheetController(session, { labels: dictionary.value, readOnly: props.readOnly || locked, formatLocale: props.formatLocale, currency: props.currency })
}

// With a provider the editor stays locked until the server's workbook arrives.
const ctl = shallowRef<SheetController>(createController(createSession(), props.provider !== undefined))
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

if (!props.provider) emit('ready', ctl.value.session)

watch(
  () => props.modelValue,
  (v) => {
    if (props.provider) return
    if (v && toRaw(v) !== lastEmitted) load(Session.fromJSON(v, { trustCached: props.trustCached }))
  },
)
watch(
  () => props.session,
  (s) => {
    if (!props.provider && s && s !== ctl.value.session) load(s)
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

// Collaboration

const clientId = (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)) as string
const sync = shallowRef<SheetSync | null>(null)
const status = ref<ConnectionStatus>('connecting')
const peers = shallowRef<Presence[]>([])
let offs: (() => void)[] = []
let beat: ReturnType<typeof setInterval> | undefined
let presenceTimer: ReturnType<typeof setTimeout> | undefined
let attempt = 0

const unsent = ref(0)

function setStatus(s: ConnectionStatus): void {
  if (s === status.value) return
  const was = status.value
  status.value = s
  emit('status', s)
  if (s === 'online' && was === 'offline') sync.value?.resend()
  if (s === 'stale') void connect(true)
}

function disconnect(): void {
  for (const off of offs) off()
  offs = []
  clearInterval(beat)
  clearTimeout(presenceTimer)
  sync.value?.close()
  sync.value = null
  peers.value = []
}

function sendPresence(): void {
  const s = sync.value
  if (!s) return
  const c = ctl.value
  const sel = c.selection.value
  s.sendPresence({
    name: props.user?.name,
    color: props.user?.color,
    sheet: c.sheet.value.name,
    active: { row: sel.active.row, col: sel.active.col },
    ranges: sel.ranges.length > 1 || sel.ranges[0]!.r1 !== sel.ranges[0]!.r2 || sel.ranges[0]!.c1 !== sel.ranges[0]!.c2 ? sel.ranges.slice(0, 20) : [],
  })
}

async function connect(reload = false): Promise<void> {
  const provider = props.provider
  if (!provider) return
  const mine = ++attempt
  disconnect()
  status.value = 'connecting'
  try {
    const s = await SheetSync.connect(provider, { client: clientId, user: props.user?.id ?? props.user?.name })
    if (mine !== attempt) return s.close()
    sync.value = s
    unsent.value = 0
    offs.push(s.onPending(() => (unsent.value = s.pendingCount)))
    load(s.session)
    ctl.value.readOnly.value = props.readOnly === true
    if (reload) ctl.value.notify(ctl.value.labels.reloaded)
    status.value = 'online'
    emit('status', 'online')
    offs.push(
      provider.presence?.on((all) => {
        peers.value = all.filter((p) => p.client !== clientId).flatMap((p) => cleanPresence(p) ?? [])
      }) ?? (() => undefined),
      provider.status?.on(setStatus) ?? (() => undefined),
    )
    beat = setInterval(sendPresence, 8000)
    sendPresence()
  } catch (e) {
    if (mine !== attempt) return
    status.value = 'offline'
    emit('status', 'offline')
    emit('error', e instanceof Error ? e : new Error(String(e)))
  }
}

watch(
  () => [ctl.value, ctl.value.selection.value, ctl.value.sheet.value] as const,
  () => {
    if (!sync.value) return
    clearTimeout(presenceTimer)
    presenceTimer = setTimeout(sendPresence, 250)
  },
)
watch(peers, (p) => (ctl.value.peers.value = p))
watch(ctl, (c) => (c.peers.value = peers.value))

onMounted(() => void connect())
watch(
  () => props.provider,
  () => void connect(),
)

onBeforeUnmount(() => {
  clearTimeout(timer)
  attempt++
  disconnect()
})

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
      <span v-if="provider" class="dsk-sheet__sync" :class="'is-' + (status === 'stale' ? 'connecting' : status)" role="status">
        <span class="dsk-sheet__dot" />
        {{ status === 'online' ? ctl.labels.online : status === 'offline' ? ctl.labels.offline(unsent) : ctl.labels.connecting }}
        <span v-for="p in peers" :key="p.client" class="dsk-sheet__avatar" :style="{ background: p.color ?? '#d97706' }" :title="p.name ?? p.user ?? ''">{{ (p.name ?? p.user ?? '?').slice(0, 1).toUpperCase() }}</span>
      </span>
    </div>
    <SheetMenu :key="generation" :ctl="ctl" />
    <CfDialog :key="generation" v-if="ctl.dialog.value === 'conditional'" :ctl="ctl" @close="closeDialog" />
    <ValidationDialog :key="generation" v-if="ctl.dialog.value === 'validation'" :ctl="ctl" @close="closeDialog" />
    <LinkDialog :key="generation" v-if="ctl.dialog.value === 'link'" :ctl="ctl" @close="closeDialog" />
    <ChartDialog :key="generation" v-if="ctl.dialog.value === 'chart'" :ctl="ctl" @close="closeDialog" />
  </div>
</template>
