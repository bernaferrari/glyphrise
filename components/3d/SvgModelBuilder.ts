import * as THREE from "three"
import { gradientStopsFromFill } from "./SvgColor"
import {
  ICON_VIEWBOX_SIZE,
  GLYPHRISE_SLASH_DEPTH_RATIO,
  applySvgModelScale,
} from "./SvgSceneUtils"
import { applyIconGradientUvs, iconGradientTexture } from "./SvgGradientTexture"
import { attachSvgWipeCaps } from "./SvgWipeCaps"
import { finiteNumber } from "./SvgGeometry"
import {
  applyInnerElementScale,
  applyMeshSetScale,
  cacheInnerGeometryElements,
} from "./SvgGeometryScale"
import { svgExtrudeBaseSettings } from "./SvgExtrudeSettings"
import { unionOverlappingSvgShapes } from "./SvgShapeUnion"
import { createSvgPathMaterial } from "./SvgPathMaterial"
import {
  collectRoofRidgeHeights,
  computeShapeMedialRoof,
  createSvgShapeGeometry,
  extractShapeMedialRoofContours,
  medialRoofPitchFromHeights,
  type MedialRoofPitch,
} from "./SvgShapeGeometry"
import type { SkeletonRoofResult } from "./StraightSkeleton"
import type { SkeletonRoofInput } from "./StraightSkeletonClient"
import {
  parseSvgShapes,
  type ParsedSvgPath,
  type ParsedSvgShapes,
} from "./SvgParsing"
import type { PathOverride, SvgCanvasProps } from "./SvgTypes"
import {
  createLayerOffset,
  registerSvgGroupDepth,
  type SvgDepthLayer,
} from "./SvgModelDepth"

const isGlyphriseSlashPath = (path: ParsedSvgPath) =>
  (
    path.userData?.node as
      | { getAttribute?: (name: string) => string | null }
      | undefined
  )?.getAttribute?.("data-glyphrise-slash") === "true"

const indexOverrides = (props: SvgCanvasProps, isIconA: boolean) => {
  const overrides = isIconA ? props.pathOverridesA : props.pathOverridesB
  return new Map((overrides ?? []).map((override) => [override.id, override]))
}

// Worker preparation and mesh construction must weld the same visible layers.
// Slash overlays stay separate so the renderer can move them forward.
function collectCutBody(
  { paths, shapesByPath }: ParsedSvgShapes,
  overrides: ReadonlyMap<string, PathOverride>
) {
  const sourceLayerIds: string[] = []
  const shapes: THREE.Shape[] = []
  let firstPath: ParsedSvgPath | undefined
  for (const [pathIndex, path] of paths.entries()) {
    if (isGlyphriseSlashPath(path)) continue
    for (const [shapeIndex, shape] of shapesByPath[pathIndex].entries()) {
      const id = `${pathIndex}:${shapeIndex}`
      if (overrides.get(id)?.visible === false) continue
      firstPath ??= path
      sourceLayerIds.push(id)
      shapes.push(shape)
    }
  }
  if (!firstPath) return null
  return {
    firstPath,
    sourceLayerIds,
    shapes: shapes.length > 1 ? unionOverlappingSvgShapes(shapes) : shapes,
  }
}

/**
 * Extracts the welded shape contours that need straight-skeleton roofs for a
 * carved finish so they can be precomputed off the main thread before mesh
 * construction runs.
 */
export const collectMedialRoofContoursForSvg = ({
  svgContent,
  isIconA,
  props,
}: {
  svgContent: string
  isIconA: boolean
  props: SvgCanvasProps
}): SkeletonRoofInput[] => {
  if (!svgContent) return []
  const baseExtrude = svgExtrudeBaseSettings(props)
  if (!baseExtrude.crownEnabled || baseExtrude.crownMode !== "medial") return []
  let parsedSvg: ParsedSvgShapes
  try {
    parsedSvg = parseSvgShapes(svgContent)
  } catch {
    return []
  }
  const body = collectCutBody(parsedSvg, indexOverrides(props, isIconA))
  if (!body) return []
  return body.shapes
    .map((shape) =>
      extractShapeMedialRoofContours(shape, baseExtrude.curveSegments)
    )
    .filter((input): input is SkeletonRoofInput => input !== null)
}

