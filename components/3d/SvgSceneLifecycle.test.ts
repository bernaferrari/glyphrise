// @vitest-environment happy-dom
import * as THREE from "three"
import { expect, it, vi } from "vitest"
import {
  bindSvgSceneResize,
  disposeSvgSceneResources,
} from "./SvgSceneLifecycle"

it("resizes the drawing buffer once per size change, including duplicate resize events", () => {
  let notifyResize: () => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        notifyResize = callback
      }
      observe() {}
      disconnect = disconnect
    }
  )
  let width = 640
  let height = 480
  const container = document.createElement("div")
  Object.defineProperties(container, {
    clientWidth: { get: () => width },
    clientHeight: { get: () => height },
  })
  const size = new THREE.Vector2(width, height)
  const renderer = {
    getSize: (target: THREE.Vector2) => target.copy(size),
    setSize: vi.fn((w: number, h: number) => size.set(w, h)),
  }
  const camera = new THREE.PerspectiveCamera(45, width / height)
  const requestRender = vi.fn()
  const unbind = bindSvgSceneResize({
    container,
    rendererRef: { current: renderer as unknown as THREE.WebGLRenderer },
    cameraRef: { current: camera },
    currentZoomRef: { current: 1.5 },
    requestRender,
  })
  try {
    notifyResize()
    window.dispatchEvent(new Event("resize"))
    expect(renderer.setSize).not.toHaveBeenCalled()
    width = 320
    height = 600
    notifyResize()
    window.dispatchEvent(new Event("resize"))
    expect(renderer.setSize).toHaveBeenCalledExactlyOnceWith(width, height)
    expect(requestRender).toHaveBeenCalledTimes(1)
    expect(camera.aspect).toBe(width / height)
    expect(camera.position.z).toBeGreaterThan(0)
    width = 0
    notifyResize()
    expect(renderer.setSize).toHaveBeenCalledTimes(1)
  } finally {
    unbind()
    vi.unstubAllGlobals()
  }
  expect(disconnect).toHaveBeenCalledTimes(1)
})

it("disposes icon groups, center marker, gizmos, environment, and renderer on unmount", () => {
  const makeMeshGroup = () => {
    const geometry = new THREE.BoxGeometry()
    const material = new THREE.MeshStandardMaterial()
    const geoSpy = vi.spyOn(geometry, "dispose")
    const matSpy = vi.spyOn(material, "dispose")
    const group = new THREE.Group().add(new THREE.Mesh(geometry, material))
    return { group, geoSpy, matSpy }
  }
  const iconA = makeMeshGroup()
  const iconB = makeMeshGroup()
  const marker = makeMeshGroup()
  const gizmo = makeMeshGroup()
  const overlay = makeMeshGroup()
  const env = new THREE.Texture()
  const envSpy = vi.spyOn(env, "dispose")
  const shadowDispose = vi.fn()
  const rendererDispose = vi.fn()
  const refs = {
    sceneRef: { current: new THREE.Scene() },
    rendererRef: {
      current: { dispose: rendererDispose } as unknown as THREE.WebGLRenderer,
    },
    cameraRef: { current: new THREE.PerspectiveCamera() },
    pivotGroupRef: { current: new THREE.Group() },
    iconAGroupRef: { current: iconA.group },
    iconBGroupRef: { current: iconB.group },
    centerMarkerRef: { current: marker.group },
    ambientLightRef: { current: new THREE.AmbientLight() },
    keyLightRef: {
      current: {
        shadow: { map: { dispose: shadowDispose } },
      } as unknown as THREE.DirectionalLight,
    },
    softboxLightRef: { current: null },
    rimLightRef: { current: null },
    clipPlaneARef: { current: new THREE.Plane() },
    clipPlaneBRef: { current: new THREE.Plane() },
    transformGizmoGroupRef: { current: gizmo.group },
    rotationDragOverlayRef: { current: overlay.group },
    transformGizmoHitObjectsRef: { current: [gizmo.group] },
  }

  disposeSvgSceneResources({
    refs,
    renderer: refs.rendererRef.current!,
    studioEnvironment: env,
  })

  for (const item of [iconA, iconB, marker, gizmo, overlay]) {
    expect(item.geoSpy).toHaveBeenCalledTimes(1)
    expect(item.matSpy).toHaveBeenCalledTimes(1)
  }
  expect(shadowDispose).toHaveBeenCalledTimes(1)
  expect(envSpy).toHaveBeenCalledTimes(1)
  expect(rendererDispose).toHaveBeenCalledTimes(1)
  expect(refs.iconAGroupRef.current).toBeNull()
  expect(refs.iconBGroupRef.current).toBeNull()
  expect(refs.centerMarkerRef.current).toBeNull()
  expect(refs.rendererRef.current).toBeNull()
})
