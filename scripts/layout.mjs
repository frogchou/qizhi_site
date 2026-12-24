import { readFileSync } from 'node:fs'

const icons = new Map()
export function icon(name) {
  if (!icons.has(name)) {
    const svg = readFileSync(`node_modules/lucide-static/icons/${name}.svg`, 'utf8')
    icons.set(name, svg.slice(svg.indexOf('<svg')).replace('<svg', '<svg aria-hidden="true"'))
  }
  return icons.get(name)
}

export const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

export const sections = [
  [
    '',
    [
      ['book-open', '文档首页', ''],
      ['layers', '栖知的设计理念', 'philosophy'],
      ['workflow', '架构与工作原理', 'architecture'],
      ['zap', '快速开始', 'quickstart'],
    ],
  ],
  [
    '产品指南',
    [
      [
        'monitor',
        '栖知桌面',
        'desktop',
        [
          'desktop',
          'desktop/guide',
          'desktop/knowledge',
          'desktop/summary',
          'desktop/codex',
          'desktop/connect',
          'desktop/transactions',
          'desktop/schedules',
          'desktop/assembly',
          'desktop/api',
        ],
      ],
      [
        'server',
        '栖知中台',
        'factory',
        [
          'factory',
          'factory/install',
          'factory/api',
          'factory/transactions',
          'factory/knowledge',
          'factory/schedules',
        ],
      ],
      ['box', '智能体装配平台', 'studio', ['studio', 'studio/install', 'studio/workflow', 'studio/api']],
    ],
  ],
  [
    '开发与集成',
    [
      ['code-xml', 'Agent 开发指南', 'developer'],
      ['blocks', '工作台接口接入', 'developer/integration'],
      [
        'share-2',
        'API 参考',
        'api',
        [
          'api',
          'api/gateway',
          'api/explorer',
          'factory/api',
          'factory/knowledge',
          'factory/transactions',
          'studio/api',
          'desktop/api',
        ],
      ],
      ['panels-top-left', '工作台示例', 'developer/workbench'],
      ['rocket', '部署与发布', 'publish'],
    ],
  ],
]
const common = [
  ['book-open', '安装与初次使用', 'desktop'],
  ['code-xml', '接入工单 API', 'api/gateway'],
  ['settings', '提交工单和查看结果', 'desktop/connect'],
  ['puzzle', '从 Skill 装配智能体', 'studio/workflow'],
  ['files', '用桌面制作智能体', 'desktop/assembly'],
  ['database', '检索企业知识库', 'factory/knowledge'],
  ['layers', '共享事务和项目资料', 'factory/transactions'],
  ['sliders-horizontal', '常见问题', 'faq'],
]
export function workbenchBrief(instructions, install) {
  const name = install ? '安装指令' : '开发指令'
  const action = install ? 'install' : 'brief'
  const target = install ? 'install-message' : 'agent-message'
  const examples = [
    ['自己描述', ''],
    ['运维值班', '我做运维。每次接班先找等我补日志的工单，再看要验收的工单。我经常去查处理手册，查完回来想接着写刚才那段日志。'],
    ['研发交付', '我负责研发交付。早会上我想按待确认、研发中、已交付看需求。点开一项，先看到原来的要求和这次交来的文件，我再决定是否验收。'],
    ['财务对账', '我负责财务对账。每天收到银行流水和收款台账后，先按流水号核对金额。请把金额不一致、重复登记和找不到对应记录的项目列在首页。点开一项，左右并排显示两份原始记录。由我逐笔确认后导出差异清单，不自动改账。'],
    ['客户服务', '我做客服。每天先看哪些客户还在等我回复，再查公司的退换货规定。希望答复草稿旁边能看到规定的原文和出处，最后由我核对、发送。'],
  ]
  return `<section class="agent-brief" id="agent-${action}" data-kind="${name}" aria-label="工作台${name}">
    ${install ? '' : `<div class="brief-fields" hidden>
      <div class="brief-title"><label for="my-work">我的需求和工作流程</label><span>选择岗位可填入示例</span></div>
      <div class="brief-jobs" role="group" aria-label="选择工作示例">
        ${examples.map(([name, text], i) => `<button type="button" aria-pressed="${i === 0}" data-start="${escape(text)}">${name}</button>`).join('')}
      </div>
      <textarea id="my-work" rows="3" autocomplete="off" placeholder="我负责……收到……后，我先……然后……我希望工作台……最后由我确认……"></textarea>
    </div>`}
    <div class="brief-actions" hidden>
      <button type="button" id="show-${action}" class="brief-show" aria-expanded="false" aria-controls="${target}">${icon('chevron-right')}<span>查看${name}</span></button>
      <button type="button" id="copy-${action}" class="brief-copy">${icon('copy')}复制${name}</button>
    </div>
    <div id="${target}" class="brief-message" tabindex="0" aria-label="${name}">${escape(instructions)}</div>
  </section>`
}

