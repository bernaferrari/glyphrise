import { describe, expect, it } from "vitest"
import {
  validSnapshot,
  createMemoryStorage,
  failingStore,
} from "./projectTestFixtures"
import { createProjectMetadata } from "./EditorDocumentModel"
import {
  editorProjectStorageKey,
  listPersistedEditorProjects,
  readCurrentEditorProjectId,
  readPersistedEditorProject,
  writePersistedEditorDocument,
} from "./ProjectRepository"
import { type EditorProjectStore, PENDING_DELETION_KEY } from "./ProjectStorage"
import {
  flushAutosaveIfAllowed,
  persistCurrentProjectDeletion,
  repairPendingProjectDeletion,
  persistInactiveProjectDeletion,
  readRestoredEditorDocument,
} from "./EditorProjectDeletion"
import { createBlankEditorSnapshot } from "./EditorProjectModel"

const seedTwoProjects = (store: EditorProjectStore) => {
  const replacementSnapshot = validSnapshot("#00aa88")
  const replacement = createProjectMetadata("Replacement")
  const currentSnapshot = validSnapshot("#ff4400")
  const current = createProjectMetadata("Current project")
  const savedReplacement = writePersistedEditorDocument(
    replacementSnapshot,
    replacement,
    store
  )
  writePersistedEditorDocument(currentSnapshot, current, store)
  return {
    current: { snapshot: currentSnapshot, project: current },
    replacement: { snapshot: replacementSnapshot, project: savedReplacement },
  }
}

