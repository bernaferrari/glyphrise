"use client"

import React, { useMemo, type DragEvent } from "react"
import { AlertTriangle, Sparkles, Upload, X } from "lucide-react"
import {
  SvgCanvas,
  type SvgCanvasProps,
  type SvgCanvasRef,
} from "../3d/SvgCanvas"
import { CanvasErrorBoundary } from "../3d/CanvasErrorBoundary"
import { SvgCanvasLoading } from "../3d/SvgCanvasOverlays"
import type { EditorSnapshot, Vec3 } from "./EditorModel"
import {
  createDocumentFrameEvaluator,
  type DocumentFrame,
} from "./EditorFrameModel"
import type { PlaybackClock } from "./PlaybackClock"
import { usePlaybackClockTime } from "./useEditorPlaybackState"
import {
  PlaybackControls,
  type PlaybackControlsProps,
  ViewOptionsPopover,
  type ViewOptionsPopoverProps,
} from "./ViewportControls"

/** Canvas settings that don't come from the document: view, lights, handlers. */
export type CanvasStudioProps = Omit<SvgCanvasProps, keyof DocumentFrame>

export type CanvasSource = {
  document: EditorSnapshot
  clock: PlaybackClock
  previewRotationOffset: Vec3 | null
}

/**
 * The only part of the editor that re-renders every playback frame: it reads
 * the moving playhead and evaluates the document there.
 */
const DocumentCanvas = React.memo(
  React.forwardRef<
    SvgCanvasRef,
    {
      studio: CanvasStudioProps
      source: CanvasSource
      showOrientationGizmo: boolean
    }
  >(({ studio, source, showOrientationGizmo }, ref) => {
    const evaluate = useMemo(
      () => createDocumentFrameEvaluator(source.document),
      [source.document]
    )
    const time = usePlaybackClockTime(source.clock)
    const frame = useMemo(
      () => evaluate(time, source.previewRotationOffset),
      [evaluate, time, source.previewRotationOffset]
    )
    return (
      <SvgCanvas
        ref={ref}
        {...studio}
        {...frame}
        showOrientationGizmo={showOrientationGizmo}
      />
    )
  })
)
DocumentCanvas.displayName = "DocumentCanvas"

type ViewportStageProps = {
  canvasReady?: boolean
  zenMode: boolean
  /** Show transport over the preview alongside the desktop timeline. */
  showPlayback?: boolean
  /** Phones: a visible way into motion presets from the preview. */
  onAnimate?: () => void
  presentation?: "workspace" | "motion-preview"
  workspaceActive?: boolean
  isDragging: boolean
  canvasProps: CanvasStudioProps
  canvasSource: CanvasSource
  viewOptionsProps: ViewOptionsPopoverProps
  playbackProps: PlaybackControlsProps
  svgImportError: string | null
  onSvgImportErrorDismiss: () => void
  onDragStateChange: (isDragging: boolean) => void
  onDropSvg: (event: DragEvent<HTMLElement>) => void
}

export const ViewportStage = React.forwardRef<SvgCanvasRef, ViewportStageProps>(
  (
    {
      canvasReady = true,
      zenMode,
      showPlayback = false,
      onAnimate,
      workspaceActive = true,
      presentation = "workspace",
      isDragging,
      canvasProps,
      canvasSource,
      viewOptionsProps,
      playbackProps,
      svgImportError,
      onSvgImportErrorDismiss,
      onDragStateChange,
      onDropSvg,
    },
    ref
  ) => {
    const handleDragOver = (event: DragEvent<HTMLElement>) => {
      event.preventDefault()
      onDragStateChange(true)
    }

    const handleDragLeave = (event: DragEvent<HTMLElement>) => {
      event.preventDefault()
      const rect = event.currentTarget.getBoundingClientRect()
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        onDragStateChange(false)
      }
    }

    const handleDrop = (event: DragEvent<HTMLElement>) => {
      event.preventDefault()
      onDragStateChange(false)
      onDropSvg(event)
    }

    return (
      <div
        id="glyphrise-preview-pane"
        inert={workspaceActive ? undefined : true}
        aria-hidden={workspaceActive ? undefined : true}
        className={`relative isolate flex min-w-0 flex-1 flex-col ${
          presentation === "motion-preview"
            ? "p-0"
            : zenMode
              ? "gap-0 p-0"
              : "gap-2 p-3 max-[720px]:p-2"
        }`}
      >
        <div
          id="glyphrise-preview-frame"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative min-h-0 flex-1 transition-[background-color,border-color] duration-150 ${
            zenMode || presentation === "motion-preview"
              ? "rounded-none border-0"
              : "overflow-hidden rounded-2xl bg-muted/40 shadow-sm"
          }`}
        >
          {canvasReady ? (
            <CanvasErrorBoundary>
              <DocumentCanvas
                ref={ref}
                studio={canvasProps}
                source={canvasSource}
                showOrientationGizmo={presentation !== "motion-preview"}
              />
            </CanvasErrorBoundary>
          ) : (
            <div className="relative h-full w-full bg-preview-background">
              <SvgCanvasLoading />
            </div>
          )}

          {svgImportError ? (
            <div
              role="alert"
              className="absolute top-16 left-1/2 z-40 flex w-136 max-w-(--spacing-dialog-width) -translate-x-1/2 items-center gap-3 rounded-xl border border-destructive/40 bg-background/95 px-4 py-3 text-sm text-foreground shadow-xl backdrop-blur-md"
            >
              <AlertTriangle
                aria-hidden="true"
                className="size-4 shrink-0 text-destructive"
              />
              <span className="min-w-0 flex-1 text-pretty">
                {svgImportError}
              </span>
              <button
                type="button"
                aria-label="Dismiss SVG import error"
                onClick={onSvgImportErrorDismiss}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-95"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          ) : null}

          {isDragging && (
            <div className="absolute inset-0 z-30 flex animate-in items-center justify-center bg-black/75 backdrop-blur-md fade-in-0">
              <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-white/25 p-8">
                <Upload className="size-8 text-white/70" />
                <div className="text-center">
                  <span className="block text-sm font-semibold text-white">
                    Drop SVG here
                  </span>
                  <span className="mt-1 block text-2xs tracking-wider text-muted-foreground uppercase">
                    Replaces the selected shape
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Canvas transport stays available on desktop and outside phone Motion. */}
          {((presentation === "workspace" && zenMode) || showPlayback) && (
            <PlaybackControls {...playbackProps} />
          )}
        </div>
        {onAnimate && !zenMode && (
          <button
            type="button"
            onClick={onAnimate}
            data-slot="viewport-animate"
            inert={presentation !== "workspace"}
            aria-hidden={presentation !== "workspace"}
            className={`absolute top-5.25 left-5.25 z-30 flex h-10 items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3.5 text-xs font-medium text-white transition-[opacity,translate,background-color] ease-out hover:bg-black/60 focus-visible:outline-2 focus-visible:outline-white ${presentation === "workspace" ? "translate-y-0 opacity-100 duration-200" : "pointer-events-none -translate-y-1 opacity-0 duration-0"}`}
          >
            <Sparkles aria-hidden="true" className="size-3.5" />
            Animate
          </button>
        )}
        <div
          className={`absolute z-40 ${zenMode ? "top-3 right-3" : "top-5.25 right-5.25 min-[720px]:top-6.25 min-[720px]:right-6.25"}`}
        >
          <ViewOptionsPopover {...viewOptionsProps} />
        </div>
      </div>
    )
  }
)

ViewportStage.displayName = "ViewportStage"
