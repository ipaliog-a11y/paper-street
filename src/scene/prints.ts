import * as THREE from 'three'

export type Art =
  | 'facade'
  | 'side'
  | 'roof'
  | 'door'
  | 'wood'
  | 'water'
  | 'stone'
  | 'brick'
  | 'teal'
  | 'awning'
  | 'crate'
  | 'cobble'
  | 'leaf'
  | 'ticket'
  | 'ivy'
  | 'gideon'
  | 'mina'

const cache = new Map<string, THREE.CanvasTexture>()

export function artTexture(art: Art, variant = 0): THREE.CanvasTexture {
  const key = `${art}:${variant}`
  const cached = cache.get(key)
  if (cached) return cached
  const texture = paint(art, variant)
  cache.set(key, texture)
  return texture
}

export function textured(source: THREE.Texture, across = 1, down = 1): THREE.Texture {
  const texture = source.clone()
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(across, down)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

function paint(art: Art, variant: number): THREE.CanvasTexture {
  if (art === 'ivy' || art === 'gideon' || art === 'mina') return sprite(person(art))
  if (art === 'leaf') return sprite((ctx, w, h) => tree(ctx, w, h, variant))
  const canvas = sheet(art === 'roof' || art === 'wood' || art === 'cobble' || art === 'water' || art === 'brick' ? 512 : 1024)
  const ctx = context(canvas)
  const { width, height } = canvas
  if (art === 'facade') facade(ctx, width, height)
  else if (art === 'side') side(ctx, width, height)
  else if (art === 'roof') roof(ctx, width, height)
  else if (art === 'door') door(ctx, width, height)
  else if (art === 'wood') planks(ctx, width, height, '#b08968', '#8b5e43')
  else if (art === 'water') water(ctx, width, height)
  else if (art === 'stone') stones(ctx, width, height, '#cbb892', '#a89072')
  else if (art === 'brick') bricks(ctx, width, height, '#c6543f', '#8d3d32')
  else if (art === 'teal') bricks(ctx, width, height, '#2c6870', '#1d4248')
  else if (art === 'awning') stripes(ctx, width, height)
  else if (art === 'ticket') ticket(ctx, width, height)
  else if (art === 'cobble') stones(ctx, width, height, '#d2be9b', '#b7a07e')
  else crate(ctx, width, height, variant)
  edge(ctx, width, height)
  return textureFrom(canvas)
}

function sprite(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 1024
  const ctx = context(canvas)
  draw(ctx, canvas.width, canvas.height)
  const texture = textureFrom(canvas)
  texture.premultiplyAlpha = false
  return texture
}

function sheet(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return canvas
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Paper Street could not print a card.')
  return ctx
}

function textureFrom(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

function fiber(ctx: CanvasRenderingContext2D, width: number, height: number, seed = 7): void {
  const random = mulberry(seed)
  for (let index = 0; index < 1400; index += 1) {
    ctx.fillStyle = `rgba(90, 62, 46, ${0.035 + random() * 0.04})`
    ctx.fillRect(random() * width, random() * height, 10 + random() * 28, 1.4)
  }
  for (let index = 0; index < 18; index += 1) {
    ctx.fillStyle = `rgba(255, 248, 236, ${0.04 + random() * 0.05})`
    ctx.beginPath()
    ctx.ellipse(random() * width, random() * height, 40 + random() * 80, 18 + random() * 24, random(), 0, Math.PI * 2)
    ctx.fill()
  }
}

function paper(ctx: CanvasRenderingContext2D, width: number, height: number, color: string, seed = 3): void {
  ctx.fillStyle = color
  ctx.fillRect(0, 0, width, height)
  fiber(ctx, width, height, seed)
}

function lip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = 'rgba(74, 48, 38, 0.2)'
  round(ctx, x + 5, y + 7, w, h, 10)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 246, 230, 0.72)'
  round(ctx, x - 3, y - 4, w, h, 10)
  ctx.fill()
  ctx.fillStyle = color
  round(ctx, x, y, w, h, 8)
  ctx.fill()
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function windowPane(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  lip(ctx, x, y, w, h, '#6d5138')
  ctx.fillStyle = '#f2c878'
  ctx.fillRect(x + w * 0.1, y + h * 0.1, w * 0.8, h * 0.72)
  ctx.fillStyle = '#fff1cf'
  ctx.fillRect(x + w * 0.16, y + h * 0.16, w * 0.28, h * 0.24)
  ctx.strokeStyle = '#efe2c8'
  ctx.lineWidth = Math.max(4, w * 0.06)
  ctx.beginPath()
  ctx.moveTo(x + w / 2, y + h * 0.12)
  ctx.lineTo(x + w / 2, y + h * 0.78)
  ctx.moveTo(x + w * 0.12, y + h * 0.46)
  ctx.lineTo(x + w * 0.88, y + h * 0.46)
  ctx.stroke()
  lip(ctx, x + w * 0.08, y + h * 0.8, w * 0.84, h * 0.12, '#d8ccb2')
}

function facade(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#efe2c8', 4)
  lip(ctx, width * 0.06, height * 0.78, width * 0.88, height * 0.16, '#cbb892')
  for (let index = 0; index < 5; index += 1) {
    lip(ctx, width * (0.08 + index * 0.175), height * 0.8, width * 0.15, height * 0.12, index % 2 ? '#b7a07e' : '#d8ccb2')
  }
  for (const y of [0.16, 0.46]) {
    for (const x of [0.1, 0.38, 0.66]) windowPane(ctx, width * x, height * y, width * 0.2, height * 0.22)
  }
  lip(ctx, width * 0.38, height * 0.7, width * 0.24, height * 0.2, '#6e4b3a')
  ctx.fillStyle = '#2e2928'
  round(ctx, width * 0.43, height * 0.74, width * 0.14, height * 0.12, 6)
  ctx.fill()
  ctx.fillStyle = '#f2c878'
  ctx.beginPath()
  ctx.arc(width * 0.54, height * 0.8, width * 0.012, 0, Math.PI * 2)
  ctx.fill()
  lip(ctx, width * 0.3, height * 0.06, width * 0.4, height * 0.07, '#c6543f')
  ctx.fillStyle = '#efe2c8'
  ctx.font = `700 ${Math.floor(height * 0.038)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText('LARKSPUR', width * 0.5, height * 0.11)
  lip(ctx, width * 0.08, height * 0.9, width * 0.84, height * 0.045, '#8d5a45')
}

function side(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#e7d7bc', 9)
  lip(ctx, width * 0.08, height * 0.08, width * 0.84, height * 0.84, '#d8ccb2')
  windowPane(ctx, width * 0.18, height * 0.16, width * 0.28, height * 0.28)
  windowPane(ctx, width * 0.54, height * 0.16, width * 0.28, height * 0.28)
  windowPane(ctx, width * 0.32, height * 0.52, width * 0.36, height * 0.26)
  lip(ctx, width * 0.7, height * 0.58, width * 0.16, height * 0.22, '#2c6870')
  ctx.fillStyle = '#efe2c8'
  ctx.font = `700 ${Math.floor(height * 0.045)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText('LOCK', width * 0.78, height * 0.71)
}

function roof(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#314e63', 2)
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const x = col * (width / 3) + (row % 2) * (width / 6) - width / 6
      const y = row * (height / 4)
      lip(ctx, x + 8, y + 8, width / 3 - 10, height / 4 - 8, row % 2 ? '#3e6278' : '#2a4558')
    }
  }
}

