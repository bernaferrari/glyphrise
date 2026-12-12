import {
  type SkeletonPoint as V,
  WORKING_SIZE,
  cross,
  dot,
  lineLineIntersect,
  normalize,
  pointDistance,
  signedArea,
  sub,
  vectorLength,
} from "./geometry"

const dedupeContour = (points: V[], minDistance: number): V[] => {
  const result: V[] = []
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    const last = result[result.length - 1]
    if (last && pointDistance(last, point) < minDistance) continue
    result.push(point)
  }
  while (
    result.length > 1 &&
    pointDistance(result[0], result[result.length - 1]) < minDistance
  ) {
    result.pop()
  }
  return result
}

// Only exact turnbacks count as cusps by default; retry rungs loosen this.
const EXACT_CUSP_DOT = -0.9999995

/**
 * Replaces small-radius CONVEX fillet runs with their sharp reconstruction:
 * rounded corners become miter points, rounded stroke terminals (≈180° caps)
 * become square caps — a chisel cuts outward-facing corners sharp.
 *
 * REFLEX features (junction notches, slot ends — anywhere material wraps
 * around a void) are deliberately left round: there the chamfer boundary
 * sweeps around the notch in a smooth arc and merges tangentially into the
 * adjoining stroke's line, like a weld fillet. Sharpening those instead
 * produces harsh T-junctions where crease lines dead-end into each other.
 *
 * Expects the skeleton orientation convention (material to the RIGHT of
 * travel), so convex turns are negative. Large curves are untouched: only
 * arcs with radius below ~6% of the shape size qualify, and runs covering
 * most of a contour are skipped so genuinely circular features stay round.
 */
const unroundSmallFillets = (points: V[]): V[] => {
  const count = points.length
  if (count < 6) return points

  const maxSegment = WORKING_SIZE * 0.045
  const maxRadius = WORKING_SIZE * 0.06
  const minRunTurn = Math.PI / 4
  const maxRunTurn = (Math.PI * 4) / 3
  const minVertexTurn = 0.04

  const edgeDir = (index: number) =>
    normalize(sub(points[(index + 1) % count], points[index]))
  const dirs = points.map((_, index) => edgeDir(index))
  const turnAt = (index: number) => {
    const incoming = dirs[(index - 1 + count) % count]
    const outgoing = dirs[index]
    return Math.atan2(cross(incoming, outgoing), dot(incoming, outgoing))
  }
  const segmentLength = (index: number) =>
    pointDistance(points[index], points[(index + 1) % count])

  const turns = points.map((_, index) => turnAt(index))
  const isFilletVertex = (index: number) => {
    // Convex only (right turns under material-right orientation): reflex
    // notch fillets stay round so joints merge fluidly.
    if (turns[index] >= 0) return false
    const turn = Math.abs(turns[index])
    if (turn < minVertexTurn || turn > Math.PI * 0.6) return false
    return (
      segmentLength(index) <= maxSegment &&
      segmentLength((index - 1 + count) % count) <= maxSegment
    )
  }

  type Replacement = { start: number; length: number; vertices: V[] }
  const replacements: Replacement[] = []
  const consumed = Array.from({ length: count }, () => false)

  for (let start = 0; start < count; start += 1) {
    if (consumed[start] || !isFilletVertex(start)) continue
    // Runs are walked forward from an unconsumed fillet vertex; same-sign
    // turning keeps one fillet from swallowing an S-curve.
    const sign = Math.sign(turns[start])
    const run: number[] = [start]
    for (let step = 1; step < count - 2; step += 1) {
      const index = (start + step) % count
      if (consumed[index] || !isFilletVertex(index)) break
      if (Math.sign(turns[index]) !== sign) break
      run.push(index)
    }

    let totalTurn = 0
    let arcLength = 0
    run.forEach((index, position) => {
      totalTurn += turns[index]
      if (position + 1 < run.length) arcLength += segmentLength(index)
    })
    const absTurn = Math.abs(totalTurn)
    if (absTurn < minRunTurn || absTurn > maxRunTurn) continue
    // The run needs anchor vertices on both sides for tangent construction;
    // full closed loops (circles) are already rejected by maxRunTurn.
    if (run.length > count - 2) continue
    const radius = arcLength > 0 ? arcLength / absTurn : 0
    if (radius > maxRadius) continue

    const first = run[0]
    const last = run[run.length - 1]
    const entryPoint = points[(first - 1 + count) % count]
    const entryDir = dirs[(first - 1 + count) % count]
    const exitPoint = points[(last + 1) % count]
    const exitDir = dirs[last]
    const runSpan = Math.max(
      arcLength,
      pointDistance(entryPoint, exitPoint),
      maxSegment
    )

    let vertices: V[] | null = null
    if (absTurn <= Math.PI * 0.78) {
      // Rounded corner → single miter point where the tangents intersect.
      const miter = lineLineIntersect(entryPoint, entryDir, exitPoint, exitDir)
      if (
        miter &&
        pointDistance(miter, points[run[Math.floor(run.length / 2)]]) <=
          runSpan * 2
      ) {
        vertices = [miter]
      }
    } else {
      // Rounded terminal (≈180° cap) → square cap through the apex,
      // perpendicular to the stroke direction.
      const forward = normalize(sub(entryDir, exitDir))
      let apex = points[run[0]]
      let apexProjection = -Infinity
      for (const index of run) {
        const projection = dot(points[index], forward)
        if (projection > apexProjection) {
          apexProjection = projection
          apex = points[index]
        }
      }
      const capDir: V = { x: -forward.y, y: forward.x }
      const c1 = lineLineIntersect(entryPoint, entryDir, apex, capDir)
      const c2 = lineLineIntersect(exitPoint, exitDir, apex, capDir)
      if (
        c1 &&
        c2 &&
        pointDistance(c1, apex) <= runSpan * 2 &&
        pointDistance(c2, apex) <= runSpan * 2
      ) {
        vertices = [c1, c2]
      }
    }
    if (!vertices) continue

    run.forEach((index) => {
      consumed[index] = true
    })
    replacements.push({ start: first, length: run.length, vertices })
  }
  if (!replacements.length) return points

  const replacementByStart = new Map(
    replacements.map((replacement) => [replacement.start, replacement])
  )
  const result: V[] = []
  for (let index = 0; index < count; index += 1) {
    const replacement = replacementByStart.get(index)
    if (replacement) {
      result.push(...replacement.vertices)
    } else if (!consumed[index]) {
      result.push(points[index])
    }
  }
  return result.length >= 3 ? result : points
}

