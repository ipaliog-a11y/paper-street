import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  DoubleSide,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three'
import { artTexture, textured, type Art } from './prints.ts'

export interface SceneSnapshot {
  time: number
  recordsOpen: boolean
  machineryOpen: boolean
  highlight: string | null
  selectedSuspect: string | null
  reducedMotion: boolean
  presented: boolean
}

export interface ScenePick {
  kind: 'clue' | 'facade' | 'suspect'
  id: string
}

export interface StreetScene {
  update(snapshot: SceneSnapshot, dt: number): void
  render(): void
  pick(clientX: number, clientY: number): ScenePick | null
  setYaw(offsetRadians: number): void
  resize(width: number, height: number): void
  dispose(): void
}

const PAPER = '#d8ccb2'
const CREAM = '#efe2c8'
const INK = '#2e2928'
const TEAL = '#2c6870'
const SLATE = '#718fa5'
const VERMILION = '#c6543f'
const BRASS = '#d3a23b'
const PLUM = '#62435f'
const NAVY = '#314e63'
const AMBER = '#f2c878'

function artFor(hex: string): Art {
  const color = hex.toLowerCase()
  if (color === NAVY) return 'water'
  if (color === SLATE) return 'roof'
  if (color === VERMILION) return 'brick'
  if (color === TEAL) return 'teal'
  if (color === BRASS) return 'wood'
  if (color === PLUM || color === INK) return 'crate'
  return 'stone'
}

const FEET = 0.16
const HX = 3.22
const HZ = -0.78
const HW = 3.28
const HD = 2.7
const HH = 3.22
const AX = 0.38
const AZ = 0.18
const AW = 2.18
const AD = 2.02
const AH = 1.94
const BX = -4.64
const BZ = 1.92
const FRONT_Z = HZ + HD / 2

interface Pose {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  cast?: boolean
  receive?: boolean
  ghost?: boolean
}

interface Keyframe {
  t: number
  x: number
  y: number
  z: number
  face?: number
}

interface FoldPiece {
  pivot: Group
  delay: number
}

interface Figure {
  root: Group
  leftArm: Group
  rightArm: Group
  leftLeg: Group
  rightLeg: Group
  hold: Group
}

interface Actor extends Figure {
  pivot: Group
  rightCuff: Mesh | null
  keys: Keyframe[]
  from: number
  to: number
}

interface Reed {
  pivot: Group
  lean: number
  phase: number
}

interface Bird {
  pivot: Group
  body: Group
  wings: Group[]
  phase: number
  ox: number
  oz: number
  altitude: number
}