function door(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#efe2c8', 6)
  lip(ctx, width * 0.12, height * 0.08, width * 0.76, height * 0.84, '#f7efe2')
  lip(ctx, width * 0.22, height * 0.14, width * 0.56, height * 0.28, '#6e4b3a')
  windowPane(ctx, width * 0.3, height * 0.18, width * 0.4, height * 0.2)
  lip(ctx, width * 0.22, height * 0.48, width * 0.56, height * 0.36, '#d8ccb2')
  ctx.fillStyle = '#c6543f'
  ctx.beginPath()
  ctx.arc(width * 0.68, height * 0.66, width * 0.035, 0, Math.PI * 2)
  ctx.fill()
}

function planks(ctx: CanvasRenderingContext2D, width: number, height: number, a: string, b: string): void {
  paper(ctx, width, height, a, 5)
  for (let index = 0; index < 4; index += 1) {
    lip(ctx, 10, index * (height / 4) + 8, width - 20, height / 4 - 14, index % 2 ? b : a)
    ctx.fillStyle = '#efe2c8'
    ctx.fillRect(width * 0.2, index * (height / 4) + height / 8, 10, 10)
    ctx.fillRect(width * 0.72, index * (height / 4) + height / 8, 10, 10)
  }
}

function water(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#314e63', 8)
  for (let index = 0; index < 5; index += 1) {
    ctx.fillStyle = index % 2 ? 'rgba(232, 220, 196, 0.16)' : 'rgba(62, 98, 120, 0.9)'
    round(ctx, width * 0.08, height * (0.12 + index * 0.16), width * 0.84, height * 0.07, 20)
    ctx.fill()
  }
}

