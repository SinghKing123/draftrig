/**
 * What the browser and the server say to each other about Drafter.
 *
 * One file, imported by both ends, because the two ends are written in
 * different runtimes and deployed by different tools: the panel is in the
 * bundle, the route is a Cloudflare Worker in production and a Vite
 * middleware on a developer's machine. A type that only one of the three
 * agrees with is a bug nobody sees until a message is in flight.
 *
 * The shapes are OpenAI's chat-completions shapes, because that is the API
 * Groq serves and translating them twice to use our own names would buy
 * nothing: the server would unpick ours into theirs, and a tool call would
 * have to survive both trips intact.
 */

/** Where the route lives, in both runtimes. */
export const DRAFTER_ROUTE = '/api/drafter'
/** Plan and credits for the caller. */
export const ACCOUNT_ROUTE = '/api/account'
/** Checkout, the billing portal and Stripe's webhook live under this. */
export const BILLING_ROUTE = '/api/billing'

/**
 * The model, when nothing overrides it.
 *
 * Groq's production text models at the time of writing are the two
 * GPT-OSS sizes, and both do tool calling, which is the whole mechanism
 * here — a model that cannot call a tool can only describe a circuit, and
 * describing one is what a chat window already does.
 *
 * `GROQ_MODEL` in the environment wins over this, so the deployment can
 * follow Groq's lineup without a code change. `GET /api/drafter` lists
 * what the configured key can actually see.
 */
export const DEFAULT_MODEL = 'openai/gpt-oss-120b'

export type Role = 'system' | 'user' | 'assistant' | 'tool'

export interface TextPart {
  type: 'text'
  text: string
}

export interface ImagePart {
  type: 'image_url'
  image_url: { url: string }
}

export type ContentPart = TextPart | ImagePart

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatMessage {
  role: Role
  /** A string for plain text, parts when a message carries an attachment. */
  content?: string | ContentPart[] | null
  /** Set on an assistant message that wants tools run. */
  tool_calls?: ToolCall[]
  /** Set on a tool message, naming the call it answers. */
  tool_call_id?: string
  name?: string
  /**
   * The provider's own form of an assistant message, when it has one.
   *
   * Claude's replies carry blocks that must be returned exactly as they
   * came. The browser keeps this without reading it and sends it back
   * with the message; see ai/server/anthropic.
   */
  native?: unknown
}

/** A tool, described to the model. `parameters` is a JSON Schema object. */
export interface ToolSpec {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: {
      type: 'object'
      properties: Record<string, unknown>
      required?: string[]
    }
  }
}

export interface DrafterRequest {
  messages: ChatMessage[]
  tools?: ToolSpec[]
  /** Overrides the server's default. Ignored unless it is a Groq model id. */
  model?: string
  temperature?: number
}

export interface DrafterReply {
  message: ChatMessage
  /** 'stop', 'tool_calls', 'length' — whatever the model finished on. */
  finish: string | null
  model: string
  usage?: { prompt: number; completion: number; cacheRead?: number; cacheWrite?: number }
  /** What this round cost, and where that leaves the account. */
  credits?: number
  account?: Account
}

/**
 * A person's plan and how much of it is used.
 *
 * Counted by the server, in the database; the browser is only ever told.
 */
export interface Account {
  signedIn: boolean
  plan: 'free' | 'pro'
  used: number
  limit: number
  /** Free credits come back each day, Pro's each month. */
  period: 'day' | 'month'
  /** When `used` goes back to zero, as an ISO time. */
  resets: string
  /** Whether Pro can be bought on this deployment. */
  billing?: boolean
}

/**
 * Why a request did not produce a reply.
 *
 * `code` is for the panel to act on rather than to show. The one that
 * matters is `unconfigured`: it is not a failure, it is a site that has no
 * key, and the panel says what to do about it instead of showing an error.
 */
export interface DrafterError {
  error: {
    message: string
    code?:
      | 'unconfigured'
      | 'bad_request'
      | 'rate_limited'
      | 'upstream'
      | 'timeout'
      /** Nobody is signed in, and the model is for accounts. */
      | 'signin'
      /** The plan's credits are used up. `account` says when they return. */
      | 'no_credits'
      /** The model declined the request. */
      | 'refused'
      /** The route is for Draftrig Pro, and this account is not on it. */
      | 'subscription'
  }
  account?: Account
}

/** `GET /api/drafter`, which is the only way to ask whether this works. */
export interface DrafterHealth {
  configured: boolean
  model: string
  /** Model ids the configured key can see, when it could be asked. */
  models?: string[]
  provider?: 'anthropic' | 'groq'
  /** The connected model reads images itself. */
  vision?: boolean
  /** Usage is counted per account. */
  metered?: boolean
  /** Pro can be bought on this deployment. */
  billing?: boolean
}

export const isError = (x: unknown): x is DrafterError =>
  typeof x === 'object' && x !== null && 'error' in x
