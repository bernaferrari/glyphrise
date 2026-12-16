import { makeFillStops } from "../components/editor/FillStopModel"
import { z } from "zod"
import {
  ANIMATION_PRESETS,
  animationPresetPatch,
} from "../components/editor/AnimationPresetModel"
import {
  createEditorDocumentFile,
  createProjectMetadata,
  parseEditorDocument,
  serializeProject,
} from "../components/editor/EditorDocumentModel"
import {
  createEditorId,
  EXTRUDE_MAX,
  LIGHT_MAX,
  type EditorSnapshot,
} from "../components/editor/EditorModel"
import { createDefaultEditorSnapshot } from "../components/editor/EditorProjectModel"
import { createImportedEditorSnapshot } from "../components/editor/StarterProjectModel"
import {
  MATERIAL_METADATA,
  materialDefaultSettings,
} from "../components/editor/FinishRegistry"
import { PRESET_ICONS } from "../components/editor/IconLibrary"
import { createShapeStop } from "../components/editor/ShapeSequenceModel"
import { resizeTimeline } from "../components/editor/TimelineDurationModel"
import { validateAndSanitizeSvg } from "../components/editor/SvgImportModel"
import { createDocumentFrameEvaluator } from "../components/editor/EditorFrameModel"
import { STATIC_STUDIO_LIGHTING } from "../components/editor/LightEditActions"
import { createExportSceneSnapshot } from "../components/editor/ExportSceneSnapshot"
import { generateR3fCode } from "../components/editor/ExportR3fTemplate"

const finishes = Object.keys(
  MATERIAL_METADATA
) as (keyof typeof MATERIAL_METADATA)[]
export const listFinishes = () =>
  finishes.map((id) => ({
    id,
    ...MATERIAL_METADATA[id],
    defaults: materialDefaultSettings(id),
  }))
export const animations = [
  ...ANIMATION_PRESETS,
  { id: "float", description: "Rise gently and return." },
]
export function searchIcons(query = "") {
  return PRESET_ICONS.filter((i) =>
    [i.name, i.id, ...(i.tags ?? [])]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase())
  ).map(({ id, name, tags }) => ({ id, name, tags }))
}
const duration = z.number().min(0.5).max(30).multipleOf(0.1)
export const changes = z
  .strictObject({
    name: z.string().trim().min(1).max(80).optional(),
    finish: z.enum(finishes).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    depth: z.number().min(0.2).max(EXTRUDE_MAX).optional(),
    brightness: z.number().min(0).max(LIGHT_MAX).optional(),
    duration: duration.optional(),
    animation: z
      .strictObject({
        preset: z.enum(["pulse", "spin", "tilt", "float"]),
        duration: duration.optional(),
        intensity: z.number().min(0.25).max(2).optional(),
        loop: z.literal(true).optional(),
      })
      .optional(),
  })
  .refine(
    (v) => v.duration === undefined || v.animation?.duration === undefined,
    "Specify duration only once"
  )
export const recipe = z.union([
  changes.safeExtend({ icon: z.string().min(1) }),
  changes.safeExtend({ svg: z.string().min(1) }),
])
export function recipeSchema() {
  return {
    ...z.toJSONSchema(recipe),
    title: "Glyphrise recipe",
    not: {
      required: ["duration", "animation"],
      properties: { animation: { required: ["duration"] } },
    },
  }
}
export type Recipe = z.infer<typeof recipe>
function edit(source: EditorSnapshot, options: z.infer<typeof changes>) {
  const { color, finish, depth, brightness, animation } = options
  const seconds = options.duration ?? animation?.duration ?? source.duration
  const s = {
    ...source,
    ...resizeTimeline(source, seconds),
    activeRecipeId: null,
  }
  if (finish)
    Object.assign(s, {
      materialPreset: finish,
      materialSettings: materialDefaultSettings(finish),
      materialKeyframes: [],
    })
  if (color) {
    s.fillMode = "solid"
    s.fillColor = color
    s.fillColorSecondary = color
    s.fillStops = makeFillStops(color, color, true)
    s.fillKeyframes = []
    s.shapes = s.shapes.map((shape) => ({
      ...shape,
      color,
      colorSecondary: color,
      fillStops: makeFillStops(color, color, true),
      fillKeyframes: [],
    }))
  }
  if (depth !== undefined) s.extrusionDepth = depth
  if (brightness !== undefined) s.keyLightIntensity = brightness
  s.tracks = s.tracks.map((t) =>
    (depth !== undefined && t.id === "extrusion") ||
    (brightness !== undefined && t.id === "lighting")
      ? { ...t, keyframes: [] }
      : t
  )
  if (animation) {
    const strength = animation.intensity ?? 1
    if (animation.preset === "float") {
      s.moveKeyframes = [0, 0.5, 1].map((f) => ({
        id: createEditorId("move"),
        time: f * seconds,
        easing: "ease-in-out",
        value: {
          ...s.moveOffset,
          y: s.moveOffset.y + (f === 0.5 ? 6 * strength : 0),
        },
      }))
    } else
      Object.assign(
        s,
        animationPresetPatch(s, animation.preset, seconds, strength)
      )
  }
  return s
}
function checked(
  snapshot: EditorSnapshot,
  project: ReturnType<typeof createProjectMetadata>
) {
  const file = createEditorDocumentFile(snapshot, project)
  serializeProject(file)
  return file
}
export function createProject(input: unknown) {
  const spec = recipe.parse(input)
  const icon =
    "icon" in spec
      ? PRESET_ICONS.find(
          (i) =>
            i.id === spec.icon ||
            i.name.toLowerCase() === spec.icon.toLowerCase()
        )
      : undefined
  if (!icon && "icon" in spec)
    throw Error("Unknown icon. Search with glyphrise icons or supply svg.")
  const svg =
    "svg" in spec ? validateAndSanitizeSvg(spec.svg) : icon!.svgContent
  const base = createImportedEditorSnapshot(createDefaultEditorSnapshot(), svg)
  if (icon) base.shapes = [createShapeStop(icon, 0)]
  base.rotationOffset = { x: 0, y: 0, z: 0 }
  return checked(
    edit(base, {
      finish: "satin",
      color: icon?.defaultTint ?? "#7c5cff",
      ...spec,
    }),
    createProjectMetadata(spec.name ?? icon?.name ?? "Custom icon")
  )
}
export function readProject(input: unknown) {
  const doc = parseEditorDocument(input)
  if (!doc)
    throw Error("Expected a Glyphrise v1 project. For a recipe, use create.")
  return doc
}
export function updateProject(input: unknown, patch: unknown) {
  const { snapshot, project } = readProject(input)
  const options = changes.parse(patch)
  return checked(edit(snapshot, options), {
    ...project,
    name: options.name ?? project.name,
  })
}
export function reactCode(snapshot: EditorSnapshot, time = 0) {
  return generateR3fCode(
    createExportSceneSnapshot(
      snapshot,
      createDocumentFrameEvaluator(snapshot)(time),
      STATIC_STUDIO_LIGHTING
    )
  )
}
