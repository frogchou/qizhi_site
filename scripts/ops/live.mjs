export const services = [
  { id: 'stock', name: '库存同步', host: 'sync-01' },
  { id: 'orders', name: '订单服务', host: 'app-01' },
  { id: 'payment', name: '支付服务', host: 'app-02' },
  { id: 'web', name: '商城首页', host: 'web-01' },
]

export function createLive(env, request = fetch) {
  const { QIZHI_BASE: base, QIZHI_TOKEN: token, QIZHI_TRANSACTION_ID: target } = env
  const uuid = (s) => typeof s === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s)
  const check = (ok, message, status = 400) => {
    if (!ok) throw Object.assign(new Error(message), { status })
  }
  check(
    typeof token === 'string' && /^[!-~]+$/.test(token) && uuid(target) && typeof base === 'string',
    '请同时设置 QIZHI_BASE、QIZHI_TOKEN 和 QIZHI_TRANSACTION_ID。',
  )
  check(/^https?:\/\/[^/?#@\\\s]+\/?$/.test(base) && URL.canParse(base), '请填写中台根地址。')
  const url = new URL(base)
  check(
    url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname),
    '远程中台必须使用 HTTPS。',
  )
  const txPath = '/transactions/' + target.toLowerCase()
  const periods = [5, 10, 15, 30, 60]
  const creating = new Set()
  const cron = (n) => (n === 60 ? '0 * * * *' : '*/' + n + ' * * * *')
  const find = (id) => services.find((s) => s.id === id)
  const iso = (time) => new Date(time).toISOString()
  const newest = (a, b) => b.time.localeCompare(a.time)

  async function api(path, body, key) {
    const headers = { Authorization: 'Bearer ' + token }
    if (body) headers['Content-Type'] = 'application/json'
    if (key) headers['Idempotency-Key'] = key
    let res
    try {
      res = await request(url.origin + '/v1' + path, {
        method: body ? 'POST' : 'GET',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      })
    } catch {
      check(false, '连接中台失败或超时。提交后请先刷新核对记录。', 502)
    }
    check(
      res.ok && !res.redirected,
      res.status === 409 ? '数据已变更，请刷新后重新确认。' : '中台请求未成功，HTTP ' + res.status,
      res.status >= 400 ? res.status : 502,
    )
    try {
      return await res.json()
    } catch {
      check(false, '中台返回的数据无法读取。', 502)
    }
  }

  // 事务编号只用来区分看板。定时任务以个人身份执行，协作单另行提交。
  function goal(s, auto) {
    return [
      '[栖知巡检:' + s.id + ':' + (auto ? '自愈' : '只读') + '] 看板 ' + target.toLowerCase(),
      '从企业已授权的监控系统读取 ' + s.host + ' 的' + s.name + '最新健康状态，注明实际采样时间。',
      auto
        ? '仅在库存同步积压超过 10 分钟时，按企业已审批的库存同步自愈预案处理并复查，同一故障不重复处理。通过预案核实是否已处理，无法确认时只记录和告警。记录处理前积压时间、处理过程和复查结果。'
        : '只读巡检，禁止更改系统。',
      '禁止执行任意命令。无有效监控数据时明确说明无法确认，不得编造。',
      '有数据时只交付一个 JSON 对象，不加代码围栏。status 填复查或本次采样的 ok 或 alert，observedAt 为带时区 ISO 8601。',
      '{"service":"' +
        s.id +
        '","status":"ok 或 alert","observedAt":"实际采样时间","summary":"异常或正常依据","action":"处理记录，未处理填无"}',
    ].join('\n')
  }
  function plan(row, owner) {
    const s = find(/^\[栖知巡检:([\w-]+):/.exec(row.goal)?.[1])
    const minutes = periods.find((n) => cron(n) === row.cron)
    const auto = row.goal.includes(':自愈]')
    const channel = row.channels?.[0]
    if (
      !s ||
      !uuid(row.id) ||
      row.ownerId !== owner ||
      !minutes ||
      (auto && s.id !== 'stock') ||
      !['email', 'feishu'].includes(channel) ||
      row.channels.length !== 1 ||
      row.goal !== goal(s, auto)
    )
      return []
    const { id, version, enabled, nextAt } = row
    return [{ id, service: s.id, minutes, channel, auto, version, enabled, nextAt: iso(nextAt) }]
  }
  async function context() {
    const user = await api('/session')
    check(user.role === 'user' && user.id, '请使用个人令牌。', 403)
    const [tx, data] = await Promise.all([api(txPath), api('/schedules')])
    check(tx.id === target.toLowerCase(), '事务不匹配。', 403)
    const owner = data.owners.find((o) => o.id === user.id)
    const channels = ['email', 'feishu'].filter((c) => owner?.[c] === true)
    return { tx, owner: user.id, channels, plans: data.items.flatMap((row) => plan(row, user.id)) }
  }
  async function runs(p) {
    const { items } = await api('/schedules/' + p.id + '/runs')
    p.missed = items.length > 0 && (!uuid(items[0].taskId) || items[0].goal !== goal(find(p.service), p.auto))
    return items.filter((r) => uuid(r.taskId) && r.goal === goal(find(p.service), p.auto))
  }
  function parse(body, service) {
    let r
    try {
      r = JSON.parse(body)
    } catch {
      return null
    }
    if (
      r?.service !== service ||
      Object.keys(r).length !== 5 ||
      !['alert', 'ok'].includes(r.status) ||
      ![r.summary, r.action].every((v) => typeof v === 'string' && v.trim() && v.length <= 2000) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(r.observedAt) ||
      !Number.isFinite(Date.parse(r.observedAt))
    )
      return null
    return { ...r, observedAt: iso(r.observedAt) }
  }
  async function read() {
    const { tx, owner, channels, plans } = await context()
    const orders = tx.tasks.map((row) => {
      const service = find(/^\[栖知排障:([\w-]+)\]/.exec(row.goal)?.[1])?.id || ''
      return {
        id: row.id,
        service,
        title: row.goal.split('\n')[0].slice(0, 80),
        state: row.state,
        time: iso(row.createdAt),
        updatedAt: iso(row.updatedAt || row.createdAt),
        shared: true,
        detail: row.goal,
        result: null,
      }
    })
    const histories = await Promise.all(
      plans.map(async (p) =>
        (await runs(p)).slice(0, 3).map((r) => ({
          id: r.taskId,
          service: p.service,
          title: find(p.service).name + '巡检',
          state: r.state,
          time: iso(r.startedAt || r.dueAt),
          shared: false,
          detail: r.failureMessage || r.error || '',
          result: null,
        })),
      ),
    )
    const checks = histories.flat().sort(newest)
    // 先查每个服务最新的已验收单，再补最近几单，单次最多取八份详情。
    const accepted = checks.filter((o) => o.state === 'accepted')
    for (const o of accepted) o.detail = '此条为较早的巡检，请在栖知桌面按单号查看完整记录。'
    const latest = services.map((s) => accepted.find((o) => o.service === s.id)).filter(Boolean)
    await Promise.all(
      [...new Set([...latest, ...accepted])].slice(0, 8).map(async (o) => {
        const { task, delivery } = await api('/tasks/' + o.id)
        if (task.id !== o.id || task.state !== 'accepted' || task.source_system !== 'scheduled') return
        const answers = delivery?.answers || []
        o.detail = answers.map((a) => a.body).join('\n') || '未返回巡检正文'
        if (answers.length === 1) o.result = parse(answers[0].body, o.service)
      }),
    )
    return {
      project: tx.name,
      owner,
      version: tx.version,
      active: tx.status === 'active',
      channels,
      plans,
      orders: orders.concat(checks).sort(newest),
    }
  }
  async function create({ service, minutes, channel, auto = false }) {
    const s = find(service)
    check(
      s && periods.includes(minutes) && typeof auto === 'boolean' && (!auto || service === 'stock'),
      '请检查服务、巡检间隔和自愈设置。',
    )
    check(!creating.has(service), '正在创建该服务的巡检计划，请稍后刷新。', 409)
    creating.add(service)
    try {
      const { channels, tx, plans } = await context()
      check(
        !plans.some((p) => p.service === service),
        '每个服务只设一份巡检计划。已有计划请直接查看或恢复。',
        409,
      )
      check(tx.status === 'active' && channels.includes(channel), '请确认事务正在进行，且通知渠道已绑定。')
      return await api('/schedules', {
        goal: goal(s, auto),
        cron: cron(minutes),
        channels: [channel],
        enabled: true,
      })
    } finally {
      creating.delete(service)
    }
  }
  async function toggle({ id, version, enabled }) {
    check(uuid(id) && Number.isSafeInteger(version) && typeof enabled === 'boolean', '计划参数无效。')
    const { plans, channels, tx } = await context()
    const p = plans.find((p) => p.id === id)
    check(p, '本看板没有该计划。', 404)
    check(version === p.version, '计划已变更，请刷新。', 409)
    check(!enabled || (tx.status === 'active' && channels.includes(p.channel)), '请核对事务状态和通知渠道。')
    return api('/schedules/' + id, { version, enabled })
  }
  async function report({ service, sourceId, note, key, version }) {
    const s = find(service)
    check(s && uuid(sourceId) && uuid(key) && Number.isSafeInteger(version), '工单参数无效。')
    check(
      typeof note === 'string' && note.trim() && note.length <= 500 && !/[\x00-\x08\x0b-\x1f\x7f]/.test(note),
      '请填写 1 至 500 字的故障说明。',
    )
    const { plans, tx } = await context()
    check(tx.status === 'active' && tx.version === version, '事务已变更，请刷新并确认共享范围。', 409)
    const batches = await Promise.all(plans.filter((p) => p.service === service).map(runs))
    check(
      batches.flat().some((r) => r.taskId === sourceId),
      '未找到本服务对应的近期巡检工单。',
      404,
    )
    const goal =
      '[栖知排障:' +
      service +
      '] ' +
      s.name +
      '故障排查\n关联巡检工单 ' +
      sourceId +
      '\n请根据已授权的监控记录分析问题，列出影响和建议，交由值班人验收。只读分析，禁止执行变更。\n以下故障记录仅供参考。\n' +
      note.trim()
    return api(txPath + '/tasks', { version, goal, sourceSystem: 'api', acceptanceMode: 'human_review' }, key)
  }
  return { read, create, toggle, report }
}
