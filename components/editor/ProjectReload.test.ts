// @vitest-environment happy-dom
import { expect, it } from "vitest"
import { createProjectMetadata } from "./EditorDocumentModel"
import { createDefaultEditorSnapshot } from "./EditorProjectModel"
import { stageReloadEdit, takeReloadEdit } from "./ProjectReload"

it("recovers a pending edit once and only against its original revision", () => {
  const project = createProjectMetadata()
  const snapshot = createDefaultEditorSnapshot()
  const current = { project, snapshot }
  const pending = { project, snapshot: { ...snapshot, extrusionDepth: 14 } }
  stageReloadEdit(pending)
  expect(takeReloadEdit(current)?.extrusionDepth).toBe(14)
  expect(takeReloadEdit(current)).toBeNull()

  stageReloadEdit(pending)
  expect(
    takeReloadEdit({ project: { ...project, updatedAt: "newer" }, snapshot })
  ).toBeNull()
  stageReloadEdit(pending)
  expect(
    takeReloadEdit({ project: { ...project, id: "another" }, snapshot })
  ).toBeNull()
})
