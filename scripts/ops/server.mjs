// 下载后用 Node.js 22+ 运行本文件。默认仅使用演示数据。
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

export function makeServer(env = process.env, request = fetch) {
  const configured = ['QIZHI_BASE', 'QIZHI_TOKEN', 'QIZHI_TRANSACTION_ID', 'QIZHI_MONITOR_FILE'].some(
    (k) => env[k] !== undefined,
  )
  const live = configured ? createLive(env, request) : null
  const page = live ? html.replace('data-mode="demo"', 'data-mode="live"') : html
  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    const send = (code, value) =>
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value))
    if (req.headers.host !== host) return send(403, { error: '只允许本机访问。' })
    if (req.method === 'GET' && req.url === '/')
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page)
    if (req.url === '/favicon.ico') return res.writeHead(204).end()
    const op = /^\/api\/(read|create|toggle|report)$/.exec(req.url)?.[1]
    if (!op || req.method !== 'POST' || !live) return send(404, { error: '无此操作。' })
    if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
      return send(403, { error: '请从本机看板操作。' })
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 8192) return send(413, { error: '请求太长。' })
      }
      const input = JSON.parse(raw)
      if (!input || typeof input !== 'object' || Array.isArray(input))
        return send(400, { error: '请求格式有误。' })
      const result = await live[op](input)
      if (op === 'read') {
        result.monitor = await readMonitor(env.QIZHI_MONITOR_FILE)
        result.scope = [new URL(env.QIZHI_BASE).origin, env.QIZHI_TRANSACTION_ID, result.owner].join('/')
      }
      send(200, result)
    } catch (error) {
      if (error instanceof SyntaxError) return send(400, { error: '请输入有效的 JSON。' })
      if (error.status >= 400 && error.status <= 599) return send(error.status, { error: error.message })
      send(502, { error: '暂时无法读取中台数据，请稍后刷新。' })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = makeServer()
  server.listen(4181, '127.0.0.1', () => console.log('运维值班看板 http://127.0.0.1:4181/'))
}
