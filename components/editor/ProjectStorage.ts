import type { EditorProjectStore } from "./EditorDocumentModel"

const DB_NAME = "glyphrise-projects"
const DB_VERSION = 1
const STORE_NAME = "kv"

const PROJECT_KEY_PREFIX = "glyphrise.editor.project.v1."
const METADATA_KEYS = new Set([
  "glyphrise.editor.current-project.v1",
  "glyphrise.editor.recent-projects.v1",
  "glyphrise.pending-deletion",
])

const isManagedProjectKey = (key: string) =>
  key.startsWith(PROJECT_KEY_PREFIX) || METADATA_KEYS.has(key)

export type HydratedProjectStore = EditorProjectStore & {
  /** Await all queued IndexedDB writes (useful for tests and shutdown). */
  flush: () => Promise<void>
  /** Close and clear the IndexedDB connection (for tests). */
  close: () => void
  /** True when backed by IndexedDB rather than localStorage fallback. */
  isIndexedDb: boolean
}

const openProjectDb = (factory: IDBFactory): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open IndexedDB."))
  })

const readAllEntries = (db: IDBDatabase): Promise<Array<[string, string]>> =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly")
    const store = tx.objectStore(STORE_NAME)
    const entries: Array<[string, string]> = []
    const cursorRequest = store.openCursor()
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result
      if (!cursor) {
        resolve(entries)
        return
      }
      if (typeof cursor.key === "string" && typeof cursor.value === "string") {
        entries.push([cursor.key, cursor.value])
      }
      cursor.continue()
    }
    cursorRequest.onerror = () =>
      reject(cursorRequest.error ?? new Error("Could not read IndexedDB."))
  })

const writeEntry = (
  db: IDBDatabase,
  key: string,
  value: string
): Promise<void> =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () =>
      reject(tx.error ?? new Error(`Could not write "${key}" to IndexedDB.`))
  })

const deleteEntry = (db: IDBDatabase, key: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite")
    tx.objectStore(STORE_NAME).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () =>
      reject(tx.error ?? new Error(`Could not delete "${key}" from IndexedDB.`))
  })

/**
 * Creates a synchronously readable `EditorProjectStore` backed by IndexedDB.
 * Reads come from the hydrated in-memory map (zero main-thread storage I/O),
 * and writes persist asynchronously to IndexedDB without the ~5 MB localStorage
 * quota limit. Legacy localStorage projects are migrated on open and removed
 * from localStorage once safely saved in IndexedDB.
 */
export async function createIndexedDbProjectStore(options?: {
  indexedDB?: IDBFactory
  legacyStorage?: Storage | null
}): Promise<HydratedProjectStore> {
  const idbFactory =
    options?.indexedDB ??
    (typeof indexedDB !== "undefined" ? indexedDB : undefined)
  const legacyStorage =
    options && "legacyStorage" in options
      ? options.legacyStorage
      : typeof window !== "undefined"
        ? window.localStorage
        : null

  if (!idbFactory) {
    if (legacyStorage) {
      return {
        getItem: (key) => legacyStorage.getItem(key),
        setItem: (key, value) => legacyStorage.setItem(key, value),
        removeItem: (key) => legacyStorage.removeItem(key),
        flush: () => Promise.resolve(),
        close: () => undefined,
        isIndexedDb: false,
      }
    }
    const memory = new Map<string, string>()
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => {
        memory.set(key, value)
      },
      removeItem: (key) => {
        memory.delete(key)
      },
      flush: () => Promise.resolve(),
      close: () => undefined,
      isIndexedDb: false,
    }
  }

  const db = await openProjectDb(idbFactory)
  const cache = new Map<string, string>(await readAllEntries(db))

  // Migrate any legacy project records from localStorage into IndexedDB and
  // free the small localStorage quota once safely stored.
  if (legacyStorage) {
    const migratedProjectKeys: string[] = []
    try {
      for (let index = 0; index < legacyStorage.length; index += 1) {
        const key = legacyStorage.key(index)
        if (!key || !isManagedProjectKey(key)) continue
        const raw = legacyStorage.getItem(key)
        if (raw === null) continue
        if (!cache.has(key) || key.startsWith(PROJECT_KEY_PREFIX)) {
          cache.set(key, raw)
          await writeEntry(db, key, raw)
        }
        if (key.startsWith(PROJECT_KEY_PREFIX)) {
          migratedProjectKeys.push(key)
        }
      }
      for (const key of migratedProjectKeys) {
        legacyStorage.removeItem(key)
      }
    } catch {
      // Migration is best-effort; existing cache entries remain usable.
    }
  }

  let writeChain: Promise<void> = Promise.resolve()
  const enqueue = (operation: () => Promise<void>) => {
    writeChain = writeChain.then(operation, operation).catch((error) => {
      console.error("IndexedDB project persistence error:", error)
    })
  }

  const mirrorMetadata = (key: string, value: string | null) => {
    if (!legacyStorage || !METADATA_KEYS.has(key)) return
    try {
      if (value === null) legacyStorage.removeItem(key)
      else legacyStorage.setItem(key, value)
    } catch {
      // Ignore quota or privacy errors on optional metadata mirror.
    }
  }

  return {
    isIndexedDb: true,
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => {
      cache.set(key, value)
      mirrorMetadata(key, value)
      enqueue(() => writeEntry(db, key, value))
    },
    removeItem: (key) => {
      cache.delete(key)
      mirrorMetadata(key, null)
      enqueue(() => deleteEntry(db, key))
    },
    flush: () => writeChain,
    close: () => {
      db.close()
    },
  }
}

let activeStore: HydratedProjectStore | null = null
let hydrationPromise: Promise<HydratedProjectStore> | null = null

export const getDefaultProjectStore = (): EditorProjectStore =>
  activeStore ?? window.localStorage

export const hydrateProjectStorage = (): Promise<HydratedProjectStore> => {
  if (activeStore) return Promise.resolve(activeStore)
  if (!hydrationPromise) {
    hydrationPromise = createIndexedDbProjectStore()
      .then((store) => {
        activeStore = store
        return store
      })
      .catch(() => {
        const fallback: HydratedProjectStore = {
          getItem: (key) => window.localStorage.getItem(key),
          setItem: (key, value) => window.localStorage.setItem(key, value),
          removeItem: (key) => window.localStorage.removeItem(key),
          flush: () => Promise.resolve(),
          close: () => undefined,
          isIndexedDb: false,
        }
        activeStore = fallback
        return fallback
      })
  }
  return hydrationPromise
}

export const resetProjectStorageForTests = () => {
  activeStore?.close()
  activeStore = null
  hydrationPromise = null
}
