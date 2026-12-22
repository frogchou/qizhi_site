// 演示只推进本地时钟。真实模式的计划由栖知中台执行。
export function newShift(services) {
  const now = Date.parse('2026-06-08T09:10:00+08:00')
  const data = {
    project: '商城运行保障',
    owner: 'demo',
    channels: ['feishu', 'email'],
    version: 1,
    active: true,
    now,
    backlog: 36,
    orders: [],
    plans: [],
    seq: 106,
  }
  for (const s of services) {
    if (s.id !== 'stock')
      data.plans.push(newPlan(data, { service: s.id, minutes: 15, channel: 'feishu', auto: false }))
    inspect(data, s, false, s.id === 'stock' ? now : now - 600000)
  }
  data.orders.push({
    id: 'TX-318',
    service: '',
    shared: true,
    state: 'accepted',
    title: '核对商城活动商品清单',
    time: new Date(now - 300000).toISOString(),
    result: null,
    detail: '运营同事在同一事务中核对了 120 件活动商品，等待库存同步。',
  })
  data.orders.sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  return data
}

function nextSlot(now, minutes) {
  const interval = minutes * 60000
  return (Math.floor(now / interval) + 1) * interval
}

function newPlan(data, params) {
  return {
    ...params,
    id: 'plan-' + params.service,
    version: 1,
    enabled: true,
    nextAt: new Date(nextSlot(data.now, params.minutes)).toISOString(),
  }
}

function inspect(data, s, auto, at) {
  const observedAt = new Date(at).toISOString()
  const descriptions = { web: '首页加载 216 ms', orders: '请求耗时 83 ms', payment: '支付回调正常' }
  let action = '无'
  if (s.id === 'stock' && data.backlog === 36 && auto) {
    data.backlog = 4
    action = '按预案重试一次，32 笔已同步，4 笔需核对商品编码。'
  } else if (s.id === 'stock' && data.backlog === 4) {
    action = '本次故障已重试过，等待人工核对商品编码。'
  }
  const count = s.id === 'stock' ? data.backlog : 0
  const waiting = 12 + (at - Date.parse('2026-06-08T09:10:00+08:00')) / 60000
  const summary = count
    ? count === 36
      ? '积压 36 笔，最久已等 ' + waiting + ' 分钟'
      : '仍有 4 笔未同步，商品编码不匹配'
    : descriptions[s.id] || (s.id === 'stock' ? '积压已清零，库存与订单一致' : '演示巡检正常')
  const result = {
    service: s.id,
    status: count ? 'alert' : s.status || 'ok',
    observedAt,
    summary: s.id !== 'stock' && s.summary ? s.summary : summary,
    action,
  }
  if (s.id === 'stock' && !count) data.stockRecoveredAt ??= observedAt
  data.orders.unshift({
    id: 'JC-' + ++data.seq,
    time: observedAt,
    title: s.name + '巡检',
    service: s.id,
    state: 'accepted',
    result,
    shared: false,
    detail: result.summary + (action === '无' ? '' : '\n' + action),
  })
}

// 纯函数，便于测试暂停、复查和转交给同事后的状态变化。
export function demoStep(previous, op, params, services) {
  const data = structuredClone(previous)
  if (op === 'create') {
    if (data.plans.some((p) => p.service === params.service)) throw Error('这个服务已设定巡检。')
    data.plans.push(newPlan(data, params))
  } else if (op === 'toggle') {
    const p = data.plans.find((p) => p.id === params.id)
    if (!p || p.version !== params.version) throw Error('计划有变动，请刷新。')
    p.enabled = params.enabled
    p.version++
    p.nextAt = p.enabled ? new Date(nextSlot(data.now, p.minutes)).toISOString() : null
  } else if (op === 'report') {
    if (data.orders.some((o) => o.sourceId === params.sourceId)) throw Error('该巡检已有协作工单。')
    const s = services.find((s) => s.id === params.service)
    data.orders.unshift({
      id: 'TX-' + ++data.seq,
      service: s.id,
      title: s.name + '故障排查',
      time: new Date(data.now).toISOString(),
      shared: true,
      state: 'executing',
      sourceId: params.sourceId,
      result: null,
      detail: '关联巡检工单 ' + params.sourceId + '\n' + params.note,
    })
  } else if (op === 'tick') {
    data.now += 300000
    for (const job of data.orders.filter((o) => o.shared && o.state === 'executing')) {
      job.state = 'awaiting_review'
      job.updatedAt = new Date(data.now).toISOString()
      if (job.service === 'stock') {
        data.backlog = 0
        job.detail += '\n模拟交接完成，运营同事已核对商品编码，值班人已完成补单。请核对下一次巡检。'
      }
    }
    for (const p of data.plans) {
      if (!p.enabled || Date.parse(p.nextAt) > data.now) continue
      inspect(
        data,
        services.find((s) => s.id === p.service),
        p.auto,
        data.now,
      )
      p.nextAt = new Date(nextSlot(data.now, p.minutes)).toISOString()
    }
    const seen = new Map()
    data.orders = data.orders.filter((o) => {
      const key = o.shared ? 'tx' : o.service
      seen.set(key, (seen.get(key) || 0) + 1)
      return seen.get(key) <= (o.shared ? 50 : 12)
    })
  } else if (op === 'review') {
    const job = data.orders.find((o) => o.id === params.id && o.state === 'awaiting_review')
    const check = data.orders.find((o) => !o.shared && o.service === job?.service)
    if (!job || check?.result?.status !== 'ok' || Date.parse(check.time) <= Date.parse(job.time)) {
      throw Error('请在巡检确认服务恢复后再验收。')
    }
    job.state = 'accepted'
    job.updatedAt = new Date(data.now).toISOString()
  } else throw Error('未知操作')
  data.orders.sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  return data
}

export function statusRows(snapshot, services, now) {
  const rank = { alert: 0, unknown: 1, ok: 2 }
  return services
    .map((s) => {
      const p = snapshot.plans.find((p) => p.service === s.id)
      const o = snapshot.orders
        .filter((o) => !o.shared && o.service === s.id)
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0]
      const result = o?.result
      const age = now - Date.parse(result?.observedAt)
      let reason = ''
      if (p && !p.enabled) reason = '巡检已暂停'
      else if (p?.missed) reason = '本轮未生成工单，请检查定时任务'
      else if (!o) reason = p ? '等待首次巡检' : '尚未添加定时任务'
      else if (['failed', 'planning_failed', 'cancelled'].includes(o.state)) reason = '巡检未完成，请查看工单'
      else if (o.state !== 'accepted') reason = '巡检进行中'
      else if (!result) reason = '巡检结果格式不符'
      else if (!Number.isFinite(age) || age < -60000 || age > (p?.minutes || 5) * 120000)
        reason = '采样时间异常或数据已过期'
      return { ...s, order: o, status: reason ? 'unknown' : result.status, summary: reason || result.summary }
    })
    .sort((a, b) => rank[a.status] - rank[b.status])
}
