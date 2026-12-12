import type { EditorSnapshot } from "./EditorModel"
import {
  createEditorDocumentFile,
  isProjectMetadata,
  parseEditorDocument,
  serializeProject,
  type EditorProjectMetadata,
  type ParsedEditorDocument,
} from "./EditorDocumentModel"
import {
  EDITOR_PROJECT_KEY_PREFIX,
  EDITOR_CURRENT_PROJECT_KEY,
  EDITOR_RECENT_PROJECTS_KEY,
  getDefaultProjectStore,
  type EditorProjectStore,
} from "./ProjectStorage"

const parseStoredDocument = (raw: string | null) => {
  if (!raw) return null
  // Older versions wrote oversized local projects. Let their owners reopen
  // and reduce them. New writes and external imports enforce the file limit.
  return parseEditorDocument(JSON.parse(raw))
}

type ProjectReader = Pick<EditorProjectStore, "getItem">

export const editorProjectStorageKey = (projectId: string) =>
  `${EDITOR_PROJECT_KEY_PREFIX}${projectId}`

/** Check inside the write transaction. Reading only metadata avoids a second
 * pass through every SVG in an already validated project on each autosave. */
export function assertProjectRevision(
  project: EditorProjectMetadata,
  store: ProjectReader
) {
  const raw = store.getItem(editorProjectStorageKey(project.id))
  const saved = raw ? JSON.parse(raw)?.project : null
  if (saved?.updatedAt !== project.updatedAt)
    throw new Error(
      "This project changed in another tab. Download a copy of your edits before reloading."
    )
}

export const readCurrentEditorProjectId = (
  store: ProjectReader = getDefaultProjectStore()
) => store.getItem(EDITOR_CURRENT_PROJECT_KEY)

export const listPersistedEditorProjects = (
  store: ProjectReader = getDefaultProjectStore()
): EditorProjectMetadata[] => {
  try {
    const raw = store.getItem(EDITOR_RECENT_PROJECTS_KEY)
    if (!raw) return []
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value
      .filter(isProjectMetadata)
      .filter((project) => store.getItem(editorProjectStorageKey(project.id)))
  } catch {
    return []
  }
}

export const isProjectListed = (projectId: string, store: EditorProjectStore) =>
  listPersistedEditorProjects(store).some((project) => project.id === projectId)

export const discardUnlistedProject = (
  projectId: string,
  store: EditorProjectStore
) => {
  if (isProjectListed(projectId, store)) return
  store.removeItem(editorProjectStorageKey(projectId))
}

export const writeEditorProjectDocument = (
  snapshot: EditorSnapshot,
  project: EditorProjectMetadata,
  store: EditorProjectStore
) => {
  const documentFile = createEditorDocumentFile(snapshot, project)
  store.setItem(
    editorProjectStorageKey(project.id),
    serializeProject(documentFile)
  )
  return documentFile
}

export const writeEditorProjectIndex = (
  project: EditorProjectMetadata,
  store: EditorProjectStore,
  outgoing?: EditorProjectMetadata
) => {
  const next = [
    project,
    ...(outgoing ? [outgoing] : []),
    ...listPersistedEditorProjects(store).filter(
      (item) => item.id !== project.id && item.id !== outgoing?.id
    ),
  ]
  store.setItem(EDITOR_RECENT_PROJECTS_KEY, JSON.stringify(next))
  return next
}

export const writeCurrentEditorProjectId = (
  projectId: string,
  store: EditorProjectStore
) => {
  store.setItem(EDITOR_CURRENT_PROJECT_KEY, projectId)
}

export const readPersistedEditorProject = (
  projectId: string,
  store: ProjectReader = getDefaultProjectStore()
) => {
  try {
    return parseStoredDocument(
      store.getItem(editorProjectStorageKey(projectId))
    )
  } catch {
    return null
  }
}

export const deletePersistedEditorProject = (
  projectId: string,
  store: EditorProjectStore
) => {
  store.removeItem(editorProjectStorageKey(projectId))
  const nextRecent = listPersistedEditorProjects(store).filter(
    (project) => project.id !== projectId
  )
  if (nextRecent.length > 0) {
    store.setItem(EDITOR_RECENT_PROJECTS_KEY, JSON.stringify(nextRecent))
  } else {
    store.removeItem(EDITOR_RECENT_PROJECTS_KEY)
  }
  if (store.getItem(EDITOR_CURRENT_PROJECT_KEY) === projectId) {
    store.removeItem(EDITOR_CURRENT_PROJECT_KEY)
  }
  return nextRecent
}

export const readPersistedEditorDocument = (
  store: ProjectReader = getDefaultProjectStore()
): ParsedEditorDocument | null => {
  try {
    const projectId = store.getItem(EDITOR_CURRENT_PROJECT_KEY)
    if (projectId) {
      const current = readPersistedEditorProject(projectId, store)
      if (current) return current
    }
  } catch {
    return null
  }
  return null
}

export const writePersistedEditorDocument = (
  snapshot: EditorSnapshot,
  project: EditorProjectMetadata,
  store: EditorProjectStore
) => {
  const documentFile = writeEditorProjectDocument(snapshot, project, store)
  writeEditorProjectIndex(documentFile.project, store)
  writeCurrentEditorProjectId(project.id, store)
  return documentFile.project
}
