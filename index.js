import { createHmac, timingSafeEqual } from 'node:crypto'

/** A request that Zevuki refused, or that never got an answer (status 0). */
export class ZevukiError extends Error {
  constructor(message, { code = 'request_failed', status = 0, retryAfter, cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'ZevukiError'
    this.code = code
    this.status = status
    this.retryAfter = retryAfter
  }
}

const id = (value) => {
  if (typeof value !== 'string' || !value) throw new TypeError('An id is required.')
  return encodeURIComponent(value)
}

export class Zevuki {
  #key
  #base
  #timeout
  #fetch

  constructor(apiKey, { baseUrl = 'https://connect.zevuki.com', timeout = 30_000, fetch = globalThis.fetch } = {}) {
    if (typeof apiKey !== 'string' || !apiKey.startsWith('zv_')) throw new TypeError('Pass your Zevuki API key, which starts with zv_.')
    this.#key = apiKey
    this.#base = baseUrl.replace(/\/+$/, '')
    this.#timeout = timeout
    this.#fetch = fetch

    this.emails = {
      send: (email, options) => this.request('POST', '/v1/emails', email, options),
      sendBatch: (emails, options) => this.request('POST', '/v1/emails/batch', emails, options),
      get: (emailId) => this.request('GET', `/v1/emails/${id(emailId)}`),
      reschedule: (emailId, scheduledAt) => this.request('PATCH', `/v1/emails/${id(emailId)}`, { scheduled_at: scheduledAt instanceof Date ? scheduledAt.toISOString() : scheduledAt }),
      cancel: (emailId) => this.request('POST', `/v1/emails/${id(emailId)}/cancel`),
    }
    this.domains = {
      list: () => this.request('GET', '/v1/domains'),
      create: (domain) => this.request('POST', '/v1/domains', domain),
      get: (domainId) => this.request('GET', `/v1/domains/${id(domainId)}`),
      verify: (domainId) => this.request('POST', `/v1/domains/${id(domainId)}/verify`),
      delete: (domainId) => this.request('DELETE', `/v1/domains/${id(domainId)}`),
    }
    this.mailboxes = {
      list: () => this.request('GET', '/v1/mailboxes'),
      create: (mailbox) => this.request('POST', '/v1/mailboxes', mailbox),
      get: (mailboxId) => this.request('GET', `/v1/mailboxes/${id(mailboxId)}`),
      delete: (mailboxId) => this.request('DELETE', `/v1/mailboxes/${id(mailboxId)}`),
      messages: (mailboxId, { limit, before } = {}) => {
        const query = new URLSearchParams()
        if (limit !== undefined) query.set('limit', String(limit))
        if (before) query.set('before', before)
        return this.request('GET', `/v1/mailboxes/${id(mailboxId)}/messages${query.size ? `?${query}` : ''}`)
      },
      message: (mailboxId, messageId) => this.request('GET', `/v1/mailboxes/${id(mailboxId)}/messages/${id(messageId)}`),
    }
    this.webhooks = {
      list: () => this.request('GET', '/v1/webhooks'),
      create: (webhook) => this.request('POST', '/v1/webhooks', webhook),
      delete: (webhookId) => this.request('DELETE', `/v1/webhooks/${id(webhookId)}`),
    }
    this.whatsapp = {
      get: (messageId) => this.request('GET', `/v1/whatsapp/messages/${id(messageId)}`),
      usage: () => this.request('GET', '/v1/whatsapp/usage'),
      templates: ({ limit, cursor, sync = false } = {}) => {
        const query = new URLSearchParams()
        if (limit !== undefined) {
          if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit must be between 1 and 100')
          query.set('limit', String(limit))
        }
        if (cursor) query.set('cursor', cursor)
        if (sync) query.set('sync', '1')
        return this.request('GET', '/v1/whatsapp/templates' + (query.size ? '?' + query : ''))
      },
      send: (message, options) => this.request('POST', '/v1/whatsapp/messages', message, options),
    }
  }

  /** Call any endpoint. Returns the parsed response or throws a ZevukiError. */
  async request(method, path, body, { idempotencyKey } = {}) {
    const headers = { Authorization: `Bearer ${this.#key}`, Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
    let response, text
    try {
      response = await this.#fetch(this.#base + path, {
        method, headers, redirect: 'error', signal: AbortSignal.timeout(this.#timeout),
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      text = await response.text()
    } catch (cause) {
      const timedOut = cause?.name === 'TimeoutError'
      throw new ZevukiError(timedOut ? `No answer from Zevuki within ${this.#timeout / 1000} seconds.` : 'Could not reach Zevuki.', { code: timedOut ? 'timeout' : 'network_error', cause })
    }
    let data
    try { data = text ? JSON.parse(text) : null } catch { data = undefined }
    if (response.ok && data !== undefined) return data
    const retry = response.headers.get('retry-after')
    const wait = retry && !/^\d+$/.test(retry) ? Math.ceil((Date.parse(retry) - Date.now()) / 1000) : Number(retry)
    throw new ZevukiError(data?.error?.message ?? `Zevuki answered with status ${response.status}.`, {
      code: data?.error?.code, status: response.status, retryAfter: wait > 0 ? wait : undefined,
    })
  }
}

/**
 * Check that a webhook came from Zevuki and return its event.
 * payload is the raw request body, before JSON parsing.
 */
export function verifyWebhook(payload, headers, secret, { tolerance = 300, now = Date.now() } = {}) {
  const get = (name) => (typeof headers.get === 'function' ? headers.get(name) : headers[name]) ?? ''
  const messageId = get('webhook-id') || get('svix-id')
  const timestamp = get('webhook-timestamp') || get('svix-timestamp')
  const signatures = get('webhook-signature') || get('svix-signature')
  const fail = (message) => { throw new ZevukiError(message, { code: 'invalid_signature' }) }
  if (!messageId || !signatures || !/^\d+$/.test(timestamp)) fail('The webhook headers are missing.')
  if (Math.abs(now / 1000 - Number(timestamp)) > tolerance) fail('The webhook is too old.')
  const body = typeof payload === 'string' ? payload : Buffer.from(payload).toString('utf8')
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const expected = createHmac('sha256', key).update(`${messageId}.${timestamp}.${body}`).digest()
  const valid = signatures.split(' ').some((entry) => {
    const [version, value = ''] = entry.split(',')
    const given = Buffer.from(value, 'base64')
    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected)
  })
  if (!valid) fail('The webhook signature does not match.')
  return JSON.parse(body)
}
