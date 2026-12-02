"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { EditorDocumentStore } from "./EditorDocumentStore"
import { EditorSnapshot, MAX_UNDO_STEPS } from "./EditorModel"
import {
  createProjectMetadata,
  downloadProjectSnapshot,
  type EditorProjectMetadata,
  type EditorProjectStore,
  editorProjectStorageKey,
  listPersistedEditorProjects,
  MAX_PROJECT_FILE_BYTES,
  normalizeProjectName,
  parseImportedEditorDocument,
  readPersistedEditorProject,
  writePersistedEditorDocument,
} from "./EditorDocumentModel"
import {
  applySuccessfulBackup,
  chooseDeletionReplacement,
  createProjectActionError,
  flushAutosaveIfAllowed,
  persistCurrentProjectDeletion,
  persistInactiveProjectDeletion,
  repairPendingProjectDeletion,
  persistProjectActivation,
  readRestoredEditorDocument,
  type ProjectActionError,
  type ProjectActivationKind,
} from "./EditorProjectActivation"
import { useEditorHistory } from "./useEditorHistory"
import { createBlankEditorSnapshot } from "./EditorProjectModel"
import { withProjectStorage } from "./ProjectStorage"
import {
  createStarterEditorSnapshot,
  createImportedEditorSnapshot,
} from "./StarterProjectModel"

type EditorProjectsOptions = {
  store: EditorDocumentStore
  document: EditorSnapshot
  /** Editor state outside the document that a restored document resets. */
  onRestore: (snapshot: EditorSnapshot) => void
  isInputDragActive: () => boolean
}

/**
 * The open project and its neighbours: undo history, local autosave, the
 * recent-projects list, and project files on disk.
 */
