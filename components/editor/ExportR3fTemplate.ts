import {
  escapeTemplateSvg,
  type ExportCodeTemplateParams,
} from "./ExportCodeTemplateModel"

const safeJson = (value: unknown) =>
  JSON.stringify(value, null, 2).replace(/</g, "\\u003c")

export const generateR3fCode = ({
  duration,
  shapes,
  tracks,
  rotationOffset,
  rotationAxisKeyframes,
  objectScale,
  objectScaleAxes,
  moveOffset,
  moveKeyframes,
  fillKeyframes,
  materialSettings,
  materialKeyframes,
  materialPreset,
  colorA,
  colorB,
  roughness,
  metalness,
  reflectance,
  clearcoat,
  clearcoatRoughness,
  transmission,
  thickness,
  emissiveIntensity,
  extrusionDepth,
  bevelEnabled,
  bevelThickness,
  bevelSize,
  bevelSegments,
  layerSpacing,
  ambientIntensity,
  keyLightIntensity,
  keyLightPosition,
  keyLightPositionKeyframes,
  rimLightIntensity,
  svgPathA,
  svgPathB,
}: ExportCodeTemplateParams) => {
  const exportShapes =
    shapes.length > 0
      ? shapes.map((shape) => ({
          id: shape.id,
          time: shape.time,
          name: shape.iconName ?? shape.iconId,
          svgContent: shape.svgContent,
          easing: shape.easing,
          transitionType: shape.transitionType,
          wipeDirection: shape.wipeDirection,
          transitionStart: shape.transitionStart ?? 0.25,
          transitionEnd: shape.transitionEnd ?? 0.75,
          color: shape.color,
          colorSecondary: shape.colorSecondary,
          fillGradientType: shape.fillGradientType,
          fillStops: shape.fillStops,
          pathOverrides: shape.pathOverrides,
        }))
      : [
          {
            id: "shape-a",
            time: 0,
            name: "Shape A",
            svgContent: escapeTemplateSvg(svgPathA),
            easing: "ease-in-out",
            transitionType: "fade",
            wipeDirection: { x: 0, y: 0 },
            transitionStart: 0.25,
            transitionEnd: 0.75,
            color: colorA,
            colorSecondary: colorB,
          },
          {
            id: "shape-b",
            time: duration,
            name: "Shape B",
            svgContent: escapeTemplateSvg(svgPathB),
            easing: "ease-in-out",
            transitionType: "fade",
            wipeDirection: { x: 0, y: 0 },
            transitionStart: 0.25,
            transitionEnd: 0.75,
            color: colorB,
            colorSecondary: colorA,
          },
        ]

  const animation = {
    duration,
    tracks,
    extrusionDepth,
    rotationOffset,
    rotationAxisKeyframes,
    objectScale,
    objectScaleAxes,
    moveOffset,
    moveKeyframes,
    keyLightIntensity,
    keyLightPosition,
    keyLightPositionKeyframes,
  }

  const baseFill = { color: colorA, colorSecondary: colorB }
  const baseMaterial = {
    ...materialSettings,
    roughness,
    metalness,
    reflectance,
    clearcoat,
    clearcoatRoughness,
    transmission,
    thickness,
    emissiveIntensity,
  }

  return `'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Center } from '@react-three/drei';
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

type EasingType = 'linear' | 'ease-in-out' | 'flow' | 'spring' | 'bounce' | 'hold' | \`cubic-bezier(\${string})\`;
type Vec3 = { x: number; y: number; z: number };
type ScalarKeyframe = { id: string; time: number; value: number; easing: EasingType };
type VectorKeyframe = { id: string; time: number; value: Vec3; easing: EasingType };
type TimelineTrack = { id: string; defaultValue: number; keyframes: ScalarKeyframe[] };
type FillKeyframe = {
  id: string;
  time: number;
  stops: Array<{ color: string; position: number }>;
  gradientType?: string;
  easing: EasingType;
};
type ShapeStop = {
  id: string;
  time: number;
  name?: string;
  svgContent: string;
  easing: EasingType;
  transitionType: 'cut' | 'fade' | 'wipe';
  wipeDirection: { x: number; y: number };
  transitionStart?: number;
  transitionEnd?: number;
  color: string;
  colorSecondary: string;
  fillGradientType?: string;
  fillStops?: Array<{ color: string; position: number }>;
  pathOverrides?: Array<{
    id: string;
    visible: boolean;
    color: string;
    depthMultiplier: number;
    scale?: Vec3;
  }>;
};
type MaterialSettings = {
  roughness: number;
  metalness: number;
  reflectance: number;
  clearcoat: number;
  clearcoatRoughness: number;
  transmission: number;
  thickness: number;
  emissiveIntensity: number;
};
type MaterialKeyframe = {
  id: string;
  time: number;
  value: MaterialSettings;
  easing: EasingType;
};
type MotionState = {
  time: number;
  fromId: string;
  toId: string;
  progress: number;
  extrusionDepth: number;
  rotation: Vec3;
  move: Vec3;
  scale: number;
  scaleAxes: Vec3;
  keyLightIntensity: number;
  keyLightPosition: Vec3;
  transitionType: 'cut' | 'fade' | 'wipe';
  wipeDirection: { x: number; y: number };
  fill: { color: string; colorSecondary: string };
  material: MaterialSettings;
};

const SHAPES: ShapeStop[] = ${safeJson(exportShapes)};
const BASE_FILL = ${safeJson(baseFill)};
const FILL_KEYFRAMES: FillKeyframe[] = ${safeJson(fillKeyframes)};
const BASE_MATERIAL: MaterialSettings = ${safeJson(baseMaterial)};
const MATERIAL_KEYFRAMES: MaterialKeyframe[] = ${safeJson(materialKeyframes)};
const ANIMATION: {
  duration: number;
  tracks: TimelineTrack[];
  extrusionDepth: number;
  rotationOffset: Vec3;
  rotationAxisKeyframes: VectorKeyframe[];
  objectScale: number;
  objectScaleAxes?: Vec3;
  moveOffset: Vec3;
  moveKeyframes: VectorKeyframe[];
  keyLightIntensity: number;
  keyLightPosition: Vec3;
  keyLightPositionKeyframes: VectorKeyframe[];
} = ${safeJson(animation)};
const ICON_VIEWBOX_SIZE = 24;
const MODEL_SCALE = 0.12;
const WIPE_SEAM_OVERLAP = 0.02;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

const extractSvgInner = (svgContent: string) =>
  svgContent
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\\/svg>\\s*$/i, '')
    .trim();

const normalizeSvgToIconViewBox = (svgContent: string) => {
  const viewBoxMatch = svgContent.match(/viewBox=["']([^"']+)["']/i);
  if (!viewBoxMatch) return svgContent;

  const [minX, minY, width, height] = viewBoxMatch[1]
    .trim()
    .split(/[\\s,]+/)
    .map(Number);
  if (
    ![minX, minY, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    return svgContent;
  }

  if (minX === 0 && minY === 0 && width === ICON_VIEWBOX_SIZE && height === ICON_VIEWBOX_SIZE) {
    return svgContent;
  }

  const scaleX = ICON_VIEWBOX_SIZE / width;
  const scaleY = ICON_VIEWBOX_SIZE / height;
  const translateX = -minX * scaleX;
  const translateY = -minY * scaleY;

  return \`<svg viewBox="0 0 \${ICON_VIEWBOX_SIZE} \${ICON_VIEWBOX_SIZE}"><g transform="matrix(\${scaleX} 0 0 \${scaleY} \${translateX} \${translateY})">\${extractSvgInner(svgContent)}</g></svg>\`;
};

const applyEasing = (easing: EasingType, t: number) => {
  if (easing === 'ease-in-out') return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
  if (easing === 'flow') return t - 0.35 * Math.sin(t * Math.PI * 2) / (Math.PI * 2);
  if (easing === 'spring') {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }
  if (easing === 'hold') return t >= 1 ? 1 : 0;
  if (easing === 'bounce') {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  }
  const bezier = /^cubic-bezier\\(([^)]*)\\)$/.exec(easing);
  if (bezier) {
    const [x1, y1, x2, y2] = bezier[1].split(',').map(Number);
    const at = (a: number, b: number, s: number) =>
      3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    let low = 0;
    let high = 1;
    let s = t;
    for (let index = 0; index < 24; index++) {
      s = (low + high) / 2;
      if (at(x1, x2, s) < t) low = s;
      else high = s;
    }
    return at(y1, y2, s);
  }
  return t;
};

const keyframePair = <T extends { time: number }>(time: number, keyframes: T[]) => {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (sorted.length === 0) return null;
  if (time <= sorted[0].time) return { previous: sorted[0], next: sorted[0], progress: 0 };
  if (time >= sorted[sorted.length - 1].time) {
    const last = sorted[sorted.length - 1];
    return { previous: last, next: last, progress: 1 };
  }
  for (let index = 0; index < sorted.length - 1; index++) {
    const previous = sorted[index];
    const next = sorted[index + 1];
    if (time >= previous.time && time <= next.time) {
      return {
        previous,
        next,
        progress: (time - previous.time) / Math.max(1e-6, next.time - previous.time),
      };
    }
  }
  const last = sorted[sorted.length - 1];
  return { previous: last, next: last, progress: 1 };
};

const interpolateTrack = (time: number, trackId: string, fallback: number) => {
  const track = ANIMATION.tracks.find((candidate) => candidate.id === trackId);
  const keyframes = track?.keyframes ?? [];
  const pair = keyframePair(time, keyframes);
  if (!pair) return track?.defaultValue ?? fallback;
  if (pair.previous === pair.next) return pair.previous.value;
  const eased = applyEasing(pair.previous.easing, pair.progress);
  return pair.previous.value + (pair.next.value - pair.previous.value) * eased;
};

const interpolateVector = (time: number, fallback: Vec3, keyframes: VectorKeyframe[]) => {
  const pair = keyframePair(time, keyframes);
  if (!pair) return fallback;
  if (pair.previous === pair.next) return pair.previous.value;
  const eased = applyEasing(pair.previous.easing, pair.progress);
  return {
    x: pair.previous.value.x + (pair.next.value.x - pair.previous.value.x) * eased,
    y: pair.previous.value.y + (pair.next.value.y - pair.previous.value.y) * eased,
    z: pair.previous.value.z + (pair.next.value.z - pair.previous.value.z) * eased,
  };
};

const parseHexColor = (value: string) => {
  const hex = value.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
};

const toHexColor = ({ r, g, b }: { r: number; g: number; b: number }) => {
  const channel = (next: number) =>
    Math.max(0, Math.min(255, Math.round(next))).toString(16).padStart(2, '0');
  return \`#\${channel(r)}\${channel(g)}\${channel(b)}\`;
};

const interpolateColor = (a: string, b: string, t: number) => {
  const from = parseHexColor(a);
  const to = parseHexColor(b);
  if (!from || !to) return a;
  return toHexColor({
    r: from.r + (to.r - from.r) * t,
    g: from.g + (to.g - from.g) * t,
    b: from.b + (to.b - from.b) * t,
  });
};

const interpolateFill = (time: number) => {
  const keyframes = [...FILL_KEYFRAMES].sort((a, b) => a.time - b.time);
  const pair = keyframePair(time, keyframes);
  if (!pair) return BASE_FILL;
  const colorAt = (keyframe: any, index: number, fallback: string) =>
    keyframe?.stops?.[index]?.color ?? keyframe?.stops?.[0]?.color ?? fallback;
  if (pair.previous === pair.next) {
    return {
      color: colorAt(pair.previous, 0, BASE_FILL.color),
      colorSecondary: colorAt(pair.previous, 1, BASE_FILL.colorSecondary),
    };
  }
  const eased = applyEasing(pair.previous.easing, pair.progress);
  return {
    color: interpolateColor(
      colorAt(pair.previous, 0, BASE_FILL.color),
      colorAt(pair.next, 0, BASE_FILL.color),
      eased
    ),
    colorSecondary: interpolateColor(
      colorAt(pair.previous, 1, BASE_FILL.colorSecondary),
      colorAt(pair.next, 1, BASE_FILL.colorSecondary),
      eased
    ),
  };
};

const interpolateMaterial = (time: number) => {
  const pair = keyframePair(time, MATERIAL_KEYFRAMES);
  if (!pair) return BASE_MATERIAL;
  if (pair.previous === pair.next) return pair.previous.value;
  const eased = applyEasing(pair.previous.easing, pair.progress);
  return Object.keys(BASE_MATERIAL).reduce((settings, key) => {
    const materialKey = key as keyof MaterialSettings;
    settings[materialKey] =
      pair.previous.value[materialKey] +
      (pair.next.value[materialKey] - pair.previous.value[materialKey]) * eased;
    return settings;
  }, { ...BASE_MATERIAL });
};

const deriveShapePair = (time: number) => {
  const sorted = [...SHAPES].sort((a, b) => a.time - b.time);
  if (sorted.length === 0) return { fromId: '', toId: '', progress: 0, transitionType: 'cut' as const, wipeDirection: { x: 0, y: 0 } };
  if (sorted.length === 1) return { fromId: sorted[0].id, toId: sorted[0].id, progress: 0, transitionType: sorted[0].transitionType, wipeDirection: sorted[0].wipeDirection };
  if (time <= sorted[0].time) return { fromId: sorted[0].id, toId: sorted[1].id, progress: 0, transitionType: sorted[0].transitionType, wipeDirection: sorted[0].wipeDirection };
  if (time >= sorted[sorted.length - 1].time) {
    return {
      fromId: sorted[sorted.length - 2].id,
      toId: sorted[sorted.length - 1].id,
      progress: 1,
      transitionType: sorted[sorted.length - 2].transitionType,
      wipeDirection: sorted[sorted.length - 2].wipeDirection,
    };
  }

  let index = 0;
  while (
    index < sorted.length - 1 &&
    !(time >= sorted[index].time && time <= sorted[index + 1].time)
  ) {
    index++;
  }

  const from = sorted[index];
  const to = sorted[index + 1];
  const gap = Math.max(1e-6, to.time - from.time);
  const gapProgress = (time - from.time) / gap;
  const start = from.transitionStart ?? 0.25;
  const end = from.transitionEnd ?? 0.75;
  const windowProgress =
    gapProgress <= start ? 0 : gapProgress >= end ? 1 : (gapProgress - start) / Math.max(1e-6, end - start);
  const progress =
    from.transitionType === 'cut'
      ? gapProgress < start ? 0 : 1
      : clamp01(applyEasing(from.easing, windowProgress));
  return { fromId: from.id, toId: to.id, progress, transitionType: from.transitionType, wipeDirection: from.wipeDirection };
};

const evaluateMotion = (time: number): MotionState => {
  const shapePair = deriveShapePair(time);
  const fromShape = SHAPES.find((shape) => shape.id === shapePair.fromId);
  const toShape = SHAPES.find((shape) => shape.id === shapePair.toId);
  const timelineFill = interpolateFill(time);
  return {
    time,
    ...shapePair,
    extrusionDepth: interpolateTrack(time, 'extrusion', ANIMATION.extrusionDepth),
    rotation: interpolateVector(time, ANIMATION.rotationOffset, ANIMATION.rotationAxisKeyframes),
    move: interpolateVector(time, ANIMATION.moveOffset, ANIMATION.moveKeyframes),
    scale: interpolateTrack(time, 'scale', ANIMATION.objectScale),
    scaleAxes: ANIMATION.objectScaleAxes ?? { x: 1, y: 1, z: 1 },
    keyLightIntensity: interpolateTrack(time, 'lighting', ANIMATION.keyLightIntensity),
    keyLightPosition: interpolateVector(
      time,
      ANIMATION.keyLightPosition,
      ANIMATION.keyLightPositionKeyframes
    ),
    fill: {
      color: fromShape?.fillStops?.[0]?.color ?? fromShape?.color ?? timelineFill.color,
      colorSecondary: toShape?.fillStops?.[0]?.color ?? toShape?.color ?? timelineFill.colorSecondary,
    },
    material: interpolateMaterial(time),
  };
};

export default function App() {
  return (
    <div style={{ width: '100vw', height: '100vh', background: '#0e0b16' }}>
      <Canvas
        camera={{ position: [0, 0, 15], fov: 40 }}
        shadows
        gl={{ localClippingEnabled: true }}
      >
        <AnimatedScene />
      </Canvas>
    </div>
  );
}

function AnimatedScene() {
  const keyLightRef = useRef<THREE.DirectionalLight>(null);

  return (
    <>
      <ambientLight intensity={${ambientIntensity}} />
      <directionalLight
        ref={keyLightRef}
        position={[ANIMATION.keyLightPosition.x, ANIMATION.keyLightPosition.y, ANIMATION.keyLightPosition.z]}
        intensity={ANIMATION.keyLightIntensity}
        castShadow
      />
      <directionalLight position={[-6, -3, 3]} intensity={${rimLightIntensity}} />
      <Center>
        <ExtrudedIcon keyLightRef={keyLightRef} />
      </Center>
    </>
  );
}

type BuiltGeometry = { geometry: THREE.ExtrudeGeometry; color?: string };
type MaterialPair = {
  from: THREE.MeshPhysicalMaterial;
  to: THREE.MeshPhysicalMaterial;
  color?: string;
};

function buildGeometries(shapeStop: ShapeStop): BuiltGeometry[] {
  const loader = new SVGLoader();
  const parsed = loader.parse(normalizeSvgToIconViewBox(shapeStop.svgContent));
  return parsed.paths.flatMap((path, pathIndex) => {
    const shapes = SVGLoader.createShapes(path);
    return shapes.flatMap((shape, shapeIndex) => {
      const override = shapeStop.pathOverrides?.find(
        (candidate) => candidate.id === \`\${pathIndex}:\${shapeIndex}\`
      );
      if (override?.visible === false) return [];
      const geometry = new THREE.ExtrudeGeometry(shape, {
          depth: ${extrusionDepth} * Math.max(0.02, override?.depthMultiplier ?? 1) + pathIndex * ${layerSpacing} * 0.1,
          bevelEnabled: ${bevelEnabled},
          bevelThickness: ${bevelThickness},
          bevelSize: ${bevelSize},
          bevelSegments: ${bevelSegments},
          curveSegments: 16,
      });
      geometry.translate(-ICON_VIEWBOX_SIZE / 2, -ICON_VIEWBOX_SIZE / 2, 0);
      if (override?.scale) {
        geometry.scale(override.scale.x, override.scale.y, override.scale.z);
      }
      return [{
        geometry,
        color: override?.color ?? '#' + path.color.getHexString(),
      }];
    });
  });
}

const updateMaterial = (
  material: THREE.MeshPhysicalMaterial,
  color: string,
  settings: MaterialSettings,
  opacity: number
) => {
  material.color.set(color);
  material.roughness = settings.roughness;
  material.metalness = settings.metalness;
  material.reflectivity = settings.reflectance;
  material.envMapIntensity = settings.reflectance;
  material.clearcoat = settings.clearcoat;
  material.clearcoatRoughness = settings.clearcoatRoughness;
  material.transmission = settings.transmission;
  material.thickness = settings.thickness;
  material.emissive.set(settings.emissiveIntensity > 0 ? color : '#000000');
  material.emissiveIntensity = settings.emissiveIntensity;
  material.opacity = opacity;
  material.depthWrite = opacity >= 0.999;
};

const createMaterial = (color: string, opacity: number) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: BASE_MATERIAL.roughness,
    metalness: BASE_MATERIAL.metalness,
    reflectivity: BASE_MATERIAL.reflectance,
    envMapIntensity: BASE_MATERIAL.reflectance,
    clearcoat: BASE_MATERIAL.clearcoat,
    clearcoatRoughness: BASE_MATERIAL.clearcoatRoughness,
    transmission: BASE_MATERIAL.transmission,
    thickness: BASE_MATERIAL.thickness,
    transparent: true,
    opacity,
  });

function ExtrudedIcon({
  keyLightRef,
}: {
  keyLightRef: React.RefObject<THREE.DirectionalLight | null>;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const fromGroupsRef = useRef(new Map<string, THREE.Group>());
  const toGroupsRef = useRef(new Map<string, THREE.Group>());
  const clipPlaneA = useMemo(() => new THREE.Plane(), []);
  const clipPlaneB = useMemo(() => new THREE.Plane(), []);
  const geometryByShape = useMemo(() => {
    const map = new Map<string, BuiltGeometry[]>();
    for (const shape of SHAPES) {
      map.set(shape.id, buildGeometries(shape));
    }
    return map;
  }, []);
  const materialsByShape = useMemo(() => {
    const map = new Map<string, MaterialPair[]>();
    geometryByShape.forEach((geometries, shapeId) => {
      map.set(
        shapeId,
        geometries.map(({ color }) => ({
          from: createMaterial(color ?? BASE_FILL.color, 1),
          to: createMaterial(color ?? BASE_FILL.colorSecondary, 0),
          color,
        }))
      );
    });
    return map;
  }, [geometryByShape]);

  useEffect(() => {
    return () => {
      geometryByShape.forEach((geometries) => {
        geometries.forEach(({ geometry }) => geometry.dispose());
      });
      materialsByShape.forEach((pairs) => {
        pairs.forEach(({ from, to }) => {
          from.dispose();
          to.dispose();
        });
      });
    };
  }, [geometryByShape, materialsByShape]);

  useFrame(({ clock }) => {
    const duration = Math.max(0.001, ANIMATION.duration);
    const motion = evaluateMotion(clock.elapsedTime % duration);
    const root = rootRef.current;
    if (!root) return;

    root.position.set(motion.move.x * 0.02, motion.move.y * 0.02, motion.move.z * 0.02);
    root.rotation.set(
      THREE.MathUtils.degToRad(motion.rotation.x),
      THREE.MathUtils.degToRad(motion.rotation.y),
      THREE.MathUtils.degToRad(motion.rotation.z)
    );
    const scale = Math.max(0.05, motion.scale);
    const depthScale =
      Math.max(0.001, motion.extrusionDepth) /
      Math.max(0.001, ANIMATION.extrusionDepth);
    root.scale.set(
      MODEL_SCALE * scale * motion.scaleAxes.x,
      -MODEL_SCALE * scale * motion.scaleAxes.y,
      MODEL_SCALE * scale * motion.scaleAxes.z * depthScale
    );

    fromGroupsRef.current.forEach((group) => {
      group.visible = false;
    });
    toGroupsRef.current.forEach((group) => {
      group.visible = false;
    });
    const fromGroup = fromGroupsRef.current.get(motion.fromId);
    const toGroup = toGroupsRef.current.get(motion.toId);
    if (fromGroup) fromGroup.visible = motion.progress < 1 || motion.fromId === motion.toId;
    if (toGroup) toGroup.visible = motion.fromId !== motion.toId && motion.progress > 0;

    const wipeIsActive =
      motion.transitionType === 'wipe' &&
      motion.progress > 0 &&
      motion.progress < 1 &&
      (motion.wipeDirection.x !== 0 || motion.wipeDirection.y !== 0);
    let clippingStateChanged = false;
    if (wipeIsActive) {
      root.updateMatrixWorld(true);
      const direction = new THREE.Vector3(
        motion.wipeDirection.x,
        -motion.wipeDirection.y,
        0
      ).normalize();
      const span = ICON_VIEWBOX_SIZE;
      const offset = -span / 2 + motion.progress * span;
      clipPlaneA.set(direction, -offset).applyMatrix4(root.matrixWorld);
      clipPlaneB
        .set(direction.clone().negate(), offset + WIPE_SEAM_OVERLAP)
        .applyMatrix4(root.matrixWorld);
    }
    materialsByShape.forEach((pairs) => {
      pairs.forEach(({ from, to, color }) => {
        if (Boolean(from.clippingPlanes?.length) !== wipeIsActive) {
          clippingStateChanged = true;
        }
        from.clippingPlanes = wipeIsActive ? [clipPlaneA] : null;
        to.clippingPlanes = wipeIsActive ? [clipPlaneB] : null;
        updateMaterial(
          from,
          color ?? motion.fill.color,
          motion.material,
          wipeIsActive ? 1 : 1 - motion.progress
        );
        updateMaterial(
          to,
          color ?? motion.fill.colorSecondary,
          motion.material,
          wipeIsActive ? 1 : motion.progress
        );
        if (clippingStateChanged) {
          from.needsUpdate = true;
          to.needsUpdate = true;
        }
      });
    });
    if (keyLightRef.current) {
      keyLightRef.current.intensity = motion.keyLightIntensity;
      keyLightRef.current.position.set(
        motion.keyLightPosition.x,
        motion.keyLightPosition.y,
        motion.keyLightPosition.z
      );
    }
  });

  return (
    <group ref={rootRef} dispose={null}>
      {SHAPES.map((shape, shapeIndex) => (
        <group
          key={\`from-\${shape.id}\`}
          ref={(group) => {
            if (group) fromGroupsRef.current.set(shape.id, group);
            else fromGroupsRef.current.delete(shape.id);
          }}
          visible={shapeIndex === 0}
        >
          {(geometryByShape.get(shape.id) ?? []).map(({ geometry }, index) => (
            <mesh
              key={index}
              geometry={geometry}
              material={materialsByShape.get(shape.id)?.[index]?.from}
              castShadow
              receiveShadow
            />
          ))}
        </group>
      ))}
      {SHAPES.map((shape) => (
        <group
          key={\`to-\${shape.id}\`}
          ref={(group) => {
            if (group) toGroupsRef.current.set(shape.id, group);
            else toGroupsRef.current.delete(shape.id);
          }}
          visible={false}
        >
          {(geometryByShape.get(shape.id) ?? []).map(({ geometry }, index) => (
            <mesh
              key={index}
              geometry={geometry}
              material={materialsByShape.get(shape.id)?.[index]?.to}
              castShadow
              receiveShadow
            />
          ))}
        </group>
      ))}
    </group>
  );
}

// Material tuning based on: ${materialPreset}
`
}
