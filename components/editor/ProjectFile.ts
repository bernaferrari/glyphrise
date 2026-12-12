import type { EditorSnapshot } from "./EditorModel"
import {
  createEditorDocumentFile,
  type EditorProjectMetadata,
  MAX_PROJECT_FILE_BYTES,
  normalizeProjectName,
  parseImportedEditorDocument,
  serializeProject,
} from "./EditorDocumentModel"

export async function readProjectFile(file: Pick<File, "size" | "text">) {
  if (file.size > MAX_PROJECT_FILE_BYTES)
    throw new Error("That file is larger than the 5 MB limit.")
  const parsed = parseImportedEditorDocument(JSON.parse(await file.text()))
  if (!parsed) throw new Error("Invalid Glyphrise project file.")
  return parsed
}

/** Open the picker synchronously while the click still has user activation. */
export function pickProjectFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "application/json,.json"
    input.hidden = true
    let timer: number | undefined
    const finish = () => {
      window.clearTimeout(timer)
      window.removeEventListener("focus", onFocus)
      input.remove()
      resolve(input.files?.[0] ?? null)
    }
    // Older browsers may return focus without dispatching cancel.
    const onFocus = () => {
      timer = window.setTimeout(finish, 300)
    }
    input.onchange = finish
    input.oncancel = finish
    window.addEventListener("focus", onFocus, { once: true })
    document.body.appendChild(input)
    input.click()
  })
}

const projectFilename = (project: EditorProjectMetadata, savedAt: string) => {
  const slug = normalizeProjectName(project.name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56)
  return `${slug || "glyphrise-project"}-${savedAt.slice(0, 10)}.json`
}

export const downloadProjectSnapshot = (
  snapshot: EditorSnapshot,
  project: EditorProjectMetadata
) => {
  const documentFile = createEditorDocumentFile(snapshot, project)
  const url = URL.createObjectURL(
    new Blob([serializeProject(documentFile)], {
      type: "application/json",
    })
  )
  const link = document.createElement("a")
  link.href = url
  link.download = projectFilename(documentFile.project, documentFile.savedAt)
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
