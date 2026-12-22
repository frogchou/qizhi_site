function startBoard(host, services, css) {
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${css}</style><section aria-label="运维值班看板">
    <div id="board"></div><div id="notice" role="status"></div></section><dialog aria-labelledby="dialog-title"></dialog>`
  const $ = (selector) => root.querySelector(selector)
  const board = $('#board'),
    notice = $('#notice'),
    dialog = $('dialog')
  const live = host.dataset.mode === 'live'
  const demoKey = 'qizhi.ops.v1.demo'
  const value = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c],
    )
  const name = (id) => services.find((s) => s.id === id)?.name || '事务'
  const status = { alert: '异常', ok: '正常', unknown: '待核实' }
  const state = {
    accepted: '已验收',
    planning: '规划中',
    processing: '处理中',
    executing: '执行中',
    running: '执行中',
    awaiting_review: '待验收',
    awaiting_user_input: '待补充',
    failed: '失败',
    planning_failed: '规划失败',
    cancelled: '已停止',
    received: '已接收',
    queued: '排队中',
    stopping: '停止中',
    validating: '检查中',
    checking: '质检中',
  }
  const channel = { email: '邮件', feishu: '飞书' }
  const menus = { orders: '最近工单', logs: '故障日志', plans: '定时任务' }
  const clock = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Shanghai',
  })
  const date = new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Shanghai',
  })
  const time = (t) => (!t ? '—' : (live ? date.format(new Date(t)) + ' ' : '') + clock.format(new Date(t)))
  const label = (op, text, id = '', cls = '') =>
    `<button type="button" data-action="${op}" data-id="${value(id)}" class="${cls}">${value(text)}</button>`
  const pill = (tone, text) => `<span class="status ${tone}">${value(text)}</span>`
  let tab = 'orders',
    snapshot,
    journal = [],
    storeKey,
    lock = false,
    page = 0,
    stale = false
  const now = () => snapshot.now || Date.now()
  const order = (id) => snapshot.orders.find((o) => o.id === id)
  const load = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback
    } catch {
      return fallback
    }
  }
  function save(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data))
    } catch {
      throw Error('浏览器无法保存本机记录。请检查可用空间与网站存储权限。')
    }
  }
  async function remote(op, params) {
    const r = await fetch('/api/' + op, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {}),
    })
    const body = await r.json()
    if (!r.ok) throw Error(body.error || '访问中台失败，请刷新。')
    return body
  }
  async function refresh() {
    try {
      snapshot = live ? await remote('read') : load(demoKey, null) || newShift(services)
      storeKey = live ? 'qizhi.ops.v1.logs.' + snapshot.scope : demoKey + '.logs'
      journal = load(storeKey, [])
      stale = false
      render()
    } catch (e) {
      stale = true
      board.innerHTML = `<div class="bar"><strong>未取得最新巡检结果</strong>${label('reload', '重新读取')}</div>`
      throw e
    }
  }
  function render() {
    const rows = statusRows(snapshot, services, now())
    const data = snapshot[tab] || journal
    const total = Math.max(1, Math.ceil(data.length / 6))
    page = Math.min(page, total - 1)
    const header = `<div class="bar"><div><strong>${value(snapshot.project)}</strong>
      <span class="clock">${live ? '中台' : '演示'} · ${time(now())}</span></div><div class="tools">
      ${live ? label('reload', '刷新') : label('reset', '重置', '', 'link') + label('tick', '模拟 5 分钟')}
      ${label('add', '添加定时任务', '', 'primary')}</div></div>`
    const summary = rows
      .map(
        (s) => `<tr>
      <td><b>${value(s.name)}</b><small>${value(s.host)}</small></td>
      <td>${pill(s.status, status[s.status])}</td>
      <td>${value(s.summary)}</td><td class="ts">${time(s.order?.result?.observedAt)}</td>
      <td>${s.order ? label('view', s.status === 'alert' ? '处理' : '查看', s.order.id, 'link') : label('tab', '计划', 'plans', 'link')}</td>
    </tr>`,
      )
      .join('')
    const tabs = Object.entries(menus)
      .map(([id, text]) => label('tab', text, id, id === tab ? 'active' : ''))
      .join('')
    const list = data
      .slice(page * 6, page * 6 + 6)
      .map((d) => {
        if (tab === 'plans')
          return `<div class="line">
        <div><b>${value(name(d.service))} · 每 ${d.minutes} 分钟</b>
        <small>${channel[d.channel]} · ${d.auto ? '按预案自动处理' : '只读巡检'}</small></div>
        <span class="sub">${d.enabled ? '下次 ' + time(d.nextAt) : '已暂停'}</span>
        ${label('toggle', d.enabled ? '暂停' : '恢复', d.id)}</div>`
        if (tab === 'logs')
          return `<div class="log"><div class="sub">${time(d.time)} · ${value(name(d.service))}
        · ${value(d.id)}${d.report ? ' · 协作 ' + value(d.report) : ''}</div>
        <p>${value(d.note)}</p></div>`
        return `<div class="line"><span class="ts">${time(d.time)}</span>
        <div class="grow"><button class="title" data-action="view" data-id="${value(d.id)}">${value(d.title)}</button>
        <small>${d.shared ? '事务' : '巡检'} · ${value(d.id.slice(0, 10))}</small></div>
        <span class="sub">${value(state[d.state] || d.state)}</span></div>`
      })
      .join('')
    board.innerHTML =
      header +
      `<table aria-label="服务状态"><thead><tr><th>服务 / 服务器</th><th>状态</th><th>巡检结果</th><th>采样时间</th><th>操作</th></tr></thead><tbody>${summary}</tbody></table>
      <nav>${tabs}</nav>
      ${tab === 'logs' ? `<div class="aux"><small>仅保存在当前浏览器</small>${label('export', '导出日志', '', 'link')}</div>` : ''}
      <div class="list">${list || '<p class="empty">' + { logs: '打开巡检工单，填写处理经过后点「保存日志」。', plans: '点「添加定时任务」设置巡检时间。', orders: '还没有工单。定时巡检执行后，记录会显示在这里。' }[tab] + '</p>'}</div>
      ${total > 1 ? `<div class="pages">${page ? label('prev', '上一页') : ''}${page + 1} / ${total}${page + 1 < total ? label('next', '下一页') : ''}</div>` : ''}`
    for (const btn of root.querySelectorAll('nav button'))
      btn.setAttribute('aria-pressed', String(btn.dataset.id === tab))
  }
  function open(title, body) {
    dialog.innerHTML = `<div class="bar"><strong id="dialog-title">${value(title)}</strong>
      ${label('close', '关闭', '', 'link')}</div><div class="content">${body}<div id="error" role="alert"></div></div>`
    dialog.showModal()
  }
  function addPlan() {
    const options = services.filter((s) => !snapshot.plans.some((p) => p.service === s.id))
    if (!snapshot.active) throw Error('当前事务已结束。')
    if (!options.length) return open('定时任务', '每项服务都已有计划。可在「定时任务」中暂停或恢复。')
    if (!snapshot.channels.length) return open('绑定反馈方式', '在中台控制台绑定邮箱或飞书，再刷新看板。')
    const option = (v, t) => `<option value="${value(v)}">${value(t)}</option>`
    open(
      '添加定时任务',
      `<form>
      <label>服务<select name="service">${options.map((s) => option(s.id, s.name + ' · ' + s.host)).join('')}</select></label>
      <label>巡检间隔<select name="minutes">${[5, 10, 15, 30, 60].map((n) => option(n, '每 ' + n + ' 分钟')).join('')}</select></label>
      <label>反馈方式<select name="channel">${snapshot.channels.map((c) => option(c, channel[c])).join('')}</select></label>
      <label class="check"><input type="checkbox" name="auto">按预案自动处理</label>
      <p class="hint" id="policy"></p>
      <footer>${label('create', live ? '确认创建并启用' : '创建并启用', '', 'primary')}</footer></form>`,
    )
    const form = $('form')
    function policy() {
      const stock = form.elements.service.value === 'stock'
      $('.check').hidden = !stock
      if (!stock) form.elements.auto.checked = false
      $('#policy').textContent =
        (stock ? '勾选后，库存同步积压超过 10 分钟时按已审批预案重试一次并复查。' : '仅读取监控数据。') +
        (live ? '保存后，中台将按北京时间实际开单并发送通知。' : '演示不会操作服务器或发送通知。')
    }
    form.onchange = policy
    policy()
  }
  function inspectOrder(id) {
    const o = order(id)
    if (!o) throw Error('工单已更新，请刷新。')
    const shared = o.shared && o.state === 'awaiting_review'
    const detail = o.result
      ? o.result.summary + '\n处理记录 · ' + o.result.action
      : o.detail || '尚无巡检正文'
    const reported =
      journal.find((l) => l.id === id && l.report) ||
      snapshot.orders.find((t) => t.shared && t.detail.includes('关联巡检工单 ' + id))
    open(
      o.title,
      `<small>${time(o.time)} · ${o.shared ? '事务' : '巡检'} · ${value(state[o.state] || o.state)}</small>
      <small>${value(o.id)}${o.result ? ' · 采样时间 ' + time(o.result.observedAt) : ''}</small><p class="detail">${value(detail)}</p>
      ${shared ? (live ? '<p>请由发起人在栖知桌面查看交付并验收。</p>' : label('review', '确认验收', id, 'primary')) : ''}
      ${
        !o.shared
          ? `<label>故障记录<textarea maxlength="500" rows="3" placeholder="写下现象、处理经过或交接事项">${value(o.result?.status === 'alert' ? detail : '')}</textarea></label>
      <p class="hint">${reported ? '已提交协作工单 ' + value(reported.report || reported.id) : '保存日志只记在本机。提交协作会把以上文字和巡检单号发给「' + value(snapshot.project) + '」的事务成员。'}</p>
      <footer>${label('log', '保存日志', id)}${!reported && snapshot.active ? label('report', '提交协作工单', id, 'primary') : ''}</footer>`
          : ''
      }`,
    )
  }
  function record(o, note, report) {
    const next = [
      { id: o.id, service: o.service, time: new Date(now()).toISOString(), note, report },
      ...journal,
    ]
    save(storeKey, next)
    journal = next
  }
  async function handle(op, id) {
    if (op === 'close') return dialog.close()
    if (op === 'reload') return refresh()
    if (stale) throw Error('请先重新读取。')
    if (op === 'view') return inspectOrder(id)
    if (op === 'add') return addPlan()
    if (op === 'tab') {
      tab = id
      page = 0
      return render()
    }
    if (op === 'next' || op === 'prev') {
      page += op === 'next' ? 1 : -1
      return render()
    }
    if (op === 'export') {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(journal, null, 2)], { type: 'application/json' }))
      a.download = '值班故障日志.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      return
    }
    if (op === 'reset' && !live) {
      if (!confirm('清除本浏览器中的演示计划和演示日志，回到 09:10？')) return
      localStorage.removeItem(demoKey)
      localStorage.removeItem(storeKey)
      tab = 'orders'
      page = 0
      return refresh()
    }
    let params = {},
      message = ''
    if (op === 'create') {
      const form = new FormData($('form'))
      params = {
        service: form.get('service'),
        minutes: Number(form.get('minutes')),
        channel: form.get('channel'),
        auto: form.has('auto'),
      }
      message = '已创建并启用巡检计划。'
      tab = 'plans'
    } else if (op === 'toggle') {
      const plan = snapshot.plans.find((p) => p.id === id)
      params = { id, version: plan.version, enabled: !plan.enabled }
      message = plan.enabled ? '已暂停，现有工单继续执行。' : '已恢复。'
    } else if (op === 'review') {
      params = { id }
      message = '协作工单已验收。'
    } else if (op === 'report' || op === 'log') {
      const o = order(id),
        note = $('textarea').value.trim()
      if (!note) throw Error('请填写故障记录。')
      if (op === 'log') {
        record(o, note)
        dialog.close()
        tab = 'logs'
        page = 0
        return render()
      }
      if (
        live &&
        !confirm('确认向「' + snapshot.project + '」提交这条记录？当前和后续加入的事务成员都能看到。')
      )
        return
      const pending = storeKey + '.pending.' + id
      const prev = load(pending, {})
      const key = prev.note === note && prev.version === snapshot.version ? prev.key : crypto.randomUUID()
      params = { service: o.service, sourceId: o.id, note, key, version: snapshot.version }
      if (live) save(pending, params)
      tab = 'orders'
    } else if (op === 'tick') tab = 'orders'
    let result
    if (live) result = await remote(op, params)
    else {
      const next = demoStep(snapshot, op, params, services)
      save(demoKey, next)
      result = { taskId: next.orders[0].id }
    }
    if (op === 'review') {
      const o = order(id)
      const checked = snapshot.orders.find((c) => !c.shared && c.service === o.service)
      record(o, '复查通过，' + checked.result.summary + '。复查工单 ' + checked.id + '。')
    }
    if (op === 'report') {
      record(order(id), params.note, result.taskId)
      localStorage.removeItem(storeKey + '.pending.' + id)
      message = '已提交协作工单 ' + result.taskId + '，并保存了故障记录。'
    }
    page = 0
    dialog.close()
    await refresh()
    notice.textContent = message
  }
  async function run(op, id) {
    if (lock) return
    lock = true
    notice.textContent = ''
    if ($('#error')) $('#error').textContent = ''
    host.setAttribute('aria-busy', 'true')
    try {
      await handle(op, id)
    } catch (e) {
      ;(dialog.open ? $('#error') : notice).textContent = e.message
    } finally {
      lock = false
      host.removeAttribute('aria-busy')
    }
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (b) run(b.dataset.action, b.dataset.id)
  })
  dialog.oncancel = (e) => {
    if (lock) e.preventDefault()
  }
  board.textContent = '正在读取巡检结果…'
  run('reload')
  if (live)
    setInterval(() => {
      if (!document.hidden && !dialog.open) run('reload')
    }, 60000)
  else
    window.addEventListener('storage', (e) => {
      if (!dialog.open && e.key?.startsWith(demoKey)) run('reload')
    })
}
