import { useExplorerStore } from '../../stores/explorer'
import { NamespaceDetail } from '../details/NamespaceDetail'
import { ObjectTypeDetail } from '../details/ObjectTypeDetail'
import { DiffView } from '../diff/DiffView'
import { HomeView } from '../main/HomeView'
import { ObjectDetailView } from '../main/ObjectDetailView'
import { SimpleDetailView } from '../main/SimpleDetailView'
import type { Namespace, ObjectType, ObjectInstance, RelationshipType } from '../../api/types'
import { RelationshipTypeDetail } from '../details/RelationshipTypeDetail'
import { PerfProfiler } from '../../diagnostics/PerfProfiler'
import { EventsView } from '../events/EventsView'
import type { EventDeclaration, IndustrialEvent, IndustrialEventType } from '../../api/events'
import { EventDeclarationTreeDetail, EventOccurrenceTreeDetail, EventTypeTreeDetail } from '../events/EventTreeDetails'

/**
 * The main content panel. Top-level states, read straight off the current
 * navigation stop (`stores/explorer.ts`, one entry = item + tab + page + Home tab):
 *
 *   page 'diff'      → snapshot diff
 *   nothing selected → Home shell (Overview · Model · Model insights)
 *   object selected  → tabbed element detail
 *   relationship type selected → simple element detail
 *
 * Navigating anywhere pushes a stop with no page, which is what leaves the
 * diff. Namespace and object-type selections reuse the same header frame
 * without tabs. The panel never imports the tree; both sides share `selectItem`.
 */
export function MainPanel() {
  const selectedItem = useExplorerStore(state => state.selectedItem)
  const page = useExplorerStore(state => state.activePage)

  if (page === 'diff') {
    return (
      <PerfProfiler id="Diff">
        <DiffView />
      </PerfProfiler>
    )
  }

  if (page === 'events') {
    return (
      <PerfProfiler id="Industrial Events">
        <EventsView />
      </PerfProfiler>
    )
  }

  if (!selectedItem) {
    return (
      <PerfProfiler id="Home">
        <HomeView />
      </PerfProfiler>
    )
  }

  if (selectedItem.type === 'object') {
    const object = selectedItem.data as ObjectInstance
    // Re-key on the element so per-element view state (active tab, loaded value,
    // history range) starts fresh instead of bleeding across selections.
    return (
      <PerfProfiler id="Object detail">
        <ObjectDetailView key={object.elementId} object={object} />
      </PerfProfiler>
    )
  }

  if (selectedItem.type === 'namespace') {
    const namespace = selectedItem.data as Namespace
    return (
      <SimpleDetailView label={namespace.displayName} kind="Namespace">
        <NamespaceDetail namespace={namespace} />
      </SimpleDetailView>
    )
  }

  if (selectedItem.type === 'objectType') {
    const objectType = selectedItem.data as ObjectType
    return (
      <SimpleDetailView label={objectType.displayName} kind="Object Type">
        <ObjectTypeDetail objectType={objectType} />
      </SimpleDetailView>
    )
  }

  if (selectedItem.type === 'relationshipType') {
    const relationshipType = selectedItem.data as RelationshipType
    return (
      <SimpleDetailView label={relationshipType.displayName} kind="Relationship Type">
        <RelationshipTypeDetail relationshipType={relationshipType} />
      </SimpleDetailView>
    )
  }

  if (selectedItem.type === 'eventType') {
    const eventType = selectedItem.data as IndustrialEventType
    return (
      <SimpleDetailView label={eventType.displayName} kind={`Event Type · ${eventType.version}`}>
        <EventTypeTreeDetail eventType={eventType} />
      </SimpleDetailView>
    )
  }

  if (selectedItem.type === 'eventDeclaration') {
    const declaration = selectedItem.data as EventDeclaration
    return (
      <SimpleDetailView label={declaration.displayName} kind="Event Declaration">
        <EventDeclarationTreeDetail declaration={declaration} />
      </SimpleDetailView>
    )
  }

  if (selectedItem.type === 'eventOccurrence') {
    const event = selectedItem.data as IndustrialEvent
    return (
      <SimpleDetailView label={event.eventId} kind="Immutable Event Occurrence">
        <EventOccurrenceTreeDetail event={event} />
      </SimpleDetailView>
    )
  }

  return <HomeView />
}
