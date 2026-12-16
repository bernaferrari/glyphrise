import { expect, type Page } from "@playwright/test"
import { test } from "./fixtures"

const openProjects = async (page: Page) => {
  await page.getByRole("button", { name: "Open file menu" }).click()
  await page.getByRole("menuitem", { name: "All files" }).click()
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const isolationKey = "glyphrise.e2e.storage-cleared"
    if (window.sessionStorage.getItem(isolationKey)) return
    window.localStorage.clear()
    window.localStorage.setItem("glyphrise:quick-start:v1", "dismissed")
    window.sessionStorage.setItem(isolationKey, "true")
  })
  await page.goto("/")
  // Native controls are inert while the project restores; fill() bypasses
  // that hit-testing guard, so wait for the interactive workspace.
  await expect(page.locator("#glyphrise-workspace")).toHaveAttribute(
    "aria-busy",
    "false"
  )
})

test("creates a named blank project without example animation", async ({
  page,
}) => {
  await openProjects(page)
  await page.getByLabel("New file name").fill("Launch mark")
  await page.getByRole("button", { name: "Start blank" }).click()

  const projectName = page.getByLabel("File name", { exact: true })
  await expect(projectName).toHaveValue("Launch mark")
  await expect(
    page.locator(
      'button[aria-label$=" icon clip"]:not([aria-label="Add icon clip"])'
    )
  ).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled()

  await projectName.fill("Accidental rename")
  await projectName.press("Escape")
  await expect(projectName).toHaveValue("Launch mark")
})

test("restores the saved file before creating its 3D scene", async ({
  page,
}) => {
  await openProjects(page)
  await page.getByLabel("New file name").fill("Restored file")
  await page.getByRole("button", { name: "Start blank" }).click()
  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Restored file"
  )
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    // Record only connected preview canvases; thumbnails use offscreen canvases.
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args
    ) {
      if (
        args[0] === "webgl2" &&
        this.isConnected &&
        document
          .querySelector("#glyphrise-workspace")
          ?.getAttribute("aria-busy") === "true"
      ) {
        document.documentElement.dataset.earlyWebgl = "true"
      }
      return Reflect.apply(getContext, this, args)
    } as typeof getContext
  })
  await page.reload()
  await expect(page.locator("#glyphrise-workspace")).toHaveAttribute(
    "aria-busy",
    "false"
  )
  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Restored file"
  )
  await expect(
    page.getByRole("region", { name: "3D preview" }).locator("canvas")
  ).toBeVisible()
  await expect(
    page.getByText("Preparing 3D icon", { exact: true })
  ).toBeHidden()
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-early-webgl",
    "true"
  )
})

test("reuses real finish previews on reload without recreating their WebGL stage", async ({
  page,
}) => {
  const satin = page
    .getByRole("button", { name: "Use Satin finish", exact: true })
    .locator("img")
  await expect(satin).toBeVisible()
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const serialized = localStorage.getItem(
          "glyphrise:finish-thumbnails:v2"
        )
        return serialized
          ? Object.keys(JSON.parse(serialized).thumbnails).length
          : 0
      })
    )
    .toBeGreaterThanOrEqual(9)
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args
    ) {
      if (args[0] === "webgl2" && !this.isConnected)
        document.documentElement.dataset.thumbnailWebgl = "true"
      return Reflect.apply(getContext, this, args)
    } as typeof getContext
  })
  await page.reload()
  await expect(page.locator("#glyphrise-workspace")).toHaveAttribute(
    "aria-busy",
    "false"
  )
  await expect(satin).toBeVisible()
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-thumbnail-webgl",
    "true"
  )
})

test("duplicates projects and recovers after deleting the current project", async ({
  page,
}) => {
  const createBlankProject = async (name: string) => {
    await openProjects(page)
    await page.getByLabel("New file name").fill(name)
    await page.getByRole("button", { name: "Start blank" }).click()
    await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
      name
    )
  }

  await createBlankProject("Original")
  await createBlankProject("Second project")

  await openProjects(page)
  await page
    .getByRole("button", { name: "Duplicate Original", exact: true })
    .click()
  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Original copy"
  )

  await openProjects(page)
  await page
    .getByRole("button", { name: "Delete Original copy", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Delete “Original copy”?" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Delete file" }).click()

  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Second project"
  )
  await expect(
    page.getByRole("button", { name: "Open Original copy, open now" })
  ).toHaveCount(0)
})

