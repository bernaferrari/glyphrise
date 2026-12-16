import { test, expect } from "@playwright/test"
import { readFileSync } from "node:fs"
test("connect a separate agent copy, receive an edit and undo it", async ({
  page,
  context,
}) => {
  const doc = JSON.parse(
    readFileSync("docs/aurora-bloom.glyphrise.json", "utf8")
  )
  doc.snapshot.materialPreset = "gel"
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await page.exposeFunction("glyphriseSource", (previous?: string) =>
    previous === doc.snapshot.materialPreset
      ? null
      : { revision: doc.snapshot.materialPreset, doc }
  )
  await page.goto("/")
  await page.getByRole("dialog").waitFor()
  await page.keyboard.press("Escape")
  const menu = page.getByLabel("Open file menu")
  await menu.click()
  await page.getByText("Connect agent", { exact: true }).click()
  const connected = page.getByRole("button", { name: "Disconnect agent" })
  await expect(connected).toBeVisible()
  const copy = async () => {
    await menu.click()
    await page.getByText("Copy for AI").click()
    return page.evaluate(() => navigator.clipboard.readText())
  }
  await expect.poll(copy).toContain('"finish":"gel"')
  doc.snapshot.materialPreset = "frost"
  await expect.poll(copy).toContain('"finish":"frost"')
  await page.keyboard.press("ControlOrMeta+z")
  await expect(connected).toBeHidden()
  await expect.poll(copy).toContain('"finish":"gel"')
})

test("agent quickstart fits mobile and copies runnable commands", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/agents")
  await expect(
    page.getByRole("heading", { name: "Glyphrise for AI agents" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Copy" }).first().click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("pnpm agents:build")
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(390)
})
