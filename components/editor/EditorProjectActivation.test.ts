import { describe, expect, it } from "vitest"
import {
  validSnapshot,
  createMemoryStorage,
  failingStore,
  cloneStorage,
} from "./projectTestFixtures"
import {
  createEditorDocumentFile,
  createProjectMetadata,
  parseImportedEditorDocument,
} from "./EditorDocumentModel"
import {
  editorProjectStorageKey,
  listPersistedEditorProjects,
  readCurrentEditorProjectId,
  readPersistedEditorProject,
  writePersistedEditorDocument,
} from "./ProjectRepository"
import { type EditorProjectStore } from "./ProjectStorage"
import {
  persistProjectActivation,
  type ProjectActivationKind,
  type ProjectActivationRequest,
} from "./EditorProjectActivation"

const seedPreviousProject = (store: EditorProjectStore) => {
  const snapshot = validSnapshot("#111111")
  const project = createProjectMetadata("Previous project")
  writePersistedEditorDocument(snapshot, project, store)
  return {
    snapshot,
    project,
    raw: store.getItem(editorProjectStorageKey(project.id)),
  }
}

describe("persistProjectActivation", () => {
  const kinds: ProjectActivationKind[] = [
    "create",
    "switch",
    "duplicate",
    "import",
  ]

  it.each(kinds)(
    "keeps the previous project intact when any write fails during %s",
    (kind) => {
      const baseline = createMemoryStorage()
      const previous = seedPreviousProject(baseline)
      const incomingSnapshot = validSnapshot("#ff0066")
      const switchTarget = createProjectMetadata("Switch target")
      if (kind === "switch" || kind === "duplicate") {
        writePersistedEditorDocument(incomingSnapshot, switchTarget, baseline)
        writePersistedEditorDocument(
          previous.snapshot,
          previous.project,
          baseline
        )
      }
      previous.raw = baseline.getItem(
        editorProjectStorageKey(previous.project.id)
      )

      const requestFor = (
        store: EditorProjectStore
      ): ProjectActivationRequest => {
        const common = { outgoing: previous, store }
        if (kind === "switch" || kind === "duplicate")
          return { ...common, kind, projectId: switchTarget.id }
        const incomingProject =
          kind === "import"
            ? parseImportedEditorDocument(
                createEditorDocumentFile(
                  incomingSnapshot,
                  createProjectMetadata("Imported source")
                )
              )!.project
            : createProjectMetadata("Created project")
        return { ...common, kind, incomingSnapshot, incomingProject }
      }

      const writeCount = kind === "switch" ? 3 : 4
      for (let failOnWrite = 1; failOnWrite <= writeCount; failOnWrite += 1) {
        const store = failingStore(baseline, { failOnWrite })
        expect(() => persistProjectActivation(requestFor(store))).toThrow(
          `storage write ${failOnWrite} failed`
        )

        expect(readCurrentEditorProjectId(store)).toBe(previous.project.id)
        const storedPrevious = readPersistedEditorProject(
          previous.project.id,
          store
        )
        expect(storedPrevious?.project.id).toBe(previous.project.id)
        expect(storedPrevious?.snapshot.fillColor).toBe(
          previous.snapshot.fillColor
        )
        expect(storedPrevious?.snapshot).toEqual(previous.snapshot)
        if (failOnWrite === 1) {
          expect(
            store.getItem(editorProjectStorageKey(previous.project.id))
          ).toBe(previous.raw)
        }

        const retryStore = cloneStorage(store)
        const retried = persistProjectActivation(requestFor(retryStore))
        expect(retried.kind).toBe(kind)
        expect(retried.project.id).not.toBe(previous.project.id)
        expect(readCurrentEditorProjectId(retryStore)).toBe(retried.project.id)
        expect(
          readPersistedEditorProject(previous.project.id, retryStore)?.snapshot
        ).toEqual(previous.snapshot)
        expect(
          readPersistedEditorProject(retried.project.id, retryStore)?.snapshot
            .fillColor
        ).toBe("#ff0066")
      }
    }
  )

  it("duplicates the latest saved artwork and keeps the copy suffix on long names", () => {
    const store = createMemoryStorage()
    const previous = seedPreviousProject(store)
    const source = createProjectMetadata("x".repeat(80))
    const saved = writePersistedEditorDocument(
      validSnapshot("#abcdef"),
      source,
      store
    )
    const copy = persistProjectActivation({
      kind: "duplicate",
      projectId: source.id,
      outgoing: previous,
      store,
    })
    expect(copy.project.name).toBe("x".repeat(75) + " copy")
    expect(copy.project.id).not.toBe(source.id)
    expect(copy.snapshot.fillColor).toBe("#abcdef")
    expect(readPersistedEditorProject(source.id, store)?.project).toEqual(saved)
  })

  it("makes identity, document, and storage agree after a successful switch", () => {
    const store = createMemoryStorage()
    const previous = seedPreviousProject(store)
    const incomingSnapshot = validSnapshot("#00aa88")
    const incomingProject = createProjectMetadata("Opened project")
    const saved = writePersistedEditorDocument(
      incomingSnapshot,
      incomingProject,
      store
    )
    writePersistedEditorDocument(previous.snapshot, previous.project, store)

    const activated = persistProjectActivation({
      kind: "switch",
      projectId: incomingProject.id,
      outgoing: previous,
      store,
    })

    expect(readCurrentEditorProjectId(store)).toBe(activated.project.id)
    expect(activated.project).toEqual(saved)
    expect(listPersistedEditorProjects(store)).toEqual([
      saved,
      readPersistedEditorProject(previous.project.id, store)?.project,
    ])
    expect(
      readPersistedEditorProject(activated.project.id, store)?.snapshot
    ).toEqual(incomingSnapshot)
    expect(
      readPersistedEditorProject(previous.project.id, store)?.snapshot
    ).toEqual(previous.snapshot)
  })

  it("saves a dirty outgoing snapshot under its own id when a later write fails", () => {
    const baseline = createMemoryStorage()
    const previous = seedPreviousProject(baseline)
    const dirtyOutgoing = validSnapshot("#d1d1d1")
    const incomingSnapshot = validSnapshot("#ff0066")
    const incomingProject = createProjectMetadata("Incoming project")

    for (const failOnWrite of [3, 4]) {
      const store = failingStore(baseline, { failOnWrite })
      expect(() =>
        persistProjectActivation({
          kind: "create",
          incomingSnapshot,
          incomingProject,
          outgoing: {
            snapshot: dirtyOutgoing,
            project: previous.project,
          },
          store,
        })
      ).toThrow(`storage write ${failOnWrite} failed`)

      expect(readCurrentEditorProjectId(store)).toBe(previous.project.id)
      expect(
        readPersistedEditorProject(previous.project.id, store)?.snapshot
      ).toEqual(dirtyOutgoing)
      expect(
        readPersistedEditorProject(previous.project.id, store)?.snapshot
          .fillColor
      ).not.toBe(incomingSnapshot.fillColor)

      if (failOnWrite === 3) {
        expect(readPersistedEditorProject(incomingProject.id, store)).toBeNull()
      } else {
        expect(
          listPersistedEditorProjects(store).some(
            (project) => project.id === incomingProject.id
          )
        ).toBe(true)
      }

      const retryStore = cloneStorage(store)
      const retried = persistProjectActivation({
        kind: "create",
        incomingSnapshot,
        incomingProject: createProjectMetadata("Retry project"),
        outgoing: {
          snapshot: dirtyOutgoing,
          project: previous.project,
        },
        store: retryStore,
      })
      expect(retried.project.id).not.toBe(previous.project.id)
      expect(
        readPersistedEditorProject(previous.project.id, retryStore)?.snapshot
      ).toEqual(dirtyOutgoing)
      expect(
        readPersistedEditorProject(retried.project.id, retryStore)?.snapshot
          .fillColor
      ).toBe(incomingSnapshot.fillColor)
    }
  })
})
