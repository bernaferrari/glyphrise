import {
  computeSkeletonRoof,
  type SkeletonPoint,
  type SkeletonRoofResult,
} from "./StraightSkeleton"

export type SkeletonWorkerRequest = {
  id: number
  outer: SkeletonPoint[]
  holes: SkeletonPoint[][]
}

export type SkeletonWorkerResponse = {
  id: number
  roof: SkeletonRoofResult | null
}

self.onmessage = (event: MessageEvent<SkeletonWorkerRequest>) => {
  const { id, outer, holes } = event.data
  let roof: SkeletonRoofResult | null = null
  try {
    roof = computeSkeletonRoof(outer, holes)
  } catch {
    roof = null
  }
  const response: SkeletonWorkerResponse = { id, roof }
  self.postMessage(response)
}
