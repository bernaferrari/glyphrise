import {
  computeSkeletonRoof,
  type SkeletonPoint,
  type SkeletonRoofResult,
} from "./StraightSkeleton"
import type {
  SkeletonWorkerRequest,
  SkeletonWorkerResponse,
} from "./StraightSkeleton.worker"

export type SkeletonRoofInput = {
  outer: SkeletonPoint[]
  holes: SkeletonPoint[][]
}

const MAX_CACHED_ROOFS = 96
const roofCache = new Map<string, SkeletonRoofResult | null>()

const encodePoints = (points: SkeletonPoint[]) =>
  points.map((point) => `${point.x.toFixed(4)},${point.y.toFixed(4)}`).join(";")

const roofCacheKey = ({ outer, holes }: SkeletonRoofInput) =>
  `${encodePoints(outer)}|${holes.map(encodePoints).join("/")}`

const rememberRoof = (key: string, roof: SkeletonRoofResult | null) => {
  if (roofCache.size >= MAX_CACHED_ROOFS) {
    const oldestKey = roofCache.keys().next().value
    if (oldestKey !== undefined) roofCache.delete(oldestKey)
  }
  roofCache.set(key, roof)
  return roof
}

export const hasCachedSkeletonRoof = (input: SkeletonRoofInput) =>
  roofCache.has(roofCacheKey(input))

export const computeSkeletonRoofCached = (
  input: SkeletonRoofInput
): SkeletonRoofResult | null => {
  const key = roofCacheKey(input)
  if (roofCache.has(key)) return roofCache.get(key) ?? null
  let roof: SkeletonRoofResult | null = null
  try {
    roof = computeSkeletonRoof(input.outer, input.holes)
  } catch {
    roof = null
  }
  return rememberRoof(key, roof)
}

let workerInstance: Worker | null | undefined
let nextRequestId = 1
const pendingRequests = new Map<
  number,
  {
    resolve: (roof: SkeletonRoofResult | null) => void
    reject: (error: Error) => void
  }
>()

const getSkeletonWorker = (): Worker | null => {
  if (workerInstance !== undefined) return workerInstance
  if (typeof Worker === "undefined") {
    workerInstance = null
    return null
  }
  try {
    const worker = new Worker(
      new URL("./StraightSkeleton.worker.ts", import.meta.url),
      { type: "module" }
    )
    worker.onmessage = (event: MessageEvent<SkeletonWorkerResponse>) => {
      const pending = pendingRequests.get(event.data.id)
      if (!pending) return
      pendingRequests.delete(event.data.id)
      pending.resolve(event.data.roof)
    }
    worker.onerror = () => {
      const failure = new Error("StraightSkeleton worker failed.")
      pendingRequests.forEach(({ reject }) => reject(failure))
      pendingRequests.clear()
      worker.terminate()
      workerInstance = null
    }
    workerInstance = worker
  } catch {
    workerInstance = null
  }
  return workerInstance
}

const computeInWorker = (
  worker: Worker,
  input: SkeletonRoofInput,
  signal?: AbortSignal
): Promise<SkeletonRoofResult | null> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Aborted"))
      return
    }
    const id = nextRequestId++
    const onAbort = () => {
      pendingRequests.delete(id)
      reject(new Error("Aborted"))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    pendingRequests.set(id, {
      resolve: (roof) => {
        signal?.removeEventListener("abort", onAbort)
        resolve(roof)
      },
      reject: (error) => {
        signal?.removeEventListener("abort", onAbort)
        reject(error)
      },
    })
    const message: SkeletonWorkerRequest = {
      id,
      outer: input.outer,
      holes: input.holes,
    }
    worker.postMessage(message)
  })

/**
 * Precomputes uncached straight-skeleton roofs off the main thread when a
 * Web Worker is available, falling back synchronously otherwise.
 */
export const precomputeSkeletonRoofs = async (
  inputs: SkeletonRoofInput[],
  signal?: AbortSignal
): Promise<void> => {
  const uncached = inputs.filter((input) => !hasCachedSkeletonRoof(input))
  if (uncached.length === 0) return

  const worker = getSkeletonWorker()
  if (!worker) {
    for (const input of uncached) {
      if (signal?.aborted) return
      computeSkeletonRoofCached(input)
    }
    return
  }

  for (const input of uncached) {
    if (signal?.aborted) return
    const key = roofCacheKey(input)
    if (roofCache.has(key)) continue
    try {
      const roof = await computeInWorker(worker, input, signal)
      rememberRoof(key, roof)
    } catch {
      if (signal?.aborted) return
      computeSkeletonRoofCached(input)
    }
  }
}