function stones(ctx: CanvasRenderingContext2D, width: number, height: number, a: string, b: string): void {
  paper(ctx, width, height, '#e6d7bd', 1)
  const random = mulberry(11)
  for (let index = 0; index < 18; index += 1) {
    const w = width * (0.18 + random() * 0.16)
    const h = height * (0.14 + random() * 0.12)
    const x = random() * (width - w)
    const y = random() * (height - h)
    lip(ctx, x, y, w, h, random() > 0.5 ? a : b)
  }
}

function bricks(ctx: CanvasRenderingContext2D, width: number, height: number, a: string, b: string): void {
  paper(ctx, width, height, '#efe2c8', 12)
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const x = col * (width / 2) + (row % 2) * (width / 4) - width / 4
      lip(ctx, x + 12, row * (height / 4) + 10, width / 2 - 24, height / 4 - 16, row % 2 ? b : a)
    }
  }
}

function stripes(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#c6543f', 14)
  ctx.fillStyle = '#efe2c8'
  for (let index = 0; index < 6; index += 2) ctx.fillRect((index * width) / 6, 0, width / 6, height)
}

function ticket(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  paper(ctx, width, height, '#efe2c8', 15)
  ctx.strokeStyle = '#c6543f'
  ctx.lineWidth = 10
  ctx.strokeRect(18, 18, width - 36, height - 36)
  ctx.fillStyle = '#2e2928'
  ctx.fillRect(width * 0.2, height * 0.35, width * 0.6, 8)
  ctx.fillRect(width * 0.2, height * 0.55, width * 0.4, 8)
}

function crate(ctx: CanvasRenderingContext2D, width: number, height: number, variant: number): void {
  paper(ctx, width, height, variant % 2 ? '#718fa5' : '#c49a6c', 16 + variant)
  lip(ctx, width * 0.1, height * 0.1, width * 0.8, height * 0.34, '#efe2c8')
  lip(ctx, width * 0.1, height * 0.52, width * 0.8, height * 0.34, variant % 2 ? '#2c6870' : '#8b5e43')
  ctx.fillStyle = '#2e2928'
  ctx.beginPath()
  ctx.arc(width * 0.28, height * 0.27, 8, 0, Math.PI * 2)
  ctx.arc(width * 0.72, height * 0.69, 8, 0, Math.PI * 2)
  ctx.fill()
}

function edge(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.strokeStyle = '#3a2e2a'
  ctx.lineWidth = Math.max(8, width * 0.012)
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth)
  ctx.strokeStyle = 'rgba(255, 246, 230, 0.7)'
  ctx.lineWidth = Math.max(3, width * 0.005)
  ctx.beginPath()
  ctx.moveTo(16, height - 16)
  ctx.lineTo(16, 16)
  ctx.lineTo(width - 16, 16)
  ctx.stroke()
}

