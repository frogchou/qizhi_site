/**
 * 栖知单人工作台示例，Node.js 22+，仅绑定本机。
 * node workbench.mjs 用固定样例演练。提供 QIZHI_GATEWAY、QIZHI_TOKEN 接入真实服务。
 */
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const fixture = '林舟答应周四下班前发新版报价表。客户希望再看一份安装说明，会上还没决定谁来写。'
const instruction = '提取下列纪要中未完成的事，列出负责人、期限和原话。缺项写待确认，排在前面。\n'
const orders = '/api/v1/orders'
const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const detail = new RegExp('^' + orders + '/(' + uuid + ')(?:/(result|stop|files/' + uuid + '))?$')
const json = (value, status = 200) => Response.json(value, { status })
const fail = (status, message) => json({ statusCode: status, message }, status)

export function makeGateway(env = process.env) {
  const { QIZHI_GATEWAY: base, QIZHI_TOKEN: token } = env
  if (Boolean(base) !== Boolean(token)) throw Error('真实模式须同时提供 QIZHI_GATEWAY 和 QIZHI_TOKEN')
  if (!base) return { demo: true, request: makeDemo() }
  const url = new URL(base)
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  ) {
    throw Error('请使用 HTTPS 网关根地址，本机测试可用 HTTP')
  }
  return {
    demo: false,
    request: (path, init = {}) => {
      const match = detail.exec(path)
      if (path !== orders && !match) throw Error('未知网关路径')
      return fetch(new URL(path, url.origin), {
        ...init,
        headers: { ...init.headers, Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
      })
    },
  }
}

function makeDemo() {
  const saved = new Map(),
    keys = new Map()
  return async function request(path, init = {}) {
    if (path === orders) {
      const key = init.headers['Idempotency-Key']
      const prior = keys.get(key)
      if (prior && prior.body !== init.body) return fail(409, '同一键的内容已改变')
      if (prior) return json(saved.get(prior.id).receipt, 202)
      const id = randomUUID(),
        now = new Date().toISOString()
      const receipt = { orderId: id, status: 'queued', createdAt: now, updatedAt: now }
      keys.set(key, { id, body: init.body })
      saved.set(id, { receipt, polls: 0, fileId: randomUUID(), failed: init.body.includes('演练失败') })
      return json(receipt, 202)
    }
    const [, id, action] = detail.exec(path) || []
    const job = saved.get(id)
    if (!job) return fail(404, '演示工单已清空，请重新提交')
    const { receipt, fileId } = job
    const text =
      '安装说明｜负责人、期限待确认｜“会上还没决定谁来写”\n新版报价表｜林舟｜周四下班前｜“林舟答应周四下班前发新版报价表”'
    if (action === 'stop') {
      if (['succeeded', 'failed'].includes(receipt.status)) return fail(409, '工单已经结束')
      receipt.status = 'cancelled'
    } else if (action) {
      if (receipt.status !== 'succeeded') return fail(409, '成果尚未就绪')
      if (action === 'files/' + fileId)
        return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
      if (action !== 'result') return fail(404, '文件不存在')
      return json({
        orderId: id,
        status: 'succeeded',
        result: {
          text,
          format: 'text',
          answers: [{ title: '待办', body: text, format: 'text' }],
          files: [
            {
              fileId,
              name: '待办.txt',
              sizeBytes: Buffer.byteLength(text),
              downloadUrl: orders + '/' + id + '/files/' + fileId,
            },
          ],
        },
      })
    } else if (['queued', 'running'].includes(receipt.status)) {
      job.polls++
      receipt.status = job.polls < 2 ? 'running' : job.failed ? 'failed' : 'succeeded'
      if (job.failed && job.polls >= 2)
        receipt.error = { code: 'MISSING_INPUT', message: '演练缺少材料，请完善后另建一单。' }
    }
    receipt.updatedAt = new Date().toISOString()
    return json(receipt)
  }
}

