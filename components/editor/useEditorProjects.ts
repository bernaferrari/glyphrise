"use client"

import { useRef, useState } from "react"
import type { EditorDocumentStore } from "./EditorDocumentStore"
import { type EditorSnapshot, MAX_UNDO_STEPS } from "./EditorModel"
import {
  createProjectMetadata,
  normalizeProjectName,
} from "./EditorDocumentModel"
import {
  applySuccessfulBackup,
  createProjectActionError,
  type ProjectActionError,
  type ProjectActionKind,
} from "./EditorProjectStatus"
import { useEditorHistory } from "./useEditorHistory"
import { createBlankEditorSnapshot } from "./EditorProjectModel"
import {
  downloadProjectSnapshot,
  pickProjectFile,
  readProjectFile,
} from "./ProjectFile"
import { useProjectPersistence } from "./useProjectPersistence"
import {
  createStarterEditorSnapshot,
  createImportedEditorSnapshot,
} from "./StarterProjectModel"

type EditorProjectsOptions = {
  store: EditorDocumentStore
  document: EditorSnapshot
  onRestore: (snapshot: EditorSnapshot) => void
  isInputDragActive: () => boolean
}

/** Coordinates file commands with the editor's history and dialog state. */
export function useEditorProjects({
  store,
  document: snapshot,
  onRestore,
  isInputDragActive,
}: EditorProjectsOptions) {
  const initial = useRef(snapshot)
  const [newProjectDialogOpen, setNewProjectDialogOpen] = useState(false)
  const [projectActionError, setProjectActionError] =
    useState<ProjectActionError | null>(null)

  const restoreSnapshot = (next: EditorSnapshot) => {
    onRestore(next)
    store.replace(next)
  }
  const history = useEditorHistory({
    snapshot,
    canRecord: snapshot.shapes.length > 0,
    maxSize: MAX_UNDO_STEPS,
    isInputDragActive,
    onRestore: restoreSnapshot,
  })

  const cleanupWarning = () => {
    const message =
      "Your open project is safe. Deletion cleanup is incomplete. Reopen Files to retry."
    setProjectActionError(createProjectActionError("delete", message))
    return false
  }
  const {
    project,
    recentProjects,
    status,
    report,
    activate,
    refresh,
    remove,
    rename,
  } = useProjectPersistence({
    store,
    snapshot,
    onIncompleteCleanup: cleanupWarning,
    onOpen: (next) => {
      restoreSnapshot(next)
      history.resetHistory(next, true)
    },
  })

  const openProjects = async () => {
    try {
      if (await refresh()) setProjectActionError(null)
      else cleanupWarning()
    } catch (error) {
      report(
        "error",
        error instanceof Error
          ? error.message
          : "Could not save the current project."
      )
    }
    setNewProjectDialogOpen(true)
  }

  const runDialogAction = async (
    action: ProjectActionKind,
    operation: () => Promise<void | boolean>
  ) => {
    try {
      if ((await operation()) === false) return cleanupWarning()
      setProjectActionError(null)
      if (action !== "delete") setNewProjectDialogOpen(false)
      return true
    } catch (error) {
      const reason = error instanceof Error ? `: ${error.message}` : "."
      setProjectActionError(
        createProjectActionError(
          action,
          `Could not ${action} the project${reason}`
        )
      )
      return false
    }
  }

  const createNewProject = (
    kind: "blank" | "example",
    requestedName: string,
    starterId?: string,
    svgContent?: string
  ) =>
    runDialogAction("create", async () => {
      const base = initial.current
      const incomingSnapshot = svgContent
        ? createImportedEditorSnapshot(base, svgContent)
        : starterId
          ? createStarterEditorSnapshot(base, starterId)
          : kind === "example"
            ? base
            : createBlankEditorSnapshot(base)
      const name =
        requestedName || (kind === "example" ? "Example" : "Untitled")
      await activate(
        {
          kind: "create",
          incomingSnapshot,
          incomingProject: createProjectMetadata(name),
        },
        "created and saved locally."
      )
    })

  const renameProject = async (name: string) => {
    const normalized = normalizeProjectName(name)
    if (normalized === project.name) return
    try {
      await rename(normalized)
    } catch (error) {
      report(
        "error",
        error instanceof Error ? error.message : "Could not rename the project."
      )
    }
  }

  const openRecentProject = async (projectId: string) => {
    try {
      if (projectId !== project.id)
        await activate({ kind: "switch", projectId }, "opened.")
      setNewProjectDialogOpen(false)
    } catch (error) {
      report(
        "error",
        error instanceof Error
          ? `Could not open the project: ${error.message}`
          : "Could not open the project."
      )
    }
  }
  const duplicateRecentProject = (projectId: string) =>
    runDialogAction("duplicate", async () => {
      await activate({ kind: "duplicate", projectId }, "created and opened.")
    })

  const deleteRecentProject = async (projectId: string) => {
    const deleting = recentProjects.find(
      (candidate) => candidate.id === projectId
    )
    if (!deleting) return false
    return runDialogAction("delete", () => remove(deleting))
  }

  const importCopy = (next: Awaited<ReturnType<typeof readProjectFile>>) =>
    activate(
      {
        kind: "import",
        incomingSnapshot: next.snapshot,
        incomingProject: next.project,
      },
      "imported and saved locally."
    )
  const openProjectFile = async () => {
    try {
      const file = await pickProjectFile()
      if (!file) return
      const next = await readProjectFile(file)
      await importCopy(next)
    } catch (error) {
      report(
        "error",
        error instanceof Error ? error.message : "Could not open that file."
      )
    }
  }

  const saveProjectFile = () => {
    try {
      downloadProjectSnapshot(store.get(), project)
      const next = applySuccessfulBackup({
        persistStatus: status.state,
        persistMessage: status.message,
      })
      report(next.persistStatus, next.persistMessage)
    } catch (error) {
      report(
        "error",
        error instanceof Error
          ? `Download failed: ${error.message}`
          : "Download failed. Try again."
      )
    }
  }

  return {
    ...history,
    snapshot,
    newProject: openProjects,
    createNewProject,
    newProjectDialogOpen,
    setNewProjectDialogOpen,
    projectActionError,
    openRecentProject,
    duplicateRecentProject,
    deleteRecentProject,
    recentProjects,
    openProjectFile,
    importCopy,
    saveProjectFile,
    project,
    renameProject,
    projectStatus: status.state,
    projectStatusMessage: status.message,
  }
}