export function useEditorProjects({
  store,
  document: snapshot,
  onRestore,
  isInputDragActive,
}: EditorProjectsOptions) {
  const [projectStatus, setProjectStatus] = useState<
    "restoring" | "saving" | "saved" | "error"
  >("restoring")
  const [projectStatusMessage, setProjectStatusMessage] = useState(
    "Restoring your last local edit…"
  )
  const [project, setProject] = useState<EditorProjectMetadata>(() =>
    createProjectMetadata("Example project")
  )
  const [recentProjects, setRecentProjects] = useState<EditorProjectMetadata[]>(
    []
  )
  const [newProjectDialogOpen, setNewProjectDialogOpen] = useState(false)
  const [projectActionError, setProjectActionError] =
    useState<ProjectActionError | null>(null)
  const projectRef = useRef(project)
  const hasStoredProject = useRef(false)
  const blockedAutosaveIdsRef = useRef<string[]>([])
  const initialSnapshotRef = useRef(snapshot)

  const persistenceReadyRef = useRef(false)
  const skipNextPersistRef = useRef(false)
  const autosaveTimeoutRef = useRef<number | null>(null)
  const autosavePendingRef = useRef(false)

  const clearAutosaveTimeout = useCallback(() => {
    if (autosaveTimeoutRef.current === null) return
    window.clearTimeout(autosaveTimeoutRef.current)
    autosaveTimeoutRef.current = null
  }, [])

  const assertCurrentRevision = useCallback((storage: EditorProjectStore) => {
    if (!hasStoredProject.current) return
    const current = projectRef.current
    const saved = storage.getItem(editorProjectStorageKey(current.id))
    if (!saved || JSON.parse(saved).project.updatedAt !== current.updatedAt)
      throw new Error(
        "This project changed in another tab. Download a copy of your edits before reloading."
      )
  }, [])

  const markSnapshotPersisted = useCallback(
    (
      persistedSnapshot: EditorSnapshot,
      persistedProject: EditorProjectMetadata
    ) => {
      projectRef.current = persistedProject
      hasStoredProject.current = true
      persistenceReadyRef.current = true
      setProject(persistedProject)
      setRecentProjects(listPersistedEditorProjects())
      if (store.get() !== persistedSnapshot) return false
      clearAutosaveTimeout()
      autosavePendingRef.current = false
      return true
    },
    [store, clearAutosaveTimeout]
  )

  const flushPendingAutosave = useCallback(async () => {
    if (!autosavePendingRef.current || !persistenceReadyRef.current) return
    clearAutosaveTimeout()
    const id = projectRef.current.id
    try {
      const result = await withProjectStorage((storage) => {
        if (projectRef.current.id !== id || !autosavePendingRef.current)
          return null
        assertCurrentRevision(storage)
        const latest = store.get()
        const flushed = flushAutosaveIfAllowed(
          latest,
          projectRef.current,
          blockedAutosaveIdsRef.current,
          storage
        )
        return flushed.wrote ? { latest, project: flushed.project } : null
      })
      if (result && markSnapshotPersisted(result.latest, result.project)) {
        setProjectStatus("saved")
        setProjectStatusMessage("All changes saved locally.")
      }
    } catch (error) {
      setProjectStatus("error")
      setProjectStatusMessage(
        error instanceof Error
          ? `Autosave failed: ${error.message}`
          : "Autosave failed. Download a copy to keep a backup."
      )
    }
  }, [
    store,
    assertCurrentRevision,
    clearAutosaveTimeout,
    markSnapshotPersisted,
  ])

  const restoreSnapshot = (nextSnapshot: EditorSnapshot) => {
    onRestore(nextSnapshot)
    store.replace(nextSnapshot)
  }

  const history = useEditorHistory({
    snapshot,
    canRecord: snapshot.shapes.length > 0,
    maxSize: MAX_UNDO_STEPS,
    isInputDragActive,
    onRestore: restoreSnapshot,
  })

  const persistCurrentProjectNow = async () => {
    const result = await withProjectStorage((storage) => {
      if (hasStoredProject.current && !autosavePendingRef.current) return null
      assertCurrentRevision(storage)
      const latest = store.get()
      return {
        latest,
        project: writePersistedEditorDocument(
          latest,
          projectRef.current,
          storage
        ),
      }
    })
    if (result && markSnapshotPersisted(result.latest, result.project)) {
      setProjectStatus("saved")
      setProjectStatusMessage("All changes saved locally.")
    }
  }

  const openProjects = async () => {
    let repaired = true
    try {
      await persistCurrentProjectNow()
      repaired = await withProjectStorage(repairPendingProjectDeletion)
      if (repaired) setProjectActionError(null)
    } catch (error) {
      setProjectStatus("error")
      setProjectStatusMessage(
        error instanceof Error
          ? error.message
          : "Could not save the current project."
      )
    }
    if (!repaired)
      setProjectActionError(
        createProjectActionError(
          "delete",
          "Deletion cleanup is still incomplete. Your open project is safe; reopen Files to retry."
        )
      )
    setRecentProjects(listPersistedEditorProjects())
    setNewProjectDialogOpen(true)
  }

  const activateProject = async (
    kind: ProjectActivationKind,
    nextSnapshot: EditorSnapshot,
    nextProject: EditorProjectMetadata,
    statusMessage: string
  ) => {
    const persisted = await withProjectStorage((storage) => {
      const saveOutgoing =
        autosavePendingRef.current || !hasStoredProject.current
      if (saveOutgoing) assertCurrentRevision(storage)
      const incoming =
        kind === "switch"
          ? readPersistedEditorProject(nextProject.id, storage)
          : null
      if (kind === "switch" && !incoming)
        throw new Error("That project is no longer available.")
      return persistProjectActivation({
        kind,
        incomingSnapshot: incoming?.snapshot ?? nextSnapshot,
        incomingProject: incoming?.project ?? nextProject,
        outgoing: {
          snapshot: store.get(),
          project: projectRef.current,
        },
        preserveOutgoing: saveOutgoing,
        store: storage,
      })
    })
    skipNextPersistRef.current = true
    restoreSnapshot(persisted.snapshot)
    history.resetHistory(persisted.snapshot, true)
    markSnapshotPersisted(store.get(), persisted.project)
    setProjectStatus("saved")
    setProjectStatusMessage(statusMessage)
  }

  const saveProjectFile = () => {
    if (typeof window === "undefined") return
    try {
      downloadProjectSnapshot(snapshot, project)
      const next = applySuccessfulBackup({
        persistStatus: projectStatus,
        persistMessage: projectStatusMessage,
      })
      setProjectStatus(next.persistStatus)
      setProjectStatusMessage(next.persistMessage)
    } catch (error) {
      if (projectStatus === "error") return
      setProjectStatusMessage(
        error instanceof Error
          ? `Download failed: ${error.message}`
          : "Download failed. Try again."
      )
    }
  }

  const createNewProject = async (
    kind: "blank" | "example",
    requestedName: string,
    starterId?: string,
    svgContent?: string
  ) => {
    const baseSnapshot = initialSnapshotRef.current
    const nextProject = createProjectMetadata(
      normalizeProjectName(
        requestedName || (kind === "example" ? "Example" : "Untitled")
      )
    )
    try {
      const nextSnapshot: EditorSnapshot = svgContent
        ? createImportedEditorSnapshot(baseSnapshot, svgContent)
        : starterId
          ? createStarterEditorSnapshot(baseSnapshot, starterId)
          : kind === "example"
            ? baseSnapshot
            : createBlankEditorSnapshot(baseSnapshot)
      await activateProject(
        "create",
        nextSnapshot,
        nextProject,
        `${nextProject.name} created and saved locally.`
      )
      setProjectActionError(null)
      setNewProjectDialogOpen(false)
      return true
    } catch (error) {
      const message =
        error instanceof Error
          ? `Could not create the project: ${error.message}`
          : "Could not create the project."
      setProjectActionError(createProjectActionError("create", message))
      return false
    }
  }

  const renameProject = async (name: string) => {
    const normalizedName = normalizeProjectName(name)
    if (normalizedName === project.name) return
    try {
      const { latest, nextProject } = await withProjectStorage((storage) => {
        assertCurrentRevision(storage)
        const latest = store.get()
        const nextProject = writePersistedEditorDocument(
          latest,
          { ...projectRef.current, name: normalizedName },
          storage
        )
        return { latest, nextProject }
      })
      if (!markSnapshotPersisted(latest, nextProject)) return
      setProjectStatus("saved")
      setProjectStatusMessage(`Renamed to ${normalizedName}.`)
    } catch (error) {
      setProjectStatus("error")
      setProjectStatusMessage(
        error instanceof Error ? error.message : "Could not rename the project."
      )
    }
  }

  const openRecentProject = async (projectId: string) => {
    if (projectId === project.id) {
      setNewProjectDialogOpen(false)
      setProjectStatusMessage(`${project.name} is already open.`)
      return
    }
    const documentFile = readPersistedEditorProject(projectId)
    if (!documentFile) {
      setProjectStatus("error")
      setProjectStatusMessage(
        "That file is no longer available in this browser."
      )
      setRecentProjects(listPersistedEditorProjects())
      return
    }
    try {
      await activateProject(
        "switch",
        documentFile.snapshot,
        documentFile.project,
        `${documentFile.project.name} opened.`
      )
      setNewProjectDialogOpen(false)
    } catch (error) {
      setProjectStatus("error")
      setProjectStatusMessage(
        error instanceof Error
          ? `Could not open the project: ${error.message}`
          : "Could not open the project."
      )
    }
  }

  const duplicateRecentProject = async (projectId: string) => {
    const documentFile =
      projectId === project.id
        ? { project, snapshot }
        : readPersistedEditorProject(projectId)
    if (!documentFile) {
      setProjectStatus("error")
      setProjectStatusMessage("That file is no longer available to duplicate.")
      setRecentProjects(listPersistedEditorProjects())
      return
    }
    const duplicatedProject = createProjectMetadata(
      `${documentFile.project.name} copy`
    )
    try {
      await activateProject(
        "duplicate",
        documentFile.snapshot,
        duplicatedProject,
        `${duplicatedProject.name} created and opened.`
      )
      setProjectActionError(null)
      setNewProjectDialogOpen(false)
      return true
    } catch (error) {
      const message =
        error instanceof Error
          ? `Could not duplicate the project: ${error.message}`
          : "Could not duplicate the project."
      setProjectActionError(createProjectActionError("duplicate", message))
      return false
    }
  }

  const deleteRecentProject = async (projectId: string) => {
    const deleting = recentProjects.find(
      (candidate) => candidate.id === projectId
    )
    if (!deleting) return false

    try {
      const deletingCurrentProject = project.id === projectId
      if (!deletingCurrentProject) {
        const deletion = await withProjectStorage((storage) =>
          persistInactiveProjectDeletion(projectId, storage)
        )
        setRecentProjects(deletion.projects)
        if (!deletion.cleanupComplete) {
          const message =
            "Your open file is safe. Deletion cleanup is incomplete; reopen Files or reload to retry."
          setProjectStatusMessage(message)
          setProjectActionError(createProjectActionError("delete", message))
          return false
        }
        if (projectStatus === "saved")
          setProjectStatusMessage(`${deleting.name} deleted from this device.`)
        setProjectActionError(null)
        return true
      }

      const deleted = await withProjectStorage((storage) => {
        assertCurrentRevision(storage)
        const replacement = chooseDeletionReplacement({
          store: storage,
          deletingId: projectId,
          createBlank: () => ({
            snapshot: createBlankEditorSnapshot(initialSnapshotRef.current),
            project: createProjectMetadata(),
          }),
        })
        return persistCurrentProjectDeletion({
          deleting,
          replacement,
          store: storage,
        })
      })
      const openedExisting = recentProjects.some(
        (candidate) => candidate.id === deleted.project.id
      )
      blockedAutosaveIdsRef.current = [
        ...blockedAutosaveIdsRef.current,
        ...deleted.blockedAutosaveIds,
      ]
      skipNextPersistRef.current = true
      restoreSnapshot(deleted.snapshot)
      history.resetHistory(deleted.snapshot, true)
      markSnapshotPersisted(store.get(), deleted.project)
      const cleanupMessage = `${deleted.project.name} opened safely. Deletion cleanup is incomplete; reopen Files or reload to retry.`
      setProjectStatus("saved")
      setProjectStatusMessage(
        !deleted.cleanupComplete
          ? cleanupMessage
          : openedExisting
            ? `${deleting.name} deleted. ${deleted.project.name} opened.`
            : `${deleting.name} deleted. A new blank project is ready.`
      )
      setProjectActionError(
        deleted.cleanupComplete
          ? null
          : createProjectActionError("delete", cleanupMessage)
      )
      return deleted.cleanupComplete
    } catch (error) {
      const message =
        error instanceof Error
          ? `Could not delete the project: ${error.message}`
          : "Could not delete the project."
      setProjectActionError(createProjectActionError("delete", message))
      return false
    }
  }

  const openProjectFile = () => {
    if (typeof window === "undefined") return
    // Keep the native picker in the click gesture. Activation persists pending
    // outgoing edits in the same transaction as the imported file.
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "application/json,.json"
    input.className = "hidden"
    const cleanupInput = () => {
      input.removeEventListener("cancel", cleanupInput)
      window.removeEventListener("focus", handleWindowFocus)
      input.remove()
    }
    const handleWindowFocus = () => {
      // Fallback for browsers that do not fire the input `cancel` event.
      window.setTimeout(() => {
        if (!input.files?.length) cleanupInput()
      }, 300)
    }
    input.addEventListener("cancel", cleanupInput, { once: true })
    window.addEventListener("focus", handleWindowFocus, { once: true })
    input.onchange = () => {
      const file = input.files?.[0]
      cleanupInput()
      if (!file) return
      if (file.size > MAX_PROJECT_FILE_BYTES) {
        setProjectStatus("error")
        setProjectStatusMessage("That file is larger than the 5 MB limit.")
        return
      }

      void file
        .text()
        .then(async (text) => {
          const nextDocument = parseImportedEditorDocument(JSON.parse(text))
          if (!nextDocument) {
            throw new Error("Invalid Glyphrise project file.")
          }
          await activateProject(
            "import",
            nextDocument.snapshot,
            nextDocument.project,
            `${nextDocument.project.name} imported and saved locally.`
          )
        })
        .catch((error) => {
          console.error("Could not open project file:", error)
          setProjectStatus("error")
          setProjectStatusMessage(
            error instanceof Error ? error.message : "Could not open that file."
          )
        })
    }
    document.body.appendChild(input)
    input.click()
  }

  const canRecord = snapshot.shapes.length > 0

  useEffect(() => {
    if (typeof window === "undefined") return
    let cancelled = false
    void withProjectStorage((storage) => {
      const restored = readRestoredEditorDocument(storage)
      if (restored.document) return restored
      if (restored.projectId)
        throw new Error(
          "The last local project could not be restored. Open Files to choose another project."
        )
      const initial = initialSnapshotRef.current
      const project = writePersistedEditorDocument(
        initial,
        projectRef.current,
        storage
      )
      return { ...restored, document: { project, snapshot: initial } }
    })
      .then((restored) => {
        if (cancelled) return

        const persistedDocument = restored.document
        if (!restored.cleanupComplete)
          setProjectActionError(
            createProjectActionError(
              "delete",
              "Your file was restored safely. Deletion cleanup is incomplete; reopen Files to retry."
            )
          )
        if (persistedDocument) {
          skipNextPersistRef.current = true
          restoreSnapshot(persistedDocument.snapshot)
          history.resetHistory(persistedDocument.snapshot, true)
          projectRef.current = persistedDocument.project
          hasStoredProject.current = true
          setProject(persistedDocument.project)
        }
        setRecentProjects(listPersistedEditorProjects())
        persistenceReadyRef.current = true
        setProjectStatus("saved")
        setProjectStatusMessage(
          persistedDocument
            ? "Last local edit restored."
            : "Changes autosave locally on this device."
        )
      })
      .catch((error) => {
        if (cancelled) return
        setProjectStatus("error")
        setProjectStatusMessage(
          error instanceof Error
            ? error.message
            : "Could not restore local projects."
        )
      })
    return () => {
      cancelled = true
    }
    // Restore should run once during editor boot. State setters are stable here,
    // and repeated restores would overwrite the user's current document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return

    const handlePageHide = () => flushPendingAutosave()
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPendingAutosave()
    }

    window.addEventListener("pagehide", handlePageHide)
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      window.removeEventListener("pagehide", handlePageHide)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [flushPendingAutosave])

  useEffect(() => {
    if (typeof window === "undefined" || !persistenceReadyRef.current) {
      return
    }

    if (!canRecord) {
      clearAutosaveTimeout()
      autosavePendingRef.current = false
      return
    }

    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false
      return
    }

    setProjectStatus("saving")
    setProjectStatusMessage("Saving changes locally…")
    autosavePendingRef.current = true
    clearAutosaveTimeout()
    autosaveTimeoutRef.current = window.setTimeout(() => {
      autosaveTimeoutRef.current = null
      flushPendingAutosave()
    }, 350)

    return clearAutosaveTimeout
  }, [canRecord, clearAutosaveTimeout, flushPendingAutosave, snapshot])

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
    saveProjectFile,
    project,
    renameProject,
    projectStatus,
    projectStatusMessage,
  }
}
