"use client"

import { useEffect, useRef, type MutableRefObject } from "react"
import type { TransformAxis, TransformGizmoHandle } from "./TransformGizmo"
import {
  bindSvgSceneResize,
  createSvgSceneResources,
  disposeSvgSceneResources,
} from "./SvgSceneLifecycle"
import { bindSvgCanvasPointerInteractions } from "./SvgCanvasInteractions"
import type { SvgCanvasProps } from "./SvgTypes"
import type { SvgSceneRefs } from "./useSvgCanvasSceneRefs"
import { useLatestRef } from "@/lib/use-latest-ref"

type RotationVelocity = { x: number; y: number }

type SvgCanvasSceneLifecycleOptions = {
  props: SvgCanvasProps
  scene: SvgSceneRefs
  sceneGeneration: number
  viewInertiaEnabledRef: MutableRefObject<boolean>
  hitTransformGizmo: (event: PointerEvent) => TransformGizmoHandle | null
  beginTransformScale: (event: PointerEvent, axis?: TransformAxis) => void
  beginTransformMove: (axis: TransformAxis, event: PointerEvent) => void
  beginTransformRotate: (axis: TransformAxis, event: PointerEvent) => void
  setTransformGizmoHighlight: (
    hovered: TransformGizmoHandle | null,
    active?: TransformGizmoHandle | null
  ) => void
  beginViewDrag: (event: PointerEvent) => void
  applyViewRotationDelta: (delta: RotationVelocity) => void
  cancelViewNudge: () => void
  onSceneError: (message: string | null) => void
  onContextLost: () => void
  onContextRestored: () => void
}

