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

export type EventWorkspaceTab = 'catalog' | 'history' | 'subscriptions' | 'publish'

export interface EventWorkspaceIntent {
  tab: EventWorkspaceTab
  declarationId?: string
  requestId: number
}

interface VisibleCheckpoint extends EventCheckpoint {
  through: EventDelivery | null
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
  declarationsByObject: Map<string, EventDeclaration[]>
  declarationErrorsByObject: Map<string, string>
  declarationTemplatesByType: Map<string, EventDeclaration[]>
  declarationTemplateErrorsByType: Map<string, string>
  workspaceIntent: EventWorkspaceIntent | null
  subscriptions: EventSubscription[]
  streaming: Set<string>
  deliveries: Map<string, EventDelivery[]>
  checkpoints: Map<string, VisibleCheckpoint>
  retentionGaps: Map<string, EventRetentionGap>
  errors: Map<string, string>

  setEventCatalog: (eventTypes: IndustrialEventType[], declarations: EventDeclaration[]) => void
  setEventOccurrences: (page: EventPage) => void
  setBrowserLoading: (loading: boolean) => void
  setBrowserError: (error: string | null) => void
  setObjectDeclarations: (objectElementId: string, declarations: EventDeclaration[]) => void
  setObjectDeclarationError: (objectElementId: string, error: string | null) => void
  setTypeDeclarationTemplates: (typeElementId: string, declarations: EventDeclaration[]) => void
  setTypeDeclarationTemplateError: (typeElementId: string, error: string | null) => void
  requestWorkspace: (tab: EventWorkspaceTab, declarationId?: string) => void
  clearWorkspaceIntent: () => void
  setSubscriptions: (subscriptions: EventSubscription[]) => void
  setStreaming: (subscriptionId: string, streaming: boolean) => void
  addDelivery: (subscriptionId: string, delivery: EventDelivery) => void
  setCheckpoint: (subscriptionId: string, checkpoint: EventCheckpoint, lastDelivery: EventDelivery | null) => void
  setRetentionGap: (subscriptionId: string, gap: EventRetentionGap) => void
  setError: (subscriptionId: string, error: string | null) => void
  acknowledgmentBoundary: (subscriptionId: string, registrationId: string, cursor: string) => EventDelivery | null
  acknowledgeThrough: (subscriptionId: string, registrationId: string, through: EventDelivery | null) => void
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
  declarationsByObject: new Map<string, EventDeclaration[]>(),
  declarationErrorsByObject: new Map<string, string>(),
  declarationTemplatesByType: new Map<string, EventDeclaration[]>(),
  declarationTemplateErrorsByType: new Map<string, string>(),
  workspaceIntent: null as EventWorkspaceIntent | null,
  subscriptions: [] as EventSubscription[],
  streaming: new Set<string>(),
  deliveries: new Map<string, EventDelivery[]>(),
  checkpoints: new Map<string, VisibleCheckpoint>(),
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

  setObjectDeclarations: (objectElementId, declarations) => {
    const declarationsByObject = new Map(get().declarationsByObject)
    const declarationErrorsByObject = new Map(get().declarationErrorsByObject)
    declarationsByObject.set(objectElementId, declarations)
    declarationErrorsByObject.delete(objectElementId)
    set({ declarationsByObject, declarationErrorsByObject })
  },

  setObjectDeclarationError: (objectElementId, error) => {
    const declarationErrorsByObject = new Map(get().declarationErrorsByObject)
    if (error === null) declarationErrorsByObject.delete(objectElementId)
    else declarationErrorsByObject.set(objectElementId, error)
    set({ declarationErrorsByObject })
  },

  setTypeDeclarationTemplates: (typeElementId, declarations) => {
    const declarationTemplatesByType = new Map(get().declarationTemplatesByType)
    const declarationTemplateErrorsByType = new Map(get().declarationTemplateErrorsByType)
    declarationTemplatesByType.set(typeElementId, declarations)
    declarationTemplateErrorsByType.delete(typeElementId)
    set({ declarationTemplatesByType, declarationTemplateErrorsByType })
  },

  setTypeDeclarationTemplateError: (typeElementId, error) => {
    const declarationTemplateErrorsByType = new Map(get().declarationTemplateErrorsByType)
    if (error === null) declarationTemplateErrorsByType.delete(typeElementId)
    else declarationTemplateErrorsByType.set(typeElementId, error)
    set({ declarationTemplateErrorsByType })
  },

  requestWorkspace: (tab, declarationId) => set(state => ({
    workspaceIntent: {
      tab,
      ...(declarationId ? { declarationId } : {}),
      requestId: (state.workspaceIntent?.requestId ?? 0) + 1,
    },
  })),
  clearWorkspaceIntent: () => set({ workspaceIntent: null }),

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

  setCheckpoint: (subscriptionId, checkpoint, lastDelivery) => {
    const key = eventRegistrationKey(subscriptionId, checkpoint.registrationId)
    const checkpoints = new Map(get().checkpoints)
    // A replay can revisit A after the UI already shows A and B. Its checkpoint
    // only covers A. Anchor to the first observed copy of that occurrence.
    const through = lastDelivery
      ? get().deliveries.get(key)?.find(item => item.event.eventId === lastDelivery.event.eventId) ?? null
      : null
    checkpoints.set(key, { ...checkpoint, through })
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

  acknowledgmentBoundary: (subscriptionId, registrationId, cursor) => {
    const key = eventRegistrationKey(subscriptionId, registrationId)
    const checkpoint = get().checkpoints.get(key)
    if (checkpoint?.cursor === cursor) return checkpoint.through
    const queued = get().deliveries.get(key) ?? []
    const delivery = queued.find(item => item.cursor === cursor)
    return delivery ? queued.find(item => item.event.eventId === delivery.event.eventId) ?? null : null
  },

  acknowledgeThrough: (subscriptionId, registrationId, through) => {
    const key = eventRegistrationKey(subscriptionId, registrationId)
    const deliveries = new Map(get().deliveries)
    const queued = deliveries.get(key) ?? []
    // Use the boundary captured before the ACK request. Deliveries and
    // checkpoints may arrive or be acknowledged while that request is in flight.
    if (through) {
      const index = queued.indexOf(through)
      if (index >= 0) {
        const covered = new Set(queued.slice(0, index + 1).map(item => item.event.eventId))
        deliveries.set(key, queued.slice(index + 1).filter(item => !covered.has(item.event.eventId)))
      }
    }

    // Refresh reads the authoritative acknowledged cursor, including stale ACKs.
    set({ deliveries })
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
    declarationsByObject: new Map(),
    declarationErrorsByObject: new Map(),
    declarationTemplatesByType: new Map(),
    declarationTemplateErrorsByType: new Map(),
    workspaceIntent: null,
    subscriptions: [],
    streaming: new Set(),
    deliveries: new Map(),
    checkpoints: new Map(),
    retentionGaps: new Map(),
    errors: new Map(),
  }),
}))
