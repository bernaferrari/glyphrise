import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { describe, expect, it } from "vitest"
import type { ExportSceneSnapshot } from "./ExportSceneSnapshot"
import { generateR3fCode } from "./ExportR3fTemplate"

const scene: ExportSceneSnapshot = {
  duration: 5,
  materialPreset: "chrome",
  colorA: "#ffffff",
  colorB: "#000000",
  fillKeyframes: [],
  materialSettings: {
    roughness: 0.2,
    metalness: 0.5,
    reflectance: 0.8,
    clearcoat: 0.4,
    clearcoatRoughness: 0.1,
    transmission: 0,
    thickness: 0.4,
    emissiveIntensity: 0,
  },
  materialKeyframes: [],
  roughness: 0.2,
  metalness: 0.5,
  reflectance: 0.8,
  clearcoat: 0.4,
  clearcoatRoughness: 0.1,
  transmission: 0,
  thickness: 0.4,
  emissiveIntensity: 0,
  extrusionDepth: 10,
  bevelEnabled: true,
  bevelThickness: 0.12,
  bevelSize: 0.06,
  bevelSegments: 4,
  layerSpacing: 0.16,
  ambientIntensity: 0.5,
  keyLightIntensity: 1,
  rimLightIntensity: 0.4,
  svgPathA: `<svg><path d="M0 0h1v1z"/></svg>`,
  svgPathB: `<svg><path d="M0 0h2v2z"/></svg>`,
  shapes: [],
  tracks: [],
  rotationOffset: { x: 0, y: 0, z: 0 },
  rotationAxisKeyframes: [],
  objectScale: 1,
  objectScaleAxes: { x: 1, y: 1, z: 1 },
  moveOffset: { x: 0, y: 0, z: 0 },
  moveKeyframes: [],
  keyLightPosition: { x: 5, y: 5, z: 4 },
  keyLightPositionKeyframes: [],
}

const babelParser = createRequire(import.meta.url)(
  "next/dist/compiled/babel/parser"
) as {
  parse: (
    code: string,
    options: { sourceType: string; plugins: string[] }
  ) => unknown
}

describe("ExportR3fTemplate", () => {
  it("generates a state-free animation loop with disposable Three resources", () => {
    const code = generateR3fCode(scene)

    expect(code).toContain("useFrame(({ clock }) =>")
    expect(code).toContain("root.position.set(")
    expect(code).toContain("from.dispose()")
    expect(code).toContain("to.dispose()")
    expect(code).toContain("geometry.dispose()")
    expect(code).not.toContain("useState")
    expect(code).not.toContain("setMotion")
    expect(code).not.toContain("[motion]")
  })

  it("emits syntactically valid TSX", () => {
    expect(() =>
      babelParser.parse(generateR3fCode(scene), {
        sourceType: "module",
        plugins: ["typescript", "jsx"],
      })
    ).not.toThrow()
  })

  it("emits TypeScript that compiles cleanly without syntax or semantic errors", () => {
    const workDir = mkdtempSync(join(tmpdir(), "glyphrise-r3f-"))
    try {
      const repoRoot = resolve(process.cwd())
      writeFileSync(
        join(workDir, "GlyphriseExport.tsx"),
        generateR3fCode(scene)
      )
      writeFileSync(
        join(workDir, "r3f-modules.d.ts"),
        `
          declare module '@react-three/fiber' {
            import type { ReactNode } from 'react';
            export function Canvas(props: Record<string, unknown> & { children?: ReactNode }): ReactNode;
            export function useFrame(callback: (state: { clock: { elapsedTime: number } }) => void): void;
          }
          declare module '@react-three/drei' {
            import type { ReactNode } from 'react';
            export function Center(props: { children?: ReactNode }): ReactNode;
          }
        `
      )
      writeFileSync(
        join(workDir, "r3f-jsx.d.ts"),
        `
          import type * as THREE from 'three';
          import type { Key, ReactNode, Ref } from 'react';
          declare module 'react' {
            namespace JSX {
              interface IntrinsicElements {
                ambientLight: { key?: Key; intensity?: number };
                directionalLight: {
                  key?: Key;
                  ref?: Ref<THREE.DirectionalLight>;
                  position?: [number, number, number];
                  intensity?: number;
                  castShadow?: boolean;
                };
                group: {
                  key?: Key;
                  ref?: Ref<THREE.Group>;
                  dispose?: null;
                  visible?: boolean;
                  children?: ReactNode;
                };
                mesh: {
                  key?: Key;
                  geometry?: THREE.BufferGeometry;
                  material?: THREE.Material;
                  castShadow?: boolean;
                  receiveShadow?: boolean;
                };
              }
            }
          }
        `
      )
      writeFileSync(
        join(workDir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            jsx: "react-jsx",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            typeRoots: [join(repoRoot, "node_modules/@types")],
            paths: {
              react: [join(repoRoot, "node_modules/@types/react/index.d.ts")],
              "react/jsx-runtime": [
                join(repoRoot, "node_modules/@types/react/jsx-runtime.d.ts"),
              ],
              three: [join(repoRoot, "node_modules/@types/three/index.d.ts")],
              "three/examples/jsm/loaders/SVGLoader.js": [
                join(
                  repoRoot,
                  "node_modules/@types/three/examples/jsm/loaders/SVGLoader.d.ts"
                ),
              ],
            },
          },
          include: ["GlyphriseExport.tsx", "r3f-modules.d.ts", "r3f-jsx.d.ts"],
        })
      )
      const tscBin = join(repoRoot, "node_modules/.bin/tsc")
      try {
        execFileSync(tscBin, ["-p", join(workDir, "tsconfig.json")], {
          stdio: "pipe",
          encoding: "utf8",
        })
      } catch (error) {
        const stderr =
          error && typeof error === "object" && "stdout" in error
            ? String((error as { stdout?: unknown }).stdout)
            : String(error)
        throw new Error(`Generated R3F TSX failed typecheck:\n${stderr}`)
      }
    } finally {
      rmSync(workDir, { recursive: true, force: true })
    }
  }, 30_000)

  it("carries authored wipes, path overrides, and animated light position into the starter", () => {
    const code = generateR3fCode({
      ...scene,
      shapes: [
        {
          id: "shape-a",
          time: 0,
          iconId: "heart",
          iconName: "Heart",
          svgContent: scene.svgPathA,
          color: "#ff0000",
          colorSecondary: "#00ff00",
          fillStops: [
            { id: "stop-1", color: "#ff0000", position: 0 },
            { id: "stop-2", color: "#00ff00", position: 1 },
          ],
          pathOverrides: [
            {
              id: "0:0",
              visible: true,
              color: "#123456",
              depthMultiplier: 1.5,
              scale: { x: 0.9, y: 1.1, z: 1 },
            },
          ],
          easing: "ease-in-out",
          transitionType: "wipe",
          wipeDirection: { x: 0.707, y: -0.707 },
        },
      ],
      keyLightPositionKeyframes: [
        {
          id: "light-1",
          time: 1,
          value: { x: 2, y: 3, z: 4 },
          easing: "ease-in-out",
        },
      ],
    })

    expect(code).toContain('"transitionType": "wipe"')
    expect(code).toContain('"pathOverrides"')
    expect(code).toContain(
      "from.clippingPlanes = wipeIsActive ? [clipPlaneA] : null"
    )
    expect(code).toContain("color ?? motion.fill.color")
    expect(code).toContain("materialsByShape.get(shape.id)?.[index]?.from")
    expect(code).toContain("ANIMATION.keyLightPositionKeyframes")
  })
})
