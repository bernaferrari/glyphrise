import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js"
import * as THREE from "three"
import { normalizeSvgToIconViewBox } from "./SvgText"
import { unionOverlappingSvgShapes } from "./SvgShapeUnion"

export type ParsedSvgPath = ReturnType<SVGLoader["parse"]>["paths"][number]

export type ParsedSvgShapes = {
  paths: ParsedSvgPath[]
  shapesByPath: THREE.Shape[][]
}

const PARSED_SVG_SHAPE_CACHE_LIMIT = 48
const parsedSvgShapeCache = new Map<string, ParsedSvgShapes>()

const rememberParsedSvgShapes = (cacheKey: string, parsed: ParsedSvgShapes) => {
  if (parsedSvgShapeCache.size >= PARSED_SVG_SHAPE_CACHE_LIMIT) {
    const oldestKey = parsedSvgShapeCache.keys().next().value
    if (oldestKey !== undefined) parsedSvgShapeCache.delete(oldestKey)
  }
  parsedSvgShapeCache.set(cacheKey, parsed)
  return parsed
}

const STROKE_CAP_SEGMENTS = 6

const createStrokeCapsuleShape = (
  a: THREE.Vector2,
  b: THREE.Vector2,
  halfWidth: number
): THREE.Shape => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  const points: THREE.Vector2[] = []

  if (length < 1e-5) {
    const segments = STROKE_CAP_SEGMENTS * 2
    for (let index = 0; index < segments; index += 1) {
      const angle = (index / segments) * Math.PI * 2
      points.push(
        new THREE.Vector2(
          a.x + Math.cos(angle) * halfWidth,
          a.y + Math.sin(angle) * halfWidth
        )
      )
    }
    return new THREE.Shape(points)
  }

  const baseAngle = Math.atan2(dy, dx)
  for (let index = 0; index <= STROKE_CAP_SEGMENTS; index += 1) {
    const angle =
      baseAngle - Math.PI / 2 + (index / STROKE_CAP_SEGMENTS) * Math.PI
    points.push(
      new THREE.Vector2(
        b.x + Math.cos(angle) * halfWidth,
        b.y + Math.sin(angle) * halfWidth
      )
    )
  }
  for (let index = 0; index <= STROKE_CAP_SEGMENTS; index += 1) {
    const angle =
      baseAngle + Math.PI / 2 + (index / STROKE_CAP_SEGMENTS) * Math.PI
    points.push(
      new THREE.Vector2(
        a.x + Math.cos(angle) * halfWidth,
        a.y + Math.sin(angle) * halfWidth
      )
    )
  }
  return new THREE.Shape(points)
}

const strokePathToShapes = (path: ParsedSvgPath): THREE.Shape[] => {
  const style = path.userData?.style as
    | { strokeWidth?: number | string }
    | undefined
  const rawWidth = Number(style?.strokeWidth)
  const strokeWidth =
    Number.isFinite(rawWidth) && rawWidth > 0
      ? Math.max(0.25, Math.min(12, rawWidth))
      : 2
  const halfWidth = strokeWidth / 2
  const capsules: THREE.Shape[] = []

  for (const subPath of path.subPaths) {
    const rawPoints = subPath.getPoints(24)
    const points: THREE.Vector2[] = []
    for (const point of rawPoints) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
      const prev = points[points.length - 1]
      if (!prev || prev.distanceToSquared(point) > 1e-8) {
        points.push(point)
      }
    }
    if (points.length === 0) continue
    if (points.length === 1) {
      capsules.push(createStrokeCapsuleShape(points[0], points[0], halfWidth))
      continue
    }
    for (let index = 0; index < points.length - 1; index += 1) {
      capsules.push(
        createStrokeCapsuleShape(points[index], points[index + 1], halfWidth)
      )
    }
  }

  return capsules.length > 0 ? unionOverlappingSvgShapes(capsules) : []
}

const shapesForSvgPath = (path: ParsedSvgPath): THREE.Shape[] => {
  const style = path.userData?.style as
    | {
        fill?: string
        fillOpacity?: number
        stroke?: string
        strokeOpacity?: number
      }
    | undefined
  const hasFill = style?.fill !== "none" && style?.fillOpacity !== 0
  const hasStroke = Boolean(
    style?.stroke && style.stroke !== "none" && style.strokeOpacity !== 0
  )

  if (!hasFill && hasStroke) {
    return strokePathToShapes(path)
  }

  const filled = unionOverlappingSvgShapes(path.toShapes())
  if (filled.length === 0 && hasStroke) {
    return strokePathToShapes(path)
  }
  return filled
}

export const parseSvgShapes = (svgContent: string) => {
  const normalizedSvg = normalizeSvgToIconViewBox(svgContent)
  const cached = parsedSvgShapeCache.get(normalizedSvg)
  if (cached) return cached

  const loader = new SVGLoader()
  const svgData = loader.parse(normalizedSvg)
  return rememberParsedSvgShapes(normalizedSvg, {
    paths: svgData.paths,
    shapesByPath: svgData.paths.map(shapesForSvgPath),
  })
}
