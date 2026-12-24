import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js'
import { layout, escape, icon, workbenchBrief } from './layout.mjs'
import { explorer, operations } from './explorer.mjs'
import { buildOps } from './ops/build.mjs'

const repo = fileURLToPath(new URL('../', import.meta.url))
process.chdir(repo)
const out = path.resolve('dist')
if (fs.existsSync(out)) {
  if (
    fs.lstatSync(out).isSymbolicLink() ||
    fs.realpathSync(out) !== path.join(fs.realpathSync(repo), 'dist')
  ) {
    throw new Error('输出目录不属于本站')
  }
  fs.rmSync(out, { recursive: true })
}
fs.cpSync('public', out, { recursive: true })
fs.cpSync('content', path.join(out, 'content'), { recursive: true })
const write = (file, data) => {
  const target = path.join(out, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, data)
}
const read = (filename) => fs.readFileSync(filename, 'utf8')
write('lucide-license.txt', read('node_modules/lucide-static/LICENSE'))
write('.nojekyll', '')
const configured = process.env.SITE_URL?.replace(/\/+$/, '')
if (configured && !/^https?:\/\/[^?#\s]+$/.test(configured)) throw new Error('SITE_URL 应为完整站点地址')
const root = configured ? configured + '/' : './'
const md = new MarkdownIt({ html: false, linkify: false, typographer: false })
const idFor = (file) => file.replace(/(^|\/)index\.md$/, '').replace(/\.md$/, '')
const plain = (s) =>
  s
    .replace(/!\[.*?\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*#>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const pages = new Map()
const groups = {
  studio: '智能体装配平台',
  desktop: '栖知桌面',
  factory: '栖知中台',
  developer: '开发者文档',
  api: 'API 参考',
  publish: '开发者文档',
  versions: '站点维护',
}
for (const item of fs.readdirSync('content', { recursive: true }).sort()) {
  if (!item.endsWith('.md')) continue
  const file = item.replaceAll('\\', '/')
  const source = read('content/' + file)
    .replaceAll('\r\n', '\n')
    .trim()
  const title = source.match(/^# (.+)$/m)?.[1]?.trim()
  if (!title) throw new Error('缺少标题 ' + file)
  const id = idFor(file)
  if (pages.has(id)) throw new Error('路径重复 ' + id)
  const summary = plain(source.split('\n\n')[1] || title).slice(0, 150)
  pages.set(id, { id, file, title, source, summary, group: groups[id.split('/')[0]] || '使用指南' })
}
buildOps(read, write)
const specs = fs.readdirSync('public/openapi').filter((f) => f.endsWith('.json'))
const routes = specs
  .sort()
  .flatMap((file) => operations(file.slice(0, -5), JSON.parse(read('public/openapi/' + file))))
const codeButton = `<button type="button" class="copy" aria-label="复制代码">${icon('copy')}</button>`
md.renderer.rules.fence = (tokens, i, options, context) => {
  const token = tokens[i],
    language = token.info.trim().split(/\s+/)[0] || 'text'
  const html = hljs.getLanguage(language)
    ? hljs.highlight(token.content, { language, ignoreIllegals: true }).value
    : escape(token.content)
  if (context.id === 'developer' && ['text install', 'text workbench'].includes(token.info)) {
    return workbenchBrief(token.content.trim(), token.info === 'text install')
  }
  const prompt = ['developer/integration', 'developer/workbench'].includes(context.id) && language === 'text'
  const button = prompt ? codeButton.replace('复制代码', '复制需求和文档地址') : codeButton
  return `<pre${prompt ? ' data-agent="true"' : ''}><code class="hljs${language === 'text' ? ' wrap' : ''}">${html}</code>${button}</pre>`
}
md.renderer.rules.table_open = () => '<div class="table-scroll"><table>'
md.renderer.rules.table_close = () => '</table></div>'
const index = []
for (const page of pages.values()) {
  const { id, file, title, group, source } = page
  const base = id ? '../'.repeat(id.split('/').length) : './'
  const toc = [],
    slugs = new Set()
  const tokens = md.parse(source, {})
  let section = { heading: '', anchor: '', content: [] }
  const flush = () =>
    index.push({
      id,
      title,
      group,
      heading: section.heading,
      anchor: section.anchor,
      body: plain(section.content.join(' ')),
    })
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'heading_open' && token.tag !== 'h1') {
      const text = tokens[i + 1].content.replaceAll('`', '')
      const name =
        text
          .toLowerCase()
          .replace(/[^\p{L}\p{N}_-]+/gu, '-')
          .replace(/^-|-$/g, '') || 'section'
      let slug = name,
        n = 1
      while (slugs.has(slug)) slug = name + '-' + n++
      slugs.add(slug)
      token.attrSet('id', slug)
      if (token.tag === 'h2') {
        flush()
        section = { heading: text, anchor: slug, content: [] }
        toc.push({ slug, text })
      }
    }
    if (token.type === 'inline' || token.type === 'fence') section.content.push(token.content)
    for (const child of token.children || []) {
      if (child.type !== 'link_open' && child.type !== 'image') continue
      const attribute = child.type === 'image' ? 'src' : 'href'
      const href = child.attrGet(attribute)
      if (/^(https?:|mailto:|#)/.test(href)) continue
      const [target, anchor] = href.split('#')
      const ref = path.posix.normalize(path.posix.join('content', path.posix.dirname(file), target))
      let output = ref
      if (ref.startsWith('content/') && ref.endsWith('.md')) {
        const doc = idFor(ref.slice('content/'.length))
        output = doc ? doc + '/' : ''
      }
      if (child.type === 'link_open' && output === 'examples/ops.mjs') child.attrSet('download', 'ops.mjs')
      child.attrSet(attribute, base + output + (anchor ? '#' + anchor : ''))
    }
  }
  flush()
  let body = md.renderer.render(tokens, md.options, { id })
  if (id === 'api/explorer') {
    body += explorer(routes)
    for (const op of routes)
      index.push({
        id,
        title,
        group,
        heading: op.summary,
        anchor: op.ident,
        body: op.method.toUpperCase() + ' ' + op.path + ' ' + op.service,
      })
  }
  const html = layout(page, pages, body, toc, base)
  write(path.join(id, 'index.html'), html)
}
write('search.json', JSON.stringify(index))
const docs = [...pages.values()]
const links = docs.map((p) => `- [${p.title}](${root}content/${p.file}): ${p.group}`)
write(
  'llms.txt',
  [
    '# 栖知开发文档',
    '',
    '> 为用户搭建工作台。先读开发指南，再按授权选择服务。网页根目录下的相对链接以本文件所在目录为基准。',
    '',
    '## 从这里开始',
    '',
    `- [Agent 开发指南](${root}content/developer/index.md) 安装 qizhi-workbench-builder，按用户的工作流程开发并交付 Windows 工作台和源码。先用演示数据试用，正式使用前必须连接公司中台。`,
    `- [工作台接口接入](${root}content/developer/integration.md) 自行开发网页和后端时选择接口、保存工单和检查权限。`,
    `- [运维值班看板](${root}content/developer/workbench.md) [单文件源码](${root}examples/ops.mjs)`,
    `- [周会待办示例](${root}examples/workbench.mjs)`,
    `- [全文](${root}llms-full.txt)`,
    '',
    '## 按工作台需求选入口',
    '',
    `- [工单网关](${root}content/api/gateway.md) 用于下单和领取成果。保存 orderId，按 status 轮询。`,
    `- [中台直连](${root}content/factory/api.md) 用于补答、人工验收和修订。保存 taskId，读取 task.state。`,
    `- [知识库](${root}content/factory/knowledge.md) 按用户的资料权限检索和回看原文。`,
    `- [智能体装配](${root}content/studio/api.md) 使用独立服务和凭据制作、试跑、送审智能体包。`,
    `- [桌面本地命令](${root}content/desktop/api.md) 仅适用于桌面运行时。`,
    '',
    '## OpenAPI',
    '',
    ...specs.map((name) => `- [${name}](${root}openapi/${name})`),
    '',
    '## 分篇原文',
    '',
    ...links,
    '',
  ].join('\n'),
)
write(
  'llms-full.txt',
  '# 栖知文档全文\n\n每篇文章上方注明原文件路径。相对链接从该文件所在目录解析，站点入口为 ' +
    root +
    ' 。\n\n' +
    docs.map((page) => '<!-- content/' + page.file + ' -->\n' + page.source).join('\n\n---\n\n') +
    '\n',
)
if (configured) {
  const locs = docs.map((p) => '<url><loc>' + escape(root + (p.id ? p.id + '/' : '')) + '</loc></url>')
  write(
    'sitemap.xml',
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      locs.join('') +
      '</urlset>',
  )
  write('robots.txt', 'User-agent: *\nAllow: /\nSitemap: ' + root + 'sitemap.xml\n')
}
console.log(`已生成 ${docs.length} 页文档、${routes.length} 项 HTTP 操作、${index.length} 条索引。`)
