"use client"

import React, { useEffect, useState, forwardRef, useMemo, useRef } from "react"
import { gradientStopsSignature, pathRebuildSignature } from "./SvgSceneUtils"
import { updateGroupMaterialSettings } from "./SvgMaterialState"
import { updateSceneLights } from "./SvgSceneSetup"
import { SvgCanvasOverlays } from "./SvgCanvasOverlays"
import type { SvgCanvasProps, SvgCanvasRef } from "./SvgTypes"
import { useSvgCanvasImperativeHandle } from "./useSvgCanvasImperativeHandle"
import { useSvgCanvasLiveRefs } from "./useSvgCanvasLiveRefs"
import { useSvgModelGroups } from "./useSvgModelGroups"
import { useSvgRenderLoop } from "./useSvgRenderLoop"
import { useSvgRotationDrag } from "./useSvgRotationDrag"
import { useSvgViewNudge } from "./useSvgViewNudge"
import { useSvgCanvasSceneLifecycle } from "./useSvgCanvasSceneLifecycle"
import { useTransformGizmoInteractions } from "./useTransformGizmoInteractions"
import { useSvgCanvasSceneRefs } from "./useSvgCanvasSceneRefs"
export type {
  GradientStop,
  PathOverride,
  SvgCanvasProps,
  SvgCanvasRef,
} from "./SvgTypes"

