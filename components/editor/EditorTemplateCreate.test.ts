import { describe, expect, it } from "vitest"
import {
  validSnapshot,
  createMemoryStorage,
  failingStore,
} from "./projectTestFixtures"
import { createProjectMetadata } from "./EditorDocumentModel"
import {
  editorProjectStorageKey,
  listPersistedEditorProjects,
  readCurrentEditorProjectId,
  readPersistedEditorProject,
  writePersistedEditorDocument,
} from "./ProjectRepository"
import { createProjectFromTemplateAction } from "./EditorProjectActivation"
import { MOTION_RECIPES } from "./MotionRecipes"
import { createBlankEditorSnapshot } from "./EditorProjectModel"
import { createEditorSnapshotFromRecipe } from "./RecipeModel"
import { createStarterEditorSnapshot } from "./StarterProjectModel"
import { evaluateMorphRenderState } from "./useMorphRenderState"
import { interpolateLightPositionKeyframes } from "./KeyframeInterpolationModel"

describe("createProjectFromTemplateAction", () => {
  it("keeps the bell moving through the end of its loop", () => {
    const rotationAt = (id: string, time: number) => {
      const snapshot = createStarterEditorSnapshot(validSnapshot("#abcdef"), id)
      return interpolateLightPositionKeyframes(
        time,
        snapshot.rotationOffset,
        snapshot.rotationAxisKeyframes
      )
    }
    expect(rotationAt("bell", 2.1).z).not.toBe(rotationAt("bell", 2.5).z)
    expect(rotationAt("bell", 0)).toEqual(rotationAt("bell", 3))
  })

  it("switches Wi-Fi off halfway through the spin and loops on the plain icon", () => {
    const snapshot = createStarterEditorSnapshot(
      validSnapshot("#abcdef"),
      "wifi"
    )
    const shownAt = (fraction: number) => {
      const { morph } = evaluateMorphRenderState({
        ...snapshot,
        currentTime: snapshot.duration * fraction,
      })
      if (morph.progress === 0) return morph.from.svgContent
      if (morph.progress === 1) return morph.to.svgContent
      return null
    }
    // Plain while the turn starts, slashed from the middle of the spin on.
    for (const fraction of [0, 0.2, 0.35])
      expect(shownAt(fraction)).not.toContain("data-glyphrise-slash")
    for (const fraction of [0.6, 0.7, 0.8])
      expect(shownAt(fraction)).toContain("data-glyphrise-slash")
    expect(shownAt(1)).toBe(shownAt(0))
    // The loop seam lands on the same icon, colors and rotation it opened with.
    const end = evaluateMorphRenderState({
      ...snapshot,
      currentTime: snapshot.duration,
    })
    expect(end.morph.to.fillStops).toEqual(snapshot.shapes[0].fillStops)
    expect(snapshot.shapes.at(-1)!.time).toBeLessThan(snapshot.duration)
    expect(snapshot.rotationAxisKeyframes.at(-1)!.value.y % 360).toBe(
      snapshot.rotationAxisKeyframes[0].value.y
    )
  })

  it.each(["calendar", "wifi"])(
    "gives %s a slower flowing turn without stopping or changing speed at the seam",
    (id) => {
      const snapshot = createStarterEditorSnapshot(validSnapshot("#abcdef"), id)
      expect(snapshot.rotationAxisKeyframes).toHaveLength(2)
      const store = createMemoryStorage()
      const project = createProjectMetadata(id)
      writePersistedEditorDocument(snapshot, project, store)
      expect(
        readPersistedEditorProject(project.id, store)?.snapshot
          .rotationAxisKeyframes
      ).toEqual(snapshot.rotationAxisKeyframes)
      const angleAt = (time: number) =>
        interpolateLightPositionKeyframes(
          time,
          snapshot.rotationOffset,
          snapshot.rotationAxisKeyframes
        ).y
      const duration = snapshot.duration
      expect(duration).toBeGreaterThan(3)
      expect(duration).toBeLessThan(4)
      const step = duration / 120
      const openingSpeed = angleAt(step) - angleAt(0)
      const closingSpeed = angleAt(duration) - angleAt(duration - step)
      const middleSpeed = angleAt(duration / 2 + step) - angleAt(duration / 2)
      expect(closingSpeed).toBeCloseTo(openingSpeed)
      expect(middleSpeed).toBeGreaterThan(openingSpeed * 1.5)
      expect(angleAt(duration) - angleAt(0)).toBeCloseTo(360)
      for (let frame = 0; frame < 120; frame++) {
        expect(
          angleAt((frame + 1) * step) - angleAt(frame * step)
        ).toBeGreaterThan(0)
      }
    }
  )

  const recipe = MOTION_RECIPES[0]

  it("leaves a customized project and its Undo stack unchanged when any write fails", () => {
    const baseline = createMemoryStorage()
    const first = validSnapshot("#111111")
    const second = validSnapshot("#222222")
    const customized = validSnapshot("#abcdef")
    const previous = createProjectMetadata("Customized project")
    writePersistedEditorDocument(customized, previous, baseline)
    const undoStack = [first, second, customized]
    const outgoing = { snapshot: customized, project: previous }

    for (let failOnWrite = 1; failOnWrite <= 4; failOnWrite += 1) {
      const store = failingStore(baseline, { failOnWrite })
      const failed = createProjectFromTemplateAction({
        baseSnapshot: customized,
        recipe,
        name: "Templated",
        outgoing,
        undoStack,
        store,
      })

      expect(failed.ok).toBe(false)
      expect(failed.undoStack).toEqual(undoStack)
      expect(failed.snapshot).toEqual(customized)
      expect(failed.project.id).toBe(previous.id)
      expect(failed.actionError?.surface).toBe("projects-dialog")
      expect(failed.actionError?.action).toBe("create")
      expect(failed.actionError?.message).toContain("Could not create")
      expect(readCurrentEditorProjectId(store)).toBe(previous.id)
      expect(readPersistedEditorProject(previous.id, store)?.snapshot).toEqual(
        customized
      )
    }
  })

  it("creates the intended template project on retry without mutating the previous one", () => {
    const store = createMemoryStorage()
    const customized = validSnapshot("#abcdef")
    const previous = createProjectMetadata("Customized project")
    writePersistedEditorDocument(customized, previous, store)
    const undoStack = [
      validSnapshot("#111111"),
      validSnapshot("#222222"),
      customized,
    ]

    const created = createProjectFromTemplateAction({
      baseSnapshot: customized,
      recipe,
      name: "Templated",
      outgoing: { snapshot: customized, project: previous },
      undoStack,
      store,
    })

    expect(created.ok).toBe(true)
    expect(created.project.id).not.toBe(previous.id)
    expect(created.undoStack).toEqual([created.snapshot])
    expect(created.actionError).toBeNull()
    expect(created.snapshot.activeRecipeId).toBe(recipe.id)
    expect(created.snapshot.fillColor).toBe(recipe.colorA)
    expect(created.snapshot.materialPreset).toBe(recipe.materialPreset)
    expect(readCurrentEditorProjectId(store)).toBe(created.project.id)
    expect(readPersistedEditorProject(previous.id, store)?.snapshot).toEqual(
      customized
    )
    expect(
      readPersistedEditorProject(created.project.id, store)?.snapshot
        .activeRecipeId
    ).toBe(recipe.id)

    const expected = createEditorSnapshotFromRecipe(
      createBlankEditorSnapshot(customized),
      recipe
    )
    expect(created.snapshot.activeRecipeId).toBe(expected.activeRecipeId)
    expect(created.snapshot.tracks.map((track) => track.id)).toEqual(
      expected.tracks.map((track) => track.id)
    )
    expect(
      listPersistedEditorProjects(store).map((project) => project.id)
    ).toContain(previous.id)
    expect(store.getItem(editorProjectStorageKey(previous.id))).not.toBeNull()
  })
})
