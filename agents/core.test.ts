import { describe, it, expect } from "vitest"
import {
  createProject,
  updateProject,
  reactCode,
  readProject,
  searchIcons,
} from "./core"
import { createDocumentFrameEvaluator } from "../components/editor/EditorFrameModel"
import { scenePrompt } from "../components/editor/useAgentSession"
import calendar from "../docs/calendar-motion.glyphrise.json"

describe("agent projects", () => {
  it("renders the requested color instead of inherited mesh stops", () => {
    const { snapshot } = readProject(
      createProject({
        icon: "Heart",
        color: "#ff477e",
        animation: { preset: "pulse", duration: 2, loop: true },
      })
    )
    const frame = createDocumentFrameEvaluator(snapshot)
    expect(frame(0).colorA).toBe("#ff477e")
    expect(frame(1).objectScale).toBeGreaterThan(frame(0).objectScale)
    expect(frame(0).objectScale).toBe(frame(2).objectScale)
    expect(reactCode(snapshot)).toContain("#ff477e")
    expect(scenePrompt(snapshot)).not.toContain("<svg")
  })
  it("round trips bundled icons and validates custom SVG", () => {
    for (const { id } of searchIcons())
      expect(createProject({ icon: id }).snapshot.shapes[0].iconId).toBe(id)
    expect(
      createProject({
        svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
      }).snapshot.shapes[0].iconId
    ).toBe("custom")
    expect(() => createProject({ svg: "<svg><script/></svg>" })).toThrow()
  })
  it("retimes a wipe without flattening it", () => {
    const next = updateProject(calendar, { duration: 5, finish: "frost" })
    expect(next.snapshot.shapes.length).toBe(calendar.snapshot.shapes.length)
    expect(next.snapshot.shapes[1].time).toBeCloseTo(
      (calendar.snapshot.shapes[1].time * 5) / calendar.snapshot.duration,
      1
    )
    expect(next.project.id).toBe(calendar.project.id)
  })
  it("layers movement and rotation and rejects unknown settings", () => {
    const spin = createProject({ icon: "heart", animation: { preset: "spin" } })
    const next = updateProject(spin, { animation: { preset: "float" } })
    expect(next.snapshot.rotationAxisKeyframes).toEqual(
      spin.snapshot.rotationAxisKeyframes
    )
    expect(next.snapshot.moveKeyframes).toHaveLength(3)
    expect(spin.snapshot.moveKeyframes).toHaveLength(0)
    for (const patch of [
      { depth: 99 },
      { duration: 0 },
      { finish: "wood" },
      { moton: "spin" },
    ])
      expect(() => updateProject(spin, patch)).toThrow()
  })
})
