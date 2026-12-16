"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useLatestRef } from "@/lib/use-latest-ref"
import type { EditorDocumentStore } from "./EditorDocumentStore"
import type { EditorSnapshot } from "./EditorModel"
import {
  createProjectMetadata,
  type EditorProjectMetadata,
  type ParsedEditorDocument,
} from "./EditorDocumentModel"
import {
  assertProjectRevision,
  listPersistedEditorProjects,
  writePersistedEditorDocument,
} from "./ProjectRepository"
import {
  chooseDeletionReplacement,
  flushAutosaveIfAllowed,
  persistCurrentProjectDeletion,
  persistInactiveProjectDeletion,
  readRestoredEditorDocument,
  repairPendingProjectDeletion,
} from "./EditorProjectDeletion"
import {
  persistProjectActivation,
  type ProjectActivationTarget,
} from "./EditorProjectActivation"
import type { ProjectPersistStatus } from "./EditorProjectStatus"
import { createBlankEditorSnapshot } from "./EditorProjectModel"
import { stageReloadEdit, takeReloadEdit } from "./ProjectReload"
import { type EditorProjectStore, withProjectStorage } from "./ProjectStorage"

type Revision = {
  project: EditorProjectMetadata
  // Immutable snapshot identity distinguishes an edit from a project load.
  savedSnapshot: EditorSnapshot | null
}

function assertCurrentRevision(
  storage: EditorProjectStore,
  revision: Revision
) {
  if (revision.savedSnapshot) assertProjectRevision(revision.project, storage)
}

function restoreOrCreate(
  storage: EditorProjectStore,
  initial: ParsedEditorDocument
) {
  const restored = readRestoredEditorDocument(storage)
  if (restored.document)
    return { ...restored.document, cleanupComplete: restored.cleanupComplete }
  if (restored.projectId)
    throw new Error(
      "The last local project could not be restored. Open Files to choose another project."
    )
  const project = writePersistedEditorDocument(
    initial.snapshot,
    initial.project,
    storage
  )
  return {
    project,
    snapshot: initial.snapshot,
    cleanupComplete: restored.cleanupComplete,
  }
}

