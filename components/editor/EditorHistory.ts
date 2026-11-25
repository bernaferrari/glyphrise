import type { EditorSnapshot } from "./EditorModel"

/**
 * Structural equality with reference short-circuiting. Because immutable edits
 * keep unchanged subtrees (such as large SVG strings and untouched tracks) by
 * reference, comparing snapshots during drags avoids serializing the document.
 */
const areValuesEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false
    }
    for (let index = 0; index < a.length; index += 1) {
      if (!areValuesEqual(a[index], b[index])) return false
    }
    return true
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (let index = 0; index < leftKeys.length; index += 1) {
    const key = leftKeys[index]
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false
    if (!areValuesEqual(left[key], right[key])) return false
  }
  return true
}

export const areEditorSnapshotsEqual = (
  a: EditorSnapshot | null | undefined,
  b: EditorSnapshot | null | undefined
) => areValuesEqual(a, b)

export type EditorHistoryState = {
  undoStack: EditorSnapshot[]
  redoStack: EditorSnapshot[]
  lastSnapshot: EditorSnapshot | null
  gestureActive: boolean
  gestureSnapshot: EditorSnapshot | null
  pendingCommit: EditorSnapshot | null
}

export const createEditorHistoryState = (
  initial?: EditorSnapshot
): EditorHistoryState => ({
  undoStack: initial ? [initial] : [],
  redoStack: [],
  lastSnapshot: initial ?? null,
  gestureActive: false,
  gestureSnapshot: null,
  pendingCommit: null,
})

const pushSnapshot = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot,
  maxSize: number
) => {
  if (areEditorSnapshotsEqual(state.lastSnapshot, snapshot)) return false

  state.undoStack = [...state.undoStack, snapshot].slice(-maxSize)
  state.redoStack = []
  state.lastSnapshot = snapshot
  return true
}

export const flushEditorHistoryCommit = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot | null,
  maxSize: number
) => {
  if (!state.pendingCommit && !state.gestureActive) return false
  const toCommit = snapshot ?? state.pendingCommit ?? state.gestureSnapshot
  if (!toCommit) return false

  state.pendingCommit = null
  state.gestureActive = false
  state.gestureSnapshot = null
  return pushSnapshot(state, toCommit, maxSize)
}

export const beginEditorHistoryGesture = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot,
  maxSize: number
) => {
  flushEditorHistoryCommit(state, snapshot, maxSize)
  state.gestureActive = true
  state.gestureSnapshot = snapshot
}

export const updateEditorHistoryGesture = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot
) => {
  if (state.gestureActive) {
    state.gestureSnapshot = snapshot
    return
  }
  if (state.pendingCommit) {
    state.pendingCommit = snapshot
  }
}

export const commitEditorHistoryGesture = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot
) => {
  if (!state.gestureActive) return
  state.pendingCommit = snapshot
  state.gestureActive = false
  state.gestureSnapshot = null
}

export const cancelEditorHistoryGesture = (state: EditorHistoryState) => {
  state.gestureActive = false
  state.gestureSnapshot = null
  state.pendingCommit = null
  return state.undoStack[state.undoStack.length - 1] ?? null
}

export const recordEditorHistorySnapshot = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot,
  maxSize: number
) => {
  if (state.gestureActive) {
    state.gestureSnapshot = snapshot
    return false
  }
  if (state.pendingCommit) {
    state.pendingCommit = snapshot
    return false
  }
  return pushSnapshot(state, snapshot, maxSize)
}

export const undoEditorHistory = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot,
  maxSize: number
) => {
  flushEditorHistoryCommit(state, snapshot, maxSize)
  if (state.undoStack.length <= 1) return null

  const current = state.undoStack[state.undoStack.length - 1]
  state.undoStack = state.undoStack.slice(0, -1)
  state.redoStack = [...state.redoStack, current].slice(-maxSize)
  const previous = state.undoStack[state.undoStack.length - 1] ?? null
  if (previous) state.lastSnapshot = previous
  return previous
}

export const redoEditorHistory = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot,
  maxSize: number
) => {
  flushEditorHistoryCommit(state, snapshot, maxSize)
  if (state.redoStack.length === 0) return null

  const next = state.redoStack[state.redoStack.length - 1]
  state.redoStack = state.redoStack.slice(0, -1)
  state.undoStack = [...state.undoStack, next].slice(-maxSize)
  state.lastSnapshot = next
  return next
}

export const resetEditorHistoryState = (
  state: EditorHistoryState,
  snapshot: EditorSnapshot
) => {
  state.undoStack = [snapshot]
  state.redoStack = []
  state.lastSnapshot = snapshot
  state.gestureActive = false
  state.gestureSnapshot = null
  state.pendingCommit = null
}