const removeDegenerateVertices = (points: V[], cuspDot: number): V[] => {
  const result: V[] = []
  const count = points.length
  for (let index = 0; index < count; index += 1) {
    const prev = points[(index - 1 + count) % count]
    const point = points[index]
    const next = points[(index + 1) % count]
    const incoming = normalize(sub(point, prev))
    const outgoing = normalize(sub(next, point))
    const turn = cross(incoming, outgoing)
    // Drop exactly-collinear vertices (zero bisector) and zero-width spikes.
    if (Math.abs(turn) < 1e-9) continue
    // Blunt cusp tips (e.g. crescent hole endpoints): a vertex that doubles
    // back on itself fires wavefront events at near-zero distances and
    // derails the skeleton. Each normalization pass removes the current tip,
    // roughly doubling the wedge, until it clears the threshold.
    if (dot(incoming, outgoing) < cuspDot) continue
    result.push(point)
  }
  return result
}

const normalizeContour = (
  points: V[],
  minDistance: number,
  cuspDot = EXACT_CUSP_DOT
): V[] => {
  let result = dedupeContour(points, minDistance)
  for (let pass = 0; pass < 6; pass += 1) {
    const cleaned = dedupeContour(
      removeDegenerateVertices(result, cuspDot),
      minDistance
    )
    if (cleaned.length === result.length) return cleaned
    result = cleaned
  }
  return result
}

const orientContour = (points: V[], clockwise: boolean): V[] => {
  const area = signedArea(points)
  const isClockwise = area < 0
  return isClockwise === clockwise ? points : [...points].reverse()
}

/**
 * Drops vertices whose removal deviates from the contour by less than
 * `tolerance`. Dense curve sampling produces near-collinear runs that make the
 * wavefront numerically fragile; decimating them preserves the silhouette
 * while giving the skeleton clean, well-separated events.
 */
