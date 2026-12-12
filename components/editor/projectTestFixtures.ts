import type { EditorSnapshot } from "./EditorModel"

export const validSnapshot = (fillColor = "#ffffff"): EditorSnapshot => ({
  activeRecipeId: null,
  shapes: [
    {
      id: "clip-1",
      time: 0,
      iconId: "heart",
      iconName: "Heart",
      svgContent: `<svg viewBox="0 0 24 24"><path d="M0 0h10v10H0z"/></svg>`,
      color: "#ffffff",
      colorSecondary: "#000000",
      easing: "ease-in-out",
      transitionType: "fade",
      wipeDirection: { x: 0, y: 0 },
    },
  ],
  duration: 5,
  materialPreset: "chrome",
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
  extrusionDepth: 10,
  bevelEnabled: true,
  bevelThickness: 0.12,
  bevelSize: 0.06,
  bevelSegments: 4,
  geometryQuality: 0.045,
  qualityKeyframes: [],
  layerSpacing: 0.16,
  innerElementScale: { x: 1, y: 1, z: 1 },
  innerScaleKeyframes: [],
  objectScale: 1,
  objectScaleAxes: { x: 1, y: 1, z: 1 },
  moveOffset: { x: 0, y: 0, z: 0 },
  moveKeyframes: [],
  enableGradient: false,
  fillMode: "solid",
  fillColor,
  fillColorSecondary: "#000000",
  fillGradientType: "linear",
  fillStops: [],
  fillKeyframes: [],
  rotationOffset: { x: 0, y: 0, z: 0 },
  rotationAxisKeyframes: [],
  keyLightColor: "#ffffff",
  keyLightIntensity: 1,
  keyLightPosition: { x: 5, y: 5, z: 4 },
  keyLightSoftness: 0.35,
  keyLightPositionKeyframes: [],
  tracks: [],
})

export const createMemoryStorage = (): Storage => {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key)
    },
    setItem: (key, value) => {
      values.set(key, String(value))
    },
  }
}

export const cloneStorage = (source: Storage): Storage => {
  const next = createMemoryStorage()
  for (let index = 0; index < source.length; index += 1) {
    const key = source.key(index)
    if (!key) continue
    const value = source.getItem(key)
    if (value !== null) next.setItem(key, value)
  }
  return next
}

export const failingStore = (
  source: Storage,
  {
    failOnWrite,
    failOnRemove,
  }: { failOnWrite?: number; failOnRemove?: number } = {}
) => {
  const store = cloneStorage(source)
  let writes = 0
  let removes = 0
  const setItem = store.setItem.bind(store)
  const removeItem = store.removeItem.bind(store)
  store.setItem = (key, value) => {
    writes += 1
    if (failOnWrite !== undefined && writes === failOnWrite) {
      throw new Error(`storage write ${failOnWrite} failed`)
    }
    setItem(key, value)
  }
  store.removeItem = (key) => {
    removes += 1
    if (failOnRemove !== undefined && removes === failOnRemove) {
      throw new Error(`storage remove ${failOnRemove} failed`)
    }
    removeItem(key)
  }
  return store
}
