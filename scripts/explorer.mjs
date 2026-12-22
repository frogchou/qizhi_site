import { escape, icon } from './layout.mjs'

const verbs = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options']
const labels = { gateway: '工单网关', factory: '中台直连', studio: '装配平台' }

function describe(schema, spec, seen = new Set()) {
  if (schema === null || typeof schema !== 'object') return schema
  if (schema.$ref?.startsWith('#/')) {
    const key = schema.$ref
    if (seen.has(key)) return schema
    const resolved = key
      .slice(2)
      .split('/')
      .reduce((obj, k) => obj?.[k], spec)
    if (!resolved) throw new Error('找不到引用 ' + key)
    return describe(resolved, spec, new Set([...seen, key]))
  }
  if (Array.isArray(schema)) return schema.map((item) => describe(item, spec, seen))
  return Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, describe(v, spec, seen)]))
}

export function operations(name, spec) {
  const routes = []
  for (const [path, pathItem] of Object.entries(spec.paths)) {
    for (const method of verbs) {
      const op = pathItem[method]
      if (!op) continue
      const summary = op.summary || op.operationId || path
      const parameters = [...(pathItem.parameters || []), ...(op.parameters || [])]
      const security = op.security ?? spec.security ?? []
      const auth =
        security
          .map((rule) =>
            Object.keys(rule)
              .map((key) => {
                const type = spec.components?.securitySchemes?.[key]
                return type?.description || type?.name || type?.scheme || key
              })
              .join(' + '),
          )
          .join(' 或 ') || '免认证'
      const base = op.servers?.[0]?.url || spec.servers?.[0]?.url || '/'
      const block = (title, data) =>
        `<h4>${title}</h4><pre><code>${escape(JSON.stringify(describe(data, spec), null, 2))}</code><button class="copy" aria-label="复制代码">${icon('copy')}</button></pre>`
      const ident =
        name +
        '-' +
        method +
        '-' +
        path
          .replace(/[{}]/g, '')
          .replace(/[^a-z0-9_-]+/gi, '-')
          .slice(1)
      const html = `<details class="endpoint" id="${ident}" data-service="${name}" data-method="${method}">
        <summary><span class="method ${method}">${method.toUpperCase()}</span>
          <span><code>${escape(path)}</code><small>${labels[name]} · ${escape(summary)}</small></span>${icon('chevron-right')}</summary>
        <div class="op">
          <p>服务地址 <code>${escape(base)}</code></p><p>认证要求　${escape(auth)}</p>
          ${op.description ? `<p>${escape(op.description)}</p>` : ''}
          ${parameters.length ? block('路径、查询或请求头参数', parameters) : ''}
          ${op.requestBody ? block('请求体', op.requestBody) : '<p>请求无需正文。</p>'}
          ${block('响应与状态码', op.responses)}
          <a href="#${ident}">本接口链接</a></div>
      </details>`
      routes.push({ ident, html, summary, path, method, service: labels[name] })
    }
  }
  return routes
}

export function explorer(routes) {
  return `<div class="filters"><input type="search" id="route-filter" placeholder="搜索路径或操作" aria-label="搜索接口">
    <select id="route-service" aria-label="服务"><option value="">所有服务</option>${Object.entries(
      labels,
    )
      .map(([k, v]) => `<option value="${k}">${v}</option>`)
      .join('')}</select>
    <select id="route-method" aria-label="HTTP 方法"><option value="">所有方法</option>${[...new Set(routes.map((r) => r.method))].map((v) => `<option value="${v}">${v.toUpperCase()}</option>`).join('')}</select>
  </div>
  <p id="count" aria-live="polite">共 ${routes.length} 项操作</p>
  ${routes.map((r) => r.html).join('')}`
}
