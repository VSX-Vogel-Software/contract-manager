import { useCallback, useEffect, useState } from 'react'
import { useSearchParams, type SetURLSearchParams } from 'react-router-dom'

/**
 * Listenzustand (Suche, Filter, Seite, Sortierung) in der Adresszeile, damit
 * sich jede Ansicht als Link teilen und per Deeplink oeffnen laesst.
 *
 * Werte aus der URL sind Benutzereingaben: Aufzaehlungen laufen ueber
 * `allowed`, Zahlen ueber `useUrlIntParam`, Texte sind auf 200 Zeichen
 * begrenzt. Unbekannte Werte fallen still auf den Standard zurueck. Der
 * Standardwert wird nicht in die URL geschrieben.
 *
 * Mehrere Setter im selben Handler (`setStatus(x); setPage(1)`) werden zu
 * einer einzigen URL-Aenderung gebuendelt - react-router 6 wuerde sie sonst
 * gegenseitig ueberschreiben.
 */

export const MAX_URL_PARAM_LENGTH = 200

type Pending = {
  changes: Map<string, string | null>
  replace: boolean
  set: SetURLSearchParams
  current: URLSearchParams
}
let pending: Pending | null = null

function queueChange(
  set: SetURLSearchParams,
  current: URLSearchParams,
  key: string,
  value: string | null,
  replace: boolean,
) {
  if (!pending) {
    pending = { changes: new Map(), replace: true, set, current }
    queueMicrotask(() => {
      const batch = pending
      pending = null
      if (!batch) return
      // Nichts geaendert (z.B. setPage(1) auf Seite 1): keine Navigation, kein Verlaufseintrag
      const current = batch.current
      const changed = [...batch.changes].some(([k, v]) => current.get(k) !== v)
      if (!changed) return
      batch.set(
        (prev) => {
          const params = new URLSearchParams(prev)
          for (const [k, v] of batch.changes) {
            if (v === null) params.delete(k)
            else params.set(k, v)
          }
          return params
        },
        { replace: batch.replace },
      )
    })
  }
  pending.changes.set(key, value)
  // Ein Eintrag im Verlauf, sobald eine Aenderung im Buendel das will
  pending.replace = pending.replace && replace
}

interface UrlParamOptions<T extends string> {
  /** Erlaubte Werte; alles andere ergibt den Standardwert. */
  allowed?: readonly T[]
  /** Pruefung fuer nicht-leere Werte (z.B. isIsoDate, isId); false ergibt den Standardwert. */
  validate?: (value: string) => boolean
  /** true: Verlaufseintrag ersetzen (fuer Eingaben waehrend des Tippens). */
  replace?: boolean
  /** true: auch den Standardwert in die URL schreiben (Link traegt ihn dann sicher). */
  keepDefault?: boolean
}

function readParam<T extends string>(
  raw: unknown,
  defaultValue: T,
  allowed?: readonly T[],
  validate?: (value: string) => boolean,
): T {
  if (typeof raw !== 'string' || raw.length > MAX_URL_PARAM_LENGTH) return defaultValue
  if (allowed && !(allowed as readonly string[]).includes(raw)) return defaultValue
  if (validate && raw !== '' && !validate(raw)) return defaultValue
  return raw as T
}

/** Kalenderdatum YYYY-MM-DD, das es gibt (2026-13-45 nicht). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/** Numerische ID. */
export function isId(value: string): boolean {
  return /^\d{1,12}$/.test(value)
}

/** Schluessel/ID ohne Sonderzeichen (z.B. GraphQL-ID). */
export function isToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(value)
}

/** Betrag wie ihn die Eingabefelder liefern (Punkt als Dezimaltrenner, optional negativ). */
export function isAmount(value: string): boolean {
  return /^-?\d{1,12}(\.\d{1,4})?$/.test(value)
}

export function useUrlParam<T extends string = string>(
  key: string,
  defaultValue: T,
  options: UrlParamOptions<T> = {},
): [T, (value: T | ((prev: T) => T)) => void] {
  const [searchParams, setSearchParams] = useSearchParams()
  const { allowed, validate, replace = false, keepDefault = false } = options
  const value = readParam(searchParams.get(key), defaultValue, allowed, validate)

  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(value) : next
      const str = String(resolved)
      queueChange(
        setSearchParams,
        searchParams,
        key,
        str === '' || (resolved === defaultValue && !keepDefault) ? null : str.slice(0, MAX_URL_PARAM_LENGTH),
        replace,
      )
    },
    [key, defaultValue, replace, keepDefault, setSearchParams, searchParams, value],
  )

  return [value, setValue]
}

