import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IndustrialEventStream, parseEventSseBlock } from './events'

async function flush(turns = 20) {
  for (let index = 0; index < turns; index++) await Promise.resolve()
}

function streamResponse(...chunks: string[]): Response {
  let index = 0
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers({ 'Content-Type': 'text/event-stream' }),
    body: {
      getReader: () => ({
        read: async () => index < chunks.length
          ? { done: false as const, value: new TextEncoder().encode(chunks[index++]) }
          : { done: true as const, value: undefined },
      }),
    },
  } as unknown as Response
}

const event = {
  eventId: 'evt-1',
  eventType: { elementId: 'Alarm', version: '1.0.0' },
  occurredAt: '2026-11-29T12:00:00Z',
  recordedAt: '2026-11-29T12:00:01Z',
  source: 'press-1',
  payload: { severity: 4 },
}

describe('Industrial Events SSE', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('parses named multi-line frames and ignores SSE ids', () => {
    expect(parseEventSseBlock('id: never-a-cursor\nevent: checkpoint\ndata: {"registrationId":"r",\ndata: "cursor":"c"}'))
      .toEqual({ event: 'checkpoint', data: '{"registrationId":"r",\n"cursor":"c"}' })
  })

  it('dispatches delivery, checkpoint and registration-scoped gap frames', async () => {
    const delivery = vi.fn()
    const checkpoint = vi.fn()
    const gap = vi.fn()
    const onError = vi.fn()
    const frames = [
      `event: industrial-event\ndata: ${JSON.stringify({ cursor: 'c1', event, registrationId: 'r1' })}\n\n`,
      `event: checkpoint\ndata: ${JSON.stringify({ registrationId: 'r1', cursor: 'c2' })}\n\n`,
      `event: retention-gap\ndata: ${JSON.stringify({ registrationId: 'r2', error: { success: false, responseDetail: { title: 'Gone', status: 410, detail: 'trimmed', code: 'HISTORY_UNAVAILABLE' } } })}\n\n`,
    ]
    const fetchStub = vi.fn(async (_url: string, _init: RequestInit) => streamResponse(...frames))
    vi.stubGlobal('fetch', fetchStub)
    const stream = new IndustrialEventStream(
      'http://server/eventsubscriptions/stream',
      { clientId: 'client', subscriptionId: 'sub' },
      { onDelivery: delivery, onCheckpoint: checkpoint, onRetentionGap: gap, onError },
    )
    stream.connect()
    await flush(40)
    expect(delivery).toHaveBeenCalledWith(expect.objectContaining({ cursor: 'c1', event }))
    expect(checkpoint).toHaveBeenCalledWith({ registrationId: 'r1', cursor: 'c2' })
    expect(gap).toHaveBeenCalledWith(expect.objectContaining({ registrationId: 'r2' }))
    expect(onError).not.toHaveBeenCalled()
    expect(JSON.parse(String(fetchStub.mock.calls[0][1].body))).toEqual({ clientId: 'client', subscriptionId: 'sub' })
    expect((fetchStub.mock.calls[0][1].headers as Record<string, string>)).not.toHaveProperty('Last-Event-ID')
    stream.disconnect()
  })

  it('reports malformed known frames without acknowledging or dispatching them', async () => {
    const callbacks = { onDelivery: vi.fn(), onCheckpoint: vi.fn(), onRetentionGap: vi.fn(), onError: vi.fn() }
    vi.stubGlobal('fetch', vi.fn(async () => streamResponse('event: checkpoint\ndata: []\n\n')))
    const stream = new IndustrialEventStream('http://server/stream', { clientId: 'c', subscriptionId: 's' }, callbacks)
    stream.connect()
    await flush()
    expect(callbacks.onCheckpoint).not.toHaveBeenCalled()
    expect(callbacks.onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('not a JSON object') }))
    stream.disconnect()
  })

  it('disconnect cancels reliable reconnect', async () => {
    const fetchStub = vi.fn(async () => streamResponse())
    vi.stubGlobal('fetch', fetchStub)
    const stream = new IndustrialEventStream(
      'http://server/stream',
      { clientId: 'c', subscriptionId: 's' },
      { onDelivery: vi.fn(), onCheckpoint: vi.fn(), onRetentionGap: vi.fn(), onError: vi.fn() },
    )
    stream.connect()
    await flush()
    expect(fetchStub).toHaveBeenCalledOnce()
    stream.disconnect()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetchStub).toHaveBeenCalledOnce()
  })
})