test("can reopen, duplicate, and delete a project beyond the first eight", async ({
  page,
}) => {
  const createBlankProject = async (name: string) => {
    await openProjects(page)
    await page.getByLabel("New file name").fill(name)
    await page.getByRole("button", { name: "Start blank" }).click()
    await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
      name
    )
  }

  await createBlankProject("Oldest saved project")
  for (let index = 2; index <= 12; index += 1) {
    await createBlankProject(`Project ${index}`)
  }

  await openProjects(page)
  await expect(page.getByLabel("Search files")).toBeVisible()
  await expect(
    page.getByRole("button", {
      name: /^Open (Oldest saved project|Project \d+)(, open now)?$/,
    })
  ).toHaveCount(12)

  await page.getByLabel("Search files").fill("Oldest saved")
  await expect(
    page.getByRole("button", { name: "Open Oldest saved project" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Oldest saved project" }).click()
  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Oldest saved project"
  )

  await openProjects(page)
  await page.getByLabel("Search files").fill("Oldest saved")
  await page
    .getByRole("button", { name: "Duplicate Oldest saved project" })
    .click()
  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Oldest saved project copy"
  )

  await openProjects(page)
  await page.getByLabel("Search files").fill("Oldest saved project copy")
  await page
    .getByRole("button", { name: "Delete Oldest saved project copy" })
    .click()
  await page.getByRole("button", { name: "Delete file" }).click()
  await expect(page.getByLabel("File name", { exact: true })).not.toHaveValue(
    "Oldest saved project copy"
  )
})

test("starts starters with a clean undo baseline", async ({ page }) => {
  await openProjects(page)
  await page.getByLabel("New file name").fill("Styled project")
  await page.getByRole("button", { name: "Heart", exact: true }).click()

  await expect(page.getByLabel("File name", { exact: true })).toHaveValue(
    "Styled project"
  )
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled()
})

test("uploads a custom SVG into the selected icon clip", async ({ page }) => {
  await page.getByRole("button", { name: /Change icon for/ }).click()
  await page.getByRole("tab", { name: "Upload", exact: true }).click()

  const fileChooserPromise = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Upload SVG", exact: true }).click()
  const fileChooser = await fileChooserPromise
  await fileChooser.setFiles({
    name: "custom-mark.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>'
    ),
  })

  await expect(
    page.getByRole("button", { name: "Custom icon clip" })
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled()
})

test("keeps essential workspace actions reachable at compact widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 700 })
  // One app menu, anchored to the file name (as in ShapeShifter).
  await page.getByRole("button", { name: "Open file menu" }).click()

  await expect(page.getByRole("menuitem", { name: "All files" })).toBeVisible()
  await expect(
    page.getByRole("menuitem", { name: "Open from computer" })
  ).toBeVisible()
  await expect(
    page.getByRole("menuitem", { name: "Download a copy" })
  ).toBeVisible()
  // Animate lives on the preview, so the menu never repeats it.
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "Animate", exact: true })
  ).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(640)
})

test("uses dedicated workspace views on phone-sized screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 568 })

  const preview = page.getByRole("region", { name: "3D preview" })
  await expect(preview).toBeVisible()
  await expect
    .poll(() =>
      preview.evaluate((element) => {
        const rect = element.getBoundingClientRect()
        return rect.bottom <= window.innerHeight && rect.height > 0
      })
    )
    .toBe(true)

  await page.getByRole("button", { name: "Properties" }).click()
  await expect(
    page.getByRole("complementary", { name: "Properties inspector" })
  ).toBeVisible()

  await page.getByRole("button", { name: "Motion" }).click()
  await expect(page.getByRole("button", { name: "Add property" })).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390)
})

test("persists the latest edit during an immediate reload", async ({
  page,
}) => {
  const extrusion = page.getByLabel("Extrusion depth", { exact: true })
  await extrusion.fill("14")
  await extrusion.press("Enter")
  await page.reload()

  await expect(page.getByLabel("Extrusion depth", { exact: true })).toHaveValue(
    "14.00"
  )
})

