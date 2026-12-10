// Crate King - original-code box-pushing warehouse puzzle.
// All maps, tile art, rules and audio are generated here; no external assets.

const W = 960
const H = 640
const UNLOCK_KEY = 'crateking-unlocked'
const ANIM_TIME = 0.15

type Mode = 'title' | 'playing' | 'paused' | 'clear' | 'win'
type Step = { dx: number; dy: number }
type Crate = { x: number; y: number }
type Level = { name: string; par: number; map: string[] }
type Snapshot = { px: number; py: number; crates: Crate[]; moves: number; pushes: number }
type Animation = {
  fromX: number; fromY: number; toX: number; toY: number;
  crate?: { fromX: number; fromY: number; toX: number; toY: number };
  t: number;
}

const LEVELS: Level[] = [
  { name: 'Loading Dock', par: 4, map: [
    '#######',
    '#.....#',
    '#.....#',
    '# @$o #',
    '#.....#',
    '#.....#',
    '#######',
  ] },
  { name: 'Twin Bays', par: 18, map: [
    '########',
    '#......#',
    '#..o...#',
    '#..$...#',
    '#..@...#',
    '#..$...#',
    '#...o..#',
    '########',
  ] },
  { name: 'Three Aisles', par: 24, map: [
    '#########',
    '#.......#',
    '#..ooo..#',
    '#.......#',
    '#..$$$..#',
    '#.......#',
    '#...@...#',
    '#.......#',
    '#########',
  ] },
  { name: 'Crossroads', par: 36, map: [
    '##########',
    '#........#',
    '#..o..o..#',
    '#..o.....#',
    '#..$$$...#',
    '#..@.....#',
    '#........#',
    '##########',
  ] },
  { name: 'Pillar Store', par: 54, map: [
    '###########',
    '#.........#',
    '#..ooo....#',
    '#......#..#',
    '#..$$$....#',
    '#...@.....#',
    '#..$......#',
    '#......o..#',
    '###########',
  ] },
  { name: 'Grand Warehouse', par: 76, map: [
    '############',
    '#..........#',
    '#..ooooo...#',
    '#..........#',
    '#..$$$$$...#',
    '#..........#',
    '#...@......#',
    '#..........#',
    '############',
  ] },
]

const DIRS: Record<string, Step> = {
  arrowup: { dx: 0, dy: -1 }, w: { dx: 0, dy: -1 },
  arrowdown: { dx: 0, dy: 1 }, s: { dx: 0, dy: 1 },
  arrowleft: { dx: -1, dy: 0 }, a: { dx: -1, dy: 0 },
  arrowright: { dx: 1, dy: 0 }, d: { dx: 1, dy: 0 },
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as T
}

const canvas = el<HTMLCanvasElement>('game-canvas')
canvas.width = W
canvas.height = H
const maybeCtx = canvas.getContext('2d')
if (!maybeCtx) throw new Error('Canvas 2D unavailable')
const ctx: CanvasRenderingContext2D = maybeCtx
const hud = el<HTMLDivElement>('hud')
const hudLevel = el<HTMLSpanElement>('hud-level')
const hudMoves = el<HTMLSpanElement>('hud-moves')
const hudPushes = el<HTMLSpanElement>('hud-pushes')
const hudScore = el<HTMLSpanElement>('hud-score')
const titleScreen = el<HTMLElement>('screen-title')
const howScreen = el<HTMLElement>('screen-how')
const pauseScreen = el<HTMLElement>('screen-pause')
const winScreen = el<HTMLElement>('screen-win')
const banner = el<HTMLDivElement>('banner')
const bannerTitle = el<HTMLHeadingElement>('banner-title')
const bannerSub = el<HTMLParagraphElement>('banner-sub')
const warn = el<HTMLDivElement>('warn')
const levelButtons = el<HTMLDivElement>('level-buttons')
const finalScore = el<HTMLSpanElement>('final-score')
const btnMute = el<HTMLButtonElement>('btn-mute')

