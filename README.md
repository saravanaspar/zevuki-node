# Zevuki for Node.js

Send email, read mailboxes and send WhatsApp messages with [Zevuki Connect](https://connect.zevuki.com). No dependencies. Needs Node.js 20 or newer.

```bash
npm install zevuki
```

## Send an email

[Verify your domain](https://connect.zevuki.com/docs/domains/) and [create an API key](https://connect.zevuki.com/docs/api-keys/) first.

```js
import { Zevuki } from 'zevuki'

const zevuki = new Zevuki(process.env.ZEVUKI_API_KEY)

const { id } = await zevuki.emails.send({
  from: 'Acme <hello@acme.dev>',
  to: 'maya@example.com',
  subject: 'Welcome to Acme',
  html: '<p>Your workspace is ready.</p>',
}, { idempotencyKey: 'welcome-8812' })

const { last_event } = await zevuki.emails.get(id) // Needs a full-access key.
```

## Handle errors

```js
import { ZevukiError } from 'zevuki'

try {
  await zevuki.emails.send(email)
} catch (error) {
  if (error instanceof ZevukiError && error.code === 'recipient_suppressed') {
    // The address bounced or complained before.
  } else throw error
}
```

`error.status` is the HTTP status, or 0 if Zevuki didn't answer. `error.retryAfter` is the number of seconds to wait when you've sent too many requests. The library never retries by itself. Every code is listed in the [error reference](https://connect.zevuki.com/docs/errors/).

## Read a mailbox

```js
const { data } = await zevuki.mailboxes.messages(mailboxId, { limit: 10 })
const message = await zevuki.mailboxes.message(mailboxId, data[0].id)
```

## Send a WhatsApp message

```js
await zevuki.whatsapp.send({
  to: '+919876543210',
  type: 'template',
  template: { name: 'order_update', language: 'en' },
})
```

## Verify a webhook

```js
import { verifyWebhook } from 'zevuki'

app.post('/webhooks/zevuki', express.raw({ type: 'application/json' }), (req, res) => {
  const event = verifyWebhook(req.body, req.headers, process.env.ZEVUKI_WEBHOOK_SECRET)
  if (event.type === 'email.bounced') console.log(event.data)
  res.sendStatus(204)
})
```

More in [`examples`](examples). Already using Resend's SDK? [You can keep it](https://connect.zevuki.com/docs/sdks/#resend).

## Help

Report bugs in [issues](https://github.com/saravanaspar/zevuki-node/issues). For your account, write to support@connect.zevuki.com. Report security problems by email, not in an issue: see [Security](https://connect.zevuki.com/security/#report).

MIT licensed. Made by B&S Tech Systems Private Limited, India.

### WhatsApp reporting (0.2.0)

```js
const status = await zevuki.whatsapp.get(messageId)
const usage = await zevuki.whatsapp.usage()
const page = await zevuki.whatsapp.templates({limit: 25})
if (page.has_more) await zevuki.whatsapp.templates({limit: 25, cursor: page.next_cursor})
```

Use a full WhatsApp key for reports. Set sync to true to refresh templates from Meta. Retry failed writes only with the same idempotency key and identical input.