export function landing(url) {
  const modules = [
    [
      'monitor',
      '栖知桌面',
      'desktop',
      '找最近改过的文件、查公司制度、写总结，也能提交工单、查看进度和下载成果。',
    ],
    [
      'server',
      '栖知中台',
      'factory',
      '把需求变成工单，调用团队已有的知识和智能体，跟踪进度、验收成果。',
    ],
    ['box', '智能体装配平台', 'studio', '把团队的做法、样例和检查标准做成智能体，让同事下次也能用。'],
  ]
  return `<main id="main" class="landing">
    <section class="hero"><div>
      <h1>搭建自己的工作台</h1>
      <p>告诉 Agent 你想怎样工作，用栖知的知识、工单和智能体，搭出适合自己的工具。</p>
      <div class="actions">
        <a href="${url('quickstart')}" class="primary">快速开始 ${icon('arrow-right')}</a>
        <a href="${url('developer')}">${icon('code-xml')} 开发者指南</a>
      </div></div>
      <img src="./workbench.png" width="1680" height="936" alt="知识、流程和代码模块组合成工作台的分解图" fetchpriority="high">
    </section>
    <section><h2>认识栖知的三个模块</h2>
      <div class="cards">${modules
        .map(
          ([symbol, name, href, description]) => `
        <a class="card ${href}" href="${url(href)}">
          <h3><span>${icon(symbol)}</span>${name}</h3>${icon('arrow-up-right')}
          <p>${description}</p>
        </a>`,
        )
        .join('')}</div>
    </section>
    <section class="common"><h2>常用指南</h2>
      <div>${common.map(([symbol, name, href]) => `<a href="${url(href)}">${icon(symbol)}${name}${icon('chevron-right')}</a>`).join('')}</div>
    </section>
  </main>`
}

