import assert from 'node:assert/strict'
import test from 'node:test'
import { fleet } from '../ops/fleet.mjs'
import { demoStep, newShift, statusRows } from '../ops/demo.mjs'
import { services } from '../ops/live.mjs'

const view = (d) => fleet(d, services, d.now)
const stock = (d) => view(d).incidents.find((i) => i.service === 'stock')
const tick = (d) => demoStep(d, 'tick', {}, services)

test('服务器、服务健康和趋势取自同一份盘点', () => {
  const d = newShift(services)
  const { hosts, apps } = view(d)
  assert.equal(hosts.length, 24)
  assert.equal(new Set(hosts.map((h) => h.id)).size, 24)
  assert.equal(apps.length, 68)
  assert.equal(new Set(apps.map((a) => a.id)).size, 68)
  assert.deepEqual(
    ['ok', 'warn', 'alert'].map((k) => apps.filter((a) => a.status === k).length),
    [64, 2, 2],
  )
  for (const h of hosts) {
    assert.ok(apps.some((a) => a.host === h.id))
    assert.equal(h.trend.length, 24)
    assert.ok(h.trend.every((n) => n >= 0 && n <= 100))
    assert.equal(h.trend.at(-1), h.cpu)
  }
  for (const a of apps) {
    assert.ok(hosts.some((h) => h.id === a.host))
    assert.equal(a.trend.length, 24)
    assert.equal(a.trend.at(-1), a.latency)
    assert.ok(Date.parse(a.observedAt) <= d.now)
  }
  const highest = (k) => hosts.reduce((a, b) => (a[k] > b[k] ? a : b))
  assert.equal(highest('cpu').id, 'db-03')
  assert.equal(highest('cpu').cpu, 96)
  assert.equal(highest('queue').id, 'queue-01')
  assert.equal(highest('queue').queue, 12840)
  assert.equal(highest('size').id, 'archive-02')
  assert.equal(highest('disk').disk, 94)
  assert.deepEqual(view(d).hosts, hosts)
})

test('24 小时历史每 5 分钟推进，列表和短趋势与最新样本一致', () => {
  const d = newShift(services)
  const { hosts } = view(d)
  const next = view(tick(d)).hosts
  for (const [i, h] of hosts.entries()) {
    const later = next[i]
    assert.equal(h.id, later.id)
    assert.deepEqual(h.trend, h.history.cpu.slice(-24))
    for (const key of ['cpu', 'mem', 'disk']) {
      const values = h.history[key]
      assert.equal(values.length, 289)
      assert.ok(values.every((x) => x >= 0 && x <= 100))
      assert.equal(values.at(-1), h[key])
      assert.deepEqual(later.history[key].slice(0, -1), values.slice(1))
      assert.equal(later.history[key].at(-1), later[key])
    }
  }
  const mean = (key) =>
    hosts[0].history[key].map((_, i) => hosts.reduce((sum, h) => sum + h.history[key][i], 0) / hosts.length)
  const cpu = mean('cpu'),
    mem = mean('mem'),
    disk = mean('disk')
  assert.ok(Math.max(...cpu) - Math.min(...cpu) > 20)
  assert.ok(Math.max(...mem) - Math.min(...mem) > 10)
  assert.ok(Math.max(...disk) - Math.min(...disk) > 2)
  assert.ok(cpu.every((v, i) => v < disk[i] && disk[i] < mem[i]))
  const db = hosts.find((h) => h.id === 'db-03').history.cpu
  assert.ok(db.at(-3) < 70 && db.at(-2) > 85)
  const queue = hosts.find((h) => h.id === 'queue-01').history.cpu
  assert.ok(queue.at(-2) < 70 && queue.at(-1) > 85)
  const archive = hosts.find((h) => h.id === 'archive-02').history.disk
  assert.ok(archive.at(-6) < 90 && archive.at(-5) >= 90)
})