export function useSvgCanvasSceneLifecycle({
  props,
  scene,
  sceneGeneration,
  viewInertiaEnabledRef,
  hitTransformGizmo,
  beginTransformScale,
  beginTransformMove,
  beginTransformRotate,
  setTransformGizmoHighlight,
  beginViewDrag,
  applyViewRotationDelta,
  cancelViewNudge,
  onSceneError,
  onContextLost,
  onContextRestored,
}: SvgCanvasSceneLifecycleOptions) {
  const hitTransformGizmoRef = useLatestRef(hitTransformGizmo)
  const beginTransformScaleRef = useLatestRef(beginTransformScale)
  const beginTransformMoveRef = useLatestRef(beginTransformMove)
  const beginTransformRotateRef = useLatestRef(beginTransformRotate)
  const setTransformGizmoHighlightRef = useLatestRef(setTransformGizmoHighlight)
  const beginViewDragRef = useLatestRef(beginViewDrag)
  const applyViewRotationDeltaRef = useLatestRef(applyViewRotationDelta)
  const cancelViewNudgeRef = useLatestRef(cancelViewNudge)
  const onZoomChangeRef = useLatestRef(props.onZoomChange)
  const selectedIconColorRoleRef = useLatestRef(props.selectedIconColorRole)
  const onSelectLayerRef = useLatestRef(props.onSelectLayer)
  const onDeselectLayersRef = useLatestRef(props.onDeselectLayers)
  const onSceneErrorRef = useLatestRef(onSceneError)
  const onContextLostRef = useLatestRef(onContextLost)
  const onContextRestoredRef = useLatestRef(onContextRestored)
  const sceneCreationPropsRef = useRef(props)
  sceneCreationPropsRef.current = props

  useEffect(() => {
    const canvas = scene.canvasRef.current
    const container = scene.containerRef.current
    if (!canvas || !container) return

    let resources: ReturnType<typeof createSvgSceneResources>
    try {
      resources = createSvgSceneResources({
        canvas,
        container,
        props: sceneCreationPropsRef.current,
        refs: scene,
      })
      onSceneErrorRef.current(null)
    } catch (error) {
      onSceneErrorRef.current(
        error instanceof Error && error.message
          ? `WebGL2 could not initialize (${error.message}).`
          : "WebGL2 is unavailable in this browser or graphics context."
      )
      return
    }

    const { renderer, studioEnvironment } = resources

    const handleContextLost = (event: Event) => {
      event.preventDefault()
      onContextLostRef.current()
    }
    const handleContextRestored = () => {
      onContextRestoredRef.current()
    }
    canvas.addEventListener("webglcontextlost", handleContextLost)
    canvas.addEventListener("webglcontextrestored", handleContextRestored)

    const unbindCanvasPointerInteractions = bindSvgCanvasPointerInteractions({
      canvas,
      hitTransformGizmo: (event) => hitTransformGizmoRef.current(event),
      beginTransformScale: (event, axis) =>
        beginTransformScaleRef.current(event, axis),
      beginTransformMove: (axis, event) =>
        beginTransformMoveRef.current(axis, event),
      beginTransformRotate: (axis, event) =>
        beginTransformRotateRef.current(axis, event),
      setTransformGizmoHighlight: (hovered, active) =>
        setTransformGizmoHighlightRef.current(hovered, active),
      beginViewDrag: (event) => beginViewDragRef.current(event),
      applyViewRotationDelta: (delta) =>
        applyViewRotationDeltaRef.current(delta),
      isDraggingRef: scene.isDraggingRef,
      isInertiaActiveRef: scene.isInertiaActiveRef,
      hasViewDragMovedRef: scene.hasViewDragMovedRef,
      activePointerIdRef: scene.activePointerIdRef,
      pointerStartPositionRef: scene.pointerStartPositionRef,
      previousPointerPositionRef: scene.previousPointerPositionRef,
      onZoomChange: (zoom) => onZoomChangeRef.current?.(zoom),
      rotationVelocityRef: scene.rotationVelocityRef,
      viewInertiaEnabledRef,
      targetZoomRef: scene.targetZoomRef,
      currentZoomRef: scene.currentZoomRef,
      animationStartRef: scene.animationStartRef,
      iconAGroupRef: scene.iconAGroupRef,
      iconBGroupRef: scene.iconBGroupRef,
      selectedIconColorRole: () => selectedIconColorRoleRef.current,
      sceneRef: scene.sceneRef,
      cameraRef: scene.cameraRef,
      selectionRaycasterRef: scene.selectionRaycasterRef,
      selectionPointerRef: scene.selectionPointerRef,
      onSelectLayer: (layerId) => onSelectLayerRef.current?.(layerId),
      onDeselectLayers: () => onDeselectLayersRef.current?.(),
      requestRender: () => scene.requestRenderRef.current(),
    })

    const unbindSceneResize = bindSvgSceneResize({
      container,
      cameraRef: scene.cameraRef,
      rendererRef: scene.rendererRef,
      currentZoomRef: scene.currentZoomRef,
      requestRender: () => scene.requestRenderRef.current(),
    })

    return () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost)
      canvas.removeEventListener("webglcontextrestored", handleContextRestored)
      unbindSceneResize()
      unbindCanvasPointerInteractions()
      disposeSvgSceneResources({
        refs: scene,
        renderer,
        studioEnvironment,
      })
      cancelViewNudgeRef.current()
      if (scene.resetViewFrameRef.current !== null) {
        cancelAnimationFrame(scene.resetViewFrameRef.current)
        scene.resetViewFrameRef.current = null
      }
    }
  }, [
    scene,
    sceneGeneration,
    viewInertiaEnabledRef,
    hitTransformGizmoRef,
    beginTransformScaleRef,
    beginTransformMoveRef,
    beginTransformRotateRef,
    setTransformGizmoHighlightRef,
    beginViewDragRef,
    applyViewRotationDeltaRef,
    cancelViewNudgeRef,
    onZoomChangeRef,
    selectedIconColorRoleRef,
    onSelectLayerRef,
    onDeselectLayersRef,
    onSceneErrorRef,
    onContextLostRef,
    onContextRestoredRef,
  ])
}
