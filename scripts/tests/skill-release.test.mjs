import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { findSkillRelease, refreshSkillDownload } from '../../public/skill-release.js'

const page = 'https://github.com/frogchou/qizhi_skill/releases'
function release(version, day, prerelease = false) {
  const name = 'qizhi-workbench-builder-' + version + '.zip'
  const url = page + '/download/v' + version + '/' + name
  return {
    tag_name: 'v' + version,
    published_at: '2026-12-' + day + 'T09:00:00Z',
    draft: false,
    prerelease,
    assets: [{ name, state: 'uploaded', browser_download_url: url }],
  }
}

test('按发布时间选择 Skill 包，包含预览版，跳过草稿、缺失或来源不符的附件', () => {
  const preview = release('0.1.3', 24, true)
  const stable = release('0.1.2', 23)
  const next = release('0.1.4', 25)
  const zip = next.assets[0]
  const latest = findSkillRelease([
    { ...next, draft: true },
    { ...next, assets: [{ ...zip, name: zip.name + '.sha256' }] },
    { ...next, assets: [{ ...zip, state: 'starter' }] },
    { ...next, assets: [{ ...zip, browser_download_url: 'https://example.org/' + zip.name }] },
    { ...next, assets: preview.assets },
    { ...next, published_at: null },
    preview, stable,
  ])
  assert.equal(latest.url, preview.assets[0].browser_download_url)
  assert.equal(latest.label, 'v0.1.3 预览版')
  assert.equal(findSkillRelease([stable, preview, next]).label, 'v0.1.4')
})

test('未来发布的版本同时更新复制指令和手动下载，限流或缺包时可直接从发布页安装', async (t) => {
  const guide = readFileSync('dist/content/developer/index.md', 'utf8')
  const original = guide.split('```text install')[1].split('```')[0].trim()
  const install = { textContent: original }
  const link = { href: page }
  const future = release('1.2.10', 25)
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }))
  await refreshSkillDownload(install, link)
  assert.equal(link.href, page)
  assert.equal(install.textContent, original)
  fetch.mock.mockImplementation(async () => Response.json([]))
  await refreshSkillDownload(install, link)
  assert.equal(link.href, page)
  assert.equal(install.textContent, original)
  fetch.mock.mockImplementation(async () => Response.json([future]))
  await refreshSkillDownload(install, link)
  assert.equal(link.href, future.assets[0].browser_download_url)
  assert.ok(link.textContent.includes('v1.2.10'))
  assert.ok(install.textContent.includes(link.href) && install.textContent.includes('metadata.version'))
})
