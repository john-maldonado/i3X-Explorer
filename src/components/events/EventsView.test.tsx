// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createClient, destroyClient } from '../../api/client'
import { useConnectionStore } from '../../stores/connection'
import { useEventsStore } from '../../stores/events'
import { useExplorerStore } from '../../stores/explorer'
import { EventTransportProvider } from './EventTransport'
import { EventsView } from './EventsView'
import { EventDeclarationTreeDetail } from './EventTreeDetails'
import { EventHistory } from './EventHistory'
import { EventSubscriptions } from './EventSubscriptions'
import { IndustrialEventStream } from '../../api/events'

function response(result: unknown): Response {
  const body = { success: true, result }
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    redirected: false,
    url: 'http://server/info',
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

describe('Industrial Events workspace', () => {
  afterEach(() => {
    cleanup()
    destroyClient()
    useEventsStore.getState().reset()
    useExplorerStore.getState().reset()
    useConnectionStore.getState().setConnected(false)
    vi.unstubAllGlobals()
  })

  it('loads the advertised catalog and exposes only implemented optional capabilities', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${new URL(url).pathname}`
      if (key === 'GET /info') return response({
        specVersion: '1.0',
        capabilities: {
          events: {
            version: '0.4.0', declarations: true, publish: true,
            payloadFilter: true, replay: true, resume: true, stream: true,
          },
        },
      })
      if (key === 'GET /namespaces') return response([])
      if (key === 'GET /eventtypes') return response([{
        elementId: 'conformance.BatchCompleted',
        namespaceUri: 'urn:i3x:conformance',
        sourceTypeId: 'BatchCompleted',
        displayName: 'Batch Completed',
        version: 1,
        schema: { type: 'object' },
      }])
      if (key === 'GET /eventdeclarations') return response([{
        elementId: 'demo-batch-completed', displayName: 'Demo Batch Completed',
        eventTypeId: 'conformance.BatchCompleted', supportedVersions: [1], status: 'active',
      }])
      if (key === 'POST /eventsubscriptions/list') return response([])
      throw new Error(`Unexpected request ${key}`)
    }))
    const client = createClient('http://server')
    await client.testConnection()
    useConnectionStore.getState().setConnected(true)
    useExplorerStore.getState().openPage('events')

    render(<EventTransportProvider><EventsView /></EventTransportProvider>)

    expect(await screen.findByText('Batch Completed')).toBeTruthy()
    expect(await screen.findByText('Demo Batch Completed')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy()
    expect(screen.getByText('v0.4.0')).toBeTruthy()
  })

  it('opens declaration-scoped history and subscription workflows from a mounted detail', () => {
    const declaration = {
      elementId: 'pump-alarm',
      displayName: 'Pump alarm',
      eventTypeId: 'demo.Alarm',
      supportedVersions: [1],
      status: 'active' as const,
      instanceElementId: 'pump-1',
    }
    const { rerender } = render(<EventDeclarationTreeDetail declaration={declaration} />)

    fireEvent.click(screen.getByRole('button', { name: 'Query history' }))
    expect(useExplorerStore.getState().activePage).toBe('events')
    expect(useEventsStore.getState().workspaceIntent).toMatchObject({
      tab: 'history',
      declarationId: 'pump-alarm',
    })

    useExplorerStore.getState().closePage()
    rerender(<EventDeclarationTreeDetail declaration={declaration} />)
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }))
    expect(useEventsStore.getState().workspaceIntent).toMatchObject({
      tab: 'subscriptions',
      declarationId: 'pump-alarm',
    })
  })

  it('disables Sync from stream start until the operator stops the stream', () => {
    createClient('http://server')
    useConnectionStore.getState().setConnected(true)
    useEventsStore.getState().setSubscriptions([{ clientId: 'test', subscriptionId: 'sub', registrations: [] }])
    const connect = vi.spyOn(IndustrialEventStream.prototype, 'connect').mockImplementation(() => {})
    try {
      render(
        <EventTransportProvider>
          <EventSubscriptions
            capabilities={{ version: '0.4.0', stream: true, publish: true, replay: true, resume: true, declarations: true, payloadFilter: true }}
            eventTypes={[]}
          />
        </EventTransportProvider>,
      )
      const sync = screen.getByRole('button', { name: 'Sync' }) as HTMLButtonElement
      fireEvent.click(screen.getByRole('button', { name: 'Start stream' }))
      expect(connect).toHaveBeenCalledOnce()
      expect(sync.disabled).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Stop stream' }))
      expect(sync.disabled).toBe(false)
    } finally {
      connect.mockRestore()
    }
  })

  it('runs a declaration-scoped history query when opened from a mount', async () => {
    const client = createClient('http://server')
    const query = vi.spyOn(client, 'queryEvents').mockResolvedValue({
      events: [], snapshotCursor: 'snapshot', historyCoverage: 'availableOnly',
    })

    render(<EventHistory payloadFilterSupported={false} initialDeclarationId="pump-alarm" autoQuery />)

    await waitFor(() => expect(query).toHaveBeenCalledWith({
      filter: { declarationIds: ['pump-alarm'] },
      timeBasis: 'occurredAt',
      limit: 100,
    }))
    expect(screen.getByDisplayValue('pump-alarm')).toBeTruthy()
  })
})
