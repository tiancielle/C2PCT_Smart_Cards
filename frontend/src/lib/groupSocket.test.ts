// Run with: npm test   (Node's built-in test runner, TypeScript type stripping)
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  ReconnectingSocket,
  RECONNECT_MAX_MS,
  TypingBatcher,
  reconnectDelay,
  shouldReconnect,
  type ConnectionStatus,
  type SocketLike,
  type Timers,
} from './groupSocket.ts'

// ── Fakes ────────────────────────────────────────────────────────────────────

class FakeTimers implements Timers {
  now = 0
  private queue: { id: number; at: number; fn: () => void }[] = []
  private nextId = 1
  setTimeout = (fn: () => void, ms: number) => {
    const id = this.nextId++
    this.queue.push({ id, at: this.now + ms, fn })
    return id
  }
  clearTimeout = (id: unknown) => {
    this.queue = this.queue.filter((t) => t.id !== id)
  }
  advance(ms: number) {
    this.now += ms
    for (;;) {
      const due = this.queue.filter((t) => t.at <= this.now).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      this.queue = this.queue.filter((t) => t !== due)
      due.fn()
    }
  }
  get pending() {
    return this.queue.length
  }
}

class FakeSocket implements SocketLike {
  readyState = 0
  sent: string[] = []
  closed = false
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    this.closed = true
  }
  serverOpens() {
    this.readyState = 1
    this.onopen?.({})
  }
  serverCloses(code = 1006) {
    this.readyState = 3
    this.onclose?.({ code })
  }
}

function setup() {
  const timers = new FakeTimers()
  const sockets: FakeSocket[] = []
  const statuses: ConnectionStatus[] = []
  const rs = new ReconnectingSocket({
    url: 'ws://test/api/ws/workshops/w?session_id=s',
    createSocket: () => {
      const s = new FakeSocket()
      sockets.push(s)
      return s
    },
    onOpen: (s) => s.send('{"action":"auth"}'),
    onMessage: () => {},
    onStatus: (st) => statuses.push(st),
    timers,
    random: () => 0.5, // no jitter
  })
  return { rs, timers, sockets, statuses }
}

// ── Backoff ──────────────────────────────────────────────────────────────────

test('backoff doubles from 1 s and is capped', () => {
  const noJitter = () => 0.5
  assert.deepEqual([0, 1, 2, 3].map((a) => reconnectDelay(a, noJitter)), [1000, 2000, 4000, 8000])
  assert.equal(reconnectDelay(10, noJitter), RECONNECT_MAX_MS)
})

test('jitter stays within ±25 %', () => {
  assert.equal(reconnectDelay(1, () => 0), 1500)
  assert.equal(reconnectDelay(1, () => 1), 2500)
})

test('no retry after a manual close, a refused login or a kick', () => {
  assert.equal(shouldReconnect(1006, false), true) // network drop / server restart
  assert.equal(shouldReconnect(1012, false), true) // service restart
  assert.equal(shouldReconnect(1006, true), false)
  assert.equal(shouldReconnect(1008, false), false)
  assert.equal(shouldReconnect(4003, false), false)
})

// ── ReconnectingSocket ───────────────────────────────────────────────────────

test('reconnects after a drop, re-authenticates and becomes ready again', () => {
  const { rs, timers, sockets, statuses } = setup()
  rs.start()
  sockets[0].serverOpens()
  rs.markReady()
  assert.equal(rs.status, 'connected')

  sockets[0].serverCloses(1006)
  assert.equal(rs.status, 'reconnecting')
  assert.equal(sockets.length, 1)
  timers.advance(999)
  assert.equal(sockets.length, 1) // waits for the backoff
  timers.advance(1)
  assert.equal(sockets.length, 2)
  sockets[1].serverOpens()
  assert.deepEqual(sockets[1].sent, ['{"action":"auth"}']) // auth sent again
  rs.markReady()
  assert.deepEqual(statuses, ['connecting', 'connected', 'reconnecting', 'connected'])
})