export const SvgCanvas = forwardRef<SvgCanvasRef, SvgCanvasProps>(
  (incomingProps, ref) => {
    const [exportFrameProps, setExportFrameProps] =
      useState<SvgCanvasProps | null>(null)
    const props = exportFrameProps ?? incomingProps
    const instructionsId = React.useId()
    const exportCaptureRef = useRef<{
      onFrame: () => void
      onCancel: () => void
    } | null>(null)
    const scene = useSvgCanvasSceneRefs(props.zoom)
    const [sceneGeneration, setSceneGeneration] = useState(0)
    const pathOverridesASignature = useMemo(
      () => pathRebuildSignature(props.pathOverridesA),
      [props.pathOverridesA]
    )
    const pathOverridesBSignature = useMemo(
      () => pathRebuildSignature(props.pathOverridesB),
      [props.pathOverridesB]
    )
    const [modelReady, setModelReady] = useState(false)
    const [modelError, setModelError] = useState<string | null>(null)
    const colorAStopsKey = useMemo(
      () => gradientStopsSignature(props.colorAStops),
      [props.colorAStops]
    )
    const colorBStopsKey = useMemo(
      () => gradientStopsSignature(props.colorBStops),
      [props.colorBStops]
    )

    const {
      liveRenderPropsRef,
      resetTransformRef,
      viewInertiaEnabledRef,
      onObjectScaleChangeRef,
      onObjectScaleAxisChangeRef,
      onMoveOffsetChangeRef,
      onRotationAxisChangeRef,
    } = useSvgCanvasLiveRefs(props)

    const {
      beginTransformMove,
      beginTransformScale,
      beginTransformRotate,
      hitTransformGizmo,
      setTransformGizmoHighlight,
      updateTransformGizmo,
    } = useTransformGizmoInteractions({
      canvasRef: scene.canvasRef,
      cameraRef: scene.cameraRef,
      pivotGroupRef: scene.pivotGroupRef,
      transformGizmoGroupRef: scene.transformGizmoGroupRef,
      transformGizmoHitObjectsRef: scene.transformGizmoHitObjectsRef,
      rotationDragOverlayRef: scene.rotationDragOverlayRef,
      rotationDragTooltipRef: scene.rotationDragTooltipRef,
      liveRenderPropsRef,
      onObjectScaleChangeRef,
      onObjectScaleAxisChangeRef,
      onMoveOffsetChangeRef,
      onRotationAxisChangeRef,
    })
    const { applyViewRotationDelta, setViewRotation, finishViewRotation } =
      useSvgRotationDrag({
        liveRenderPropsRef,
        onViewRotationSet: props.onViewRotationSet,
        requestRender: () => scene.requestRenderRef.current(),
      })
    const onArtworkRotationSetRef =
      useRef<SvgCanvasProps["onViewRotationSet"]>(undefined)
    onArtworkRotationSetRef.current = setViewRotation
    const cancelViewReset = () => {
      if (scene.resetViewFrameRef.current === null) return false
      cancelAnimationFrame(scene.resetViewFrameRef.current)
      scene.resetViewFrameRef.current = null
      resetTransformRef.current = null
      return true
    }
    const {
      viewNudgeFrameRef,
      cancelViewNudge,
      nudgeViewRotation,
      alignViewToAxis,
    } = useSvgViewNudge({
      getRotation: () => liveRenderPropsRef.current.rotationOffset,
      isInertiaActiveRef: scene.isInertiaActiveRef,
      rotationVelocityRef: scene.rotationVelocityRef,
      onViewRotationSetRef: onArtworkRotationSetRef,
    })

    useEffect(() => {
      props.onModelReadyChange?.(modelReady)
    }, [modelReady, props.onModelReadyChange])

    useSvgCanvasImperativeHandle({
      scene,
      exportCaptureRef,
      setExportFrameProps,
      ref,
      props,
      liveRenderPropsRef,
      resetTransformRef,
      viewNudgeFrameRef,
      finishViewRotation,
    })

    // Synchronize sidebar zooms with internal targetZoomRef
    useEffect(() => {
      scene.targetZoomRef.current = props.zoom
    }, [props.zoom, scene])

    useSvgCanvasSceneLifecycle({
      props,
      scene,
      sceneGeneration,
      viewInertiaEnabledRef,
      hitTransformGizmo,
      beginTransformScale,
      beginTransformMove,
      beginTransformRotate,
      setTransformGizmoHighlight,
      beginViewDrag: () => {
        cancelViewReset()
        cancelViewNudge()
      },
      applyViewRotationDelta,
      cancelViewNudge,
      onSceneError: (message) => {
        if (message) {
          setModelReady(false)
          setModelError(message)
        }
      },
      onContextLost: () => {
        setModelReady(false)
        setModelError(
          "The 3D graphics context was lost. Restoring automatically…"
        )
      },
      onContextRestored: () => {
        setModelError(null)
        setSceneGeneration((generation) => generation + 1)
      },
    })

    // Effect: Updates Lights
    useEffect(() => {
      updateSceneLights({
        props,
        ambientLight: scene.ambientLightRef.current,
        keyLight: scene.keyLightRef.current,
        softboxLight: scene.softboxLightRef.current,
        rimLight: scene.rimLightRef.current,
        renderer: scene.rendererRef.current,
        scene: scene.sceneRef.current,
      })
    }, [
      scene,
      sceneGeneration,
      props.ambientColor,
      props.ambientIntensity,
      props.keyLightColor,
      props.keyLightIntensity,
      props.keyLightPosition,
      props.keyLightSoftness,
      props.rimLightColor,
      props.rimLightIntensity,
      props.materialPreset,
    ])

    useSvgModelGroups({
      props,
      sceneGeneration,
      pivotGroupRef: scene.pivotGroupRef,
      iconAGroupRef: scene.iconAGroupRef,
      iconBGroupRef: scene.iconBGroupRef,
      clipPlaneARef: scene.clipPlaneARef,
      clipPlaneBRef: scene.clipPlaneBRef,
      setModelReady,
      setModelError,
      pathOverridesASignature,
      pathOverridesBSignature,
      colorAStopsKey,
      colorBStopsKey,
    })

    useEffect(() => {
      const materialSettings = {
        materialPreset: props.materialPreset,
        roughness: props.roughness,
        metalness: props.metalness,
        reflectance: props.reflectance,
        clearcoat: props.clearcoat,
        clearcoatRoughness: props.clearcoatRoughness,
        transmission: props.transmission,
        thickness: props.thickness,
        emissiveIntensity: props.emissiveIntensity,
        wireframe: props.wireframe,
      }
      updateGroupMaterialSettings(scene.iconAGroupRef.current, materialSettings)
      updateGroupMaterialSettings(scene.iconBGroupRef.current, materialSettings)
    }, [
      scene,
      sceneGeneration,
      props.materialPreset,
      props.roughness,
      props.metalness,
      props.reflectance,
      props.clearcoat,
      props.clearcoatRoughness,
      props.transmission,
      props.thickness,
      props.emissiveIntensity,
      props.wireframe,
    ])

    useSvgRenderLoop({
      scene,
      exportCaptureRef,
      liveRenderPropsRef,
      resetTransformRef,
      applyViewRotationDelta,
      finishViewRotation,
      updateTransformGizmo,
    })

    // React/property changes invalidate one frame. The loop keeps itself alive
    // only during playback, gestures, inertia, zoom settling, and export.
    useEffect(() => {
      scene.requestRenderRef.current()
    }, [modelReady, props, scene, sceneGeneration])

    return (
      <div
        ref={scene.containerRef}
        role="region"
        aria-label="3D preview"
        aria-describedby={instructionsId}
        className="relative h-full min-h-0 w-full overflow-hidden bg-preview-background"
      >
        <span id={instructionsId} className="sr-only">
          Drag to rotate the artwork. Dragging pauses playback and edits
          Rotation on the current frame. Pinch or scroll to zoom.
        </span>
        <canvas
          ref={scene.canvasRef}
          aria-hidden="true"
          className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        />
        <SvgCanvasOverlays
          showOrientationGizmo={props.showOrientationGizmo}
          modelReady={modelReady}
          modelError={modelError}
          orientationGizmoRefs={scene.orientationGizmoRefs}
          rotationDragTooltipRef={scene.rotationDragTooltipRef}
          onAlignViewToAxis={(axis) => {
            cancelViewReset()
            alignViewToAxis(axis)
          }}
          onNudgeViewRotation={(axis, direction) => {
            // An arrow after Reset steps from its destination, rather than
            // snapping an almost-zero tween value back to zero.
            if (cancelViewReset()) {
              onArtworkRotationSetRef.current?.({ x: 0, y: 0, z: 0 })
              scene.currentZoomRef.current = scene.targetZoomRef.current
            }
            nudgeViewRotation(axis, direction)
          }}
        />
      </div>
    )
  }
)

SvgCanvas.displayName = "SvgCanvas"
