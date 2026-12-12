// @vitest-environment happy-dom
import { act, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createEditorDocumentStore } from "./EditorDocumentStore"
import { readPersistedEditorDocument } from "./ProjectRepository"
import { validSnapshot } from "./projectTestFixtures"
import * as storage from "./ProjectStorage"
import { useEditorProjects } from "./useEditorProjects"

vi.mock(import("./ProjectStorage"), async (original) => ({
  ...(await original()),
  getDefaultProjectStore: () => window.localStorage,
  withProjectStorage: vi.fn(),
}))

const transact = vi.mocked(storage.withProjectStorage)
let root: ReturnType<typeof createRoot>
let projects: ReturnType<typeof useEditorProjects>
let store: ReturnType<typeof createEditorDocumentStore>

function Editor() {
  const document = useSyncExternalStore(store.subscribe, store.get)
  projects = useEditorProjects({
    store,
    document,
    onRestore: () => {},
    isInputDragActive: () => false,
  })
  return null
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  window.localStorage.clear()
  transact
    .mockReset()
    .mockImplementation(async (operation) => operation(window.localStorage))
  store = createEditorDocumentStore(validSnapshot("#112233"))
  root = createRoot(document.createElement("div"))
  await act(async () => root.render(<Editor />))
  expect(projects.projectStatus).toBe("saved")
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

it("keeps the current document and undo history until project creation commits", async () => {
  const original = projects.project
  act(() => store.set("fillColor", "#abcdef"))
  expect(projects.canUndo).toBe(true)
  transact.mockRejectedValueOnce(new Error("Quota exceeded"))
  await act(async () => {
    expect(await projects.createNewProject("blank", "New file")).toBe(false)
  })
  expect(projects.projectActionError?.message).toContain("Quota exceeded")
  expect(projects.project).toEqual(original)
  expect(projects.snapshot.fillColor).toBe("#abcdef")
  expect(projects.canUndo).toBe(true)
  await act(async () => {
    expect(await projects.createNewProject("blank", "New file")).toBe(true)
  })
  expect(projects.project.name).toBe("New file")
  expect(projects.canUndo).toBe(false)
  expect(projects.projectActionError).toBeNull()
  await act(async () => projects.openRecentProject(original.id))
  expect(projects.snapshot.fillColor).toBe("#abcdef")
})

it("keeps edits made during a pending write dirty until their own save", async () => {
  const commit = Promise.withResolvers<void>()
  transact.mockImplementationOnce(async (operation) => {
    const written = operation(window.localStorage)
    await commit.promise
    return written
  })
  const renaming = projects.renameProject("Renamed")
  act(() => store.set("fillColor", "#abcdef"))
  await act(async () => {
    commit.resolve()
    await renaming
  })
  expect(projects.project.name).toBe("Renamed")
  expect(projects.projectStatus).toBe("saving")
  expect(readPersistedEditorDocument()?.snapshot.fillColor).toBe("#112233")
  await act(async () => projects.newProject())
  expect(projects.projectStatus).toBe("saved")
  expect(readPersistedEditorDocument()?.snapshot.fillColor).toBe("#abcdef")
})