/** Ganzzahl-Parameter (z.B. Seite); ungueltig oder ausserhalb [min, max] ergibt den Standard. */
export function useUrlIntParam(
  key: string,
  defaultValue: number,
  options: { min?: number; max?: number; replace?: boolean } = {},
): [number, (value: number | ((prev: number) => number)) => void] {
  const { min = 1, max = 100000, replace } = options
  const [raw, setRaw] = useUrlParam<string>(key, String(defaultValue), { replace })
  let value = defaultValue
  if (/^\d{1,6}$/.test(raw)) {
    const n = parseInt(raw, 10)
    if (n >= min && n <= max) value = n
  }
  const setValue = useCallback(
    (next: number | ((prev: number) => number)) => {
      const n = typeof next === 'function' ? next(value) : next
      setRaw(String(Math.min(Math.max(Math.trunc(n), min), max)))
    },
    [setRaw, value, min, max],
  )
  return [value, setValue]
}

/** Boolescher Parameter ("1"/"0"); fehlt er, gilt der Standard. */
export function useUrlBoolParam(
  key: string,
  defaultValue: boolean,
): [boolean, (value: boolean | ((prev: boolean) => boolean)) => void] {
  const def = defaultValue ? '1' : '0'
  const [raw, setRaw] = useUrlParam<'1' | '0'>(key, def, { allowed: ['1', '0'] })
  const value = raw === '1'
  const setValue = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const b = typeof next === 'function' ? next(value) : next
      setRaw(b ? '1' : '0')
    },
    [setRaw, value],
  )
  return [value, setValue]
}

/**
 * Wie useUrlParam, aber ohne Parameter in der URL gilt die zuletzt gewaehlte
 * Einstellung aus localStorage (bisheriges Verhalten fuer Sortierung/Filter).
 * Setzen schreibt URL und localStorage.
 */
export function usePersistedUrlParam<T extends string>(
  key: string,
  storageKey: string,
  defaultValue: T,
  options: UrlParamOptions<T> = {},
): [T, (value: T | ((prev: T) => T)) => void] {
  let saved = defaultValue
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored !== null) saved = readParam(JSON.parse(stored), defaultValue, options.allowed, options.validate)
  } catch {
    // Ignore parse/storage errors
  }
  const [value, setUrl] = useUrlParam<T>(key, saved, { ...options, keepDefault: true })
  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(value) : next
      try {
        localStorage.setItem(storageKey, JSON.stringify(resolved))
      } catch {
        // Ignore storage errors
      }
      setUrl(resolved)
    },
    [setUrl, storageKey, value],
  )
  return [value, setValue]
}

/**
 * Freitextfeld mit URL-Parameter: Das Feld reagiert sofort, die URL (und damit
 * die Abfrage) zieht nach `delay` ms nach, ohne Verlaufseintrag je Tastendruck.
 * Zurueck/Vor im Browser setzt das Feld auf den Wert aus der URL.
 * Liefert [Feldwert, Feld setzen, entprellter Wert aus der URL, beides sofort setzen].
 */
export function useDebouncedUrlParam(
  key: string,
  options: { delay?: number; validate?: (value: string) => boolean } = {},
): [string, (value: string) => void, string, (value: string) => void] {
  const { delay = 300, validate } = options
  const [committed, setCommitted] = useUrlParam<string>(key, '', { replace: true, validate })
  const [input, setInput] = useState(committed)

  useEffect(() => {
    const next = input.trim()
    if (next === committed) return
    // Ungueltiges (z.B. halb getippter Betrag) nicht in die URL
    if (next !== '' && validate && !validate(next)) return
    const timer = setTimeout(() => setCommitted(next), delay)
    return () => clearTimeout(timer)
  }, [input, committed, setCommitted, delay, validate])

  useEffect(() => {
    setInput((cur) => (cur.trim() === committed ? cur : committed))
    // Nur auf Aenderungen der URL reagieren, nicht auf jede Eingabe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committed])

  // Sofort (z.B. Filter zuruecksetzen): Feld und URL ohne Entprellung
  const setNow = useCallback(
    (value: string) => {
      setInput(value)
      setCommitted(value.trim())
    },
    [setCommitted],
  )

  return [input, setInput, committed, setNow]
}
