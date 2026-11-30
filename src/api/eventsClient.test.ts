import { afterEach, describe, expect, it, vi } from 'vitest'
import { eventClientIdFor, I3XClient } from './client'
import type { EventRegistrationSpec, PublishEventInput } from './events'
import { HttpStatusError } from './subscription'

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function success(result: unknown) {
  return { success: true, result }
}

function stubFetch(routes: Record<string, unknown>) {
  const fetchStub = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${new URL(url).pathname}`
    if (!(key in routes)) throw new Error(`No stub for ${key}`)
    return response(routes[key])
  })
  vi.stubGlobal('fetch', fetchStub)
  return fetchStub
}

function bodyOf(call: unknown[]): Record<string, unknown> {
  return JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>
}

const event = {
  eventId: 'batch-42',
  eventType: { elementId: 'conformance.BatchCompleted', version: 1 },
  occurredAt: '2026-11-29T12:00:00Z',
  recordedAt: '2026-11-29T12:00:01Z',
  source: 'line-1',
  payload: { batchNumber: 42, actualWeightLb: 100.5 },
}

const registration = {
  registrationId: 'batches',
  filter: { eventTypeIds: ['conformance.BatchCompleted'] },
  startCursor: 'cursor-start',
  acknowledgedCursor: 'cursor-start',
  historyGapAccepted: false,
}

const subscription = {
  subscriptionId: 'event-sub-1',
  clientId: 'client-id',
  registrations: [registration],
}

describe('I3XClient Industrial Events v0.4', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('persists a non-secret event subscription owner identity per server URL', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    })
    const first = eventClientIdFor('http://server/v1')
    expect(eventClientIdFor('http://server/v1/')).toBe(first)
    expect(eventClientIdFor('http://other/v1')).not.toBe(first)
  })

  it('keeps the advertised event capability block', async () => {
    stubFetch({
      'GET /info': success({
        specVersion: '1.0',
        capabilities: { events: { version: '0.4.0', declarations: true, publish: true, payloadFilter: true, replay: true, resume: true, stream: true } },
      }),
      'GET /namespaces': success([]),
    })
    const client = new I3XClient('http://server')
    await expect(client.testConnection()).resolves.toBe(true)
    expect(client.getCapabilities()?.events?.version).toBe('0.4.0')
  })

  it('discovers event types and declarations with exact query names', async () => {
    const fetchStub = stubFetch({
      'GET /eventtypes': success([{ elementId: 'Batch', namespaceUri: 'urn:test', sourceTypeId: 'Batch', displayName: 'Batch', version: 1, schema: {} }]),
      'GET /eventdeclarations': success([{ elementId: 'decl', displayName: 'Decl', eventTypeId: 'Batch', supportedVersions: [1], status: 'active' }]),
    })
    const client = new I3XClient('http://server')
    await client.getEventTypes({ namespaceUri: 'urn:test', elementId: 'Batch', version: 1 })
    await client.getEventDeclarations({ relatedElementId: 'press-1', declarationId: 'decl', status: 'active' })
    expect(Object.fromEntries(new URL(String(fetchStub.mock.calls[0][0])).searchParams)).toEqual({
      namespaceUri: 'urn:test', elementId: 'Batch', version: '1',
    })
    expect(Object.fromEntries(new URL(String(fetchStub.mock.calls[1][0])).searchParams)).toEqual({
      relatedElementId: 'press-1', declarationId: 'decl', status: 'active',
    })
  })

  it.each(['1', '1.0.0', true, false, 0, -1, 1.5, 2147483648])(
    'rejects invalid schema revision %s in requests and responses', async invalid => {
      const client = new I3XClient('http://server')
      const fetchStub = stubFetch({
        'GET /eventtypes': success([{ elementId: 'Batch', version: 1, baseType: { elementId: 'Base', version: invalid } }]),
        'GET /eventdeclarations': success([{ elementId: 'decl', supportedVersions: [invalid] }]),
        'GET /events/evt': success({ ...event, eventType: { elementId: 'Batch', version: invalid } }),
      })
      const version = invalid as number
      await expect(client.getEventTypes({ version })).rejects.toThrow('revision')
      await expect(client.publishEvent({ ...event, eventType: { elementId: 'Batch', version } })).rejects.toThrow('revision')
      await expect(client.queryEvents({ filter: { typeVersions: [{ elementId: 'Batch', version }] } })).rejects.toThrow('revision')
      expect(fetchStub).not.toHaveBeenCalled()
      await expect(client.getEventTypes()).rejects.toThrow('revision')
      await expect(client.getEventDeclarations()).rejects.toThrow('revision')
      await expect(client.getEvent('evt')).rejects.toThrow('revision')
    },
  )

  it('publishes an exact schema version and restricts payloads to objects', async () => {
    const fetchStub = stubFetch({
      'POST /events': success({ eventId: 'batch-42', recordedAt: event.recordedAt, duplicate: false }),
    })
    const client = new I3XClient('http://server')
    const input: PublishEventInput = {
      eventId: event.eventId,
      eventType: event.eventType,
      occurredAt: event.occurredAt,
      source: event.source,
      payload: event.payload,
    }
    await expect(client.publishEvent(input)).resolves.toMatchObject({ eventId: 'batch-42', duplicate: false })
    expect(bodyOf(fetchStub.mock.calls[0])).toEqual(input)
    await expect(client.publishEvent({ ...input, payload: [] as unknown as Record<string, unknown> }))
      .rejects.toThrow('JSON object')
  })

  it('retrieves and queries immutable occurrences without changing empty filters', async () => {
    const fetchStub = stubFetch({
      'GET /events/batch-42': success(event),
      'POST /events/query': success({ events: [event], snapshotCursor: 'snapshot', historyCoverage: 'availableOnly' }),
    })
    const client = new I3XClient('http://server')
    await expect(client.getEvent('batch-42')).resolves.toEqual(event)
    await expect(client.queryEvents({ filter: { eventTypeIds: [] }, limit: 10 })).resolves.toMatchObject({ snapshotCursor: 'snapshot' })
    expect(bodyOf(fetchStub.mock.calls[1])).toEqual({ filter: { eventTypeIds: [] }, limit: 10 })
  })

  it('uses one stable client identity for create, list, register, sync, ack, unregister and delete', async () => {
    const fetchStub = stubFetch({
      'POST /eventsubscriptions': success(subscription),
      'POST /eventsubscriptions/list': success([subscription]),
      'POST /eventsubscriptions/register': success(registration),
      'POST /eventsubscriptions/sync': success({ registrations: [] }),
      'POST /eventsubscriptions/acknowledge': success(null),
      'POST /eventsubscriptions/unregister': success(null),
      'POST /eventsubscriptions/delete': success(null),
    })
    const client = new I3XClient('http://server')
    const spec: EventRegistrationSpec = {
      registrationId: 'batches',
      filter: { eventTypeIds: ['conformance.BatchCompleted'] },
      start: { mode: 'live' },
    }
    await client.createEventSubscription([spec], 'Batches')
    await client.listEventSubscriptions()
    await client.registerEvents('event-sub-1', spec)
    await client.syncEvents('event-sub-1', undefined, 25)
    await client.acknowledgeEvents('event-sub-1', [{ registrationId: 'batches', cursor: 'cursor-1' }])
    await client.unregisterEvents('event-sub-1', 'batches')
    await client.deleteEventSubscription('event-sub-1')

    const bodies = fetchStub.mock.calls.map(bodyOf)
    const clientIds = bodies.map(body => body.clientId)
    expect(new Set(clientIds).size).toBe(1)
    expect(bodies[0]).toMatchObject({ displayName: 'Batches', registrations: [spec] })
    expect(bodies[3]).not.toHaveProperty('acknowledgments')
    expect(bodies[3]).toMatchObject({ limit: 25 })
    expect(bodies[4]).toMatchObject({ acknowledgments: [{ registrationId: 'batches', cursor: 'cursor-1' }] })
    expect(client.getEventStreamConfig('event-sub-1').postBody).toEqual({
      clientId: clientIds[0], subscriptionId: 'event-sub-1',
    })
  })

  it('does not accept an empty explicit acknowledgment array', async () => {
    const client = new I3XClient('http://server')
    await expect(client.acknowledgeEvents('sub', [])).rejects.toThrow('At least one')
  })

  it('preserves the v0.4 machine-readable error code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({
      success: false,
      responseDetail: { title: 'Gone', status: 410, detail: 'Cursor expired', code: 'CURSOR_EXPIRED' },
    }, 410)))
    const client = new I3XClient('http://server')
    await expect(client.queryEvents()).rejects.toMatchObject({
      status: 410,
      code: 'CURSOR_EXPIRED',
    } satisfies Partial<HttpStatusError>)
  })
})
