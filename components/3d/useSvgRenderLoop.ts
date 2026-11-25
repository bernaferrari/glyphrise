"use client"

import { useEffect, useRef, type MutableRefObject } from "react"
import * as THREE from "three"
import { updateOrientationGizmo } from "./OrientationGizmo"
import { getVisibleIconCenter } from "./SvgGeometryAnalysis"
import {
  applySvgPivotTransform,
  svgDisplayRotationFromDegrees,
} from "./SvgPivotTransform"
import {
  renderSvgScene,
  updateCenterMarker,
  updateLayerSelectionOutline,
} from "./SvgRenderHelpers"
import {
  ZOOM_DAMPING,
  advanceInertiaVelocity,
  shouldContinueSvgRenderLoop,
  shouldScheduleSvgRenderFrame,
  type RotationVelocity,
} from "./SvgRenderLoopModel"
import { framedCameraDistance } from "./SvgSceneUtils"
import { applySvgTransitionState } from "./SvgTransitionState"
import { prepareSvgScene } from "./SvgSceneWarmup"
import type { SvgCanvasLiveRenderProps } from "./useSvgCanvasLiveRefs"
import type { SvgResetTransform } from "./SvgViewReset"
import type { SvgSceneRefs } from "./useSvgCanvasSceneRefs"

type UseSvgRenderLoopOptions = {
  scene: SvgSceneRefs
  exportCaptureRef: MutableRefObject<{
    onFrame: () => void
    onCancel: () => void
  } | null>
  liveRenderPropsRef: MutableRefObject<SvgCanvasLiveRenderProps>
  resetTransformRef: MutableRefObject<SvgResetTransform | null>
  applyViewRotationDelta: (delta: RotationVelocity) => void
  finishViewRotation: () => void
  updateTransformGizmo: (
    center: THREE.Vector3 | null,
    camera: THREE.PerspectiveCamera
  ) => void
}

