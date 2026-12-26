import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { Zevuki, ZevukiError, verifyWebhook } from '../index.js'

let server, zevuki, answer
const seen = []
before(async () => {
  server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    seen.push({ method: req.method, url: req.url, headers: req.headers, body: body && JSON.parse(body) })
    if (answer.hang) return
    res.writeHead(answer.status ?? 200, { 'content-type': 'application/json', ...answer.headers })
    res.end(answer.raw ?? JSON.stringify(answer.json))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  zevuki = new Zevuki('zv_test', { baseUrl: `http://127.0.0.1:${server.address().port}/`, timeout: 300 })
})
after(() => { server.closeAllConnections(); server.close() })

test('sends an email with the key and idempotency key', async () => {
  answer = { status: 201, json: { id: 'em_1' } }
  assert.deepEqual(await zevuki.emails.send({ from: 'a@b.c', to: 'd@e.f', subject: 's', text: 't' }, { idempotencyKey: 'k1' }), { id: 'em_1' })
  const r = seen.at(-1)
  assert.equal(`${r.method} ${r.url}`, 'POST /v1/emails')
  assert.equal(r.headers.authorization, 'Bearer zv_test')
  assert.equal(r.headers['idempotency-key'], 'k1')
  assert.equal(r.body.subject, 's')
})

test('escapes ids and builds page queries', async () => {
  answer = { json: { object: 'list', data: [] } }
  await zevuki.mailboxes.messages('4/../x', { limit: 5, before: 'a b' })
  assert.equal(seen.at(-1).url, '/v1/mailboxes/4%2F..%2Fx/messages?limit=5&before=a+b')
  await assert.rejects(async () => zevuki.emails.get(''), TypeError)
})

test('turns refusals into errors with a code', async () => {
  answer = { status: 429, headers: { 'retry-after': '2' }, json: { error: { code: 'rate_limit_exceeded', message: 'Slow down.' } } }
  await assert.rejects(zevuki.domains.list(), (e) => e instanceof ZevukiError && e.code === 'rate_limit_exceeded' && e.status === 429 && e.retryAfter === 2 && e.message === 'Slow down.')
  answer = { status: 502, raw: '<html>' }
  await assert.rejects(zevuki.domains.list(), (e) => e.status === 502 && e.code === 'request_failed')
  answer = { hang: true }
  await assert.rejects(zevuki.domains.list(), (e) => e.code === 'timeout' && e.status === 0)
})

test('refuses a key that is not a Zevuki key', () => assert.throws(() => new Zevuki('re_123'), TypeError))

test('verifies webhooks', () => {
  const secret = 'whsec_' + Buffer.from('a secret for tests').toString('base64')
  const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'em_1' } })
  const now = Date.now(), ts = String(Math.floor(now / 1000))
  const sign = (text) => 'v1,' + createHmac('sha256', Buffer.from('a secret for tests')).update(text).digest('base64')
  const headers = { 'webhook-id': 'msg_1', 'webhook-timestamp': ts, 'webhook-signature': 'v1,bad ' + sign(`msg_1.${ts}.${body}`) }
  assert.equal(verifyWebhook(body, headers, secret).type, 'email.delivered')
  assert.equal(verifyWebhook(Buffer.from(body), new Headers(headers), secret).type, 'email.delivered')
  assert.throws(() => verifyWebhook(body + ' ', headers, secret), /does not match/)
  assert.throws(() => verifyWebhook(body, headers, secret, { now: now + 600_000 }), /too old/)
  assert.throws(() => verifyWebhook(body, {}, secret), /missing/)
})

test('WhatsApp status, limits and template pagination use the published routes', async () => {
  answer = {json:{data:[]}}
  await zevuki.whatsapp.get('wam_a/b')
  assert.equal(seen.at(-1).url,'/v1/whatsapp/messages/wam_a%2Fb')
  await zevuki.whatsapp.usage()
  assert.equal(seen.at(-1).url,'/v1/whatsapp/usage')
  await zevuki.whatsapp.templates({limit:15,cursor:'a+b',sync:true})
  assert.equal(seen.at(-1).url,'/v1/whatsapp/templates?limit=15&cursor=a%2Bb&sync=1')
  assert.throws(()=>zevuki.whatsapp.templates({limit:101}),RangeError)
})
test('HTTP date retry hints and malformed success bodies', async()=>{
  answer = {status:429, headers:{'retry-after':new Date(Date.now()+60000).toUTCString()},json:{}}
  await assert.rejects(zevuki.whatsapp.usage(),e=>e.retryAfter>0 && e.retryAfter<=60)
  answer = {raw:'not JSON'}
  await assert.rejects(zevuki.whatsapp.usage(),ZevukiError)
})
