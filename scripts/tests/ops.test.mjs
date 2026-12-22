import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { demoStep, newShift, statusRows } from '../ops/demo.mjs'
import { makeServer, services } from '../../dist/examples/ops.mjs'

const plan = { service: 'stock', minutes: 5, channel: 'feishu', auto: true }
const tick = (d) => demoStep(d, 'tick', {}, services)
const row = (d) => statusRows(d, services, d.now).find((s) => s.id === 'stock')
const initial = () => newShift(services)

test('从库存告警到复查，工单验收不代表服务正常', () => {
  const shift = initial()
  assert.equal(shift.orders[0].service, 'stock')
  assert.equal(shift.orders[0].state, 'accepted')
  assert.equal(row(shift).status, 'alert')
  const readOnly = tick(demoStep(shift, 'create', { ...plan, auto: false }, services))
  assert.equal(readOnly.backlog, 36)
  const first = tick(demoStep(shift, 'create', plan, services))
  assert.equal(first.backlog, 4)
  assert.match(row(first).order.result.action, /32 笔已同步/)
  const second = tick(first)
  assert.equal(second.backlog, 4)
  assert.match(row(second).order.result.action, /已重试过/)
  const incident = { sourceId: row(second).order.id, service: 'stock', note: '编码需人工核对' }
  const pending = demoStep(second, 'report', incident, services)
  assert.throws(() => demoStep(pending, 'report', incident, services), /已有协作/)
  const followup = pending.orders.find((o) => o.sourceId === incident.sourceId)
  assert.equal(followup.shared, true)
  assert.throws(() => demoStep(pending, 'review', followup, services), /复查|巡检/)
  const done = tick(pending)
  assert.equal(row(done).status, 'ok')
  const accepted = demoStep(done, 'review', followup, services)
  assert.equal(accepted.orders.find((o) => o.id === followup.id).state, 'accepted')
  assert.equal(shift.backlog, 36)
})

test('暂停、过期、未开单或无效的巡检都不能代表服务正常', () => {
  const on = demoStep(initial(), 'create', plan, services)
  const current = on.plans.find((p) => p.service === 'stock')
  const off = demoStep(on, 'toggle', { ...current, enabled: false }, services)
  assert.equal(row(off).status, 'unknown')
  assert.equal(tick(off).backlog, 36)
  assert.throws(() => demoStep(on, 'create', plan, services))
  const web = () => statusRows(on, services, on.now).find((r) => r.id === 'web')
  assert.equal(web().status, 'ok')
  const p = on.plans.find((p) => p.service === 'web')
  p.missed = true
  assert.equal(web().status, 'unknown')
  p.missed = false
  on.now += 3600000
  assert.equal(web().status, 'unknown')
  on.now -= 3600000
  web().order.result = null
  assert.equal(web().status, 'unknown')
})

test('单文件看板在本机运行，公开演示不连接中台，真实模式只接受本机同源请求', async (t) => {
  const text = (file) => readFileSync('dist/' + file, 'utf8')
  const sample = text('examples/ops.html')
  assert.ok(sample.includes('data-mode="demo"'))
  assert.ok(!sample.includes('QIZHI_TOKEN'))
  assert.ok(!text('examples/ops-ui.js').includes('QIZHI_TOKEN'))
  assert.ok(text('developer/workbench/index.html').includes('examples/ops-ui.js'))
  assert.throws(() => makeServer({ QIZHI_TOKEN: 'partial' }))
  for (const live of [false, true]) {
    const tx = crypto.randomUUID()
    const env = live
      ? {
          QIZHI_BASE: 'https://factory.example.test',
          QIZHI_TOKEN: 'never-in-browser',
          QIZHI_TRANSACTION_ID: tx,
        }
      : {}
    const server = makeServer(env, async (url) => {
      const pathname = new URL(url).pathname
      if (pathname === '/v1/session') return Response.json({ role: 'user', id: 'user' })
      if (pathname === '/v1/schedules') return Response.json({ items: [], owners: [] })
      if (pathname === '/v1/transactions/' + tx) return Response.json({ id: tx, name: '线上商城', tasks: [] })
      throw Error('发生意外的外部请求')
    })
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    const html = await (await fetch(origin)).text()
    assert.ok(html.includes(live ? 'data-mode="live"' : 'data-mode="demo"'))
    assert.ok(!html.includes('never-in-browser'))
    const call = (site) =>
      fetch(origin + '/api/read', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: site },
        body: '{}',
      })
    assert.equal((await call('https://other.example')).status, live ? 403 : 404)
    const res = await call(origin)
    assert.equal(res.status, live ? 200 : 404)
    if (live) assert.equal((await res.json()).project, '线上商城')
  }
})
