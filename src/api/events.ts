import type { AuthProvider } from './authProvider'
import { CredentialRedirectError, isUnfollowedRedirect, redirectModeFor } from './authProvider'
import { HttpStatusError } from './subscription'

/** Industrial Events extension v0.4 capability block advertised under /info. */
export interface EventCapabilities {
  version: string
  declarations: boolean
  publish: boolean
  payloadFilter: boolean
  replay: boolean
  resume: boolean
  stream: boolean
}

export interface EventTypeRef {
  elementId: string
  version: number
}

export interface EventReference {
  relationshipTypeElementId: string
  targetElementId: string
}

export interface IndustrialEventType {
  elementId: string
  namespaceUri: string
  sourceTypeId: string
  displayName: string
  version: number
  baseType?: EventTypeRef
  abstract?: boolean
  schema: Record<string, unknown>
}

export interface EventDeclaration {
  elementId: string
  displayName: string
  eventTypeId: string
  supportedVersions: number[]
  status: 'active' | 'retired'
  references?: EventReference[]
  templateForTypeElementId?: string
  inheritedFrom?: string
  instanceElementId?: string
}

export interface IndustrialEvent {
  eventId: string
  eventType: EventTypeRef
  occurredAt: string
  source: string
  declarationId?: string
  references?: EventReference[]
  correlationId?: string
  causationId?: string
  payload: Record<string, unknown>
  recordedAt: string
}

export type PublishEventInput = Omit<IndustrialEvent, 'recordedAt'>

export interface PublishReceipt {
  eventId: string
  recordedAt: string
  duplicate: boolean
}

export type EventPredicateOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'exists'

export interface EventPredicate {
  path: string
  operator: EventPredicateOperator
  value: unknown
}

/**
 * Undefined selectors are omitted on the wire. Empty arrays are preserved:
 * v0.4 cursor identity distinguishes an omitted selector from an empty one.
 */
export interface EventFilter {
  namespaceUris?: string[]
  eventTypeIds?: string[]
  typeVersions?: EventTypeRef[]
  includeDerivedTypes?: boolean
  declarationIds?: string[]
  relatedElementIds?: string[]
  sources?: string[]
  correlationIds?: string[]
  causationIds?: string[]
  predicates?: EventPredicate[]
}

/** Check the JSON number before serializing a request or exposing server data. */
export function schemaRevision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new TypeError('Event schema revision must be an integer between 1 and 2147483647')
  }
  return value
}

export function validateFilterRevisions(filter: EventFilter | undefined): void {
  for (const ref of filter?.typeVersions ?? []) schemaRevision(ref.version)
}

export type EventStart =
  | { mode: 'live' }
  | { mode: 'replay'; recordedFrom: string; onHistoryGap?: 'reject' | 'earliestAvailable' }
  | { mode: 'resume'; cursor: string; onHistoryGap?: 'reject' | 'earliestAvailable' }

export interface EventQuery {
  filter?: EventFilter
  timeBasis?: 'occurredAt' | 'recordedAt'
  startTime?: string
  endTime?: string
  limit?: number
  pageCursor?: string
}

export interface EventPage {
  events: IndustrialEvent[]
  nextPageCursor?: string
  snapshotCursor: string
  historyCoverage: 'complete' | 'unknown' | 'availableOnly'
}

export interface EventRegistrationSpec {
  registrationId: string
  filter: EventFilter
  start?: EventStart
}

export interface EventRegistration {
  registrationId: string
  filter: EventFilter
  startCursor: string
  acknowledgedCursor: string
  historyGapAccepted: boolean
}

export interface EventSubscription {
  subscriptionId: string
  clientId: string
  displayName?: string
  expiresAt?: string
  registrations: EventRegistration[]
}

export interface EventAcknowledgment {
  registrationId: string
  cursor: string
}

export interface EventDelivery {
  cursor: string
  event: IndustrialEvent
  registrationId: string
}

export interface EventErrorDetail {
  title: string
  status: number
  detail: string
  code: string
  type?: string
}

export interface EventErrorEnvelope {
  success: false
  responseDetail: EventErrorDetail
}

export interface EventRegistrationBatch {
  registrationId: string
  deliveries?: EventDelivery[]
  checkpointCursor?: string
  error?: EventErrorEnvelope
}

export interface EventBatch {
  registrations: EventRegistrationBatch[]
}

export interface EventCheckpoint {
  registrationId: string
  cursor: string
}

export interface EventRetentionGap {
  registrationId: string
  error: EventErrorEnvelope
}

export interface EventStreamCallbacks {
  onOpen?: () => void
  onDelivery: (delivery: EventDelivery) => void
  onCheckpoint: (checkpoint: EventCheckpoint) => void
  onRetentionGap: (gap: EventRetentionGap) => void
  onError: (error: Error) => void
}

interface ParsedSseFrame {
  event: string
  data: string
}

