import {
  type SkeletonPoint as V,
  WORKING_SIZE,
  EPSILON,
  addV,
  dot,
  mul,
  pointDistance,
  signedArea,
  sub,
} from "./geometry"
import { skeletonizeContours, type SkeletonSubtree } from "./wavefront"

export type RoofVertex = { x: number; y: number; h: number }

/**
 * Builds the roof faces for already-normalized working-unit contours
 * (outer clockwise, holes counter-clockwise). Returns null when the skeleton
 * or the face walk cannot be completed reliably.
 */
export const buildRoofFacesFromContours = (
  contours: V[][]
): RoofVertex[][] | null => {
  let subtrees: SkeletonSubtree[]
  try {
    subtrees = skeletonizeContours(contours)
  } catch {
    return null
  }
  if (!subtrees.length) {
    return null
  }

  // Build the planar graph: boundary vertices (height 0) + skeleton nodes
  // (height = arrival time), connected by boundary edges and skeleton arcs.
  const quantum = WORKING_SIZE * 1e-6
  const keyOf = (p: V) =>
    `${Math.round(p.x / quantum)}:${Math.round(p.y / quantum)}`

  const nodes = new Map<string, RoofVertex>()
  for (const contour of contours) {
    for (const point of contour) {
      nodes.set(keyOf(point), { x: point.x, y: point.y, h: 0 })
    }
  }
  for (const subtree of subtrees) {
    if (!Number.isFinite(subtree.height) || subtree.height < -EPSILON) {
      return null
    }
    const key = keyOf(subtree.source)
    if (!nodes.has(key)) {
      nodes.set(key, {
        x: subtree.source.x,
        y: subtree.source.y,
        h: Math.max(0, subtree.height),
      })
    }
  }

  const adjacency = new Map<string, string[]>()
  const edgeSet = new Set<string>()
  const addEdge = (keyA: string, keyB: string) => {
    if (keyA === keyB) return
    const id = keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`
    if (edgeSet.has(id)) return
    edgeSet.add(id)
    if (!adjacency.has(keyA)) adjacency.set(keyA, [])
    if (!adjacency.has(keyB)) adjacency.set(keyB, [])
    adjacency.get(keyA)!.push(keyB)
    adjacency.get(keyB)!.push(keyA)
  }

  for (const contour of contours) {
    for (let index = 0; index < contour.length; index += 1) {
      addEdge(
        keyOf(contour[index]),
        keyOf(contour[(index + 1) % contour.length])
      )
    }
  }
  for (const subtree of subtrees) {
    const sourceKey = keyOf(subtree.source)
    for (const sink of subtree.sinks) {
      const sinkKey = keyOf(sink)
      if (!nodes.has(sinkKey)) {
        return null
      }
      addEdge(sourceKey, sinkKey)
    }
  }

  // Sort neighbors by angle so faces can be traced with the standard
  // next-counter-clockwise-edge rule (interior lies to the right of travel
  // under the clockwise-outer convention).
  const sortedNeighbors = new Map<string, { key: string; angle: number }[]>()
  for (const [key, neighborKeys] of adjacency) {
    const node = nodes.get(key)!
    const entries = neighborKeys.map((neighborKey) => {
      const neighbor = nodes.get(neighborKey)!
      return {
        key: neighborKey,
        angle: Math.atan2(neighbor.y - node.y, neighbor.x - node.x),
      }
    })
    entries.sort((a, b) => a.angle - b.angle)
    sortedNeighbors.set(key, entries)
  }

  const nextNeighbor = (currentKey: string, fromKey: string): string | null => {
    const entries = sortedNeighbors.get(currentKey)
    if (!entries || entries.length === 0) {
      return null
    }
    const current = nodes.get(currentKey)!
    const from = nodes.get(fromKey)!
    const backAngle = Math.atan2(from.y - current.y, from.x - current.x)
    for (const entry of entries) {
      if (entry.angle > backAngle + 1e-9) return entry.key
    }
    return entries[0].key
  }

  const walkFace = (startKey: string, secondKey: string): string[] | null => {
    const cycle = [startKey, secondKey]
    let prev = startKey
    let current = secondKey
    for (let step = 0; step < 512; step += 1) {
      const next = nextNeighbor(current, prev)
      if (!next) {
        return null
      }
      if (current === startKey && next === secondKey) {
        cycle.pop()
        return cycle.length >= 3 ? cycle : null
      }
      cycle.push(next)
      prev = current
      current = next
    }
    return null
  }

  const minFaceArea = (quantum * 10) ** 2
  const faces: RoofVertex[][] = []
  for (const contour of contours) {
    for (let index = 0; index < contour.length; index += 1) {
      const fromKey = keyOf(contour[index])
      const toKey = keyOf(contour[(index + 1) % contour.length])
      if (fromKey === toKey) continue
      const cycle = walkFace(fromKey, toKey)
      if (!cycle) {
        return null
      }
      const face = cycle.map((key) => nodes.get(key)!)
      if (Math.abs(signedArea(face)) < minFaceArea) {
        continue
      }
      faces.push(face.map((node) => ({ x: node.x, y: node.y, h: node.h })))
    }
  }
  if (!faces.length) {
    return null
  }

  return faces
}

const pointInContour = (point: V, contour: V[]) => {
  let inside = false
  for (
    let current = 0, previous = contour.length - 1;
    current < contour.length;
    previous = current, current += 1
  ) {
    const a = contour[current]
    const b = contour[previous]
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside
    }
  }
  return inside
}

const distanceToContour = (point: V, contour: V[]) => {
  let best = Infinity
  for (let index = 0; index < contour.length; index += 1) {
    const a = contour[index]
    const b = contour[(index + 1) % contour.length]
    const edge = sub(b, a)
    const lengthSq = dot(edge, edge)
    const t =
      lengthSq > 0
        ? Math.max(0, Math.min(1, dot(sub(point, a), edge) / lengthSq))
        : 0
    best = Math.min(best, pointDistance(point, addV(a, mul(edge, t))))
  }
  return best
}

/**
 * Sanity check for a completed roof attempt (working units): every ridge
 * node must lie inside the fill (or hug its boundary) and arrival times can
 * never exceed the polygon inradius.
 */
export const roofNodesStayInsideFill = (
  faces: RoofVertex[][],
  outer: V[],
  holes: V[][]
): boolean => {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of outer) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  const margin = WORKING_SIZE * 0.002
  const maxArrival = Math.min(maxX - minX, maxY - minY) * 0.51

  const insideOrNearBoundary = (point: V) => {
    const inFill =
      pointInContour(point, outer) &&
      !holes.some((hole) => pointInContour(point, hole))
    if (inFill) return true
    const boundaryDistance = Math.min(
      distanceToContour(point, outer),
      ...holes.map((hole) => distanceToContour(point, hole))
    )
    return boundaryDistance <= margin
  }

  for (const face of faces) {
    let centroidX = 0
    let centroidY = 0
    for (let index = 0; index < face.length; index += 1) {
      const vertex = face[index]
      if (vertex.h > maxArrival) return false
      centroidX += vertex.x
      centroidY += vertex.y
      if (vertex.h > margin && !insideOrNearBoundary(vertex)) return false
      // A face can bridge a hole even when all its nodes are valid, so probe
      // the interior too via edge midpoints (and the centroid below).
      const next = face[(index + 1) % face.length]
      if (vertex.h > margin || next.h > margin) {
        const midpoint = {
          x: (vertex.x + next.x) / 2,
          y: (vertex.y + next.y) / 2,
        }
        if (!insideOrNearBoundary(midpoint)) return false
      }
    }
    const centroid = { x: centroidX / face.length, y: centroidY / face.length }
    if (!insideOrNearBoundary(centroid)) return false
  }
  return true
}
