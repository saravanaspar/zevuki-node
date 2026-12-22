// Email an order confirmation, and send it only once even if this runs again.
// ZEVUKI_API_KEY=zv_... FROM="Shop <orders@yourshop.com>" TO=you@yourshop.com node examples/order-confirmation.js
import { Zevuki } from '../index.js' // In your app: from 'zevuki'

const zevuki = new Zevuki(process.env.ZEVUKI_API_KEY)
const order = { id: '4821', total: '₹1,299', items: ['Cotton kurta, blue, M'] }

const { id } = await zevuki.emails.send({
  from: process.env.FROM,
  to: process.env.TO,
  subject: `Order ${order.id} confirmed`,
  text: `Thank you. We're packing:\n\n${order.items.join('\n')}\n\nTotal: ${order.total}`,
  tags: [{ name: 'type', value: 'order' }],
}, { idempotencyKey: `order-${order.id}-confirmation` })

console.log('Sent', id)
