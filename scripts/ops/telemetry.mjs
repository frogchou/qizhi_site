import { lstat, open } from 'node:fs/promises'

// 由本机后端传入文件名。浏览器只能读取经过筛选的监控数据。
export async function readMonitor(file, now = Date.now()) {
  if (file == null || file === '') return null
  function check(ok, message) {
    if (!ok) throw Object.assign(new Error('监控快照' + message), { status: 422 })
  }
  check(typeof file === 'string' && !/^(?:[\\/]{2}|[a-z][a-z0-9+.-]+:)/i.test(file), '请使用本地文件路径。')
  const limit = 4 * 1024 * 1024
  let data
  try {
    const stat = await lstat(file)
    check(stat.isFile(), '需要一个普通文件。')
    check(stat.size <= limit, '超过 4 MiB。')
    const handle = await open(file, 'r')
    try {
      // 限制实际读取量，避免写入程序在读取途中追加大量内容。
      const bytes = Buffer.alloc(stat.size + 1)
      let used = 0
      while (used < bytes.length) {
        const { bytesRead } = await handle.read(bytes, used, bytes.length - used)
        if (!bytesRead) break
        used += bytesRead
      }
      check(used === stat.size, '正在更新，请稍后刷新。')
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)))
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (error.status === 422) throw error
    check(false, '读取失败，请检查本地文件权限及 UTF-8 JSON 格式。')
  }

  const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  const text = (v, max = 2000) => {
    check(typeof v === 'string' && v.trim() && v.length <= max, '缺少文本或文本过长。')
    return v.trim()
  }
  const number = (v, max = Number.MAX_SAFE_INTEGER) => {
    check(Number.isFinite(v) && v >= 0 && v <= max, '指标超出范围，请检查占用率、用量和延迟。')
    return v
  }
  const trend = (items = [], max) => {
    check(Array.isArray(items), '趋势应为数字数组。')
    return items.map((v) => number(v, max))
  }
  const stamp = (v, ceiling) => {
    const format = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/
    check(typeof v === 'string' && format.test(v), '时间请用带时区的 ISO 8601 格式。')
    const value = Date.parse(v)
    const day = Date.parse(v.slice(0, 10))
    check(
      Number.isFinite(day) &&
        new Date(day).toISOString().startsWith(v.slice(0, 10)) &&
        Number.isFinite(value) &&
        value <= ceiling,
      '时间无效或晚于采样时刻。',
    )
    return new Date(value).toISOString()
  }
  function rows(list, label, transform, required = true) {
    check(Array.isArray(list) && (!required || list.length), label + '列表缺失或格式错误。')
    const seen = new Set()
    return list.map((r) => {
      check(object(r), label + '必须逐项填写。')
      const id = text(r.id, 128)
      check(!seen.has(id), label + '编号重复。')
      seen.add(id)
      return { id, ...transform(r) }
    })
  }

  check(object(data), '最外层必须是 JSON 对象。')
  const expired = (iso) => now - Date.parse(iso) > 600000
  const sampledAt = stamp(data.sampledAt, now + 60000)
  const sampled = Date.parse(sampledAt)
  const stale = expired(sampledAt)
  const hosts = rows(data.hosts, '服务器', (r) => {
    check(Number.isSafeInteger(r.queue) && r.queue >= 0, '积压条数必须为非负整数。')
    const metrics = {
      cpu: number(r.cpu, 100),
      mem: number(r.mem, 100),
      disk: number(r.disk, 100),
      size: number(r.size),
      queue: r.queue,
      trend: trend(r.trend, 100),
    }
    if (r.history !== undefined) {
      check(object(r.history), '历史数据需要包含 CPU、内存和磁盘三条曲线。')
      const series = {}
      for (const key of ['cpu', 'mem', 'disk']) {
        series[key] = trend(r.history[key], 100)
        check(
          series[key].length === 289 && series[key].at(-1) === metrics[key],
          '请提供过去 24 小时的 289 个采样点，末尾值需与当前读数一致。',
        )
      }
      metrics.history = series
      metrics.trend = series.cpu.slice(-24)
    }
    return {
      zone: text(r.zone, 128),
      ...(stale ? { cpu: null, mem: null, disk: null, size: null, queue: null, trend: [] } : metrics),
    }
  })
  const hostIds = new Set(hosts.map((h) => h.id))
  const apps = rows(data.apps, '服务', (r) => {
    check(hostIds.has(r.host), '服务对应的服务器不存在。')
    check(['ok', 'warn', 'alert', 'unknown'].includes(r.status), '服务状态无效。')
    const observedAt = stamp(r.observedAt, sampled)
    const detail = {
      status: r.status,
      latency: number(r.latency),
      summary: text(r.summary),
      trend: trend(r.trend),
    }
    const old = stale || expired(observedAt)
    return {
      name: text(r.name, 128),
      host: r.host,
      observedAt,
      ...(old ? { status: 'unknown', latency: null, summary: '采样已过期，待核实', trend: [] } : detail),
    }
  })
  const appHosts = new Map(apps.map((a) => [a.id, a.host]))
  const incidents = rows(
    data.incidents === undefined ? [] : data.incidents,
    '故障',
    (r) => {
      check(appHosts.has(r.service) && appHosts.get(r.service) === r.host, '故障关联的服务器与服务不匹配。')
      check(['P1', 'P2', 'P3'].includes(r.level), '故障等级无效。')
      const start = stamp(r.start, sampled)
      const end = r.end === null ? null : stamp(r.end, sampled)
      check(end === null || end >= start, '故障结束时间早于开始时间。')
      return {
        title: text(r.title, 256),
        host: r.host,
        service: r.service,
        level: r.level,
        start,
        end,
        cause: text(r.cause),
        action: text(r.action),
        impact: text(r.impact),
        ...(r.ticketId == null ? {} : { ticketId: text(r.ticketId, 128) }),
      }
    },
    false,
  ).sort((a, b) => b.start.localeCompare(a.start))
  return { sampledAt, stale, hosts, apps, incidents }
}