test("canvas dragging shares saved Rotation values and undoes in one step", async ({
  page,
}) => {
  const canvas = page
    .getByRole("region", { name: "3D preview" })
    .locator("canvas")
  const box = await canvas.boundingBox()
  if (!box) throw new Error("3D preview canvas was not measurable.")

  const startX = box.x + box.width * 0.28
  const startY = box.y + box.height * 0.3
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 90, startY + 55, { steps: 8 })
  await page.mouse.up()

  const rotationX = page.getByLabel("Rotation X", { exact: true })
  const rotationY = page.getByLabel("Rotation Y", { exact: true })
  await expect(rotationX).not.toHaveValue("0")
  await expect(rotationY).not.toHaveValue("0")
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect(rotationX).toHaveValue("0")
  await expect(rotationY).toHaveValue("0")
  await expect(
    page.getByRole("button", { name: "Undo", exact: true })
  ).toBeDisabled()
  await page.getByRole("button", { name: "Redo", exact: true }).click()
  await expect(rotationY).not.toHaveValue("0")
  const editedRotation = await rotationY.inputValue()
  await page.reload()
  await expect(rotationY).toHaveValue(editedRotation)
  await page
    .getByRole("button", { name: "Reset artwork transforms", exact: true })
    .click()
  await expect(rotationY).toHaveValue("0")
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled()

  // An explicit object edit still participates in document undo.
  await rotationY.fill("25")
  await rotationY.press("Enter")
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(rotationY).toHaveValue("0")
})

test("resets artwork rotation, position, and scale together with undo", async ({
  page,
}) => {
  await openProjects(page)
  await page.getByLabel("New file name").fill("Reset transforms")
  await page.getByRole("button", { name: "Start blank" }).click()
  const rotation = page.getByLabel("Rotation Y", { exact: true })
  const position = page.getByLabel("Position X", { exact: true })
  const scale = page.getByLabel("Scale", { exact: true })
  const reset = page.getByRole("button", { name: "Reset artwork transforms" })
  await expect(reset).toBeHidden()
  await scale.fill("1.5")
  await scale.press("Enter")
  await rotation.fill("25")
  await rotation.press("Enter")
  await position.fill("12")
  await position.press("Enter")
  await expect(position).toHaveValue("12")
  await reset.click()
  await expect(reset).toBeHidden()
  await expect(rotation).toHaveValue("0")
  await expect(position).toHaveValue("0")
  await expect(scale).toHaveValue("1.00")
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect(reset).toBeVisible()
  await expect(rotation).toHaveValue("25")
  await expect(position).toHaveValue("12")
  await expect(scale).toHaveValue("1.50")
})

test("describes code exports as implementation starters", async ({ page }) => {
  await page.getByRole("button", { name: "Export", exact: true }).click()
  await page.getByRole("tab", { name: "Code", exact: true }).click()

  await expect(page.getByText(/Keeps timing, transforms, wipes/)).toBeVisible()
  await page.getByRole("radio", { name: "Android" }).click()
  await expect(page.getByText(/static Filament viewer/)).toBeVisible()
})

test("offers production render controls and an honest fidelity matrix", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Export", exact: true }).click()

  await expect(page.getByRole("group", { name: "Aspect ratio" })).toBeVisible()
  await page.getByRole("button", { name: "Custom background color" }).click()
  await page
    .getByRole("textbox", { name: "Hex color", exact: true })
    .fill("FF6633")
  await expect(
    page.getByRole("button", { name: "Custom background color" })
  ).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("#FF6633", { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("textbox", { name: "Hex color", exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Download image", exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Transparent background" })
  ).toHaveAttribute("aria-pressed", "false")
  await page.getByRole("tab", { name: "Video", exact: true }).click()
  await expect(page.getByLabel("Width")).toHaveValue("1080")
  await expect(page.getByLabel("Height")).toHaveValue("1080")
  await page
    .getByRole("radiogroup", { name: "Frame rate" })
    .getByRole("radio", { name: "24 fps" })
    .click()
  await expect(page.getByRole("radio", { name: "24 fps" })).toBeChecked()
  await page.getByRole("button", { name: "Landscape" }).click()
  await expect(page.getByLabel("Width")).toHaveValue("1920")
  await expect(page.getByLabel("Height")).toHaveValue("1080")

  await page.getByRole("tab", { name: "3D model", exact: true }).click()
  await expect(
    page.getByText("Icon-to-icon transitions are left out")
  ).toBeVisible()
})

