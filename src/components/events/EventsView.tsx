import { useCallback, useEffect, useMemo, useState } from 'react'
import { getClient } from '../../api/client'
import type { EventCapabilities, EventDeclaration, IndustrialEventType } from '../../api/events'
import { useExplorerStore } from '../../stores/explorer'
import { Spinner } from '../common/Spinner'
import { SegmentedControl } from '../main/primitives'
import { EventCatalog } from './EventCatalog'
import { EventHistory } from './EventHistory'
import { EventPublish } from './EventPublish'
import { EventSubscriptions } from './EventSubscriptions'
import { Notice, quietButtonClass } from './eventUi'
import { useEventTransport } from './EventTransport'

type EventTab = 'catalog' | 'history' | 'subscriptions' | 'publish'

export function EventsView() {
  const closePage = useExplorerStore(state => state.closePage)
  const transport = useEventTransport()
  const client = getClient()
  const capabilities = client?.getCapabilities()?.events as EventCapabilities | undefined
  const [tab, setTab] = useState<EventTab>('catalog')
  const [eventTypes, setEventTypes] = useState<IndustrialEventType[]>([])
  const [declarations, setDeclarations] = useState<EventDeclaration[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refreshCatalog = useCallback(async () => {
    const active = getClient()
    if (!active || !capabilities) return
    setLoading(true)
    setError(null)
    try {
      const [types, declarationList] = await Promise.all([
        active.getEventTypes(),
        capabilities.declarations ? active.getEventDeclarations() : Promise.resolve([]),
      ])
      setEventTypes(types)
      setDeclarations(declarationList)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
    }
  }, [capabilities])

  useEffect(() => {
    void refreshCatalog()
    void transport.refresh().catch(caught => setError(caught instanceof Error ? caught.message : String(caught)))
  }, [refreshCatalog, transport])

  const tabs = useMemo(() => [
    { value: 'catalog' as const, label: 'Catalog' },
    { value: 'history' as const, label: 'History' },
    { value: 'subscriptions' as const, label: 'Subscriptions' },
    ...(capabilities?.publish ? [{ value: 'publish' as const, label: 'Publish' }] : []),
  ], [capabilities?.publish])

  if (!capabilities) {
    return (
      <main className="flex-1 overflow-auto p-5">
        <div className="mx-auto max-w-3xl space-y-4">
          <Notice>This server does not advertise the Industrial Events extension.</Notice>
          <button className={quietButtonClass} onClick={closePage}>Back</button>
        </div>
      </main>
    )
  }

  return (
    <main className="flex-1 overflow-hidden bg-i3x-bg">
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-i3x-border bg-i3x-surface px-5 py-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold text-i3x-text">Industrial Events</h1>
              <span className="rounded-full border border-i3x-border px-2 py-0.5 font-mono text-[11px] text-i3x-text-muted">v{capabilities.version}</span>
            </div>
            <p className="mt-0.5 text-xs text-i3x-text-muted">Immutable occurrences, historical snapshots, and reliable independent registrations</p>
          </div>
          <div className="flex items-center gap-2">
            <SegmentedControl value={tab} options={tabs} onChange={setTab} label="Industrial Events view" />
            <button className={quietButtonClass} onClick={closePage}>Close</button>
          </div>
        </header>
        <div className="flex-1 overflow-auto p-5">
          <div className="mx-auto max-w-7xl">
            {loading && eventTypes.length === 0 ? (
              <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-i3x-text-muted"><Spinner size={18} />Loading the event catalog…</div>
            ) : tab === 'catalog' ? (
              <EventCatalog eventTypes={eventTypes} declarations={declarations} declarationsSupported={capabilities.declarations} loading={loading} error={error} onRefresh={() => void refreshCatalog()} />
            ) : tab === 'history' ? (
              <EventHistory payloadFilterSupported={capabilities.payloadFilter} />
            ) : tab === 'subscriptions' ? (
              <EventSubscriptions capabilities={capabilities} eventTypes={eventTypes} />
            ) : (
              <EventPublish eventTypes={eventTypes} />
            )}
          </div>
        </div>
      </div>
    </main>
  )
}
