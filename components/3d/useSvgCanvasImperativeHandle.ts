"use client"

import {
  ForwardedRef,
  MutableRefObject,
  useRef,
  useImperativeHandle,
} from "react"
import { flushSync } from "react-dom"
import * as THREE from "three"
import { applySvgModelScale } from "./SvgSceneUtils"
import { resizeSvgScene } from "./SvgSceneLifecycle"
import { animateSvgViewReset } from "./SvgViewReset"
import type { SvgResetTransform } from "./SvgViewReset"
import type { SvgCanvasLiveRenderProps } from "./useSvgCanvasLiveRefs"
import type { SvgCanvasProps, SvgCanvasRef } from "./SvgTypes"
import type { ExportRenderOptions } from "./SvgTypes"
import type { SvgSceneRefs } from "./useSvgCanvasSceneRefs"

type SvgCanvasImperativeHandleOptions = {
  scene: SvgSceneRefs
  exportCaptureRef: MutableRefObject<{
    onFrame: () => void
    onCancel: () => void
  } | null>
  setExportFrameProps: (props: SvgCanvasProps | null) => void
  ref: ForwardedRef<SvgCanvasRef>
  props: SvgCanvasProps
  viewNudgeFrameRef: MutableRefObject<number | null>
  finishViewRotation: (force?: boolean) => void
  liveRenderPropsRef: MutableRefObject<SvgCanvasLiveRenderProps>
  resetTransformRef: MutableRefObject<SvgResetTransform | null>
}

