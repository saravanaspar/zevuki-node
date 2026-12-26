export interface ZevukiOptions {
  /** Defaults to https://connect.zevuki.com */
  baseUrl?: string
  /** Milliseconds to wait for an answer. Defaults to 30000. */
  timeout?: number
  fetch?: typeof globalThis.fetch
}
export interface RequestOptions {
  /** A retry with the same key and body within 24 hours sends nothing and returns the first result. */
  idempotencyKey?: string
}
export type Addresses = string | string[]
export interface Attachment {
  filename?: string
  /** Base64. Give this or path. */
  content?: string
  /** An https URL to fetch the file from. */
  path?: string
  content_type?: string
  /** Shows the file inline as cid:<content_id>. */
  content_id?: string
}
export interface SendEmail {
  /** An address on a domain you verified, such as "Acme <hello@acme.dev>". */
  from: string
  to: Addresses
  cc?: Addresses
  bcc?: Addresses
  reply_to?: Addresses
  subject: string
  text?: string
  html?: string
  headers?: Record<string, string>
  attachments?: Attachment[]
  tags?: { name: string; value: string }[]
  /** RFC 3339, at most 30 days ahead. */
  scheduled_at?: string
  track?: { opens?: boolean; clicks?: boolean }
}
export type EmailStatus = 'scheduled' | 'canceled' | 'queued' | 'sent' | 'delivered' | 'delayed' | 'soft_bounced' | 'bounced' | 'complained' | 'rejected' | 'failed'
export interface Email {
  id: string
  from: string
  to: string[]
  subject: string
  status: EmailStatus
  message_id: string
  created_at: string
  scheduled_at: string | null
}
export interface EmailDetail {
  email: Email
  events: { type: string; recipient: string; detail: string; at: string }[] | null
  last_event: string
}
export interface DNSRecord { record: string; name: string; type: string; value: string; priority?: number; ttl: string; status: string; purpose: string }
export interface Domain { object: 'domain'; id: string; name: string; status: 'not_started' | 'pending' | 'verified'; receiving: boolean; region: string; created_at: string; records?: DNSRecord[] }
export interface MailServer { host: string; port: string; security: string; username: string }
export interface Mailbox { object: 'mailbox'; id: string; address: string; name: string; domain_id: string; created_at: string; /** Only when Zevuki generated it. */ password?: string; webmail_url: string; imap: MailServer; smtp: MailServer }
export interface Message { object: 'message'; id: string; message_id: string; from: string[]; to: string[]; subject: string; received_at: string; read: boolean }
export interface MessageDetail extends Message { text: string; html: string; attachments: { filename: string; content_type: string; size: number }[] }
export type EmailEvent = 'email.sent' | 'email.delivered' | 'email.delivery_delayed' | 'email.bounced' | 'email.complained' | 'email.failed' | 'email.opened' | 'email.clicked' | 'email.received'
export interface Webhook { object: 'webhook'; id: string; endpoint: string; events: string[]; signing_secret?: string; enabled: boolean; created_at: string }
export interface List<T> { object: 'list'; data: T[] }
export interface Deleted { object: string; id: string; deleted: true }
export interface WhatsAppMessage {
  /** Phone number in international format. */
  to: string
  /** The sending number. Needed only when several are connected. */
  number_id?: string
  type: string
  template?: { name: string; language?: string; components?: object[] }
  text?: { body: string; preview_url?: boolean }
  /** Other types: https://connect.zevuki.com/docs/whatsapp/messages/ */
  [field: string]: unknown
}

/** A request that Zevuki refused, or that never got an answer (status 0). */
export class ZevukiError extends Error {
  /** A stable code: https://connect.zevuki.com/docs/errors/ */
  code: string
  status: number
  /** Seconds to wait, when Zevuki says so. */
  retryAfter?: number
}

export class Zevuki {
  constructor(apiKey: string, options?: ZevukiOptions)
  emails: {
    send(email: SendEmail, options?: RequestOptions): Promise<{ id: string }>
    /** Up to 100 emails, without attachments or scheduled_at. */
    sendBatch(emails: SendEmail[], options?: RequestOptions): Promise<{ data: ({ id: string } | { error: { code: string; message: string } })[] }>
    get(id: string): Promise<EmailDetail>
    reschedule(id: string, scheduledAt: Date | string): Promise<{ object: 'email'; id: string }>
    cancel(id: string): Promise<{ object: 'email'; id: string }>
  }
  domains: {
    list(): Promise<List<Domain>>
    create(domain: { name: string }): Promise<Domain>
    get(id: string): Promise<Domain>
    verify(id: string): Promise<Domain>
    delete(id: string): Promise<Deleted>
  }
  mailboxes: {
    list(): Promise<List<Mailbox>>
    create(mailbox: { address: string; name?: string; password?: string }): Promise<Mailbox>
    get(id: string): Promise<Mailbox>
    /** Deletes the mailbox and all its mail. */
    delete(id: string): Promise<Deleted>
    messages(id: string, page?: { limit?: number; before?: string }): Promise<List<Message> & { has_more: boolean; next_cursor: string }>
    message(id: string, messageId: string): Promise<MessageDetail>
  }
  webhooks: {
    list(): Promise<List<Webhook>>
    create(webhook: { endpoint: string; events: EmailEvent[] | string[] }): Promise<Webhook>
    delete(id: string): Promise<Deleted>
  }
  whatsapp: {
    get(messageId: string): Promise<{id: string; status: string; error_code?: string | null; [field: string]: unknown}>
    usage(): Promise<{month_messages: number; remaining: number | null; monthly_limit: number; [field: string]: unknown}>
    templates(options?: {limit?: number; cursor?: string; sync?: boolean}): Promise<{
      object: 'list'; data: Array<{id: string; name: string; language: string; status: string; [field: string]: unknown}>
      has_more?: boolean; next_cursor?: string
    }>
    send(message: WhatsAppMessage, options?: RequestOptions): Promise<Record<string, unknown> & { id: string }>
  }
  request<T = unknown>(method: string, path: string, body?: unknown, options?: RequestOptions): Promise<T>
}

/** Checks that a webhook came from Zevuki and returns its event. Pass the raw body, before JSON parsing. */
export function verifyWebhook<T = { type: string; created_at: string; data: Record<string, unknown> }>(
  payload: string | Uint8Array,
  headers: Headers | Record<string, string | string[] | undefined>,
  secret: string,
  options?: { tolerance?: number; now?: number },
): T