let mode: Mode = 'title'
let levelIndex = 0
let walls: boolean[][] = []
let goals: boolean[][] = []
let crates: Crate[] = []
let px = 0
let py = 0
let moves = 0
let pushes = 0
let score = 0
let unlocked = 1
let muted = false
let anim: Animation | null = null
let history: Snapshot[] = []
let stuck: Crate[] = []
let lastTime = performance.now()
let audio: AudioContext | null = null
let bannerTimer: number | null = null
let holdAnimation = false

function loadUnlocked(): number {
  try {
    const raw = Number(localStorage.getItem(UNLOCK_KEY) ?? '1')
    return Number.isFinite(raw) ? Math.min(LEVELS.length, Math.max(1, Math.floor(raw))) : 1
  } catch {
    return 1
  }
}

function saveUnlocked(): void {
  try { localStorage.setItem(UNLOCK_KEY, String(unlocked)) } catch { /* storage unavailable */ }
}

function show(node: HTMLElement, visible: boolean): void {
  node.classList.toggle('hidden', !visible)
}

function updateHud(): void {
  hudLevel.textContent = String(levelIndex + 1)
  hudMoves.textContent = `${moves}/${LEVELS[levelIndex].par}`
  hudPushes.textContent = String(pushes)
  hudScore.textContent = String(score)
}

function buildLevelButtons(): void {
  levelButtons.replaceChildren()
  for (let i = 0; i < LEVELS.length; i++) {
    const btn = document.createElement('button')
    btn.className = 'level-btn'
    btn.textContent = String(i + 1)
    btn.title = i + 1 <= unlocked ? LEVELS[i].name : 'Locked'
    btn.disabled = i + 1 > unlocked
    btn.style.opacity = btn.disabled ? '0.35' : '1'
    btn.addEventListener('click', () => { score = 0; startLevel(i) })
    levelButtons.appendChild(btn)
  }
}

function parseMap(map: string[]): void {
  walls = map.map(row => [...row].map(ch => ch === '#'))
  goals = map.map(row => [...row].map(ch => ch === 'o' || ch === '*' || ch === '+'))
  crates = []
  for (let y = 0; y < map.length; y++) {
    for (let x = 0; x < map[y].length; x++) {
      const ch = map[y][x]
      if (ch === '$' || ch === '*') crates.push({ x, y })
      if (ch === '@' || ch === '+') { px = x; py = y }
    }
  }
}

function startLevel(index: number): void {
  levelIndex = index
  parseMap(LEVELS[index].map)
  moves = 0
  pushes = 0
  anim = null
  history = []
  stuck = []
  mode = 'playing'
  if (bannerTimer !== null) { clearTimeout(bannerTimer); bannerTimer = null }
  show(banner, false)
  show(titleScreen, false)
  show(howScreen, false)
  show(pauseScreen, false)
  show(winScreen, false)
  show(hud, true)
  show(warn, false)
  updateHud()
}

function goTitle(): void {
  mode = 'title'
  if (bannerTimer !== null) { clearTimeout(bannerTimer); bannerTimer = null }
  buildLevelButtons()
  show(titleScreen, true)
  show(howScreen, false)
  show(pauseScreen, false)
  show(winScreen, false)
  show(banner, false)
  show(hud, false)
  show(warn, false)
}

function togglePause(): void {
  if (mode === 'playing') {
    mode = 'paused'
    show(pauseScreen, true)
  } else if (mode === 'paused') {
    mode = 'playing'
    show(pauseScreen, false)
  }
}

function snapshot(): Snapshot {
  return { px, py, crates: crates.map(c => ({ ...c })), moves, pushes }
}

function undo(): void {
  if (mode !== 'playing' || anim) return
  const prev = history.pop()
  if (!prev) { sfx('blocked'); return }
  px = prev.px
  py = prev.py
  crates = prev.crates
  moves = prev.moves
  pushes = prev.pushes
  stuck = []
  show(warn, false)
  updateHud()
  sfx('step')
}

