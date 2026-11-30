# Industrial Events Explorer extension

This feature branch adds the unofficial i3X Industrial Events extension v0.4 to
the official i3X Explorer without changing its i3X 1.0 object browsing or value
subscription behavior.

## Development checklist

- [x] Fork `ace-technologies-inc/i3X-Explorer` and preserve it as `upstream`.
- [x] Establish and push `feature/industrial-events`.
- [x] Baseline type checking, lint, 743 upstream tests, and the Vite/Electron build.
- [x] Add exact v0.4 TypeScript contract models and capability detection.
- [x] Implement catalog, immutable occurrence, historical query, and publication APIs.
- [x] Enforce JSON-object payloads before publication.
- [x] Preserve machine-readable extension error codes.
- [x] Implement durable subscription and independent registration lifecycle APIs.
- [x] Implement live, replay, resume, sync, and explicit cumulative ACK.
- [x] Implement named SSE delivery, checkpoint, and retention-gap frames.
- [x] Ignore SSE IDs and reconnect from server-held acknowledged progress.
- [x] Keep at-least-once duplicates visible until explicit acknowledgment.
- [x] Add a capability-gated Events workspace for catalog, history, subscriptions, and publication.
- [x] Add Event Types, Declarations, and immutable Occurrences to the native sidebar tree.
- [x] Preserve omitted versus explicit empty selectors at the API boundary.
- [x] Run the opt-in PostgreSQL live integration test.
- [x] Exercise the complete workspace visually against the demo server.
- [x] Run all CI gates after live validation.
- [x] Push the implementation branch.

## UI and reliability behavior

The Events button appears only when `GET /info` advertises
`capabilities.events`. Optional controls follow the individual flags: declaration
discovery, publication, payload predicates, replay, resume, and SSE streaming are
not presented as implemented when the server reports them unavailable.

The same capability adds an Events branch to the virtualized sidebar tree. Its
catalog definitions and first historical snapshot are fetched independently, so
a history failure does not hide usable event types or declarations. Selecting a
type, declaration, or occurrence creates a normal Back/Forward navigation stop
and opens its detail pane; the full Events workspace remains one click away.

Historical queries expose occurrence and recorded time bases, half-open bounds,
structured selectors and payload predicates, pagination, the snapshot boundary,
and the server's coverage assessment. Snapshot tokens are never offered as
subscription cursors.

The subscriptions view keeps each registration's immutable filter and cursor state
separate. Streaming and sync never acknowledge implicitly. Deliveries—including
at-least-once duplicates—remain visible until the operator explicitly acknowledges
through an event or checkpoint. Registration-scoped retention gaps remain visible
without blocking healthy registrations.

The Explorer persists a random, non-secret event client identity per server URL so
durable subscriptions can be listed again after an application restart. Disconnect
stops local streams but does not delete event subscriptions.

## Specification notes

- Event payloads are JSON objects. Arrays, scalar values, and `null` are rejected.
- Exact schema versions travel on every occurrence; declarations refer to event
  type identity rather than one version.
- Semantic-version meaning remains an RFC/OpenAPI ambiguity. The Explorer transports
  version strings without inventing stricter client rules.
- Cursors are opaque. Expiration, registry cleanup, retention evidence, principal
  scope, and production authorization remain server responsibilities.
- The official demo exposes routes at its ASGI root and may rely on deployment
  configuration for the `/v1` prefix. The Explorer treats its configured server URL
  as the API root, matching existing behavior.
