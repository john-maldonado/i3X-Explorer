import { useMemo, useState } from 'react'
import { getClient } from '../../api/client'
import type { IndustrialEventType, PublishReceipt } from '../../api/events'
import { Card } from '../main/primitives'
import { LabeledInput, Notice, buttonClass, inputClass, toIso } from './eventUi'

function localNow(): string {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
  return date.toISOString().slice(0, 16)
}

export function EventPublish({ eventTypes }: { eventTypes: IndustrialEventType[] }) {
  const concreteTypes = useMemo(() => eventTypes.filter(type => !type.abstract), [eventTypes])
  const [typeKey, setTypeKey] = useState('')
  const [eventId, setEventId] = useState('')
  const [occurredAt, setOccurredAt] = useState(localNow)
  const [source, setSource] = useState('')
  const [declarationId, setDeclarationId] = useState('')
  const [correlationId, setCorrelationId] = useState('')
  const [causationId, setCausationId] = useState('')
  const [relationshipTypeId, setRelationshipTypeId] = useState('')
  const [targetElementId, setTargetElementId] = useState('')
  const [payload, setPayload] = useState('{\n  \n}')
  const [receipt, setReceipt] = useState<PublishReceipt | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [publishing, setPublishing] = useState(false)

  const publish = async () => {
    const client = getClient()
    if (!client) return
    const type = concreteTypes.find(item => `${item.elementId}\u0000${item.version}` === typeKey)
    if (!type) {
      setError('Choose an exact event type version.')
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(payload)
    } catch (caught) {
      setError(`Payload is not valid JSON: ${caught instanceof Error ? caught.message : String(caught)}`)
      return
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setError('Event payload must be a JSON object; arrays, scalars, and null are invalid.')
      return
    }
    if (!eventId.trim() || !source.trim() || !toIso(occurredAt)) {
      setError('Event ID, source, and occurrence time are required.')
      return
    }
    setPublishing(true)
    setError(null)
    setReceipt(null)
    try {
      setReceipt(await client.publishEvent({
        eventId: eventId.trim(),
        eventType: { elementId: type.elementId, version: type.version },
        occurredAt: toIso(occurredAt)!,
        source: source.trim(),
        payload: parsed as Record<string, unknown>,
        ...(declarationId.trim() ? { declarationId: declarationId.trim() } : {}),
        ...(correlationId.trim() ? { correlationId: correlationId.trim() } : {}),
        ...(causationId.trim() ? { causationId: causationId.trim() } : {}),
        ...(relationshipTypeId.trim() && targetElementId.trim() ? {
          references: [{
            relationshipTypeElementId: relationshipTypeId.trim(),
            targetElementId: targetElementId.trim(),
          }],
        } : {}),
      }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div className="space-y-4">
      <Notice>Publication succeeds only after durable acceptance. Reusing an event ID with the identical occurrence returns the original receipt; conflicting reuse is rejected.</Notice>
      <Card title="Publish immutable occurrence">
        <form className="grid gap-3 md:grid-cols-2" onSubmit={event => { event.preventDefault(); void publish() }}>
          <LabeledInput label="Exact event type version">
            <select className={inputClass} value={typeKey} onChange={e => setTypeKey(e.target.value)}>
              <option value="">Choose a type and version</option>
              {concreteTypes.map(type => <option key={`${type.elementId}\u0000${type.version}`} value={`${type.elementId}\u0000${type.version}`}>{type.displayName} · {type.version}</option>)}
            </select>
          </LabeledInput>
          <LabeledInput label="Event ID"><input className={inputClass} value={eventId} onChange={e => setEventId(e.target.value)} placeholder="line-1:batch:42" /></LabeledInput>
          <LabeledInput label="Occurred at"><input type="datetime-local" className={inputClass} value={occurredAt} onChange={e => setOccurredAt(e.target.value)} /></LabeledInput>
          <LabeledInput label="Source"><input className={inputClass} value={source} onChange={e => setSource(e.target.value)} placeholder="line-1" /></LabeledInput>
          <LabeledInput label="Declaration ID (optional)"><input className={inputClass} value={declarationId} onChange={e => setDeclarationId(e.target.value)} /></LabeledInput>
          <LabeledInput label="Correlation ID (optional)"><input className={inputClass} value={correlationId} onChange={e => setCorrelationId(e.target.value)} /></LabeledInput>
          <LabeledInput label="Causation ID (optional)"><input className={inputClass} value={causationId} onChange={e => setCausationId(e.target.value)} /></LabeledInput>
          <LabeledInput label="Reference relationship type (optional)"><input className={inputClass} value={relationshipTypeId} onChange={e => setRelationshipTypeId(e.target.value)} placeholder="RaisedBy" /></LabeledInput>
          <LabeledInput label="Reference target element (optional)"><input className={inputClass} value={targetElementId} onChange={e => setTargetElementId(e.target.value)} placeholder="press-1" /></LabeledInput>
          <LabeledInput label="Payload · JSON object">
            <textarea className={`${inputClass} min-h-32 font-mono`} value={payload} onChange={e => setPayload(e.target.value)} spellCheck={false} />
          </LabeledInput>
          <div className="md:col-span-2"><button className={buttonClass} disabled={publishing}>{publishing ? 'Publishing…' : 'Publish event'}</button></div>
        </form>
      </Card>
      {error && <Notice tone="error">{error}</Notice>}
      {receipt && <Notice tone="success">{receipt.duplicate ? 'Identical retry accepted.' : 'Durably accepted.'} Event <span className="font-mono">{receipt.eventId}</span> was recorded at {receipt.recordedAt}.</Notice>}
    </div>
  )
}
