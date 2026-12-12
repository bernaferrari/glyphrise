import {
  type SkeletonPoint,
  type Ray,
  addV,
  approximatelyEquals,
  cross,
  distanceToLine,
  dot,
  lineLineIntersect,
  lineRayIntersect,
  mul,
  normalize,
  pointDistance,
  rayRayIntersect,
  sub,
  vectorLength,
} from "./geometry"
type V = SkeletonPoint

export type SkeletonSubtree = {
  source: SkeletonPoint
  height: number
  sinks: SkeletonPoint[]
}

// Cone-membership tests (normalized cross products) get a much looser
// epsilon: a split point can sit exactly on the boundary between two
// adjacent edges' swept regions, and a knife's-edge rejection on both sides
// loses the event entirely. Accepting marginal candidates is safe — the
// split handler re-verifies against the live wavefront before committing.
const CONE_EPSILON = 0.005
type Edge = { p: V; v: V }

type EdgeEvent = {
  kind: "edge"
  distance: number
  point: V
  vertexA: LAVertex
  vertexB: LAVertex
}

type SplitEvent = {
  kind: "split"
  distance: number
  point: V
  vertex: LAVertex
  oppositeEdge: Edge
}

type SkeletonEvent = EdgeEvent | SplitEvent

/** One moving vertex in a circular list of active vertices (LAV). */
class LAVertex {
  point: V
  edgeLeft: Edge
  edgeRight: Edge
  prev: LAVertex | null = null
  next: LAVertex | null = null
  lav: LAV | null = null
  valid = true
  isReflex: boolean
  bisector: Ray
  /**
   * Opposite edges whose split event already failed to locate a live
   * wavefront segment. Excluded from future event searches so the vertex can
   * fall back to its edge events instead of stalling the wavefront.
   */
  failedSplitEdges: Set<Edge> = new Set()

  constructor(
    point: V,
    edgeLeft: Edge,
    edgeRight: Edge,
    directionVectors?: [V, V]
  ) {
    this.point = point
    this.edgeLeft = edgeLeft
    this.edgeRight = edgeRight
    const creator: [V, V] = [
      mul(normalize(edgeLeft.v), -1),
      normalize(edgeRight.v),
    ]
    const direction = directionVectors ?? creator
    this.isReflex = cross(direction[0], direction[1]) < 0
    this.bisector = {
      p: point,
      v: mul(addV(creator[0], creator[1]), this.isReflex ? -1 : 1),
    }
  }

  invalidate() {
    if (this.lav) {
      this.lav.invalidate(this)
    } else {
      this.valid = false
    }
  }

