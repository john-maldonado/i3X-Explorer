import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { IndustrialEventStream, type EventAcknowledgment, type EventBatch, type EventDelivery, type EventErrorEnvelope, type EventRegistrationSpec } from '../../api/events'
import { getClient } from '../../api/client'
import { useConnectionStore } from '../../stores/connection'
import { useEventsStore } from '../../stores/events'

interface EventTransportValue {
  refresh: () => Promise<void>
  startStream: (subscriptionId: string) => void
  stopStream: (subscriptionId: string) => void
  sync: (subscriptionId: string, limit?: number) => Promise<EventBatch>
  acknowledge: (subscriptionId: string, acknowledgment: EventAcknowledgment) => Promise<void>
  deleteSubscription: (subscriptionId: string) => Promise<void>
  register: (subscriptionId: string, registration: EventRegistrationSpec) => Promise<void>
  unregister: (subscriptionId: string, registrationId: string) => Promise<void>
}

const EventTransportContext = createContext<EventTransportValue | null>(null)

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function gapFromBatch(registrationId: string, error: EventErrorEnvelope) {
  return { registrationId, error }
}

export function EventTransportProvider({ children }: { children: ReactNode }) {
  const streams = useRef(new Map<string, IndustrialEventStream>())
  const polling = useRef(new Set<string>())
  const isConnected = useConnectionStore(state => state.isConnected)

  const stopStream = useCallback((subscriptionId: string) => {
    streams.current.get(subscriptionId)?.disconnect()
    streams.current.delete(subscriptionId)
    useEventsStore.getState().setStreaming(subscriptionId, false)
  }, [])

  const stopAll = useCallback(() => {
    for (const stream of streams.current.values()) stream.disconnect()
    streams.current.clear()
    for (const subscriptionId of useEventsStore.getState().streaming) {
      useEventsStore.getState().setStreaming(subscriptionId, false)
    }
  }, [])

  useEffect(() => {
    if (!isConnected) {
      stopAll()
      useEventsStore.getState().reset()
    }
    return () => stopAll()
  }, [isConnected, stopAll])

  const refresh = useCallback(async () => {
    const client = getClient()
    if (!client) return
    const subscriptions = await client.listEventSubscriptions()
    if (getClient() === client) useEventsStore.getState().setSubscriptions(subscriptions)
  }, [])

  const startStream = useCallback((subscriptionId: string) => {
    if (streams.current.has(subscriptionId) || polling.current.has(subscriptionId)) return
    const client = getClient()
    if (!client) return
    const config = client.getEventStreamConfig(subscriptionId)
    const postBody = config.postBody as { clientId: string; subscriptionId: string }
    const lastDelivery = new Map<string, EventDelivery>()
    const stream = new IndustrialEventStream(config.url, postBody, {
      onOpen: () => lastDelivery.clear(),
      onDelivery: delivery => {
        if (getClient() !== client) return
        lastDelivery.set(delivery.registrationId, delivery)
        useEventsStore.getState().addDelivery(subscriptionId, delivery)
      },
      onCheckpoint: checkpoint => {
        if (getClient() === client) useEventsStore.getState().setCheckpoint(
          subscriptionId, checkpoint, lastDelivery.get(checkpoint.registrationId) ?? null,
        )
      },
      onRetentionGap: gap => {
        if (getClient() === client) useEventsStore.getState().setRetentionGap(subscriptionId, gap)
      },
      onError: error => {
        useEventsStore.getState().setError(subscriptionId, errorMessage(error))
        stopStream(subscriptionId)
      },
    }, client.getAuthProvider())
    streams.current.set(subscriptionId, stream)
    useEventsStore.getState().setError(subscriptionId, null)
    useEventsStore.getState().setStreaming(subscriptionId, true)
    stream.connect()
  }, [stopStream])

  const sync = useCallback(async (subscriptionId: string, limit = 100) => {
    const client = getClient()
    if (!client) throw new Error('Not connected')
    if (streams.current.has(subscriptionId)) throw new Error('Stop this subscription stream before syncing.')
    if (polling.current.has(subscriptionId)) throw new Error('A sync is already in progress.')
    polling.current.add(subscriptionId)
    let batch: EventBatch
    try {
      batch = await client.syncEvents(subscriptionId, undefined, limit)
    } finally {
      polling.current.delete(subscriptionId)
    }
    if (getClient() !== client) return batch
    const store = useEventsStore.getState()
    for (const registration of batch.registrations) {
      const deliveries = registration.deliveries ?? []
      for (const delivery of deliveries) store.addDelivery(subscriptionId, delivery)
      if (registration.checkpointCursor) {
        store.setCheckpoint(subscriptionId, {
          registrationId: registration.registrationId,
          cursor: registration.checkpointCursor,
        }, deliveries[deliveries.length - 1] ?? null)
      }
      if (registration.error) {
        store.setRetentionGap(subscriptionId, gapFromBatch(registration.registrationId, registration.error))
      }
    }
    return batch
  }, [])

  const acknowledge = useCallback(async (subscriptionId: string, acknowledgment: EventAcknowledgment) => {
    const client = getClient()
    if (!client) throw new Error('Not connected')
    const boundary = useEventsStore.getState().acknowledgmentBoundary(
      subscriptionId, acknowledgment.registrationId, acknowledgment.cursor,
    )
    await client.acknowledgeEvents(subscriptionId, [acknowledgment])
    if (getClient() !== client) return
    useEventsStore.getState().acknowledgeThrough(
      subscriptionId,
      acknowledgment.registrationId,
      boundary,
    )
    await refresh()
  }, [refresh])

  const deleteSubscription = useCallback(async (subscriptionId: string) => {
    stopStream(subscriptionId)
    const client = getClient()
    if (!client) return
    await client.deleteEventSubscription(subscriptionId)
    useEventsStore.getState().removeSubscription(subscriptionId)
  }, [stopStream])

  const register = useCallback(async (subscriptionId: string, registration: EventRegistrationSpec) => {
    const client = getClient()
    if (!client) throw new Error('Not connected')
    await client.registerEvents(subscriptionId, registration)
    await refresh()
  }, [refresh])

  const unregister = useCallback(async (subscriptionId: string, registrationId: string) => {
    const client = getClient()
    if (!client) throw new Error('Not connected')
    await client.unregisterEvents(subscriptionId, registrationId)
    useEventsStore.getState().removeRegistration(subscriptionId, registrationId)
    await refresh()
  }, [refresh])

  const value = useMemo<EventTransportValue>(() => ({
    refresh,
    startStream,
    stopStream,
    sync,
    acknowledge,
    deleteSubscription,
    register,
    unregister,
  }), [acknowledge, deleteSubscription, refresh, register, startStream, stopStream, sync, unregister])

  return <EventTransportContext.Provider value={value}>{children}</EventTransportContext.Provider>
}

export function useEventTransport(): EventTransportValue {
  const value = useContext(EventTransportContext)
  if (!value) throw new Error('useEventTransport must be used inside EventTransportProvider')
  return value
}
