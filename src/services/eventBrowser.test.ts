import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClient, destroyClient } from '../api/client'
import { useEventsStore } from '../stores/events'
import { refreshEventBrowser, refreshObjectDeclarations, refreshTypeDeclarationTemplates } from './eventBrowser'

afterEach(() => {
  destroyClient()
  useEventsStore.getState().reset()
  vi.restoreAllMocks()
})

describe('event sidebar browser loading', () => {
  it('loads catalog definitions and a first immutable occurrence snapshot', async () => {
    const client = createClient('http://server')
    vi.spyOn(client, 'getCapabilities').mockReturnValue({
      events: { version: '0.4.0', declarations: true, publish: true, payloadFilter: true, replay: true, resume: true, stream: true },
    })
    vi.spyOn(client, 'getEventTypes').mockResolvedValue([{
      elementId: 'demo.Alarm', namespaceUri: 'urn:demo', sourceTypeId: 'Alarm',
      displayName: 'Alarm', version: '1.0.0', schema: { type: 'object' },
    }])
    vi.spyOn(client, 'getEventDeclarations').mockResolvedValue([{
      elementId: 'pump-alarm', displayName: 'Pump alarm', eventTypeId: 'demo.Alarm',
      supportedVersions: ['1.0.0'], status: 'active',
    }])
    vi.spyOn(client, 'queryEvents').mockResolvedValue({
      events: [{
        eventId: 'alarm-1', eventType: { elementId: 'demo.Alarm', version: '1.0.0' },
        occurredAt: '2026-11-30T12:00:00Z', recordedAt: '2026-11-30T12:00:01Z',
        source: 'pump-1', references: [], payload: { code: 7 },
      }],
      snapshotCursor: 'snapshot', historyCoverage: 'availableOnly', nextPageCursor: 'next',
    })

    await refreshEventBrowser(client)

    const state = useEventsStore.getState()
    expect(state.eventTypes[0].elementId).toBe('demo.Alarm')
    expect(state.declarations[0].elementId).toBe('pump-alarm')
    expect(state.occurrences[0].eventId).toBe('alarm-1')
    expect(state.occurrenceNextPageCursor).toBe('next')
    expect(state.browserError).toBeNull()
  })

  it('keeps catalog discovery visible when history is unavailable', async () => {
    const client = createClient('http://server')
    vi.spyOn(client, 'getCapabilities').mockReturnValue({
      events: { version: '0.4.0', declarations: false, publish: false, payloadFilter: false, replay: false, resume: false, stream: false },
    })
    vi.spyOn(client, 'getEventTypes').mockResolvedValue([{
      elementId: 'demo.Alarm', namespaceUri: 'urn:demo', sourceTypeId: 'Alarm',
      displayName: 'Alarm', version: '1.0.0', schema: { type: 'object' },
    }])
    vi.spyOn(client, 'queryEvents').mockRejectedValue(new Error('history offline'))

    await refreshEventBrowser(client)

    const state = useEventsStore.getState()
    expect(state.catalogLoaded).toBe(true)
    expect(state.eventTypes).toHaveLength(1)
    expect(state.occurrencesLoaded).toBe(false)
    expect(state.browserError).toContain('history offline')
    expect(state.browserLoading).toBe(false)
  })

  it('discovers hierarchy mounts with an object-centric server request', async () => {
    const client = createClient('http://server')
    vi.spyOn(client, 'getCapabilities').mockReturnValue({
      events: { version: '0.4.0', declarations: true, publish: false, payloadFilter: false, replay: false, resume: false, stream: false },
    })
    const getDeclarations = vi.spyOn(client, 'getEventDeclarations').mockResolvedValue([{
      elementId: 'pump-alarm', displayName: 'Pump alarm', eventTypeId: 'demo.Alarm',
      supportedVersions: ['1.0.0'], status: 'active', instanceElementId: 'pump-1',
    }])

    await refreshObjectDeclarations(client, ['pump-1'])

    expect(getDeclarations).toHaveBeenCalledWith({ relatedElementId: 'pump-1' })
    expect(useEventsStore.getState().declarationsByObject.get('pump-1')?.[0].elementId).toBe('pump-alarm')
  })

  it('discovers templates from the exact object type selector', async () => {
    const client = createClient('http://server')
    vi.spyOn(client, 'getCapabilities').mockReturnValue({
      events: { version: '0.4.0', declarations: true, publish: false, payloadFilter: false, replay: false, resume: false, stream: false },
    })
    const getDeclarations = vi.spyOn(client, 'getEventDeclarations').mockResolvedValue([{
      elementId: 'pump-alarm-template', displayName: 'Pump alarm template', eventTypeId: 'demo.Alarm',
      supportedVersions: ['1.0.0'], status: 'active', templateForTypeElementId: 'PumpType',
    }])

    await refreshTypeDeclarationTemplates(client, ['PumpType'])

    expect(getDeclarations).toHaveBeenCalledWith({ templateForTypeElementId: 'PumpType' })
    expect(useEventsStore.getState().declarationTemplatesByType.get('PumpType')?.[0].elementId).toBe('pump-alarm-template')
  })
})
