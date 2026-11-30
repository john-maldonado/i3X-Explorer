// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { createClient, destroyClient } from '../../api/client'
import { useConnectionStore } from '../../stores/connection'
import { useEventsStore } from '../../stores/events'
import { useExplorerStore } from '../../stores/explorer'
import { EventTransportProvider } from './EventTransport'
import { EventsView } from './EventsView'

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
        version: '1.0.0',
        schema: { type: 'object' },
      }])
      if (key === 'GET /eventdeclarations') return response([{
        elementId: 'demo-batch-completed', displayName: 'Demo Batch Completed',
        eventTypeId: 'conformance.BatchCompleted', supportedVersions: ['1.0.0'], status: 'active',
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
})
