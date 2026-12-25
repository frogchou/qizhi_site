const get = (selector) => document.querySelector(selector)
const all = (selector) => Array.from(document.querySelectorAll(selector))
const base = document.body.dataset.base
const menu = get('#menu')
const palette = get('#palette')
const query = get('#query')
const results = get('#results')
const github = get('#github')

function drawer(open) {
  document.body.classList.toggle('nav-open', open)
  menu.setAttribute('aria-expanded', String(open))
  get('#shade').hidden = !open
}
menu.onclick = () => drawer(get('#shade').hidden)
get('#shade').onclick = () => drawer(false)
function repos(open) {
  get('#repos').hidden = !open
  github.setAttribute('aria-expanded', String(open))
}
github.onclick = () => repos(get('#repos').hidden)
document.addEventListener('click', (e) => {
  if (!e.target.closest('.sources')) repos(false)
})
get('#theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  try {
    localStorage.setItem('qizhi-theme', next)
  } catch {}
}

let records
let selected = 0
const normal = (str) => str.normalize('NFKC').toLocaleLowerCase()
function score(item, words) {
  const title = normal(item.title),
    heading = normal(item.heading),
    body = normal(item.body)
  let points = 0
  for (const word of words) {
    if (title === word) points += 80
    else if (heading.includes(word)) points += 45
    else if (title.includes(word)) points += 25
    else if (body.includes(word)) points += 10
    else return 0
  }
  return points + (item.anchor ? 0 : 4)
}
function select(index) {
  const links = [...results.querySelectorAll('a')]
  if (!links.length) return
  selected = (index + links.length) % links.length
  links.forEach((a, i) => a.classList.toggle('selected', i === selected))
  links[selected].scrollIntoView({ block: 'nearest' })
}
function message(text) {
  const p = document.createElement('p')
  p.textContent = text
  results.replaceChildren(p)
}
function findDocs() {
  if (!records) return
  const words = normal(query.value).trim().split(/\s+/).filter(Boolean)
  const suggested = [
    'quickstart',
    'developer',
    'api/gateway',
    'desktop/connect',
    'studio/workflow',
    'factory/transactions',
  ]
  const hits = words.length
    ? records
        .map((item) => ({ item, points: score(item, words) }))
        .filter((match) => match.points)
        .sort((a, b) => b.points - a.points)
        .map((hit) => hit.item)
        .slice(0, 35)
    : suggested.map((id) => records.find((entry) => entry.id === id && !entry.anchor)).filter(Boolean)
  if (!hits.length) return message('没有找到相关内容。试试「工单」「Token」或接口路径。')
  results.replaceChildren()
  for (const hit of hits) {
    const a = document.createElement('a')
    const part = hit.id ? hit.id + '/' : ''
    a.href = base + part + (hit.anchor ? '#' + encodeURIComponent(hit.anchor) : '')
    a.textContent = hit.title + (hit.heading ? ' › ' + hit.heading : '')
    const excerpt = document.createElement('small')
    const pos = words.length ? normal(hit.body).indexOf(words[0]) : 0
    const start = Math.max(0, pos - 24)
    excerpt.textContent =
      hit.group +
      ' · ' +
      (start ? '…' : '') +
      hit.body.slice(start, start + 83) +
      (hit.body.length > start + 83 ? '…' : '')
    a.append(excerpt)
    a.onclick = () => palette.close()
    results.append(a)
  }
  results.scrollTop = 0
  select(0)
}
async function openSearch() {
  drawer(false)
  repos(false)
  if (!palette.open) palette.showModal()
  query.value = ''
  query.focus()
  if (!records) {
    message('正在读取文档索引…')
    try {
      const response = await fetch(base + 'search.json')
      if (!response.ok) throw Error()
      records = await response.json()
    } catch {
      message('文档索引未能加载，请刷新后重试。')
      return
    }
  }
  findDocs()
}
get('#search').onclick = openSearch
get('#close-search').onclick = () => palette.close()
palette.addEventListener('click', (e) => {
  if (
    e.target === palette &&
    !e.target.contains(document.elementFromPoint(e.clientX, e.clientY)?.parentElement)
  )
    palette.close()
})
query.oninput = findDocs
query.onkeydown = (e) => {
  if (e.isComposing) return
  if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault()
    select(selected + (e.key === 'ArrowUp' ? -1 : 1))
  }
  if (e.key === 'Enter') results.querySelector('.selected')?.click()
}
if (/Mac|iPad|iPhone/.test(navigator.platform)) get('#search kbd').textContent = '⌘'
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    repos(false)
    drawer(false)
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    openSearch()
  }
})
let toastTimer
function toast(text) {
  const box = get('#notice')
  box.textContent = text
  box.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    box.hidden = true
  }, 2400)
}
async function copy(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
  } else {
    const field = document.createElement('textarea')
    field.value = value
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.append(field)
    field.select()
    const success = document.execCommand('copy')
    field.remove()
    if (!success) throw Error()
  }
}
function setupBrief(brief) {
  const name = brief.dataset.kind
  const field = brief.querySelector('textarea')
  const message = brief.querySelector('.brief-message')
  const show = brief.querySelector('.brief-show')
  const copyBrief = brief.querySelector('.brief-copy')
  const jobs = [...brief.querySelectorAll('.brief-jobs button')]
  const drafts = jobs.map((button) => button.dataset.start)
  const instructions = message.textContent
  let current = 0

  function update() {
    if (!field) return
    const note = field.value.trim()
    message.textContent = note ? instructions + '\n\n我的需求和工作流程\n' + note : instructions
  }
  function expand(open) {
    message.hidden = !open
    show.setAttribute('aria-expanded', String(open))
    show.querySelector('span').textContent = (open ? '收起' : '查看') + name
  }
  jobs.forEach((button, index) => {
    button.onclick = () => {
      drafts[current] = field.value
      current = index
      field.value = drafts[current]
      jobs.forEach((other) => other.setAttribute('aria-pressed', String(other === button)))
      update()
    }
  })
  if (field) field.oninput = update
  show.onclick = () => expand(message.hidden)
  copyBrief.onclick = async () => {
    update()
    try {
      await copy(message.textContent)
      toast(field ? '已复制开发指令，请发给装好 Skill 的 Agent' : '已复制安装指令，请粘贴到 Agent 对话里发送')
    } catch {
      expand(true)
      message.focus()
      const range = document.createRange()
      range.selectNodeContents(message)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      toast('已选中' + name + '，请手动复制')
    }
  }
  for (const el of brief.querySelectorAll('[hidden]')) el.hidden = false
  expand(false)
}
all('.agent-brief').forEach(setupBrief)

