"use client"

import { useEffect, useMemo, useState } from "react"
import { Pause, Play } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SvgCanvas } from "../3d/SvgCanvas"
import { CanvasErrorBoundary } from "../3d/CanvasErrorBoundary"
import { createDocumentFrameEvaluator } from "./EditorFrameModel"
import type { EditorSnapshot } from "./EditorModel"
import { STATIC_STUDIO_LIGHTING } from "./LightEditActions"

export function AnimationPreview({ document }: { document: EditorSnapshot }) {
  const evaluate = useMemo(
    () => createDocumentFrameEvaluator(document),
    [document]
  )
  const [playing, setPlaying] = useState(
    () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
  const [progress, setProgress] = useState(0)
  const { duration } = document

  useEffect(() => {
    if (!playing) return
    let previous = performance.now()
    let frame: number
    const tick = (now: number) => {
      const elapsed = Math.max(0, now - previous)
      previous = now
      setProgress((value) => (value + elapsed / (duration * 1000)) % 1)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, duration])

  const time = progress * duration
  return (
    <div className="relative h-motion-preview overflow-hidden bg-preview-background text-white sm:col-start-1 sm:row-span-2 sm:row-start-1 sm:h-auto">
      <CanvasErrorBoundary>
        <div inert className="absolute inset-0">
          <SvgCanvas
            {...STATIC_STUDIO_LIGHTING}
            {...evaluate(time)}
            zoom={0.9}
            isPlaying={playing}
            wireframe={false}
            showOrientationGizmo={false}
          />
        </div>
      </CanvasErrorBoundary>
      <div className="absolute inset-x-3 bottom-2 flex items-center gap-2 sm:inset-x-4 sm:bottom-3">
        <Button
          variant="viewport-ghost"
          size="icon-lg"
          aria-label={playing ? "Pause preview" : "Play preview"}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <input
          aria-label="Preview time"
          type="range"
          min={0}
          max={duration}
          step="any"
          value={time}
          aria-valuetext={`${time.toFixed(2)} seconds`}
          onChange={(event) => {
            setPlaying(false)
            setProgress(event.target.valueAsNumber / duration)
          }}
          style={
            {
              "--preview-progress": `${progress * 100}%`,
            } as React.CSSProperties
          }
          data-slot="motion-scrubber"
          className="h-8 w-0 flex-1 cursor-pointer appearance-none rounded-sm focus-visible:outline-2 focus-visible:outline-white [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
        />
        <span className="w-11 text-right text-xs text-white/80 tabular-nums">
          {time.toFixed(1)}s
        </span>
      </div>
    </div>
  )
}
