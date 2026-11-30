import type { EventDeclaration, IndustrialEvent, IndustrialEventType } from '../../api/events'
import { useExplorerStore } from '../../stores/explorer'
import { type EventWorkspaceTab, useEventsStore } from '../../stores/events'
import { JsonViewer } from '../details/JsonViewer'
import { Card } from '../main/primitives'
import { EventOccurrence, Notice, quietButtonClass } from './eventUi'

function OpenWorkspaceButton({
  tab = 'catalog',
  declarationId,
  children = 'Open Events workspace',
}: {
  tab?: EventWorkspaceTab
  declarationId?: string
  children?: string
}) {
  const openPage = useExplorerStore(state => state.openPage)
  const requestWorkspace = useEventsStore(state => state.requestWorkspace)
  return (
    <button
      className={quietButtonClass}
      onClick={() => {
        requestWorkspace(tab, declarationId)
        openPage('events')
      }}
    >
      {children}
    </button>
  )
}

function Definition({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-i3x-text-muted">{label}</dt>
      <dd className="mt-1 break-all font-mono text-sm text-i3x-text">{value}</dd>
    </div>
  )
}

export function EventTypeTreeDetail({ eventType }: { eventType: IndustrialEventType }) {
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><OpenWorkspaceButton /></div>
      <Card title="Versioned event type">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Definition label="Element ID" value={eventType.elementId} />
          <Definition label="Exact version" value={eventType.version} />
          <Definition label="Namespace" value={eventType.namespaceUri} />
          <Definition label="Source type" value={eventType.sourceTypeId} />
          {eventType.baseType && <Definition label="Base type" value={`${eventType.baseType.elementId} · ${eventType.baseType.version}`} />}
          <Definition label="Abstract" value={eventType.abstract ? 'yes' : 'no'} />
        </dl>
      </Card>
      <Card title="Immutable occurrence payload schema">
        <div className="overflow-hidden rounded-lg border border-i3x-border"><JsonViewer data={eventType.schema} /></div>
      </Card>
    </div>
  )
}

export function EventDeclarationTreeDetail({ declaration }: { declaration: EventDeclaration }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <OpenWorkspaceButton tab="history" declarationId={declaration.elementId}>Query history</OpenWorkspaceButton>
        <OpenWorkspaceButton tab="subscriptions" declarationId={declaration.elementId}>Subscribe</OpenWorkspaceButton>
        <OpenWorkspaceButton />
      </div>
      <Card title="Event declaration">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Definition label="Declaration ID" value={declaration.elementId} />
          <Definition label="Status" value={declaration.status} />
          <Definition label="Event type" value={declaration.eventTypeId} />
          <Definition label="Supported versions" value={declaration.supportedVersions.join(', ')} />
          {declaration.inheritedFrom && <Definition label="Inherited from" value={declaration.inheritedFrom} />}
          {declaration.instanceElementId && <Definition label="Instance" value={declaration.instanceElementId} />}
          {declaration.templateForTypeElementId && <Definition label="Template for" value={declaration.templateForTypeElementId} />}
        </dl>
        {declaration.references && declaration.references.length > 0 && (
          <div className="mt-4">
            <div className="text-[11px] uppercase tracking-wide text-i3x-text-muted">Contextual relationships</div>
            <ul className="mt-2 space-y-1 font-mono text-sm text-i3x-text">
              {declaration.references.map(reference => (
                <li key={`${reference.relationshipTypeElementId}\u0000${reference.targetElementId}`}>
                  {reference.relationshipTypeElementId} → {reference.targetElementId}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  )
}

export function EventOccurrenceTreeDetail({ event }: { event: IndustrialEvent }) {
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><OpenWorkspaceButton /></div>
      <Notice>This occurrence is immutable and identifies its exact event schema version.</Notice>
      <EventOccurrence event={event} />
      {event.references && event.references.length > 0 && (
        <Card title="Captured contextual relationships">
          <ul className="space-y-1 font-mono text-sm text-i3x-text">
            {event.references.map(reference => (
              <li key={`${reference.relationshipTypeElementId}\u0000${reference.targetElementId}`}>
                {reference.relationshipTypeElementId} → {reference.targetElementId}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
