// Print delivery events. Zevuki needs a public https address, so run it behind your own.
// ZEVUKI_WEBHOOK_SECRET=whsec_... node examples/webhook-server.js
import { createServer } from 'node:http'
import { verifyWebhook } from '../index.js' // In your app: from 'zevuki'

createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  try {
    const event = verifyWebhook(Buffer.concat(chunks), req.headers, process.env.ZEVUKI_WEBHOOK_SECRET)
    console.log(event.type, event.data)
    res.writeHead(204).end()
  } catch {
    res.writeHead(400).end()
  }
}).listen(3000, () => console.log('Listening on http://localhost:3000'))
