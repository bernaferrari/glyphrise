import { fileURLToPath } from "node:url"
import { chromium } from "playwright-core"
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { execFile } from "node:child_process"
import { promisify } from "node:util"

async function launch(headless) {
  return chromium
    .launch({ channel: "chrome", headless })
    .catch(() => chromium.launch({ headless }))
}
export async function render(snapshot, { format, size, time, fps }) {
  const browser = await launch(true)
  const temporary = await mkdtemp(join(tmpdir(), "glyphrise-"))
  try {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
    })
    page.on("pageerror", (e) => console.error(e.message))
    page.on("console", (m) => {
      if (m.type() === "error") console.error(m.text())
    })
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><style>body{margin:0}body>div{width:100vw;height:100vh}</style><body><script type="module" src="/render.js"></script>',
        })
      if (path !== "/render.js" && path !== "/StraightSkeleton.worker.ts")
        return route.abort()
      return route.fulfill({
        contentType: "application/javascript",
        path: fileURLToPath(
          new URL(
            path === "/render.js" ? "render.js" : "worker.js",
            import.meta.url
          )
        ),
      })
    })
    await page.addInitScript(
      ({ snapshot, time }) => {
        window.scene = snapshot
        window.frameTime = time
      },
      { snapshot, time }
    )
    await page.goto("http://glyphrise.localhost/")
    await page.waitForFunction(() => !!window.capture)
    if (format === "glb") {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.evaluate(() => window.glb()),
      ])
      return await readFile(await download.path())
    }
    const capture = async (t) =>
      Buffer.from(
        await page.evaluate(([t, size]) => window.capture(t, size), [t, size]),
        "base64"
      )
    if (format === "png") return await capture(time)
    for (let i = 0; i < Math.ceil(snapshot.duration * fps); i++) {
      await writeFile(join(temporary, i + ".png"), await capture(i / fps))
    }
    const target = join(temporary, "animation." + format)
    await promisify(execFile)("ffmpeg", [
      "-loglevel",
      "error",
      "-framerate",
      String(fps),
      "-i",
      join(temporary, "%d.png"),
      ...(format === "webm"
        ? ["-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0"]
        : ["-c:v", "libx264", "-pix_fmt", "yuv420p"]),
      target,
    ])
    return await readFile(target)
  } finally {
    await browser.close()
    await rm(temporary, { recursive: true, force: true })
  }
}

// The bridge serves only the selected project to the main frame of this tab.
export async function openEditor(read) {
  const url = new URL(process.env.GLYPHRISE_EDITOR ?? "http://localhost:3000")
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    throw Error("Use a local Glyphrise editor URL")
  const browser = await launch(false)
  try {
    const page = await browser.newPage()
    await page.exposeBinding("glyphriseSource", ({ frame }, previous) => {
      if (
        frame !== page.mainFrame() ||
        new URL(frame.url()).origin !== url.origin
      )
        throw Error("Outside editor")
      return read(previous)
    })
    await page.goto(url.href)
    page.on("close", () => browser.close())
    return browser
  } catch (error) {
    await browser.close()
    throw error
  }
}