test('backoff grows while the server stays down, and resets once ready', () => {
  const { rs, timers, sockets } = setup()
  rs.start()
  sockets[0].serverCloses()
  timers.advance(1000)
  sockets[1].serverCloses()
  timers.advance(1999)
  assert.equal(sockets.length, 2)
  timers.advance(1)
  assert.equal(sockets.length, 3)
  sockets[2].serverOpens()
  rs.markReady()
  sockets[2].serverCloses()
  timers.advance(1000) // back to 1 s
  assert.equal(sockets.length, 4)
})

test('stops for good when the login is refused or the student is removed', () => {
  for (const code of [1008, 4003]) {
    const { rs, timers, sockets } = setup()
    rs.start()
    sockets[0].serverOpens()
    sockets[0].serverCloses(code)
    timers.advance(60_000)
    assert.equal(sockets.length, 1)
    assert.equal(rs.status, 'closed')
  }
})

test('stop() cancels a pending retry and never reconnects', () => {
  const { rs, timers, sockets } = setup()
  rs.start()
  sockets[0].serverCloses()
  assert.equal(timers.pending, 1)
  rs.stop()
  timers.advance(60_000)
  assert.equal(sockets.length, 1)
  assert.equal(rs.status, 'closed')
})

test('retryNow() skips the wait (browser back online)', () => {
  const { rs, sockets } = setup()
  rs.start()
  sockets[0].serverCloses()
  rs.retryNow()
  assert.equal(sockets.length, 2)
})

test('send() only works on a ready connection', () => {
  const { rs, sockets } = setup()
  rs.start()
  assert.equal(rs.send('x'), false)
  sockets[0].serverOpens()
  assert.equal(rs.send('x'), false) // open but the server has not sent its snapshot yet
  rs.markReady()
  assert.equal(rs.send('x'), true)
  sockets[0].serverCloses()
  assert.equal(rs.send('y'), false)
})

// ── TypingBatcher ────────────────────────────────────────────────────────────

test('many keystrokes within 300 ms become one message with the latest text', () => {
  const timers = new FakeTimers()
  const sent: [string, Record<string, unknown>][] = []
  const b = new TypingBatcher((a, p) => (sent.push([a, p]), true), 300, timers)
  for (const text of ['h', 'he', 'hel', 'hell', 'hello']) {
    b.queue('update_justification', { text })
    timers.advance(50)
  }
  assert.deepEqual(sent, [])
  timers.advance(50) // 300 ms after the first keystroke
  assert.deepEqual(sent, [['update_justification', { text: 'hello' }]])
})

test('continuous typing sends about every 300 ms, never more often', () => {
  const timers = new FakeTimers()
  let count = 0
  const b = new TypingBatcher(() => (count++, true), 300, timers)
  for (let i = 0; i < 30; i++) {
    b.queue('update_justification', { text: 'x'.repeat(i) })
    timers.advance(100) // 10 keystrokes per second for 3 s
  }
  timers.advance(300)
  assert.ok(count >= 9 && count <= 11, `sent ${count} messages`)
})

test('the last keystroke is not lost while offline: it goes out on reconnect', () => {
  const timers = new FakeTimers()
  let online = false
  const sent: unknown[] = []
  const b = new TypingBatcher((a, p) => (online ? (sent.push(p), true) : false), 300, timers)
  b.queue('update_justification', { text: 'final words' })
  timers.advance(300)
  assert.deepEqual(sent, [])
  assert.equal(b.has('update_justification'), true)
  online = true
  b.flush() // called by the store once the server snapshot arrives
  assert.deepEqual(sent, [{ text: 'final words' }])
  assert.equal(b.has('update_justification'), false)
})

test('flush() sends immediately, so pending text goes out before a structural action', () => {
  const timers = new FakeTimers()
  const sent: string[] = []
  const b = new TypingBatcher((a) => (sent.push(a), true), 300, timers)
  b.queue('update_justification', { text: 'because' })
  b.flush()
  sent.push('start_voting')
  assert.deepEqual(sent, ['update_justification', 'start_voting'])
  assert.equal(timers.pending, 0)
})
