/**
 * Straight skeleton (Felkel & Obdržálek wavefront algorithm) for polygons with
 * holes, ported from the reference "polyskel" implementation, plus a roof-face
 * builder on top of it.
 *
 * Every contour edge is treated as a wavefront sweeping inward at constant
 * speed. Ridge lines form where wavefronts meet; the arrival time of the wave
 * at a skeleton node is its distance to the silhouette. Mapping that time to
 * elevation produces the chiseled "roof" look: each stroke gets a raised
 * center line that slopes down to the outline and collapses into triangular
 * facets where the stroke ends.
 *
 * Convention (inherited from polyskel, y-up math coordinates): the outer
 * contour must wind clockwise and holes counter-clockwise, so the solid
 * interior always lies to the RIGHT of travel. `computeSkeletonRoofFaces`
 * normalizes input orientation itself.
 */

import { contourAttempts } from "./skeleton/contours"
import type { SkeletonPoint } from "./skeleton/geometry"
import {
  buildRoofFacesFromContours,
  roofNodesStayInsideFill,
  type RoofVertex,
} from "./skeleton/roof"

export type { SkeletonPoint, RoofVertex }
export { skeletonizeContours, type SkeletonSubtree } from "./skeleton/wavefront"

export type SkeletonRoofResult = {
  faces: RoofVertex[][]
  /** Contours the roof was actually built from (input units, possibly decimated). */
  outer: SkeletonPoint[]
  holes: SkeletonPoint[][]
}

/**
 * Computes the straight-skeleton roof of a polygon with holes. Returns one
 * planar face polygon per boundary edge, each vertex carrying its skeleton
 * height (0 on the boundary, wavefront arrival time on ridges), plus the
 * exact contours the roof was built from so callers can extrude matching
 * side walls. The wavefront is exact but numerically fragile on dense,
 * near-collinear curve sampling, so failures retry with progressively
 * stronger contour decimation before giving up. Returns null when no attempt
 * completes; callers should fall back to a conventional bevel in that case.
 */
export const computeSkeletonRoof = (
  outerInput: SkeletonPoint[],
  holesInput: SkeletonPoint[][]
): SkeletonRoofResult | null => {
  for (const { outer, holes, factor } of contourAttempts(
    outerInput,
    holesInput
  )) {
    const faces = buildRoofFacesFromContours([outer, ...holes])
    if (!faces) {
      continue
    }
    // The wavefront can mis-order degenerate simultaneous events and emit
    // rogue nodes outside the polygon (or absurdly far away). A valid
    // skeleton keeps every ridge node inside the fill and its arrival times
    // below the inradius, so treat any outlier as a failed attempt and retry
    // with stronger decimation.
    if (!roofNodesStayInsideFill(faces, outer, holes)) {
      continue
    }

    const descalePoint = (p: SkeletonPoint): SkeletonPoint => ({
      x: p.x / factor,
      y: p.y / factor,
    })
    return {
      faces: faces.map((face) =>
        face.map((vertex) => ({
          x: vertex.x / factor,
          y: vertex.y / factor,
          h: vertex.h / factor,
        }))
      ),
      outer: outer.map(descalePoint),
      holes: holes.map((hole) => hole.map(descalePoint)),
    }
  }
  return null
}

export const computeSkeletonRoofFaces = (
  outerInput: SkeletonPoint[],
  holesInput: SkeletonPoint[][]
): RoofVertex[][] | null =>
  computeSkeletonRoof(outerInput, holesInput)?.faces ?? null
