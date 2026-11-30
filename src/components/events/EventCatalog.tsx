import type { EventDeclaration, IndustrialEventType } from '../../api/events'
import { Card } from '../main/primitives'
import { JsonViewer } from '../details/JsonViewer'
import { Notice, quietButtonClass } from './eventUi'

export function EventCatalog({
  eventTypes,
  declarations,
  declarationsSupported,
  loading,
  error,
  onRefresh,
}: {
  eventTypes: IndustrialEventType[]
  declarations: EventDeclaration[]
  declarationsSupported: boolean
  loading: boolean
  error: string | null
  onRefresh: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-i3x-text-muted">
          Event types are versioned catalog siblings of object types. Declarations keep a stable identity across those versions.
        </p>
        <button className={quietButtonClass} onClick={onRefresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}

      <Card title={`Event types · ${eventTypes.length}`}>
        {eventTypes.length === 0 && !loading ? (
          <p className="text-sm text-i3x-text-muted">No accessible event types were returned.</p>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {eventTypes.map(type => (
              <article key={`${type.elementId}\u0000${type.version}`} className="rounded-lg border border-i3x-border bg-i3x-bg p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-medium text-i3x-text" title={type.displayName}>{type.displayName}</h3>
                    <div className="mt-1 break-all font-mono text-xs text-i3x-text-muted">{type.elementId}</div>
                  </div>
                  <span className="shrink-0 rounded-full border border-i3x-border px-2 py-0.5 font-mono text-xs text-i3x-text">{type.version}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-i3x-text-muted">
                  <span>{type.namespaceUri}</span>
                  {type.abstract && <span>Abstract</span>}
                  {type.baseType && <span>Base: {type.baseType.elementId} · {type.baseType.version}</span>}
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-i3x-primary">Schema</summary>
                  <div className="mt-2 overflow-hidden rounded-lg border border-i3x-border"><JsonViewer data={type.schema} /></div>
                </details>
              </article>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Declarations · ${declarations.length}`}>
        {!declarationsSupported ? (
          <Notice>This server does not advertise declaration discovery.</Notice>
        ) : declarations.length === 0 && !loading ? (
          <p className="text-sm text-i3x-text-muted">No accessible event declarations were returned.</p>
        ) : (
          <div className="divide-y divide-i3x-border rounded-lg border border-i3x-border bg-i3x-bg">
            {declarations.map(declaration => (
              <article key={declaration.elementId} className="p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium text-i3x-text">{declaration.displayName}</h3>
                    <div className="font-mono text-xs text-i3x-text-muted">{declaration.elementId}</div>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${declaration.status === 'active' ? 'bg-i3x-success/15 text-i3x-success' : 'bg-i3x-border text-i3x-text-muted'}`}>
                    {declaration.status}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-i3x-text-muted">
                  <span>Type: {declaration.eventTypeId}</span>
                  <span>Versions: {declaration.supportedVersions.join(', ')}</span>
                  {declaration.templateForTypeElementId && <span>Template for: {declaration.templateForTypeElementId}</span>}
                  {declaration.inheritedFrom && <span>Inherited from: {declaration.inheritedFrom}</span>}
                  {declaration.instanceElementId && <span>Instance: {declaration.instanceElementId}</span>}
                </div>
                {declaration.references && declaration.references.length > 0 && (
                  <div className="mt-2 text-xs text-i3x-text-muted">
                    {declaration.references.map(reference => `${reference.relationshipTypeElementId} → ${reference.targetElementId}`).join(' · ')}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
