import { getClient, type I3XClient } from '../api/client'
import { useEventsStore } from '../stores/events'

const objectDeclarationRequests = new WeakMap<I3XClient, Map<string, Promise<void>>>()
const typeTemplateRequests = new WeakMap<I3XClient, Map<string, Promise<void>>>()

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

/**
 * Discover the declarations mounted directly at specific object instances.
 * This intentionally uses the server's relatedElementId selector rather than
 * deriving mounts from the global catalog: hierarchy browsing must remain
 * object-centric and authorization-correct for each exposed association.
 */
export async function refreshObjectDeclarations(
  client: I3XClient,
  objectElementIds: Iterable<string>,
  force = false,
): Promise<void> {
  if (!client.getCapabilities()?.events?.declarations) return

  let requests = objectDeclarationRequests.get(client)
  if (!requests) {
    requests = new Map()
    objectDeclarationRequests.set(client, requests)
  }

  const state = useEventsStore.getState()
  const ids = [...new Set(objectElementIds)].filter(id => force || (
    !state.declarationsByObject.has(id) &&
    !state.declarationErrorsByObject.has(id)
  ))

  await Promise.all(ids.map(objectElementId => {
    const pending = requests!.get(objectElementId)
    if (pending) return pending

    const request = client.getEventDeclarations({ relatedElementId: objectElementId })
      .then(declarations => {
        if (getClient() === client) {
          useEventsStore.getState().setObjectDeclarations(objectElementId, declarations)
        }
      })
      .catch(caught => {
        if (getClient() === client) {
          const message = caught instanceof Error ? caught.message : String(caught)
          useEventsStore.getState().setObjectDeclarationError(objectElementId, message)
        }
      })
      .finally(() => requests!.delete(objectElementId))
    requests!.set(objectElementId, request)
    return request
  }))
}

/** Discover declaration templates defined directly for object types. */
export async function refreshTypeDeclarationTemplates(
  client: I3XClient,
  typeElementIds: Iterable<string>,
  force = false,
): Promise<void> {
  if (!client.getCapabilities()?.events?.declarations) return

  let requests = typeTemplateRequests.get(client)
  if (!requests) {
    requests = new Map()
    typeTemplateRequests.set(client, requests)
  }

  const state = useEventsStore.getState()
  const ids = [...new Set(typeElementIds)].filter(id => force || (
    !state.declarationTemplatesByType.has(id) &&
    !state.declarationTemplateErrorsByType.has(id)
  ))

  await Promise.all(ids.map(typeElementId => {
    const pending = requests!.get(typeElementId)
    if (pending) return pending
    const request = client.getEventDeclarations({ templateForTypeElementId: typeElementId })
      .then(declarations => {
        if (getClient() === client) {
          useEventsStore.getState().setTypeDeclarationTemplates(typeElementId, declarations)
        }
      })
      .catch(caught => {
        if (getClient() === client) {
          const message = caught instanceof Error ? caught.message : String(caught)
          useEventsStore.getState().setTypeDeclarationTemplateError(typeElementId, message)
        }
      })
      .finally(() => requests!.delete(typeElementId))
    requests!.set(typeElementId, request)
    return request
  }))
}
