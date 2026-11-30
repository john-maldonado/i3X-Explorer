import { create } from 'zustand'
import type {
  EventCheckpoint,
  EventDeclaration,
  EventDelivery,
  EventPage,
  EventRetentionGap,
  EventSubscription,
  IndustrialEvent,
  IndustrialEventType,
} from '../api/events'

export function eventRegistrationKey(subscriptionId: string, registrationId: string): string {
  return `${subscriptionId}\u0000${registrationId}`
}

interface EventState {
  eventTypes: IndustrialEventType[]
  declarations: EventDeclaration[]
  occurrences: IndustrialEvent[]
  occurrenceNextPageCursor: string | null
  historyCoverage: EventPage['historyCoverage'] | null
  catalogLoaded: boolean
  occurrencesLoaded: boolean
  browserLoading: boolean
  browserError: string | null
  subscriptions: EventSubscription[]
  streaming: Set<string>
  deliveries: Map<string, EventDelivery[]>
  checkpoints: Map<string, EventCheckpoint>
  retentionGaps: Map<string, EventRetentionGap>
  errors: Map<string, string>

  setEventCatalog: (eventTypes: IndustrialEventType[], declarations: EventDeclaration[]) => void
  setEventOccurrences: (page: EventPage) => void
  setBrowserLoading: (loading: boolean) => void
  setBrowserError: (error: string | null) => void
  setSubscriptions: (subscriptions: EventSubscription[]) => void
  setStreaming: (subscriptionId: string, streaming: boolean) => void
  addDelivery: (subscriptionId: string, delivery: EventDelivery) => void
  setCheckpoint: (subscriptionId: string, checkpoint: EventCheckpoint) => void
  setRetentionGap: (subscriptionId: string, gap: EventRetentionGap) => void
  setError: (subscriptionId: string, error: string | null) => void
  acknowledgeThrough: (subscriptionId: string, registrationId: string, cursor: string) => void
  removeSubscription: (subscriptionId: string) => void
  removeRegistration: (subscriptionId: string, registrationId: string) => void
  reset: () => void
}

const EMPTY = {
  eventTypes: [] as IndustrialEventType[],
  declarations: [] as EventDeclaration[],
  occurrences: [] as IndustrialEvent[],
  occurrenceNextPageCursor: null as string | null,
  historyCoverage: null as EventPage['historyCoverage'] | null,
  catalogLoaded: false,
  occurrencesLoaded: false,
  browserLoading: false,
  browserError: null as string | null,
  subscriptions: [] as EventSubscription[],
  streaming: new Set<string>(),
  deliveries: new Map<string, EventDelivery[]>(),
  checkpoints: new Map<string, EventCheckpoint>(),
  retentionGaps: new Map<string, EventRetentionGap>(),
  errors: new Map<string, string>(),
}

export const useEventsStore = create<EventState>((set, get) => ({
  ...EMPTY,

  setEventCatalog: (eventTypes, declarations) => set({ eventTypes, declarations, catalogLoaded: true }),

  setEventOccurrences: page => set({
    occurrences: page.events,
    occurrenceNextPageCursor: page.nextPageCursor ?? null,
    historyCoverage: page.historyCoverage,
    occurrencesLoaded: true,
  }),

  setBrowserLoading: browserLoading => set({ browserLoading }),
  setBrowserError: browserError => set({ browserError }),

  setSubscriptions: subscriptions => set({ subscriptions }),

  setStreaming: (subscriptionId, isStreaming) => {
    const streaming = new Set(get().streaming)
    if (isStreaming) streaming.add(subscriptionId)
    else streaming.delete(subscriptionId)
    set({ streaming })
  },

  addDelivery: (subscriptionId, delivery) => {
    const key = eventRegistrationKey(subscriptionId, delivery.registrationId)
    const deliveries = new Map(get().deliveries)
    // At-least-once duplicates are meaningful evidence and must remain visible.
    deliveries.set(key, [...(deliveries.get(key) ?? []), delivery])
    set({ deliveries })
  },

  setCheckpoint: (subscriptionId, checkpoint) => {
    const checkpoints = new Map(get().checkpoints)
    checkpoints.set(eventRegistrationKey(subscriptionId, checkpoint.registrationId), checkpoint)
    set({ checkpoints })
  },

  setRetentionGap: (subscriptionId, gap) => {
    const retentionGaps = new Map(get().retentionGaps)
    retentionGaps.set(eventRegistrationKey(subscriptionId, gap.registrationId), gap)
    set({ retentionGaps })
  },

  setError: (subscriptionId, error) => {
    const errors = new Map(get().errors)
    if (error === null) errors.delete(subscriptionId)
    else errors.set(subscriptionId, error)
    set({ errors })
  },

  acknowledgeThrough: (subscriptionId, registrationId, cursor) => {
    const key = eventRegistrationKey(subscriptionId, registrationId)
    const deliveries = new Map(get().deliveries)
    const queued = deliveries.get(key) ?? []
    const index = queued.findIndex(item => item.cursor === cursor)
    // A checkpoint follows every earlier matching delivery that was examined.
    // If the cursor is that checkpoint, the whole visible prefix is covered.
    if (index >= 0) deliveries.set(key, queued.slice(index + 1))
    else if (get().checkpoints.get(key)?.cursor === cursor) deliveries.set(key, [])

    const subscriptions = get().subscriptions.map(subscription =>
      subscription.subscriptionId !== subscriptionId
        ? subscription
        : {
            ...subscription,
            registrations: subscription.registrations.map(registration =>
              registration.registrationId === registrationId
                ? { ...registration, acknowledgedCursor: cursor }
                : registration
            ),
          }
    )
    set({ deliveries, subscriptions })
  },

  removeSubscription: subscriptionId => {
    const prefix = `${subscriptionId}\u0000`
    const withoutPrefix = <T>(source: Map<string, T>) =>
      new Map([...source].filter(([key]) => !key.startsWith(prefix)))
    const streaming = new Set(get().streaming)
    const errors = new Map(get().errors)
    streaming.delete(subscriptionId)
    errors.delete(subscriptionId)
    set({
      subscriptions: get().subscriptions.filter(item => item.subscriptionId !== subscriptionId),
      streaming,
      errors,
      deliveries: withoutPrefix(get().deliveries),
      checkpoints: withoutPrefix(get().checkpoints),
      retentionGaps: withoutPrefix(get().retentionGaps),
    })
  },

  removeRegistration: (subscriptionId, registrationId) => {
    const key = eventRegistrationKey(subscriptionId, registrationId)
    const withoutKey = <T>(source: Map<string, T>) => {
      const next = new Map(source)
      next.delete(key)
      return next
    }
    set({
      subscriptions: get().subscriptions.map(subscription =>
        subscription.subscriptionId === subscriptionId
          ? { ...subscription, registrations: subscription.registrations.filter(item => item.registrationId !== registrationId) }
          : subscription
      ),
      deliveries: withoutKey(get().deliveries),
      checkpoints: withoutKey(get().checkpoints),
      retentionGaps: withoutKey(get().retentionGaps),
    })
  },

  reset: () => set({
    eventTypes: [],
    declarations: [],
    occurrences: [],
    occurrenceNextPageCursor: null,
    historyCoverage: null,
    catalogLoaded: false,
    occurrencesLoaded: false,
    browserLoading: false,
    browserError: null,
    subscriptions: [],
    streaming: new Set(),
    deliveries: new Map(),
    checkpoints: new Map(),
    retentionGaps: new Map(),
    errors: new Map(),
  }),
}))