  nextEvent(): SkeletonEvent | null {
    const events: SkeletonEvent[] = []
    const slav = this.lav?.slav
    if (!slav) return null

    if (this.isReflex) {
      for (const original of slav.originalEdges) {
        if (
          original.edge === this.edgeLeft ||
          original.edge === this.edgeRight ||
          this.failedSplitEdges.has(original.edge)
        ) {
          continue
        }

        // A potential split point sits at the intersection of our own
        // bisector and the bisector between the tested edge and one of our
        // edges. Use the less parallel own edge for a stable intersection.
        const leftNorm = normalize(this.edgeLeft.v)
        const rightNorm = normalize(this.edgeRight.v)
        const oppositeNorm = normalize(original.edge.v)
        const selfEdge =
          Math.abs(dot(leftNorm, oppositeNorm)) <
          Math.abs(dot(rightNorm, oppositeNorm))
            ? this.edgeLeft
            : this.edgeRight

        const i = lineLineIntersect(
          selfEdge.p,
          selfEdge.v,
          original.edge.p,
          original.edge.v
        )
        if (!i || approximatelyEquals(i, this.point)) continue

        const lineVector = normalize(sub(this.point, i))
        let edgeVector = oppositeNorm
        if (dot(lineVector, edgeVector) < 0) edgeVector = mul(edgeVector, -1)

        // The locus of points equidistant from our edge line and the
        // opposite edge line is BOTH angle bisectors at their intersection
        // (two perpendicular lines). The classic construction only tries
        // edge+line; for near-parallel self edges the real split point lies
        // on the other branch, so evaluate both and let the cone tests pick.
        for (const bisectorVector of [
          addV(edgeVector, lineVector),
          sub(edgeVector, lineVector),
        ]) {
          if (vectorLength(bisectorVector) < 1e-9) continue

          const b = lineRayIntersect(i, bisectorVector, this.bisector)
          if (!b) continue

          // The candidate must lie inside the region swept by the opposite
          // edge: between the bisectors of its endpoints and in front of it.
          const xleft =
            cross(
              normalize(original.bisectorLeft.v),
              normalize(sub(b, original.bisectorLeft.p))
            ) > -CONE_EPSILON
          const xright =
            cross(
              normalize(original.bisectorRight.v),
              normalize(sub(b, original.bisectorRight.p))
            ) < CONE_EPSILON
          const xedge =
            cross(oppositeNorm, normalize(sub(b, original.edge.p))) <
            CONE_EPSILON
          if (!(xleft && xright && xedge)) continue

          events.push({
            kind: "split",
            distance: distanceToLine(original.edge.p, original.edge.v, b),
            point: b,
            vertex: this,
            oppositeEdge: original.edge,
          })
        }
      }
    }

    if (this.prev && this.next) {
      const iPrev = rayRayIntersect(this.bisector, this.prev.bisector)
      const iNext = rayRayIntersect(this.bisector, this.next.bisector)
      if (iPrev) {
        events.push({
          kind: "edge",
          distance: distanceToLine(this.edgeLeft.p, this.edgeLeft.v, iPrev),
          point: iPrev,
          vertexA: this.prev,
          vertexB: this,
        })
      }
      if (iNext) {
        events.push({
          kind: "edge",
          distance: distanceToLine(this.edgeRight.p, this.edgeRight.v, iNext),
          point: iNext,
          vertexA: this,
          vertexB: this.next,
        })
      }
    }

    let best: SkeletonEvent | null = null
    let bestDistance = Infinity
    for (const event of events) {
      if (!Number.isFinite(event.distance)) continue
      if (!Number.isFinite(event.point.x) || !Number.isFinite(event.point.y)) {
        continue
      }
      const d = pointDistance(this.point, event.point)
      if (d < bestDistance) {
        bestDistance = d
        best = event
      }
    }
    return best
  }
}

class LAV {
  head: LAVertex | null = null
  length = 0
  slav: SLAV

  constructor(slav: SLAV) {
    this.slav = slav
  }

  static fromPolygon(points: V[], slav: SLAV): LAV {
    const lav = new LAV(slav)
    const count = points.length
    const edges: Edge[] = points.map((p, index) => ({
      p,
      v: sub(points[(index + 1) % count], p),
    }))
    const vertices = points.map(
      (p, index) =>
        new LAVertex(p, edges[(index - 1 + count) % count], edges[index])
    )
    vertices.forEach((vertex, index) => {
      vertex.prev = vertices[(index - 1 + count) % count]
      vertex.next = vertices[(index + 1) % count]
      vertex.lav = lav
    })
    lav.head = vertices[0]
    lav.length = count
    return lav
  }

  static fromChain(head: LAVertex, slav: SLAV): LAV {
    const lav = new LAV(slav)
    lav.head = head
    let vertex = head
    let count = 0
    do {
      count += 1
      vertex.lav = lav
      vertex = vertex.next!
    } while (vertex !== head && count < 100000)
    lav.length = count
    return lav
  }

  invalidate(vertex: LAVertex) {
    vertex.valid = false
    if (this.head === vertex) this.head = this.head.next
    vertex.lav = null
  }

