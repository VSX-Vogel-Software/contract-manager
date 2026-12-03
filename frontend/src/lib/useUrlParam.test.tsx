import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import {
  isAmount,
  isIsoDate,
  useDebouncedUrlParam,
  usePersistedUrlParam,
  useUrlBoolParam,
  useUrlIntParam,
  useUrlParam,
} from './useUrlParam'

const store: Record<string, string> = {}
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: vi.fn((k: string) => store[k] ?? null),
    setItem: vi.fn((k: string, v: string) => { store[k] = v }),
    removeItem: vi.fn((k: string) => { delete store[k] }),
    clear: vi.fn(),
    key: vi.fn(),
    length: 0,
  },
})

function wrapperFor(url: string) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  )
}

// Setter buendeln per Microtask - danach ist die Navigation durch
const flush = () => act(async () => { await Promise.resolve() })

const STATUSES = ['all', 'active', 'draft'] as const

function setupList(url: string) {
  return renderHook(
    () => {
      const [q, setQ] = useUrlParam<string>('q', '')
      const [status, setStatus] = useUrlParam<string>('status', 'active', { allowed: STATUSES })
      const [page, setPage] = useUrlIntParam('page', 1)
      const [inactive, setInactive] = useUrlBoolParam('inactive', false)
      const loc = useLocation()
      return { q, setQ, status, setStatus, page, setPage, inactive, setInactive, search: loc.search }
    },
    { wrapper: wrapperFor(url) },
  )
}

describe('useUrlParam', () => {
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k])
  })

  it('liest Suche, Status, Seite und Schalter aus der Adresse', () => {
    const { result } = setupList('/contracts?q=PO%202026008&status=draft&page=3&inactive=1')
    expect(result.current.q).toBe('PO 2026008')
    expect(result.current.status).toBe('draft')
    expect(result.current.page).toBe(3)
    expect(result.current.inactive).toBe(true)
  })

  it('faellt bei unerlaubten Werten auf den Standard zurueck', () => {
    const { result } = setupList('/contracts?status=%3Cscript%3E&page=-2&inactive=yes')
    expect(result.current.status).toBe('active')
    expect(result.current.page).toBe(1)
    expect(result.current.inactive).toBe(false)
  })

  it('ignoriert ueberlange Werte', () => {
    const { result } = setupList(`/contracts?q=${'x'.repeat(201)}`)
    expect(result.current.q).toBe('')
  })

  it('ignoriert Seitenzahlen ausserhalb des Bereichs', () => {
    expect(setupList('/contracts?page=0').result.current.page).toBe(1)
    expect(setupList('/contracts?page=9999999').result.current.page).toBe(1)
    expect(setupList('/contracts?page=1e3').result.current.page).toBe(1)
  })

  it('buendelt mehrere Setter in einem Handler zu einer Aenderung', async () => {
    const { result } = setupList('/contracts?page=4&foo=bar')
    act(() => {
      result.current.setStatus('draft')
      result.current.setPage(1)
    })
    await flush()
    expect(result.current.status).toBe('draft')
    expect(result.current.page).toBe(1)
    expect(result.current.search).toBe('?foo=bar&status=draft')
  })

  it('laesst den Standardwert und leere Werte aus der Adresse weg', async () => {
    const { result } = setupList('/contracts?q=abc&status=draft')
    act(() => {
      result.current.setQ('')
      result.current.setStatus('active')
    })
    await flush()
    expect(result.current.search).toBe('')
  })

  it('kodiert Sonderzeichen in der Adresse', async () => {
    const { result } = setupList('/contracts')
    act(() => result.current.setQ('a&b=c#d'))
    await flush()
    expect(result.current.q).toBe('a&b=c#d')
    expect(new URLSearchParams(result.current.search).get('q')).toBe('a&b=c#d')
  })
})

describe('usePersistedUrlParam', () => {
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k])
  })

  function setup(url: string) {
    return renderHook(
      () => {
        const [sort, setSort] = usePersistedUrlParam<string>('sort', 'cm:test:sort', 'name', { allowed: ['name', 'date'] })
        const loc = useLocation()
        return { sort, setSort, search: loc.search }
      },
      { wrapper: wrapperFor(url) },
    )
  }

  it('nimmt ohne Parameter die gespeicherte Wahl', () => {
    store['cm:test:sort'] = JSON.stringify('date')
    expect(setup('/x').result.current.sort).toBe('date')
  })

  it('verwirft eine manipulierte gespeicherte Wahl', () => {
    store['cm:test:sort'] = JSON.stringify('drop table')
    expect(setup('/x').result.current.sort).toBe('name')
  })

  it('die Adresse geht der gespeicherten Wahl vor', () => {
    store['cm:test:sort'] = JSON.stringify('date')
    expect(setup('/x?sort=name').result.current.sort).toBe('name')
  })

  it('schreibt Adresse und Speicher, auch den Standardwert', async () => {
    const { result } = setup('/x')
    act(() => result.current.setSort('name'))
    await flush()
    expect(result.current.search).toBe('?sort=name')
    expect(store['cm:test:sort']).toBe(JSON.stringify('name'))
  })
})

describe('useDebouncedUrlParam', () => {
  it('schreibt erst nach der Wartezeit und nur gueltige Werte', async () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(
        () => {
          const [input, setInput, committed] = useDebouncedUrlParam('min', { validate: isAmount })
          const loc = useLocation()
          return { input, setInput, committed, search: loc.search }
        },
        { wrapper: wrapperFor('/banking') },
      )
      act(() => result.current.setInput('12.'))
      await act(async () => { vi.advanceTimersByTime(500) })
      expect(result.current.committed).toBe('')
      act(() => result.current.setInput('12.5'))
      expect(result.current.committed).toBe('')
      await act(async () => { vi.advanceTimersByTime(350) })
      await act(async () => { await Promise.resolve() })
      expect(result.current.committed).toBe('12.5')
      expect(result.current.search).toBe('?min=12.5')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Pruefungen', () => {
  it('isIsoDate erkennt nur echte Kalendertage', () => {
    expect(isIsoDate('2026-12-03')).toBe(true)
    expect(isIsoDate('2026-13-45')).toBe(false)
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('03.12.2026')).toBe(false)
  })

  it('isAmount nimmt Punkt-Dezimal, auch negativ', () => {
    expect(isAmount('100')).toBe(true)
    expect(isAmount('-12.50')).toBe(true)
    expect(isAmount('12,50')).toBe(false)
    expect(isAmount('1e5')).toBe(false)
  })
})
