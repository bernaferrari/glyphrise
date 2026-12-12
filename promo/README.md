# Glyphrise promo

The 20-second master is `Glyphrise.mp4` (1920 × 1080, 30 fps, stereo). Use `Glyphrise-cover.jpg` as the poster image.

## Rebuild

Run from the repository root with Google Chrome, FFmpeg with libx264, uv and the app's Node dependencies installed. Start `pnpm dev --port 3257` in a separate terminal for the editor capture.

```sh
node promo/render.mjs
node promo/capture.mjs
uv run --with numpy --with scipy promo/music.py
uv run --with numpy --with pillow --with fonttools --with brotli promo/compose.py --preview
uv run --with numpy --with pillow --with fonttools --with brotli promo/compose.py
```

- `scene.jsx` renders transparent artwork through Glyphrise's own WebGL export path. The renderer reuses PNGs in `promo/.cache`. Move the affected PNGs out of that folder before rerendering edited scenes.
- `capture.mjs` scrubs the calendar sample in a fresh browser profile. It records the actual editor for the shot at 6–10 seconds.
- `music.py` synthesizes the stereo score at 120 BPM. No samples or external music files are required.
- `compose.py` handles typography, illustrative controls, camera moves, timing and encoding. Preview mode writes `promo/.cache/proof.jpg`. For caption edits only, rerun the last two commands.
