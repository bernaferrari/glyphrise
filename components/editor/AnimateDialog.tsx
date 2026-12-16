"use client"

import { useMemo, useState } from "react"
import { Minus, Plus, Rotate3D, RotateCwSquare, Expand } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { AnimationPreview } from "./AnimationPreview"
import {
  type EditorSnapshot,
  MIN_TIMELINE_DURATION as MIN_LENGTH,
  MAX_TIMELINE_DURATION as MAX_LENGTH,
} from "./EditorModel"
import {
  ANIMATION_PRESETS,
  animationPresetPatch,
  type AnimationPresetId,
} from "./AnimationPresetModel"

export type AnimateDialogProps = {
  document: EditorSnapshot
  open: boolean
  onOpenChange: (open: boolean) => void
  duration: number
  /** Keyframes each target property already has, keyed by property name. */
  existingKeyframes?: Partial<Record<"Rotation" | "Scale", number>>
  onApply: (id: AnimationPresetId, duration: number, intensity: number) => void
}

const icons = { spin: Rotate3D, tilt: RotateCwSquare, pulse: Expand }
const AMOUNTS = [
  { label: "Subtle", value: 0.5 },
  { label: "Normal", value: 1 },
  { label: "Strong", value: 1.75 },
]
const TURNS = [1, 2, 3].map((value) => ({ label: String(value), value }))

