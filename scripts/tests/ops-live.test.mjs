import test from 'node:test'
import assert from 'node:assert/strict'
import { createLive, services } from '../ops/live.mjs'

const uuid = () => crypto.randomUUID()
const tx = uuid(),
  id = uuid(),
  sourceId = uuid(),
  key = uuid()
const env = {
  QIZHI_BASE: 'https://factory.example.test/',
  QIZHI_TOKEN: 'test-only',
  QIZHI_TRANSACTION_ID: tx,
}
const now = '2026-12-22T10:01:03+08:00'
const create = { service: 'stock', minutes: 5, channel: 'email', auto: true }
const result = {
  service: 'stock',
  status: 'alert',
  observedAt: now,
  summary: '积压 12 分钟',
  action: '已复查',
}
const report = { service: 'stock', sourceId, note: '复查后仍积压', version: 7, key }

function fixture() {
  const user = { id: 'me', role: 'user', email: true, feishu: false }
  const project = {
    id: tx,
    name: '商城',
    status: 'active',
    version: 7,
    tasks: [{ id: uuid(), goal: '确认发版时间', createdAt: now, state: 'planning' }],
  }
  const run = { taskId: sourceId, state: 'accepted', startedAt: now }
  const detail = {
    task: { id: sourceId, source_system: 'scheduled', state: 'accepted' },
    delivery: { answers: [{ body: JSON.stringify(result) }] },
  }
  const items = [],
    writes = []
  const api = createLive(env, async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer ' + env.QIZHI_TOKEN)
    assert.equal(opts.redirect, 'error')
    assert.ok(opts.signal instanceof AbortSignal)
    const path = new URL(url).pathname
    if (opts.method === 'POST') {
      const body = JSON.parse(opts.body)
      writes.push({ path, body, key: opts.headers['Idempotency-Key'] })
      if (path === '/v1/schedules') items.push({ ...body, id, ownerId: user.id, version: 1, nextAt: now })
      return Response.json(
        path.endsWith('/tasks') ? { taskId: sourceId, state: 'planning' } : { id, version: 1 },
      )
    }
    if (path === '/v1/session') return Response.json(user)
    if (path === '/v1/transactions/' + tx) return Response.json(project)
    if (path === '/v1/schedules') return Response.json({ items, owners: [user] })
    if (path === '/v1/schedules/' + id + '/runs')
      return Response.json({ items: [{ ...run, goal: items[0].goal }] })
    if (path === '/v1/tasks/' + sourceId) return Response.json(detail)
    throw Error('未预期的请求 ' + path)
  })
  return { api, user, project, run, detail, items, writes }
}

test('巡检只读取本人看板的计划，事务工单另列', async () => {
  const { api, items } = fixture()
  await api.create(create)
  items.push({ ...items[0], id: uuid(), ownerId: 'other' }, { ...items[0], id: uuid(), goal: '其他任务' })
  const board = await api.read()
  assert.equal(board.owner, 'me')
  assert.equal(board.active, true)
  assert.deepEqual(board.channels, ['email'])
  assert.deepEqual(
    board.plans.map((p) => p.id),
    [id],
  )
  assert.equal(board.orders.find((o) => o.shared).title, '确认发版时间')
  assert.deepEqual(board.orders.find((o) => !o.shared).result, {
    ...result,
    observedAt: '2026-12-22T02:01:03.000Z',
  })
})

test('计划校验渠道和自愈范围，拒绝并发重复创建和过期版本', async () => {
  const { api, items, writes } = fixture()
  await assert.rejects(api.create({ ...create, channel: 'feishu' }), { status: 400 })
  await assert.rejects(api.create({ ...create, service: services.find((s) => s.id !== 'stock').id }), {
    status: 400,
  })
  const saving = api.create(create)
  await assert.rejects(api.create(create), { status: 409 })
  await saving
  await assert.rejects(api.create(create), { status: 409 })
  assert.equal(items[0].cron, '*/5 * * * *')
  assert.equal(items[0].enabled, true)
  assert.match(items[0].goal, /超过 10 分钟/)
  await assert.rejects(api.toggle({ id, enabled: false, version: 3 }), { status: 409 })
  await api.toggle({ id, enabled: false, version: 1 })
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1], {
    path: '/v1/schedules/' + id,
    body: { version: 1, enabled: false },
    key: undefined,
  })
})

test('排障只关联本看板的巡检，重试复用同一事务、请求体和幂等键', async () => {
  const { api, writes } = fixture()
  await api.create(create)
  await assert.rejects(api.report({ ...report, sourceId: uuid() }), { status: 404 })
  await assert.rejects(api.report({ ...report, note: '' }), { status: 400 })
  await api.report(report)
  await api.report(report)
  assert.deepEqual(writes[1], writes[2])
  assert.equal(writes[1].path, '/v1/transactions/' + tx + '/tasks')
  assert.equal(writes[1].key, key)
  assert.equal(writes[1].body.acceptanceMode, 'human_review')
  assert.ok(writes[1].body.goal.includes(sourceId))
})

test('工单失败或结果格式不符时，不据此判断服务状态', async () => {
  const { api, run, detail } = fixture()
  await api.create(create)
  const read = async () => (await api.read()).orders.find((o) => !o.shared).result
  run.state = 'failed'
  assert.equal(await read(), null)
  run.state = 'accepted'
  for (const body of [
    '无数据',
    JSON.stringify({ ...result, service: 'web' }),
    JSON.stringify({ ...result, status: 'unknown' }),
  ]) {
    detail.delivery.answers[0].body = body
    assert.equal(await read(), null)
  }
})

test('拒绝不完整配置、非安全地址、管理员与错误事务，错误信息不包含凭据', async () => {
  for (const base of ['http://remote.test', 'https://bad:pw@x', 'https://x/v1'])
    assert.throws(() => createLive({ ...env, QIZHI_BASE: base }))
  assert.throws(() => createLive({ ...env, QIZHI_TOKEN: '' }))
  const first = fixture(),
    second = fixture()
  first.project.id = uuid()
  second.user.role = 'admin'
  for (const { api } of [first, second]) await assert.rejects(api.read(), { status: 403 })
  const offline = createLive(env, async () => {
    throw Error(env.QIZHI_TOKEN)
  })
  await assert.rejects(offline.read(), (e) => e.status === 502 && !e.message.includes(env.QIZHI_TOKEN))
})