  unify(vertexA: LAVertex, vertexB: LAVertex, point: V): LAVertex {
    const replacement = new LAVertex(
      point,
      vertexA.edgeLeft,
      vertexB.edgeRight,
      [normalize(vertexB.bisector.v), normalize(vertexA.bisector.v)]
    )
    replacement.lav = this
    if (this.head === vertexA || this.head === vertexB) {
      this.head = replacement
    }
    vertexA.prev!.next = replacement
    vertexB.next!.prev = replacement
    replacement.prev = vertexA.prev
    replacement.next = vertexB.next
    vertexA.valid = false
    vertexA.lav = null
    vertexB.valid = false
    vertexB.lav = null
    this.length -= 1
    return replacement
  }

  toArray(): LAVertex[] {
    const result: LAVertex[] = []
    if (!this.head) return result
    let vertex = this.head
    do {
      result.push(vertex)
      vertex = vertex.next!
    } while (vertex !== this.head && result.length < 100000)
    return result
  }
}

type OriginalEdge = {
  edge: Edge
  bisectorLeft: Ray
  bisectorRight: Ray
}

/** Set of active loops. Edge events shrink a loop and split events change its topology. */
class SLAV {
  lavs: LAV[]
  originalEdges: OriginalEdge[]

  constructor(contours: V[][]) {
    this.lavs = contours.map((contour) => LAV.fromPolygon(contour, this))
    this.originalEdges = []
    for (const lav of this.lavs) {
      for (const vertex of lav.toArray()) {
        this.originalEdges.push({
          edge: vertex.edgeLeft,
          bisectorLeft: vertex.prev!.bisector,
          bisectorRight: vertex.bisector,
        })
      }
    }
  }

  removeLav(lav: LAV) {
    const index = this.lavs.indexOf(lav)
    if (index >= 0) this.lavs.splice(index, 1)
  }

  handleEdgeEvent(event: EdgeEvent): [SkeletonSubtree | null, SkeletonEvent[]] {
    const sinks: V[] = []
    const events: SkeletonEvent[] = []
    const lav = event.vertexA.lav
    if (!lav) return [null, []]

    if (event.vertexA.prev === event.vertexB.next || lav.length < 3) {
      // Peak event: the whole loop collapses to a single point.
      for (const vertex of lav.toArray()) {
        sinks.push(vertex.point)
        vertex.invalidate()
      }
      this.removeLav(lav)
    } else {
      const newVertex = lav.unify(event.vertexA, event.vertexB, event.point)
      sinks.push(event.vertexA.point, event.vertexB.point)
      const nextEvent = newVertex.nextEvent()
      if (nextEvent) events.push(nextEvent)
    }

    return [{ source: event.point, height: event.distance, sinks }, events]
  }

  handleSplitEvent(
    event: SplitEvent
  ): [SkeletonSubtree | null, SkeletonEvent[]] {
    const lav = event.vertex.lav
    if (!lav) return [null, []]
    const sinks: V[] = [event.vertex.point]

    // Find the live wavefront segment of the opposite edge that the reflex
    // vertex actually hits.
    let x: LAVertex | null = null
    let y: LAVertex | null = null
    for (const candidateLav of this.lavs) {
      for (const v of candidateLav.toArray()) {
        if (event.oppositeEdge === v.edgeLeft) {
          x = v
          y = v.prev
        } else if (event.oppositeEdge === v.edgeRight) {
          y = v
          x = v.next
        }
        if (x && y) {
          const xleft =
            cross(
              normalize(y.bisector.v),
              normalize(sub(event.point, y.point))
            ) >= -CONE_EPSILON
          const xright =
            cross(
              normalize(x.bisector.v),
              normalize(sub(event.point, x.point))
            ) <= CONE_EPSILON
          if (xleft && xright) break
          x = null
          y = null
        }
      }
      if (x && y) break
    }
    if (!x || !y) {
      // Do not strand the vertex: exclude this opposite edge and requeue its
      // next-best event, otherwise its loop never collapses and the skeleton
      // comes out corrupted.
      event.vertex.failedSplitEdges.add(event.oppositeEdge)
      const retryEvent = event.vertex.nextEvent()
      return [null, retryEvent ? [retryEvent] : []]
    }

    const v1 = new LAVertex(
      event.point,
      event.vertex.edgeLeft,
      event.oppositeEdge
    )
    const v2 = new LAVertex(
      event.point,
      event.oppositeEdge,
      event.vertex.edgeRight
    )

    v1.prev = event.vertex.prev
    v1.next = x
    event.vertex.prev!.next = v1
    x.prev = v1

    v2.prev = y
    v2.next = event.vertex.next
    event.vertex.next!.prev = v2
    y.next = v2

    this.removeLav(lav)
    let newLavs: LAV[]
    if (lav !== x.lav) {
      // The split merged a hole loop into the outer loop.
      this.removeLav(x.lav!)
      newLavs = [LAV.fromChain(v1, this)]
    } else {
      newLavs = [LAV.fromChain(v1, this), LAV.fromChain(v2, this)]
    }

    const seeds: LAVertex[] = []
    for (const newLav of newLavs) {
      if (newLav.length > 2) {
        this.lavs.push(newLav)
        seeds.push(newLav.head!)
      } else {
        // The new loop is a degenerate segment; close it out.
        if (newLav.head?.next) sinks.push(newLav.head.next.point)
        for (const vertex of newLav.toArray()) {
          vertex.valid = false
          vertex.lav = null
        }
      }
    }

    event.vertex.valid = false
    event.vertex.lav = null

    const events: SkeletonEvent[] = []
    for (const seed of seeds) {
      const nextEvent = seed.nextEvent()
      if (nextEvent) events.push(nextEvent)
    }

    return [{ source: event.point, height: event.distance, sinks }, events]
  }
}

