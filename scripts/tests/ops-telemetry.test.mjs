import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readMonitor } from '../ops/telemetry.mjs'

const time = '2026-12-22T09:10:00+08:00'
const now = Date.parse(time)
const host = { id: 'sync-01', zone: '华东', cpu: 37, mem: 51, disk: 61, size: 240, queue: 36 }
const app = {
  id: 'stock',
  name: '库存同步',
  host: host.id,
  status: 'alert',
  latency: 630,
  summary: '积压 36 笔',
  observedAt: time,
}
const issue = {
  id: 'A',
  title: '库存超时',
  host: host.id,
  service: app.id,
  level: 'P2',
  start: time,
  end: null,
  cause: '编码不符',
  action: '核对编码',
  impact: '订单延迟',
}
const sample = { sampledAt: time, hosts: [host], apps: [app] }

async function read(data, at = now) {
  const file = join(tmpdir(), 'qizhi-test-' + crypto.randomUUID() + '.json')
  await writeFile(file, typeof data === 'string' ? data : JSON.stringify(data), { flag: 'wx' })
  try {
    return await readMonitor(file, at)
  } finally {
    await unlink(file)
  }
}

test('未配置时无快照。最小快照不需要趋势或事故记录', async () => {
  assert.equal(await readMonitor(undefined), null)
  const result = await read(sample)
  assert.deepEqual(result.hosts, [{ ...host, trend: [] }])
  assert.equal(result.apps[0].observedAt, '2026-12-22T01:10:00.000Z')
  assert.deepEqual(result.incidents, [])
})

test('保留时间和处置经过，忽略未声明字段', async () => {
  const data = {
    ...sample,
    token: 'private',
    hosts: [{ ...host, trend: [0, 100], secret: 'private' }],
    apps: [{ ...app, config: 'private' }],
    incidents: [{ ...issue, end: time, ticketId: 'TX-21', password: 'private' }],
  }
  const result = await read(data)
  assert.equal(result.incidents[0].ticketId, 'TX-21')
  assert.equal(result.incidents[0].action, issue.action)
  assert.equal(result.incidents[0].end, result.sampledAt)
  assert.equal(JSON.stringify(result).includes('private'), false)
})

test('超过十分钟的服务与快照分别降为待核实，保留历史故障', async () => {
  assert.equal((await read(sample, now + 600000)).apps[0].status, 'alert')
  const delayed = await read({ ...sample, apps: [{ ...app, observedAt: '2026-12-22T08:57:00+08:00' }] })
  assert.equal(delayed.hosts[0].queue, 36)
  assert.equal(delayed.apps[0].status, 'unknown')
  const old = await read({ ...sample, incidents: [issue] }, now + 600001)
  assert.equal(old.stale, true)
  assert.equal(old.hosts[0].cpu, null)
  assert.equal(old.apps[0].latency, null)
  assert.equal(old.apps[0].status, 'unknown')
  assert.equal(old.incidents[0].id, issue.id)
})

test('有历史采样时主机当前读数、短趋势和整日曲线必须一致', async () => {
  const data = (history) => ({ ...sample, hosts: [{ ...host, history }] })
  const samples = (n) => Array(289).fill(n)
  const history = { cpu: samples(host.cpu), mem: samples(host.mem), disk: samples(host.disk) }
  const fresh = await read(data(history))
  assert.deepEqual(fresh.hosts[0].history, history)
  assert.deepEqual(fresh.hosts[0].trend, history.cpu.slice(-24))
  assert.equal((await read(data(history), now + 601000)).hosts[0].history, undefined)
  for (const cpu of [[], samples(80), samples(host.cpu).slice(1)])
    await assert.rejects(read(data({ ...history, cpu })), { status: 422 })
})

test('无效时间、指标、条目 ID 和故障引用会明确报错', async () => {
  for (const bad of [
    { sampledAt: '2026-02-30T00:00:00Z' },
    { sampledAt: '2026-12-22T09:10:00' },
    { sampledAt: new Date(now + 61000).toISOString() },
    { apps: [] },
    { hosts: [null] },
    { hosts: [host, host] },
    { apps: [app, app] },
    { incidents: [issue, issue] },
    { hosts: [{ ...host, cpu: 101 }] },
    { hosts: [{ ...host, queue: 1.5 }] },
    { apps: [{ ...app, host: 'missing' }] },
    { apps: [{ ...app, trend: [-1] }] },
    { incidents: [{ ...issue, host: 'missing' }] },
    { incidents: [{ ...issue, service: 'other' }] },
    { incidents: [{ ...issue, end: '2026-12-22T00:00:00Z' }] },
  ])
    await assert.rejects(read({ ...sample, ...bad }), { status: 422 })
})

test('拒绝远程地址、过大或错误的文件，不返回文件名或原文', async () => {
  await assert.rejects(readMonitor('https://example.test/file'), /本地文件/)
  await assert.rejects(readMonitor('\\\\host\\data\\file'), /本地文件/)
  await assert.rejects(read(' '.repeat(4 * 1024 * 1024 + 1)), /4 MiB/)
  for (const request of [
    () => read('{"private"'),
    () => readMonitor(join(tmpdir(), 'private-' + crypto.randomUUID())),
  ])
    await assert.rejects(request(), (e) => e.status === 422 && !e.message.includes('private'))
})
