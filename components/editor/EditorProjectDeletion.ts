import type { EditorSnapshot } from "./EditorModel"
import {
  discardUnlistedProject,
  isProjectListed,
  editorProjectStorageKey,
  listPersistedEditorProjects,
  readCurrentEditorProjectId,
  readPersistedEditorDocument,
  readPersistedEditorProject,
  writeCurrentEditorProjectId,
  writeEditorProjectDocument,
  writePersistedEditorDocument,
} from "./ProjectRepository"
import {
  EDITOR_RECENT_PROJECTS_KEY,
  PENDING_DELETION_KEY,
  type EditorProjectStore,
} from "./ProjectStorage"
import { type EditorProjectMetadata } from "./EditorDocumentModel"

export const flushAutosaveIfAllowed = (
  snapshot: EditorSnapshot,
  project: EditorProjectMetadata,
  blockedIds: readonly string[],
  store: EditorProjectStore
) => {
  if (blockedIds.includes(project.id)) {
    return { wrote: false, project }
  }
  return {
    wrote: true,
    project: writePersistedEditorDocument(snapshot, project, store),
  }
}

// The journal is written before changing identity. Repair only deletes the old
// document after the replacement became current, so an interrupted activation
// cannot destroy the project the user still has open.
export const repairPendingProjectDeletion = (store: EditorProjectStore) => {
  try {
    const raw = store.getItem(PENDING_DELETION_KEY)
    if (!raw) return true
    const { deletingId, replacementId } = JSON.parse(raw) as {
      deletingId: string
      replacementId: string
    }
    if (!deletingId || !replacementId || deletingId === replacementId)
      return false
    if (readCurrentEditorProjectId(store) !== replacementId) {
      store.removeItem(PENDING_DELETION_KEY)
      return true
    }
    const replacement = readPersistedEditorProject(replacementId, store)
    if (!replacement) return false
    const remaining = listPersistedEditorProjects(store).filter(
      (p) => p.id !== deletingId && p.id !== replacementId
    )
    store.setItem(
      EDITOR_RECENT_PROJECTS_KEY,
      JSON.stringify([replacement.project, ...remaining])
    )
    store.removeItem(editorProjectStorageKey(deletingId))
    store.removeItem(PENDING_DELETION_KEY)
    return true
  } catch {
    return false
  }
}

export const persistInactiveProjectDeletion = (
  deleting: EditorProjectMetadata,
  store: EditorProjectStore
) => {
  if (!repairPendingProjectDeletion(store))
    throw new Error("Deletion cleanup is incomplete. Reopen Files to retry.")
  const projectId = deleting.id
  const saved = readPersistedEditorProject(projectId, store)
  if (saved?.project.updatedAt !== deleting.updatedAt)
    throw new Error(
      "This file changed in another tab. Reopen Files to review it before deleting."
    )
  const replacementId = readCurrentEditorProjectId(store)
  if (!replacementId || replacementId === projectId)
    throw new Error("Open a replacement project before deleting this file.")
  store.setItem(
    PENDING_DELETION_KEY,
    JSON.stringify({ deletingId: projectId, replacementId })
  )
  return {
    cleanupComplete: repairPendingProjectDeletion(store),
    projects: listPersistedEditorProjects(store),
  }
}

export const persistCurrentProjectDeletion = ({
  deleting,
  replacement,
  store,
}: {
  deleting: EditorProjectMetadata
  replacement: {
    snapshot: EditorSnapshot
    project: EditorProjectMetadata
  }
  store: EditorProjectStore
}): {
  snapshot: EditorSnapshot
  project: EditorProjectMetadata
  blockedAutosaveIds: string[]
  cleanupComplete: boolean
} => {
  const replacementListed = isProjectListed(replacement.project.id, store)
  let replacementWritten = false

  try {
    const replacementDocument = replacementListed
      ? readPersistedEditorProject(replacement.project.id, store)
      : writeEditorProjectDocument(
          replacement.snapshot,
          replacement.project,
          store
        )
    if (!replacementDocument)
      throw new Error("The replacement project could not be opened.")
    replacementWritten = !replacementListed
    if (!repairPendingProjectDeletion(store))
      throw new Error(
        "Finish the previous deletion by reopening Files before deleting another project."
      )
    store.setItem(
      PENDING_DELETION_KEY,
      JSON.stringify({
        deletingId: deleting.id,
        replacementId: replacementDocument.project.id,
      })
    )
    writeCurrentEditorProjectId(replacementDocument.project.id, store)
    const blockedAutosaveIds = [deleting.id]
    const cleanupComplete = repairPendingProjectDeletion(store)
    return {
      snapshot: replacementDocument.snapshot,
      project: replacementDocument.project,
      blockedAutosaveIds,
      cleanupComplete,
    }
  } catch (error) {
    if (replacementWritten && replacement.project.id !== deleting.id) {
      discardUnlistedProject(replacement.project.id, store)
    }
    throw error
  }
}

export const chooseDeletionReplacement = ({
  deletingId,
  store,
  createBlank,
}: {
  deletingId: string
  store: EditorProjectStore
  createBlank: () => {
    snapshot: EditorSnapshot
    project: EditorProjectMetadata
  }
}) => {
  for (const project of listPersistedEditorProjects(store)) {
    if (project.id === deletingId) continue
    const document = readPersistedEditorProject(project.id, store)
    if (document) return document
  }
  return createBlank()
}

export const readRestoredEditorDocument = (store: EditorProjectStore) => {
  const cleanupComplete = repairPendingProjectDeletion(store)
  const document = readPersistedEditorDocument(store)
  return {
    cleanupComplete,
    projectId: document?.project.id ?? readCurrentEditorProjectId(store),
    document,
  }
}
