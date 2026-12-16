import { createRoot } from "react-dom/client"
import { createRef } from "react"
import { SvgCanvas, type SvgCanvasRef } from "../components/3d/SvgCanvas"
import { createDocumentFrameEvaluator } from "../components/editor/EditorFrameModel"
import { STATIC_STUDIO_LIGHTING } from "../components/editor/LightEditActions"
import type { EditorSnapshot } from "../components/editor/EditorModel"

declare global {
  interface Window {
    scene: EditorSnapshot
    frameTime: number
    capture?: (time: number, size: number) => Promise<string>
    glb?: () => Promise<void>
  }
}
const evaluate = createDocumentFrameEvaluator(window.scene)
const frame = (time: number) => ({
  ...evaluate(time),
  ...STATIC_STUDIO_LIGHTING,
  wireframe: false,
  isPlaying: false,
  zoom: 1,
})
const ref = createRef<SvgCanvasRef>()
let prepared = false
function ready(value: boolean) {
  if (!value) return
  window.glb = () => ref.current!.exportGltf()
  window.capture = async (time, size) => {
    const surface = ref.current!
    if (!prepared) {
      surface.prepareExportRender({
        width: size,
        height: size,
        backgroundColor: null,
      })
      prepared = true
    }
    const canvas = await surface.renderExportFrame(frame(time))
    return canvas.toDataURL().split(",")[1]
  }
}
createRoot(document.body).render(
  <SvgCanvas
    ref={ref}
    {...frame(window.frameTime)}
    onModelReadyChange={ready}
  />
)
