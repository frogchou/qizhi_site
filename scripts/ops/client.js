function startBoard(host, services, css, icons) {
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${css}</style><section aria-label="运维值班看板">
    <div id="board"></div><div id="notice" role="status"></div></section><dialog aria-labelledby="dialog-title"></dialog>`
  const $ = (selector) => root.querySelector(selector)
  const board = $('#board'),
    notice = $('#notice'),
    dialog = $('dialog')
  const live = host.dataset.mode === 'live'
  const demoKey = 'qizhi.ops.v2.demo'
  const value = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c],
    )
  const name = (id) => getApp(id)?.name || services.find((s) => s.id === id)?.name || '事务'
  const status = { warn: '告警', alert: '异常', ok: '正常', unknown: '待核实' }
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
  const time = (t) =>
    !t
      ? '—'
      : (live || date.format(new Date(t)) !== date.format(new Date(now()))
          ? date.format(new Date(t)) + ' '
          : '') + clock.format(new Date(t))
  const label = (op, text, id = '', cls = '') =>
    `<button type="button" data-action="${op}" data-id="${value(id)}" class="${cls}">${value(text)}</button>`
  let tab = 'home',
    snapshot,
    journal = [],
    storeKey,
    lock = false,
    page = 0,
    stale = false
  const now = () => snapshot.now || Date.now()
  const order = (id) => orders.find((o) => o.id === id)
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

  const menu = {
    home: '总览',
    hosts: '服务器',
    apps: '服务',
    incidents: '故障',
    orders: '工单',
    plans: '定时任务',
    logs: '故障日志',
  }
  const metrics = { cpu: 'CPU', mem: '内存', disk: '磁盘', size: '用量', queue: '积压' }
  const unit = { cpu: '%', mem: '%', disk: '%', size: ' GB', queue: ' 条' }
  const metric = (h, k) =>
    h[k] == null ? '—' : h[k].toLocaleString('en-US', { maximumFractionDigits: 1 }) + unit[k]
  const getApp = (id) => model.apps.find((a) => a.id === id)
  const getHost = (id) => model.hosts.find((h) => h.id === id)
  const getIncident = (id) => model.incidents.find((i) => i.id === id)
  const onHost = (id) => model.apps.filter((a) => a.host === id)
  const issueOf = (o) => model.incidents.find((i) => i.ticketId === o.id)
  const updated = (o) =>
    [o.time, o.updatedAt, issueOf(o)?.end].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0]
  const tone = (s) =>
    s === 'accepted' ? 'ok' : s.includes('fail') ? 'alert' : s.startsWith('awaiting') ? 'warn' : 'blue'
  const btn = (op, id, html, cls = '') =>
    `<button type="button" class="${cls}" data-action="${op}" data-id="${value(id)}">${html}</button>`
  const select = (id, entries, chosen, title) =>
    `<select aria-label="${title}" data-field="${id}">${Object.entries(entries)
      .map(
        ([k, v]) =>
          `<option value="${value(k)}" ${String(chosen) === k ? 'selected' : ''}>${value(v)}</option>`,
      )
      .join('')}</select>`
  const sortHosts = () => [...model.hosts].sort((a, b) => (b[rank] ?? -1) - (a[rank] ?? -1))
  const indicator = (s, t) =>
    `<span class="tag ${s}">${icons[s === 'ok' ? 'circle-check' : s === 'blue' ? 'refresh-cw' : s === 'warn' ? 'clock' : 'triangle-alert']}${value(t)}</span>`
  const count = (items, test) => items.filter(test).length
  let model,
    orders,
    chart,
    rank = 'cpu',
    hours = 24,
    query = '',
    filter = '',
    timer
  function render() {
    model = snapshot.monitor ? { ...snapshot.monitor, tickets: [] } : fleet(snapshot, services, now())
    orders = [...snapshot.orders, ...model.tickets].sort(
      (a, b) => Date.parse(updated(b)) - Date.parse(updated(a)),
    )
    chart = plots(model.hosts, hours, model.sampledAt ? Date.parse(model.sampledAt) : now(), clock)
    const tabs = Object.entries(menu)
      .map(([k, v]) => btn('tab', k, v, tab === k ? 'active' : ''))
      .join('')
    const scope = live ? '中台 · ' + value(snapshot.project) : '演示环境'
    const title =
      { home: '运维总览', apps: '服务状态', hosts: '服务器清单', incidents: '故障记录', orders: '工单记录' }[
        tab
      ] || menu[tab]
    board.innerHTML = `<div class="top">
   <div class="brand">${icons.mark}栖知运维</div><nav aria-label="运维工作台">${tabs}</nav>
   <div class="meta"><span><i></i>${scope} · ${clock.format(now())}<span class="zone"> 北京时间</span></span>
    <button data-action="${live ? 'reload' : 'reset'}" title="${live ? '刷新' : '重置演示'}" aria-label="${live ? '刷新' : '重置演示'}">${live ? icons['refresh-cw'] : icons['rotate-ccw']}</button>
    ${host.dataset.guide ? `<a href="#main">${icons['book-open']}搭建教程</a>` : ''}</div></div>
   <div class="main">
   <div class="bar head"><h1>${title}</h1><div class="tools">
    ${tab === 'home' ? select('hours', { 24: '最近 24 小时', 12: '最近 12 小时', 6: '最近 6 小时' }, hours, '趋势时间范围') : ''}
    ${live ? '' : btn('tick', '', icons.play + '模拟 5 分钟')}
    ${btn('add', '', icons.plus + '添加定时任务', 'primary')}</div></div>
    ${live ? `<div class="banner">${model.stale ? '监控采样已超过 10 分钟，当前读数待核实。' : model.sampledAt ? '监控采样于 ' + time(model.sampledAt) : '当前按定时巡检显示服务状态。连接监控文件可查看资源排行和故障。'}</div>` : ''}
    ${tab === 'home' ? overview() : `<div class="panel inventory">${toolbar()}<div id="list">${list()}</div></div>`}
    </div>`
    for (const b of root.querySelectorAll('nav button'))
      b.setAttribute('aria-pressed', String(b.dataset.id === tab))
    chart.bind($('.plot'))
    const search = $('#lookup')
    if (search)
      search.oninput = () => {
        query = search.value
        page = 0
        $('#list').innerHTML = list()
      }
    for (const el of root.querySelectorAll('[data-field]'))
      el.onchange = () => {
        const key = el.dataset.field
        if (key === 'hours') hours = +el.value
        if (key === 'filter') filter = el.value
        if (key === 'rank') rank = el.value
        page = 0
        render()
      }
  }
  function overview() {
    const { hosts, apps, incidents } = model
    const ok = count(apps, (a) => a.status === 'ok')
    const pct = apps.length ? (100 * ok) / apps.length : 0
    const active = incidents.filter((i) => !i.end)
    const p1 = count(active, (i) => i.level === 'P1')
    const kpi = (id, icon, title, n, u, extra, cls = '') =>
      btn(
        'kpi',
        id,
        `${icons[icon]}<span>${title}<strong>${n} <em>${u}</em></strong></span>${extra}`,
        'kpi ' + cls,
      )
    const circle = `<span class="ring" style="--p:${pct}%"><b>${pct.toFixed(1)}%</b></span>`
    const buckets = Array.from({ length: 25 }, (_, i) => {
      const end = now() - (24 - i) * 3600000
      return incidents.filter(
        (d) => Date.parse(d.start) <= end && (!d.end || Date.parse(d.end) > end - 3600000),
      ).length
    })
    const sparkHosts = hosts.filter((h) => h.cpu !== null).map((h) => h.cpu)
    const sparkApps = hosts
      .map((h) => onHost(h.id).filter((a) => a.latency !== null))
      .filter((arr) => arr.length)
      .map((arr) => arr.reduce((sum, a) => sum + a.latency, 0) / arr.length)
    const strip = `<div class="panel strip">
    ${kpi('hosts', 'server', '服务器', hosts.length, '台', `<span title="各服务器 CPU 使用率">${chart.spark(sparkHosts, '#338dff', true)}</span>`)}
    ${kpi('apps', 'box', '服务总数', apps.length, '个', `<span title="各服务器上的服务平均响应时间">${chart.spark(sparkApps, '#388eff')}</span>`)}
    ${kpi('ok', 'circle-check', '正常服务', ok, '个', circle, 'ok')}
    ${kpi('active', 'triangle-alert', '未恢复故障', live && !model.incidents?.length && !snapshot.monitor ? '—' : active.length, '', live && !snapshot.monitor ? '' : `<div class="levels">${p1} 严重 <span>${active.length - p1} 告警</span></div>${incidents.length ? '<span class="mini" title="近 24 小时各时段内的故障数">' + chart.spark(buckets, '#ff7474') + '</span>' : ''}`, 'alert')}
  </div>`
    const block = (key, title, icon, content) =>
      `<div class="panel feed ${key}"><div class="panelhead"><h2>${icons[icon]}${title}</h2>${btn('tab', key, '查看全部' + icons['arrow-right'], 'link')}</div>${content}</div>`
    return (
      strip +
      `<div class="analysis">
    <div class="panel trend"><div class="panelhead"><h2>${icons['chart-line']}资源使用趋势</h2><div class="legend">${chart.legend}</div></div>${chart.plot()}</div>
    <div class="panel ranking"><div class="panelhead"><h2>${icons.server}服务器排行</h2>
    <div class="switch">${Object.entries(metrics)
      .map(([k, v]) => label('rank', v, k, rank === k ? 'active' : ''))
      .join('')}</div></div>${ranking()}</div>
   </div><div class="feeds">${block('incidents', '最近故障', 'triangle-alert', issuesTable(incidents.slice(0, 6)))}${block('orders', '最新工单', 'clipboard-list', orderTable(orders.slice(0, 6)))}</div>`
    )
  }
  function ranking() {
    const top = sortHosts()
      .filter((h) => h[rank] != null)
      .slice(0, 5)
    const mx = unit[rank] === '%' ? 100 : Math.max(1, top[0]?.[rank] || 0)
    return (
      `<div class="rankrow captions"><span>排名</span><span>服务器</span><span>主要服务</span><span>${{ size: '已用磁盘空间', queue: '消息积压' }[rank] || metrics[rank] + ' 使用率'}</span></div>` +
      (top
        .map((h, i) => {
          const app = onHost(h.id)[0]
          const v = (h[rank] / mx) * 100
          return btn(
            'host',
            h.id,
            `<span><b class="position">${i + 1}</b></span><b class="name">${value(h.id)}</b><span class="clip">${value(app?.name || h.zone)}</span><span class="measure"><span class="track"><i style="width:${v}%;--ink:${v >= 90 ? '#ff6b71' : v >= 80 ? '#ffad53' : '#55c5fa'}"></i></span>${metric(h, rank)}</span>`,
            'rankrow',
          )
        })
        .join('') || '<div class="empty">暂无资源采样</div>')
    )
  }
  function issuesTable(data) {
    return (
      `<div class="event captions"><span>级别</span><span>故障 / 影响范围</span><span>服务器</span><span>发生时间</span><span>恢复时间</span></div>` +
      (data
        .map((i) =>
          btn(
            'incident',
            i.id,
            `<b class="badge ${i.level}">${i.level}</b><span class="clip"><b class="name">${value(i.title)}</b><small>${value(i.impact)}</small></span><span class="clip">${value(i.host)}</span><span>${time(i.start)}</span><span class="${i.end ? 'ok' : 'alert'}">${i.end ? time(i.end) : '未恢复'}</span>`,
            'event',
          ),
        )
        .join('') || '<div class="empty">暂无符合条件的故障</div>')
    )
  }
  function orderTable(data) {
    return (
      `<div class="ticket captions"><span>工单编号</span><span>工单 / 处理经过</span><span>状态</span><span>更新时间</span></div>` +
      (data
        .map((o) => {
          const summary =
            issueOf(o)?.action ||
            (o.result?.action && o.result.action !== '无' ? o.result.action : o.result?.summary) ||
            o.detail?.split('\n').at(-1)
          return btn(
            'view',
            o.id,
            `<b class="name clip">${value(o.id)}</b><span class="clip"><b>${value(o.title)}</b><small>${value(summary)}</small></span>${indicator(tone(o.state), state[o.state] || o.state)}<span>${time(updated(o))}</span>`,
            'ticket',
          )
        })
        .join('') || '<div class="empty">暂无符合条件的工单</div>')
    )
  }

  function toolbar() {
    const choices = {
      hosts: [...new Set(model.hosts.map((h) => h.zone).filter(Boolean))].map((z) => [z, z]),
      apps: Object.entries(status),
      incidents: [
        ['active', '未恢复'],
        ['closed', '已恢复'],
        ['P1', 'P1 严重'],
        ['P2', 'P2'],
        ['P3', 'P3'],
      ],
      orders: [
        ['personal', '巡检'],
        ['shared', '事务'],
        ...Array.from(new Set(orders.map((o) => o.state)), (s) => [s, state[s] || s]),
      ],
      plans: [
        ['enabled', '运行中'],
        ['paused', '已暂停'],
      ],
    }
    const tips = {
      hosts: '服务器或服务名',
      apps: '服务、服务器或巡检结果',
      incidents: '故障、服务器、影响或原因',
      orders: '单号、经办人或处理经过',
      plans: '服务名',
      logs: '日志正文或单号',
    }
    return `<div class="bar toolbar"><div class="tools"><label class="search">${icons.search}<input type="search" id="lookup" value="${value(query)}" aria-label="搜索${menu[tab]}" placeholder="${tips[tab]}"></label>
    ${choices[tab] ? select('filter', Object.fromEntries([['', '全部'], ...choices[tab]]), filter, '筛选' + menu[tab]) : ''}
    ${tab === 'hosts' ? select('rank', Object.fromEntries(Object.keys(metrics).map((k) => [k, metrics[k] + ' 从高到低'])), rank, '服务器排序') : ''}</div>
    ${tab === 'logs' ? '<small>日志仅保存在本机</small>' + btn('export', '', icons.download + '导出日志') : `<small>事务 · ${value(snapshot.project)}</small>`}</div>`
  }
  function list() {
    const priority = { alert: 0, warn: 1, unknown: 2, ok: 3 }
    let rows = {
      hosts: sortHosts(),
      apps: [...model.apps].sort((a, b) => priority[a.status] - priority[b.status]),
      incidents: model.incidents,
      orders,
      plans: snapshot.plans,
      logs: journal,
    }[tab]
    const match = {
      hosts: (d) => d.zone === filter,
      apps: (d) => d.status === filter,
      incidents: (d) => filter === (d.end ? 'closed' : 'active') || filter === d.level,
      orders: (d) => d.state === filter || filter === (d.shared ? 'shared' : 'personal'),
      plans: (d) => filter === (d.enabled ? 'enabled' : 'paused'),
    }
    if (filter && match[tab]) rows = rows.filter(match[tab])
    if (query.trim())
      rows = rows.filter((d) =>
        [
          d.id,
          d.title,
          d.name,
          d.host,
          d.zone,
          d.impact,
          d.cause,
          d.action,
          d.owner,
          d.detail,
          d.note,
          d.summary,
          d.result?.summary,
          d.service && name(d.service),
          ...(tab === 'hosts' ? onHost(d.id).map((a) => a.name) : []),
        ]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    const total = Math.max(1, Math.ceil(rows.length / 10))
    page = Math.min(page, total - 1)
    const data = rows.slice(page * 10, page * 10 + 10)
    let body = ''
    if (tab === 'orders') body = orderTable(data)
    if (tab === 'incidents') body = issuesTable(data)
    if (tab === 'hosts')
      body =
        `<div class="asset captions"><span>服务器 / 区域</span><span>服务</span>${['CPU', '内存', '磁盘', '已用空间', '消息积压', 'CPU 近 2 小时'].map((t) => `<span>${t}</span>`).join('')}</div>` +
        data
          .map((h) =>
            btn(
              'host',
              h.id,
              `<span class="clip"><b class="name">${value(h.id)}</b><small>${value(h.zone)}</small></span><span>${onHost(h.id).length} 个</span>${Object.keys(
                metrics,
              )
                .map((k) => `<span class="${k === rank ? 'name' : ''}">${metric(h, k)}</span>`)
                .join('')}<span>${chart.spark(h.trend, '#52caff')}</span>`,
              'asset',
            ),
          )
          .join('')
    if (tab === 'apps')
      body =
        `<div class="app captions"><span>服务 / 服务器</span><span>状态</span><span>最新结果</span><span>响应时间</span><span>采样时间</span></div>` +
        data
          .map((a) =>
            btn(
              'app',
              a.id,
              `<span class="clip"><b class="name">${value(a.name)}</b><small>${value(a.host)}</small></span>${indicator(a.status, status[a.status])}<span class="clip">${value(a.summary)}</span><span>${a.latency == null ? '—' : a.latency + ' ms'}</span><span>${time(a.observedAt)}</span>`,
              'app',
            ),
          )
          .join('')
    if (tab === 'plans')
      body = data
        .map(
          (d) =>
            `<div class="line"><div><b>${value(name(d.service))} · 每 ${d.minutes} 分钟</b><small>${channel[d.channel]} · ${d.auto ? '按预案自动处理' : '只读巡检'}</small></div><span class="sub">${d.enabled ? '下次 ' + time(d.nextAt) : '已暂停'}</span>${label('toggle', d.enabled ? '暂停' : '恢复', d.id)}</div>`,
        )
        .join('')
    if (tab === 'logs')
      body = data
        .map(
          (d) =>
            `<div class="log"><small>${time(d.time)} · ${value(name(d.service))} · ${value(d.id)}${d.report ? ' · 协作 ' + value(d.report) : ''}</small><p class="detail">${value(d.note)}</p>${order(d.report || d.id) ? label('view', '查看工单', d.report || d.id, 'link') : ''}</div>`,
        )
        .join('')
    const tip =
      query || filter
        ? '没有符合条件的记录'
        : tab === 'logs'
          ? '打开一张巡检工单，写下处理经过，点「保存日志」。'
          : tab === 'plans'
            ? '点「添加定时任务」设置巡检时间。'
            : '暂无记录'
    return (
      (data.length ? body : `<div class="empty">${tip}</div>`) +
      `<div class="pages">共 ${rows.length} 条 ${page ? label('prev', '上一页') : ''}${page + 1} / ${total}${page + 1 < total ? label('next', '下一页') : ''}</div>`
    )
  }
  function open(title, body) {
    dialog.innerHTML = `<div class="bar"><strong id="dialog-title">${value(title)}</strong>${btn('close', '', icons.x + '关闭', 'link')}</div><div class="content">${body}<div id="error" role="alert"></div></div>`
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    $('dialog button').focus()
  }
  const pair = (key, t) => `<div class="pair"><small>${key}</small><b>${value(t)}</b></div>`
  function links(title, items, op) {
    return !items.length
      ? ''
      : `<h3>${title}</h3>` +
          items
            .map((i) =>
              btn(
                op,
                i.id,
                `<span class="clip">${value(i.title || i.name)}<small>${value(i.summary || i.id)}</small></span>${op === 'app' ? indicator(i.status, status[i.status]) : op === 'incident' ? `<span class="${i.end ? 'ok' : 'alert'}">${i.end ? time(i.end) + ' 恢复' : '未恢复'}</span>` : value(state[i.state] || i.state)}${icons['chevron-right']}`,
                'related',
              ),
            )
            .join('')
  }
  function detail(op, id) {
    if (op === 'host') {
      const h = getHost(id)
      const local =
        h.history && plots([h], hours, model.sampledAt ? Date.parse(model.sampledAt) : now(), clock)
      open(
        h.id + ' · ' + (h.zone || '服务器'),
        `<div class="facts">${Object.keys(metrics)
          .map((k) =>
            pair({ size: '已用空间', queue: '消息积压', disk: '磁盘使用率' }[k] || metrics[k], metric(h, k)),
          )
          .join('')}${pair('部署服务', onHost(id).length + ' 个')}</div>
    ${local ? `<h3>最近 ${hours} 小时</h3><div class="legend">${local.legend}</div><div class="local-plot">${local.plot()}</div>` : ''}
    ${links(
      '关联故障',
      model.incidents.filter((i) => i.host === id),
      'incident',
    )}${links('部署服务', onHost(id), 'app')}${links('近期工单', orders.filter((o) => getApp(o.service)?.host === id || issueOf(o)?.host === id).slice(0, 5), 'view')}`,
      )
      local?.bind($('dialog .plot'))
    } else if (op === 'app') {
      const a = getApp(id)
      const plan = snapshot.plans.find((p) => p.service === id)
      open(
        a.name,
        `${indicator(a.status, status[a.status])} ${label('host', a.host, a.host, 'link')}<p>${value(a.summary)}</p><div class="facts">${pair('最近采样', time(a.observedAt))}${pair('响应时间', a.latency == null ? '—' : a.latency + ' ms')}${pair('定时巡检', plan ? (plan.enabled ? '每 ' + plan.minutes + ' 分钟' : '已暂停') : '未设置')}</div>
    ${links(
      '故障记录',
      model.incidents.filter((i) => i.service === id),
      'incident',
    )}${links('近期工单', orders.filter((o) => o.service === id || issueOf(o)?.service === id).slice(0, 5), 'view')}
    ${plan ? label('tab', '查看定时任务', 'plans') : catalog().some((s) => s.id === id) ? label('add', '添加定时任务', id, 'primary') : ''}`,
      )
    } else {
      const i = getIncident(id)
      open(
        i.title,
        `<small>${value(i.id)} · ${i.level} · ${value(name(i.service))} ${label('host', i.host, i.host, 'link')}</small>
    <div class="facts">${pair('发生时间', time(i.start))}${pair('恢复时间', i.end ? time(i.end) : '未恢复')}${pair(i.end ? '处理用时' : '已持续', Math.max(0, Math.floor(((i.end ? Date.parse(i.end) : now()) - Date.parse(i.start)) / 60000)) + ' 分钟')}</div>
    <h3>影响范围</h3><p>${value(i.impact)}</p><h3>原因</h3><p>${value(i.cause)}</p><h3>处理经过</h3><p>${value(i.action)}</p>
    ${links('关联工单', [order(i.ticketId), ...orders.filter((o) => !live && o.service === 'stock' && o.service === i.service && o.id !== i.ticketId && Date.parse(o.time) >= Date.parse(i.start) && (!i.end || Date.parse(o.time) <= Date.parse(i.end)))].filter(Boolean).slice(0, 6), 'view')}`,
      )
    }
  }
  const catalog = () =>
    live ? services : [...services, ...model.apps.filter((a) => !services.some((s) => s.id === a.id))]
  function go(dest, condition = '') {
    dialog.close()
    tab = dest
    filter = condition
    query = ''
    page = 0
    render()
    if (host.getBoundingClientRect().top < 0) host.scrollIntoView()
  }
  function addPlan(selected) {
    const options = catalog().filter((s) => !snapshot.plans.some((p) => p.service === s.id))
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
    if (selected) form.elements.service.value = selected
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
    const incident = issueOf(o) || (!live && o.service === 'stock' ? getIncident('INC-8641') : null)
    const shared = o.shared && o.state === 'awaiting_review'
    const detail = o.result
      ? o.result.summary + '\n处理记录 · ' + o.result.action
      : o.detail || '尚无巡检正文'
    const reported =
      journal.find((l) => l.id === id && l.report) ||
      snapshot.orders.find((t) => t.shared && t.detail.includes('关联巡检工单 ' + id))
    open(
      o.title,
      `<small>${o.owner ? '经办人 · ' + value(o.owner) + ' · ' : ''}${time(o.time)} · ${o.shared ? '事务' : '巡检'} · ${value(state[o.state] || o.state)}</small>
      <small>${value(o.id)}${o.result ? ' · 采样时间 ' + time(o.result.observedAt) : ''}</small><p class="detail">${value(detail)}</p>
      ${live && issueOf(o) ? '<h3>故障处理经过</h3><p>' + value(incident.action) + '</p>' : ''}
      ${incident ? label('incident', '故障详情 · ' + incident.title, incident.id, 'link') : ''}
      ${o.sourceId && order(o.sourceId) ? label('view', '原巡检单 · ' + o.sourceId, o.sourceId, 'link') : ''}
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
    if (op === 'add') return addPlan(id)
    if (op === 'tab') return go(id)
    if (op === 'kpi') return id === 'active' ? go('incidents', id) : id === 'ok' ? go('apps', id) : go(id)
    if (op === 'rank') {
      rank = id
      return render()
    }
    if (['host', 'app', 'incident'].includes(op)) return detail(op, id)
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
      tab = 'home'
      rank = 'cpu'
      hours = 24
      filter = query = ''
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
        return go('logs')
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
    } else if (op === 'tick') {
      tab = 'home'
      message = '已推进 5 分钟，查看最新工单可核对巡检结果。'
    }
    let result
    if (live) result = await remote(op, params)
    else {
      const next = demoStep(snapshot, op, params, catalog())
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
    if (op !== 'toggle') filter = query = ''
    page = 0
    dialog.close()
    await refresh()
    notice.textContent = message
    clearTimeout(timer)
    if (message) timer = setTimeout(() => (notice.textContent = ''), 3300)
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