export const buildSvgIconGroup = ({
  svgContent,
  isIconA,
  props,
  clipPlaneA,
  clipPlaneB,
}: {
  svgContent: string
  isIconA: boolean
  props: SvgCanvasProps
  clipPlaneA: THREE.Plane | null
  clipPlaneB: THREE.Plane | null
}): THREE.Group => {
  const group = new THREE.Group()
  if (!svgContent) return group

  let parsedSvg: ParsedSvgShapes
  try {
    parsedSvg = parseSvgShapes(svgContent)
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : ""
    throw new Error(`Could not parse the SVG geometry.${detail}`)
  }

  const { paths, shapesByPath } = parsedSvg
  const pathCount = paths.length
  const centerOffset = new THREE.Vector3()
  const pendingLayerScales: Array<{
    mesh: THREE.Mesh
    scale: PathOverride["scale"]
  }> = []
  const baseExtrude = svgExtrudeBaseSettings(props)
  const depthLayers: SvgDepthLayer[] = []
  const offsetFor = createLayerOffset(
    baseExtrude,
    pathCount,
    props.layerSpacing
  )

  const clippingPlanes: THREE.Plane[] = []
  const isWipeActive =
    props.transitionType === "wipe" &&
    (props.wipeDirection.x !== 0 || props.wipeDirection.y !== 0)

  if (isWipeActive) {
    if (isIconA && clipPlaneA) clippingPlanes.push(clipPlaneA)
    if (!isIconA && clipPlaneB) clippingPlanes.push(clipPlaneB)
  }

  const isCrossfade = props.transitionType === "fade"
  // Material Symbols are authored in a stable 24x24 icon space. Keep color
  // sampling in that same space so wipe pairs do not remap/reverse gradients.
  const iconBounds = new THREE.Box2(
    new THREE.Vector2(0, 0),
    new THREE.Vector2(ICON_VIEWBOX_SIZE, ICON_VIEWBOX_SIZE)
  )

  let layerOrder = 0
  const overrideByLayerId = indexOverrides(props, isIconA)
  const gradientType = props.gradientType ?? "linear"
  const gradientStops = gradientStopsFromFill(
    isIconA ? props.colorAStops : props.colorBStops,
    isIconA ? props.colorA : props.colorB,
    isIconA
      ? props.colorASecondary || props.colorA
      : props.colorBSecondary || props.colorB
  )
  const gradientMap = props.enableGradient
    ? iconGradientTexture(
        group,
        gradientType,
        gradientStops,
        props.materialPreset
      )
    : null

  const wantsMedialRoof =
    baseExtrude.crownEnabled && baseExtrude.crownMode === "medial"
  const body = wantsMedialRoof
    ? collectCutBody(parsedSvg, overrideByLayerId)
    : null

  // Precompute every welded shape's skeleton roof so the chisel pitch can be
  // derived from the combined ridge statistics. One shared pitch keeps all
  // strokes of the icon (and every glyph of a multi-shape text) meeting
  // their medial ridge lines at the same angle, like the reference numbers.
  const medialRoofByShape = new Map<THREE.Shape, SkeletonRoofResult | null>()
  let sharedRoofPitch: MedialRoofPitch | null = null
  if (body) {
    const ridgeHeightsByShape: number[][] = []
    body.shapes.forEach((shape) => {
      const roof = computeShapeMedialRoof(shape, baseExtrude.curveSegments)
      medialRoofByShape.set(shape, roof)
      if (roof) ridgeHeightsByShape.push(collectRoofRidgeHeights(roof))
    })
    sharedRoofPitch = medialRoofPitchFromHeights(
      ridgeHeightsByShape,
      baseExtrude,
      baseExtrude.depth
    )
  }

  // Allocate a material only once the shape has produced usable geometry.
  const addLayer = ({
    shape,
    path,
    layerId,
    materialOrder,
    renderOrder,
    isSlashOverlay,
    override,
  }: {
    shape: THREE.Shape
    path: ParsedSvgPath
    layerId: string
    renderOrder: number
    materialOrder: number
    isSlashOverlay: boolean
    override?: PathOverride
  }) => {
    const points = shape.getPoints(12)
    if (
      points.length < 2 ||
      points.some((pt) => !Number.isFinite(pt.x) || !Number.isFinite(pt.y))
    )
      return null
    const shapeSize = new THREE.Box2()
      .setFromPoints(points)
      .getSize(new THREE.Vector2())
    if (!Number.isFinite(shapeSize.x) || !Number.isFinite(shapeSize.y))
      return null
    const depthMultiplier = Math.max(
      0.02,
      finiteNumber(override?.depthMultiplier ?? 1, 1)
    )
    const result = createSvgShapeGeometry({
      shape,
      shapeSize,
      baseExtrude,
      depthMultiplier,
      bevelEnabled: props.bevelEnabled,
      slashDepthRatio: GLYPHRISE_SLASH_DEPTH_RATIO,
      isSlashOverlay,
      medialRoofPlan: wantsMedialRoof
        ? { roof: medialRoofByShape.get(shape) ?? null, pitch: sharedRoofPitch }
        : undefined,
    })
    if (!result) return null
    const { geometry, extrude } = result
    applyIconGradientUvs(geometry, iconBounds)
    const color =
      override?.color ||
      (path.color
        ? `#${path.color.getHexString()}`
        : isIconA
          ? props.colorA
          : props.colorB)
    const material = createSvgPathMaterial({
      props,
      color,
      isIconA,
      isCrossfade,
      gradientMap,
      layerOrder: materialOrder,
      isSlashOverlay,
      clippingPlanes,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.userData.pathLayerId = layerId
    mesh.userData.iconColorRole = isIconA ? "a" : "b"
    mesh.renderOrder = isSlashOverlay ? 100 + renderOrder : renderOrder
    mesh.castShadow = true
    mesh.receiveShadow = true
    if (override?.scale)
      pendingLayerScales.push({ mesh, scale: override.scale })
    group.add(mesh)
    return { mesh, shape, shapeSize, depthMultiplier, isSlashOverlay, extrude }
  }

  // A carved body uses a single material at z=0. The union already accounts
  // for visibility and no longer has one-to-one source paths for depth edits.
  if (body) {
    body.shapes.forEach((shape, shapeIndex) => {
      const layer = addLayer({
        shape,
        path: body.firstPath,
        layerId: `cut:${shapeIndex}`,
        materialOrder: layerOrder,
        renderOrder: layerOrder,
        isSlashOverlay: false,
      })
      if (!layer) return
      layer.mesh.userData.cutSourceLayerIds = body.sourceLayerIds
      layerOrder += 1
    })
  }

  paths.forEach((path, pathIndex) => {
    const isSlashOverlay = isGlyphriseSlashPath(path)
    // Preserve the source order even for hidden or welded pieces.
    for (const [shapeIndex, shape] of shapesByPath[pathIndex].entries()) {
      const renderOrder = layerOrder++
      if (body && !isSlashOverlay) continue
      const layerId = `${pathIndex}:${shapeIndex}`
      const override = overrideByLayerId.get(layerId)
      if (override?.visible === false) continue
      const layer = addLayer({
        shape,
        path,
        layerId,
        materialOrder: pathIndex,
        renderOrder,
        isSlashOverlay,
        override,
      })
      if (!layer) continue
      depthLayers.push({ ...layer, pathIndex })
      layer.mesh.position.z = offsetFor(
        pathIndex,
        isSlashOverlay,
        layer.extrude.shapeDepth
      )
    }
  })

  cacheInnerGeometryElements(group)
  applyInnerElementScale(group, props.innerElementScale)

  if (group.children.length > 0) {
    // Align paired icons by the SVG coordinate system, not by each icon's
    // individual mass. Otherwise adding a slash changes the origin and the
    // base glyph no longer overlaps the unslashed version during a wipe.
    centerOffset.set(ICON_VIEWBOX_SIZE / 2, ICON_VIEWBOX_SIZE / 2, 0)
    group.children.forEach((child) => {
      child.position.x -= centerOffset.x
      child.position.y -= centerOffset.y
      child.position.z -= centerOffset.z
    })
  }

  pendingLayerScales.forEach(({ mesh, scale }) => {
    if (scale) applyMeshSetScale([mesh], scale)
  })

  applySvgModelScale(group)
  registerSvgGroupDepth(group, pathCount, depthLayers)
  const capPlane = isIconA ? clipPlaneA : clipPlaneB
  if (capPlane) attachSvgWipeCaps(group, capPlane)

  return group
}
