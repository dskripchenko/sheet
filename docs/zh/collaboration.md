# 协作

多人同时编辑一个工作簿。修改、光标和选区实时传播；服务器给修改排序，所有副本收敛到同一个工作簿。

```vue
<script setup lang="ts">
import { SheetEditor } from '@dskripchenko/sheet/vue'
import { httpProvider } from '@dskripchenko/sheet'

const provider = httpProvider({ base: '/api/sheets/42', headers: { 'X-CSRF-Token': token } })
</script>

<template>
  <SheetEditor :provider="provider" :user="{ id: 'u7', name: 'Anna', color: '#ec4899' }" style="height: 720px" />
</template>
```

设置了 provider 后，工作簿来自服务器（不要再传 `modelValue`）。快照加载完成之前，编辑器处于锁定状态。页脚显示连接状态（连接中、在线、离线并带未发送修改的数量）和其他人的头像；他们的光标和选区带着名字绘制在网格上。

## 工作原理

- 用户的一次操作是一个**批次**：执行过的修改调用（`setInput`、`insert`、`addChart` ……）及其 JSON 参数。服务器给每个批次编号，并按此顺序发给所有人。
- 客户端立即显示自己的修改。如果在自己的批次尚未确认时收到他人的批次，它会撤回待确认的修改，应用对方的批次，再在其上重放自己的调用。因为重放的是调用而不是单元格位置，结构性修改（插入的行、删除的工作表）会作用于他人的结果，而不是过期的地址。
- 撤销和重做是每人各自的：它们把精确的逆向修改作为自己的批次发送。
- 重发的批次按 `client` 和 `cseq` 识别，只应用一次。断线后，客户端会请求最后已知批次之后的批次；服务器若已不再保存（`410`），状态变为 `stale`，必须重新加载工作簿。

## HTTP 约定

`httpProvider({ base })` 使用四个端点：

| 请求 | |
|---|---|
| `GET {base}/snapshot` | `{ workbook, seq }` —— 工作簿 JSON，以及其中包含的最后一个批次的编号 |
| `POST {base}/batches` | 一个批次 `{ client, cseq, calls?, deltas?, user? }` → `{ seq }` |
| `GET {base}/batches?after=N&wait=S` | 编号 N 之后的 `{ batches }`；没有新内容时请求最多挂起 S 秒（长轮询）；N 太旧时返回 `410` |
| `POST {base}/presence` | 你的在线状态 → `{ presence: [...] }`，即最近 30 秒内出现过的所有人 |

选项：`wait`（长轮询秒数）、`interval`（两次轮询之间的间隔）、`headers`、`fetch`。

## 服务器

`SheetServer` 是不含传输层的逻辑；`sheetHandler` 把与框架无关的请求映射到这四个端点：

```ts
import { SheetServer, sheetHandler } from '@dskripchenko/sheet'

const server = new SheetServer({ workbook: json, seq: 0 })
const handle = sheetHandler(server, { maxWait: 25 })

// 在任何 HTTP 框架中，先确认用户身份：
const res = await handle({ method: req.method, path: 'batches', query: req.query, body: req.body })
reply.status(res.status).json(res.body)
```

- `server.receive(batch)` 校验、编号并应用批次。只能调用 `EDIT_METHODS` 中的修改方法；批次在调用数、修改数和大小上都有限制（`ServerLimits`）。
- `server.snapshot()` 返回当前工作簿及其编号；请存到你保存文档的地方。
- `server.since(seq)` 和 `server.wait(seq, ms)` 服务于协议；`server.touch(presence)` 服务于在线状态。

**权限由宿主负责。** 服务器不认识用户。在 `GET` 之前检查某人能否读取，在 `POST batches` 之前检查他能否编辑；`sheetHandler` 按方法区分读和写，所以可以只允许读者使用 `GET`。在线状态在到达任何人之前都会被清理（颜色只接受 `#rrggbb`，名字截断到 60 个字符，位置有范围限制）。

其他语言的宿主只需保存有序的协议和最新的快照：客户端加载快照，然后重放其后的批次。生成新的快照则需要某种能应用批次的东西，例如上面的 Node 服务器。

## 其他传输方式

`SheetProvider` 是一个很小的接口（`load`、`send`、`onBatch`、`resume`、`presence`、`status`、`close`）。`httpProvider` 是一种实现，`MemoryHub` 是另一种，用于测试和在同一页面上放多个编辑器的演示：

```ts
import { MemoryHub } from '@dskripchenko/sheet'

const hub = new MemoryHub({ workbook: json, seq: 0 }, 80)   // 80 毫秒延迟
const a = hub.provider()
const b = hub.provider()
```

WebSocket provider 在同一接口上只需几行：把批次作为消息发送，并用服务器的回复调用 `onBatch` 回调。
