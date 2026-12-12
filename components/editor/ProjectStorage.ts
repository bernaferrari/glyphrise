export type EditorProjectStore = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>

export const EDITOR_CURRENT_PROJECT_KEY = "glyphrise.editor.current-project.v1"
export const EDITOR_RECENT_PROJECTS_KEY = "glyphrise.editor.recent-projects.v1"
export const EDITOR_PROJECT_KEY_PREFIX = "glyphrise.editor.project.v1."
export const PENDING_DELETION_KEY = "glyphrise.pending-deletion"

const DB_NAME = "glyphrise-projects"
const DB_VERSION = 1
const STORE_NAME = "kv"

const METADATA_KEYS = new Set([
  EDITOR_CURRENT_PROJECT_KEY,
  EDITOR_RECENT_PROJECTS_KEY,
  PENDING_DELETION_KEY,
])

const isManagedProjectKey = (key: string) =>
  key.startsWith(EDITOR_PROJECT_KEY_PREFIX) || METADATA_KEYS.has(key)

type Operation<T> = (store: EditorProjectStore) => T

export type HydratedProjectStore = Pick<EditorProjectStore, "getItem"> & {
  transact: <T>(operation: Operation<T>) => Promise<T>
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

function stagedStore(
  read: (key: string) => string | null,
  changes: Map<string, string | null>
): EditorProjectStore {
  return {
    getItem: (key) => (changes.has(key) ? changes.get(key)! : read(key)),
    setItem: (key, value) => {
      changes.set(key, value)
    },
    removeItem: (key) => {
      changes.set(key, null)
    },
  }
}

function localProjectStore(storage: Storage): HydratedProjectStore {
  return {
    getItem: (key) => storage.getItem(key),
    transact: async (operation) => {
      const run = () => {
        const changes = new Map<string, string | null>()
        const result = operation(
          stagedStore((key) => storage.getItem(key), changes)
        )
        const originals = new Map<string, string | null>()
        try {
          for (const [key, value] of changes) {
            const original = storage.getItem(key)
            if (value === null) storage.removeItem(key)
            else storage.setItem(key, value)
            originals.set(key, original)
          }
        } catch (error) {
          for (const [key, value] of [...originals].reverse()) {
            if (value === null) storage.removeItem(key)
            else storage.setItem(key, value)
          }
          throw error
        }
        return result
      }
      return typeof window !== "undefined" && window.navigator.locks
        ? window.navigator.locks.request(DB_NAME, run)
        : run()
    },
    isIndexedDb: false,
    close: () => undefined,
  }
}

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
    if (!legacyStorage) throw new Error("Local project storage is unavailable.")
    return localProjectStore(legacyStorage)
  }

  const db = await openProjectDb(idbFactory)
  let cache = new Map<string, string>(await readAllEntries(db))

  const mirrorMetadata = (key: string, value: string | null) => {
    if (!legacyStorage || !METADATA_KEYS.has(key)) return
    try {
      if (value === null) legacyStorage.removeItem(key)
      else legacyStorage.setItem(key, value)
    } catch {
      // Ignore quota or privacy errors on optional metadata mirror.
    }
  }

  const projectStore: HydratedProjectStore = {
    isIndexedDb: true,
    getItem: (key) => cache.get(key) ?? null,
    transact: <T>(operation: Operation<T>) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite")
        const table = tx.objectStore(STORE_NAME)
        const changes = new Map<string, string | null>()
        let base = cache
        let result: T
        let failure: unknown
        const apply = () => {
          try {
            result = operation(
              stagedStore((key) => base.get(key) ?? null, changes)
            )
            for (const [key, value] of changes) {
              if (value === null) table.delete(key)
              else table.put(value, key)
            }
          } catch (error) {
            failure = error
            tx.abort()
          }
        }
        // Every library mutation updates its index. A matching index lets an
        // ordinary autosave reuse SVGs already in memory. Otherwise read the
        // current library while holding this transaction's write lock.
        const indexKey = EDITOR_RECENT_PROJECTS_KEY
        const index = table.get(indexKey)
        index.onsuccess = () => {
          base = cache
          if (index.result === base.get(indexKey)) {
            apply()
            return
          }
          base = new Map()
          const cursor = table.openCursor()
          cursor.onsuccess = () => {
            const entry = cursor.result
            if (!entry) {
              apply()
              return
            }
            base.set(String(entry.key), entry.value)
            entry.continue()
          }
        }
        tx.oncomplete = () => {
          for (const [key, value] of changes) {
            if (value === null) base.delete(key)
            else base.set(key, value)
            mirrorMetadata(key, value)
          }
          cache = base
          resolve(result)
        }
        tx.onabort = () =>
          reject(
            failure ??
              tx.error ??
              new Error("Local project save was interrupted.")
          )
      }),
    close: () => {
      db.close()
    },
  }
  // Migrate legacy documents and their metadata together. Keep the original
  // copy until the transaction commits, including when storage is full.
  if (legacyStorage) {
    const entries = new Map<string, string>()
    for (let i = 0; i < legacyStorage.length; i++) {
      const key = legacyStorage.key(i)
      if (!key || !isManagedProjectKey(key)) continue
      const value = legacyStorage.getItem(key)
      if (
        value !== null &&
        (key.startsWith(EDITOR_PROJECT_KEY_PREFIX) || !cache.has(key))
      )
        entries.set(key, value)
    }
    if (entries.size) {
      try {
        await projectStore.transact((store) => {
          for (const [key, value] of entries) {
            if (!store.getItem(key)) store.setItem(key, value)
          }
        })
      } catch (error) {
        db.close()
        throw error
      }
      for (const [key, value] of entries) {
        if (
          key.startsWith(EDITOR_PROJECT_KEY_PREFIX) &&
          projectStore.getItem(key) === value &&
          legacyStorage.getItem(key) === value
        )
          legacyStorage.removeItem(key)
      }
    }
  }
  return projectStore
}

let activeStore: HydratedProjectStore | null = null
let hydrationPromise: Promise<HydratedProjectStore> | null = null

export const getDefaultProjectStore = (): Pick<EditorProjectStore, "getItem"> =>
  activeStore ?? window.localStorage

export async function withProjectStorage<T>(operation: Operation<T>) {
  const store = activeStore ?? (await hydrateProjectStorage())
  return store.transact(operation)
}

export const hydrateProjectStorage = (): Promise<HydratedProjectStore> => {
  if (activeStore) return Promise.resolve(activeStore)
  if (!hydrationPromise) {
    hydrationPromise = createIndexedDbProjectStore()
      .then((store) => {
        activeStore = store
        return store
      })
      .catch(() => {
        const fallback = localProjectStore(window.localStorage)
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