function crateAt(x: number, y: number): number {
  return crates.findIndex(c => c.x === x && c.y === y)
}

function isWall(x: number, y: number): boolean {
  return y < 0 || y >= walls.length || x < 0 || x >= walls[y].length || walls[y][x]
}

function detectStuck(): void {
  stuck = crates.filter(c => {
    if (goals[c.y][c.x]) return false
    const horizontal = isWall(c.x - 1, c.y) || isWall(c.x + 1, c.y)
    const vertical = isWall(c.x, c.y - 1) || isWall(c.x, c.y + 1)
    return horizontal && vertical
  })
  show(warn, stuck.length > 0)
}

function levelComplete(): boolean {
  return crates.every(c => goals[c.y][c.x])
}

function completeLevel(): void {
  mode = 'clear'
  const bonus = 500 + Math.max(0, LEVELS[levelIndex].par - moves) * 100
  score += bonus
  unlocked = Math.max(unlocked, levelIndex + 2)
  saveUnlocked()
  show(banner, true)
  bannerTitle.textContent = levelIndex === LEVELS.length - 1 ? 'ALL FLOORS CLEAR' : 'FLOOR CLEAR'
  bannerSub.textContent = `+${bonus} points · ${moves} moves · par ${LEVELS[levelIndex].par}`
  sfx('clear')
  bannerTimer = window.setTimeout(() => {
    bannerTimer = null
    if (levelIndex === LEVELS.length - 1) {
      mode = 'win'
      finalScore.textContent = String(score)
      show(banner, false)
      show(hud, false)
      show(winScreen, true)
    } else {
      startLevel(levelIndex + 1)
    }
  }, 1800)
}

function tryMove(dir: Step): void {
  if (mode !== 'playing' || anim) return
  const nx = px + dir.dx
  const ny = py + dir.dy
  if (isWall(nx, ny)) { sfx('blocked'); return }
  const ci = crateAt(nx, ny)
  if (ci >= 0) {
    const bx = nx + dir.dx
    const by = ny + dir.dy
    if (isWall(bx, by) || crateAt(bx, by) >= 0) { sfx('blocked'); return }
    history.push(snapshot())
    const crate = crates[ci]
    anim = {
      fromX: px, fromY: py, toX: nx, toY: ny,
      crate: { fromX: crate.x, fromY: crate.y, toX: bx, toY: by },
      t: 0,
    }
    moves++
    pushes++
    sfx('push')
  } else {
    history.push(snapshot())
    anim = { fromX: px, fromY: py, toX: nx, toY: ny, t: 0 }
    moves++
    sfx('step')
  }
  updateHud()
}

function finishAnimation(): void {
  const a = anim
  if (!a) return
  px = a.toX
  py = a.toY
  if (a.crate) {
    const c = a.crate
    const idx = crates.findIndex(box => box.x === c.fromX && box.y === c.fromY)
    if (idx >= 0) crates[idx] = { x: c.toX, y: c.toY }
    if (goals[c.toY][c.toX]) sfx('goal')
  }
  anim = null
  detectStuck()
  if (levelComplete()) completeLevel()
}

function tone(freq: number, dur: number, type: OscillatorType, volume: number, endFreq?: number, delay = 0): void {
  if (!audio || muted) return
  const now = audio.currentTime + delay
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, now)
  if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur)
  gain.gain.setValueAtTime(volume, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
  osc.connect(gain).connect(audio.destination)
  osc.start(now)
  osc.stop(now + dur + 0.02)
}

