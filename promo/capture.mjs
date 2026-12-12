import { chromium } from "@playwright/test"
const browser = await chromium.launch({ channel: "chrome" })
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
    colorScheme: "light",
  })
  await page.addInitScript(() =>
    localStorage.setItem("glyphrise:quick-start:v1", "dismissed")
  )
  await page.goto("http://localhost:3257")
  await page.waitForTimeout(1300)
  await page.getByRole("button", { name: "Open file menu" }).click()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("menuitem", { name: "Open from computer" }).click()
  await (await chooser).setFiles("docs/calendar-motion.glyphrise.json")
  await page.waitForTimeout(1200)
  await page.mouse.move(0, 0)
  const time = page.getByLabel("Playhead time in seconds", { exact: true })
  for (let i = 0; i < 120; i++) {
    await time.fill(((i * 3) / 119).toFixed(2))
    await time.press("Enter")
    await time.blur()
    await page.waitForTimeout(90)
    await page.screenshot({ path: "promo/.cache/ui" + i + ".jpg", quality: 96 })
  }
} finally {
  await browser.close()
}