test.describe("mobile bottom navigation gestures", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })

  test("keeps nav drags out of native scrolling while Properties still scrolls", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Workspace views" })
    await nav.evaluate((element) => {
      element.addEventListener("pointercancel", () => {
        element.setAttribute("data-browser-pan", "true")
      })
    })
    const session = await page.context().newCDPSession(page)
    const swipeUp = async (x: number, y: number, distance: number) => {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      })
      for (let step = 1; step <= 20; step++) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - (distance * step) / 20 }],
        })
      }
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      })
    }
    for (const view of ["Canvas", "Properties", "Motion"]) {
      await page.getByRole("button", { name: view, exact: true }).tap()
      const before = await nav.boundingBox()
      expect(before).not.toBeNull()
      await swipeUp(
        before!.x + before!.width / 2,
        before!.y + before!.height / 2,
        300
      )
      await expect(nav).not.toHaveAttribute("data-browser-pan", "true")
      expect((await nav.boundingBox())!.y).toBe(before!.y)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
    }
    await page.getByRole("button", { name: "Properties", exact: true }).tap()
    const scrollPane = page
      .locator("#glyphrise-properties-pane")
      .locator(".overflow-y-auto")
      .filter({ visible: true })
    const box = await scrollPane.boundingBox()
    await swipeUp(box!.x + 8, box!.y + box!.height * 0.8, box!.height * 0.5)
    await expect
      .poll(() => scrollPane.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0)
    await session.detach()
  })
})

test("steps past transition checkpoints that round to the current frame", async ({
  page,
}) => {
  await page
    .getByRole("button", {
      name: "Edit Account Circle transition",
      exact: true,
    })
    .click()
  const start = page.getByLabel("Transition start in seconds", { exact: true })
  const end = page.getByLabel("Transition end in seconds", { exact: true })
  await start.fill("1.01")
  await start.press("Enter")
  await end.fill("2.02")
  await end.press("Enter")
  await page.keyboard.press("Escape")
  const time = page.getByRole("textbox", { name: "Playhead time in seconds" })
  await time.fill("2.02")
  await time.press("Enter")
  await expect(time).toHaveValue("0:02.02")
  const toolbar = page.getByRole("toolbar", { name: "Timeline", exact: true })
  await toolbar
    .getByRole("button", { name: "Next keyframe", exact: true })
    .click()
  await expect(time).toHaveValue("0:05.00")
  await toolbar
    .getByRole("button", { name: "Previous keyframe", exact: true })
    .click()
  await expect(time).toHaveValue("0:02.02")
  await toolbar
    .getByRole("button", { name: "Previous keyframe", exact: true })
    .click()
  await expect(time).toHaveValue("0:01.02")
})

test("adding an icon commits only after selection and cancel leaves no edit", async ({
  page,
}) => {
  const clips = page.locator(
    'button[aria-label$=" icon clip"]:not([aria-label="Add icon clip"])'
  )
  const before = await clips.count()
  const undo = page.getByRole("button", { name: "Undo", exact: true })
  await expect(undo).toBeDisabled()
  await page.getByRole("button", { name: "Add icon clip", exact: true }).click()
  await expect(
    page.getByRole("heading", { name: "Add icon", exact: true })
  ).toBeVisible()
  await expect(page.getByText(/replacing /)).toHaveCount(0)
  await expect(clips).toHaveCount(before)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(clips).toHaveCount(before)
  await expect(undo).toBeDisabled()

  await page.getByRole("button", { name: "Add icon clip", exact: true }).click()
  await page.getByRole("tab", { name: "Presets", exact: true }).click()
  await page.getByRole("button", { name: "Choose Bell", exact: true }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(clips).toHaveCount(before + 1)
  await expect(
    page.getByRole("button", { name: "Bell icon clip", exact: true })
  ).toBeVisible()
  await undo.click()
  await expect(clips).toHaveCount(before)
  await expect(undo).toBeDisabled()

  await page.getByRole("button", { name: "Add icon clip", exact: true }).click()
  await page.getByRole("tab", { name: "Upload", exact: true }).click()
  const choose = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Upload SVG", exact: true }).click()
  await expect(clips).toHaveCount(before)
  await (
    await choose
  ).setFiles({
    name: "custom.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg viewBox="0 0 24 24"><path d="M4 4H20V20H4Z"/></svg>'
    ),
  })
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(clips).toHaveCount(before + 1)
  await expect(
    page.getByRole("button", { name: "Custom icon clip", exact: true })
  ).toBeVisible()
})

