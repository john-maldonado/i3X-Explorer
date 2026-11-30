import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDelivery, EventSubscription } from '../api/events'
import { eventRegistrationKey, useEventsStore } from './events'

const subscription: EventSubscription = {
  subscriptionId: 'sub-1',
  clientId: 'client',
  registrations: [
    { registrationId: 'a', filter: {}, startCursor: 'a0', acknowledgedCursor: 'a0', historyGapAccepted: false },
    { registrationId: 'b', filter: {}, startCursor: 'b0', acknowledgedCursor: 'b0', historyGapAccepted: false },
  ],
}

function delivery(registrationId: string, cursor: string): EventDelivery {
  return {
    registrationId,
    cursor,
    event: {
      eventId: `${registrationId}-${cursor}`,
      eventType: { elementId: 'Alarm', version: '1.0.0' },
      occurredAt: '2026-11-29T12:00:00Z',
      recordedAt: '2026-11-29T12:00:01Z',
      source: 'press-1',
      payload: {},
    },
  }
}

describe('Industrial Events store', () => {
  beforeEach(() => {
    useEventsStore.getState().reset()
    useEventsStore.getState().setSubscriptions([subscription])
  })

  it('retains at-least-once duplicates instead of coalescing them', () => {
    const item = delivery('a', 'a1')
    useEventsStore.getState().addDelivery('sub-1', item)
    useEventsStore.getState().addDelivery('sub-1', item)
    expect(useEventsStore.getState().deliveries.get(eventRegistrationKey('sub-1', 'a'))).toEqual([item, item])
  })

  it('acknowledges cumulatively through one event without touching sibling registration state', () => {
    const store = useEventsStore.getState()
    store.addDelivery('sub-1', delivery('a', 'a1'))
    store.addDelivery('sub-1', delivery('a', 'a2'))
    store.addDelivery('sub-1', delivery('a', 'a3'))
    store.addDelivery('sub-1', delivery('b', 'b1'))
    store.acknowledgeThrough('sub-1', 'a', 'a2')

    expect(useEventsStore.getState().deliveries.get(eventRegistrationKey('sub-1', 'a'))?.map(item => item.cursor)).toEqual(['a3'])
    expect(useEventsStore.getState().deliveries.get(eventRegistrationKey('sub-1', 'b'))?.map(item => item.cursor)).toEqual(['b1'])
    expect(useEventsStore.getState().subscriptions[0].registrations.map(item => item.acknowledgedCursor)).toEqual(['a2', 'b0'])
  })

  it('a checkpoint acknowledgment clears every earlier visible delivery', () => {
    const store = useEventsStore.getState()
    store.addDelivery('sub-1', delivery('a', 'a1'))
    store.addDelivery('sub-1', delivery('a', 'a2'))
    store.setCheckpoint('sub-1', { registrationId: 'a', cursor: 'checkpoint' })
    store.acknowledgeThrough('sub-1', 'a', 'checkpoint')
    expect(useEventsStore.getState().deliveries.get(eventRegistrationKey('sub-1', 'a'))).toEqual([])
  })

  it('removing a subscription removes only its local delivery state', () => {
    const store = useEventsStore.getState()
    store.addDelivery('sub-1', delivery('a', 'a1'))
    store.setStreaming('sub-1', true)
    store.setError('sub-1', 'failed')
    store.removeSubscription('sub-1')
    expect(useEventsStore.getState().subscriptions).toEqual([])
    expect(useEventsStore.getState().deliveries.size).toBe(0)
    expect(useEventsStore.getState().streaming.has('sub-1')).toBe(false)
    expect(useEventsStore.getState().errors.has('sub-1')).toBe(false)
  })
})
