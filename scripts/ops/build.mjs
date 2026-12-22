// 各处共用同一份表格和演示逻辑。静态站点不打包中台适配器和服务端配置。
import { icon } from '../layout.mjs'
import { services } from './live.mjs'

export function buildOps(read, write) {
  const part = (name) => read('scripts/ops/' + name).replaceAll('\r\n', '\n')
  const css = part('board.css')
  const shapes =
    'server box circle-check triangle-alert chart-line arrow-right chevron-right refresh-cw play plus clipboard-list rotate-ccw search book-open download x clock'.split(
      ' ',
    )
  const icons = Object.fromEntries(shapes.map((name) => [name, icon(name)]))
  icons.mark = read('public/mark.svg')
  const ui = [
    part('demo.mjs'),
    part('fleet.mjs').replace(/^import .*$/m, ''),
    part('charts.js'),
    part('client.js'),
  ]
    .join('\n')
    .replace(/^export /gm, '')
  const call = "startBoard(document.getElementById('ops'), services, styles, icons)"
  const shared =
    'const icons = ' + JSON.stringify(icons) + '\nconst styles = ' + JSON.stringify(css) + '\n' + ui
  const client = 'const services = ' + JSON.stringify(services) + '\n' + shared + '\n' + call
  const template = `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>运维值班看板 · 栖知</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#060e1b}</style>
</head><body>
<div id="ops" data-mode="demo"></div><script>`
  const html = template + client + '</script></body></html>'
  write('examples/ops-ui.js', '(() => {\n' + client + '\n})()')
  write('examples/ops.html', html)
  // 下载文件保留可读的函数源码，Node 在启动时组装浏览器脚本。
  const names = [
    'newShift',
    'nextSlot',
    'newPlan',
    'inspect',
    'demoStep',
    'statusRows',
    'fleet',
    'plots',
    'startBoard',
  ]
  const makeHtml = [
    'const html = ' + JSON.stringify(template),
    '  + "const services = " + JSON.stringify(services) + "\\nconst styles = " + JSON.stringify(styles) + "\\n"',
    '  + "const icons = " + JSON.stringify(icons) + "\\n"',
    '  + [' + names.join(', ') + '].map(f=>f.toString()).join("\\n")',
    '  + ' + JSON.stringify('\n' + call + '</script></body></html>'),
  ].join('\n')
  write(
    'examples/ops.mjs',
    [
      '// node ops.mjs  启动后打开 http://127.0.0.1:4181/ 。修改下方服务清单即可适配自己的业务。',
      part('live.mjs'),
      part('telemetry.mjs'),
      shared,
      makeHtml,
      part('server.mjs'),
    ].join('\n\n'),
  )
}
