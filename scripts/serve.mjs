import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { watch } from 'node:fs'
import { resolve, sep, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const dist = resolve('dist')
const args = process.argv.slice(2)
const port = Number(
  args.includes('--port') ? args[args.indexOf('--port') + 1] : process.env.PORT || 4173,
)
const build = () => execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' })
if (args.includes('--watch')) {
  build()
  let timer
  for (const folder of ['content', 'public', 'scripts'])
    watch(folder, { recursive: true }, () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        try {
          build()
        } catch {
          console.error('构建失败，请检查上方提示。')
        }
      }, 200)
    })
}
const mime = {
  '.html': 'text/html',
  '.md': 'text/markdown',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml',
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    let file = resolve(dist, '.' + decodeURIComponent(url.pathname))
    if (file !== dist && !file.startsWith(dist + sep)) throw Error()
    if ((await stat(file)).isDirectory()) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(308, { location: url.pathname + '/' + url.search }).end()
        return
      }
      file = resolve(file, 'index.html')
    }
    const data = await readFile(file)
    res.writeHead(200, {
      'Content-Type': (mime[extname(file)] || 'text/plain') + '; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(data)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('页面不存在')
  }
})
server.listen(port, '127.0.0.1', () => console.log('栖知文档  http://127.0.0.1:' + port + '/'))
