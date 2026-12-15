"use client"

import { useEffect, useState } from "react"
import { Check, Download, LoaderCircle, Minus } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { VideoContainer } from "../3d/SvgTypes"
import type { ExportSettings } from "./ExportSettingsModel"
import { frameSheetLayout } from "./ExportFrameSheet"
import { ExportRenderSettings } from "./ExportRenderSettings"

export type AssetFormat = "image" | "video" | "model"

type Props = {
  format: AssetFormat
  isRecording: boolean
  isGltfExporting: boolean
  isPngExporting: boolean
  exportedGltf: boolean
  exportedPng: boolean
  exportedVideo: boolean
  progress: number
  videoExportCanceled: boolean
  settings: ExportSettings
  supportedVideoContainers: VideoContainer[]
  /** Colors the icon uses, offered as backgrounds. */
  palette: string[]
  onCapturePreview: (settings: ExportSettings) => Promise<Blob>
  onSettingsChange: (patch: Partial<ExportSettings>) => void
  onExportGltf: () => void
  onExportPng: () => void
  onExportVideo: () => void
  onCancelVideoExport: () => void
}

const NAMES = { image: "Image", video: "Video", model: "GLB" } as const

const MODEL_NOTES = [
  "Geometry, textures and materials",
  "Transform and depth animation",
  "Gradients become standard 3D materials",
  "Icon-to-icon transitions are left out",
]

/** Capture once with alpha so every backdrop can reuse the same artwork. */
function useOutputPreview({
  format,
  settings,
  onCapturePreview,
  busy,
}: {
  format: AssetFormat
  settings: ExportSettings
  busy: boolean
  onCapturePreview: Props["onCapturePreview"]
}) {
  const [preview, setPreview] = useState<{ url: string; key: string } | null>(
    null
  )
  const [previewError, setPreviewError] = useState(false)
  // A model has no frame or background of its own: show the artwork cut out.
  // Only images come as frame sheets; video and models preview a still.
  const shown: ExportSettings =
    format === "model"
      ? {
          ...settings,
          width: 1080,
          height: 1080,
          backgroundMode: "transparent",
          frames: 1,
        }
      : settings
  const key = JSON.stringify([
    shown.width,
    shown.height,
    shown.frames,
    shown.frameArrangement,
  ])
  useEffect(() => {
    if (
      busy ||
      shown.width < 64 ||
      shown.height < 64 ||
      shown.width > 4096 ||
      shown.height > 4096
    )
      return
    let canceled = false
    let url: string | null = null
    setPreviewError(false)
    const timer = window.setTimeout(() => {
      void onCapturePreview({ ...shown, backgroundMode: "transparent" })
        .then((blob) => {
          if (canceled) return
          url = URL.createObjectURL(blob)
          setPreview({ url, key })
        })
        .catch(() => {
          if (!canceled) setPreviewError(true)
        })
    }, 120)
    return () => {
      canceled = true
      clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
    }
    // Only dimensions and frame layout affect the transparent artwork.
  }, [key, onCapturePreview, busy])
  return {
    shown,
    url: preview?.key === key && !previewError ? preview.url : null,
    previewError,
  }
}

function OutputPreview({
  shown,
  url,
  previewError,
  format,
}: ReturnType<typeof useOutputPreview> & { format: AssetFormat }) {
  const size = shown.frames > 1 ? frameSheetLayout(shown, shown) : shown
  const ratio =
    Number.isFinite(size.width / size.height) && size.height > 0
      ? size.width / size.height
      : 1
  // Percent of a square stage, so the frame scales with the stage size.
  const width = ratio >= 1 ? 100 : 100 * ratio
  const height = ratio >= 1 ? 100 / ratio : 100
  return (
    <div className="flex min-w-0 flex-col items-center justify-center gap-4 p-5 md:row-span-2 md:row-start-1 md:min-h-0 md:p-6">
      <div className="grid aspect-square w-full max-w-96 place-items-center max-md:max-w-48 md:max-h-96 md:min-h-0 md:w-auto md:max-w-full md:flex-1">
        <div
          className="relative grid h-(--element-height) w-(--element-width) place-items-center overflow-hidden rounded-2xl inset-ring inset-ring-foreground/5 [background:var(--preview-background)]"
          style={
            {
              "--element-width": `${width}%`,
              "--element-height": `${height}%`,
              "--preview-background":
                shown.backgroundMode === "color"
                  ? shown.backgroundColor
                  : "var(--background-export-checkerboard)",
            } as React.CSSProperties
          }
        >
          {url ? (
            <img
              src={url}
              alt={
                shown.frames <= 1
                  ? "Rendered export frame"
                  : "Rendered frame sheet"
              }
              className="size-full object-contain"
            />
          ) : (
            <span
              role="status"
              aria-label={
                previewError ? "Preview unavailable" : "Rendering preview"
              }
              className={
                previewError
                  ? "px-3 text-center text-xs text-muted-foreground"
                  : "size-full animate-pulse bg-foreground/5"
              }
            >
              {previewError ? "Preview unavailable" : null}
            </span>
          )}
        </div>
      </div>
      <p className="text-xs font-medium text-muted-foreground tabular-nums">
        {format === "model" ? (
          "GLB · Binary glTF"
        ) : (
          <>
            {format === "image" ? "PNG" : shown.container.toUpperCase()} ·{" "}
            {size.width} × {size.height} px
            {format === "video" ? ` · ${shown.frameRate} fps` : null}
          </>
        )}
      </p>
    </div>
  )
}

