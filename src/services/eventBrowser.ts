import { getClient, type I3XClient } from '../api/client'
import { useEventsStore } from '../stores/events'

/**
 * Refresh the capability-gated event catalog and first historical snapshot
 * used by the sidebar. Catalog and history settle independently: a retained
 * history failure must not hide otherwise valid type/declaration discovery.
 */
export async function refreshEventBrowser(client: I3XClient, force = false): Promise<void> {
  const capabilities = client.getCapabilities()?.events
  if (!capabilities) return

  const current = useEventsStore.getState()
  if (!force && current.catalogLoaded && current.occurrencesLoaded) return

  current.setBrowserLoading(true)
  current.setBrowserError(null)
  const [catalog, history] = await Promise.allSettled([
    Promise.all([
      client.getEventTypes(),
      capabilities.declarations ? client.getEventDeclarations() : Promise.resolve([]),
    ]),
    client.queryEvents({ timeBasis: 'recordedAt', limit: 100 }),
  ])

  // Ignore a response from a client that was disconnected or replaced while
  // these independent requests were in flight.
  if (getClient() !== client) return

  const errors: string[] = []
  const store = useEventsStore.getState()
  if (catalog.status === 'fulfilled') store.setEventCatalog(catalog.value[0], catalog.value[1])
  else errors.push(`catalog: ${catalog.reason instanceof Error ? catalog.reason.message : String(catalog.reason)}`)

  if (history.status === 'fulfilled') store.setEventOccurrences(history.value)
  else errors.push(`history: ${history.reason instanceof Error ? history.reason.message : String(history.reason)}`)

  store.setBrowserError(errors.length > 0 ? errors.join(' · ') : null)
  store.setBrowserLoading(false)
}
