<h1 align="center">Glyphrise</h1>

<p align="center">
  Turn SVG icons into 3D animations in your browser. No account required.
</p>

<p align="center">
  <a href="https://glyphrise.vercel.app"><strong>Open Glyphrise →</strong></a>
</p>

[![Open Glyphrise. A gold bell swings, a pink heart pulses, and a blue Wi-Fi symbol spins through a wipe.](docs/glyphrise-motion.webp)](https://glyphrise.vercel.app)

## Give an icon depth

Pick a starter, browse Material Symbols, or choose **Use my SVG**. Drag the
canvas to turn the icon. Adjust **Depth** and **Edge roundness**, then try a
different finish to see how it catches the light.

![One heart in five finishes, from left to right, Satin, Gloss, Holo, Gel, and Pearl](docs/glyphrise-finishes.webp)

## Make it move

Choose **Animate** and try Spin, Tilt, or Pulse. Press **Space** to preview.
Drag the diamonds on the timeline to change the timing, or choose **Add animation**
to animate another property.

![Aurora bloom in the editor with eight glossy blue, violet, and pink petals and keyframes for rotation, depth, and scale](docs/glyphrise-editor.png)

To try the project above, download [Aurora bloom](docs/aurora-bloom.glyphrise.json)
and choose **Open from computer** in the file menu. For a wipe between two
icons, try [Calendar motion](docs/calendar-motion.glyphrise.json).

## Export your work

Choose **Export** to preview the result. For a transparent PNG, leave the
checkerboard selected. To try a solid background, pick one of the thumbnails
or open the color picker for colors from your icon.

![Glyphrise export panel with a preview of Aurora bloom and background choices](docs/glyphrise-export.png)

| Choose       | What you get                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------- |
| **Image**    | A PNG of the current frame, or a sprite sheet of one loop with **Sheet**.                           |
| **Video**    | An MP4 or WebM at 24, 30, or 60 fps. Available formats depend on your browser.                      |
| **3D model** | A GLB with materials, animated transforms, and depth changes. Wipes and custom shaders are omitted. |
| **Code**     | A React Three Fiber component or an Android Filament starter for viewing the GLB.                   |

Projects autosave in this browser. Choose **Download a copy** in the file menu
to back up a project or move it to another device.

## Use Glyphrise with an agent

With Node 22+, pnpm and Chrome installed, run these commands in the checkout.

```sh
pnpm install
pnpm agents:build
pnpm glyphrise create public/heart.recipe.json -o heart.glyphrise.json
pnpm glyphrise preview heart.glyphrise.json --time 1
pnpm glyphrise export heart.glyphrise.json --format react
```

Run `pnpm dev` and visit [/agents](http://localhost:3000/agents) for copyable setup instructions.
See the [CLI, SDK and MCP guide](public/llms-full.txt), [recipe schema](public/schema/glyphrise.json)
and [example](public/heart.recipe.json). To install the [skill](public/skills/glyphrise/SKILL.md),
copy the glyphrise skill folder into your agent's skills directory, for example
`cp -R public/skills/glyphrise ~/.agents/skills/` if the destination is new.

Rebuild with `pnpm agents:build` after editing the source. Run `node agents/smoke.mjs`
to verify the built stdio server with Chrome. The local package lives in
`dist/` and has not been published to npm.