const installMessage = get('#install-message')
if (installMessage) {
  const download = get('article a[href$="/qizhi_skill/releases"]')
  import('./skill-release.js')
    .then(({ refreshSkillDownload }) => refreshSkillDownload(installMessage, download))
    .catch(() => {
      // 离线或接口不可用时，保留 Markdown 中的发布页和安装指令。
    })
}

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('.copy,#copy-page')
  if (!btn) return
  try {
    if (btn.dataset.file) {
      const res = await fetch(btn.dataset.file)
      if (!res.ok) throw Error()
      await copy(
        '文档原文 ' +
          res.url +
          '\n文档索引 ' +
          new URL(base + 'llms.txt', location.href) +
          '\n\n' +
          (await res.text()),
      )
      toast('已复制本页 Markdown 和文档地址')
    } else if (btn.closest('pre')?.dataset.agent === 'true') {
      const root = new URL(base, location.href)
      const sources = document.getElementById('ops')
        ? ['llms.txt', 'content/developer/workbench.md', 'content/factory/schedules.md',
           'content/factory/transactions.md', 'content/factory/api.md', 'openapi/factory.json', 'examples/ops.mjs']
        : ['llms.txt', 'content/api/gateway.md', 'openapi/gateway.json', 'examples/workbench.mjs']
      await copy(
        btn.parentElement.querySelector('code').textContent +
          '\n栖知文档与示例\n' +
          sources.map((file) => new URL(file, root).href).join('\n'),
      )
      toast('已复制需求、接口契约地址和示例地址')
    } else {
      await copy(btn.parentElement.querySelector('code').textContent)
      toast('代码已复制')
    }
  } catch {
    toast('无法访问剪贴板，请手动复制')
  }
})
const toc = all('.toc>a')
if (toc.length) {
  const headings = all('article h2')
  const sync = () => {
    let index = headings.findLastIndex((node) => node.getBoundingClientRect().top <= 120)
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2)
      index = headings.length - 1
    toc.forEach((a, i) => a.classList.toggle('active', i === Math.max(index, 0)))
  }
  document.addEventListener('scroll', sync, { passive: true })
  sync()
}
const endpoints = all('.endpoint')
if (endpoints.length) {
  const service = get('#route-service'),
    method = get('#route-method'),
    filter = get('#route-filter')
  const update = () => {
    let count = 0
    const words = normal(filter.value).trim().split(/\s+/)
    for (const entry of endpoints) {
      const label = normal(entry.querySelector('summary').textContent)
      entry.hidden = Boolean(
        (service.value && service.value !== entry.dataset.service) ||
        (method.value && method.value !== entry.dataset.method) ||
        !words.every((word) => label.includes(word)),
      )
      if (!entry.hidden) count++
    }
    get('#count').textContent = count ? '共 ' + count + ' 项操作' : '没有匹配的接口，请调整搜索条件。'
  }
  for (const field of [service, method, filter]) field.addEventListener('input', update)
  function showEndpoint() {
    const target = document.getElementById(location.hash.slice(1))
    if (!target?.classList.contains('endpoint')) return
    service.value = method.value = filter.value = ''
    update()
    target.open = true
    target.scrollIntoView()
  }
  window.addEventListener('hashchange', showEndpoint)
  showEndpoint()
}