interface Puff {
  mesh: Mesh
  material: MeshLambertMaterial
  seed: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function smooth(edge0: number, edge1: number, value: number): number {
  const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return amount * amount * (3 - 2 * amount)
}

function popOpen(amount: number): number {
  if (amount <= 0) return 0
  if (amount >= 1) return 1
  const c1 = 1.7
  const c3 = c1 + 1
  const lifted = 1 + c3 * (amount - 1) ** 3 + c1 * (amount - 1) ** 2
  return clamp(lifted, 0, 1.18)
}

function viewDistance(aspect: number): number {
  if (aspect < 0.72) return 27
  if (aspect < 0.98) return 22.4
  if (aspect < 1.28) return 18.6
  return 15.8
}

function samplePath(keys: readonly Keyframe[], time: number): {
  x: number
  y: number
  z: number
  yaw: number
  moving: boolean
} {
  const last = keys.length - 1
  let start = keys[0]
  let end = keys[last]
  const t = clamp(time, start.t, end.t)
  for (let index = 0; index < last; index += 1) {
    if (t >= keys[index].t && t <= keys[index + 1].t) {
      start = keys[index]
      end = keys[index + 1]
      break
    }
  }
  const span = Math.max(0.0001, end.t - start.t)
  const amount = clamp((t - start.t) / span, 0, 1)
  const eased = amount * amount * (3 - 2 * amount)
  const x = start.x + (end.x - start.x) * eased
  const y = start.y + (end.y - start.y) * eased
  const z = start.z + (end.z - start.z) * eased
  const dx = end.x - start.x
  const dy = end.y - start.y
  const dz = end.z - start.z
  const moving = Math.hypot(dx, dy, dz) > 0.18
  const travel = Math.atan2(dx, dz)
  const yaw = moving ? travel : (end.face ?? start.face ?? travel)
  return { x, y, z, yaw, moving }
}

function approach(
  value: number,
  velocity: number,
  target: number,
  dt: number,
  reduced: boolean,
): { value: number; velocity: number } {
  if (reduced) return { value: target, velocity: 0 }
  let x = value
  let v = velocity
  let left = clamp(dt, 0, 0.05)
  while (left > 0.00001) {
    const step = Math.min(1 / 90, left)
    v += (target - x) * 54 * step
    v *= Math.exp(-10 * step)
    x += v * step
    left -= step
  }
  return { value: x, velocity: v }
}

function readPick(object: Object3D): ScenePick | null {
  const value: unknown = object.userData.pick
  if (typeof value !== 'object' || value === null) return null
  if (!('kind' in value) || !('id' in value)) return null
  const kind = value.kind
  const id = value.id
  if ((kind === 'clue' || kind === 'facade' || kind === 'suspect') && typeof id === 'string') {
    return { kind, id }
  }
  return null
}

function isGhost(object: Object3D): boolean {
  let current: Object3D | null = object
  while (current) {
    if (current.userData.ghost === true) return true
    current = current.parent
  }
  return false
}

function shown(object: Object3D): boolean {
  let current: Object3D | null = object
  while (current) {
    if (!current.visible) return false
    current = current.parent
  }
  return true
}

export function createStreetScene(canvas: HTMLCanvasElement): StreetScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false })
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const sky = new Color(CREAM)
  const scene = new Scene()
  scene.background = sky

  const camera = new PerspectiveCamera(28, 1, 0.12, 160)
  const look = new Vector3(0.42, 0.92, 0.42)
  const raycaster = new Raycaster()
  const pointer = new Vector2()
  const scratch = new Vector3()
  const world = new Group()
  scene.add(world)

  const key = new DirectionalLight(AMBER, 3.15)
  key.position.set(8.5, 15.5, 9.5)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.near = 4
  key.shadow.camera.far = 46
  key.shadow.camera.left = -14
  key.shadow.camera.right = 14
  key.shadow.camera.top = 14
  key.shadow.camera.bottom = -14
  key.shadow.bias = -0.00022
  key.shadow.normalBias = 0.04
  key.target.position.set(1.1, 0.6, 0.2)
  scene.add(key, key.target)
  const fill = new DirectionalLight(CREAM, 0.55)
  fill.position.set(-7, 8, 12)
  scene.add(fill)
  const hemi = new HemisphereLight(CREAM, PAPER, 0.82)
  scene.add(hemi)

  const geos: BufferGeometry[] = []
  const materials: Material[] = []
  const textures: CanvasTexture[] = []
  const materialCache = new Map<string, MeshLambertMaterial>()
  const boxCache = new Map<string, BoxGeometry>()
  const cylCache = new Map<string, CylinderGeometry>()
  const folds: FoldPiece[] = []
  const markers = new Map<string, Object3D>()
  let pieceCount = 0

  const windowMat = new MeshLambertMaterial({
    color: AMBER,
    emissive: AMBER,
    emissiveIntensity: 0.22,
    flatShading: true,
  })
  const westMat = new MeshLambertMaterial({
    color: AMBER,
    emissive: AMBER,
    emissiveIntensity: 0.16,
    flatShading: true,
  })
  const sunMat = new MeshLambertMaterial({
    color: AMBER,
    emissive: AMBER,
    emissiveIntensity: 0.8,
    flatShading: true,
  })
  materials.push(windowMat, westMat, sunMat)

  function mat(hex: string, role: 'face' | 'edge' | 'top' | 'bottom'): MeshLambertMaterial {
    const cacheKey = `${role}:${hex}`
    const existing = materialCache.get(cacheKey)
    if (existing) return existing
    const color = new Color(hex)
    if (role === 'edge') color.multiplyScalar(0.62)
    else if (role === 'bottom') color.multiplyScalar(0.8)
    const printed = role === 'face' || role === 'top'
    const material = new MeshLambertMaterial({
      color: printed ? '#ffffff' : color,
      map: printed ? textured(artTexture(artFor(hex)), 2, 2) : null,
    })
    materialCache.set(cacheKey, material)
    materials.push(material)
    return material
  }

  function boxGeo(width: number, height: number, depth: number): BoxGeometry {
    const cacheKey = `${width.toFixed(3)}x${height.toFixed(3)}x${depth.toFixed(3)}`
    const existing = boxCache.get(cacheKey)
    if (existing) return existing
    const geometry = new BoxGeometry(width, height, depth)
    boxCache.set(cacheKey, geometry)
    geos.push(geometry)
    return geometry
  }

  function cylGeo(radius: number, depth: number, segments: number): CylinderGeometry {
    const cacheKey = `${radius.toFixed(3)}:${depth.toFixed(3)}:${segments}`
    const existing = cylCache.get(cacheKey)
    if (existing) return existing
    const geometry = new CylinderGeometry(radius, radius, depth, segments)
    cylCache.set(cacheKey, geometry)
    geos.push(geometry)
    return geometry
  }

  function materialsFor(width: number, height: number, depth: number, color: string): MeshLambertMaterial[] {
    const areaX = height * depth
    const areaY = width * depth
    const areaZ = width * height
    const maxArea = Math.max(areaX, areaY, areaZ)
    const cut = (area: number) => area < maxArea * 0.5
    const xMat = cut(areaX) ? mat(color, 'edge') : mat(color, 'face')
    const zMat = cut(areaZ) ? mat(color, 'edge') : mat(color, 'face')
    const yTop = cut(areaY) ? mat(color, 'edge') : mat(color, 'top')
    const yBot = cut(areaY) ? mat(color, 'edge') : mat(color, 'bottom')
    return [xMat, xMat, yTop, yBot, zMat, zMat]
  }

  function slab(
    parent: Object3D,
    width: number,
    height: number,
    depth: number,
    color: string,
    pose: Pose = {},
  ): Mesh {
    const mesh = new Mesh(boxGeo(width, height, depth), materialsFor(width, height, depth, color))
    mesh.position.set(pose.x ?? 0, pose.y ?? 0, pose.z ?? 0)
    mesh.rotation.set(pose.rx ?? 0, pose.ry ?? 0, pose.rz ?? 0)
    mesh.castShadow = pose.cast ?? false
    mesh.receiveShadow = pose.receive ?? false
    if (pose.ghost) mesh.userData.ghost = true
    parent.add(mesh)
    pieceCount += 1
    return mesh
  }

  function tube(
    parent: Object3D,
    radius: number,
    depth: number,
    color: string,
    pose: Pose = {},
    segments = 8,
  ): Mesh {
    const mesh = new Mesh(cylGeo(radius, depth, segments), [
      mat(color, 'edge'),
      mat(color, 'face'),
      mat(color, 'face'),
    ])
    mesh.position.set(pose.x ?? 0, pose.y ?? 0, pose.z ?? 0)
    mesh.rotation.set(pose.rx ?? 0, pose.ry ?? 0, pose.rz ?? 0)
    mesh.castShadow = pose.cast ?? false
    mesh.receiveShadow = pose.receive ?? false
    if (pose.ghost) mesh.userData.ghost = true
    parent.add(mesh)
    pieceCount += 1
    return mesh
  }

  function glowBox(
    parent: Object3D,
    width: number,
    height: number,
    depth: number,
    glow: MeshLambertMaterial,
    pose: Pose = {},
  ): Mesh {
    const edge = mat(INK, 'face')
    const areaX = height * depth
    const areaY = width * depth
    const areaZ = width * height
    const maxArea = Math.max(areaX, areaY, areaZ)
    const cut = (area: number) => area < maxArea * 0.5
    const mesh = new Mesh(boxGeo(width, height, depth), [
      cut(areaX) ? edge : glow,
      cut(areaX) ? edge : glow,
      cut(areaY) ? edge : glow,
      cut(areaY) ? edge : glow,
      cut(areaZ) ? edge : glow,
      cut(areaZ) ? edge : glow,
    ])
    mesh.position.set(pose.x ?? 0, pose.y ?? 0, pose.z ?? 0)
    mesh.rotation.set(pose.rx ?? 0, pose.ry ?? 0, pose.rz ?? 0)
    if (pose.ghost !== false) mesh.userData.ghost = true
    parent.add(mesh)
    pieceCount += 1
    return mesh
  }

  function foldGroup(delay: number, x = 0, y = 0, z = 0): Group {
    const pivot = new Group()
    pivot.position.set(x, y, z)
    pivot.rotation.x = -Math.PI / 2
    world.add(pivot)
    folds.push({ pivot, delay })
    return pivot
  }

  function tag(object: Object3D, kind: ScenePick['kind'], id: string): void {
    const pick: ScenePick = { kind, id }
    object.userData.pick = pick
  }

  let tableTop = mat(PAPER, 'top')
  const cobbles = textured(artTexture('cobble'), 7, 5)
  tableTop = new MeshLambertMaterial({ map: cobbles })
  materials.push(tableTop)

  const tableMats = materialsFor(24, 0.26, 17.2, PAPER)
  tableMats[2] = tableTop
  const table = new Mesh(boxGeo(24, 0.26, 17.2), tableMats)
  table.position.set(0.3, -0.13, 0.15)
  table.receiveShadow = true
  world.add(table)
  pieceCount += 1

  slab(world, 11.1, 0.14, 11.8, PAPER, {
    x: 3.45,
    y: 0.09,
    z: -0.35,
    receive: true,
  })
  slab(world, 1.7, 0.14, 11.8, CREAM, {
    x: -8.45,
    y: 0.09,
    z: -0.35,
    receive: true,
  })
  slab(world, 5.55, 0.05, 11.2, NAVY, { x: -4.82, y: 0.03, z: -0.2, receive: true })
  slab(world, 5.15, 0.07, 4.3, SLATE, { x: -4.82, y: 0.075, z: -3.45, receive: true })
  slab(world, 4.9, 0.06, 2.35, SLATE, { x: -4.82, y: 0.055, z: 0.05, receive: true })
  slab(world, 5.05, 0.045, 3.5, NAVY, { x: -4.82, y: 0.045, z: 3.15, receive: true })
  slab(world, 0.7, 0.02, 10.4, CREAM, { x: -4.82, y: 0.1, z: -0.4, ghost: true })

  const lock = foldGroup(0.04, -4.82, 0, 0.05)
  const lockX = (x: number) => x + 4.82
  const lockZ = (z: number) => z - 0.05
  slab(lock, 0.18, 0.62, 10.4, PAPER, { x: lockX(-7.42), y: 0.34, z: lockZ(-0.2), cast: true, receive: true })
  slab(lock, 0.18, 0.62, 10.4, PAPER, { x: lockX(-2.22), y: 0.34, z: lockZ(-0.2), cast: true, receive: true })
  slab(lock, 0.32, 0.08, 10.5, CREAM, { x: lockX(-7.42), y: 0.66, z: lockZ(-0.2), cast: true })
  slab(lock, 0.32, 0.08, 10.5, CREAM, { x: lockX(-2.22), y: 0.66, z: lockZ(-0.2), cast: true })
  for (let index = 0; index < 8; index += 1) {
    const z = -4.6 + index * 1.25
    slab(lock, 0.36, 0.08, 0.28, index % 2 ? CREAM : PAPER, {
      x: lockX(-7.42),
      y: 0.72,
      z: lockZ(z),
      cast: true,
    })
    slab(lock, 0.36, 0.08, 0.28, index % 2 ? PAPER : CREAM, {
      x: lockX(-2.22),
      y: 0.72,
      z: lockZ(z),
      cast: true,
    })
  }

  const leaves: { pivot: Group; sign: number }[] = []
  function gateLeaf(z: number, hingeX: number, direction: number, sign: number): void {
    const pivot = new Group()
    pivot.position.set(lockX(hingeX), 0, lockZ(z))
    lock.add(pivot)
    const span = 2.05
    for (let index = 0; index < 6; index += 1) {
      slab(pivot, 0.3, 1.02, 0.07, index % 2 ? INK : PAPER, {
        x: direction * (0.22 + index * 0.32),
        y: 0.66,
        cast: true,
      })
    }
    slab(pivot, span, 0.07, 0.07, INK, { x: direction * (span / 2), y: 1.12, cast: true })
    slab(pivot, span, 0.06, 0.06, PLUM, { x: direction * (span / 2), y: 0.42, cast: true })
    slab(pivot, span * 0.86, 0.06, 0.06, BRASS, {
      x: direction * (span * 0.46),
      y: 0.78,
      rz: direction * -0.42,
      cast: true,
    })
    leaves.push({ pivot, sign })
  }
  gateLeaf(-1.2, -7.28, 1, 1)
  gateLeaf(-1.2, -2.36, -1, -1)
  gateLeaf(1.22, -7.28, 1, 1)
  gateLeaf(1.22, -2.36, -1, -1)
  tube(lock, 0.18, 0.08, BRASS, { x: lockX(-2.55), y: 0.78, z: lockZ(0.1), rx: Math.PI / 2, cast: true }, 8)
  tube(lock, 0.1, 0.08, INK, { x: lockX(-2.55), y: 0.8, z: lockZ(0.1), rx: Math.PI / 2 }, 6)
  slab(lock, 0.08, 0.35, 0.5, TEAL, { x: lockX(-2.7), y: 0.4, z: lockZ(0.55), cast: true })
  slab(lock, 0.5, 0.08, 0.08, TEAL, { x: lockX(-2.95), y: 0.42, z: lockZ(0.7), cast: true })

  const bridge = foldGroup(0.1, BX, 0, BZ)
  for (let index = 0; index < 12; index += 1) {
    const along = -3.05 + index * 0.52
    const arch = Math.sin((index / 11) * Math.PI) * 0.08
    slab(bridge, 0.46, 0.07, 1.22, index % 2 ? CREAM : PAPER, {
      x: along,
      y: 0.56 + arch,
      receive: true,
      cast: true,
    })
  }
  for (const side of [-0.62, 0.62]) {
    slab(bridge, 6.3, 0.08, 0.06, INK, { y: 0.78, z: side, cast: true })
    slab(bridge, 6.3, 0.05, 0.05, BRASS, { y: 0.92, z: side, cast: true })
    for (let index = 0; index < 8; index += 1) {
      slab(bridge, 0.08, 0.48, 0.08, PLUM, {
        x: -2.9 + index * 0.84,
        y: 0.64,
        z: side,
        cast: true,
      })
    }
  }
  slab(bridge, 0.28, 0.7, 0.28, PAPER, { x: -1.4, y: 0.28, cast: true, receive: true })
  slab(bridge, 0.28, 0.7, 0.28, PAPER, { x: 1.15, y: 0.28, cast: true, receive: true })
  slab(bridge, 0.9, 0.1, 1.15, CREAM, { x: 3.42, y: 0.54, receive: true, cast: true })
  for (let index = 0; index < 3; index += 1) {
    slab(bridge, 0.42, 0.08, 0.72, PAPER, {
      x: 3.95 + index * 0.08,
      y: 0.42 - index * 0.12,
      z: 0.15,
      receive: true,
    })
  }
  slab(bridge, 0.1, 0.85, 0.1, INK, { x: -1.7, y: 0.95, z: 0.78, cast: true })
  slab(bridge, 0.28, 0.22, 0.12, BRASS, { x: -1.7, y: 1.4, z: 0.78, cast: true })

  const house = foldGroup(0.2, HX, 0, HZ)
  slab(house, 0.16, HH - FEET, 0.16, CREAM, {
    x: -HW / 2 + 0.08,
    y: FEET + (HH - FEET) / 2,
    z: HD / 2,
    cast: true,
  })
  slab(house, 0.16, HH - FEET, 0.16, CREAM, {
    x: HW / 2 - 0.08,
    y: FEET + (HH - FEET) / 2,
    z: HD / 2,
    cast: true,
  })
  slab(house, HW, HH - FEET, 0.08, PAPER, {
    y: FEET + (HH - FEET) / 2,
    z: -HD / 2,
    cast: true,
    receive: true,
  })
  slab(house, 0.08, HH - FEET, HD, CREAM, {
    x: -HW / 2,
    y: FEET + (HH - FEET) / 2,
    cast: true,
    receive: true,
  })
  slab(house, 0.08, 1.15, 0.9, CREAM, {
    x: HW / 2,
    y: FEET + 0.58,
    z: -0.55,
    cast: true,
    receive: true,
  })
  slab(house, 0.08, HH - 2.15, HD * 0.72, CREAM, {
    x: HW / 2,
    y: 2.35,
    z: -0.15,
    cast: true,
    receive: true,
  })
  slab(house, HW - 0.2, 0.16, 0.12, PAPER, { y: 2.44, z: HD / 2, cast: true })
  slab(house, HW + 0.15, 0.07, 0.7, VERMILION, {
    y: 3.12,
    z: HD / 2 + 0.22,
    cast: true,
    receive: true,
  })
  slab(house, HW - 0.3, 0.06, 0.08, INK, { y: 2.02, z: HD / 2 + 0.18, cast: true })
  glowBox(house, 0.22, 0.28, 0.05, westMat, { x: -0.95, y: 2.08, z: HD / 2 + 0.22, ghost: true })

  const recordsPivot = new Group()
  recordsPivot.position.set(-HW / 2 + 0.16, 0, HD / 2)
  house.add(recordsPivot)
  tag(recordsPivot, 'facade', 'records')
  const wallW = HW - 0.32
  const wallH = 2.18
  const recordsWall = slab(recordsPivot, wallW, wallH, 0.08, CREAM, {
    x: wallW / 2,
    y: FEET + wallH / 2,
    cast: true,
    receive: true,
  })
  const facadeFace = new MeshLambertMaterial({ map: textured(artTexture('facade'), 1, 1) })
  materials.push(facadeFace)
  const recordsMaterials = [...(recordsWall.material as MeshLambertMaterial[])]
  recordsMaterials[4] = facadeFace
  recordsMaterials[5] = facadeFace
  recordsWall.material = recordsMaterials
  slab(recordsPivot, 0.78, 1.4, 0.05, PLUM, { x: wallW * 0.48, y: FEET + 0.74, z: 0.06 })
  slab(recordsPivot, 0.08, 0.08, 0.05, BRASS, { x: wallW * 0.48 + 0.24, y: FEET + 0.78, z: 0.1 })
  slab(recordsPivot, 0.16, 0.42, 0.1, BRASS, { x: wallW - 0.02, y: 1.35, z: 0.08, cast: true })
  for (const y of [0.45, 1.15, 1.9]) {
    tube(recordsPivot, 0.045, 0.1, BRASS, { y, cast: true }, 6)
  }

  const frontRoof = new Group()
  frontRoof.position.set(0, HH + 0.02, 0)
  frontRoof.rotation.x = 0.5
  house.add(frontRoof)
  slab(frontRoof, HW + 0.34, 0.06, HD / 2 + 0.34, VERMILION, {
    z: (HD / 2 + 0.34) / 2,
    cast: true,
    receive: true,
  })
  for (let index = 0; index < 5; index += 1) {
    slab(frontRoof, HW + 0.2, 0.025, 0.06, INK, { y: 0.04, z: 0.2 + index * 0.28 })
  }
  const backRoof = new Group()
  backRoof.position.set(0, HH + 0.02, 0)
  backRoof.rotation.x = -0.48
  house.add(backRoof)
  slab(backRoof, HW + 0.34, 0.06, HD / 2 + 0.28, VERMILION, {
    z: -(HD / 2 + 0.28) / 2,
    cast: true,
    receive: true,
  })
  for (let index = 0; index < 4; index += 1) {
    slab(backRoof, HW + 0.16, 0.025, 0.06, INK, { y: 0.04, z: -0.24 - index * 0.3 })
  }

  slab(house, 0.34, 0.72, 0.34, PAPER, { x: 0.95, y: HH + 0.3, z: -0.55, cast: true })
  slab(house, 0.22, 0.16, 0.22, INK, { x: 0.95, y: HH + 0.7, z: -0.55 })
  slab(house, 0.4, 0.06, 0.4, BRASS, { x: 0.95, y: HH + 0.62, z: -0.55 })
  const smoke: Puff[] = []
  for (let index = 0; index < 6; index += 1) {
    const material = new MeshLambertMaterial({
      color: index % 2 ? CREAM : PAPER,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      flatShading: true,
    })
    materials.push(material)
    const mesh = new Mesh(boxGeo(0.28 + index * 0.03, 0.16, 0.05), material)
    mesh.castShadow = false
    mesh.userData.ghost = true
    house.add(mesh)
    pieceCount += 1
    smoke.push({ mesh, material, seed: index * 0.17 })
  }

  const bellHinge = new Group()
  bellHinge.position.set(-0.85, HH + 0.78, 0.05)
  house.add(bellHinge)
  slab(house, 0.08, 0.7, 0.08, INK, { x: -1.05, y: HH + 0.4, cast: true })
  slab(house, 0.08, 0.7, 0.08, INK, { x: -0.65, y: HH + 0.4, cast: true })
  slab(house, 0.55, 0.06, 0.08, INK, { x: -0.85, y: HH + 0.76, cast: true })
  tube(bellHinge, 0.12, 0.18, BRASS, { y: -0.16, cast: true }, 8)
  slab(bellHinge, 0.03, 0.12, 0.03, INK, { y: -0.2 })

  glowBox(house, 0.72, 0.28, 0.05, windowMat, { y: 2.78, z: HD / 2 + 0.05 })
  slab(house, 0.04, 0.28, 0.06, INK, { y: 2.78, z: HD / 2 + 0.07 })
  glowBox(house, 0.08, 0.42, 0.34, windowMat, { x: -HW / 2 - 0.02, y: 2.15, z: -0.35 })
  glowBox(house, 0.08, 0.42, 0.34, windowMat, { x: HW / 2 + 0.02, y: 2.2, z: 0.25 })
  slab(house, 0.16, 0.1, 0.42, CREAM, { x: HW / 2 + 0.08, y: 1.92, z: 0.25 })
  slab(house, 0.08, 0.12, 0.08, TEAL, { x: HW / 2 + 0.14, y: 2.02, z: 0.12, ghost: true })
  slab(house, 0.08, 0.14, 0.08, VERMILION, { x: HW / 2 + 0.14, y: 2.04, z: 0.28, ghost: true })

  for (let index = 0; index < 6; index += 1) {
    slab(house, 0.7, 0.08, 0.22, index % 2 ? CREAM : PAPER, {
      x: HW / 2 + 0.42,
      y: FEET + 0.12 + index * 0.26,
      z: HD / 2 + 0.55 - index * 0.22,
      cast: true,
      receive: true,
    })
  }
  slab(house, 0.08, 0.7, 0.08, INK, { x: HW / 2 + 0.16, y: 1.15, z: HD / 2 + 0.2, cast: true })
  slab(house, 0.08, 0.7, 0.08, INK, { x: HW / 2 + 0.7, y: 1.9, z: HD / 2 - 0.55, cast: true })
  slab(house, 0.08, 0.06, 1.35, INK, {
    x: HW / 2 + 0.42,
    y: 2.15,
    z: HD / 2 - 0.15,
    rx: 0.55,
    cast: true,
  })

  slab(house, HW - 0.4, 0.05, HD - 0.35, TEAL, { y: 1.46, receive: true })
  slab(house, 1.1, 0.06, 0.62, CREAM, { x: -0.35, y: 1.7, z: -0.15, receive: true })
  slab(house, 0.08, 0.42, 0.08, INK, { x: -0.75, y: 1.46, z: 0.05, cast: true })
  slab(house, 0.08, 0.42, 0.08, INK, { x: 0.05, y: 1.46, z: 0.05, cast: true })
  slab(house, 1.15, 0.06, 0.08, PLUM, { x: -0.35, y: 2.05, z: -HD / 2 + 0.16, cast: true })
  const spines = [TEAL, PLUM, VERMILION, NAVY, BRASS, INK, SLATE, CREAM]
  for (let index = 0; index < spines.length; index += 1) {
    slab(house, 0.08, 0.34, 0.22, spines[index], {
      x: -1.15 + index * 0.11,
      y: 2.28,
      z: -HD / 2 + 0.2,
      cast: true,
    })
  }
  slab(house, 0.55, 0.04, 0.4, PAPER, { x: 0.85, y: 1.9, z: -0.45 })
  slab(house, 0.4, 0.03, 0.28, CREAM, { x: 0.82, y: 1.94, z: -0.42, ry: 0.2 })
  slab(house, 0.08, 0.1, 0.08, NAVY, { x: 1.15, y: 1.96, z: -0.55 })
  glowBox(house, 0.16, 0.1, 0.16, windowMat, { x: -0.85, y: 1.78, z: 0.15 })
  slab(house, 0.7, 0.04, 0.5, PLUM, { y: FEET + 0.03, z: 0.15, receive: true })

  const cradle = new Group()
  cradle.position.set(0.05, 1.48, 0.42)
  house.add(cradle)
  tag(cradle, 'clue', 'empty-cradle')
  markers.set('empty-cradle', cradle)
  slab(cradle, 0.28, 0.5, 0.28, PAPER, { y: 0.25, cast: true })
  slab(cradle, 0.36, 0.06, 0.36, BRASS, { y: 0.52, cast: true })
  slab(cradle, 0.05, 0.16, 0.05, BRASS, { x: -0.1, y: 0.62 })
  slab(cradle, 0.05, 0.16, 0.05, BRASS, { x: 0.1, y: 0.62 })
  const dawnKey = new Group()
  cradle.add(dawnKey)
  slab(dawnKey, 0.1, 0.1, 0.035, BRASS, { y: 0.78 })
  slab(dawnKey, 0.035, 0.2, 0.03, BRASS, { y: 0.66 })
  slab(dawnKey, 0.07, 0.04, 0.03, BRASS, { x: 0.03, y: 0.58 })

  const scuffs = new Group()
  scuffs.position.set(0.02, 2.56, HD / 2 + 0.1)
  house.add(scuffs)
  tag(scuffs, 'clue', 'ladder-marks')
  markers.set('ladder-marks', scuffs)
  slab(scuffs, 0.11, 0.36, 0.03, BRASS, { x: -0.18, rz: 0.12 })
  slab(scuffs, 0.1, 0.3, 0.03, BRASS, { x: 0.2, y: 0.05, rz: -0.16 })

  const scrap = slab(house, 0.18, 0.14, 0.03, SLATE, {
    x: 0.32,
    y: 2.16,
    z: HD / 2 - 0.2,
    rz: 0.55,
    cast: true,
  })
  tag(scrap, 'clue', 'cuff-scrap')
  markers.set('cuff-scrap', scrap)
  slab(house, 0.08, 0.1, 0.08, BRASS, { x: 0.22, y: 2.2, z: HD / 2 - 0.12 })

  const label = document.createElement('canvas')
  label.width = 512
  label.height = 128
  const labelContext = label.getContext('2d')
  if (labelContext) {
    labelContext.fillStyle = CREAM
    labelContext.fillRect(0, 0, 512, 128)
    labelContext.strokeStyle = INK
    labelContext.lineWidth = 10
    labelContext.strokeRect(8, 8, 496, 112)
    labelContext.fillStyle = INK
    labelContext.font = '700 68px Georgia, Times, serif'
    labelContext.textAlign = 'center'
    labelContext.textBaseline = 'middle'
    labelContext.fillText('LARKSPUR', 256, 68)
    const texture = new CanvasTexture(label)
    texture.colorSpace = SRGBColorSpace
    textures.push(texture)
    const face = new MeshLambertMaterial({ map: texture, color: CREAM, flatShading: true })
    materials.push(face)
    const edge = mat(CREAM, 'edge')
    const board = new Mesh(boxGeo(1.42, 0.38, 0.05), [edge, edge, edge, edge, face, mat(CREAM, 'face')])
    board.position.set(-0.15, 2.72, HD / 2 + 0.48)
    board.castShadow = true
    house.add(board)
    pieceCount += 1
  } else {
    slab(house, 1.42, 0.38, 0.05, CREAM, { x: -0.15, y: 2.72, z: HD / 2 + 0.48, cast: true })
  }

  const ladderBase = new Vector3(-0.2, 0.02, HD / 2 + 0.78)
  const ladderTop = new Vector3(0.05, 2.96, HD / 2 + 0.06)
  const ladderDelta = ladderTop.clone().sub(ladderBase)
  const ladderLength = ladderDelta.length()
  const ladder = new Group()
  ladder.position.copy(ladderBase)
  house.add(ladder)
  tag(ladder, 'clue', 'ladder-marks')
  slab(ladder, 0.07, ladderLength, 0.05, BRASS, { x: -0.16, y: ladderLength / 2, cast: true })
  slab(ladder, 0.07, ladderLength, 0.05, BRASS, { x: 0.16, y: ladderLength / 2, cast: true })
  const rungCount = 8
  for (let index = 0; index < rungCount; index += 1) {
    slab(ladder, 0.38, 0.04, 0.045, CREAM, { y: 0.28 + index * ((ladderLength - 0.45) / rungCount), cast: true })
  }
  const upAxis = new Vector3(0, 1, 0)
  const leanQuat = new Quaternion().setFromUnitVectors(upAxis, ladderDelta.clone().normalize())
  const flatQuat = new Quaternion().setFromUnitVectors(
    upAxis,
    new Vector3(ladderDelta.x, 0.18, ladderDelta.z).normalize(),
  )

  const annex = foldGroup(0.14, AX, 0, AZ)
  slab(annex, AW, AH - FEET, 0.08, PAPER, {
    y: FEET + (AH - FEET) / 2,
    z: -AD / 2,
    cast: true,
    receive: true,
  })
  slab(annex, 0.08, AH - FEET, AD, CREAM, {
    x: AW / 2,
    y: FEET + (AH - FEET) / 2,
    cast: true,
    receive: true,
  })
  slab(annex, 0.08, 0.7, 0.55, CREAM, {
    x: -AW / 2,
    y: FEET + 0.4,
    z: -0.55,
    cast: true,
  })
  slab(annex, 0.08, AH - 1.15, AD * 0.7, CREAM, {
    x: -AW / 2,
    y: 1.35,
    z: 0.15,
    cast: true,
  })
  slab(annex, AW - 0.28, 0.04, AD - 0.28, CREAM, { y: FEET + 0.02, receive: true })
  const machineryPivot = new Group()
  machineryPivot.position.set(-AW / 2 + 0.08, 0, AD / 2)
  annex.add(machineryPivot)
  tag(machineryPivot, 'facade', 'machinery')
  const annexWallW = AW - 0.2
  slab(machineryPivot, annexWallW, AH - FEET - 0.08, 0.08, CREAM, {
    x: annexWallW / 2,
    y: FEET + (AH - FEET - 0.08) / 2,
    cast: true,
    receive: true,
  })
  slab(machineryPivot, 0.14, 0.36, 0.1, BRASS, { x: annexWallW - 0.04, y: 1.05, z: 0.08, cast: true })
  tube(machineryPivot, 0.04, 0.08, BRASS, { y: 0.4 }, 6)
  tube(machineryPivot, 0.04, 0.08, BRASS, { y: 1.15 }, 6)
  const annexLid = new Group()
  annexLid.position.set(0, AH, -AD / 2)
  annex.add(annexLid)
  slab(annexLid, AW + 0.16, 0.06, AD + 0.18, PLUM, {
    z: (AD + 0.18) / 2,
    cast: true,
    receive: true,
  })
  glowBox(annex, 0.34, 0.24, 0.05, windowMat, { x: 0.4, y: 1.35, z: AD / 2 + 0.04 })

  const gears: { spinner: Group; direction: number }[] = []
  function gear(x: number, y: number, z: number, radius: number, color: string, direction: number): void {
    const orient = new Group()
    orient.position.set(x, y, z)
    orient.rotation.x = Math.PI / 2
    annex.add(orient)
    const spinner = new Group()
    orient.add(spinner)
    const disk = new Mesh(cylGeo(radius, 0.08, 10), [mat(color, 'edge'), mat(CREAM, 'face'), mat(CREAM, 'face')])
    disk.castShadow = true
    spinner.add(disk)
    pieceCount += 1
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * Math.PI * 2
      slab(spinner, radius * 0.34, 0.08, 0.1, color, {
        x: Math.cos(angle) * (radius + 0.02),
        z: Math.sin(angle) * (radius + 0.02),
        ry: -angle,
        cast: true,
      })
    }
    slab(spinner, 0.1, 0.1, 0.1, BRASS, { y: 0.06 })
    gears.push({ spinner, direction })
  }
  gear(-0.15, 1.05, -0.15, 0.34, TEAL, 1)
  gear(0.42, 0.82, -0.18, 0.24, BRASS, -1)
  tube(annex, 0.22, 0.7, SLATE, { x: -0.55, y: 0.55, z: -0.45, rz: Math.PI / 2, cast: true }, 8)
  slab(annex, 0.5, 0.1, 0.1, BRASS, { x: -0.55, y: 0.55, z: -0.45 })
  slab(annex, 0.08, 0.08, 0.85, SLATE, { x: 0.15, y: 0.48, z: -0.15, cast: true })
  slab(annex, 0.55, 0.08, 0.08, SLATE, { x: 0.45, y: 0.62, z: 0.25, cast: true })
  slab(annex, 0.08, 0.5, 0.08, INK, { x: 0.25, y: 0.7, z: 0.22, cast: true })
  slab(annex, 0.16, 0.1, 0.16, BRASS, { x: 0.25, y: 1.02, z: 0.22, cast: true })

  const gauge = new Group()
  gauge.position.set(-0.62, 1.28, -AD / 2 + 0.12)
  annex.add(gauge)
  tag(gauge, 'clue', 'pressure-gauge')
  markers.set('pressure-gauge', gauge)
  const dialOrient = new Group()
  dialOrient.rotation.x = Math.PI / 2
  gauge.add(dialOrient)
  const dial = new Mesh(cylGeo(0.2, 0.05, 12), [mat(INK, 'edge'), mat(CREAM, 'face'), mat(CREAM, 'face')])
  dialOrient.add(dial)
  pieceCount += 1
  const needle = new Group()
  dialOrient.add(needle)
  slab(needle, 0.18, 0.025, 0.035, VERMILION, { x: 0.07, y: 0.04 })
  for (let index = 0; index < 5; index += 1) {
    const angle = -0.9 + index * 0.45
    slab(dialOrient, 0.035, 0.03, 0.055, INK, {
      x: Math.sin(angle) * 0.13,
      y: 0.04,
      z: Math.cos(angle) * 0.13,
    })
  }

  const pipes = foldGroup(0.16, -1.35, 0, 0.35)
  slab(pipes, 1.5, 0.08, 0.08, SLATE, { y: 0.38, cast: true })
  slab(pipes, 0.08, 0.08, 0.8, SLATE, { x: 0.7, y: 0.38, z: -0.35, cast: true })
  slab(pipes, 0.16, 0.08, 0.16, BRASS, { x: -0.55, y: 0.4, cast: true })
  slab(pipes, 0.16, 0.08, 0.16, BRASS, { x: 0.45, y: 0.4, cast: true })

  const skyCard = foldGroup(0.02, 0.4, 0, -6.55)
  const skyMat = new MeshLambertMaterial({ color: CREAM, flatShading: true })
  materials.push(skyMat)
  const backdrop = new Mesh(boxGeo(18, 7.2, 0.08), [mat(CREAM, 'edge'), mat(CREAM, 'edge'), mat(CREAM, 'edge'), mat(CREAM, 'edge'), skyMat, skyMat])
  backdrop.position.set(0, 3.5, 0)
  backdrop.receiveShadow = true
  skyCard.add(backdrop)
  pieceCount += 1
  const sunPivot = foldGroup(0.46, -3.2, 0, -6.15)
  const sun = new Mesh(cylGeo(0.62, 0.08, 10), sunMat)
  sun.position.set(0, 5.5, 0)
  sun.rotation.x = Math.PI / 2
  sun.userData.ghost = true
  sunPivot.add(sun)
  pieceCount += 1

  let flareCard: Mesh | null = null
  function streetLamp(x: number, z: number, delay: number, height: number, glow: MeshLambertMaterial, flare = false): void {
    const lamp = foldGroup(delay, x, 0, z)
    slab(lamp, 0.08, height, 0.08, INK, { y: height / 2, cast: true })
    slab(lamp, 0.32, 0.05, 0.08, INK, { y: height - 0.02, z: 0.1, cast: true })
    glowBox(lamp, 0.26, 0.2, 0.26, glow, { y: height + 0.08, ghost: false })
    slab(lamp, 0.34, 0.045, 0.34, INK, { y: height + 0.22 })
    if (flare) {
      flareCard = glowBox(lamp, 0.85, 0.85, 0.04, glow, { y: height + 0.08, z: -0.08, ghost: true })
    }
  }
  streetLamp(1.72, 0.9, 0.24, 2.15, westMat, true)
  streetLamp(-2.45, 2.65, 0.18, 1.55, windowMat)
  streetLamp(-2.2, -3.4, 0.22, 1.7, windowMat)
  streetLamp(5.35, 2.15, 0.28, 1.6, windowMat)

  const treeSpots: [number, number, number][] = [
    [-8.55, -4.5, 2.35],
    [-8.35, 0.55, 1.95],
    [-8.7, 4.35, 1.7],
    [-5.4, -5.45, 2.25],
    [0.8, -5.35, 2.05],
    [5.55, -4.7, 2.45],
    [6.35, -0.85, 2.15],
    [6.15, 3.7, 1.75],
  ]
  for (let index = 0; index < treeSpots.length; index += 1) {
    const [x, z, height] = treeSpots[index]
    const tree = foldGroup(0.3 + (index % 4) * 0.03, x, 0, z)
    slab(tree, 0.16, height * 0.48, 0.16, index % 2 ? PLUM : INK, { y: height * 0.24, cast: true })
    const crown = height * 0.58
    slab(tree, height * 0.52, crown, 0.05, TEAL, { y: height * 0.58, cast: true })
    slab(tree, height * 0.46, crown * 0.86, 0.045, TEAL, { y: height * 0.64, ry: Math.PI / 2, cast: true })
    slab(tree, height * 0.62, 0.045, height * 0.62, TEAL, { y: height * 0.86, cast: true })
  }

  const reeds: Reed[] = []
  for (let index = 0; index < 18; index += 1) {
    const z = -5.1 + index * 0.55
    if (z > 1.15 && z < 2.75) continue
    for (const x of [-7.72, -2.32]) {
      const pivot = foldGroup(0.08 + (index % 5) * 0.012, x, 0, z)
      const height = 0.9 + (index % 4) * 0.28
      slab(pivot, 0.05, height, 0.025, index % 2 ? BRASS : TEAL, { y: height / 2, ghost: true })
      pivot.userData.ghost = true
      reeds.push({ pivot, lean: ((index % 5) - 2) * 0.08, phase: index * 0.7 + x })
    }
  }

  const lilyBed = foldGroup(0.09, -5.3, 0, 3.4)
  for (let index = 0; index < 5; index += 1) {
    tube(lilyBed, 0.16 + (index % 3) * 0.04, 0.025, index % 2 ? TEAL : CREAM, {
      x: (index - 2) * 0.45,
      y: 0.1,
      z: (index % 2) * 0.35 - 0.2,
      ghost: true,
    }, 8)
  }

  const boat = foldGroup(0.11, -5.15, 0, 3.55)
  slab(boat, 0.85, 0.12, 0.32, VERMILION, { y: 0.16, cast: true })
  slab(boat, 0.7, 0.1, 0.22, CREAM, { y: 0.24 })
  slab(boat, 0.28, 0.05, 0.16, PAPER, { x: -0.15, y: 0.3 })
  slab(boat, 0.28, 0.05, 0.16, PAPER, { x: 0.18, y: 0.3 })
  slab(boat, 0.05, 0.05, 0.55, INK, { x: 0.35, y: 0.34, rz: 0.4 })
  boat.userData.ghost = true

  function crate(x: number, z: number, size: number, color: string, delay: number, open = false): void {
    const box = foldGroup(delay, x, FEET, z)
    if (open) {
      slab(box, size, 0.05, size, color, { y: 0.025, receive: true })
      slab(box, size, size * 0.7, 0.05, color, { y: size * 0.35, z: size / 2, cast: true })
      slab(box, size, size * 0.7, 0.05, color, { y: size * 0.35, z: -size / 2, cast: true })
      slab(box, 0.05, size * 0.7, size, color, { x: size / 2, y: size * 0.35, cast: true })
      slab(box, 0.05, size * 0.7, size, color, { x: -size / 2, y: size * 0.35, cast: true })
      return
    }
    slab(box, size + 0.05, size + 0.05, size + 0.05, INK, { y: size / 2, cast: true, receive: true })
    slab(box, size * 0.9, size * 0.9, size * 0.9, color, { y: size / 2 + 0.01, cast: true })
  }
  crate(2.48, 1.78, 0.42, CREAM, 0.26, true)
  crate(2.95, 1.95, 0.34, BRASS, 0.27)
  crate(4.55, 1.85, 0.38, VERMILION, 0.28)
  crate(4.95, 1.55, 0.28, PAPER, 0.29)
  crate(5.15, 2.15, 0.32, PLUM, 0.3)

  const path = foldGroup(0.12, 1.4, 0, 1.55)
  for (let index = 0; index < 10; index += 1) {
    slab(path, 0.3, 0.035, 0.3, index % 2 ? CREAM : PAPER, {
      x: -1.5 + index * 0.42,
      y: FEET + 0.03,
      z: (index % 3) * 0.06 - 0.04,
      receive: true,
    })
  }

  const birds: Bird[] = []
  const birdHomes: [number, number, number][] = [
    [-4.2, -1.6, 4.4],
    [-1.5, 1.4, 4.8],
    [3.4, -1.2, 5.1],
    [1.2, 2.2, 4.5],
  ]
  for (let index = 0; index < birdHomes.length; index += 1) {
    const [ox, oz, altitude] = birdHomes[index]
    const pivot = foldGroup(0.5 + index * 0.03, ox, 0, oz)
    pivot.userData.ghost = true
    const body = new Group()
    body.position.y = altitude
    pivot.add(body)
    slab(body, 0.22, 0.08, 0.12, INK, { ghost: true })
    slab(body, 0.1, 0.06, 0.1, BRASS, { x: 0.12, z: 0.02, ghost: true })
    const wings: Group[] = []
    for (const side of [-1, 1]) {
      const hinge = new Group()
      hinge.position.set(side * 0.08, 0.02, 0)
      body.add(hinge)
      slab(hinge, 0.28, 0.025, 0.1, index % 2 ? NAVY : INK, { x: side * 0.14, ghost: true })
      wings.push(hinge)
    }
    birds.push({ pivot, body, wings, phase: index * 1.7, ox, oz, altitude })
  }

  const bollards: [number, number][] = [
    [-2.35, 3.15],
    [-2.28, -1.8],
    [-1.05, 2.55],
    [5.4, 2.7],
    [-6.4, -3.8],
  ]
  for (const [x, z] of bollards) {
    const post = foldGroup(0.15, x, 0, z)
    slab(post, 0.12, 0.4, 0.12, INK, { y: 0.28, cast: true })
    slab(post, 0.18, 0.06, 0.18, BRASS, { y: 0.5 })
  }
  tube(lock, 0.16, 0.04, NAVY, { x: lockX(-7.15), y: 0.78, z: lockZ(-2.4), rz: Math.PI / 2 }, 8)
  tube(lock, 0.1, 0.03, CREAM, { x: lockX(-7.15), y: 0.8, z: lockZ(-2.4), rz: Math.PI / 2 }, 8)

  function figure(parent: Object3D, spec: {
    id: string
    height: number
    width: number
    depth: number
    cloth: string
    arms: string
    legs: string
    hair: string
  }): Figure {
    const root = new Group()
    root.name = spec.id
    parent.add(root)
    tag(root, 'suspect', spec.id)
    const hip = spec.height * 0.48
    const shoulder = spec.height * 0.78
    const headCenter = spec.height * 0.9
    const legLen = hip - 0.08
    const armLen = spec.height * 0.34
    const boot = (x: number) => slab(root, spec.width * 0.38, 0.1, spec.depth, INK, {
      x,
      y: 0.05,
      z: 0.02,
      cast: true,
    })
    boot(-spec.width * 0.18)
    boot(spec.width * 0.18)
    const leftLeg = new Group()
    leftLeg.position.set(-spec.width * 0.18, hip, 0)
    root.add(leftLeg)
    slab(leftLeg, spec.width * 0.3, legLen, spec.depth * 0.75, spec.legs, { y: -legLen / 2, cast: true })
    const rightLeg = new Group()
    rightLeg.position.set(spec.width * 0.18, hip, 0)
    root.add(rightLeg)
    slab(rightLeg, spec.width * 0.3, legLen, spec.depth * 0.75, spec.legs, { y: -legLen / 2, cast: true })
    slab(root, spec.width, spec.height * 0.34, spec.depth, spec.cloth, {
      y: hip + spec.height * 0.15,
      cast: true,
    })
    const arm = (side: number) => {
      const group = new Group()
      group.position.set(side * spec.width * 0.64, shoulder, 0)
      root.add(group)
      slab(group, 0.09, armLen, 0.09, spec.arms, { y: -armLen / 2, cast: true })
      slab(group, 0.075, 0.075, 0.075, CREAM, { y: -armLen - 0.02 })
      return group
    }
    const leftArm = arm(-1)
    const rightArm = arm(1)
    slab(root, spec.height * 0.16, spec.height * 0.16, spec.height * 0.15, CREAM, {
      y: headCenter,
      z: 0.02,
      cast: true,
    })
    slab(root, spec.height * 0.17, spec.height * 0.07, spec.height * 0.16, spec.hair, {
      y: headCenter + spec.height * 0.08,
      z: -0.01,
    })
    slab(root, 0.035, 0.035, 0.03, INK, { x: -0.038, y: headCenter + 0.02, z: spec.height * 0.09 })
    slab(root, 0.035, 0.035, 0.03, INK, { x: 0.038, y: headCenter + 0.02, z: spec.height * 0.09 })
    if (spec.id === 'ivy' || spec.id === 'gideon' || spec.id === 'mina') {
      const portrait = new Mesh(
        new PlaneGeometry(spec.width * 2.1, spec.height * 1.05),
        new MeshLambertMaterial({
          map: artTexture(spec.id),
          transparent: true,
          alphaTest: 0.25,
          side: DoubleSide,
        }),
      )
      portrait.position.set(0, spec.height * 0.52, spec.depth * 0.72)
      portrait.castShadow = true
      root.add(portrait)
    }
    const hold = new Group()
    hold.position.set(0.02, shoulder - 0.18, spec.depth * 0.9)
    root.add(hold)
    return { root, leftArm, rightArm, leftLeg, rightLeg, hold }
  }

  const door = { x: HX - 0.08, y: FEET, z: FRONT_Z + 0.72 }
  const meeting = { x: -1.22, y: 0.6, z: BZ + 0.14 }
  const annexIn = { x: AX + 0.06, y: FEET, z: AZ - 0.04 }
  const annexOut = { x: AX + 0.2, y: FEET, z: AZ + AD / 2 + 0.42 }
  const stairFoot = { x: HX + HW / 2 + 0.28, y: FEET, z: FRONT_Z + 0.5 }
  const upstairs = { x: HX - 0.1, y: 1.5, z: HZ + 0.06 }
  const faceBridge = Math.atan2(meeting.x - door.x, meeting.z - door.z)
  const faceMina = Math.atan2(-1.92 - meeting.x, BZ - meeting.z)

  const ivyPivot = foldGroup(0.42, door.x, 0, door.z)
  const ivyFigure = figure(ivyPivot, {
    id: 'ivy',
    height: 1.66,
    width: 0.58,
    depth: 0.32,
    cloth: TEAL,
    arms: CREAM,
    legs: TEAL,
    hair: INK,
  })
  slab(ivyFigure.root, 0.76, 0.96, 0.11, TEAL, { y: 0.86, z: 0.08, cast: true })
  slab(ivyFigure.root, 0.2, 0.18, 0.18, INK, { y: 1.68, z: -0.06, cast: true })
  slab(ivyFigure.root, 0.05, 0.16, 0.03, BRASS, { x: 0.26, y: 0.74, z: 0.12 })
  slab(ivyFigure.root, 0.1, 0.045, 0.03, BRASS, { x: 0.26, y: 0.82, z: 0.13 })
  const ivy: Actor = {
    pivot: ivyPivot,
    ...ivyFigure,
    rightCuff: null,
    from: 0,
    to: 80,
    keys: [
      { t: 0, ...door, face: faceBridge },
      { t: 6.2, ...door, face: faceBridge },
      { t: 8.1, ...meeting, face: faceMina },
      { t: 11.3, ...meeting, face: faceMina },
      { t: 13.2, x: door.x + 0.15, y: FEET, z: door.z + 0.15, face: 0.2 },
      { t: 15.4, ...annexOut, face: -0.4 },
      { t: 18, ...annexIn, face: 0.35 },
      { t: 52, ...annexIn, face: 0.35 },
      { t: 53.4, ...annexOut, face: 0.8 },
      { t: 54.6, ...stairFoot, face: 1.2 },
      { t: 56.6, ...upstairs, face: 0.45 },
      { t: 73, ...upstairs, face: 0.45 },
      { t: 80, ...door, face: faceBridge },
    ],
  }
  markers.set('ivy', ivy.root)

  const minaPivot = foldGroup(0.48, -7.4, 0, BZ)
  const minaFigure = figure(minaPivot, {
    id: 'mina',
    height: 1.74,
    width: 0.4,
    depth: 0.26,
    cloth: VERMILION,
    arms: VERMILION,
    legs: INK,
    hair: INK,
  })
  slab(minaFigure.root, 0.46, 0.58, 0.06, VERMILION, { y: 1.05, z: 0.12, cast: true })
  slab(minaFigure.root, 0.34, 0.62, 0.04, VERMILION, { x: -0.12, y: 1.02, z: -0.1, ry: 0.4, rz: 0.18, cast: true })
  slab(minaFigure.root, 0.34, 0.62, 0.04, VERMILION, { x: 0.12, y: 1.02, z: -0.1, ry: -0.4, rz: -0.18, cast: true })
  slab(minaFigure.root, 0.2, 0.18, 0.1, CREAM, { x: 0.28, y: 0.86, z: 0.04, cast: true })
  slab(minaFigure.root, 0.14, 0.06, 0.11, BRASS, { x: 0.28, y: 0.97, z: 0.05 })
  const bike = new Group()
  bike.position.set(0.46, 0, 0.02)
  minaFigure.root.add(bike)
  const minaWheels: Mesh[] = []
  function bikeWheel(z: number): void {
    const axle = new Group()
    axle.position.set(0, 0.32, z)
    axle.rotation.z = Math.PI / 2
    bike.add(axle)
    const wheel = new Mesh(cylGeo(0.32, 0.07, 10), [mat(INK, 'edge'), mat(CREAM, 'face'), mat(CREAM, 'face')])
    wheel.castShadow = true
    axle.add(wheel)
    pieceCount += 1
    slab(wheel, 0.56, 0.03, 0.04, BRASS, { y: 0.02 })
    slab(wheel, 0.04, 0.03, 0.56, BRASS, { y: 0.02 })
    minaWheels.push(wheel)
  }
  bikeWheel(-0.34)
  bikeWheel(0.32)
  slab(bike, 0.05, 0.05, 0.72, INK, { y: 0.38, cast: true })
  slab(bike, 0.05, 0.28, 0.05, INK, { y: 0.42, z: -0.28, cast: true })
  slab(bike, 0.05, 0.24, 0.05, INK, { y: 0.44, z: 0.28, cast: true })
  slab(bike, 0.24, 0.04, 0.04, BRASS, { y: 0.56, z: 0.3, cast: true })
  slab(bike, 0.16, 0.05, 0.16, INK, { y: 0.52, z: -0.28 })
  const rack = new Group()
  rack.position.set(0.46, 0.5, -0.3)
  minaFigure.root.add(rack)
  const ticket = new Group()
  ticket.position.set(0.22, 1.08, 0.16)
  minaFigure.root.add(ticket)
  tag(ticket, 'clue', 'bridge-ticket')
  markers.set('bridge-ticket', ticket)
  slab(ticket, 0.16, 0.24, 0.025, CREAM, { cast: true })
  slab(ticket, 0.05, 0.05, 0.03, NAVY, { y: 0.04, z: 0.02 })
  slab(ticket, 0.08, 0.04, 0.03, BRASS, { y: 0.1, z: 0.02 })
  const mina: Actor = {
    pivot: minaPivot,
    ...minaFigure,
    rightCuff: null,
    from: 4.2,
    to: 27.3,
    keys: [
      { t: 4.2, x: -7.55, y: 0.6, z: BZ },
      { t: 8, x: -1.92, y: 0.6, z: BZ },
      { t: 11.5, x: -1.92, y: 0.6, z: BZ, face: faceMina + Math.PI },
      { t: 27.2, x: -8.35, y: 0.6, z: BZ },
    ],
  }
  markers.set('mina', mina.root)

  const gideonPivot = foldGroup(0.46, 6.4, 0, 2.4)
  const gideonFigure = figure(gideonPivot, {
    id: 'gideon',
    height: 2.08,
    width: 0.46,
    depth: 0.3,
    cloth: PLUM,
    arms: PLUM,
    legs: INK,
    hair: INK,
  })
  slab(gideonFigure.root, 0.56, 1.32, 0.16, PLUM, { y: 1.02, z: 0.04, cast: true })
  slab(gideonFigure.root, 0.34, 0.045, 0.34, INK, { y: 2.06, cast: true })
  slab(gideonFigure.root, 0.2, 0.2, 0.22, PLUM, { y: 2.2, cast: true })
  slab(gideonFigure.leftArm, 0.18, 0.14, 0.16, SLATE, { y: -0.64, cast: true })
  const rightCuff = slab(gideonFigure.rightArm, 0.18, 0.14, 0.16, SLATE, { y: -0.64, cast: true })
  const carried = new Group()
  carried.position.set(0, 1.15, -0.18)
  carried.rotation.x = -0.35
  gideonFigure.root.add(carried)
  slab(carried, 0.06, 1.15, 0.05, BRASS, { x: -0.1, y: 0.1, cast: true })
  slab(carried, 0.06, 1.15, 0.05, BRASS, { x: 0.1, y: 0.1, cast: true })
  for (let index = 0; index < 4; index += 1) {
    slab(carried, 0.26, 0.035, 0.04, CREAM, { y: -0.25 + index * 0.24 })
  }
  const gideonStand = { x: HX - 1.12, y: FEET, z: FRONT_Z + 1.02 }
  const gideon: Actor = {
    pivot: gideonPivot,
    ...gideonFigure,
    rightCuff,
    from: 20.4,
    to: 53,
    keys: [
      { t: 20.4, x: 6.55, y: FEET, z: 2.55 },
      { t: 24, ...gideonStand, face: 2.55 },
      { t: 33.6, x: gideonStand.x, y: FEET, z: gideonStand.z - 0.06, face: 2.65 },
      { t: 39, x: gideonStand.x + 0.18, y: 0.62, z: gideonStand.z - 0.22, face: 2.7 },
      { t: 46, x: gideonStand.x + 0.12, y: 0.98, z: gideonStand.z - 0.32, face: 2.75 },
      { t: 49.2, x: gideonStand.x, y: 0.22, z: gideonStand.z - 0.08, face: 2.6 },
      { t: 53, x: 6.75, y: FEET, z: 2.85 },
    ],
  }
  markers.set('gideon', gideon.root)

  const parcel = new Group()
  parcel.userData.ghost = true
  world.add(parcel)
  slab(parcel, 0.28, 0.18, 0.22, CREAM, { cast: true })
  slab(parcel, 0.3, 0.05, 0.07, VERMILION, {})
  slab(parcel, 0.07, 0.05, 0.24, VERMILION, {})
  const parcelRest = { x: 2.48, y: FEET + 0.48, z: 1.78 }

  const clueRingGeo = new RingGeometry(0.16, 0.28, 8)
  const suspectRingGeo = new RingGeometry(0.22, 0.36, 8)
  geos.push(clueRingGeo, suspectRingGeo)
  const clueRingMat = new MeshLambertMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.45, flatShading: true })
  const suspectRingMat = new MeshLambertMaterial({ color: VERMILION, emissive: VERMILION, emissiveIntensity: 0.28, flatShading: true })
  materials.push(clueRingMat, suspectRingMat)
  const clueRing = new Mesh(clueRingGeo, clueRingMat)
  const suspectRing = new Mesh(suspectRingGeo, suspectRingMat)
  for (const ring of [clueRing, suspectRing]) {
    ring.rotation.x = -Math.PI / 2
    ring.visible = false
    ring.userData.ghost = true
    ring.raycast = () => {}
    scene.add(ring)
  }

  let foldAge = 0
  let yawOffset = 0
  let elapsed = 0
  let wheelSpin = 0
  let viewW = 1280
  let viewH = 720
  let recordsAngle = 0
  let recordsVelocity = 0
  let recordsLid = 0.5
  let recordsLidVelocity = 0
  let machineryAngle = 0
  let machineryVelocity = 0
  let machineryLid = 0
  let machineryLidVelocity = 0
  let snapshot: SceneSnapshot = {
    time: 0,
    recordsOpen: false,
    machineryOpen: false,
    highlight: null,
    selectedSuspect: null,
    reducedMotion: false,
    presented: false,
  }

  const warm = new Color(AMBER)
  const cool = new Color(SLATE)
  const nightFill = new Color(NAVY)
  const dayFill = new Color(CREAM)
  const daySky = new Color(CREAM)
  const nightSky = new Color(NAVY)
  const dayGround = new Color(PAPER)
  const nightGround = new Color(INK)

  function applyCamera(): void {
    const aspect = viewW / Math.max(1, viewH)
    const distance = viewDistance(aspect)
    const pitch = (49 * Math.PI) / 180
    const yaw = 0.22 + yawOffset
    const horizontal = distance * Math.cos(pitch)
    camera.fov = 28
    camera.aspect = aspect
    camera.position.set(
      look.x + Math.sin(yaw) * horizontal,
      look.y + distance * Math.sin(pitch),
      look.z + Math.cos(yaw) * horizontal,
    )
    camera.lookAt(look)
    camera.updateProjectionMatrix()
  }

  function placeActor(actor: Actor, time: number, phase: number): { moving: boolean; yaw: number } {
    const visible = time >= actor.from && time <= actor.to
    actor.pivot.visible = visible
    if (!visible) return { moving: false, yaw: 0 }
    const pose = samplePath(actor.keys, time)
    const bobbing = pose.moving && !snapshot.reducedMotion
    const bob = bobbing ? Math.sin(elapsed * 8 + phase) * 0.035 : 0
    const swing = bobbing ? Math.sin(elapsed * 7 + phase) * 0.5 : 0
    actor.pivot.position.set(pose.x, 0, pose.z)
    actor.root.position.y = pose.y + bob
    actor.root.rotation.y = pose.yaw
    actor.leftArm.rotation.set(swing, 0, 0)
    actor.rightArm.rotation.set(-swing, 0, 0)
    actor.leftLeg.rotation.set(-swing * 0.75, 0, 0)
    actor.rightLeg.rotation.set(swing * 0.75, 0, 0)
    return { moving: pose.moving, yaw: pose.yaw }
  }

  function stick(anchor: Object3D, yaw: number): void {
    anchor.getWorldPosition(scratch)
    parcel.visible = true
    parcel.position.copy(scratch)
    parcel.rotation.set(0.08, yaw, 0.05)
  }

  function moveMarker(marker: Mesh, target: Object3D | undefined, reduced: boolean, pulse: number): void {
    if (!target || !shown(target) || foldAge < 1.05) {
      marker.visible = false
      return
    }
    target.getWorldPosition(scratch)
    marker.visible = true
    marker.position.set(scratch.x, scratch.y + 0.08, scratch.z)
    const scale = reduced ? 1 : 1 + Math.sin(elapsed * pulse) * 0.1
    marker.scale.setScalar(scale)
  }

  function update(next: SceneSnapshot, dt: number): void {
    snapshot = next
    const stepDt = clamp(dt, 0, 0.05)
    elapsed += stepDt
    const reduced = next.reducedMotion
    if (!next.presented) foldAge = 0
    else if (reduced) foldAge = 8
    else if (foldAge < 2.6) foldAge += stepDt
    for (const piece of folds) {
      const amount = foldAge >= 8 ? 1 : clamp((foldAge - piece.delay) / 0.78, 0, 1)
      const opened = foldAge >= 8 ? 1 : popOpen(amount)
      piece.pivot.rotation.x = (1 - opened) * (-Math.PI / 2)
    }

    const night = smooth(30, 74, next.time)
    key.color.copy(warm).lerp(cool, night)
    key.intensity = 3.25 * (1 - night) + 1.05 * night
    fill.color.copy(dayFill).lerp(nightFill, night)
    fill.intensity = 0.48 + night * 0.62
    hemi.color.copy(daySky).lerp(nightSky, night)
    hemi.groundColor.copy(dayGround).lerp(nightGround, night)
    hemi.intensity = 0.84 - night * 0.36
    sky.copy(daySky).lerp(nightSky, night)
    skyMat.color.copy(sky)
    sunMat.color.copy(warm).lerp(cool, night)
    sunMat.emissive.copy(sunMat.color)
    sunMat.emissiveIntensity = 0.85 - night * 0.5
    renderer.toneMappingExposure = 1.06 - night * 0.12
    const flicker = reduced ? 0 : Math.sin(elapsed * 2.2) * 0.03
    windowMat.emissiveIntensity = 0.18 + night * 1.15 + flicker
    const flare = smooth(29, 31.4, next.time)
    westMat.emissiveIntensity = 0.14 + flare * 1.15 + night * 0.55
    if (flareCard) flareCard.scale.setScalar(0.28 + flare * 1.35)
    const arc = clamp(next.time / 80, 0, 1)
    sunPivot.position.set(-3.4 + arc * 7.2, 0, -6.15)
    sun.position.y = 5.7 - arc * 1.7

    const wall = approach(recordsAngle, recordsVelocity, next.recordsOpen ? -1.45 : 0, stepDt, reduced)
    recordsAngle = wall.value
    recordsVelocity = wall.velocity
    recordsPivot.rotation.y = recordsAngle
    const lid = approach(recordsLid, recordsLidVelocity, next.recordsOpen ? -1.05 : 0.5, stepDt, reduced)
    recordsLid = lid.value
    recordsLidVelocity = lid.velocity
    frontRoof.rotation.x = recordsLid
    const annexWall = approach(machineryAngle, machineryVelocity, next.machineryOpen ? -1.42 : 0, stepDt, reduced)
    machineryAngle = annexWall.value
    machineryVelocity = annexWall.velocity
    machineryPivot.rotation.y = machineryAngle
    const annexRoof = approach(machineryLid, machineryLidVelocity, next.machineryOpen ? -1.48 : 0, stepDt, reduced)
    machineryLid = annexRoof.value
    machineryLidVelocity = annexRoof.velocity
    annexLid.rotation.x = machineryLid

    const gate = next.time < 18 || next.time > 52
      ? 0.06
      : next.time < 30
        ? 0.06 + ((next.time - 18) / 12) * 0.34
        : next.time < 40
          ? 0.4
          : 0.4 - ((next.time - 40) / 12) * 0.34
    for (const leaf of leaves) leaf.pivot.rotation.y = gate * leaf.sign

    const ivyPose = placeActor(ivy, next.time, 0.2)
    const minaPose = placeActor(mina, next.time, 1.4)
    placeActor(gideon, next.time, 2.3)
    if (ivy.pivot.visible && next.time > 7.4 && next.time < 12.2) {
      ivy.rightArm.rotation.x = -1.28
      ivy.leftArm.rotation.x = -0.35
    } else if (ivy.pivot.visible && next.time >= 18 && next.time <= 52) {
      ivy.rightArm.rotation.x = -1.08
      ivy.leftArm.rotation.x = -0.82
      ivy.leftLeg.rotation.x = 0
      ivy.rightLeg.rotation.x = 0
    }
    if (mina.pivot.visible) {
      mina.rightArm.rotation.z = 0.74
      mina.rightArm.rotation.x -= 0.32
    }
    if (gideon.pivot.visible && next.time >= 33.5 && next.time <= 49.6) {
      gideon.leftArm.rotation.x = -2.45
      gideon.rightArm.rotation.x = -2.2
      gideon.leftArm.rotation.z = 0.28
      gideon.rightArm.rotation.z = -0.18
    }
    if (gideon.rightCuff) gideon.rightCuff.visible = next.time < 45
    if (minaPose.moving && !reduced) wheelSpin += stepDt * 11
    for (const wheel of minaWheels) wheel.rotation.y = wheelSpin

    if (next.time < 9.2) {
      if (mina.pivot.visible) stick(rack, minaPose.yaw)
      else parcel.visible = false
    } else if (next.time < 13.4 && ivy.pivot.visible) stick(ivy.hold, ivyPose.yaw)
    else {
      parcel.visible = true
      parcel.position.set(parcelRest.x, parcelRest.y, parcelRest.z)
      parcel.rotation.set(0, 0.35, 0)
    }

    const extend = clamp(smooth(32.4, 34, next.time) * (1 - smooth(49, 50.7, next.time)), 0, 1)
    ladder.visible = extend > 0.08
    ladder.quaternion.slerpQuaternions(flatQuat, leanQuat, extend)
    ladder.scale.y = 0.16 + 0.84 * extend
    carried.visible = gideon.pivot.visible && extend < 0.42
    ticket.visible = next.time >= 18 && next.time <= 27
    dawnKey.visible = next.time < 42
    scrap.visible = next.time >= 45
    scuffs.visible = next.time >= 34 && next.time <= 49
    const live = next.time >= 18 && next.time <= 52
    needle.rotation.y = live ? -0.72 + (reduced ? 0 : Math.sin(elapsed * 3.1) * 0.1) : 0.86
    const spinTime = clamp(next.time, 18, 52)
    for (const item of gears) item.spinner.rotation.y = (reduced ? 0.6 : spinTime * 0.85) * item.direction
    bellHinge.rotation.z = !reduced && next.time >= 61 && next.time <= 67 ? Math.sin(elapsed * 26) * 0.4 : 0

    for (const reed of reeds) {
      const sway = reduced ? 0 : Math.sin(elapsed * 1.35 + reed.phase) * 0.14
      reed.pivot.rotation.z = reed.lean + sway
    }
    for (const bird of birds) {
      const flying = reduced ? 0 : elapsed
      bird.pivot.position.set(
        bird.ox + Math.cos(flying * 0.22 + bird.phase) * 1.5,
        0,
        bird.oz + Math.sin(flying * 0.18 + bird.phase) * 1.05,
      )
      bird.body.position.y = bird.altitude + (reduced ? 0 : Math.sin(flying * 1.7 + bird.phase) * 0.14)
      const flap = reduced ? 0.25 : 0.25 + Math.sin(flying * 8 + bird.phase) * 0.7
      bird.wings[0].rotation.z = flap
      bird.wings[1].rotation.z = -flap
      bird.body.rotation.y = flying * 0.22 + bird.phase
    }
    const chimney = HH + 0.78
    for (const puff of smoke) {
      const cycle = reduced ? puff.seed : (elapsed * 0.16 + puff.seed) % 1
      puff.mesh.position.set(0.95 + cycle * 0.18, chimney + cycle * 1.35, -0.55 + cycle * 0.12)
      puff.mesh.rotation.y = cycle * 3
      puff.material.opacity = reduced ? 0.32 : 0.38 * (1 - cycle)
      puff.mesh.visible = foldAge > 1.05
    }

    moveMarker(clueRing, next.highlight ? markers.get(next.highlight) : undefined, reduced, 5)
    moveMarker(suspectRing, next.selectedSuspect ? markers.get(next.selectedSuspect) : undefined, reduced, 3.4)
    applyCamera()
  }

  function render(): void {
    renderer.render(scene, camera)
  }

  function pick(clientX: number, clientY: number): ScenePick | null {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    raycaster.setFromCamera(pointer, camera)
    const hits = raycaster.intersectObjects(world.children, true)
    for (const hit of hits) {
      if (isGhost(hit.object)) continue
      let current: Object3D | null = hit.object
      while (current) {
        const found = readPick(current)
        if (found && current.visible) return found
        current = current.parent
      }
      return null
    }
    return null
  }

  function setYaw(offsetRadians: number): void {
    yawOffset = clamp(offsetRadians, -0.7, 0.7)
    applyCamera()
  }

  function resize(width: number, height: number): void {
    viewW = Math.max(1, width)
    viewH = Math.max(1, height)
    camera.aspect = viewW / viewH
    camera.fov = 28
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, viewW < 800 ? 1.25 : 1.75))
    renderer.setSize(viewW, viewH, false)
    applyCamera()
  }

  function dispose(): void {
    renderer.dispose()
    for (const geometry of geos) geometry.dispose()
    for (const material of materials) material.dispose()
    for (const texture of textures) texture.dispose()
  }

  if (pieceCount < 100) throw new Error(`Larkspur Lock is too sparse (${pieceCount} pieces).`)
  resize(canvas.clientWidth || 1, canvas.clientHeight || 1)
  update(snapshot, 0)
  return { update, render, pick, setYaw, resize, dispose }
}