describe("persistCurrentProjectDeletion", () => {
  it("does not resurrect a deleted identity after a failed replacement write", () => {
    const baseline = createMemoryStorage()
    const seeded = seedTwoProjects(baseline)
    const store = failingStore(baseline, { failOnWrite: 1 })

    expect(() =>
      persistCurrentProjectDeletion({
        deleting: seeded.current.project,
        replacement: seeded.replacement,
        store,
      })
    ).toThrow("storage write 1 failed")

    expect(readCurrentEditorProjectId(store)).toBe(seeded.current.project.id)
    expect(
      readPersistedEditorProject(seeded.current.project.id, store)?.snapshot
    ).toEqual(seeded.current.snapshot)

    const flushed = flushAutosaveIfAllowed(
      seeded.current.snapshot,
      seeded.current.project,
      [],
      store
    )
    expect(flushed.wrote).toBe(true)
    expect(readCurrentEditorProjectId(store)).toBe(seeded.current.project.id)
  })

  it("blocks autosave of the deleted identity when index or removal fails after the switch", () => {
    const baseline = createMemoryStorage()
    const seeded = seedTwoProjects(baseline)

    const indexFailStore = failingStore(baseline, { failOnWrite: 3 })
    const afterIndexFailure = persistCurrentProjectDeletion({
      deleting: seeded.current.project,
      replacement: seeded.replacement,
      store: indexFailStore,
    })
    expect(afterIndexFailure.cleanupComplete).toBe(false)
    expect(repairPendingProjectDeletion(indexFailStore)).toBe(true)
    expect(
      readPersistedEditorProject(seeded.current.project.id, indexFailStore)
    ).toBeNull()
    expect(afterIndexFailure.project.id).toBe(seeded.replacement.project.id)
    expect(afterIndexFailure.blockedAutosaveIds).toContain(
      seeded.current.project.id
    )
    expect(
      flushAutosaveIfAllowed(
        seeded.current.snapshot,
        seeded.current.project,
        afterIndexFailure.blockedAutosaveIds,
        indexFailStore
      ).wrote
    ).toBe(false)
    expect(readCurrentEditorProjectId(indexFailStore)).toBe(
      seeded.replacement.project.id
    )
    expect(
      readRestoredEditorDocument(indexFailStore).document?.project.id
    ).toBe(seeded.replacement.project.id)

    const removeFailStore = failingStore(baseline, { failOnRemove: 1 })
    const afterRemoveFailure = persistCurrentProjectDeletion({
      deleting: seeded.current.project,
      replacement: seeded.replacement,
      store: removeFailStore,
    })
    expect(afterRemoveFailure.cleanupComplete).toBe(false)
    expect(repairPendingProjectDeletion(removeFailStore)).toBe(true)
    expect(
      readPersistedEditorProject(seeded.current.project.id, removeFailStore)
    ).toBeNull()
    expect(
      flushAutosaveIfAllowed(
        seeded.current.snapshot,
        seeded.current.project,
        afterRemoveFailure.blockedAutosaveIds,
        removeFailStore
      ).wrote
    ).toBe(false)
    expect(readCurrentEditorProjectId(removeFailStore)).toBe(
      seeded.replacement.project.id
    )
  })

  it("refuses to delete a newer revision from a stale Files dialog", () => {
    const store = createMemoryStorage()
    const { current, replacement } = seedTwoProjects(store)
    const newer = writePersistedEditorDocument(
      validSnapshot("#123456"),
      replacement.project,
      store
    )
    writePersistedEditorDocument(current.snapshot, current.project, store)
    expect(() =>
      persistInactiveProjectDeletion(replacement.project, store)
    ).toThrow("changed in another tab")
    expect(readPersistedEditorProject(newer.id, store)?.project).toEqual(newer)
    expect(store.getItem(PENDING_DELETION_KEY)).toBeNull()
  })

  it("journals inactive-project cleanup failures and retries them safely", () => {
    const baseline = createMemoryStorage()
    const seeded = seedTwoProjects(baseline)
    const store = failingStore(baseline, { failOnRemove: 1 })
    const result = persistInactiveProjectDeletion(
      seeded.replacement.project,
      store
    )
    expect(result.cleanupComplete).toBe(false)
    expect(store.getItem(PENDING_DELETION_KEY)).not.toBeNull()
    expect(readCurrentEditorProjectId(store)).toBe(seeded.current.project.id)
    expect(repairPendingProjectDeletion(store)).toBe(true)
    expect(store.getItem(PENDING_DELETION_KEY)).toBeNull()
    expect(
      readPersistedEditorProject(seeded.replacement.project.id, store)
    ).toBeNull()
  })

  it("preserves the old document if switching identity fails after journaling", () => {
    const baseline = createMemoryStorage()
    const seeded = seedTwoProjects(baseline)
    const store = failingStore(baseline, { failOnWrite: 2 })
    expect(() =>
      persistCurrentProjectDeletion({
        deleting: seeded.current.project,
        replacement: seeded.replacement,
        store,
      })
    ).toThrow()
    expect(repairPendingProjectDeletion(store)).toBe(true)
    expect(readCurrentEditorProjectId(store)).toBe(seeded.current.project.id)
    expect(
      readPersistedEditorProject(seeded.current.project.id, store)?.snapshot
    ).toEqual(seeded.current.snapshot)
  })

  it("reloads the replacement after a successful delete, not the deleted project", () => {
    const store = createMemoryStorage()
    const seeded = seedTwoProjects(store)

    const deleted = persistCurrentProjectDeletion({
      deleting: seeded.current.project,
      replacement: seeded.replacement,
      store,
    })

    expect(deleted.project).toEqual(seeded.replacement.project)
    expect(
      readPersistedEditorProject(seeded.current.project.id, store)
    ).toBeNull()
    expect(
      store.getItem(editorProjectStorageKey(seeded.current.project.id))
    ).toBe(null)
    expect(listPersistedEditorProjects(store)).toEqual([
      seeded.replacement.project,
    ])

    const restored = readRestoredEditorDocument(store)
    expect(restored.document?.project.id).toBe(seeded.replacement.project.id)
    expect(restored.document?.snapshot).toEqual(seeded.replacement.snapshot)
    expect(
      createBlankEditorSnapshot(seeded.current.snapshot).fillColor
    ).not.toBe(seeded.replacement.snapshot.fillColor)
  })
})