class MinHeap {
  private items: SkeletonEvent[] = []

  get size() {
    return this.items.length
  }

  push(event: SkeletonEvent) {
    if (!Number.isFinite(event.distance)) return
    this.items.push(event)
    let index = this.items.length - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (this.items[parent].distance <= this.items[index].distance) break
      ;[this.items[parent], this.items[index]] = [
        this.items[index],
        this.items[parent],
      ]
      index = parent
    }
  }

  pop(): SkeletonEvent | null {
    if (!this.items.length) return null
    const top = this.items[0]
    const last = this.items.pop()!
    if (this.items.length) {
      this.items[0] = last
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        const right = left + 1
        let smallest = index
        if (
          left < this.items.length &&
          this.items[left].distance < this.items[smallest].distance
        ) {
          smallest = left
        }
        if (
          right < this.items.length &&
          this.items[right].distance < this.items[smallest].distance
        ) {
          smallest = right
        }
        if (smallest === index) break
        ;[this.items[smallest], this.items[index]] = [
          this.items[index],
          this.items[smallest],
        ]
        index = smallest
      }
    }
    return top
  }
}

/**
 * Core skeleton computation. Expects normalized contours: outer clockwise,
 * holes counter-clockwise (y-up coordinates), no duplicate or collinear
 * vertices.
 */
export const skeletonizeContours = (contours: V[][]): SkeletonSubtree[] => {
  const slav = new SLAV(contours)
  const output: SkeletonSubtree[] = []
  const queue = new MinHeap()

  let totalVertices = 0
  for (const lav of slav.lavs) {
    for (const vertex of lav.toArray()) {
      totalVertices += 1
      const event = vertex.nextEvent()
      if (event) queue.push(event)
    }
  }

  const maxIterations = 10000 + totalVertices * totalVertices * 8
  let iterations = 0
  while (queue.size > 0 && slav.lavs.length > 0) {
    iterations += 1
    if (iterations > maxIterations) break

    const event = queue.pop()
    if (!event) break

    let arc: SkeletonSubtree | null = null
    let newEvents: SkeletonEvent[] = []
    if (event.kind === "edge") {
      if (!event.vertexA.valid || !event.vertexB.valid) continue
      ;[arc, newEvents] = slav.handleEdgeEvent(event)
    } else {
      if (!event.vertex.valid) continue
      ;[arc, newEvents] = slav.handleSplitEvent(event)
    }

    for (const newEvent of newEvents) queue.push(newEvent)
    if (arc) output.push(arc)
  }

  return output
}