function sfx(kind: 'step' | 'push' | 'goal' | 'clear' | 'blocked'): void {
  if (muted) return
  if (!audio) {
    try { audio = new AudioContext() } catch { return }
  }
  if (audio.state === 'suspended') void audio.resume()
  if (kind === 'step') tone(120, 0.07, 'triangle', 0.045, 80)
  else if (kind === 'push') tone(95, 0.18, 'sawtooth', 0.06, 48)
  else if (kind === 'goal') { tone(880, 0.14, 'sine', 0.08); tone(1320, 0.2, 'sine', 0.06, undefined, 0.07) }
  else if (kind === 'blocked') tone(70, 0.05, 'square', 0.025)
  else {
    const notes = [523, 659, 784, 1047, 1319]
    notes.forEach((f, i) => tone(f, 0.24, 'triangle', 0.075, undefined, i * 0.11))
  }
}

function metrics(): { tile: number; ox: number; oy: number } {
  const rows = walls.length || 1
  const cols = walls[0]?.length || 1
  const tile = Math.min((W - 90) / cols, (H - 130) / rows)
  return { tile, ox: (W - cols * tile) / 2, oy: (H - rows * tile) / 2 + 18 }
}

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

function roundRect(x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function drawFloor(x: number, y: number, size: number): void {
  const v = hash(x, y)
  ctx.fillStyle = v > 0.7 ? '#2c2a30' : v > 0.35 ? '#27262c' : '#302d33'
  ctx.fillRect(x, y, size - 1, size - 1)
  ctx.fillStyle = 'rgba(255,255,255,.035)'
  ctx.fillRect(x + 2, y + 2, size - 6, 2)
  ctx.strokeStyle = 'rgba(0,0,0,.24)'
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y + 0.5, size - 2, size - 2)
  if (v > 0.82) {
    ctx.fillStyle = 'rgba(0,0,0,.2)'
    ctx.fillRect(x + size * 0.6, y + size * 0.55, 3, 2)
  }
}

function drawWall(x: number, y: number, size: number): void {
  ctx.fillStyle = '#191a22'
  ctx.fillRect(x, y, size, size)
  ctx.fillStyle = '#49434a'
  ctx.fillRect(x + 2, y + 2, size - 4, size - 5)
  ctx.fillStyle = '#5b5459'
  ctx.fillRect(x + 3, y + 3, size - 7, 4)
  ctx.fillStyle = '#35313a'
  ctx.fillRect(x + 3, y + size * 0.53, size - 7, 2)
  ctx.fillRect(x + size * 0.52, y + 6, 2, size * 0.43)
  ctx.fillStyle = 'rgba(0,0,0,.22)'
  ctx.fillRect(x + 2, y + size - 6, size - 4, 3)
}

function drawGoal(cx: number, cy: number, size: number, t: number): void {
  const pulse = 0.5 + 0.5 * Math.sin(t * 3)
  const r = size * (0.28 + pulse * 0.045)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(Math.PI / 4)
  ctx.strokeStyle = `rgba(255,214,132,${0.5 + pulse * 0.35})`
  ctx.lineWidth = Math.max(2, size * 0.045)
  ctx.strokeRect(-r / 2, -r / 2, r, r)
  ctx.fillStyle = `rgba(233,168,76,${0.12 + pulse * 0.1})`
  ctx.fillRect(-r / 2, -r / 2, r, r)
  ctx.restore()
  ctx.fillStyle = 'rgba(255,226,170,.8)'
  ctx.fillRect(cx - 2, cy - 2, 4, 4)
}

