import { describe, expect, it } from "vitest"
import { createIndexedDbProjectStore } from "./ProjectStorage"

const createMemoryStorage = (): Storage => {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
    clear: () => map.clear(),
  }
}

const createFakeIndexedDb = () => {
  const tables = new Map<string, Map<string, string>>()
  const ensureTable = (name: string) => {
    let table = tables.get(name)
    if (!table) {
      table = new Map()
      tables.set(name, table)
    }
    return table
  }

  const factory = {
    open: () => {
      const request: Record<string, unknown> = {}
      const db = {
        objectStoreNames: {
          contains: (name: string) => tables.has(name),
        },
        createObjectStore: (name: string) => {
          ensureTable(name)
          return {}
        },
        transaction: (storeName: string) => {
          const table = ensureTable(storeName)
          const tx: Record<string, unknown> = {
            objectStore: () => ({
              get: (key: string) => {
                const req = {
                  result: table.get(key),
                  onsuccess: null as (() => void) | null,
                }
                queueMicrotask(() => req.onsuccess?.())
                return req
              },
              openCursor: () => {
                const entries = [...table.entries()]
                let index = 0
                const cursorReq: Record<string, unknown> = {}
                const emit = () => {
                  queueMicrotask(() => {
                    if (index >= entries.length) {
                      cursorReq.result = null
                    } else {
                      const [key, value] = entries[index++]
                      cursorReq.result = { key, value, continue: emit }
                    }
                    ;(cursorReq.onsuccess as (() => void) | undefined)?.()
                  })
                }
                emit()
                return cursorReq
              },
              put: (value: string, key: string) => {
                table.set(key, value)
                queueMicrotask(() => {
                  ;(tx.oncomplete as (() => void) | undefined)?.()
                })
              },
              delete: (key: string) => {
                table.delete(key)
                queueMicrotask(() => {
                  ;(tx.oncomplete as (() => void) | undefined)?.()
                })
              },
            }),
          }
          return tx
        },
        close: () => undefined,
      }
      queueMicrotask(() => {
        request.result = db
        ;(request.onupgradeneeded as (() => void) | undefined)?.()
        ;(request.onsuccess as (() => void) | undefined)?.()
      })
      return request
    },
  } as unknown as IDBFactory

  return { factory, tables }
}

describe("ProjectStorage", () => {
  it("migrates legacy localStorage projects into IndexedDB and frees localStorage quota", async () => {
    const legacy = createMemoryStorage()
    legacy.setItem("glyphrise.editor.current-project.v1", "project-1")
    legacy.setItem(
      "glyphrise.editor.project.v1.project-1",
      JSON.stringify({ version: 1, project: { id: "project-1" } })
    )
    const { factory, tables } = createFakeIndexedDb()

    const store = await createIndexedDbProjectStore({
      indexedDB: factory,
      legacyStorage: legacy,
    })

    expect(store.isIndexedDb).toBe(true)
    expect(store.getItem("glyphrise.editor.project.v1.project-1")).toContain(
      "project-1"
    )
    // Heavy project document was moved out of localStorage into IndexedDB.
    expect(legacy.getItem("glyphrise.editor.project.v1.project-1")).toBeNull()
    expect(
      tables.get("kv")?.get("glyphrise.editor.project.v1.project-1")
    ).toContain("project-1")

    // New large project writes stay in IndexedDB and never consume localStorage.
    await store.transact((tx) =>
      tx.setItem("glyphrise.editor.project.v1.project-2", "large-payload")
    )
    expect(legacy.getItem("glyphrise.editor.project.v1.project-2")).toBeNull()
    expect(tables.get("kv")?.get("glyphrise.editor.project.v1.project-2")).toBe(
      "large-payload"
    )

    await store.transact((tx) =>
      tx.removeItem("glyphrise.editor.project.v1.project-2")
    )
    expect(tables.get("kv")?.has("glyphrise.editor.project.v1.project-2")).toBe(
      false
    )
    store.close()
  })

  it("rolls back a partial localStorage write on quota failure", async () => {
    const legacy = createMemoryStorage()
    legacy.setItem("artwork", "committed")
    const write = legacy.setItem.bind(legacy)
    legacy.setItem = (key, value) => {
      if (key === "index") throw new Error("Quota exceeded")
      write(key, value)
    }
    const store = await createIndexedDbProjectStore({ legacyStorage: legacy })
    await expect(
      store.transact((tx) => {
        tx.setItem("artwork", "uncommitted")
        tx.setItem("index", "new index")
      })
    ).rejects.toThrow("Quota exceeded")
    expect(store.getItem("artwork")).toBe("committed")
  })

  it("falls back cleanly to legacy storage when IndexedDB is unavailable", async () => {
    const legacy = createMemoryStorage()
    const store = await createIndexedDbProjectStore({
      indexedDB: undefined,
      legacyStorage: legacy,
    })

    expect(store.isIndexedDb).toBe(false)
    await store.transact((tx) =>
      tx.setItem("glyphrise.editor.current-project.v1", "project-fallback")
    )
    expect(legacy.getItem("glyphrise.editor.current-project.v1")).toBe(
      "project-fallback"
    )
  })
})
