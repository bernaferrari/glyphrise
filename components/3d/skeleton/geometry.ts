export type SkeletonPoint = { x: number; y: number }

export const EPSILON = 0.00001
export const WORKING_SIZE = 200

type V = SkeletonPoint
export type Ray = { p: V; v: V }

export const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y })
export const addV = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y })
export const mul = (a: V, s: number): V => ({ x: a.x * s, y: a.y * s })
export const cross = (a: V, b: V) => a.x * b.y - a.y * b.x
export const dot = (a: V, b: V) => a.x * b.x + a.y * b.y
export const vectorLength = (a: V) => Math.hypot(a.x, a.y)
export const normalize = (a: V): V => {
  const l = vectorLength(a)
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }
}
export const pointDistance = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y)

export const approximatelyEquals = (a: V, b: V) =>
  pointDistance(a, b) <= Math.max(vectorLength(a), vectorLength(b)) * 0.001

const lineLineParams = (ap: V, av: V, bp: V, bv: V) => {
  const denominator = cross(av, bv)
  if (Math.abs(denominator) < 1e-12) return null
  const w = sub(bp, ap)
  return { t: cross(w, bv) / denominator, u: cross(w, av) / denominator }
}

export const lineLineIntersect = (ap: V, av: V, bp: V, bv: V): V | null => {
  const params = lineLineParams(ap, av, bp, bv)
  return params ? addV(ap, mul(av, params.t)) : null
}

export const lineRayIntersect = (lp: V, lv: V, ray: Ray): V | null => {
  const params = lineLineParams(lp, lv, ray.p, ray.v)
  if (!params || params.u < -1e-9) return null
  return addV(lp, mul(lv, params.t))
}

export const rayRayIntersect = (a: Ray, b: Ray): V | null => {
  const params = lineLineParams(a.p, a.v, b.p, b.v)
  if (!params || params.t < -1e-9 || params.u < -1e-9) return null
  return addV(a.p, mul(a.v, params.t))
}

export const distanceToLine = (p: V, v: V, q: V) =>
  Math.abs(cross(normalize(v), sub(q, p)))

export const signedArea = (points: V[]) => {
  let sum = 0
  for (let index = 0; index < points.length; index += 1) {
    sum += cross(points[index], points[(index + 1) % points.length])
  }
  return sum / 2
}