function drawCrate(cx: number, cy: number, size: number, onGoal: boolean, isStuck: boolean): void {
  const s = size * 0.78
  ctx.save()
  ctx.translate(cx, cy)
  if (onGoal) {
    ctx.fillStyle = 'rgba(255,214,132,.3)'
    roundRect(-size * 0.47, -size * 0.47, size * 0.94, size * 0.94, size * 0.08)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,226,170,.85)'
    ctx.lineWidth = Math.max(2, size * 0.035)
    ctx.stroke()
  }
  ctx.fillStyle = 'rgba(0,0,0,.38)'
  ctx.fillRect(-s / 2 + 3, -s / 2 + 5, s, s)
  ctx.fillStyle = onGoal ? '#d5a052' : '#b67437'
  roundRect(-s / 2, -s / 2, s, s, size * 0.06)
  ctx.fill()
  ctx.strokeStyle = onGoal ? '#ffe2a8' : '#e2ae70'
  ctx.lineWidth = Math.max(2, size * 0.045)
  ctx.beginPath()
  ctx.moveTo(-s / 2, -s / 2); ctx.lineTo(s / 2, s / 2)
  ctx.moveTo(s / 2, -s / 2); ctx.lineTo(-s / 2, s / 2)
  ctx.stroke()
  ctx.strokeStyle = '#6d421f'
  ctx.lineWidth = Math.max(2, size * 0.07)
  ctx.strokeRect(-s / 2 + 3, -s / 2 + 3, s - 6, s - 6)
  ctx.fillStyle = '#f2c98a'
  const dot = size * 0.045
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    ctx.fillRect(sx * s * 0.34 - dot / 2, sy * s * 0.34 - dot / 2, dot, dot)
  }
  if (isStuck) {
    ctx.strokeStyle = '#ff6f5b'
    ctx.lineWidth = Math.max(3, size * 0.07)
    ctx.beginPath()
    ctx.moveTo(-s * 0.4, -s * 0.4); ctx.lineTo(s * 0.4, s * 0.4)
    ctx.moveTo(s * 0.4, -s * 0.4); ctx.lineTo(-s * 0.4, s * 0.4)
    ctx.stroke()
  }
  ctx.restore()
}

