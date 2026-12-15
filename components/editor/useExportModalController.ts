"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import confetti from "canvas-confetti"
import {
  generateAndroidFilamentCode,
  generateAndroidGradleCode,
} from "./ExportAndroidTemplates"
import type { ExportCodeTemplateParams } from "./ExportCodeTemplateModel"
import { generateR3fCode } from "./ExportR3fTemplate"
import type { ExportSceneSnapshot } from "./ExportSceneSnapshot"
import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportSettings,
} from "./ExportSettingsModel"
import { supportedVideoContainers as findVideoContainers } from "./VideoEncoder"
import type { VideoContainer } from "../3d/SvgTypes"

export type ExportTab = "options" | "r3f" | "android"

export const isExportTab = (value: string): value is ExportTab =>
  value === "options" || value === "r3f" || value === "android"

export function useExportModalController({
  isOpen,
  scene,
  onExportGltf,
  onExportPng,
  onExportVideo,
  isVideoExporting,
  onCodeCopied,
}: {
  isOpen: boolean
  scene: ExportSceneSnapshot
  onExportGltf: () => Promise<void>
  onExportPng: (settings: ExportSettings) => Promise<void>
  onExportVideo: (settings: ExportSettings) => Promise<void>
  isVideoExporting: boolean
  onCodeCopied?: () => void
}) {
  const [activeTab, setActiveTab] = useState<ExportTab>("options")
  const [isRecording, setIsRecording] = useState(false)
  const [isCopied, setIsCopied] = useState<Record<string, boolean>>({})
  const [isGltfExporting, setIsGltfExporting] = useState(false)
  const [isPngExporting, setIsPngExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [justExported, setJustExported] = useState<Record<string, boolean>>({})
  const [videoExportCanceled, setVideoExportCanceled] = useState(false)
  const [settings, setSettings] = useState(DEFAULT_EXPORT_SETTINGS)
  const [supportedVideoContainers, setSupportedVideoContainers] = useState<
    VideoContainer[]
  >([])

  useEffect(() => {
    if (!isOpen) {
      setActiveTab("options")
      setJustExported({})
      setExportError(null)
    }
  }, [isOpen])

  useEffect(() => {
    let canceled = false
    void findVideoContainers()
      .then((supported) => {
        if (canceled) return
        setSupportedVideoContainers(supported)
        if (supported.length)
          setSettings((current) =>
            supported.includes(current.container)
              ? current
              : { ...current, container: supported[0] }
          )
      })
      .catch(() => {
        if (!canceled) setSupportedVideoContainers([])
      })
    return () => {
      canceled = true
    }
  }, [])

  const updateSettings = useCallback((patch: Partial<ExportSettings>) => {
    setSettings((current) => ({ ...current, ...patch }))
  }, [])

  const codeTemplateParams = useMemo<ExportCodeTemplateParams>(
    () => ({ ...scene }),
    [scene]
  )

  const r3fCode = useMemo(
    () =>
      isOpen && activeTab === "r3f" ? generateR3fCode(codeTemplateParams) : "",
    [activeTab, codeTemplateParams, isOpen]
  )
  const androidGradleCode = useMemo(
    () =>
      isOpen && activeTab === "android" ? generateAndroidGradleCode() : "",
    [activeTab, isOpen]
  )
  const androidFilamentCode = useMemo(
    () =>
      isOpen && activeTab === "android"
        ? generateAndroidFilamentCode(codeTemplateParams)
        : "",
    [activeTab, codeTemplateParams, isOpen]
  )

  const handleTabChange = useCallback((value: string) => {
    if (isExportTab(value)) setActiveTab(value)
  }, [])

  const celebrate = useCallback((options: Parameters<typeof confetti>[0]) => {
    void confetti(options)
  }, [])

  const handleCopyCode = useCallback(
    async (key: string, text: string) => {
      try {
        setExportError(null)
        await navigator.clipboard.writeText(text)
        setIsCopied((current) => ({ ...current, [key]: true }))
        onCodeCopied?.()
        celebrate({
          particleCount: 80,
          spread: 60,
          origin: { y: 0.6 },
          colors: ["#7c5cff", "#ff5b9a", "#ffd700"],
        })
        window.setTimeout(
          () =>
            setIsCopied((current) =>
              current[key] ? { ...current, [key]: false } : current
            ),
          2000
        )
      } catch {
        setIsCopied((current) => ({ ...current, [key]: false }))
        setExportError(
          "Code was not copied. Allow clipboard access, or select the code and copy it manually."
        )
      }
    },
    [celebrate, onCodeCopied]
  )

  const flashExported = useCallback((key: string) => {
    setJustExported((current) => ({ ...current, [key]: true }))
  }, [])

  const handleGltfExport = useCallback(async () => {
    if (isGltfExporting) return
    try {
      setExportError(null)
      setIsGltfExporting(true)
      setJustExported((current) => ({ ...current, gltf: false }))
      await onExportGltf()
      flashExported("gltf")
    } catch (error) {
      setExportError(
        error instanceof Error
          ? `GLB export failed: ${error.message}`
          : "GLB export failed. Try simplifying the SVG paths."
      )
    } finally {
      setIsGltfExporting(false)
    }
  }, [flashExported, isGltfExporting, onExportGltf])

  const handlePngExport = useCallback(async () => {
    if (isPngExporting) return
    try {
      setExportError(null)
      setIsPngExporting(true)
      setJustExported((current) => ({ ...current, png: false }))
      await onExportPng(settings)
      flashExported("png")
    } catch (error) {
      setExportError(
        error instanceof Error
          ? `PNG export failed: ${error.message}`
          : "PNG export failed. Try a smaller output size."
      )
    } finally {
      setIsPngExporting(false)
    }
  }, [flashExported, isPngExporting, onExportPng, settings])

  const videoSettings = useMemo<ExportSettings>(
    () => ({ ...settings, backgroundMode: "color", frames: 1 }),
    [settings]
  )
  const handleVideoExport = useCallback(async () => {
    if (isRecording || isVideoExporting) return
    try {
      setExportError(null)
      setVideoExportCanceled(false)
      setIsRecording(true)
      setJustExported((current) => ({ ...current, video: false }))
      await onExportVideo(videoSettings)
      flashExported("video")
    } catch (error) {
      // User-initiated stops/cancels reject the promise on purpose; they are
      // expected outcomes, not failures worth an error banner.
      if (error instanceof Error && /cancel|stopped/i.test(error.message)) {
        setVideoExportCanceled(true)
        return
      }
      setExportError(
        error instanceof Error
          ? `Video export failed: ${error.message}`
          : "Video export failed. Keep this window visible and try again."
      )
    } finally {
      setIsRecording(false)
    }
  }, [
    flashExported,
    isRecording,
    isVideoExporting,
    onExportVideo,
    videoSettings,
  ])

  return {
    activeTab,
    androidFilamentCode,
    androidGradleCode,
    handleCopyCode,
    handleGltfExport,
    handlePngExport,
    handleTabChange,
    handleVideoExport,
    isCopied,
    justExported,
    videoExportCanceled,
    isGltfExporting,
    isPngExporting,
    isRecording: isRecording || isVideoExporting,
    exportError,
    clearExportError: () => setExportError(null),
    r3fCode,
    settings,
    videoSettings,
    supportedVideoContainers,
    updateSettings,
  }
}
