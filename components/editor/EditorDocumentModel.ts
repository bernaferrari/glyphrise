import {
  MAX_TIMELINE_DURATION,
  MIN_TIMELINE_DURATION,
  createEditorId,
  type EditorSnapshot,
} from "./EditorModel"
import { validateAndSanitizeSvg } from "./SvgImportModel"
import { isMaterialPresetId } from "../3d/MaterialPresets"
import { isEasingType } from "./TimelineModel"

/** Unreleased format: bump and break rather than migrate until people rely on it. */
export const EDITOR_DOCUMENT_VERSION = 1
export const MAX_PROJECT_FILE_BYTES = 5_000_000

export type EditorProjectMetadata = {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export type EditorDocumentFile = {
  version: typeof EDITOR_DOCUMENT_VERSION
  savedAt: string
  project: EditorProjectMetadata
  snapshot: EditorSnapshot
}

export type ParsedEditorDocument = {
  project: EditorProjectMetadata
  snapshot: EditorSnapshot
}

export const isObjectRecord = (
  value: unknown
): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const MAX_COLLECTION_SIZE = 2_000
const MAX_STRING_LENGTH = 256
const TRANSITION_TYPES = new Set(["cut", "fade", "wipe"])
const GRADIENT_TYPES = new Set(["linear", "radial", "conic", "mesh"])

const isFiniteEditorNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e6

const isShortString = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_STRING_LENGTH

export const isProjectMetadata = (
  value: unknown
): value is EditorProjectMetadata =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  value.id.length > 0 &&
  isShortString(value.name) &&
  value.name.trim().length > 0 &&
  isShortString(value.createdAt) &&
  isShortString(value.updatedAt)

const isBoundedArray = (
  value: unknown,
  limit = MAX_COLLECTION_SIZE
): value is unknown[] => Array.isArray(value) && value.length <= limit

const isVec3 = (value: unknown) =>
  isObjectRecord(value) &&
  isFiniteEditorNumber(value.x) &&
  isFiniteEditorNumber(value.y) &&
  isFiniteEditorNumber(value.z)

const isVec2 = (value: unknown) =>
  isObjectRecord(value) &&
  isFiniteEditorNumber(value.x) &&
  isFiniteEditorNumber(value.y)

const isEasing = isEasingType

const isGradientType = (value: unknown) =>
  typeof value === "string" && GRADIENT_TYPES.has(value)

const isFillStop = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  isShortString(value.color) &&
  isFiniteEditorNumber(value.position) &&
  (value.x === undefined || isFiniteEditorNumber(value.x)) &&
  (value.y === undefined || isFiniteEditorNumber(value.y))

const isFillKeyframe = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  isFiniteEditorNumber(value.time) &&
  isEasing(value.easing) &&
  (value.gradientType === undefined || isGradientType(value.gradientType)) &&
  isBoundedArray(value.stops, 32) &&
  value.stops.every(isFillStop)

const isScalarKeyframe = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  isFiniteEditorNumber(value.time) &&
  isFiniteEditorNumber(value.value) &&
  isEasing(value.easing)

const isVectorKeyframe = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  isFiniteEditorNumber(value.time) &&
  isVec3(value.value) &&
  isEasing(value.easing)

const isMaterialSettings = (value: unknown) =>
  isObjectRecord(value) &&
  [
    value.roughness,
    value.metalness,
    value.reflectance,
    value.clearcoat,
    value.clearcoatRoughness,
    value.transmission,
    value.thickness,
    value.emissiveIntensity,
  ].every(isFiniteEditorNumber)

const isMaterialKeyframe = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  isFiniteEditorNumber(value.time) &&
  isMaterialSettings(value.value) &&
  isEasing(value.easing)

const isPathOverride = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  typeof value.visible === "boolean" &&
  isShortString(value.color) &&
  isFiniteEditorNumber(value.depthMultiplier) &&
  (value.scale === undefined || isVec3(value.scale))

const isShapeStop = (value: unknown) => {
  if (
    !isObjectRecord(value) ||
    !isShortString(value.id) ||
    !isFiniteEditorNumber(value.time) ||
    !isShortString(value.iconId) ||
    !(value.iconName === undefined || isShortString(value.iconName)) ||
    typeof value.svgContent !== "string" ||
    !isShortString(value.color) ||
    !isShortString(value.colorSecondary) ||
    !isEasing(value.easing) ||
    !(
      typeof value.transitionType === "string" &&
      TRANSITION_TYPES.has(value.transitionType)
    ) ||
    !isVec2(value.wipeDirection) ||
    !(
      value.transitionStart === undefined ||
      isFiniteEditorNumber(value.transitionStart)
    ) ||
    !(
      value.transitionEnd === undefined ||
      isFiniteEditorNumber(value.transitionEnd)
    )
  ) {
    return false
  }

  try {
    validateAndSanitizeSvg(value.svgContent)
  } catch {
    return false
  }

  return (
    (value.fillGradientType === undefined ||
      isGradientType(value.fillGradientType)) &&
    (value.fillStops === undefined ||
      (isBoundedArray(value.fillStops, 32) &&
        value.fillStops.every(isFillStop))) &&
    (value.fillKeyframes === undefined ||
      (isBoundedArray(value.fillKeyframes, 500) &&
        value.fillKeyframes.every(isFillKeyframe))) &&
    (value.pathOverrides === undefined ||
      (isBoundedArray(value.pathOverrides, MAX_COLLECTION_SIZE) &&
        value.pathOverrides.every(isPathOverride)))
  )
}

const isTimelineTrack = (value: unknown) =>
  isObjectRecord(value) &&
  isShortString(value.id) &&
  isShortString(value.name) &&
  isShortString(value.color) &&
  isFiniteEditorNumber(value.min) &&
  isFiniteEditorNumber(value.max) &&
  isFiniteEditorNumber(value.defaultValue) &&
  isBoundedArray(value.keyframes, 500) &&
  value.keyframes.every(isScalarKeyframe)

export const isPersistedEditorSnapshot = (
  value: unknown
): value is EditorSnapshot => {
  if (!isObjectRecord(value)) return false
  return (
    (value.activeRecipeId === null || isShortString(value.activeRecipeId)) &&
    isFiniteEditorNumber(value.duration) &&
    value.duration >= MIN_TIMELINE_DURATION &&
    value.duration <= MAX_TIMELINE_DURATION &&
    isBoundedArray(value.shapes) &&
    value.shapes.length > 0 &&
    value.shapes.every(isShapeStop) &&
    typeof value.materialPreset === "string" &&
    isMaterialPresetId(value.materialPreset) &&
    isMaterialSettings(value.materialSettings) &&
    isBoundedArray(value.materialKeyframes, 500) &&
    value.materialKeyframes.every(isMaterialKeyframe) &&
    isFiniteEditorNumber(value.extrusionDepth) &&
    typeof value.bevelEnabled === "boolean" &&
    isFiniteEditorNumber(value.bevelThickness) &&
    isFiniteEditorNumber(value.bevelSize) &&
    isFiniteEditorNumber(value.bevelSegments) &&
    isFiniteEditorNumber(value.geometryQuality) &&
    isBoundedArray(value.qualityKeyframes, 500) &&
    value.qualityKeyframes.every(isScalarKeyframe) &&
    isFiniteEditorNumber(value.layerSpacing) &&
    isVec3(value.innerElementScale) &&
    isBoundedArray(value.innerScaleKeyframes, 500) &&
    value.innerScaleKeyframes.every(isVectorKeyframe) &&
    isFiniteEditorNumber(value.objectScale) &&
    isVec3(value.objectScaleAxes) &&
    isVec3(value.moveOffset) &&
    isBoundedArray(value.moveKeyframes, 500) &&
    value.moveKeyframes.every(isVectorKeyframe) &&
    typeof value.enableGradient === "boolean" &&
    (value.fillMode === "solid" || value.fillMode === "gradient") &&
    isShortString(value.fillColor) &&
    isShortString(value.fillColorSecondary) &&
    isGradientType(value.fillGradientType) &&
    (value.fillStops === undefined ||
      (isBoundedArray(value.fillStops, 32) &&
        value.fillStops.every(isFillStop))) &&
    isBoundedArray(value.fillKeyframes, 500) &&
    value.fillKeyframes.every(isFillKeyframe) &&
    isVec3(value.rotationOffset) &&
    isBoundedArray(value.rotationAxisKeyframes, 500) &&
    value.rotationAxisKeyframes.every(isVectorKeyframe) &&
    isShortString(value.keyLightColor) &&
    isFiniteEditorNumber(value.keyLightIntensity) &&
    isVec3(value.keyLightPosition) &&
    isFiniteEditorNumber(value.keyLightSoftness) &&
    isBoundedArray(value.keyLightPositionKeyframes, 500) &&
    value.keyLightPositionKeyframes.every(isVectorKeyframe) &&
    isBoundedArray(value.tracks, 32) &&
    value.tracks.every(isTimelineTrack)
  )
}

export const normalizeEditorSnapshot = (
  snapshot: EditorSnapshot
): EditorSnapshot => ({
  ...snapshot,
  shapes: snapshot.shapes.map((shape) => ({
    ...shape,
    svgContent: validateAndSanitizeSvg(shape.svgContent),
  })),
})

export const normalizeProjectName = (value: string) =>
  value.replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled"

export const projectCopyName = (value: string, suffix = " copy") => {
  const normalizedName = normalizeProjectName(value)
  const availableBaseLength = 80 - suffix.length
  const baseName = normalizedName.slice(0, availableBaseLength).trimEnd()
  return `${baseName}${suffix}`
}

export const createProjectMetadata = (
  name = "Untitled",
  now = new Date().toISOString()
): EditorProjectMetadata => ({
  id: createEditorId("project"),
  name: normalizeProjectName(name),
  createdAt: now,
  updatedAt: now,
})

export const parseEditorDocument = (
  value: unknown
): ParsedEditorDocument | null => {
  if (!isObjectRecord(value) || value.version !== EDITOR_DOCUMENT_VERSION)
    return null
  if (!isProjectMetadata(value.project)) return null
  return isPersistedEditorSnapshot(value.snapshot)
    ? {
        project: {
          ...value.project,
          name: normalizeProjectName(value.project.name),
        },
        snapshot: normalizeEditorSnapshot(value.snapshot),
      }
    : null
}

// External files become a new local project; stored documents still retain
// their original identity through parseEditorDocument.
export const parseImportedEditorDocument = (
  value: unknown
): ParsedEditorDocument | null => {
  const document = parseEditorDocument(value)
  if (!document) return null

  return {
    project: createProjectMetadata(
      projectCopyName(document.project.name, " (imported copy)")
    ),
    snapshot: document.snapshot,
  }
}

export const parseEditorDocumentSnapshot = (value: unknown) =>
  parseEditorDocument(value)?.snapshot ?? null

export const createEditorDocumentFile = (
  snapshot: EditorSnapshot,
  project: EditorProjectMetadata
): EditorDocumentFile => {
  const previousTime = Date.parse(project.updatedAt)
  const savedAt = new Date(
    Math.max(
      Date.now(),
      Number.isFinite(previousTime) && previousTime < 8.64e15
        ? previousTime + 1
        : 0
    )
  ).toISOString()
  return {
    version: EDITOR_DOCUMENT_VERSION,
    savedAt,
    project: {
      ...project,
      name: normalizeProjectName(project.name),
      updatedAt: savedAt,
    },
    snapshot: normalizeEditorSnapshot(snapshot),
  }
}

export const serializeProject = (documentFile: EditorDocumentFile) => {
  if (!isPersistedEditorSnapshot(documentFile.snapshot))
    throw new Error(
      "The project exceeds the supported editing limits. Undo the last edit and try again."
    )
  const raw = JSON.stringify(documentFile)
  if (new TextEncoder().encode(raw).length > MAX_PROJECT_FILE_BYTES)
    throw new Error(
      "The project exceeds 5 MB. Remove a large icon or undo the last edit to save."
    )
  return raw
}