function drawKeeper(cx: number, cy: number, size: number, facing: Step): void {
  const s = size * 0.7
  ctx.save()
  ctx.translate(cx, cy)
  ctx.fillStyle = 'rgba(0,0,0,.4)'
  ctx.beginPath()
  ctx.ellipse(2, s * 0.36, s * 0.34, s * 0.12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#3f6f68'
  roundRect(-s * 0.29, -s * 0.08, s * 0.58, s * 0.48, s * 0.09)
  ctx.fill()
  ctx.fillStyle = '#e8c49a'
  ctx.beginPath()
  ctx.arc(0, -s * 0.22, s * 0.24, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#d9a84c'
  ctx.fillRect(-s * 0.31, -s * 0.37, s * 0.62, s * 0.15)
  ctx.fillRect(-s * 0.36, -s * 0.25, s * 0.72, s * 0.055)
  ctx.fillStyle = '#22232b'
  const fx = facing.dx * s * 0.09
  const fy = facing.dy * s * 0.07
  ctx.fillRect(-s * 0.14 + fx, -s * 0.24 + fy, s * 0.08, s * 0.08)
  ctx.fillRect(s * 0.06 + fx, -s * 0.24 + fy, s * 0.08, s * 0.08)
  ctx.fillStyle = '#f6d38b'
  ctx.beginPath()
  ctx.arc(fx, -s * 0.05, s * 0.065, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function draw(time: number): void {
  ctx.fillStyle = '#0b0c14'
  ctx.fillRect(0, 0, W, H)
  if (!walls.length) return
  const { tile, ox, oy } = metrics()
  const t = time / 1000

  for (let y = 0; y < walls.length; y++) {
    for (let x = 0; x < walls[y].length; x++) {
      const sx = ox + x * tile
      const sy = oy + y * tile
      if (walls[y][x]) drawWall(sx, sy, tile)
      else {
        drawFloor(sx, sy, tile)
        if (goals[y][x]) drawGoal(sx + tile / 2, sy + tile / 2, tile, t)
      }
    }
  }

  const eased = anim ? Math.min(1, anim.t / ANIM_TIME) : 1
  const smooth = eased * eased * (3 - 2 * eased)
  const rx = anim ? anim.fromX + (anim.toX - anim.fromX) * smooth : px
  const ry = anim ? anim.fromY + (anim.toY - anim.fromY) * smooth : py

  for (const crate of crates) {
    let x = crate.x
    let y = crate.y
    if (anim?.crate) {
      const c = anim.crate
      x = c.fromX + (c.toX - c.fromX) * smooth
      y = c.fromY + (c.toY - c.fromY) * smooth
    }
    drawCrate(ox + (x + 0.5) * tile, oy + (y + 0.5) * tile, tile, goals[crate.y][crate.x], stuck.includes(crate))
  }
  const facing: Step = anim
    ? { dx: Math.sign(anim.toX - anim.fromX), dy: Math.sign(anim.toY - anim.fromY) }
    : { dx: 0, dy: 1 }
  drawKeeper(ox + (rx + 0.5) * tile, oy + (ry + 0.5) * tile, tile, facing)

  ctx.fillStyle = 'rgba(233,168,76,.75)'
  ctx.font = '600 13px Orbitron, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(`FLOOR ${levelIndex + 1} — ${LEVELS[levelIndex].name.toUpperCase()}`, W / 2, H - 16)
}

function loop(now: number): void {
  const dt = Math.min(0.05, (now - lastTime) / 1000)
  lastTime = now
  if (anim && !holdAnimation) {
    anim.t += dt
    if (anim.t >= ANIM_TIME) finishAnimation()
  }
  draw(now)
  requestAnimationFrame(loop)
}

function bind(id: string, fn: () => void): void {
  el<HTMLButtonElement>(id).addEventListener('click', fn)
}

bind('btn-play', () => { score = 0; startLevel(Math.min(unlocked - 1, LEVELS.length - 1)) })
bind('btn-how', () => show(howScreen, true))
bind('btn-how-back', () => show(howScreen, false))
bind('btn-pause', togglePause)
bind('btn-resume', togglePause)
bind('btn-pause-restart', () => { mode = 'playing'; show(pauseScreen, false); startLevel(levelIndex) })
bind('btn-pause-title', goTitle)
bind('btn-win-title', goTitle)
bind('btn-undo', undo)
bind('touch-undo', undo)
bind('btn-mute', () => {
  muted = !muted
  btnMute.textContent = muted ? '×' : '♪'
  btnMute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute')
})

const touchDirs: [string, Step][] = [
  ['touch-up', DIRS.arrowup], ['touch-down', DIRS.arrowdown],
  ['touch-left', DIRS.arrowleft], ['touch-right', DIRS.arrowright],
]
for (const [id, dir] of touchDirs) {
  const btn = el<HTMLButtonElement>(id)
  btn.addEventListener('pointerdown', e => { e.preventDefault(); tryMove(dir) })
}

window.addEventListener('keydown', e => {
  const key = e.key.toLowerCase()
  const dir = DIRS[key]
  if (dir) { e.preventDefault(); tryMove(dir); return }
  if (key === 'u') { e.preventDefault(); undo() }
  else if (key === 'r' && (mode === 'playing' || mode === 'paused')) { e.preventDefault(); startLevel(levelIndex) }
  else if (key === 'p') { e.preventDefault(); togglePause() }
  else if (key === 'm') { e.preventDefault(); btnMute.click() }
  else if (key === 'enter' && (mode === 'title' || mode === 'win')) { e.preventDefault(); score = 0; startLevel(0) }
  else if (key === 'escape' && mode === 'playing') { e.preventDefault(); togglePause() }
})

unlocked = loadUnlocked()
goTitle()
requestAnimationFrame(loop)

// Small inspection hook used by the visual smoke test.
Object.defineProperty(window, '__crateking', {
  value: {
    startLevel,
    move: (dx: number, dy: number) => tryMove({ dx, dy }),
    hold: (t: number) => { if (anim) { anim.t = t; holdAnimation = true } },
    release: () => { holdAnimation = false },
    undo,
    state: () => ({ mode, levelIndex, px, py, moves, pushes, score, crates: crates.map(c => ({ ...c })), goals: goals.map(r => [...r]), animT: anim?.t ?? null }),
  },
})
