import { expect, test } from "@playwright/test"
import { readFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import type { HydratedProjectStore } from "../components/editor/ProjectStorage"

// Exercise native IndexedDB commit and abort events on a shared browser origin.
const source = stripTypeScriptTypes(
  readFileSync("components/editor/ProjectStorage.ts", "utf8")
)
declare global {
  interface Window {
    testProjectStore: HydratedProjectStore
  }
}

test("concurrent tabs see committed changes and an aborted write leaves the cache intact", async ({
  context,
}) => {
  await context.route("http://storage.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html></html>" })
  )
  const first = await context.newPage()
  const other = await context.newPage()
  for (const page of [first, other]) {
    await page.goto("http://storage.test/")
    await page.evaluate(async (code) => {
      const url = URL.createObjectURL(
        new Blob([code], { type: "text/javascript" })
      )
      const { createIndexedDbProjectStore } = await import(url)
      window.testProjectStore = await createIndexedDbProjectStore()
      URL.revokeObjectURL(url)
    }, source)
  }
  await first.evaluate(() =>
    window.testProjectStore.transact((store) => {
      store.setItem("glyphrise.editor.recent-projects.v1", "first revision")
      store.setItem("glyphrise.editor.project.v1.a", "saved artwork")
    })
  )
  const current = await other.evaluate(() =>
    window.testProjectStore.transact((store) =>
      store.getItem("glyphrise.editor.project.v1.a")
    )
  )
  expect(current).toBe("saved artwork")
  const result = await other.evaluate(async () => {
    const prototype = IDBObjectStore.prototype
    const put = prototype.put
    prototype.put = function (...args) {
      const request = put.apply(this, args)
      this.transaction.abort()
      return request
    }
    let failed = false
    try {
      await window.testProjectStore.transact((store) =>
        store.setItem("glyphrise.editor.project.v1.a", "unsaved artwork")
      )
    } catch {
      failed = true
    } finally {
      prototype.put = put
    }
    return {
      failed,
      cached: window.testProjectStore.getItem("glyphrise.editor.project.v1.a"),
    }
  })
  expect(result).toEqual({ failed: true, cached: "saved artwork" })
})

test("a stale tab neither overwrites a newer edit on close nor reports a conflicting edit saved", async ({
  context,
  page,
}) => {
  await context.addInitScript(() =>
    localStorage.setItem("glyphrise:quick-start:v1", "dismissed")
  )
  await page.goto("/")
  const name = page.getByLabel("File name", { exact: true })
  await name.fill("Shared project")
  await name.press("Enter")
  const projectNameOnDisk = () =>
    page.evaluate(
      () =>
        JSON.parse(
          localStorage.getItem("glyphrise.editor.recent-projects.v1") ?? "[]"
        )[0]?.name
    )
  await expect.poll(projectNameOnDisk).toBe("Shared project")
  const stale = await context.newPage()
  await stale.goto("/")
  await expect(stale.getByLabel("File name", { exact: true })).toHaveValue(
    "Shared project"
  )
  await name.fill("Newer revision")
  await name.press("Enter")
  await expect.poll(projectNameOnDisk).toBe("Newer revision")
  const field = stale.getByLabel("Rotation Y", { exact: true })
  await field.fill("24")
  await field.press("Enter")
  await expect(
    stale.getByRole("alert").filter({ hasText: "changed in another tab" })
  ).toBeVisible()
  await stale.close()
  await page.reload()
  await expect(name).toHaveValue("Newer revision")
  await expect(page.getByLabel("Rotation Y", { exact: true })).not.toHaveValue(
    "24"
  )
})

test("a failed autosave keeps the last committed project and offers a portable backup", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("glyphrise:quick-start:v1", "dismissed")
  )
  await page.goto("/")
  await expect(page.locator("#glyphrise-workspace")).toHaveAttribute(
    "aria-busy",
    "false"
  )
  const angle = page.getByLabel("Rotation Y", { exact: true })
  const original = await angle.inputValue()
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "kv") {
        throw new DOMException("No room for project", "QuotaExceededError")
      }
      return put.apply(this, args)
    }
  })
  await angle.fill("31")
  await angle.press("Enter")
  await expect(
    page.getByRole("alert").filter({ hasText: "Autosave failed" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open file menu" }).click()
  const download = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "Download a copy" }).click()
  const stream = await (await download).createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  const snapshot = JSON.parse(Buffer.concat(chunks).toString()).snapshot
  expect(
    snapshot.rotationAxisKeyframes.some(
      (key: { value: { y: number } }) => key.value.y === 31
    ) || snapshot.rotationOffset.y === 31
  ).toBe(true)
  await page.reload()
  await expect(angle).toHaveValue(original)
})
