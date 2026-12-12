import type { EditorSnapshot } from "./EditorModel"
import {
  createProjectMetadata,
  normalizeProjectName,
  projectCopyName,
  type EditorProjectMetadata,
} from "./EditorDocumentModel"
import {
  discardUnlistedProject,
  readPersistedEditorProject,
  writeCurrentEditorProjectId,
  writeEditorProjectDocument,
  writeEditorProjectIndex,
} from "./ProjectRepository"
import { type EditorProjectStore } from "./ProjectStorage"
import { repairPendingProjectDeletion } from "./EditorProjectDeletion"
import type { ProjectActionError } from "./EditorProjectStatus"
import { createBlankEditorSnapshot } from "./EditorProjectModel"
import type { MotionRecipe } from "./MotionRecipes"
import { createEditorSnapshotFromRecipe } from "./RecipeModel"

export type ProjectActivationTarget =
  | { kind: "switch" | "duplicate"; projectId: string }
  | {
      kind: "create" | "import"
      incomingSnapshot: EditorSnapshot
      incomingProject: EditorProjectMetadata
    }

export type ProjectActivationKind = ProjectActivationTarget["kind"]

export type ProjectActivationRequest = ProjectActivationTarget & {
  outgoing: {
    snapshot: EditorSnapshot
    project: EditorProjectMetadata
  }
  preserveOutgoing?: boolean
  store: EditorProjectStore
}

export type ProjectActivationResult = {
  kind: ProjectActivationKind
  snapshot: EditorSnapshot
  project: EditorProjectMetadata
}

const persistOutgoingDocument = (
  outgoing: ProjectActivationRequest["outgoing"],
  incomingProjectId: string,
  store: EditorProjectStore
) => {
  if (outgoing.project.id === incomingProjectId) return
  return writeEditorProjectDocument(outgoing.snapshot, outgoing.project, store)
    .project
}

// Resolve the source under the storage lock. A Files dialog can have an
// older copy of a project that another tab has renamed, edited or removed.
const resolveActivationTarget = (request: ProjectActivationRequest) => {
  if ("incomingSnapshot" in request)
    return {
      snapshot: request.incomingSnapshot,
      project: request.incomingProject,
    }

  const source =
    request.kind === "duplicate" &&
    request.projectId === request.outgoing.project.id
      ? request.outgoing
      : readPersistedEditorProject(request.projectId, request.store)
  if (!source) throw new Error("That project is no longer available.")
  if (request.kind === "switch") return source
  return {
    snapshot: source.snapshot,
    project: createProjectMetadata(projectCopyName(source.project.name)),
  }
}

/**
 * Persist the incoming project and switch the stored current identity to it.
 * Writes happen in this order:
 * 1. outgoing document (identity unchanged)
 * 2. incoming document for new projects only
 * 3. recent-project index (identity unchanged)
 * 4. current-project id last
 *
 * The caller must apply the returned snapshot/identity only after this
 * function returns. A thrown write leaves the previous identity in place.
 * An incoming document written before a failed index update is removed so
 * it does not remain as a silent orphan.
 */
export const persistProjectActivation = (
  request: ProjectActivationRequest
): ProjectActivationResult => {
  const store = request.store
  if (!repairPendingProjectDeletion(store))
    throw new Error(
      "Deletion cleanup is incomplete. Reopen Files to retry before switching projects."
    )
  const preserveOutgoing = request.preserveOutgoing !== false
  const target = resolveActivationTarget(request)
  const incomingId = target.project.id
  const outgoing = preserveOutgoing
    ? persistOutgoingDocument(request.outgoing, incomingId, store)
    : undefined

  let incomingWritten = false
  try {
    // Opening existing artwork must not invalidate another tab's revision.
    const incomingDocument =
      request.kind === "switch"
        ? target
        : writeEditorProjectDocument(target.snapshot, target.project, store)
    incomingWritten = request.kind !== "switch"
    writeEditorProjectIndex(incomingDocument.project, store, outgoing)
    writeCurrentEditorProjectId(incomingDocument.project.id, store)

    return {
      kind: request.kind,
      snapshot: incomingDocument.snapshot,
      project: incomingDocument.project,
    }
  } catch (error) {
    if (incomingWritten && incomingId !== request.outgoing.project.id) {
      discardUnlistedProject(incomingId, store)
    }
    throw error
  }
}

export const persistProjectFromTemplate = ({
  baseSnapshot,
  recipe,
  name,
  outgoing,
  store,
}: {
  baseSnapshot: EditorSnapshot
  recipe: MotionRecipe
  name: string
  outgoing: ProjectActivationRequest["outgoing"]
  store: EditorProjectStore
}): ProjectActivationResult => {
  const blank = createBlankEditorSnapshot(baseSnapshot)
  return persistProjectActivation({
    kind: "create",
    incomingSnapshot: createEditorSnapshotFromRecipe(blank, recipe),
    incomingProject: createProjectMetadata(
      normalizeProjectName(name || recipe.name)
    ),
    outgoing,
    store,
  })
}

export const createProjectFromTemplateAction = ({
  baseSnapshot,
  recipe,
  name,
  outgoing,
  undoStack,
  store,
}: {
  baseSnapshot: EditorSnapshot
  recipe: MotionRecipe
  name: string
  outgoing: ProjectActivationRequest["outgoing"]
  undoStack: EditorSnapshot[]
  store: EditorProjectStore
}): {
  ok: boolean
  undoStack: EditorSnapshot[]
  snapshot: EditorSnapshot
  project: EditorProjectMetadata
  actionError: ProjectActionError | null
  persisted?: ProjectActivationResult
} => {
  try {
    const persisted = persistProjectFromTemplate({
      baseSnapshot,
      recipe,
      name,
      outgoing,
      store,
    })
    return {
      ok: true,
      undoStack: [persisted.snapshot],
      snapshot: persisted.snapshot,
      project: persisted.project,
      actionError: null,
      persisted,
    }
  } catch (error) {
    return {
      ok: false,
      undoStack,
      snapshot: outgoing.snapshot,
      project: outgoing.project,
      actionError: {
        surface: "projects-dialog",
        action: "create",
        message:
          error instanceof Error
            ? `Could not create the project: ${error.message}`
            : "Could not create the project.",
      },
    }
  }
}