test("closes an open loop on the nearest full turn, undoable in one step", async ({
  page,
}) => {
  await page.goto("/")
  // Leave the spin at 200° by 3s, so it no longer ends where it starts.
  await page
    .getByRole("button", { name: /Select Rotation keyframe, X 0 Y 360/ })
    .dblclick()
  const y = page.getByLabel("Keyframe rotation Y", { exact: true })
  await y.fill("200")
  await y.press("Enter")
  const time = page.getByLabel("Rotation keyframe time in seconds", {
    exact: true,
  })
  await time.fill("3")
  await time.press("Enter")
  await page.keyboard.press("Escape")

  await page
    .getByRole("button", { name: "End Rotation where it starts", exact: true })
    .click()
  // Finishes the turn at 360° rather than unwinding back to 0°.
  await expect(
    page.getByRole("button", {
      name: "Select Rotation keyframe, X 0 Y 360 Z 0 at 5.00 seconds",
    })
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "End Rotation where it starts" })
  ).toHaveCount(0)

  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "End Rotation where it starts" })
  ).toBeVisible()
})

test("grabbing the canvas mid-playback pauses and keys rotation on that frame", async ({
  page,
}) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Play timeline", exact: true }).click()
  await page.waitForTimeout(1000)
  const canvas = page
    .getByRole("region", { name: "3D preview" })
    .locator("canvas")
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {
    steps: 8,
  })
  await page.mouse.up()
  await expect(
    page.getByRole("button", { name: "Play timeline", exact: true })
  ).toBeVisible()
  const time = Number(
    (await page.getByLabel("Playhead time in seconds").inputValue()).split(
      ":"
    )[1]
  )
  expect(time).toBeGreaterThan(0)
  await expect(
    page.getByRole("button", {
      name: new RegExp(
        `Select Rotation keyframe, .* at ${time.toFixed(2)} seconds`
      ),
    })
  ).toBeVisible()
})

test("After Effects keys: copy, paste at the playhead, and F9 easy ease", async ({
  page,
}) => {
  await page.goto("/")
  const lastRotation = page.getByRole("button", {
    name: "Select Rotation keyframe, X 0 Y 360 Z 0 at 5.00 seconds",
  })
  await lastRotation.click()
  await page.keyboard.press("ControlOrMeta+c")
  const playhead = page.getByLabel("Playhead time in seconds")
  await playhead.fill("2.5")
  await playhead.press("Enter")
  await page.keyboard.press("ControlOrMeta+v")
  const pasted = page.getByRole("button", {
    name: "Select Rotation keyframe, X 0 Y 360 Z 0 at 2.50 seconds",
  })
  await expect(pasted).toBeVisible()

  await page
    .getByRole("button", {
      name: "Select Rotation keyframe, X 0 Y 0 Z 0 at 0.00 seconds",
    })
    .click({ button: "right" })
  await page.getByRole("menuitem", { name: /^Ease/ }).hover()
  await page.getByRole("menuitem", { name: "Linear" }).click()
  await expect(
    page.getByRole("button", {
      name: "Rotation ease from 0.00s to 2.50s: Linear",
    })
  ).toBeVisible()
  await pasted.click()
  await page.keyboard.press("F9")
  await expect(
    page.getByRole("button", {
      name: "Rotation ease from 0.00s to 2.50s: Smooth",
    })
  ).toBeVisible()
})

test("timeline context menu actions run", async ({ page }) => {
  await page.goto("/")
  await page
    .getByRole("button", { name: "Account Circle icon clip", exact: true })
    .click({ button: "right" })
  await page.getByRole("menuitem", { name: "Move later" }).click()
  await expect(page.getByRole("button", { name: /icon clip$/ })).toHaveText([
    "",
    /Account Circle Off/,
    /Account Circle$/,
  ])
})

test("opening a downloaded project creates an independent editable copy", async ({
  page,
}) => {
  const menu = page.getByRole("button", { name: "Open file menu" })
  const name = page.getByLabel("File name", { exact: true })
  const original = await name.inputValue()
  const depth = page.getByLabel("Extrusion depth", { exact: true })
  await depth.fill("14")
  await depth.press("Enter")
  await menu.click()
  const downloading = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "Download a copy" }).click()
  const download = await downloading
  await depth.fill("21")
  await depth.press("Enter")
  await menu.click()
  const choosing = page.waitForEvent("filechooser")
  await page.getByRole("menuitem", { name: "Open from computer" }).click()
  const picker = await choosing
  await picker.setFiles(await download.path())
  await expect(name).toHaveValue(`${original} (imported copy)`)
  await expect(depth).toHaveValue("14.00")
  await openProjects(page)
  await page
    .getByRole("button", { name: `Open ${original}`, exact: true })
    .click()
  await expect(name).toHaveValue(original)
  await expect(depth).toHaveValue("21.00")
})