function page(demo) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>周会行动清单</title>
<style>body{max-width:680px;margin:7vh auto;padding:0 20px;font:16px/1.7 system-ui;color:#122441}
textarea{box-sizing:border-box;width:100%;padding:14px;border:1px solid #bdcce1;border-radius:9px;font:inherit}
button{padding:9px 14px;border:1px solid #c8d6ec;border-radius:7px;background:white;font:inherit;cursor:pointer;margin:10px 5px 0 0}
button:first-of-type{background:#1558ec;color:white}button:disabled{opacity:.45;cursor:default}
pre,p{overflow-wrap:anywhere;white-space:pre-wrap;font:inherit}a{display:block;color:#1558ec}</style>
<h1>周会行动清单</h1><p>${demo ? '本地演示 · 固定返回示例清单。输入“演练失败”可测试缺少资料。' : '已配置真实网关 · 提交会创建工单。'}</p>
<label>会议记录<textarea rows="5" id="input">${fixture}</textarea></label>
<button id="submit">提取待办</button><button id="reload">继续查询</button><button id="stop">停止工单</button>
<p role="status" id="status"></p><pre id="text"></pre><div id="files"></div>
<script>
const byId=id=>document.getElementById(id)
const input=byId('input'),submit=byId('submit'),reload=byId('reload'),stop=byId('stop')
const state=byId('status'),text=byId('text'),files=byId('files')
const storage='qizhi-${demo ? 'demo' : 'live'}'
let order=sessionStorage.getItem(storage),timer,round=0,busy=false,active=false
const route='/api/v1/orders'
function controls(){
  submit.disabled=busy||active
  reload.disabled=busy||!order
  stop.disabled=busy||!active
}
async function request(path,options){
  const response=await fetch(path,options)
  const data=await response.json()
  if(!response.ok)throw Error(response.status+' '+data.message)
  return data
}
async function run(action){
  if(busy)return
  clearTimeout(timer)
  busy=true;controls()
  try{
    let receipt
    if(action==='create'){
      const note=input.value.trim()
      if(!note)throw Error('请先写下会议记录')
      const sum=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(note))
      const digest=Array.from(new Uint8Array(sum)).join('-')
      const pending=JSON.parse(sessionStorage.getItem(storage+'-pending')||'null')
      const key=pending?.digest===digest?pending.key:crypto.randomUUID()
      sessionStorage.setItem(storage+'-pending',JSON.stringify({key,digest}))
      order=null
      sessionStorage.removeItem(storage)
      state.textContent='正在提交…'
      text.textContent='';files.replaceChildren()
      receipt=await request(route,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},
        body:JSON.stringify({requirement:${JSON.stringify(instruction)}+note})})
      order=receipt.orderId
      sessionStorage.setItem(storage,order)
      sessionStorage.removeItem(storage+'-pending')
      round=0
    }else{
      receipt=await request(route+'/'+order+(action==='stop'?'/stop':''),action==='stop'?{method:'POST'}:undefined)
    }
    const labels={queued:'等待调度',running:'处理中',failed:'失败',cancelled:'已停止',succeeded:'已验收'}
    state.textContent=order+' · '+(labels[receipt.status]||'未知状态')
    active=['queued','running'].includes(receipt.status)
    if(active){
      if(++round<150)timer=setTimeout(()=>run('read'),4000)
      else state.textContent+=' · 已暂停轮询，稍后可继续查询'
    }else if(receipt.status==='succeeded'){
      const {result}=await request(route+'/'+order+'/result')
      text.textContent=result.text || '本次没有正文，请查看附件。'
      files.replaceChildren()
      for(const file of result.files){
        const a=document.createElement('a')
        a.href=route+'/'+order+'/files/'+encodeURIComponent(file.fileId)
        a.download=file.name
        a.textContent='下载 '+file.name+'（'+file.sizeBytes+' 字节）'
        files.append(a)
      }
    }else if(receipt.error)text.textContent=receipt.error.code+' · '+receipt.error.message
  }catch(err){
    state.textContent=(order?order+' · ':'')+err.message
    if(action==='create' && !order)state.textContent+='。未取得单号，如遇断网请用原内容重试。'
    if(action!=='create' && String(err.message).startsWith('404'))active=false
  }finally{busy=false;controls()}
}
submit.onclick=()=>run('create')
reload.onclick=()=>{round=0;run('read')}
stop.onclick=()=>run('stop')
controls()
if(order)run('read')
</script></html>`
}

export function createWorkbench(gateway = makeGateway()) {
  return createServer(async (req, res) => {
    const origin = 'http://127.0.0.1:' + req.socket.localPort
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    function error(status, message) {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ message }))
    }
    if (
      req.headers.host !== new URL(origin).host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return error(403, '仅支持本机同源请求')
    const path = req.url
    if (req.method === 'GET' && path === '/')
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(gateway.demo))
    if (path === '/favicon.ico') return res.writeHead(204).end()
    const match = detail.exec(path)
    const create = path === orders && req.method === 'POST'
    if (!create && (!match || req.method !== (match[2] === 'stop' ? 'POST' : 'GET')))
      return error(404, '路径或方法不符合约定')
    const init = { method: req.method, headers: {} }
    if (req.method === 'POST' && req.headers.origin !== origin) return error(403, '需要同源页面')
    if (create) {
      const key = req.headers['idempotency-key']
      if (!key || !/^[A-Za-z0-9._-]{1,160}$/.test(key)) return error(400, '请提供有效幂等键')
      const chunks = []
      let size = 0
      try {
        for await (const chunk of req) {
          size += chunk.length
          if (size > 200000) return error(413, '示例只接收短文本')
          chunks.push(chunk)
        }
      } catch {
        if (!res.destroyed) error(400, '未收到完整请求')
        return
      }
      let requirement
      try {
        requirement = JSON.parse(Buffer.concat(chunks)).requirement
      } catch {
        return error(400, '无效 JSON')
      }
      if (
        typeof requirement !== 'string' ||
        !requirement.trim() ||
        requirement.length > 32000 ||
        requirement.includes('\0')
      )
        return error(400, '请检查需求内容和长度')
      init.headers = { 'Content-Type': 'application/json', 'Idempotency-Key': key }
      init.body = JSON.stringify({ requirement })
    }
    try {
      const response = await gateway.request(path, init)
      const binary = match?.[2]?.startsWith('files/') && response.ok
      res.writeHead(
        response.status,
        binary
          ? { 'Content-Disposition': 'attachment', 'Content-Type': 'application/octet-stream' }
          : { 'Content-Type': 'application/json; charset=utf-8' },
      )
      if (response.body) for await (const chunk of response.body) res.write(chunk)
      res.end()
    } catch {
      if (res.headersSent) res.destroy()
      else error(502, '网关连接中断，保留单号，未获取单号时用相同内容重试')
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.WORKBENCH_PORT || 4180)
  createWorkbench().listen(port, '127.0.0.1', () => console.log('周会行动清单 http://127.0.0.1:' + port))
}
