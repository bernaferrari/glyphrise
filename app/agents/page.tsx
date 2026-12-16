"use client"
import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, Copy, Check } from "lucide-react"
import { Button } from "@/components/ui/button"

function Snippet({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState("Copy")
  return (
    <div className="my-4 overflow-hidden rounded-xl border bg-popover text-popover-foreground">
      <div className="flex items-center justify-between border-b px-4 py-2 text-xs font-medium text-muted-foreground">
        {label}
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              setStatus("Copied")
            } catch {
              setStatus("Select text to copy")
            }
            setTimeout(() => setStatus("Copy"), 2200)
          }}
        >
          {status === "Copied" ? <Check /> : <Copy />}
          <span aria-live="polite">{status}</span>
        </Button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-sm leading-7">
        <code>{text}</code>
      </pre>
    </div>
  )
}
export default function AgentsPage() {
  return (
    <main className="h-dvh overflow-y-auto bg-background text-foreground">
      <article className="mx-auto max-w-3xl px-6 py-10 sm:py-16">
        <Link
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          href="/"
        >
          <ArrowLeft className="size-4" />
          Open Glyphrise
        </Link>
        <header className="flex items-center justify-between gap-6 py-12">
          <div>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Glyphrise for AI agents
            </h1>
            <p className="mt-5 text-lg leading-7 text-muted-foreground">
              Turn an SVG into a 3D animation, check the result frame by frame,
              and keep an editable project.
            </p>
          </div>
          <video
            className="hidden size-36 rounded-3xl sm:block"
            src="/starter-previews/heart.mp4"
            poster="/starter-previews/heart.png"
            muted
            playsInline
            controls
            aria-label="Pulsing heart starter"
          />
        </header>
        <h2 className="text-xl font-semibold">Try the CLI</h2>
        <p className="mt-2 text-muted-foreground">
          From a{" "}
          <a
            className="underline"
            href="https://github.com/bernaferrari/glyphrise"
          >
            local checkout
          </a>
          , use Node 22+, pnpm and Chrome. Video export also needs FFmpeg.
        </p>
        <Snippet
          label="Terminal"
          text={`pnpm install
pnpm agents:build
pnpm glyphrise create public/heart.recipe.json -o heart.glyphrise.json
pnpm glyphrise preview heart.glyphrise.json --time 1
pnpm glyphrise export heart.glyphrise.json --format react`}
        />
        <p className="text-sm text-muted-foreground">
          Open the .glyphrise.json file from the editor’s file menu. Change the
          finish or timing and export again.
        </p>
        <h2 className="mt-10 text-xl font-semibold">Connect an MCP client</h2>
        <p className="mt-2 text-muted-foreground">
          Replace both paths with absolute paths. Use an existing artwork folder
          for projects and exports.
        </p>
        <Snippet
          label="MCP configuration"
          text={JSON.stringify(
            {
              mcpServers: {
                glyphrise: {
                  command: "node",
                  args: [
                    "/path/to/glyphrise/dist/cli.mjs",
                    "mcp",
                    "--root",
                    "/path/to/artwork",
                  ],
                },
              },
            },
            null,
            2
          )}
        />
        <Snippet
          label="Try this prompt"
          text={`Make a violet pearl bell that tilts gently over three seconds.
Show me the first frame and the peak tilt, then export
a transparent WebM and keep the editable project.`}
        />
        <h2 className="mt-10 text-xl font-semibold">Watch edits live</h2>
        <p className="mt-2 leading-7 text-muted-foreground">
          Run <code>pnpm dev</code> locally and ask your agent to open the
          project with <code>open_in_editor</code>. In the new tab choose File →
          Connect agent. Updates to the source file appear in a separate copy.
          Editing or undoing disconnects it. Download your changes before
          closing the tab.
        </p>
        <nav className="mt-10 flex flex-wrap gap-5 border-t pt-6 text-sm font-medium">
          {Object.entries({
            "Full guide": "/llms-full.txt",
            "Agent skill": "/skills/glyphrise/SKILL.md",
            "Recipe example": "/heart.recipe.json",
            "JSON Schema": "/schema/glyphrise.json",
          }).map(([label, href]) => (
            <a key={href} className="underline underline-offset-4" href={href}>
              {label}
            </a>
          ))}
        </nav>
      </article>
    </main>
  )
}
