---
name: glyphrise
description: Create, preview, revise and export editable 3D SVG icon animations with the local Glyphrise CLI or MCP tools.
---

Use Glyphrise when the user needs a 3D icon, loop, React Three Fiber component or GLB. Prefer connected Glyphrise tools. For a checkout read public/llms-full.txt and run pnpm agents:build after installing dependencies. Use node dist/cli.mjs --help. Keep user artwork local.

1. Inspect existing projects before editing. Preserve the original and unrelated channels. For a new project search bundled icons or use the user's SVG, then choose a finish from list_finishes.
2. For small icons start with satin or gloss and moderate depth. Inspect glass against the target background. Use a subtle pulse for emphasis, tilt for a readable silhouette, or spin to reveal depth. Combine float and spin through separate updates. Match duration to the intended loop.
3. Render a preview at the start and at peak motion. Check cropping, holes, readability and contrast. Adjust one variable and compare. Avoid edge-on frames as poster images.
4. Return the editable .glyphrise.json and requested assets. Use WebM for transparent motion and PNG for stills. Explain GLB omissions and React dependencies when relevant.
5. For live sessions use open_in_editor and tell the user to connect from the file menu. Write only the selected working copy. Stop updating if they take over.
