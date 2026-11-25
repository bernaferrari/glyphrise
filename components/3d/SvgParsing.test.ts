// @vitest-environment happy-dom
import { describe, expect, it } from "vitest"
import { parseSvgShapes } from "./SvgParsing"

describe("parseSvgShapes", () => {
  it("converts stroke-only icons (e.g. Lucide/Feather) into extrudable shapes", () => {
    const lucideIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`
    const parsed = parseSvgShapes(lucideIcon)

    expect(parsed.paths.length).toBe(2)
    expect(parsed.shapesByPath[0].length).toBeGreaterThan(0)
    // A stroked circle becomes a ring with an inner hole.
    expect(parsed.shapesByPath[0][0].holes.length).toBe(1)
    // An open stroked line expands into a solid capsule shape.
    expect(parsed.shapesByPath[1].length).toBe(1)
  })
})
