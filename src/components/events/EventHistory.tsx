import { useCallback, useEffect, useRef, useState } from 'react'
import { getClient } from '../../api/client'
import type { EventPage, EventPredicateOperator, EventQuery } from '../../api/events'
import { Card } from '../main/primitives'
import { EventOccurrence, LabeledInput, Notice, buttonClass, inputClass, parseJsonValue, quietButtonClass, toIso } from './eventUi'

const OPERATORS: EventPredicateOperator[] = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'exists']

export function EventHistory({
  payloadFilterSupported,
  initialDeclarationId = '',
  autoQuery = false,
}: {
  payloadFilterSupported: boolean
  initialDeclarationId?: string
  autoQuery?: boolean
}) {
  const [eventTypeId, setEventTypeId] = useState('')
  const [source, setSource] = useState('')
  const [declarationId, setDeclarationId] = useState(initialDeclarationId)
  const [correlationId, setCorrelationId] = useState('')
  const [causationId, setCausationId] = useState('')
  const [relatedElementId, setRelatedElementId] = useState('')
  const [timeBasis, setTimeBasis] = useState<'occurredAt' | 'recordedAt'>('occurredAt')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [predicatePath, setPredicatePath] = useState('/payload/')
  const [operator, setOperator] = useState<EventPredicateOperator>('eq')
  const [predicateValue, setPredicateValue] = useState('')
  const [page, setPage] = useState<EventPage | null>(null)
  const [originalQuery, setOriginalQuery] = useState<EventQuery | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const makeQuery = (): EventQuery => {
    const filter: NonNullable<EventQuery['filter']> = {}
    if (eventTypeId.trim()) filter.eventTypeIds = [eventTypeId.trim()]
    if (source.trim()) filter.sources = [source.trim()]
    if (declarationId.trim()) filter.declarationIds = [declarationId.trim()]
    if (correlationId.trim()) filter.correlationIds = [correlationId.trim()]
    if (causationId.trim()) filter.causationIds = [causationId.trim()]
    if (relatedElementId.trim()) filter.relatedElementIds = [relatedElementId.trim()]
    if (payloadFilterSupported && predicatePath.trim() && predicatePath.trim() !== '/payload/') {
      filter.predicates = [{
        path: predicatePath.trim(),
        operator,
        value: operator === 'exists' ? null : parseJsonValue(predicateValue),
      }]
    }
    return {
      ...(Object.keys(filter).length > 0 ? { filter } : {}),
      timeBasis,
      ...(toIso(startTime) ? { startTime: toIso(startTime) } : {}),
      ...(toIso(endTime) ? { endTime: toIso(endTime) } : {}),
      limit: 100,
    }
  }

  const run = useCallback(async (query: EventQuery, append = false) => {
    const client = getClient()
    if (!client) return
    setLoading(true)
    setError(null)
    try {
      const next = await client.queryEvents(query)
      setPage(current => append && current ? { ...next, events: [...current.events, ...next.events] } : next)
      if (!append) setOriginalQuery(query)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  const autoQueryStarted = useRef(false)
  useEffect(() => {
    if (!autoQuery || !initialDeclarationId || autoQueryStarted.current) return
    autoQueryStarted.current = true
    void run({
      filter: { declarationIds: [initialDeclarationId] },
      timeBasis: 'occurredAt',
      limit: 100,
    })
  }, [autoQuery, initialDeclarationId, run])

  return (
    <div className="space-y-4">
      <Card title="Historical query">
        <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={event => { event.preventDefault(); void run(makeQuery()) }}>
          <LabeledInput label="Event type ID"><input className={inputClass} value={eventTypeId} onChange={e => setEventTypeId(e.target.value)} placeholder="All event types" /></LabeledInput>
          <LabeledInput label="Source"><input className={inputClass} value={source} onChange={e => setSource(e.target.value)} placeholder="All sources" /></LabeledInput>
          <LabeledInput label="Declaration ID"><input className={inputClass} value={declarationId} onChange={e => setDeclarationId(e.target.value)} placeholder="All declarations" /></LabeledInput>
          <LabeledInput label="Correlation ID"><input className={inputClass} value={correlationId} onChange={e => setCorrelationId(e.target.value)} placeholder="Any correlation" /></LabeledInput>
          <LabeledInput label="Causation ID"><input className={inputClass} value={causationId} onChange={e => setCausationId(e.target.value)} placeholder="Any causation" /></LabeledInput>
          <LabeledInput label="Related element ID"><input className={inputClass} value={relatedElementId} onChange={e => setRelatedElementId(e.target.value)} placeholder="Any captured context" /></LabeledInput>
          <LabeledInput label="Time basis"><select className={inputClass} value={timeBasis} onChange={e => setTimeBasis(e.target.value as typeof timeBasis)}><option value="occurredAt">Occurred at</option><option value="recordedAt">Recorded at</option></select></LabeledInput>
          <LabeledInput label="Start (inclusive)"><input type="datetime-local" className={inputClass} value={startTime} onChange={e => setStartTime(e.target.value)} /></LabeledInput>
          <LabeledInput label="End (exclusive)"><input type="datetime-local" className={inputClass} value={endTime} onChange={e => setEndTime(e.target.value)} /></LabeledInput>
          <div className="flex items-end"><button className={`${buttonClass} w-full`} disabled={loading}>{loading ? 'Querying…' : 'Query events'}</button></div>
          {payloadFilterSupported && (
            <>
              <LabeledInput label="Payload JSON Pointer"><input className={inputClass} value={predicatePath} onChange={e => setPredicatePath(e.target.value)} placeholder="/payload/temperature" /></LabeledInput>
              <LabeledInput label="Predicate"><select className={inputClass} value={operator} onChange={e => setOperator(e.target.value as EventPredicateOperator)}>{OPERATORS.map(value => <option key={value}>{value}</option>)}</select></LabeledInput>
              <LabeledInput label="Predicate value (JSON)"><input className={inputClass} value={predicateValue} disabled={operator === 'exists'} onChange={e => setPredicateValue(e.target.value)} placeholder="100" /></LabeledInput>
            </>
          )}
        </form>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      {page && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-i3x-text-muted">
              {page.events.length.toLocaleString()} events · coverage <strong className="text-i3x-text">{page.historyCoverage}</strong>
              <span className="ml-2" title="This is a historical snapshot boundary, not a consumption cursor.">Snapshot captured</span>
            </div>
            {page.nextPageCursor && originalQuery && (
              <button className={quietButtonClass} disabled={loading} onClick={() => void run({ ...originalQuery, pageCursor: page.nextPageCursor }, true)}>
                {loading ? 'Loading…' : 'Load next page'}
              </button>
            )}
          </div>
          {page.historyCoverage !== 'complete' && <Notice tone="warning">The server has not established complete coverage for this query. Results are not silently labeled complete.</Notice>}
          <div className="space-y-3">
            {page.events.map(event => <EventOccurrence key={event.eventId} event={event} />)}
            {page.events.length === 0 && <Notice>No events matched this snapshot query.</Notice>}
          </div>
        </>
      )}
    </div>
  )
}