export function AnimateDialog({
  document,
  open,
  onOpenChange,
  duration,
  existingKeyframes,
  onApply,
}: AnimateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        scrollable={true}
        variant="flush"
        className="max-h-(--spacing-dialog-height) overflow-y-auto sm:max-w-2xl"
      >
        {open && (
          <AnimationChoices
            document={document}
            initialDuration={duration}
            existingKeyframes={existingKeyframes ?? {}}
            onApply={(id, seconds, intensity) => {
              onApply(id, seconds, intensity)
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function SelectionIndicator({
  index,
  compact = false,
}: {
  index: number
  compact?: boolean
}) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-1 -z-10"
    >
      <span
        style={{ "--offset": `${index * 100}%` } as React.CSSProperties}
        className={cn(
          "block h-full w-1/3 translate-x-(--offset) bg-popover shadow-sm ring-1 ring-black/5 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out dark:bg-white/12 dark:ring-white/5",
          compact ? "rounded-lg" : "rounded-xl"
        )}
      />
    </span>
  )
}

function Segmented<T extends number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Array<{ label: string; value: T }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="relative isolate flex w-44 rounded-xl bg-muted p-1 sm:w-48 dark:bg-black/20"
    >
      <SelectionIndicator
        compact
        index={options.findIndex((option) => option.value === value)}
      />
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className="h-8 flex-1 rounded-lg text-xs font-medium text-muted-foreground tabular-nums transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:text-foreground"
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function LengthStepper({
  value,
  valid,
  onChange,
}: {
  value: string
  valid: boolean
  onChange: (value: string) => void
}) {
  const step = (delta: number) => {
    const current = Number(value)
    const base = Number.isFinite(current) ? current : 2
    const next = Math.round((base + delta) * 2) / 2
    onChange(String(Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, next))))
  }
  const stepButton =
    "grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 disabled:hover:bg-transparent"
  return (
    <div
      className={cn(
        "flex w-44 items-center rounded-xl bg-muted p-1 focus-within:ring-2 focus-within:ring-ring sm:w-48",
        !valid && "ring-1 ring-destructive"
      )}
    >
      <button
        type="button"
        aria-label="Shorter"
        disabled={Number(value) <= MIN_LENGTH}
        onClick={() => step(-0.5)}
        className={stepButton}
      >
        <Minus className="size-3.5" />
      </button>
      <label className="flex flex-1 items-baseline justify-center gap-0.5 text-xs font-medium tabular-nums">
        <input
          aria-label="Motion duration"
          aria-invalid={!valid}
          type="number"
          min={MIN_LENGTH}
          max={MAX_LENGTH}
          step="0.1"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          style={
            {
              "--field-width": `${Math.max(1, value.length) + 0.25}ch`,
            } as React.CSSProperties
          }
          className="w-(--field-width) no-spinner bg-transparent text-center outline-none"
        />
        <span className="text-muted-foreground">s</span>
      </label>
      <button
        type="button"
        aria-label="Longer"
        disabled={Number(value) >= MAX_LENGTH}
        onClick={() => step(0.5)}
        className={stepButton}
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  )
}

function AnimationChoices({
  document,
  initialDuration,
  existingKeyframes,
  onApply,
}: {
  document: EditorSnapshot
  initialDuration: number
  existingKeyframes: Partial<Record<"Rotation" | "Scale", number>>
  onApply: AnimateDialogProps["onApply"]
}) {
  const [selected, setSelected] = useState<AnimationPresetId>("spin")
  const [seconds, setSeconds] = useState(String(initialDuration))
  const [intensity, setIntensity] = useState(1)
  const [turns, setTurns] = useState(1)
  const isSpin = selected === "spin"
  const motionAmount = isSpin ? turns : intensity
  const length = Number(seconds)
  const valid =
    Number.isFinite(length) &&
    length >= MIN_LENGTH &&
    length <= MAX_LENGTH &&
    Number(length.toFixed(1)) === length
  const previewLength = valid ? length : initialDuration
  const preset = ANIMATION_PRESETS.find((item) => item.id === selected)!
  const existing = existingKeyframes[preset.property] ?? 0

  const preview = useMemo(
    () => ({
      ...document,
      ...animationPresetPatch(document, selected, previewLength, motionAmount),
    }),
    [document, selected, previewLength, motionAmount]
  )

  return (
    <div className="grid sm:grid-cols-2">
      <div className="flex h-13 items-center px-4 pr-12 sm:col-start-2 sm:row-start-1 sm:h-16 sm:px-6">
        <DialogTitle variant="section">Animate</DialogTitle>
        <DialogDescription className="sr-only">
          Preview a motion on your artwork before applying it to the timeline.
        </DialogDescription>
      </div>
      <AnimationPreview document={preview} />
      <div className="grid gap-4 p-4 sm:gap-6 sm:px-6 sm:pt-0 sm:pb-6">
        <div
          role="group"
          aria-label="Motion presets"
          className="relative isolate grid grid-cols-3 rounded-2xl bg-muted p-1 dark:bg-black/20"
        >
          <SelectionIndicator index={ANIMATION_PRESETS.indexOf(preset)} />
          {ANIMATION_PRESETS.map((item) => {
            const Icon = icons[item.id]
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected === item.id}
                onClick={() => setSelected(item.id)}
                className="flex flex-col items-center gap-1 rounded-xl py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:text-foreground sm:gap-1.5 sm:py-2.5"
              >
                <Icon
                  aria-hidden="true"
                  strokeWidth={1.65}
                  className={cn("size-6", item.id === "tilt" && "rotate-15")}
                />
                {item.name}
              </button>
            )
          })}
        </div>
        <div className="grid gap-2.5 sm:gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Duration</span>
            <LengthStepper
              value={seconds}
              valid={valid}
              onChange={setSeconds}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">
              {isSpin ? "Turns" : "Amount"}
            </span>
            <Segmented
              label={isSpin ? "Spin turns" : "Motion amount"}
              options={isSpin ? TURNS : AMOUNTS}
              value={motionAmount}
              onChange={isSpin ? setTurns : setIntensity}
            />
          </div>
        </div>
        <div className="grid gap-2.5">
          <p
            aria-live="polite"
            className={cn(
              "text-center text-xs text-muted-foreground",
              !valid && "text-destructive"
            )}
          >
            {!valid
              ? "Use 0.5–30 seconds in 0.1s steps."
              : existing > 0
                ? `Replaces ${existing} ${preset.property.toLowerCase()} keyframe${existing === 1 ? "" : "s"}`
                : `Adds ${preset.keyframeFractions.length} ${preset.property.toLowerCase()} keyframes`}
          </p>
          <Button
            shape="rounded"
            disabled={!valid}
            onClick={() => onApply(selected, length, motionAmount)}
            className="h-11"
          >
            Apply {preset.name}
          </Button>
        </div>
      </div>
    </div>
  )
}
