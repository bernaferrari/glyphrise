import { describe, expect, it } from "vitest"
import { validSnapshot } from "./projectTestFixtures"
import {
  createEditorDocumentFile,
  createProjectMetadata,
  isPersistedEditorSnapshot,
  normalizeProjectName,
  parseEditorDocument,
  parseEditorDocumentSnapshot,
} from "./EditorDocumentModel"
import { createBlankEditorSnapshot } from "./EditorProjectModel"

describe("EditorDocumentModel", () => {
  it("rejects project files from unsupported schema versions", () => {
    const snapshot = validSnapshot()

    expect(isPersistedEditorSnapshot(snapshot)).toBe(true)
    expect(parseEditorDocumentSnapshot({ version: 2, snapshot })).toBeNull()
  })

  it("preserves named project metadata", () => {
    const project = createProjectMetadata(
      "Launch icon",
      "2026-08-09T12:00:00.000Z"
    )
    const documentFile = createEditorDocumentFile(validSnapshot(), project)
    const parsed = parseEditorDocument(documentFile)

    expect(parsed?.project.id).toBe(project.id)
    expect(parsed?.project.name).toBe("Launch icon")
    expect(parsed?.snapshot.shapes[0].iconName).toBe("Heart")
  })

  it("creates a genuinely blank project from the example snapshot", () => {
    const base = validSnapshot()
    base.shapes.push({ ...base.shapes[0], id: "clip-2", time: 4 })
    base.tracks = [
      {
        id: "scale",
        name: "Scale",
        color: "#fff",
        min: 0,
        max: 2,
        defaultValue: 1,
        keyframes: [
          { id: "scale-1", time: 1, value: 1.5, easing: "ease-in-out" },
        ],
      },
    ]

    const blank = createBlankEditorSnapshot(base)
    expect(blank.shapes).toHaveLength(1)
    expect(blank.shapes[0].time).toBe(0)
    expect(blank.shapes[0].transitionType).toBe("cut")
    expect(blank.tracks[0].keyframes).toEqual([])
  })

  it("normalizes empty and overly long project names", () => {
    expect(normalizeProjectName("   ")).toBe("Untitled")
    expect(normalizeProjectName(`  My   icon  `)).toBe("My icon")
    expect(normalizeProjectName("a".repeat(100))).toHaveLength(80)
  })

  it("requires every clip to use the current transition schema", () => {
    const snapshot = validSnapshot()
    delete (snapshot.shapes[0] as Partial<(typeof snapshot.shapes)[number]>)
      .transitionType

    const project = createProjectMetadata("Current schema")
    expect(
      parseEditorDocumentSnapshot({
        ...createEditorDocumentFile(validSnapshot(), project),
        snapshot,
      })
    ).toBeNull()
  })

  it("rejects unsupported file versions and incomplete snapshots", () => {
    expect(
      parseEditorDocumentSnapshot({ version: 0, snapshot: validSnapshot() })
    ).toBeNull()
    expect(
      parseEditorDocumentSnapshot({ ...validSnapshot(), materialSettings: {} })
    ).toBeNull()
  })

  it("enforces the editor's supported duration range", () => {
    const snapshot = validSnapshot()

    snapshot.duration = 30
    expect(isPersistedEditorSnapshot(snapshot)).toBe(true)

    snapshot.duration = 30.001
    expect(isPersistedEditorSnapshot(snapshot)).toBe(false)

    snapshot.duration = 0.499
    expect(isPersistedEditorSnapshot(snapshot)).toBe(false)
  })

  it("rejects unsafe SVG content nested in a project", () => {
    const snapshot = validSnapshot()
    snapshot.shapes[0].svgContent = `<svg onload="alert(1)"><path d="M0 0h1v1z"/></svg>`
    const documentFile = createEditorDocumentFile(
      validSnapshot(),
      createProjectMetadata()
    )

    expect(
      parseEditorDocumentSnapshot({ ...documentFile, snapshot })
    ).toBeNull()
  })

  it("rejects non-finite values and oversized collections", () => {
    const documentFile = createEditorDocumentFile(
      validSnapshot(),
      createProjectMetadata()
    )
    expect(
      parseEditorDocumentSnapshot({
        ...documentFile,
        snapshot: { ...validSnapshot(), duration: Infinity },
      })
    ).toBeNull()
    expect(
      parseEditorDocumentSnapshot({
        ...documentFile,
        snapshot: {
          ...validSnapshot(),
          tracks: Array.from({ length: 33 }, (_, index) => ({
            id: `track-${index}`,
            name: "Track",
            color: "#fff",
            min: 0,
            max: 1,
            defaultValue: 0,
            keyframes: [],
          })),
        },
      })
    ).toBeNull()
  })
})
