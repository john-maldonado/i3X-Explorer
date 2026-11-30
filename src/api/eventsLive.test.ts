import { describe, expect, it } from 'vitest'
import { I3XClient } from './client'
import { IndustrialEventStream, type EventDelivery, type EventRegistrationSpec } from './events'

const liveUrl = process.env.I3X_EVENTS_LIVE_URL

describe.skipIf(!liveUrl)('Industrial Events live server', () => {
  it('discovers, publishes, queries, replays, acknowledges, and streams', async () => {
    const runId = crypto.randomUUID().split('-').join('')
    const token = process.env.I3X_TEST_TOKEN
    const client = new I3XClient(liveUrl!, token ? { type: 'bearer', token } : undefined)
    const eventId = `explorer-live-${runId}`
    const source = `explorer-${runId}`
    const subscriptions: string[] = []
    let stream: IndustrialEventStream | null = null

    try {
      expect(await client.testConnection()).toBe(true)
      expect(client.getCapabilities()?.events?.version).toBe('0.4.0')
      expect((await client.getEventTypes({ elementId: 'conformance.BatchCompleted' })).length).toBeGreaterThan(0)
      expect((await client.getEventDeclarations({ declarationId: 'demo-batch-completed' }))[0].elementId).toBe('demo-batch-completed')

      const mixer = await client.getObject('conformance.mount.mixer1')
      const mounts = await client.getEventDeclarations({ relatedElementId: mixer.elementId })
      const inherited = mounts.find(mount => mount.instanceElementId === mixer.elementId)
      expect(inherited?.elementId).toBe('conformance.mount.mixer1-completed')
      const templates = await client.getEventDeclarations({ templateForTypeElementId: mixer.typeId })
      expect(templates.some(template => template.elementId === inherited!.inheritedFrom)).toBe(true)
      const siblingMounts = await client.getEventDeclarations({ relatedElementId: 'conformance.mount.mixer2' })
      const shared = mounts.find(mount => mount.elementId === 'conformance.mount.shared')!
      expect(siblingMounts.find(mount => mount.elementId === shared.elementId)).toEqual(shared)
      expect(await client.getEventDeclarations({ declarationId: shared.elementId })).toEqual([shared])
      const filter = { declarationIds: [inherited!.elementId], correlationIds: [runId] }

      const input = {
        eventId,
        eventType: { elementId: 'conformance.BatchCompleted', version: 1 },
        occurredAt: new Date().toISOString(),
        source,
        declarationId: inherited!.elementId,
        correlationId: runId,
        payload: { batchNumber: 42, actualWeightLb: 100.5 },
      }
      expect((await client.publishEvent(input)).duplicate).toBe(false)
      expect((await client.publishEvent(input)).duplicate).toBe(true)
      expect((await client.getEvent(eventId)).eventType.version).toBe(1)
      const page = await client.queryEvents({ filter, timeBasis: 'recordedAt' })
      expect(page.events.map(event => event.eventId)).toEqual([eventId])

      const replaySpec: EventRegistrationSpec = {
        registrationId: 'replay',
        filter,
        start: { mode: 'replay', recordedFrom: '2000-01-01T00:00:00Z' },
      }
      const replay = await client.createEventSubscription([replaySpec])
      subscriptions.push(replay.subscriptionId)
      const replayBatch = await client.syncEvents(replay.subscriptionId, undefined, 10)
      expect(replayBatch.registrations[0].deliveries?.[0].event.eventId).toBe(eventId)
      await client.acknowledgeEvents(replay.subscriptionId, [{
        registrationId: 'replay',
        cursor: replayBatch.registrations[0].checkpointCursor!,
      }])

      const liveSource = `${source}-sse`
      const live = await client.createEventSubscription([{
        registrationId: 'live',
        filter: { declarationIds: [inherited!.elementId], sources: [liveSource] },
        start: { mode: 'live' },
      }])
      subscriptions.push(live.subscriptionId)
      const config = client.getEventStreamConfig(live.subscriptionId)
      let resolveDelivery: (delivery: EventDelivery) => void = () => undefined
      let rejectDelivery: (error: Error) => void = () => undefined
      const delivered = new Promise<EventDelivery>((resolve, reject) => {
        resolveDelivery = resolve
        rejectDelivery = reject
      })
      stream = new IndustrialEventStream(
        config.url,
        config.postBody as { clientId: string; subscriptionId: string },
        {
          onDelivery: resolveDelivery,
          onCheckpoint: () => undefined,
          onRetentionGap: () => undefined,
          onError: rejectDelivery,
        },
        client.getAuthProvider(),
      )
      stream.connect()
      await new Promise(resolve => setTimeout(resolve, 300))
      const liveEventId = `${eventId}-sse`
      await client.publishEvent({
        ...input,
        eventId: liveEventId,
        source: liveSource,
        correlationId: `${runId}-sse`,
      })
      const delivery = await Promise.race([
        delivered,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for event SSE')), 10_000)),
      ])
      expect(delivery.event.eventId).toBe(liveEventId)
      await client.acknowledgeEvents(live.subscriptionId, [{ registrationId: 'live', cursor: delivery.cursor }])
    } finally {
      stream?.disconnect()
      await Promise.allSettled(subscriptions.map(id => client.deleteEventSubscription(id)))
    }
  }, 20_000)
})