test('四项巡检的服务、主机和时间以巡检结果为准，暂停后不显示时延', () => {
  const d = newShift(services)
  const paused = demoStep(d, 'toggle', { id: 'plan-web', version: 1, enabled: false }, services)
  for (const state of [d, paused, tick(paused)]) {
    const { apps } = view(state)
    for (const row of statusRows(state, services, state.now)) {
      const app = apps.find((a) => a.id === row.id)
      for (const field of ['name', 'host', 'status', 'summary']) assert.equal(app[field], row[field])
      assert.equal(app.observedAt, row.order.result.observedAt)
      if (row.status === 'unknown') {
        assert.equal(app.latency, null)
        assert.deepEqual(app.trend, [])
      } else if (row.summary.includes(' ms')) assert.ok(row.summary.includes(app.latency + ' ms'))
    }
  }
})

test('每次故障都有对应的服务、原因、处理工单和可核对的恢复时间', () => {
  const d = newShift(services)
  const { incidents, tickets, apps } = view(d)
  const orders = [...d.orders, ...tickets]
  assert.equal(incidents.filter((i) => !i.end).length, 4)
  assert.ok(incidents.filter((i) => i.end).length >= 8)
  assert.equal(new Set(orders.map((o) => o.id)).size, orders.length)
  for (const [n, i] of incidents.entries()) {
    const service = apps.find((a) => a.id === i.service)
    assert.equal(service.host, i.host)
    assert.ok(i.action && i.impact && i.cause)
    if (n) assert.ok(incidents[n - 1].start >= i.start)
    const order = orders.find((o) => o.id === i.ticketId)
    assert.equal(order.service, i.service)
    if (i.end) {
      assert.ok(i.start < i.end && Date.parse(i.end) <= d.now)
      assert.equal(order.state, 'accepted')
      assert.equal(order.incidentId, i.id)
      assert.ok(order.detail.includes(i.action))
    } else assert.notEqual(service.status, 'ok')
  }
})

test('库存告警从巡检单转给事务，补单后按首次复查结果确认恢复', () => {
  const d = newShift(services)
  const plan = { service: 'stock', minutes: 5, channel: 'feishu', auto: true }
  const enabled = demoStep(d, 'create', plan, services)
  const partial = tick(enabled)
  const queue = (snapshot) => view(snapshot).hosts.find((h) => h.id === 'sync-01').queue
  assert.equal(queue(d), 36)
  assert.equal(queue(partial), 4)
  assert.match(stock(partial).action, /32 笔/)
  const info = { sourceId: stock(partial).ticketId, service: 'stock', note: '请核对编码' }
  const waiting = demoStep(partial, 'report', info, services)
  assert.match(stock(waiting).ticketId, /^TX-/)
  assert.equal(stock(waiting).end, null)
  const done = tick(waiting)
  assert.equal(queue(done), 0)
  assert.equal(Date.parse(stock(done).end), done.now)
  assert.equal(stock(done).ticketId, stock(waiting).ticketId)
  assert.equal(stock(tick(done)).end, stock(done).end)
  assert.equal(view(done).apps.filter((a) => a.status === 'ok').length, 65)
})

test('真实模式按中台服务去重，离线或数据缺失时不混入演示指标或故障', () => {
  const d = { plans: [], orders: [] }
  const scope = [
    { id: 'x', name: '甲', host: 'one' },
    { id: 'y', name: '乙', host: 'one' },
  ]
  const { hosts, apps, incidents, tickets } = fleet(d, scope, Date.now())
  assert.deepEqual(
    hosts.map((h) => h.id),
    ['one'],
  )
  assert.equal(hosts[0].cpu, null)
  assert.deepEqual(hosts[0].trend, [])
  assert.equal(hosts[0].history, undefined)
  assert.equal(apps.length, 2)
  assert.ok(apps.every((a) => a.status === 'unknown' && a.latency === null && !a.observedAt))
  assert.deepEqual(incidents, [])
  assert.deepEqual(tickets, [])
})
