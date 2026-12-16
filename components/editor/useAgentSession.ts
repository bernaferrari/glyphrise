import { useEffect, useRef, useState } from "react"
import type { EditorDocumentStore } from "./EditorDocumentStore"
import {
  parseImportedEditorDocument,
  type ParsedEditorDocument,
} from "./EditorDocumentModel"
import type { EditorSnapshot } from "./EditorModel"

declare global {
  interface Window {
    glyphriseSource?: (
      previous?: string
    ) => Promise<{ revision: string; doc: unknown } | null>
  }
}

export function scenePrompt(s: EditorSnapshot) {
  return [
    "Edit my Glyphrise project using the attached .glyphrise.json as the source. Preserve unrelated tracks and render a preview before exporting.",
    "This summary omits SVG paths and keyframe values. Ask for the project if it is missing.",
    JSON.stringify({
      icons: s.shapes
        .slice(0, 12)
        .map((i) => ({ name: i.iconName, time: i.time, color: i.color })),
      shapeCount: s.shapes.length,
      finish: s.materialPreset,
      fill: s.fillMode,
      depth: s.extrusionDepth,
      brightness: s.keyLightIntensity,
      duration: s.duration,
      rotationKeys: s.rotationAxisKeyframes.length,
      moveKeys: s.moveKeyframes.length,
      animatedTracks: s.tracks
        .filter((t) => t.keyframes.length)
        .map((t) => t.id),
    }),
    "Requested changes: ",
  ].join("\n")
}
type Session = { id: string; last: EditorSnapshot; revision: string }
export function useAgentSession(
  store: EditorDocumentStore,
  id: string,
  importCopy: (doc: ParsedEditorDocument) => Promise<string>,
  reset: (s: EditorSnapshot) => void
) {
  const [session, setSession] = useState<Session | null>(null)
  const [available, setAvailable] = useState(false)
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const resetRef = useRef(reset)
  useEffect(() => {
    resetRef.current = reset
  })
  useEffect(() => {
    setAvailable(Boolean(window.glyphriseSource))
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 5000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!session) return
    if (session.id !== id) {
      setSession(null)
      return
    }
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function poll(current: Session) {
      try {
        const update = await window.glyphriseSource!(current.revision)
        if (stopped) return
        if (store.get() !== current.last) {
          setSession(null)
          setNotice("Agent disconnected to keep your local edits.")
          return
        }
        if (update) {
          const next = parseImportedEditorDocument(update.doc)
          if (!next) throw Error("Invalid project")
          resetRef.current(next.snapshot)
          store.patch(next.snapshot)
          current.last = store.get()
          current.revision = update.revision
        }
        timer = setTimeout(() => poll(current), 1000)
      } catch {
        if (!stopped) {
          setSession(null)
          setNotice("Agent disconnected. Check the source project.")
        }
      }
    }
    timer = setTimeout(() => poll(session), 1000)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [id, session, store])
  async function toggle() {
    if (session) {
      setSession(null)
      return
    }
    setBusy(true)
    try {
      const raw = await window.glyphriseSource!()
      if (!raw) throw Error("No project")
      const doc = parseImportedEditorDocument(raw.doc)
      if (!doc) throw Error("Invalid project")
      const projectId = await importCopy(doc)
      setSession({
        id: projectId,
        last: store.get(),
        revision: raw.revision,
      })
    } catch {
      setNotice(
        "Could not open the agent project. Check the file and browser storage."
      )
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(scenePrompt(store.get()))
      setNotice("Copied scene summary. Attach a downloaded copy for editing.")
    } catch {
      setNotice("Allow clipboard access and try again.")
    }
  }
  return { copy, toggle, available, connected: !!session, busy, notice }
}
