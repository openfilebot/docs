/**
 * HAVEN — RUNTIME CACHE
 *
 * Lightweight stale-while-revalidate persistence for browser-side RPC and
 * market reads. Uses IndexedDB when available (so larger index checkpoints do
 * not crowd the 5 MB localStorage quota), falls back to localStorage, and
 * degrades to an in-memory Map under SSR, private browsing, or unit tests.
 */

export interface CacheEntry<T> {
  value: T
  updatedAt: number
}

const DB_NAME = 'haven-live-cache'
const STORE_NAME = 'kv'
const LS_PREFIX = 'haven:swr:'

const memoryStore = new Map<string, CacheEntry<unknown>>()
const inflight = new Map<string, Promise<unknown>>()
let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

export async function cacheGet<T>(key: string): Promise<CacheEntry<T> | null> {
  const mem = memoryStore.get(key) as CacheEntry<T> | undefined
  if (mem) return mem

  const db = await openDb()
  if (db) {
    const fromIdb = await new Promise<CacheEntry<T> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly')
        const req = tx.objectStore(STORE_NAME).get(key)
        req.onsuccess = () => {
          const res = req.result as CacheEntry<T> | undefined
          resolve(res && typeof res.updatedAt === 'number' ? res : null)
        }
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
    if (fromIdb) {
      memoryStore.set(key, fromIdb)
      return fromIdb
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage?.getItem(LS_PREFIX + key)
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<T>
        if (parsed && typeof parsed.updatedAt === 'number') {
          memoryStore.set(key, parsed)
          return parsed
        }
      }
    } catch {
      /* storage blocked or corrupt */
    }
  }

  return null
}

export async function cacheSet<T>(key: string, value: T): Promise<void> {
  const entry: CacheEntry<T> = { value, updatedAt: Date.now() }
  memoryStore.set(key, entry)

  const db = await openDb()
  if (db) {
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).put(entry, key)
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      } catch {
        resolve(false)
      }
    })
    if (ok) return
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(LS_PREFIX + key, JSON.stringify(entry))
    } catch {
      /* quota exceeded */
    }
  }
}

/**
 * Stale-while-revalidate read with concurrent request deduplication.
 *
 * - Fresh cache hit (`age <= ttlMs`): emits and returns immediately with zero network traffic.
 * - Stale cache hit (`age > ttlMs`): emits stale data immediately so the UI renders in 0 ms,
 *   then refreshes in the background and preserves stale data if the refresh fails or 429s.
 * - Cache miss: runs `fetcher`, caches non-null results, and returns.
 */
export async function swrRead<T>({
  key,
  ttlMs,
  fetcher,
  onValue,
}: {
  key: string
  ttlMs: number
  fetcher: () => Promise<T | null>
  onValue?: (value: T, fresh: boolean) => void
}): Promise<T | null> {
  const cached = await cacheGet<T>(key)
  const now = Date.now()

  if (cached && now - cached.updatedAt <= ttlMs) {
    onValue?.(cached.value, true)
    return cached.value
  }

  if (cached) {
    onValue?.(cached.value, false)
  }

  let job = inflight.get(key) as Promise<T | null> | undefined
  if (!job) {
    job = (async () => {
      try {
        const fresh = await fetcher()
        if (fresh !== null && fresh !== undefined) {
          await cacheSet(key, fresh)
        }
        return fresh
      } catch {
        return null
      } finally {
        inflight.delete(key)
      }
    })()
    inflight.set(key, job)
  }

  const next = await job
  if (next !== null && next !== undefined) {
    onValue?.(next, true)
    return next
  }
  return cached?.value ?? null
}
