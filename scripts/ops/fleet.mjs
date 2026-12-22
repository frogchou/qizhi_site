import { statusRows } from './demo.mjs'

// 案例中的数值来自模拟时钟。真实中台只有巡检结论时，负载、容量和时延保持空值。
export function fleet(snapshot, services, now) {
  const rows = statusRows(snapshot, services, now)
  const observed = (s) => s.order?.result?.observedAt || null
  if (!Number.isFinite(snapshot.now)) {
    const hosts = [...new Set(rows.map((s) => s.host))].map((id) => ({
      id,
      zone: null,
      cpu: null,
      mem: null,
      disk: null,
      size: null,
      queue: null,
      trend: [],
    }))
    const apps = rows.map((s) => ({
      id: s.id,
      name: s.name,
      host: s.host,
      status: s.status,
      summary: s.summary,
      observedAt: observed(s),
      latency: null,
      trend: [],
    }))
    return { hosts, apps, incidents: [], tickets: [] }
  }

  const base = Date.parse('2026-06-08T09:10:00+08:00')
  const stamp = (minutes) => new Date(base + minutes * 60000).toISOString()
  const clock = (iso) => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(11, 16)
  const newest = (a, b) => Date.parse(b.time) - Date.parse(a.time)
  const byService = new Map(rows.map((s) => [s.id, s]))
  const hosts = [],
    apps = [],
    incidents = [],
    tickets = []
  const sampledAt = new Date(now).toISOString()

  // 服务器、机房、CPU、内存、磁盘、磁盘容量 GB、积压条数、部署的服务。
  const inventory = [
    ['web-01', '华东', 42, 53, 38, 256, 0, 'web 商城首页 216|landing 活动落地页 129|store 店铺主页 117'],
    ['web-02', '华南', 51, 63, 47, 256, 0, 'mobile 小程序首页 151|assets 静态资源 21|detail 商品详情页 135'],
    ['app-01', '华东', 68, 70, 49, 512, 12, 'orders 订单服务 83|refund 退款受理 95|coupon 优惠券核销 36'],
    ['app-02', '华东', 55, 61, 44, 512, 0, 'payment 支付服务 71|receipt 收款凭证 44|invoice 电子发票 141'],
    ['app-03', '华南', 44, 57, 32, 512, 4, 'member 会员中心 56|address 地址簿 29|points 积分兑换 67'],
    ['app-04', '华北', 39, 45, 39, 512, 0, 'catalog 商品目录 43|price 实时价格 25|cart 购物车 49'],
    [
      'sync-01',
      '华东',
      74,
      65,
      43,
      512,
      snapshot.backlog,
      'stock 库存同步 683|reserve 库存预留 88|count 仓库盘点 156',
    ],
    [
      'sync-02',
      '华南',
      34,
      46,
      58,
      512,
      7,
      'delivery 物流同步 90|tracking 包裹跟踪 113|purchase 采购入库 76',
    ],
    ['db-01', '华东', 69, 78, 73, 2048, 0, 'order-db 订单主库 12|order-bin 订单增量备份 67'],
    ['db-02', '华南', 46, 73, 62, 2048, 0, 'account-db 会员主库 9|account-bin 会员增量备份 37'],
    ['db-03', '华东', 96, 88, 79, 4096, 268, 'sales-db 销售分析库 812|replica 销售报表副本 64'],
    [
      'cache-01',
      '华东',
      36,
      75,
      19,
      256,
      0,
      'offer-cache 活动缓存 6|cart-cache 购物车缓存 4|sku-cache 商品缓存 5',
    ],
    ['cache-02', '华北', 29, 67, 23, 256, 0, 'session 登录会话 8|geo 地区缓存 7|store-cache 门店缓存 3'],
    [
      'queue-01',
      '华东',
      87,
      79,
      72,
      1024,
      12840,
      'dispatch 出库消息投递 2160|replay 消息补发 57|route 仓库路由 84',
    ],
    ['queue-02', '华北', 33, 55, 48, 1024, 173, 'event 订单事件 46|billing 对账消息 28|stream 行为采集 16'],
    [
      'archive-01',
      '华南',
      56,
      64,
      78,
      8192,
      115,
      'backup 冷备归档 202|verify 备份校验 181|restore 恢复演练 69',
    ],
    ['archive-02', '华北', 48, 66, 94, 8192, 739, 'archive 影像归档 392|contract 合同存档 163'],
    ['search-01', '华东', 63, 72, 66, 1024, 0, 'search 商品搜索 75|suggest 搜索联想 29|rank 热词排行 40'],
    ['search-02', '华南', 61, 76, 61, 1024, 216, 'index 索引更新 84|filter 属性筛选 82|spell 搜索纠错 25'],
    [
      'media-01',
      '华南',
      78,
      62,
      74,
      2048,
      54,
      'thumb 图片缩略 117|transcode 视频转码 386|watermark 图片水印 246',
    ],
    ['notice-01', '华北', 37, 49, 40, 512, 13, 'sms 短信发送 87|push 发货通知 52|mail 邮件通知 145'],
    ['ops-01', '华北', 47, 65, 68, 2048, 0, 'metrics 指标采集 34|log 日志检索 150|alarm 告警分发 26'],
    [
      'batch-01',
      '华东',
      72,
      76,
      67,
      1024,
      91,
      'daily 销售日报 217|settle 商户结算 124|reconcile 财务对账 268',
    ],
    [
      'bridge-01',
      '华北',
      40,
      57,
      58,
      512,
      8,
      'erp 采购系统对接 82|store-sync 门店资料同步 97|carrier 物流商对接 142',
    ],
  ]
  const problems = {
    'sales-db': ['warn', 'CPU 达 96%，销售报表查询耗时 812 ms'],
    dispatch: ['alert', '积压 12,840 条，出库通知延迟'],
    archive: ['warn', '磁盘使用率 94%，剩余 491 GB'],
  }

  // 每五分钟记录一次。按演示时钟计算，往前走一步只移掉最早的样本。
  // 商城的访问高峰在午间和晚间，报表和归档任务主要集中在夜间。
  const offset = Math.floor((now - base) / 300000)
  const samples = Array.from({ length: 289 }, (_, i) => {
    const t = offset + i - 288
    const hour = ((550 + t * 5 + 1440) % 1440) / 60
    const peak = (at, width) => Math.exp(-(((hour - at) / width) ** 2))
    const cpu =
      0.58 +
      0.3 * peak(11.7, 1.8) +
      0.18 * peak(15.4, 1.1) +
      0.37 * peak(20.1, 2) +
      0.13 * peak(2.2, 0.7) +
      0.22 * peak(9, 1.4) +
      0.04 * Math.sin(t * 0.31) +
      0.025 * Math.sin(t * 1.41)
    const mem =
      0.95 +
      0.12 * peak(13, 2.2) +
      0.16 * peak(21.5, 1.8) +
      0.13 * peak(3.3, 1.4) +
      0.025 * Math.sin(t * 0.18) +
      0.012 * Math.sin(t * 0.74)
    const disk =
      0.8 * Math.sin(t * 0.067) + 0.28 * Math.sin(t * 0.34) + 1.7 * peak(2.8, 1.6) - 1.1 * peak(5.2, 1.1)
    return { t, cpu, mem, disk }
  })
  function hostHistory(id, seed, cpu, mem, disk) {
    const history = { cpu: [], mem: [], disk: [] }
    const pct = (v) => Math.max(0, Math.min(100, Math.round(v)))
    for (const s of samples) {
      const { t } = s
      const weight = Math.min(1, Math.abs(t) / 9)
      const wave = Math.sin(seed * 3.8 + t * 0.65) + Math.sin(seed * 2 + t * 1.53)
      let load = cpu * (1 + weight * (s.cpu - 1 + wave * 0.08))
      let used = disk + weight * (s.disk + Math.sin(seed + t * 0.21))
      // 09:01 报表查询并发，09:07 仓库回执超时。归档盘 08:46 越过 90%。
      if (id === 'db-03') load = t < -1 ? 64 * s.cpu + wave * 5 : t === -1 ? 89 : cpu
      if (id === 'queue-01') load = t < 0 ? 57 * s.cpu + wave * 6 : cpu
      if (id === 'archive-02') used = t < 0 ? Math.min(89, 86 + s.disk) + Math.max(0, 8 + t) : disk
      history.cpu.push(pct(load))
      history.mem.push(pct(mem * (1 + weight * (s.mem - 1 + 0.05 * Math.cos(seed + t * 0.43)))))
      history.disk.push(pct(used))
    }
    return history
  }

  // 相同采样时刻返回相同结果。每五分钟采一个点，指标末值与列表里显示的数值相同。
  function series(last, seed, at, ramp = false) {
    const offset = Math.floor((Date.parse(at) - base) / 300000)
    return Array.from({ length: 24 }, (_, i) => {
      if (i === 23) return last
      const t = offset + i - 23
      const noise = Math.sin(t * 1.61 + seed) * 0.13 + Math.cos(t * 0.51 - seed) * 0.08
      const scale = ramp ? 0.43 + Math.min(1, Math.max(0, (t + 7) / 7)) * 0.51 : 0.94
      return Math.max(1, Math.round(last * (scale + noise)))
    })
  }
  for (const [id, zone, cpu, mem, disk, capacity, queue, instances] of inventory) {
    const history = hostHistory(id, hosts.length, cpu, mem, disk)
    const trend = history.cpu.slice(-24)
    const current = history.disk.at(-1)
    hosts.push({
      id,
      zone,
      cpu: trend.at(-1),
      mem: history.mem.at(-1),
      disk: current,
      size: Math.ceil((capacity * current) / 100),
      queue,
      trend,
      history,
    })
    for (const instance of instances.split('|')) {
      const [key, title, sample] = instance.split(' ')
      const row = byService.get(key)
      const status = row?.status || problems[key]?.[0] || 'ok'
      const latency = status === 'unknown' ? null : key === 'stock' && status === 'ok' ? 78 : Number(sample)
      const summary = row?.summary || problems[key]?.[1] || '响应 ' + latency + ' ms'
      const observedAt = row ? observed(row) : sampledAt
      apps.push({
        id: key,
        name: row?.name || title,
        host: id,
        status,
        latency,
        summary,
        observedAt,
        trend: latency === null ? [] : series(latency, apps.length, observedAt, status !== 'ok'),
      })
    }
  }

  // 工单与故障共享时间线。时间偏移按交班时刻固定，推进演示不改写既往事件。
  const cases = [
    [
      'dispatch',
      'P1',
      -3,
      null,
      '出库消息积压',
      '华东仓收不到部分拣货指令',
      '仓库回执超时，投递速度低于入队速度',
      '已转到备用消费组，正在核对 12,840 条待投递消息。',
      '刘明',
    ],
    [
      'sales-db',
      'P2',
      -9,
      null,
      '销售分析库负载过高',
      '运营人员刷新报表需要等待',
      '早报汇总与临时导出同时读取明细表',
      '已暂停非紧急导出，正在复查日报完成后的 CPU 和查询耗时。',
      '陈越',
    ],
    [
      'archive',
      'P3',
      -24,
      null,
      '影像归档空间告警',
      '商品原图的归档空间仅剩 491 GB',
      '促销素材集中上传，冷存储迁移滞后',
      '已将上月影像送入冷存储，正在逐批核对文件数。',
      '许静',
    ],
    [
      'push',
      'P2',
      -18,
      -4,
      '发货通知延迟',
      '186 笔订单未及时收到发货提醒',
      '通知服务批量提交超时',
      '拆分批次补发，186 条消息均已收到回执，无重复发送。',
      '赵青',
    ],
    [
      'price',
      'P2',
      -47,
      -31,
      '活动商品价格更新慢',
      '12 件商品仍展示原价',
      '价格缓存沿用了旧活动版本',
      '更新缓存版本，复查 12 件商品与结算页价格一致。',
      '周林',
    ],
    [
      'search',
      'P2',
      -98,
      -81,
      '商品搜索耗时上升',
      '部分商品搜索超过 2 秒',
      '新品索引任务占满查询线程',
      '将索引写入移到副本，连续五次查询均低于 100 ms。',
      '高远',
    ],
    [
      'backup',
      'P3',
      -215,
      -188,
      '订单冷备校验失败',
      '凌晨备份缺少一个分片',
      '归档传输中断',
      '补传缺失分片，恢复演练中的订单总数与原库一致。',
      '许静',
    ],
    [
      'reconcile',
      'P2',
      -418,
      -384,
      '日终对账存在差额',
      '财务暂缓生成结算表',
      '跨日退款记录尚未同步',
      '补齐 7 笔退款记录，财务复核后差额归零。',
      '赵青',
    ],
    [
      'thumb',
      'P3',
      -713,
      -690,
      '新品缩略图加载失败',
      '24 张图片无法展示',
      '高分辨率图片超出任务限额',
      '分批重新生成，抽查移动端和网页均可打开。',
      '刘明',
    ],
    [
      'invoice',
      'P2',
      -820,
      -785,
      '开票回执缺失',
      '商户看不到开票进度',
      '开票平台限流导致回执延后',
      '按原请求编号获取回执，确认 62 张发票均已入账。',
      '陈越',
    ],
    [
      'carrier',
      'P3',
      -1027,
      -1015,
      '物流轨迹更新慢',
      '两家物流商的包裹轨迹滞后',
      '物流商批次上报时间调整',
      '对齐增量同步时间后，最近一小时轨迹已全部补齐。',
      '周林',
    ],
  ]
  for (const [service, level, from, to, title, impact, cause, action, owner] of cases) {
    const id = 'INC-' + (8640 - incidents.length)
    const ticketId = 'TX-' + (9426 - tickets.length)
    const start = stamp(from),
      end = to === null ? null : stamp(to)
    const host = apps.find((s) => s.id === service).host
    incidents.push({ id, title, host, service, level, start, end, cause, action, impact, ticketId })
    tickets.push({
      id: ticketId,
      title,
      service,
      state: end ? 'accepted' : 'executing',
      time: start,
      shared: true,
      owner,
      incidentId: id,
      result: null,
      detail: [
        clock(start) + '  ' + host + ' · ' + impact,
        '原因 · ' + cause,
        (end ? clock(end) + '  已恢复' : '处理中') + ' · ' + action,
      ].join('\n'),
    })
  }
  const stock = byService.get('stock')
  if (stock?.order) {
    const tx = snapshot.orders.find((o) => o.shared && o.service === 'stock' && o.sourceId)
    const ok = snapshot.orders
      .filter((o) => !o.shared && o.service === 'stock' && o.result?.status === 'ok')
      .at(-1)
    const end = snapshot.stockRecoveredAt ?? ok?.result.observedAt ?? null
    const last = stock.order.result
    const partial = last?.status === 'alert' && last.action !== '无'
    incidents.push({
      id: 'INC-8641',
      title: '库存同步积压',
      host: stock.host,
      service: 'stock',
      level: 'P1',
      start: stamp(0),
      end,
      ticketId: tx?.id || stock.order.id,
      impact: '促销商品的可售库存更新滞后',
      cause: partial || end ? '部分商品编码不匹配' : '库存变更等待超过 10 分钟，原因待核对',
      action: end
        ? '运营已核对编码并补单，复查确认积压清零。'
        : tx
          ? '已提交协作工单，等待复查。'
          : partial
            ? last.action
            : '已记录 36 笔积压，等待值班人安排处理。',
    })
  }
  incidents.sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  return { hosts, apps, incidents, tickets: tickets.sort(newest) }
}