export function useSvgCanvasImperativeHandle({
  scene,
  exportCaptureRef,
  ref,
  setExportFrameProps,
  props,
  viewNudgeFrameRef,
  finishViewRotation,
  liveRenderPropsRef,
  resetTransformRef,
}: SvgCanvasImperativeHandleOptions) {
  const capturedCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const commitRotationEdit = () => {
    if (scene.resetViewFrameRef.current !== null) {
      cancelAnimationFrame(scene.resetViewFrameRef.current)
      scene.resetViewFrameRef.current = null
      resetTransformRef.current = null
    }
    if (viewNudgeFrameRef.current !== null) {
      cancelAnimationFrame(viewNudgeFrameRef.current)
      viewNudgeFrameRef.current = null
    }
    scene.isInertiaActiveRef.current = false
    scene.rotationVelocityRef.current = { x: 0, y: 0 }
    finishViewRotation(true)
  }
  const captureRenderedFrame = () =>
    new Promise<HTMLCanvasElement>((resolve, reject) => {
      exportCaptureRef.current?.onCancel()
      exportCaptureRef.current = {
        onCancel: () => reject(new Error("Render capture was canceled.")),
        onFrame: () => {
          try {
            const canvas = scene.canvasRef.current
            if (!canvas) throw new Error("The export canvas is not ready.")
            const captured =
              capturedCanvasRef.current ?? document.createElement("canvas")
            capturedCanvasRef.current = captured
            captured.width = canvas.width
            captured.height = canvas.height
            const context = captured.getContext("2d")
            if (!context)
              throw new Error("The browser could not capture this frame.")
            context.drawImage(canvas, 0, 0)
            resolve(captured)
          } catch (error) {
            reject(error)
          }
        },
      }
      scene.requestRenderRef.current()
    })
  const prepareExportRender = (options: ExportRenderOptions) => {
    const renderer = scene.rendererRef.current
    const camera = scene.cameraRef.current
    if (!renderer || !camera) {
      throw new Error("The 3D preview is not ready.")
    }
    if (scene.exportRenderSnapshotRef.current) {
      throw new Error("Another render export is already running.")
    }
    commitRotationEdit()

    const width = Math.max(64, Math.round(options.width))
    const height = Math.max(64, Math.round(options.height))
    scene.exportRenderSnapshotRef.current = {
      size: renderer.getSize(new THREE.Vector2()),
      pixelRatio: renderer.getPixelRatio(),
      cameraAspect: camera.aspect,
      zoom: scene.currentZoomRef.current,
      clearColor: renderer.getClearColor(new THREE.Color()).clone(),
      clearAlpha: renderer.getClearAlpha(),
    }
    scene.exportRenderOptionsRef.current = {
      width,
      height,
      backgroundColor: options.backgroundColor,
    }
    renderer.setPixelRatio(1)
    renderer.setSize(width, height, false)
    renderer.setClearColor(
      options.backgroundColor ?? "#000000",
      options.backgroundColor ? 1 : 0
    )
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    scene.requestRenderRef.current()
  }

  const restorePreviewRender = () => {
    exportCaptureRef.current?.onCancel()
    exportCaptureRef.current = null
    const renderer = scene.rendererRef.current
    const camera = scene.cameraRef.current
    setExportFrameProps(null)
    const snapshot = scene.exportRenderSnapshotRef.current
    scene.exportRenderOptionsRef.current = null
    scene.exportRenderSnapshotRef.current = null
    if (!renderer || !camera || !snapshot) return

    renderer.setPixelRatio(snapshot.pixelRatio)
    renderer.setSize(snapshot.size.x, snapshot.size.y, false)
    renderer.setClearColor(snapshot.clearColor, snapshot.clearAlpha)
    camera.aspect = snapshot.cameraAspect
    camera.updateProjectionMatrix()
    scene.requestRenderRef.current()
  }

  useImperativeHandle(ref, () => ({
    commitRotationEdit,
    renderLayoutSnapshot() {
      if (!scene.containerRef.current || scene.exportRenderOptionsRef.current)
        return
      resizeSvgScene({
        container: scene.containerRef.current,
        cameraRef: scene.cameraRef,
        rendererRef: scene.rendererRef,
        currentZoomRef: scene.currentZoomRef,
      })
      scene.renderFrameRef.current()
    },
    async exportGltf() {
      if (!scene.pivotGroupRef.current) {
        return Promise.reject(
          new Error("The 3D preview is not ready to export yet.")
        )
      }
      const { exportFilamentGltf } = await import("./SvgExport")
      return exportFilamentGltf({
        pivotGroup: scene.pivotGroupRef.current,
        props,
        sourceGroups: [
          scene.iconAGroupRef.current,
          scene.iconBGroupRef.current,
        ],
        applyModelScale: applySvgModelScale,
      })
    },

    async exportPng(options: ExportRenderOptions) {
      prepareExportRender(options)
      try {
        const canvas = await captureRenderedFrame()
        return await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) =>
              blob && blob.size > 0
                ? resolve(blob)
                : reject(new Error("The browser could not create the PNG.")),
            "image/png"
          )
        })
      } finally {
        restorePreviewRender()
      }
    },

    async renderExportFrame(frameProps: SvgCanvasProps) {
      flushSync(() => setExportFrameProps(frameProps))
      return captureRenderedFrame()
    },
    prepareExportRender,
    restorePreviewRender,

    resetRotation() {
      commitRotationEdit()
      animateSvgViewReset({
        resetViewFrameRef: scene.resetViewFrameRef,
        viewNudgeFrameRef,
        isInertiaActiveRef: scene.isInertiaActiveRef,
        rotationVelocityRef: scene.rotationVelocityRef,
        currentZoomRef: scene.currentZoomRef,
        targetZoomRef: scene.targetZoomRef,
        animationStartRef: scene.animationStartRef,
        onZoomChange: props.onZoomChange,
        requestRender: () => scene.requestRenderRef.current(),
        artworkTransform:
          resetTransformRef.current ?? liveRenderPropsRef.current,
        resetArtwork: !liveRenderPropsRef.current.isPlaying,
        onArtworkTransform: (transform) => {
          resetTransformRef.current = transform
        },
      })
    },
  }))
}