/** Owns revision checks, autosave and the moment a committed project becomes active. */
export function useProjectPersistence({
  store,
  snapshot,
  onOpen,
  onIncompleteCleanup,
}: {
  store: EditorDocumentStore
  snapshot: EditorSnapshot
  onOpen: (snapshot: EditorSnapshot) => void
  onIncompleteCleanup: () => void
}) {
  const [project, setProject] = useState(() =>
    createProjectMetadata("Example project")
  )
  const [recentProjects, setRecentProjects] = useState<EditorProjectMetadata[]>(
    []
  )
  const [status, setStatus] = useState<{
    state: ProjectPersistStatus
    message: string
  }>({
    state: "restoring",
    message: "Restoring your last local edit…",
  })
  const initial = useRef({ project, snapshot })
  const revisionRef = useRef<Revision>({ project, savedSnapshot: null })
  const blockedIds = useRef<string[]>([])
  const open = useLatestRef(onOpen)
  const incompleteCleanup = useLatestRef(onIncompleteCleanup)
  const report = useCallback((state: ProjectPersistStatus, message: string) => {
    setStatus({ state, message })
  }, [])

  const remember = useCallback(
    (project: EditorProjectMetadata, savedSnapshot: EditorSnapshot) => {
      revisionRef.current = { project, savedSnapshot }
      setProject(project)
      setRecentProjects(listPersistedEditorProjects())
    },
    []
  )

  // History and selection change only after the storage transaction commits.
  const install = useCallback(
    (
      document: ParsedEditorDocument,
      message: string,
      recovered?: EditorSnapshot | null
    ) => {
      open.current(recovered ?? document.snapshot)
      // replace() normalizes the snapshot. Only recovery needs another save.
      remember(document.project, recovered ? document.snapshot : store.get())
      report("saved", message)
    },
    [open, remember, report, store]
  )

  useEffect(() => {
    let cancelled = false
    void withProjectStorage((storage) =>
      restoreOrCreate(storage, initial.current)
    )
      .then((restored) => {
        if (cancelled) return
        if (!restored.cleanupComplete) incompleteCleanup.current()
        install(restored, "Last local edit restored.", takeReloadEdit(restored))
      })
      .catch((error) => {
        if (!cancelled)
          report(
            "error",
            error instanceof Error
              ? error.message
              : "Could not restore local projects."
          )
      })
    return () => {
      cancelled = true
    }
  }, [install, incompleteCleanup, report])

  // Read the snapshot inside the transaction, then acknowledge exactly that
  // snapshot. Edits made while IndexedDB commits must stay dirty.
  const save = useCallback(
    async (name?: string) => {
      const id = revisionRef.current.project.id
      const result = await withProjectStorage((storage) => {
        const revision = revisionRef.current
        const latest = store.get()
        if (
          revision.project.id !== id ||
          (!name && latest === revision.savedSnapshot)
        )
          return null
        assertCurrentRevision(storage, revision)
        const project = name ? { ...revision.project, name } : revision.project
        const saved = flushAutosaveIfAllowed(
          latest,
          project,
          blockedIds.current,
          storage
        )
        return saved.wrote ? { latest, project: saved.project } : null
      })
      if (!result || revisionRef.current.project.id !== id) return
      remember(result.project, result.latest)
      if (store.get() === result.latest)
        report(
          "saved",
          name ? `Renamed to ${name}.` : "All changes saved locally."
        )
    },
    [remember, report, store]
  )

  const flush = useCallback(async () => {
    const { savedSnapshot } = revisionRef.current
    const latest = store.get()
    if (!savedSnapshot || latest === savedSnapshot || !latest.shapes.length)
      return
    try {
      await save()
    } catch (error) {
      report(
        "error",
        error instanceof Error
          ? `Autosave failed: ${error.message}`
          : "Autosave failed. Download a copy to keep a backup."
      )
    }
  }, [store, save, report])

  useEffect(() => {
    const { savedSnapshot } = revisionRef.current
    if (!savedSnapshot || snapshot === savedSnapshot || !snapshot.shapes.length)
      return
    report("saving", "Saving changes locally…")
    const timer = window.setTimeout(flush, 350)
    return () => window.clearTimeout(timer)
  }, [snapshot, flush, report])

  useEffect(() => {
    const hide = (event: PageTransitionEvent) => {
      const { project, savedSnapshot } = revisionRef.current
      if (
        !event.persisted &&
        status.state === "saving" &&
        store.get() !== savedSnapshot
      )
        stageReloadEdit({ project, snapshot: store.get() })
      void flush()
    }
    const visibility = () => {
      if (document.visibilityState === "hidden") void flush()
    }
    window.addEventListener("pagehide", hide)
    document.addEventListener("visibilitychange", visibility)
    return () => {
      window.removeEventListener("pagehide", hide)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [flush, status.state, store])

  const activate = async (target: ProjectActivationTarget, message: string) => {
    const persisted = await withProjectStorage((storage) => {
      const revision = revisionRef.current
      const latest = store.get()
      const preserveOutgoing = latest !== revision.savedSnapshot
      if (preserveOutgoing) assertCurrentRevision(storage, revision)
      return persistProjectActivation({
        ...target,
        outgoing: { snapshot: latest, project: revision.project },
        preserveOutgoing,
        store: storage,
      })
    })
    install(persisted, `${persisted.project.name} ${message}`)
    return persisted.project.id
  }

  const refresh = async () => {
    try {
      await save()
      return await withProjectStorage(repairPendingProjectDeletion)
    } finally {
      setRecentProjects(listPersistedEditorProjects())
    }
  }

  const remove = async (deleting: EditorProjectMetadata) => {
    const result = await withProjectStorage((storage) => {
      const revision = revisionRef.current
      if (revision.project.id !== deleting.id)
        return persistInactiveProjectDeletion(deleting, storage)
      assertCurrentRevision(storage, revision)
      const replacement = chooseDeletionReplacement({
        store: storage,
        deletingId: deleting.id,
        createBlank: () => ({
          snapshot: createBlankEditorSnapshot(initial.current.snapshot),
          project: createProjectMetadata(),
        }),
      })
      return persistCurrentProjectDeletion({
        deleting,
        replacement,
        store: storage,
      })
    })
    if ("projects" in result) {
      setRecentProjects(result.projects)
      if (status.state === "saved" && result.cleanupComplete)
        report("saved", `${deleting.name} deleted from this device.`)
    } else {
      blockedIds.current.push(...result.blockedAutosaveIds)
      const existing = recentProjects.some(
        (candidate) => candidate.id === result.project.id
      )
      install(
        result,
        existing
          ? `${deleting.name} deleted. ${result.project.name} opened.`
          : `${deleting.name} deleted. A new blank project is ready.`
      )
    }
    return result.cleanupComplete
  }

  return {
    project,
    recentProjects,
    status,
    report,
    activate,
    refresh,
    remove,
    rename: (name: string) => save(name),
  }
}
