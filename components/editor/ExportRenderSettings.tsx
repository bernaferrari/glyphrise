"use client"

import { useId, useState } from "react"
import { Grid2x2, Image as ImageIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { ColorPicker } from "@/components/ui/color-picker"
import { EXPORT_SIZE_PRESETS, type ExportSettings } from "./ExportSettingsModel"
import type { VideoContainer } from "../3d/SvgTypes"
import { FRAME_COUNT_PRESETS, frameSheetLayout } from "./ExportFrameSheet"

/** Backgrounds people actually pick, plus any color. */
const BACKGROUND_SWATCHES = [
  { color: "#17151f", label: "Ink" },
  { color: "#ffffff", label: "White" },
  { color: "#e3ddff", label: "Lilac" },
  { color: "#ffddcb", label: "Peach" },
]

function Section({
  label,
  value,
  children,
}: {
  label: string
  value?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="grid min-w-0 gap-2">
      <div className="flex items-baseline justify-between gap-3 text-ui">
        <h3 className="font-medium text-foreground">{label}</h3>
        {value ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {value}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function SizeField({
  label,
  short,
  value,
  invalid,
  onChange,
}: {
  label: string
  short: string
  value: number
  invalid: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-border bg-background/50 px-3 text-xs focus-within:ring-2 focus-within:ring-ring/40">
      <span aria-hidden="true" className="font-medium text-muted-foreground">
        {short}
      </span>
      <input
        type="number"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={invalid || undefined}
        min={64}
        max={4096}
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) => onChange(Number(event.target.value))}
        className="min-w-0 flex-1 bg-transparent text-base text-foreground tabular-nums outline-none aria-invalid:text-destructive md:text-sm"
      />
      <span aria-hidden="true" className="text-muted-foreground">
        px
      </span>
    </label>
  )
}

export function ExportRenderSettings({
  settings,
  previewUrl,
  formats,
  video,
  disabled,
  invalidSize,
  palette,
  onChange,
}: {
  previewUrl: string | null
  settings: ExportSettings
  formats: VideoContainer[]
  video: boolean
  disabled: boolean
  invalidSize: boolean
  /** Colors the icon uses, offered as backgrounds. */
  palette: string[]
  onChange: (patch: Partial<ExportSettings>) => void
}) {
  const transparent = settings.backgroundMode === "transparent"
  const isSheet = settings.frames > 1
  const sheet = frameSheetLayout(settings, settings)
  // Coming back to Sheet restores the last count rather than resetting it.
  const [sheetFrames, setSheetFrames] = useState(isSheet ? settings.frames : 8)
  const backgrounds = video
    ? BACKGROUND_SWATCHES
    : [{ color: null, label: "Transparent" }, ...BACKGROUND_SWATCHES]
  const current = transparent ? null : settings.backgroundColor.toLowerCase()
  const selected = backgrounds.find((item) => item.color === current)
  return (
    <fieldset
      disabled={disabled}
      className={cn(
        "grid min-w-0 disabled:opacity-60",
        video || isSheet ? "gap-3" : "gap-7"
      )}
    >
      {!video && (
        <Section
          label="Image type"
          value={isSheet ? `${sheet.count} frames` : undefined}
        >
          <Segmented
            label="Image type"
            value={isSheet ? "sheet" : "still"}
            options={[
              {
                value: "still",
                label: "Still",
                icon: <ImageIcon size={16} aria-hidden="true" />,
              },
              {
                value: "sheet",
                label: "Sheet",
                icon: <Grid2x2 size={16} aria-hidden="true" />,
              },
            ]}
            onChange={(mode) =>
              onChange({ frames: mode === "sheet" ? sheetFrames : 1 })
            }
          />
          {isSheet && (
            <div className="grid gap-2">
              <Segmented
                label="Count"
                value={settings.frames}
                options={FRAME_COUNT_PRESETS.map((count) => ({
                  value: count,
                  label: String(count),
                }))}
                onChange={(frames) => {
                  setSheetFrames(frames)
                  onChange({ frames })
                }}
              />
              <Segmented
                label="Layout"
                value={settings.frameArrangement}
                options={[
                  { value: "auto", label: "Auto" },
                  { value: "row", label: "Row" },
                  { value: "column", label: "Column" },
                ]}
                onChange={(frameArrangement) => onChange({ frameArrangement })}
              />
              <p className="text-xs leading-5 text-muted-foreground tabular-nums">
                {sheet.columns} × {sheet.rows} grid · {sheet.cellWidth} ×{" "}
                {sheet.cellHeight} px per frame.
                {(sheet.width !== settings.width ||
                  sheet.height !== settings.height) &&
                  ` The PNG will be ${sheet.width} × ${sheet.height} px to fit equal frames.`}
              </p>
            </div>
          )}
        </Section>
      )}

      <Section label="Dimensions">
        <div
          role="group"
          aria-label="Aspect ratio"
          className="grid grid-cols-4 gap-1.5"
        >
          {EXPORT_SIZE_PRESETS.map((preset) => {
            const ratio = preset.width / preset.height
            return (
              <button
                key={preset.id}
                type="button"
                aria-label={`${preset.label} ${preset.ratio}`}
                title={preset.label}
                aria-pressed={
                  settings.width === preset.width &&
                  settings.height === preset.height
                }
                onClick={() =>
                  onChange({ width: preset.width, height: preset.height })
                }
                className="group flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border text-muted-foreground transition-[background-color,border-color,box-shadow] hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-primary aria-pressed:bg-primary/[0.08] aria-pressed:text-foreground"
              >
                <span
                  aria-hidden="true"
                  className="grid size-4 place-items-center max-[360px]:hidden"
                >
                  <span
                    className="h-(--element-height) w-(--element-width) rounded-xs border border-current transition-colors group-aria-pressed:border-primary group-aria-pressed:bg-primary/20"
                    style={
                      {
                        "--element-width": `${ratio >= 1 ? 100 : 100 * ratio}%`,
                        "--element-height": `${ratio >= 1 ? 100 / ratio : 100}%`,
                      } as React.CSSProperties
                    }
                  />
                </span>
                <span className="text-xs font-medium tabular-nums">
                  {preset.ratio}
                </span>
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <SizeField
            label="Width"
            short="W"
            value={settings.width}
            invalid={invalidSize}
            onChange={(width) => onChange({ width })}
          />
          <span aria-hidden="true" className="text-muted-foreground">
            ×
          </span>
          <SizeField
            label="Height"
            short="H"
            value={settings.height}
            invalid={invalidSize}
            onChange={(height) => onChange({ height })}
          />
        </div>
        {invalidSize ? (
          <p role="alert" className="text-xs text-destructive">
            Use a width and height between 64 and 4096 px.
          </p>
        ) : null}
      </Section>

      <Section
        label="Background"
        value={selected?.label ?? settings.backgroundColor.toUpperCase()}
      >
        <div className="flex gap-2">
          {backgrounds.map(({ color, label }) => (
            <button
              key={label}
              type="button"
              title={label}
              aria-label={label + " background"}
              aria-pressed={current === color}
              className={cn(
                "group grid h-12 min-w-0 flex-1 place-items-center overflow-hidden rounded-xl inset-ring inset-ring-foreground/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2 aria-pressed:ring-offset-popover",
                color
                  ? "[background:var(--preview-background)]"
                  : "bg-checkerboard"
              )}
              style={{ "--preview-background": color } as React.CSSProperties}
              onClick={() =>
                onChange(
                  color
                    ? { backgroundMode: "color", backgroundColor: color }
                    : { backgroundMode: "transparent" }
                )
              }
            >
              {previewUrl && (
                <img
                  alt=""
                  src={previewUrl}
                  className="size-full min-h-0 object-contain motion-safe:transition-transform motion-safe:group-hover:scale-110"
                />
              )}
            </button>
          ))}
          <ColorPicker
            aria-label="Custom background color"
            variant="swatch"
            selected={!selected}
            value={settings.backgroundColor}
            palette={palette}
            onChange={(backgroundColor) =>
              onChange({ backgroundMode: "color", backgroundColor })
            }
          />
        </div>
      </Section>

      {video && (
        <>
          <VideoChoice
            label="Frame rate"
            value={settings.frameRate}
            options={([24, 30, 60] as const).map((rate) => ({
              value: rate,
              label: `${rate} fps`,
            }))}
            onChange={(frameRate) => onChange({ frameRate })}
          />
          <VideoChoice
            label="Quality"
            value={settings.videoBitsPerSecond}
            options={[
              { value: 4_000_000, label: "Standard" },
              { value: 8_000_000, label: "High" },
              { value: 16_000_000, label: "Max" },
            ]}
            onChange={(videoBitsPerSecond) => onChange({ videoBitsPerSecond })}
          />
          {formats.length > 1 && (
            <VideoChoice
              label="File type"
              value={settings.container}
              options={formats.map((format) => ({
                value: format,
                label: format.toUpperCase(),
              }))}
              onChange={(container) => onChange({ container })}
            />
          )}
        </>
      )}
    </fieldset>
  )
}

/** Small option sets read better as segmented choices than dropdowns. */
function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: string; icon?: React.ReactNode }>
  onChange: (value: T) => void
}) {
  const group = useId()
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-xl bg-muted p-1"
    >
      {options.map((option) => (
        <label
          key={String(option.value)}
          className="relative flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-1 text-ui text-muted-foreground tabular-nums transition-colors hover:text-foreground has-checked:bg-popover has-checked:font-medium has-checked:text-foreground has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-ring dark:has-checked:bg-foreground/10"
        >
          <input
            type="radio"
            name={group}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.icon}
          {option.label}
        </label>
      ))}
    </div>
  )
}

function VideoChoice<T extends string | number>(
  props: React.ComponentProps<typeof Segmented<T>>
) {
  return (
    <div className="grid items-center gap-2 min-[375px]:grid-cols-[5rem_1fr]">
      <span className="text-ui font-medium">{props.label}</span>
      <Segmented {...props} />
    </div>
  )
}