export function ExportAssetOptions(props: Props) {
  const { format, settings } = props
  const busy =
    props.isRecording || props.isGltfExporting || props.isPngExporting
  const preview = useOutputPreview({
    format,
    settings,
    busy,
    onCapturePreview: props.onCapturePreview,
  })
  const videoSupported = props.supportedVideoContainers.length > 0
  const saved =
    format === "image"
      ? props.exportedPng
      : format === "video"
        ? props.exportedVideo
        : props.exportedGltf
  const invalidSize =
    !Number.isFinite(settings.width) ||
    !Number.isFinite(settings.height) ||
    settings.width < 64 ||
    settings.height < 64 ||
    settings.width > 4096 ||
    settings.height > 4096
  const action =
    format === "image"
      ? props.onExportPng
      : format === "video"
        ? props.onExportVideo
        : props.onExportGltf
  const progress = Math.max(0, Math.min(1, props.progress))
  const status = saved
    ? `${NAMES[format]} downloaded. Find it in your downloads.`
    : format === "video" && props.videoExportCanceled
      ? "Recording canceled. You can try again."
      : props.isRecording
        ? "Keep this window open while it records."
        : null

  return (
    <div className="grid min-h-0 flex-1 grid-rows-1 md:grid-cols-[minmax(0,1fr)_364px]">
      <div className="editor-scrollbar min-h-0 overflow-y-auto md:contents">
        <OutputPreview format={format} {...preview} />

        <div className="editor-scrollbar grid min-w-0 content-start gap-4 px-5 py-3 md:col-start-2 md:row-start-1 md:min-h-0 md:overflow-y-auto md:px-6 md:pt-6 md:pb-1">
          {format === "model" ? (
            <div className="grid gap-3">
              <h3 className="text-base font-semibold">3D model</h3>
              <p className="text-sm leading-5 text-muted-foreground">
                A single GLB file for 3D apps and the web.
              </p>
              <ul className="grid gap-2 text-xs text-muted-foreground">
                {MODEL_NOTES.map((note, index) => (
                  <li key={note} className="flex items-center gap-2">
                    {index < 2 ? (
                      <Check
                        aria-hidden="true"
                        className="size-4 text-foreground"
                      />
                    ) : (
                      <Minus aria-hidden="true" className="size-4" />
                    )}
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ExportRenderSettings
              previewUrl={preview.url}
              settings={settings}
              formats={props.supportedVideoContainers}
              video={format === "video"}
              disabled={busy}
              invalidSize={invalidSize}
              palette={props.palette}
              onChange={props.onSettingsChange}
            />
          )}
          {format === "video" && !videoSupported && (
            <p
              role="status"
              className="rounded-lg bg-muted p-3 text-xs leading-5 text-muted-foreground"
            >
              This browser can’t record video. Try Image or 3D model, or open
              Glyphrise in Chrome, Edge or Safari.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 px-5 py-4 max-sm:pb-safe-bottom md:col-start-2 md:row-start-2 md:px-6 md:pb-6">
        <p
          role="status"
          className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground empty:hidden max-sm:justify-center"
        >
          {status ? (
            <>
              {saved ? (
                <Check
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary"
                />
              ) : null}
              <span className={saved ? "text-foreground" : undefined}>
                {status}
              </span>
            </>
          ) : null}
        </p>
        <Button
          shape="rounded"
          disabled={
            !props.isRecording &&
            (busy ||
              (format !== "model" && invalidSize) ||
              (format === "video" && !videoSupported))
          }
          onClick={props.isRecording ? props.onCancelVideoExport : action}
          className="relative h-11 w-full overflow-hidden"
        >
          {props.isRecording ? (
            <>
              <span
                aria-hidden="true"
                className="absolute inset-0 origin-left transform-(--element-transform) bg-white/15 transition-transform"
                style={
                  {
                    "--element-transform": `scaleX(${progress})`,
                  } as React.CSSProperties
                }
              />
              <span className="relative tabular-nums">
                Recording {Math.round(progress * 100)}% · Cancel
              </span>
            </>
          ) : (
            <>
              {busy ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
              ) : (
                <Download aria-hidden="true" className="size-4" />
              )}
              {busy
                ? "Preparing…"
                : `Download ${format === "model" ? "GLB" : format}`}
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
