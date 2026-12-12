import { expect, it, vi } from "vitest"
import {
  createEditorDocumentFile,
  createProjectMetadata,
  MAX_PROJECT_FILE_BYTES,
  serializeProject,
} from "./EditorDocumentModel"
import { readProjectFile } from "./ProjectFile"
import { validSnapshot } from "./projectTestFixtures"

it("checks the file size before reading a project", async () => {
  const text = vi.fn()
  await expect(
    readProjectFile({ size: MAX_PROJECT_FILE_BYTES + 1, text })
  ).rejects.toThrow("5 MB")
  expect(text).not.toHaveBeenCalled()
})

it("opens a portable file with a fresh identity and its original artwork", async () => {
  const original = createEditorDocumentFile(
    validSnapshot("#abcdef"),
    createProjectMetadata("Logo")
  )
  const raw = serializeProject(original)
  const copy = await readProjectFile({
    size: raw.length,
    text: async () => raw,
  })
  expect(copy.project.id).not.toBe(original.project.id)
  expect(copy.snapshot).toEqual(original.snapshot)
})
