const releasesPage = 'https://github.com/frogchou/qizhi_skill/releases'

// GitHub 的 /latest 不包含预览版。按发布时间选包，跳过草稿和未上传完整的版本。
export function findSkillRelease(releases) {
  if (!Array.isArray(releases)) return
  let latest
  for (const release of releases) {
    const published = Date.parse(release?.published_at)
    if (release?.draft !== false || !Number.isFinite(published)) continue
    if (latest && published <= latest.published) continue
    const tag = release.tag_name
    if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(tag)) continue
    const file = 'qizhi-workbench-builder-' + tag.slice(1) + '.zip'
    const url = releasesPage + '/download/' + tag + '/' + file
    if (!Array.isArray(release.assets)) continue
    const ready = release.assets.some(
      (asset) => asset?.state === 'uploaded' && asset.name === file && asset.browser_download_url === url,
    )
    if (!ready) continue
    latest = { published, url, label: tag + (release.prerelease ? ' 预览版' : '') }
  }
  return latest
}

export async function refreshSkillDownload(install, link) {
  if (!link || link.href !== releasesPage || !install.textContent.includes(releasesPage)) return
  const response = await fetch('https://api.github.com/repos/frogchou/qizhi_skill/releases?per_page=10', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-cache',
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) return
  const release = findSkillRelease(await response.json())
  if (!release) return
  const { label, url } = release
  install.textContent = install.textContent.split('\n')
    .map((line) => line.includes(releasesPage) ? '安装包（' + label + '）\n' + url : line)
    .join('\n')
  link.href = url
  link.textContent = '下载 Skill 压缩包（' + label + '）'
}