const simplifyClosedContour = (points: V[], tolerance: number): V[] => {
  let result = points
  for (let pass = 0; pass < 6 && result.length > 4; pass += 1) {
    const count = result.length
    const keep = Array.from({ length: count }, () => true)
    let removed = false
    for (let index = 0; index < count; index += 1) {
      const prevIndex = (index - 1 + count) % count
      const nextIndex = (index + 1) % count
      if (!keep[prevIndex] || !keep[nextIndex]) continue
      const prev = result[prevIndex]
      const point = result[index]
      const next = result[nextIndex]
      const chord = sub(next, prev)
      const chordLength = vectorLength(chord)
      const deviation =
        chordLength > 1e-9
          ? Math.abs(cross(chord, sub(point, prev))) / chordLength
          : pointDistance(point, prev)
      if (deviation < tolerance) {
        keep[index] = false
        removed = true
      }
    }
    if (!removed) break
    const kept: V[] = []
    for (let index = 0; index < count; index += 1) {
      if (keep[index]) kept.push(result[index])
    }
    if (kept.length < 3) break
    result = kept
  }
  return result
}

/** Yield increasingly simplified inputs only if the previous roof failed. */
export function* contourAttempts(outerInput: V[], holesInput: V[][]) {
  if (outerInput.length < 3) return

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of outerInput) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  const maxDimension = Math.max(maxX - minX, maxY - minY)
  if (!(maxDimension > 0)) return
  const factor = WORKING_SIZE / maxDimension

  const scalePoint = (p: V): V => ({
    x: p.x * factor,
    y: p.y * factor,
  })
  const minEdge = WORKING_SIZE * 1e-6

  // Orient before unrounding so convex/reflex classification is meaningful
  // (outer clockwise, holes counter-clockwise: material to the right).
  const baseOuter = unroundSmallFillets(
    orientContour(normalizeContour(outerInput.map(scalePoint), minEdge), true)
  )
  if (baseOuter.length < 3) return
  const baseHoles = holesInput
    .map((hole) =>
      unroundSmallFillets(
        orientContour(normalizeContour(hole.map(scalePoint), minEdge), false)
      )
    )
    .filter((hole) => hole.length >= 3)

  // Deterministic micro-perturbation. Perfectly symmetric icons fire exactly
  // simultaneous mirrored wavefront events — the classic degenerate case for
  // the algorithm — so retry rungs nudge vertices by a hash-based epsilon to
  // break the ties without visibly moving the contour.
  const jitterContour = (points: V[], contourIndex: number, amount: number) =>
    amount <= 0
      ? points
      : points.map((point, index) => {
          const seed = Math.sin(
            (index + 1) * 12.9898 + (contourIndex + 1) * 78.233
          )
          const angle = seed * 43758.5453
          return {
            x: point.x + Math.cos(angle) * amount,
            y: point.y + Math.sin(angle) * amount,
          }
        })

  // Each retry rung decimates harder, treats wider wedges as cusps to blunt
  // (cos thresholds ≈ 180°, 169°, 160°, 154° turnbacks), and jitters more.
  const rungs = [
    { tolerance: 0, cuspDot: EXACT_CUSP_DOT, jitter: 0 },
    {
      tolerance: WORKING_SIZE * 0.0015,
      cuspDot: -0.98,
      jitter: WORKING_SIZE * 0.0004,
    },
    {
      tolerance: WORKING_SIZE * 0.0035,
      cuspDot: -0.94,
      jitter: WORKING_SIZE * 0.001,
    },
    {
      tolerance: WORKING_SIZE * 0.0075,
      cuspDot: -0.9,
      jitter: WORKING_SIZE * 0.002,
    },
  ]
  for (const { tolerance, cuspDot, jitter } of rungs) {
    const outer = orientContour(
      normalizeContour(
        jitterContour(simplifyClosedContour(baseOuter, tolerance), 0, jitter),
        minEdge,
        cuspDot
      ),
      true
    )
    if (outer.length < 3) continue
    const holes = baseHoles
      .map((hole, holeIndex) =>
        normalizeContour(
          jitterContour(
            simplifyClosedContour(hole, tolerance),
            holeIndex + 1,
            jitter
          ),
          minEdge,
          cuspDot
        )
      )
      .filter((hole) => hole.length >= 3)
      .map((hole) => orientContour(hole, false))

    yield { outer, holes, factor }
  }
}
