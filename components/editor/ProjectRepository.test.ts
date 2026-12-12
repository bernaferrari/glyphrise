import { describe, expect, it } from "vitest"
import { createMemoryStorage, validSnapshot } from "./projectTestFixtures"
import {
  createEditorDocumentFile,
  createProjectMetadata,
  parseEditorDocument,
  parseImportedEditorDocument,
} from "./EditorDocumentModel"
import {
  assertProjectRevision,
  deletePersistedEditorProject,
  listPersistedEditorProjects,
  readPersistedEditorDocument,
  readPersistedEditorProject,
  writePersistedEditorDocument,
} from "./ProjectRepository"

describe("ProjectRepository", () => {
  it("rejects writes based on superseded or deleted revisions", () => {
    const storage = createMemoryStorage()
    const first = writePersistedEditorDocument(
      validSnapshot(),
      createProjectMetadata(),
      storage
    )
    expect(() => assertProjectRevision(first, storage)).not.toThrow()
    const second = writePersistedEditorDocument(
      validSnapshot("#abcdef"),
      first,
      storage
    )
    expect(() => assertProjectRevision(first, storage)).toThrow("another tab")
    expect(() => assertProjectRevision(second, storage)).not.toThrow()
    deletePersistedEditorProject(second.id, storage)
    expect(() => assertProjectRevision(second, storage)).toThrow("another tab")
  })
  it("parses imported documents as a fresh local copy", () => {
    const storage = createMemoryStorage()
    const sourceProject = createProjectMetadata(
      "Launch icon",
      "2026-08-09T12:00:00.000Z"
    )
    const documentFile = createEditorDocumentFile(
      validSnapshot(),
      sourceProject
    )
    const imported = parseImportedEditorDocument(documentFile)

    expect(imported?.project.id).not.toBe(sourceProject.id)
    expect(imported?.project.name).toBe("Launch icon (imported copy)")
    expect(imported?.snapshot).toEqual(
      parseEditorDocument(documentFile)?.snapshot
    )

    writePersistedEditorDocument(validSnapshot(), sourceProject, storage)
    writePersistedEditorDocument(imported!.snapshot, imported!.project, storage)
    expect(
      readPersistedEditorProject(sourceProject.id, storage)?.project.id
    ).toBe(sourceProject.id)
    expect(listPersistedEditorProjects(storage)).toHaveLength(2)
  })

  it("keeps recent projects isolated and restores the active project", () => {
    const storage = createMemoryStorage()
    const first = createProjectMetadata("First project")
    const second = createProjectMetadata("Second project")
    const firstSnapshot = validSnapshot()
    const secondSnapshot = validSnapshot()
    secondSnapshot.fillColor = "#ff0066"

    writePersistedEditorDocument(firstSnapshot, first, storage)
    writePersistedEditorDocument(secondSnapshot, second, storage)

    expect(
      readPersistedEditorProject(first.id, storage)?.snapshot.fillColor
    ).toBe("#ffffff")
    expect(
      readPersistedEditorProject(second.id, storage)?.snapshot.fillColor
    ).toBe("#ff0066")
    expect(readPersistedEditorDocument(storage)?.project.id).toBe(second.id)
    expect(
      listPersistedEditorProjects(storage).map((project) => project.name)
    ).toEqual(["Second project", "First project"])

    deletePersistedEditorProject(second.id, storage)
    expect(readPersistedEditorProject(second.id, storage)).toBeNull()
    expect(readPersistedEditorDocument(storage)).toBeNull()
    expect(
      listPersistedEditorProjects(storage).map((project) => project.name)
    ).toEqual(["First project"])
  })

  it("round-trips a 101-clip timeline", () => {
    const storage = createMemoryStorage()
    const snapshot = validSnapshot()
    snapshot.duration = 30
    snapshot.shapes = Array.from({ length: 101 }, (_, i) => ({
      ...snapshot.shapes[0],
      id: `clip-${i}`,
      time: i / 4,
    }))
    writePersistedEditorDocument(snapshot, createProjectMetadata(), storage)
    expect(readPersistedEditorDocument(storage)?.snapshot.shapes).toEqual(
      snapshot.shapes
    )
  })

  it("preserves the readable version if the next edit exceeds 5 MB", () => {
    const storage = createMemoryStorage()
    const snapshot = validSnapshot()
    const project = createProjectMetadata()
    writePersistedEditorDocument(snapshot, project, storage)
    const svgContent =
      "<svg>" + " ".repeat(900_000) + '<path d="M0 0h1v1z"/></svg>'
    const shapes = Array.from({ length: 6 }, (_, i) => ({
      ...snapshot.shapes[0],
      id: String(i),
      time: i,
      svgContent,
    }))
    expect(() =>
      writePersistedEditorDocument({ ...snapshot, shapes }, project, storage)
    ).toThrow("5 MB")
    expect(readPersistedEditorDocument(storage)?.snapshot.shapes).toEqual(
      snapshot.shapes
    )
  })

  it("keeps every saved project discoverable beyond eight entries", () => {
    const storage = createMemoryStorage()
    const projects = Array.from({ length: 12 }, (_, index) =>
      createProjectMetadata(`Project ${index + 1}`)
    )

    projects.forEach((project) =>
      writePersistedEditorDocument(validSnapshot(), project, storage)
    )

    const recentProjects = listPersistedEditorProjects(storage)
    expect(recentProjects).toHaveLength(12)
    expect(recentProjects.map((project) => project.name)).toEqual(
      projects.map((project) => project.name).reverse()
    )
    projects.forEach((project) =>
      expect(readPersistedEditorProject(project.id, storage)?.project.id).toBe(
        project.id
      )
    )
  })
})
