import { scalarTimelineTracks } from "./PropertyRegistry"
import { clampTimelineDuration, resizeTimeline } from "./TimelineDurationModel"
import {
  createEditorId,
  type EditorSnapshot,
  type Vector3Keyframe,
  type LightPosition,
} from "./EditorModel"
import type { TimelineTrack } from "./TimelineModel"

export type AnimationPresetId = "spin" | "tilt" | "pulse"
export const ANIMATION_PRESETS = [
  {
    id: "spin",
    name: "Spin",
    description: "Full turns, ending where it started.",
    property: "Rotation",
    keyframeFractions: [0, 1],
  },
  {
    id: "tilt",
    name: "Tilt",
    description: "Leans to one side, then returns.",
    property: "Rotation",
    keyframeFractions: [0, 0.5, 1],
  },
  {
    id: "pulse",
    name: "Pulse",
    description: "Grows, then settles back to size.",
    property: "Scale",
    keyframeFractions: [0, 0.5, 1],
  },
] as const

// Presets return only the affected animation. Artwork and material state never enter this boundary.
export function createAnimationPreset({
  id,
  duration,
  intensity,
  rotation,
  scale,
  scaleTrack,
}: {
  id: AnimationPresetId
  duration: number
  intensity: number
  rotation: LightPosition
  scale: number
  scaleTrack: TimelineTrack
}): { rotationKeyframes?: Vector3Keyframe[]; scaleTrack?: TimelineTrack } {
  const amount = Math.max(0.25, Math.min(2, intensity))
  const end = Math.max(0.5, Math.min(30, duration))
  if (id === "pulse") {
    const expanded = Math.min(scaleTrack.max, scale * (1 + 0.25 * amount))
    const peak =
      expanded > scale
        ? expanded
        : Math.max(scaleTrack.min, scale * (1 - 0.25 * amount))
    return {
      scaleTrack: {
        ...scaleTrack,
        keyframes: [
          {
            id: createEditorId("scale"),
            time: 0,
            value: scale,
            easing: "ease-in-out",
          },
          {
            id: createEditorId("scale"),
            time: end / 2,
            value: peak,
            easing: "ease-in-out",
          },
          {
            id: createEditorId("scale"),
            time: end,
            value: scale,
            easing: "ease-in-out",
          },
        ],
      },
    }
  }
  const values =
    id === "spin"
      ? [
          { time: 0, value: rotation },
          {
            time: end,
            value: {
              ...rotation,
              y:
                rotation.y +
                360 * Math.max(1, Math.min(3, Math.round(intensity))),
            },
          },
        ]
      : [
          { time: 0, value: rotation },
          {
            time: end / 2,
            value: { ...rotation, z: rotation.z + 25 * amount },
          },
          { time: end, value: rotation },
        ]
  return {
    rotationKeyframes: values.map(({ time, value }) => ({
      id: createEditorId("rotation"),
      time,
      value: { ...value },
      easing: id === "spin" ? "linear" : "ease-in-out",
    })),
  }
}

/** Preview and apply the same change, including retiming the other tracks. */
export function animationPresetPatch(
  current: EditorSnapshot,
  id: AnimationPresetId,
  seconds: number,
  intensity: number
): Partial<EditorSnapshot> {
  const duration = clampTimelineDuration(seconds)
  const resized = resizeTimeline(current, duration)
  const tracks = resized.tracks ?? current.tracks
  const { scaleTrack } = scalarTimelineTracks(tracks)
  const { rotationKeyframes, scaleTrack: scale } = createAnimationPreset({
    id,
    duration,
    intensity,
    rotation: current.rotationAxisKeyframes[0]?.value ?? current.rotationOffset,
    scale: scaleTrack.keyframes[0]?.value ?? current.objectScale,
    scaleTrack,
  })
  return {
    ...resized,
    activeRecipeId: null,
    ...(rotationKeyframes && { rotationAxisKeyframes: rotationKeyframes }),
    ...(scale && {
      tracks: tracks.map((track) => (track.id === "scale" ? scale : track)),
    }),
  }
}
