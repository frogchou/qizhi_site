import test from 'node:test'
import assert from 'node:assert/strict'
import { makeGateway } from '../../public/examples/workbench.mjs'

const route = '/api/v1/orders'
const create = (request, key, requirement = '整理周会记录') =>
  request(route, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ requirement }),
  })
const state = async (response) => (await response.json()).status

test('示例提交可重试，改变请求内容会被拒绝', async () => {
  const { request, demo } = makeGateway({})
  assert.ok(demo)
  const receipt = await create(request, 'demo')
  assert.equal(receipt.status, 202)
  const first = await receipt.json()
  assert.equal(first.status, 'queued')
  assert.deepEqual(await (await create(request, 'demo')).json(), first)
  assert.equal((await create(request, 'demo', 'changed')).status, 409)
})

test('示例进度、结果和文件可取回，已验收工单不能再停止', async () => {
  const { request } = makeGateway({})
  const { orderId } = await (await create(request, 'demo')).json()
  const path = route + '/' + orderId
  assert.equal((await request(path + '/result')).status, 409)
  assert.equal(await state(await request(path)), 'running')
  assert.equal(await state(await request(path)), 'succeeded')
  const { result } = await (await request(path + '/result')).json()
  const file = result.files[0]
  assert.equal(file.downloadUrl, path + '/files/' + file.fileId)
  const data = await (await request(file.downloadUrl)).text()
  assert.equal(data, result.text)
  assert.equal(Buffer.byteLength(data), file.sizeBytes)
  assert.equal((await request(path + '/stop', { method: 'POST' })).status, 409)
})

test('示例区分中止、资料缺失与找不到单号', async () => {
  const { request } = makeGateway({})
  const { orderId } = await (await create(request, 'stop')).json()
  const path = route + '/' + orderId
  assert.equal(await state(await request(path + '/stop', { method: 'POST' })), 'cancelled')
  assert.equal(await state(await request(path)), 'cancelled')
  assert.equal((await makeGateway({}).request(path)).status, 404)
  const failed = await (await create(request, 'error', '演练失败')).json()
  await request(route + '/' + failed.orderId)
  const error = await (await request(route + '/' + failed.orderId)).json()
  assert.equal(error.status, 'failed')
  assert.equal(error.error.code, 'MISSING_INPUT')
})

test('真实模式需要完整配置，只能请求工作台已约定的网关路径', () => {
  const QIZHI_TOKEN = 'example'
  assert.throws(() => makeGateway({ QIZHI_TOKEN }))
  assert.throws(() => makeGateway({ QIZHI_TOKEN, QIZHI_GATEWAY: 'http://gateway.example' }))
  const { request } = makeGateway({ QIZHI_TOKEN, QIZHI_GATEWAY: 'https://gateway.example' })
  assert.throws(() => request('/unknown'))
})
