// Bundled by render.mjs for offline promo renders.
import React, { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { SvgCanvas } from "../components/3d/SvgCanvas"
import {
  DEFAULT_GEOMETRY_SETTINGS,
  DEFAULT_LIGHT_SETTINGS,
  DEFAULT_TRANSFORM_SETTINGS,
} from "../components/editor/EditorModel"
import { materialDefaultSettings } from "../components/editor/FinishRegistry"
import { STATIC_STUDIO_LIGHTING } from "../components/editor/LightEditActions"
import { evaluateExportFrame } from "../components/editor/EditorFrameModel"
import { createInitialTimelineTracks } from "../components/editor/PropertyRegistry"
import {
  STARTERS,
  createStarterEditorSnapshot,
} from "../components/editor/StarterProjectModel"

const base = {
  ...DEFAULT_GEOMETRY_SETTINGS,
  ...DEFAULT_LIGHT_SETTINGS,
  ...DEFAULT_TRANSFORM_SETTINGS,
  activeRecipeId: null,
  duration: 3,
  shapes: [],
  materialPreset: "satin",
  materialSettings: materialDefaultSettings("satin"),
  materialKeyframes: [],
  qualityKeyframes: [],
  innerScaleKeyframes: [],
  moveKeyframes: [],
  fillKeyframes: [],
  rotationAxisKeyframes: [],
  keyLightPositionKeyframes: [],
  tracks: createInitialTimelineTracks(),
  enableGradient: true,
  fillMode: "gradient",
  fillColor: "#ffffff",
  fillColorSecondary: "#ffffff",
  fillGradientType: "mesh",
  fillStops: [],
}
const studio = {
  ...base,
  ...base.materialSettings,
  iconAContent: "",
  iconBContent: "",
  colorA: "#ffffff",
  colorB: "#ffffff",
  transitionType: "cut",
  transitionProgress: 0,
  wipeDirection: { x: 0, y: 0 },
  isPlaying: false,
  wireframe: false,
  ...STATIC_STUDIO_LIGHTING,
  zoom: 1,
}

function AssetRenderer() {
  const canvas = useRef(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!ready || !canvas.current) return
    const surface = canvas.current
    surface.prepareExportRender({
      width: 1400,
      height: 1400,
      backgroundColor: null,
    })
    window.starterPreview = {
      starters: STARTERS.map(({ id, duration }) => ({ id, duration })),
      ready: true,
      async render(id, i) {
        const t = i / 30
        const ease = (x) =>
          (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x)))) / 2
        const snapshot = createStarterEditorSnapshot(
          base,
          id === "pulse" ? "heart" : id
        )
        const frame = evaluateExportFrame(
          snapshot,
          id === "heart" ? 0 : (t * snapshot.duration) / 4,
          studio
        )
        if (id === "heart") {
          const p = ease(t / 1.2)
          frame.extrusionDepth = 0.1 + 13 * p
          frame.rotationOffset = {
            x: -16 * p,
            y:
              -48 * p + 28 * ease((t - 1.1) / 1.2) + 42 * ease((t - 2.3) / 1.8),
            z: 9 * p,
          }
          const finish = ["satin", "gloss", "holo", "gel", "pearl"][
            Math.max(0, Math.floor((i - 45) / 15))
          ]
          Object.assign(frame, materialDefaultSettings(finish), {
            materialPreset: finish,
          })
        } else if (id === "calendar") {
          frame.rotationOffset = {
            x: -12,
            y: -26 + 360 * ease((t - 1.1) / 1.7),
            z: 7 - 14 * ease(t / 4),
          }
        } else {
          frame.rotationOffset.x -= 13
          frame.rotationOffset.y -= 22
        }
        const image = await surface.renderExportFrame(frame)
        return image.toDataURL("image/png").split(",")[1]
      },
    }
    return () => surface.restorePreviewRender()
  }, [ready])
  return (
    <SvgCanvas
      ref={canvas}
      {...evaluateExportFrame(
        createStarterEditorSnapshot(base, "calendar"),
        0,
        studio
      )}
      onModelReadyChange={setReady}
    />
  )
}

createRoot(document.getElementById("root")).render(<AssetRenderer />)
