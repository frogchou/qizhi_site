// 各处共用同一份表格和演示逻辑。静态站点不打包中台适配器和服务端配置。
import { services } from './live.mjs'

export function buildOps(read, write) {
  const part = (name) => read('scripts/ops/' + name).replaceAll('\r\n', '\n')
  const css = part('board.css')
  const ui = part('demo.mjs').replace(/^export /gm, '') + '\n' + part('client.js')
  const call = "startBoard(document.getElementById('ops'), services, styles)"
  const shared = 'const styles = ' + JSON.stringify(css) + '\n' + ui
  const client = 'const services = ' + JSON.stringify(services) + '\n' + shared + '\n' + call
  const template = `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>运维值班看板 · 栖知</title><link rel="icon" href="data:,">
<style>body{margin:clamp(10px,3vw,36px) auto;padding:0 10px;max-width:980px;background:#f6f8fc}h1{font:600 22px/1.5 "Microsoft YaHei",sans-serif;color:#0c162c}</style>
</head><body><h1>运维值班看板</h1>
<div id="ops" data-mode="demo"></div><script>`
  const html = template + client + '</script></body></html>'
  write('examples/ops-ui.js', '(() => {\n' + client + '\n})()')
  write('examples/ops.html', html)
  // 下载文件保留可读的函数源码，Node 在启动时组装浏览器脚本。
  const names = ['newShift', 'nextSlot', 'newPlan', 'inspect', 'demoStep', 'statusRows', 'startBoard']
  const makeHtml = [
    'const html = ' + JSON.stringify(template),
    '  + "const services = " + JSON.stringify(services) + "\\nconst styles = " + JSON.stringify(styles) + "\\n"',
    '  + [' + names.join(', ') + '].map(f=>f.toString()).join("\\n")',
    '  + ' + JSON.stringify('\n' + call + '</script></body></html>'),
  ].join('\n')
  write(
    'examples/ops.mjs',
    [
      '// node ops.mjs  启动后打开 http://127.0.0.1:4181/ 。修改下方服务清单即可适配自己的业务。',
      part('live.mjs'),
      shared,
      makeHtml,
      part('server.mjs'),
    ].join('\n\n'),
  )
}
