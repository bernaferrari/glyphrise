import {
  EDITOR_DOCUMENT_VERSION,
  MAX_PROJECT_FILE_BYTES,
  parseEditorDocument,
  type ParsedEditorDocument,
} from "./EditorDocumentModel"

const RELOAD_KEY = "glyphrise.editor.reload.v1"

// A pagehide IndexedDB transaction can be interrupted before it commits.
// Keep a tab-local copy of the edit and its *base* revision for one reload.
export function stageReloadEdit(document: ParsedEditorDocument) {
  try {
    const raw = JSON.stringify({
      version: EDITOR_DOCUMENT_VERSION,
      ...document,
    })
    if (new TextEncoder().encode(raw).length <= MAX_PROJECT_FILE_BYTES)
      window.sessionStorage.setItem(RELOAD_KEY, raw)
  } catch {
    // Storage may be disabled or full. The normal autosave still runs.
  }
}

export function takeReloadEdit(current: ParsedEditorDocument | null) {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_KEY)
    if (!raw) return null
    window.sessionStorage.removeItem(RELOAD_KEY)
    if (!current) return null
    const edit = parseEditorDocument(JSON.parse(raw))
    // The save may have finished, or another tab may have edited the file.
    if (
      edit?.project.id === current.project.id &&
      edit.project.updatedAt === current.project.updatedAt
    )
      return edit.snapshot
  } catch {
    // Ignore an unavailable or unreadable recovery copy.
  }
  return null
}
