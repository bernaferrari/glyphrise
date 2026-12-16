import { parseArgs } from "node:util"
import {
  readFile,
  writeFile,
  realpath,
  stat,
  rename,
  rm,
} from "node:fs/promises"
import { resolve, dirname, extname, sep } from "node:path"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import {
  createProject,
  updateProject,
  searchIcons,
  listFinishes,
  animations,
  readProject,
  reactCode,
  recipe,
  recipeSchema,
  changes,
} from "./core"
import { render, openEditor } from "./browser.mjs"

const help = `Glyphrise • Outputs JSON. Use --help for this guide.
  glyphrise icons [query] | materials list | animations list | schema
  glyphrise create <icon|file.svg|recipe.json> [options] -o project.glyphrise.json
  glyphrise update project.glyphrise.json [options] -o revised.glyphrise.json
  glyphrise inspect project.glyphrise.json
  glyphrise preview project.glyphrise.json [--size 512 --time 0] -o preview.png
  glyphrise export project.glyphrise.json --format png|react|glb|webm|mp4 [-o file] [--fps 30]
  glyphrise open project.glyphrise.json  (local editor, File → Connect agent)
  glyphrise mcp [--root directory]
Options: --name --finish --depth --color '#rrggbb' --brightness --duration --motion spin|tilt|pulse|float --intensity
Outputs must be new unless --force is set. Video requires ffmpeg. Chrome is used for rendering.`
const formats = z.enum(["png", "glb", "react", "webm", "mp4"])
const rendering = {
  size: z.number().int().min(64).max(2048).multipleOf(2).default(512),
  time: z.number().nonnegative().default(0),
  fps: z.number().int().min(1).max(60).default(30),
}
const extensions = {
  react: ".tsx",
  glb: ".glb",
  png: ".png",
  webm: ".webm",
  mp4: ".mp4",
}
const root = await realpath(process.cwd())
let workspace
function within(path) {
  if (workspace && path !== workspace && !path.startsWith(workspace + sep))
    throw Error("Path outside MCP workspace")
}
async function pathFor(name, write = false) {
  const path = resolve(workspace ?? root, name)
  within(path)
  within(await realpath(write ? dirname(path) : path))
  return path
}
async function source(name) {
  const path = await pathFor(name)
  const info = await stat(path)
  if (!info.isFile() || info.size > 5000000)
    throw Error("Expected a file up to 5 MB")
  return readFile(path, "utf8")
}
async function project(name) {
  if (extname(name) !== ".json") throw Error("Expected a .json project")
  const doc = JSON.parse(await source(name))
  return { ...doc, ...readProject(doc) }
}
async function save(output, data, extension, force = false) {
  if (!output.endsWith(extension))
    throw Error("Expected output ending in " + extension)
  const path = await pathFor(output, true)
  if (force) {
    const temp = path + "." + randomUUID()
    try {
      await writeFile(temp, data, { flag: "wx" })
      await rename(temp, path)
    } finally {
      await rm(temp, { force: true })
    }
  } else await writeFile(path, data, { flag: "wx" })
  return { output: path, bytes: Buffer.byteLength(data) }
}
const saveProject = (output, doc, force) =>
  save(output, JSON.stringify(doc), ".glyphrise.json", force)
