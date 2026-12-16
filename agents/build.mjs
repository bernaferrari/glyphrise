import { build } from "esbuild"
import { writeFile, mkdir, readFile, copyFile, chmod } from "node:fs/promises"
import { format } from "oxfmt"
const pkg = JSON.parse(await readFile("package.json", "utf8"))
const dependencies = Object.fromEntries(
  ["zod", "@modelcontextprotocol/sdk", "playwright-core"].map((key) => [
    key,
    pkg.devDependencies[key],
  ])
)
await mkdir("dist", { recursive: true })
const node = {
  platform: "node",
  format: "esm",
  bundle: true,
  external: Object.keys(dependencies),
  target: "node22",
}
await build({
  ...node,
  entryPoints: ["agents/core.ts"],
  outfile: "dist/index.mjs",
})
const { recipeSchema } = await import("../dist/index.mjs")
await writeFile(
  "public/schema/glyphrise.json",
  (
    await format("glyphrise.json", JSON.stringify(recipeSchema()), {
      printWidth: 80,
    })
  ).code
)
await build({
  ...node,
  entryPoints: ["agents/cli.mjs"],
  outfile: "dist/cli.mjs",
  banner: { js: "#!/usr/bin/env node" },
})
await build({
  entryPoints: ["agents/render.tsx"],
  bundle: true,
  format: "esm",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: "dist/render.js",
})
await writeFile(
  "dist/package.json",
  JSON.stringify(
    {
      name: "glyphrise",
      license: "MIT",
      version: pkg.version,
      type: "module",
      bin: { glyphrise: "cli.mjs" },
      exports: "./index.mjs",
      engines: pkg.engines,
      dependencies,
    },
    null,
    2
  )
)
await build({
  entryPoints: ["components/3d/StraightSkeleton.worker.ts"],
  bundle: true,
  minify: true,
  outfile: "dist/worker.js",
})

await chmod("dist/cli.mjs", 0o755)
await copyFile("LICENSE", "dist/LICENSE")
await copyFile("public/llms-full.txt", "dist/README.md")
await copyFile("public/schema/glyphrise.json", "dist/glyphrise.schema.json")