function person(kind: Art): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  return (ctx, w, h) => {
    const robe = kind === 'ivy' ? '#2c6870' : kind === 'gideon' ? '#62435f' : '#c6543f'
    const accent = kind === 'gideon' ? '#718fa5' : kind === 'mina' ? '#2e2928' : '#d3a23b'
    const tall = kind === 'gideon'
    const ground = h * 0.93
    const head = tall ? h * 0.16 : h * 0.2
    ctx.lineJoin = 'round'
    ctx.lineWidth = 14
    ctx.strokeStyle = '#3a2e2a'
    const body = new Path2D()
    body.roundRect(w * 0.3, h * (tall ? 0.34 : 0.4), w * 0.4, ground - h * (tall ? 0.34 : 0.4) - h * 0.02, 24)
    ctx.fillStyle = robe
    ctx.fill(body)
    ctx.stroke(body)
    if (kind === 'ivy') {
      lip(ctx, w * 0.36, h * 0.5, w * 0.28, h * 0.28, '#efe2c8')
    }
    if (kind === 'mina') {
      lip(ctx, w * 0.58, h * 0.48, w * 0.2, h * 0.16, '#d3a23b')
      ctx.strokeStyle = '#3a2e2a'
      ctx.lineWidth = 10
      ctx.beginPath()
      ctx.arc(w * 0.24, h * 0.78, w * 0.11, 0, Math.PI * 2)
      ctx.stroke()
    }
    const face = new Path2D()
    face.arc(w * 0.5, h * (tall ? 0.22 : 0.28), head * 0.72, 0, Math.PI * 2)
    ctx.fillStyle = '#f0d2b4'
    ctx.fill(face)
    ctx.stroke(face)
    ctx.fillStyle = '#2e2928'
    ctx.beginPath()
    ctx.arc(w * 0.44, h * (tall ? 0.21 : 0.27), 6, 0, Math.PI * 2)
    ctx.arc(w * 0.56, h * (tall ? 0.21 : 0.27), 6, 0, Math.PI * 2)
    ctx.fill()
    if (tall) {
      lip(ctx, w * 0.34, h * 0.02, w * 0.32, h * 0.16, '#2e2928')
      lip(ctx, w * 0.58, h * 0.46, w * 0.12, h * 0.08, accent)
    } else if (kind === 'ivy') {
      ctx.fillStyle = '#2e2928'
      ctx.beginPath()
      ctx.arc(w * 0.5, h * 0.18, head * 0.46, Math.PI, 0)
      ctx.fill()
      lip(ctx, w * 0.62, h * 0.55, w * 0.12, h * 0.08, accent)
    } else {
      lip(ctx, w * 0.36, h * 0.16, w * 0.28, h * 0.07, accent)
    }
    ctx.fillStyle = '#3a2e2a'
    ctx.fillRect(w * 0.4, ground - h * 0.04, w * 0.08, h * 0.04)
    ctx.fillRect(w * 0.52, ground - h * 0.04, w * 0.08, h * 0.04)
  }
}

function tree(ctx: CanvasRenderingContext2D, w: number, h: number, variant: number): void {
  const random = mulberry(20 + variant)
  ctx.fillStyle = '#6e4b3a'
  ctx.fillRect(w * 0.44, h * 0.62, w * 0.12, h * 0.3)
  const colors = ['#c46a3a', '#d3a23b', '#8d5a45', '#efe2c8']
  for (let index = 0; index < 16; index += 1) {
    const x = w * (0.18 + random() * 0.64)
    const y = h * (0.12 + random() * 0.5)
    const rw = w * (0.12 + random() * 0.1)
    const rh = h * (0.08 + random() * 0.06)
    ctx.fillStyle = 'rgba(74,46,38,0.25)'
    ctx.beginPath()
    ctx.ellipse(x + 6, y + 8, rw, rh, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = colors[index % colors.length]
    ctx.beginPath()
    ctx.ellipse(x, y, rw, rh, random() * 0.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#3a2e2a'
    ctx.lineWidth = 6
    ctx.stroke()
  }
}

function mulberry(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}
