import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { operations } from '../explorer.mjs'

const read = (path) => fs.readFileSync('dist/' + path, 'utf8')
const files = new Set(fs.readdirSync('dist', { recursive: true }).map((p) => p.replaceAll('\\', '/')))
const html = new Map([...files].filter((p) => p.endsWith('index.html')).map((p) => [p, read(p)]))
const base = new URL('https://test.example/qizhi_site/')
const index = JSON.parse(read('search.json'))

function checkLink(from, href) {
  const url = new URL(href, new URL(from, base))
  if (url.origin !== base.origin) return
  const details = from + ' → ' + href
  assert.ok(url.pathname.startsWith(base.pathname), details)
  const target =
    decodeURIComponent(url.pathname.slice(base.pathname.length)) +
    (url.pathname.endsWith('/') ? 'index.html' : '')
  assert.ok(files.has(target), details)
  if (url.hash && html.has(target)) {
    assert.ok(html.get(target).includes('id="' + decodeURIComponent(url.hash.slice(1)) + '"'), details)
  }
}

test('所有页面在项目子目录下均能访问，链接、目录锚点和资源有效', () => {
  const errors = []
  for (const [filename, content] of html) {
    const ids = [...content.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    assert.equal(new Set(ids).size, ids.length, filename + ' 有重复的 DOM ID')
    for (const [, href] of content.matchAll(/\s(?:href|src|data-file)="([^"]+)"/g)) {
      try {
        checkLink(filename, href)
      } catch (err) {
        errors.push(err.message)
      }
    }
  }
  assert.deepEqual([...new Set(errors)], [])
  assert.ok(html.has('index.html'))
  assert.equal(html.size, [...files].filter((p) => p.endsWith('.md')).length)
})

test('搜索索引、Markdown 原文、Agent 全文与发布地址同步', () => {
  const root = process.env.SITE_URL?.replace(/\/+$/, '') + '/'
  const links = read('llms.txt')
  const full = read('llms-full.txt')
  for (const file of files) {
    if (!file.endsWith('.md')) continue
    assert.ok(links.includes(file + ')'), file)
    assert.ok(full.includes(read(file).replaceAll('\r\n', '\n').trim()), file)
  }
  for (const [, href] of links.matchAll(/\]\(([^)]+)\)/g)) {
    if (process.env.SITE_URL) assert.ok(href.startsWith(root), href)
    checkLink('llms.txt', href.replace(root, './'))
  }
  if (process.env.SITE_URL) {
    assert.ok(read('robots.txt').includes(root + 'sitemap.xml'))
    assert.equal([...read('sitemap.xml').matchAll(/<loc>/g)].length, html.size)
  }
  for (const { id, anchor } of index) checkLink('index.html', (id ? id + '/' : './') + '#' + anchor)
  assert.equal(index.filter((item) => !item.anchor).length, html.size)
})

test('Agent 指南分开提供安装指令和开发指令，手动安装使用同一版本', () => {
  const guide = html.get('developer/index.html')
  const source = read('content/developer/index.md').replaceAll('\r\n', '\n')
  const prompt = (name) => source.split('```text ' + name + '\n')[1].split('\n```')[0]
  const install = prompt('install')
  const develop = prompt('workbench')
  const releases = 'https://github.com/frogchou/qizhi_skill/releases'
  assert.ok(install.includes(releases) && install.includes('预览版') && install.includes('metadata.version'))
  assert.ok(guide.includes('href="' + releases + '"'))
  assert.ok(!guide.includes(releases + '/download/') && !guide.includes(releases + '/latest'))
  assert.ok(guide.includes(install) && guide.includes(develop))
  assert.ok(!develop.includes(releases) && develop.includes('qizhi-workbench-builder'))
  assert.ok(develop.includes('EXE') && develop.includes('源码'))
  assert.ok(guide.includes('id="copy-install"') && guide.includes('id="copy-brief"'))
  assert.ok(guide.indexOf('id="copy-install"') < guide.indexOf('id="copy-brief"'))
  assert.ok(guide.includes('财务对账') && guide.includes('差异清单'))
  assert.ok(!guide.includes('data-agent="true"'))
  assert.ok(html.get('developer/integration/index.html').includes('data-agent="true"'))
  assert.ok(html.get('developer/workbench/index.html').includes('data-agent="true"'))
})

test('文档 JSON 示例均能直接解析', () => {
  for (const file of files) {
    if (!file.endsWith('.md')) continue
    const text = read(file).replaceAll('\r\n', '\n')
    for (const [, json] of text.matchAll(/^\x60{3}json\n([\s\S]*?)^\x60{3}/gm)) {
      assert.doesNotThrow(() => JSON.parse(json), file)
    }
  }
})

function resolve(spec, node) {
  if (!node?.$ref) return node
  assert.ok(node.$ref.startsWith('#/'), node.$ref)
  const value = node.$ref
    .slice(2)
    .split('/')
    .reduce((v, k) => v?.[k], spec)
  assert.ok(value, node.$ref)
  return value
}

for (const [service, count] of [
  ['factory', 36],
  ['gateway', 7],
  ['studio', 30],
]) {
  test(service + ' 的 OpenAPI 引用、操作标识、路径参数、响应及搜索条目', () => {
    const spec = JSON.parse(read('openapi/' + service + '.json'))
    assert.match(spec.openapi, /^3\.1\./)
    JSON.stringify(spec, (_, value) => {
      resolve(spec, value)
      return value
    })
    const ids = new Set()
    const routes = operations(service, spec)
    assert.equal(routes.length, count)
    for (const { ident, path, method } of routes) {
      const item = spec.paths[path]
      const op = item[method]
      assert.ok(op.operationId && !ids.has(op.operationId), method + ' ' + path)
      ids.add(op.operationId)
      const params = [...(item.parameters || []), ...(op.parameters || [])].map((p) => resolve(spec, p))
      const vars = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])
      assert.deepEqual(
        params
          .filter((p) => p.in === 'path' && p.required)
          .map((p) => p.name)
          .sort(),
        vars.sort(),
        ident,
      )
      assert.ok(
        Object.keys(op.responses).some((k) => k.startsWith('2')),
        ident,
      )
      assert.ok(
        index.some((row) => row.id === 'api/explorer' && row.anchor === ident),
        ident,
      )
    }
  })
}
