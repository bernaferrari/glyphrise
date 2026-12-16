import assert from "node:assert/strict"
import { mkdtemp, rm, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
const root = await mkdtemp(join(tmpdir(), "glyphrise-smoke-"))
const client = new Client({ name: "smoke", version: "1" })
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve("dist/cli.mjs"), "mcp", "--root", root],
    })
  )
  const tools = await client.listTools()
  assert.equal(tools.tools.length, 9)
  const call = async (name, args = {}, error = false) => {
    const result = await client.callTool({ name, arguments: args })
    assert.equal(
      !!result.isError,
      error,
      JSON.stringify(result.content).slice(0, 500)
    )
    return result.content[0]
  }
  for (const name of ["list_finishes", "list_animations", "search_icons"])
    assert.ok(JSON.parse((await call(name)).text).length)
  const input = "sample.glyphrise.json"
  const create = {
    output: input,
    recipe: {
      icon: "heart",
      color: "#ff477e",
      finish: "gel",
      animation: { preset: "pulse", duration: 2 },
    },
  }
  await call("create_project", create)
  await call("create_project", create, true)
  await call(
    "create_project",
    { ...create, output: "../escape.glyphrise.json" },
    true
  )
  await call("update_project", {
    input,
    output: input,
    overwrite: true,
    changes: { duration: 3, animation: { preset: "float" } },
  })
  assert.equal(
    JSON.parse((await call("inspect_project", { input })).text).duration,
    3
  )
  assert.equal(
    (await call("render_preview", { input, size: 192 })).type,
    "image"
  )
  await call("export_asset", { input, output: "heart.glb", format: "glb" })
  assert.equal(
    (await readFile(join(root, "heart.glb"))).toString("ascii", 0, 4),
    "glTF"
  )
  console.log("MCP smoke passed")
} finally {
  await client.close()
  await rm(root, { recursive: true, force: true })
}
