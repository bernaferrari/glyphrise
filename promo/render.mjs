import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { chromium } from "@playwright/test"

const root = fileURLToPath(new URL("../", import.meta.url))
const require = createRequire(import.meta.url)
const viteRequire = createRequire(require.resolve("vitest/package.json"))
const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href)
const temporary = await mkdtemp(join(tmpdir(), "glyphrise-starters-"))
const output = resolve(root, "promo/.cache")
let browser, server
try {
  await build({
    configFile: false,
    root,
    logLevel: "warn",
    resolve: { alias: { "@": root } },
    define: { "process.env.NODE_ENV": '"production"' },
    oxc: { jsx: { runtime: "automatic" } },
    build: {
      outDir: join(temporary, "bundle"),
      emptyOutDir: true,
      lib: {
        entry: resolve(root, "promo/scene.jsx"),
        formats: ["es"],
        fileName: "renderer",
      },
    },
  })
  server = createServer(async (request, response) => {
    const name = new URL(request.url, "http://localhost").pathname
    if (name === "/") {
      response.setHeader("Content-Type", "text/html")
      response.end(
        '<style>html,body,#root{margin:0;width:512px;height:512px}#root>div{width:100%;height:100%}canvas{display:block}span{display:none}</style><div id="root"></div><script type="module" src="/renderer.js"></script>'
      )
      return
    }
    try {
      response.setHeader("Content-Type", "application/javascript")
      response.end(await readFile(join(temporary, "bundle", name.slice(1))))
    } catch {
      response.statusCode = 404
      response.end()
    }
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  // Same browser as the e2e suite (playwright.config.ts).
  browser = await chromium.launch({ channel: "chrome" })
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } })
  page.on("pageerror", (error) => process.stderr.write(`${error.message}\n`))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => window.starterPreview?.ready)

  await mkdir(output, { recursive: true })
  for (const [id, count] of Object.entries({
    heart: 120,
    calendar: 120,
    bell: 120,
    wifi: 120,
    pulse: 120,
  })) {
    for (let i = 0; i < count; i++) {
      if (
        process.argv.includes("--test") &&
        ![0, 30, 55, 68, 83, 98, 115].includes(i)
      )
        continue
      const file = join(output, id + i + ".png")
      if (existsSync(file)) continue
      const data = await page.evaluate(
        ([id, i]) => window.starterPreview.render(id, i),
        [id, i]
      )
      await writeFile(file, Buffer.from(data, "base64"))
    }
    console.log(id)
  }
} finally {
  await browser?.close()
  server?.close()
  await rm(temporary, { recursive: true, force: true })
}
