import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { getClient } from '../../api/client'
import type { EventCapabilities, EventFilter, EventRegistrationSpec, IndustrialEventType } from '../../api/events'
import { eventRegistrationKey, useEventsStore } from '../../stores/events'
import { Card } from '../main/primitives'
import { EventOccurrence, LabeledInput, Notice, buttonClass, inputClass, quietButtonClass, toIso } from './eventUi'
import { useEventTransport } from './EventTransport'

export function EventSubscriptions({
  capabilities,
  eventTypes,
  initialDeclarationId = '',
}: {
  capabilities: EventCapabilities
  eventTypes: IndustrialEventType[]
  initialDeclarationId?: string
}) {
  const { subscriptions, streaming, deliveries, checkpoints, retentionGaps, errors } = useEventsStore(useShallow(state => ({
    subscriptions: state.subscriptions,
    streaming: state.streaming,
    deliveries: state.deliveries,
    checkpoints: state.checkpoints,
    retentionGaps: state.retentionGaps,
    errors: state.errors,
  })))
  const transport = useEventTransport()
  const [displayName, setDisplayName] = useState('')
  const [targetSubscriptionId, setTargetSubscriptionId] = useState('')
  const [registrationId, setRegistrationId] = useState('events')
  const [eventTypeId, setEventTypeId] = useState('')
  const [declarationId, setDeclarationId] = useState(initialDeclarationId)
  const [source, setSource] = useState('')
  const [mode, setMode] = useState<'live' | 'replay' | 'resume'>('live')
  const [recordedFrom, setRecordedFrom] = useState('')
  const [resumeCursor, setResumeCursor] = useState('')
  const [onHistoryGap, setOnHistoryGap] = useState<'reject' | 'earliestAvailable'>('reject')
  const [busy, setBusy] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const create = async () => {
    const client = getClient()
    if (!client) return
    if (!registrationId.trim()) {
      setFormError('Registration ID is required.')
      return
    }
    const filter: EventFilter = {}
    if (eventTypeId) filter.eventTypeIds = [eventTypeId]
    if (declarationId.trim()) filter.declarationIds = [declarationId.trim()]
    if (source.trim()) filter.sources = [source.trim()]
    let start: EventRegistrationSpec['start']
    if (mode === 'live') start = { mode: 'live' }
    else if (mode === 'replay') {
      const instant = toIso(recordedFrom)
      if (!instant) {
        setFormError('Replay requires a valid recorded-from time.')
        return
      }
      start = { mode: 'replay', recordedFrom: instant, onHistoryGap }
    } else {
      if (!resumeCursor.trim()) {
        setFormError('Resume requires an opaque consumption cursor.')
        return
      }
      start = { mode: 'resume', cursor: resumeCursor.trim(), onHistoryGap }
    }
    setBusy('create')
    setFormError(null)
    try {
      const spec: EventRegistrationSpec = {
        registrationId: registrationId.trim(),
        filter,
        start,
      }
      if (targetSubscriptionId) {
        await transport.register(targetSubscriptionId, spec)
      } else {
        const created = await client.createEventSubscription([spec], displayName.trim() || undefined)
        await transport.refresh()
        if (capabilities.stream) transport.startStream(created.subscriptionId)
      }
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const action = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    setFormError(null)
    try {
      await work()
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <Notice>Each registration owns an immutable filter, cursor, and acknowledgment state. Delivery is at least once; nothing below acknowledges an event until you press an acknowledgment button.</Notice>
      <Card title="Create subscription or add an independent registration">
        <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={event => { event.preventDefault(); void create() }}>
          <LabeledInput label="Registration destination">
            <select className={inputClass} value={targetSubscriptionId} onChange={e => setTargetSubscriptionId(e.target.value)}>
              <option value="">New subscription</option>
              {subscriptions.map(item => <option key={item.subscriptionId} value={item.subscriptionId}>{item.displayName || item.subscriptionId}</option>)}
            </select>
          </LabeledInput>
          <LabeledInput label="Display name (new subscription only)"><input className={inputClass} value={displayName} disabled={targetSubscriptionId !== ''} onChange={e => setDisplayName(e.target.value)} /></LabeledInput>
          <LabeledInput label="Registration ID"><input className={inputClass} value={registrationId} onChange={e => setRegistrationId(e.target.value)} /></LabeledInput>
          <LabeledInput label="Event type filter">
            <select className={inputClass} value={eventTypeId} onChange={e => setEventTypeId(e.target.value)}>
              <option value="">All event types</option>
              {[...new Map(eventTypes.map(type => [type.elementId, type.displayName])).entries()].map(([id, name]) => <option key={id} value={id}>{name} · {id}</option>)}
            </select>
          </LabeledInput>
          <LabeledInput label="Declaration ID filter"><input className={inputClass} value={declarationId} onChange={e => setDeclarationId(e.target.value)} placeholder="All declarations" /></LabeledInput>
          <LabeledInput label="Source filter"><input className={inputClass} value={source} onChange={e => setSource(e.target.value)} placeholder="All sources" /></LabeledInput>
          <LabeledInput label="Starting mode">
            <select className={inputClass} value={mode} onChange={e => setMode(e.target.value as typeof mode)}>
              <option value="live">Live</option>
              {capabilities.replay && <option value="replay">Replay</option>}
              {capabilities.resume && <option value="resume">Resume</option>}
            </select>
          </LabeledInput>
          {mode === 'replay' && <LabeledInput label="Recorded from"><input type="datetime-local" className={inputClass} value={recordedFrom} onChange={e => setRecordedFrom(e.target.value)} /></LabeledInput>}
          {mode === 'resume' && <LabeledInput label="Consumption cursor"><input className={inputClass} value={resumeCursor} onChange={e => setResumeCursor(e.target.value)} placeholder="Opaque cursor" /></LabeledInput>}
          {mode !== 'live' && <LabeledInput label="If history is unavailable"><select className={inputClass} value={onHistoryGap} onChange={e => setOnHistoryGap(e.target.value as typeof onHistoryGap)}><option value="reject">Reject</option><option value="earliestAvailable">Accept earliest available</option></select></LabeledInput>}
          <div className="flex items-end"><button className={`${buttonClass} w-full`} disabled={busy !== null}>{busy === 'create' ? 'Saving…' : targetSubscriptionId ? 'Add registration' : 'Create subscription'}</button></div>
        </form>
      </Card>
      {formError && <Notice tone="error">{formError}</Notice>}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-i3x-text">Subscriptions · {subscriptions.length}</h2>
        <button className={quietButtonClass} onClick={() => void action('refresh', transport.refresh)} disabled={busy !== null}>{busy === 'refresh' ? 'Refreshing…' : 'Refresh'}</button>
      </div>

      {subscriptions.length === 0 ? <Notice>No event subscriptions belong to this client identity.</Notice> : subscriptions.map(subscription => (
        <Card
          key={subscription.subscriptionId}
          title={subscription.displayName || subscription.subscriptionId}
          actions={(
            <>
              {capabilities.stream && (streaming.has(subscription.subscriptionId) ? (
                <button className={quietButtonClass} onClick={() => transport.stopStream(subscription.subscriptionId)}>Stop stream</button>
              ) : (
                <button className={quietButtonClass} disabled={busy === `sync:${subscription.subscriptionId}`} onClick={() => transport.startStream(subscription.subscriptionId)}>Start stream</button>
              ))}
              <button
                className={quietButtonClass}
                disabled={streaming.has(subscription.subscriptionId) || busy === `sync:${subscription.subscriptionId}`}
                title={streaming.has(subscription.subscriptionId) ? 'Stop the stream to sync this subscription' : undefined}
                onClick={() => void action(`sync:${subscription.subscriptionId}`, () => transport.sync(subscription.subscriptionId))}
              >Sync</button>
              <button className={`${quietButtonClass} text-i3x-error`} onClick={() => void action(`delete:${subscription.subscriptionId}`, () => transport.deleteSubscription(subscription.subscriptionId))}>Delete</button>
            </>
          )}
        >
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-i3x-text-muted">
            <span>{subscription.subscriptionId}</span>
            {subscription.expiresAt && <span>Expires: {subscription.expiresAt}</span>}
            <span>{streaming.has(subscription.subscriptionId) ? 'Stream active' : 'Stream stopped'}</span>
          </div>
          {errors.get(subscription.subscriptionId) && <div className="mb-3"><Notice tone="error">{errors.get(subscription.subscriptionId)}</Notice></div>}
          <div className="space-y-4">
            {subscription.registrations.map(registration => {
              const key = eventRegistrationKey(subscription.subscriptionId, registration.registrationId)
              const queued = deliveries.get(key) ?? []
              const checkpoint = checkpoints.get(key)
              const gap = retentionGaps.get(key)
              return (
                <section key={registration.registrationId} className="rounded-lg border border-i3x-border bg-i3x-bg p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-mono text-sm font-medium text-i3x-text">{registration.registrationId}</h3>
                      <div className="mt-1 text-xs text-i3x-text-muted">{queued.length} unacknowledged deliveries · history gap {registration.historyGapAccepted ? 'accepted' : 'not accepted'}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {checkpoint && (
                        <button className={quietButtonClass} onClick={() => void action(`ack:${key}`, () => transport.acknowledge(subscription.subscriptionId, { registrationId: registration.registrationId, cursor: checkpoint.cursor }))}>
                          Acknowledge checkpoint
                        </button>
                      )}
                      <button className={`${quietButtonClass} text-i3x-error`} onClick={() => void action(`unregister:${key}`, () => transport.unregister(subscription.subscriptionId, registration.registrationId))}>
                        Unregister
                      </button>
                    </div>
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-i3x-primary">Immutable filter and cursor state</summary>
                    <pre className="mt-2 overflow-auto rounded-lg border border-i3x-border bg-i3x-surface p-2 text-xs text-i3x-text">{JSON.stringify({ filter: registration.filter, startCursor: registration.startCursor, acknowledgedCursor: registration.acknowledgedCursor }, null, 2)}</pre>
                  </details>
                  {gap && <div className="mt-3"><Notice tone="error">{gap.error.responseDetail.code}: {gap.error.responseDetail.detail}</Notice></div>}
                  <div className="mt-3 space-y-3">
                    {queued.map((delivery, index) => (
                      <EventOccurrence
                        key={`${delivery.cursor}\u0000${index}`}
                        event={delivery.event}
                        action={<button className={quietButtonClass} onClick={() => void action(`ack:${key}:${index}`, () => transport.acknowledge(subscription.subscriptionId, { registrationId: registration.registrationId, cursor: delivery.cursor }))}>Acknowledge through event</button>}
                      />
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        </Card>
      ))}
    </div>
  )
}
