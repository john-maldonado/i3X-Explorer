import type { ReactNode } from 'react'
import type { IndustrialEvent } from '../../api/events'
import { JsonViewer } from '../details/JsonViewer'

export const inputClass = 'w-full rounded-lg border border-i3x-border bg-i3x-bg px-3 py-2 text-sm text-i3x-text outline-none focus:border-i3x-primary'
export const buttonClass = 'rounded-lg bg-i3x-primary px-3 py-2 text-sm font-medium text-white hover:bg-i3x-primary/80 disabled:cursor-not-allowed disabled:opacity-40 transition-colors'
export const quietButtonClass = 'rounded-lg border border-i3x-border bg-i3x-bg px-3 py-2 text-sm text-i3x-text hover:border-i3x-primary disabled:cursor-not-allowed disabled:opacity-40 transition-colors'

export function LabeledInput({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[11.5px] text-i3x-text-muted">{label}</span>
      {children}
    </label>
  )
}

export function Notice({ tone = 'neutral', children }: { tone?: 'neutral' | 'error' | 'warning' | 'success'; children: ReactNode }) {
  const colors = {
    neutral: 'border-i3x-border bg-i3x-bg text-i3x-text-muted',
    error: 'border-i3x-error/40 bg-i3x-error/10 text-i3x-error',
    warning: 'border-i3x-warning/40 bg-i3x-warning/10 text-i3x-text',
    success: 'border-i3x-success/40 bg-i3x-success/10 text-i3x-text',
  }
  return <div className={`rounded-lg border px-3 py-2 text-sm ${colors[tone]}`}>{children}</div>
}

export function EventOccurrence({ event, action }: { event: IndustrialEvent; action?: ReactNode }) {
  return (
    <article className="rounded-xl border border-i3x-border bg-i3x-surface p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm font-medium text-i3x-text" title={event.eventId}>{event.eventId}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-i3x-text-muted">
            <span>{event.eventType.elementId} · {event.eventType.version}</span>
            <span>Source: {event.source}</span>
            <span>Occurred: {event.occurredAt}</span>
            <span>Recorded: {event.recordedAt}</span>
          </div>
        </div>
        {action}
      </div>
      {(event.declarationId || event.correlationId || event.causationId) && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-i3x-text-muted">
          {event.declarationId && <span>Declaration: {event.declarationId}</span>}
          {event.correlationId && <span>Correlation: {event.correlationId}</span>}
          {event.causationId && <span>Causation: {event.causationId}</span>}
        </div>
      )}
      <details className="group mt-2">
        <summary className="cursor-pointer text-xs text-i3x-primary">Payload</summary>
        <div className="mt-2 overflow-hidden rounded-lg border border-i3x-border bg-i3x-bg">
          <JsonViewer data={event.payload} />
        </div>
      </details>
    </article>
  )
}

export function parseJsonValue(text: string): unknown {
  if (!text.trim()) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export function toIso(local: string): string | undefined {
  if (!local) return undefined
  const date = new Date(local)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}