async function asset(input, options) {
  const { snapshot } = await project(input)
  const settings = z.object({ ...rendering, format: formats }).parse(options)
  if (settings.time > snapshot.duration) throw Error("Time exceeds duration")
  return settings.format === "react"
    ? reactCode(snapshot, settings.time)
    : render(snapshot, settings)
}
async function open(input) {
  await project(input)
  await openEditor(async (previous) => {
    const info = await stat(await pathFor(input))
    const revision = [info.ino, info.size, info.mtimeMs, info.ctimeMs].join("-")
    return previous === revision
      ? null
      : { revision, doc: await project(input) }
  })
  return {
    message:
      "In the new local tab, dismiss the welcome screen and choose File → Connect agent. Keep this process running.",
  }
}
async function inspect(input) {
  const { project: metadata, snapshot: s } = await project(input)
  return {
    name: metadata.name,
    icons: s.shapes.map((i) => i.iconName),
    finish: s.materialPreset,
    depth: s.extrusionDepth,
    duration: s.duration,
    color: s.shapes[0].color,
    fillMode: s.fillMode,
    brightness: s.keyLightIntensity,
    rotationKeys: s.rotationAxisKeyframes.length,
    moveKeys: s.moveKeyframes.length,
    tracks: s.tracks.filter((t) => t.keyframes.length).map((t) => t.id),
  }
}
async function serve(directory) {
  workspace = await realpath(directory)
  const server = new McpServer({ name: "glyphrise", version: "0.0.1" })
  const file = { input: z.string().describe("Relative .glyphrise.json path") }
  const dest = { output: z.string(), overwrite: z.boolean().default(false) }
  const tool = (name, description, inputSchema, run) =>
    server.registerTool(name, { description, inputSchema }, async (args) => {
      try {
        const value = await run(args)
        return {
          content: [
            Buffer.isBuffer(value)
              ? {
                  type: "image",
                  data: value.toString("base64"),
                  mimeType: "image/png",
                }
              : { type: "text", text: JSON.stringify(value) },
          ],
        }
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text", text: error.message }],
        }
      }
    })
  tool(
    "search_icons",
    "Find bundled icon IDs by keyword",
    { query: z.string().default("") },
    (a) => searchIcons(a.query)
  )
  tool("list_finishes", "List finishes and material settings", {}, listFinishes)
  tool("list_animations", "List motion presets", {}, () => animations)
  tool(
    "create_project",
    "Write an editable .glyphrise.json from an icon or inline SVG",
    { ...dest, recipe },
    (a) => saveProject(a.output, createProject(a.recipe), a.overwrite)
  )
  tool("inspect_project", "Read a scene summary", file, (a) => inspect(a.input))
  tool(
    "update_project",
    "Write a revision. Specified channels replace their existing keys. Use overwrite only for intentional replacement.",
    { ...file, ...dest, changes },
    async (a) =>
      saveProject(
        a.output,
        updateProject(await project(a.input), a.changes),
        a.overwrite
      )
  )
  tool(
    "render_preview",
    "Return a transparent PNG frame in seconds",
    { ...file, size: rendering.size, time: rendering.time },
    (a) => asset(a.input, { ...a, format: "png" })
  )
  tool(
    "export_asset",
    "Write PNG, GLB, React (.tsx), WebM or MP4",
    { ...file, ...dest, ...rendering, format: formats },
    async (a) =>
      save(a.output, await asset(a.input, a), extensions[a.format], a.overwrite)
  )
  tool(
    "open_in_editor",
    "Launch a local editor tab for this file. Requires running dev server and user connection.",
    file,
    (a) => open(a.input)
  )
  await server.connect(new StdioServerTransport())
}
async function main() {
  const strings = [
    "name",
    "color",
    "finish",
    "depth",
    "duration",
    "brightness",
    "motion",
    "intensity",
    "size",
    "fps",
    "format",
    "time",
    "root",
  ]
  const {
    positionals: [command, input, ...extra],
    values: v,
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(strings.map((key) => [key, { type: "string" }])),
      output: { type: "string", short: "o" },
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      force: { type: "boolean" },
    },
  })
  if (!command || v.help || command === "help") return v.json ? { help } : help
  if (extra.length) throw Error("Unexpected arguments")
  if (command === "mcp") return serve(v.root ?? root)
  if (command === "icons") return searchIcons(input)
  if (command === "materials" || command === "finishes") return listFinishes()
  if (command === "animations") return animations
  if (command === "schema") return recipeSchema()
  if (!input) throw Error("Missing input. See --help")
  if (command === "inspect") return inspect(input)
  if (command === "open") return open(input)
  const stem = input.replace(/(\.glyphrise)?\.(svg|json)$/i, "")
  if (command === "create" || command === "update") {
    const opts = {}
    for (const key of ["name", "finish", "color"])
      if (v[key] !== undefined) opts[key] = v[key]
    for (const key of ["duration", "depth", "brightness"])
      if (v[key] !== undefined) opts[key] = Number(v[key])
    if (v.intensity && !v.motion)
      throw Error("Specify --motion with --intensity")
    if (v.motion)
      opts.animation = { preset: v.motion, intensity: Number(v.intensity ?? 1) }
    if (command === "update")
      return saveProject(
        v.output ?? stem + "-edited.glyphrise.json",
        updateProject(await project(input), opts),
        v.force
      )
    const base = input.endsWith(".svg")
      ? { svg: await source(input) }
      : input.endsWith(".json")
        ? JSON.parse(await source(input))
        : { icon: input }
    return saveProject(
      v.output ?? stem + ".glyphrise.json",
      createProject({ ...base, ...opts }),
      v.force
    )
  }
  if (command !== "preview" && command !== "export")
    throw Error("Unknown command. See --help")
  const format = formats.parse(command === "preview" ? "png" : v.format)
  const data = await asset(input, {
    format,
    size: Number(v.size ?? 512),
    time: Number(v.time ?? 0),
    fps: Number(v.fps ?? 30),
  })
  return save(
    v.output ?? stem + extensions[format],
    data,
    extensions[format],
    v.force
  )
}
try {
  const result = await main()
  if (result !== undefined)
    console.log(
      typeof result === "string" ? result : JSON.stringify(result, null, 2)
    )
} catch (error) {
  console.error(JSON.stringify({ error: error.message }))
  process.exitCode = 1
}