/** Parse complete SSE blocks. The `id` field is deliberately ignored. */
export function parseEventSseBlock(block: string): ParsedSseFrame | null {
  let event = 'message'
  const data: string[] = []
  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) continue
    const colon = rawLine.indexOf(':')
    const field = colon === -1 ? rawLine : rawLine.slice(0, colon)
    let value = colon === -1 ? '' : rawLine.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') data.push(value)
  }
  return data.length > 0 ? { event, data: data.join('\n') } : null
}

function eventFrameError(name: string, error: unknown): Error {
  const detail = error instanceof Error ? error.message : String(error)
  return new Error(`Invalid ${name || 'unnamed'} Industrial Events frame: ${detail}`)
}

/**
 * Reliable named-frame SSE transport for one Industrial Events subscription.
 * Reconnect posts the same subscription key, so the server resumes from explicit
 * acknowledged progress. It never sends Last-Event-ID and never auto-acknowledges.
 */
export class IndustrialEventStream {
  private abortController: AbortController | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private reconnectAttempts = 0
  private connected = false
  private authRenewed = false

  constructor(
    private readonly url: string,
    private readonly postBody: { clientId: string; subscriptionId: string },
    private readonly callbacks: EventStreamCallbacks,
    private readonly auth: AuthProvider | null = null,
  ) {}

  connect(): void {
    this.disconnect()
    this.disposed = false
    const controller = new AbortController()
    this.abortController = controller
    void this.open(controller)
  }

  disconnect(): void {
    this.disposed = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.abortController?.abort()
    this.abortController = null
    this.connected = false
    this.reconnectAttempts = 0
    this.authRenewed = false
  }

  isConnected(): boolean {
    return this.connected
  }

  private async open(controller: AbortController): Promise<void> {
    if (this.disposed || controller !== this.abortController) return
    let headers: Record<string, string>
    try {
      headers = {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...(this.auth ? await this.auth.getHeaders() : {}),
      }
    } catch (error) {
      this.callbacks.onError(error instanceof Error ? error : new Error(String(error)))
      return
    }
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(this.postBody),
        signal: controller.signal,
        redirect: redirectModeFor(this.auth),
      })
      if (this.auth?.permits && isUnfollowedRedirect(response)) {
        this.callbacks.onError(new CredentialRedirectError())
        return
      }
      if (!response.ok) {
        if (response.status === 401 && this.auth && !this.authRenewed && await this.auth.handleUnauthorized(headers)) {
          this.authRenewed = true
          await response.body?.cancel().catch(() => undefined)
          if (!this.disposed && controller === this.abortController) void this.open(controller)
          return
        }
        const error = await this.httpError(response)
        if ([401, 403, 404, 410, 501].includes(response.status)) {
          this.callbacks.onError(error)
          return
        }
        throw error
      }
      if (response.headers.get('Content-Type')?.includes('application/json')) {
        const body = await response.json().catch(() => undefined) as EventErrorEnvelope | undefined
        const detail = body?.responseDetail
        this.callbacks.onError(new HttpStatusError(detail?.status ?? 500, detail?.detail ?? 'Expected an event stream'))
        return
      }
      if (!response.body) throw new Error('No event stream response body')

      this.connected = true
      this.callbacks.onOpen?.()
      this.reconnectAttempts = 0
      this.authRenewed = false
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!this.disposed && controller === this.abortController) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const block = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          const frame = parseEventSseBlock(block)
          if (frame) this.dispatch(frame)
          boundary = buffer.indexOf('\n\n')
        }
      }
      this.connected = false
      this.scheduleReconnect(controller)
    } catch (error) {
      this.connected = false
      if (error instanceof Error && error.name === 'AbortError') return
      this.scheduleReconnect(controller)
    }
  }

  private dispatch(frame: ParsedSseFrame): void {
    // Unknown named frames are forward-compatible and intentionally ignored.
    if (!['industrial-event', 'checkpoint', 'retention-gap'].includes(frame.event)) return
    try {
      const data = JSON.parse(frame.data) as unknown
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('data is not a JSON object')
      }
      if (frame.event === 'industrial-event') {
        const delivery = data as EventDelivery
        schemaRevision(delivery.event.eventType.version)
        this.callbacks.onDelivery(delivery)
      } else if (frame.event === 'checkpoint') {
        this.callbacks.onCheckpoint(data as EventCheckpoint)
      } else if (frame.event === 'retention-gap') {
        this.callbacks.onRetentionGap(data as EventRetentionGap)
      }
    } catch (error) {
      this.callbacks.onError(eventFrameError(frame.event, error))
    }
  }

  private scheduleReconnect(controller: AbortController): void {
    if (this.disposed || controller !== this.abortController) return
    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, 30_000)
    this.reconnectAttempts++
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.disposed) return
      const next = new AbortController()
      this.abortController = next
      void this.open(next)
    }, delay)
  }

  private async httpError(response: Response): Promise<HttpStatusError> {
    const body = await response.json().catch(() => undefined) as EventErrorEnvelope | undefined
    const detail = body?.responseDetail
    return new HttpStatusError(response.status, detail?.detail ?? response.statusText, detail?.code)
  }
}