export function useSvgRenderLoop({
  scene: sceneRefs,
  exportCaptureRef,
  liveRenderPropsRef,
  resetTransformRef,
  applyViewRotationDelta,
  finishViewRotation,
  updateTransformGizmo,
}: UseSvgRenderLoopOptions) {
  const applyViewRotationDeltaRef = useRef(applyViewRotationDelta)
  const finishViewRotationRef = useRef(finishViewRotation)
  const updateTransformGizmoRef = useRef(updateTransformGizmo)

  useEffect(() => {
    applyViewRotationDeltaRef.current = applyViewRotationDelta
    finishViewRotationRef.current = finishViewRotation
  }, [applyViewRotationDelta, finishViewRotation])

  useEffect(() => {
    updateTransformGizmoRef.current = updateTransformGizmo
  }, [updateTransformGizmo])

  useEffect(() => {
    let animFrameId: number | null = null
    let disposed = false
    const gizmoOrientation = new THREE.Quaternion()
    const artworkOrientation = new THREE.Quaternion()
    const artworkEuler = new THREE.Euler()

    const scheduleFrame = () => {
      if (
        !shouldScheduleSvgRenderFrame({
          disposed,
          documentHidden: document.hidden,
          animationFrameId: animFrameId,
        })
      ) {
        return
      }

      animFrameId = requestAnimationFrame(renderLoop)
    }

    const renderLoop = () => {
      animFrameId = null
      if (disposed || document.hidden) return

      const scene = sceneRefs.sceneRef.current
      const renderer = sceneRefs.rendererRef.current
      const camera = sceneRefs.cameraRef.current

      if (!scene || !renderer || !camera) {
        return
      }

      const exportRenderOptions = sceneRefs.exportRenderOptionsRef.current
      const exportView = sceneRefs.exportRenderSnapshotRef.current
      const liveProps =
        resetTransformRef.current && !exportRenderOptions
          ? { ...liveRenderPropsRef.current, ...resetTransformRef.current }
          : liveRenderPropsRef.current
      const progress = liveProps.transitionProgress

      if (sceneRefs.isInertiaActiveRef.current && !exportRenderOptions) {
        applyViewRotationDeltaRef.current(sceneRefs.rotationVelocityRef.current)
        const inertia = advanceInertiaVelocity(
          sceneRefs.rotationVelocityRef.current
        )
        sceneRefs.rotationVelocityRef.current = inertia.velocity
        sceneRefs.isInertiaActiveRef.current = inertia.active
      }
      if (
        !sceneRefs.isDraggingRef.current &&
        !sceneRefs.isInertiaActiveRef.current &&
        !exportRenderOptions
      ) {
        finishViewRotationRef.current()
      }

      const displayRotation = svgDisplayRotationFromDegrees(
        liveProps.rotationOffset
      )

      if (sceneRefs.pivotGroupRef.current) {
        applySvgPivotTransform({
          pivot: sceneRefs.pivotGroupRef.current,
          iconA: sceneRefs.iconAGroupRef.current,
          iconB: sceneRefs.iconBGroupRef.current,
          liveProps,
          displayRotation,
        })
      }

      if (!exportRenderOptions) {
        sceneRefs.currentZoomRef.current +=
          (sceneRefs.targetZoomRef.current - sceneRefs.currentZoomRef.current) *
          ZOOM_DAMPING
      }
      // Artwork rotation is shared by canvas, properties, and exports.
      // Only the preview zoom is held steady during encoding.
      const distance =
        framedCameraDistance(camera) /
        (exportView?.zoom ?? sceneRefs.currentZoomRef.current)
      camera.rotation.set(0, 0, 0)
      camera.position.set(0, 0, distance)
      camera.updateMatrixWorld()

      artworkOrientation.setFromEuler(
        artworkEuler.set(
          displayRotation.x,
          displayRotation.y,
          displayRotation.z
        )
      )
      gizmoOrientation
        .copy(camera.quaternion)
        .invert()
        .multiply(artworkOrientation)
      updateOrientationGizmo(sceneRefs.orientationGizmoRefs, gizmoOrientation)

      const { isCrossfade } = applySvgTransitionState({
        progress,
        transitionType: liveProps.transitionType,
        wipeDirection: liveProps.wipeDirection,
        iconA: sceneRefs.iconAGroupRef.current,
        iconB: sceneRefs.iconBGroupRef.current,
        pivot: sceneRefs.pivotGroupRef.current,
        clipPlaneA: sceneRefs.clipPlaneARef.current,
        clipPlaneB: sceneRefs.clipPlaneBRef.current,
      })

      const shouldUpdateCenterTools = Boolean(
        liveProps.showCenterPoint || liveProps.showTransformGizmo
      )
      updateLayerSelectionOutline({
        groups: [
          sceneRefs.iconAGroupRef.current,
          sceneRefs.iconBGroupRef.current,
        ],
        selectedLayerId:
          exportRenderOptions || !liveProps.showSelectionOutline
            ? undefined
            : liveProps.selectedLayerId,
      })
      const visibleCenter = shouldUpdateCenterTools
        ? getVisibleIconCenter([
            sceneRefs.iconAGroupRef.current,
            sceneRefs.iconBGroupRef.current,
          ])
        : null

      updateCenterMarker({
        marker: sceneRefs.centerMarkerRef.current,
        pivot: sceneRefs.pivotGroupRef.current,
        visibleCenter,
        showCenterPoint: liveProps.showCenterPoint,
        iconGroups: [
          sceneRefs.iconAGroupRef.current,
          sceneRefs.iconBGroupRef.current,
        ],
      })
      updateTransformGizmoRef.current(visibleCenter, camera)

      prepareSvgScene({
        renderer,
        scene,
        camera,
        groups: [
          sceneRefs.iconAGroupRef.current,
          sceneRefs.iconBGroupRef.current,
        ],
      })

      renderSvgScene({
        isCrossfade,
        scene,
        renderer,
        camera,
        iconA: sceneRefs.iconAGroupRef.current,
        iconB: sceneRefs.iconBGroupRef.current,
        marker: sceneRefs.centerMarkerRef.current,
        transformGizmo: sceneRefs.transformGizmoGroupRef.current,
        showOverlays: !exportRenderOptions,
      })
      // Copy pixels before the browser clears the WebGL drawing buffer.
      const capture = exportCaptureRef.current
      exportCaptureRef.current = null
      capture?.onFrame()
      const shouldRenderContinuously = shouldContinueSvgRenderLoop({
        isPlaying: liveProps.isPlaying,
        isExporting: Boolean(exportRenderOptions),
        isDragging: sceneRefs.isDraggingRef.current,
        isInertiaActive: sceneRefs.isInertiaActiveRef.current,
        zoomDelta:
          sceneRefs.targetZoomRef.current - sceneRefs.currentZoomRef.current,
      })
      if (shouldRenderContinuously) scheduleFrame()
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animFrameId !== null) cancelAnimationFrame(animFrameId)
        animFrameId = null
        return
      }

      scheduleFrame()
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    sceneRefs.requestRenderRef.current = scheduleFrame
    sceneRefs.renderFrameRef.current = () => {
      if (animFrameId !== null) cancelAnimationFrame(animFrameId)
      renderLoop()
    }
    scheduleFrame()

    return () => {
      disposed = true
      exportCaptureRef.current?.onCancel()
      exportCaptureRef.current = null
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      sceneRefs.requestRenderRef.current = () => undefined
      sceneRefs.renderFrameRef.current = () => undefined
      if (animFrameId !== null) cancelAnimationFrame(animFrameId)
      animFrameId = null
    }
  }, [sceneRefs, exportCaptureRef, liveRenderPropsRef, resetTransformRef])
}
