"use client"

import { useCallback, useMemo, useRef, useState, type RefObject } from "react"
import type { SvgCanvasRef } from "../3d/SvgCanvas"
import type { SvgCanvasProps } from "../3d/SvgTypes"
import { createDocumentFrameEvaluator } from "./EditorFrameModel"
import { renderFrameSheet } from "./ExportFrameSheet"
import { createExportSceneSnapshot } from "./ExportSceneSnapshot"
import type { PresetIcon } from "./IconLibrary"
import { useSvgUpload } from "./useSvgUpload"
import type { ExportSettings } from "./ExportSettingsModel"
import type { EditorSnapshot } from "./EditorModel"

type UseEditorExportSurfaceArgs = {
  previewState: {
    document: EditorSnapshot
    currentTime: number
    wireframe: boolean
    ambientColor: string
    rimLightColor: string
  }
  /** Studio light levels code exports reproduce. */
  lighting: { ambientIntensity: number; rimLightIntensity: number }
  selectedShapeId: string | null
  onShapeIconChange: (shapeId: string, icon: PresetIcon) => void
  canvasRef: RefObject<SvgCanvasRef | null>
  exportTimelineVideo: (settings: ExportSettings) => Promise<void>
  /** Freezes the document and returns a renderer for any timeline time. */
  createFrameEvaluator: () => (time: number) => SvgCanvasProps
  cancelVideoExport: () => void
  isVideoExporting: boolean
  videoExportProgress: number
}

export function useEditorExportSurface({
  selectedShapeId,
  previewState,
  onShapeIconChange,
  canvasRef,
  exportTimelineVideo,
  createFrameEvaluator,
  cancelVideoExport,
  isVideoExporting,
  videoExportProgress,
  lighting: { ambientIntensity, rimLightIntensity },
}: UseEditorExportSurfaceArgs) {
  const [isExportOpen, setIsExportOpen] = useState(false)
  const {
    uploadFileRef,
    handleUploadInputChange,
    handleDropSvg,
    triggerShapeUpload,
    svgImportError,
    clearSvgImportError,
  } = useSvgUpload({ selectedShapeId, onShapeIconChange })
  // Document snapshots are immutable; compare their identity without serializing
  // SVGs and every keyframe on each playback tick.
  const {
    document: snapshot,
    currentTime,
    wireframe,
    ambientColor,
    rimLightColor,
  } = previewState
  const evaluateDocument = useMemo(
    () => createDocumentFrameEvaluator(snapshot),
    [snapshot]
  )
  const scene = useMemo(
    () =>
      createExportSceneSnapshot(snapshot, evaluateDocument(currentTime), {
        ambientIntensity,
        rimLightIntensity,
      }),
    [
      ambientIntensity,
      currentTime,
      evaluateDocument,
      rimLightIntensity,
      snapshot,
    ]
  )
  const previewKey = useMemo(
    // Opening export starts a fresh capture, including the latest zoom.
    () => [
      snapshot,
      currentTime,
      wireframe,
      ambientColor,
      rimLightColor,
      isExportOpen,
    ],
    [
      snapshot,
      currentTime,
      wireframe,
      ambientColor,
      rimLightColor,
      isExportOpen,
    ]
  )

  const cancelRequestRef = useRef(0)
  const cancelExport = () => {
    cancelRequestRef.current++
    cancelVideoExport()
  }
  const capturesRef = useRef<Promise<unknown>>(Promise.resolve())
  const captureRef = useRef<{
    key: string
    previewKey: readonly unknown[]
    promise: Promise<Blob>
  } | null>(null)
  const capturePreview = useCallback(
    (settings: ExportSettings) => {
      const key = JSON.stringify([
        settings.width,
        settings.height,
        settings.backgroundMode,
        settings.backgroundColor,
        settings.frames,
        settings.frameArrangement,
      ])
      if (
        captureRef.current?.key === key &&
        captureRef.current.previewKey === previewKey
      )
        return captureRef.current.promise
      // The preview stays mounted through the dialog's exit animation; a
      // capture then would flash an export-sized frame on the live canvas.
      if (!isExportOpen) return Promise.reject(new Error("Export is closed."))
      const request = cancelRequestRef.current
      const checkOpen = () => {
        if (request !== cancelRequestRef.current)
          throw new Error("Export is closed.")
      }
      const promise = capturesRef.current
        .catch(() => {})
        .then(async () => {
          checkOpen()
          const canvas = canvasRef.current
          if (!canvas)
            throw new Error("The 3D preview is not ready to export yet.")
          const options = {
            width: settings.width,
            height: settings.height,
            backgroundColor:
              settings.backgroundMode === "transparent"
                ? null
                : settings.backgroundColor,
          }
          if (settings.frames <= 1) return canvas.exportPng(options)
          canvas.commitRotationEdit()
          const evaluate = createFrameEvaluator()
          return renderFrameSheet({
            canvas,
            sheet: settings,
            options,
            duration: snapshot.duration,
            evaluateFrame: (time) => {
              checkOpen()
              return evaluate(time)
            },
          })
        })
      capturesRef.current = promise
      captureRef.current = { key, previewKey, promise }
      void promise.catch(() => {
        if (captureRef.current?.promise === promise) captureRef.current = null
      })
      return promise
    },
    [
      canvasRef,
      previewKey,
      isExportOpen,
      createFrameEvaluator,
      snapshot.duration,
    ]
  )

  const downloadPng = async (settings: ExportSettings) => {
    const blob = await capturePreview(settings)
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download =
      settings.frames <= 1 ? "glyphrise-still.png" : "glyphrise-frames.png"
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return {
    openExport: () => {
      canvasRef.current?.commitRotationEdit()
      setIsExportOpen(true)
    },
    uploadFileRef,
    handleUploadInputChange,
    handleDropSvg,
    triggerShapeUpload,
    svgImportError,
    clearSvgImportError,
    exportModalProps: {
      isOpen: isExportOpen,
      onClose: () => {
        cancelExport()
        setIsExportOpen(false)
      },
      onExportGltf: () =>
        canvasRef.current?.exportGltf() ??
        Promise.reject(new Error("The 3D preview is not ready to export yet.")),
      onCapturePreview: capturePreview,
      onExportVideo: async (settings: ExportSettings) => {
        const request = cancelRequestRef.current
        await capturesRef.current.catch(() => {})
        if (cancelRequestRef.current !== request)
          throw new Error("Video export was canceled.")
        await exportTimelineVideo(settings)
      },
      onExportPng: downloadPng,
      onCancelVideoExport: cancelExport,
      isVideoExporting,
      videoExportProgress,
      scene,
    },
  }
}