export function layout(page, pages, body, toc, base) {
  const { id, title, summary, file } = page
  const url = (path) => base + (path ? path + '/' : '')
  const link = (path, label) =>
    `<a href="${url(path)}"${id === path ? ' aria-current="page"' : ''}>${label}</a>`
  const active =
    id.startsWith('api') || id.endsWith('/api')
      ? 'api'
      : id.startsWith('developer') || ['versions', 'publish'].includes(id)
        ? 'developer'
        : ''
  const tabs = [
    ['', '使用指南'],
    ['developer', '开发者文档'],
    ['api', 'API 参考'],
  ]
    .map(([path, label]) => `<a href="${url(path)}" class="${active === path ? 'on' : ''}">${label}</a>`)
    .join('')
  const sidebar = sections
    .map(
      ([label, items]) => `<div class="group">${label ? `<h2>${label}</h2>` : ''}
    ${items
      .map(([symbol, name, href, children]) => {
        const row = icon(symbol) + name
        if (!children) return link(href, row)
        const overview = href === 'desktop' ? '安装与使用' : '概览'
        const open = id === href || id.startsWith(href + '/')
        return `<details${open ? ' open' : ''}><summary>${row}${icon('chevron-right')}</summary>
        <div class="subnav">${children
          .filter((child) => pages.has(child))
          .map((child) => link(child, child === href ? overview : escape(pages.get(child).title)))
          .join('')}</div>
        </details>`
      })
      .join('')}</div>`,
    )
    .join('')
  const navOrder = [
    ...new Set(
      sections
        .flatMap(([, items]) => items.flatMap(([, , path, children]) => children || [path]))
        .concat([...pages.keys()]),
    ),
  ].filter((key) => pages.has(key))
  const position = navOrder.indexOf(id)
  const previous = pages.get(navOrder[position - 1]),
    next = pages.get(navOrder[position + 1])
  const label = page.group
  const main = id
    ? `<main id="main" class="reading">
    <div class="doc">
      <div class="toolbar"><span>${escape(label)}</span>
        <div><button id="copy-page" data-file="${base}content/${file}">${icon('copy')}<span>复制本页</span></button>
        <a href="${base}content/${file}" title="查看 Markdown 原文" aria-label="查看 Markdown 原文">${icon('file-code')}</a></div></div>
      <article>${body}</article>
      <nav class="pager" aria-label="前后篇">${previous ? link(previous.id, icon('arrow-left') + escape(previous.title)) : ''}${next ? link(next.id, escape(next.title) + icon('arrow-right')) : ''}</nav>
    </div>
    <aside class="toc" aria-label="本页目录">${toc.length ? `<h2>${icon('align-left')}本页目录</h2>${toc.map(({ slug, text }) => `<a href="#${encodeURIComponent(slug)}">${escape(text)}</a>`).join('')}` : ''}
      <div class="more">${link('versions', '版本与源码依据')}<a href="${base}llms.txt">Agent 文档索引 ${icon('arrow-up-right')}</a></div>
    </aside>
  </main>`
    : landing(url)
  return `<!doctype html>
<html lang="zh-CN"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)} · 栖知文档</title><meta name="description" content="${escape(summary)}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="${base}mark.svg"><link rel="stylesheet" href="${base}site.css">
  <link rel="alternate" type="text/markdown" href="${base}content/${file}">
  <script>try{document.documentElement.dataset.theme=localStorage.getItem('qizhi-theme')||'light'}catch{}</script>
  <script defer src="${base}site.js"></script></head>
<body data-base="${base}"><a class="skip" href="#main">跳到正文</a>
  ${id === 'developer/workbench' ? `<div id="ops" data-mode="demo" data-guide="true"></div><script defer src="${base}examples/ops-ui.js"></script>` : ''}
  <header><button id="menu" aria-controls="side" aria-expanded="false" aria-label="文档菜单">${icon('menu')}</button>
    <a href="${url('')}" class="brand"><img width="43" height="28" alt="" src="${base}mark.svg">栖知文档</a>
    <nav aria-label="主导航">${tabs}</nav>
    <div class="tools">
      <button id="search" aria-label="搜索文档">${icon('search')}<span>搜索文档</span><kbd>Ctrl</kbd><kbd>K</kbd></button>
      <div class="sources"><button aria-label="GitHub 源码" aria-expanded="false" id="github">${icon('github')}</button>
        <div id="repos" hidden>${[
          ['qizhi', '栖知桌面'],
          ['qizhi_mg', '栖知中台'],
          ['qizhi_agentsmaker', '智能体装配平台'],
          ['qizhi_skill', '工作台开发 Skill'],
        ]
          .map(
            ([repo, name]) =>
              `<a href="https://github.com/frogchou/${repo}" target="_blank" rel="noopener">${name}${icon('arrow-up-right')}</a>`,
          )
          .join('')}</div>
      </div><button id="theme" aria-label="切换深浅主题">${icon('sun')}${icon('moon')}</button>
    </div>
  </header>
  <div id="shade" hidden></div>
  <aside class="sidebar" id="side"><nav aria-label="文档导航">${sidebar}</nav></aside>
  <div class="surface">${main}
    <footer>${link('glossary', '常用词解释')}${link('versions', '版本与源码依据')}<a href="${base}llms.txt">llms.txt</a>${link('faq', '常见问题')}</footer>
  </div>
  <dialog id="palette" aria-label="搜索文档">
    <div class="search-row">${icon('search')}<input type="search" id="query" placeholder="搜索主题、接口路径或错误码" autocomplete="off" aria-label="搜索主题、接口路径或错误码"><button id="close-search" aria-label="关闭搜索">${icon('x')}</button></div>
    <div id="results" aria-live="polite"></div>
  </dialog>
  <div id="notice" role="status" hidden></div>
</body></html>`
}
