/**
 * Group-session WebSocket helpers with no React/Next dependency (unit-tested with `npm test`).
 *
 * - ReconnectingSocket: reconnects automatically with exponential backoff after an
 *   unexpected close; stops for good on a manual close, a refused login (1008) or a
 *   removal from the workshop (4003).
 * - TypingBatcher: sends the latest text at most every ~300 ms instead of one message
 *   per keystroke; text that could not be sent (connection down) is kept and sent later.
 */

export const RECONNECT_BASE_MS = 1000
export const RECONNECT_MAX_MS = 15000
export const TYPING_FLUSH_MS = 300

/** Close codes after which retrying is pointless: login refused, removed from the workshop. */
export const NO_RETRY_CLOSE_CODES = new Set([1008, 4003])

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed'

export interface Timers {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (id: unknown) => void
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

export function shouldReconnect(code: number, closedByUser: boolean): boolean {
  return !closedByUser && !NO_RETRY_CLOSE_CODES.has(code)
}

/** 1 s, 2 s, 4 s, … capped at 15 s, with ±25 % jitter so a whole class does not retry in sync. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt)
  return Math.round(base * (0.75 + random() * 0.5))
}

/** The subset of the browser WebSocket used here (lets tests pass a fake). */
export interface SocketLike {
  readyState: number
  send(data: string): void
  close(): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: ((ev: { code: number }) => void) | null
}

const OPEN = 1

export interface ReconnectingSocketOptions {
  url: string
  createSocket: (url: string) => SocketLike
  /** Called on every (re)open, e.g. to send the auth message. */
  onOpen: (socket: SocketLike) => void
  onMessage: (data: string) => void
  onStatus: (status: ConnectionStatus) => void
  timers?: Timers
  random?: () => number
}

export class ReconnectingSocket {
  private socket: SocketLike | null = null
  private attempt = 0
  private retryTimer: unknown = null
  private stopped = false
  private ready = false
  status: ConnectionStatus = 'idle'
  private readonly opts: ReconnectingSocketOptions

  constructor(opts: ReconnectingSocketOptions) {
    this.opts = opts
  }

  start(): void {
    this.stopped = false
    this.attempt = 0
    this.setStatus('connecting')
    this.open()
  }

  /** The server accepted us and sent its snapshot: the session is usable again. */
  markReady(): void {
    this.ready = true
    this.attempt = 0
    this.setStatus('connected')
  }

  /** Sends only on a ready connection. Returns false when the text could not be sent. */
  send(text: string): boolean {
    if (!this.ready || !this.socket || this.socket.readyState !== OPEN) return false
    this.socket.send(text)
    return true
  }

  /** Reconnect immediately (e.g. the browser is back online) instead of waiting for the backoff. */
  retryNow(): void {
    if (this.status !== 'reconnecting') return
    this.clearRetry()
    this.open()
  }

  stop(): void {
    this.stopped = true
    this.ready = false
    this.clearRetry()
    const socket = this.socket
    this.socket = null
    if (socket) {
      socket.onclose = null
      socket.close()
    }
    this.setStatus('closed')
  }

  private open(): void {
    const socket = this.opts.createSocket(this.opts.url)
    this.socket = socket
    this.ready = false
    socket.onopen = () => this.opts.onOpen(socket)
    socket.onmessage = (ev) => this.opts.onMessage(String(ev.data))
    socket.onclose = (ev) => {
      if (this.socket !== socket) return // an older socket we already replaced
      this.socket = null
      this.ready = false
      if (this.stopped || !shouldReconnect(ev.code, false)) {
        this.setStatus('closed')
        return
      }
      this.setStatus('reconnecting')
      const delay = reconnectDelay(this.attempt++, this.opts.random)
      this.retryTimer = this.timers.setTimeout(() => {
        this.retryTimer = null
        if (!this.stopped) this.open()
      }, delay)
    }
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) {
      this.timers.clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status
    this.opts.onStatus(status)
  }

  private get timers(): Timers {
    return this.opts.timers ?? defaultTimers
  }
}

/**
 * Coalesces fast-changing values (one per action, the latest wins) and sends them
 * at most every `delayMs`. `send` returns false when offline: the value is kept and
 * goes out on the next flush, so the last keystroke is never lost.
 */
export class TypingBatcher {
  private pending = new Map<string, Record<string, unknown>>()
  private timer: unknown = null
  private readonly send: (action: string, payload: Record<string, unknown>) => boolean
  private readonly delayMs: number
  private readonly timers: Timers

  constructor(
    send: (action: string, payload: Record<string, unknown>) => boolean,
    delayMs: number = TYPING_FLUSH_MS,
    timers: Timers = defaultTimers,
  ) {
    this.send = send
    this.delayMs = delayMs
    this.timers = timers
  }

  queue(action: string, payload: Record<string, unknown>): void {
    this.pending.set(action, payload)
    if (this.timer === null) {
      this.timer = this.timers.setTimeout(() => {
        this.timer = null
        this.flush()
      }, this.delayMs)
    }
  }

  flush(): void {
    if (this.timer !== null) {
      this.timers.clearTimeout(this.timer)
      this.timer = null
    }
    for (const [action, payload] of [...this.pending]) {
      if (!this.send(action, payload)) return // offline: keep the rest for the next flush
      this.pending.delete(action)
    }
  }

  has(action: string): boolean {
    return this.pending.has(action)
  }

  clear(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer)
    this.timer = null
    this.pending.clear()
  }
}
