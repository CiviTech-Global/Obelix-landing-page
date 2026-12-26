import * as THREE from 'three'
export { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Palette } from '../palettes'
import { City } from './city'
import { Life } from './life'
import { Sky } from './sky'
import { Water } from './water'
import { Post } from './post'
import { HERO, Room, type Layout, type Props } from './room'
import { MOON, ROOM, U, WATER_Y, kelvin, loadLayers, sunAt, withCol } from './shared'
import { SHOTS, sample, type Frame, type Shot, type ShotId } from './shots'

export interface Label { el: HTMLElement; at: THREE.Vector3 }
const damp = THREE.MathUtils.damp, lerp = THREE.MathUtils.lerp
const asset = (p: string) => import.meta.env.BASE_URL + p

export class World {
  private r: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private cam = new THREE.PerspectiveCamera(40, 1, 0.5, 16000)
  private mirror = new THREE.PerspectiveCamera()
  private mirrorRT: THREE.WebGLRenderTarget
  private post: Post
  private city!: City
  private room!: Room
  private sky!: Sky; private water!: Water; private life!: Life
  /** the outdoor reflection cube, redrawn a face at a time as the light changes */
  private live!: { cube: THREE.WebGLCubeRenderTarget; cam: THREE.CubeCamera; at: number; face: number; pm: THREE.WebGLRenderTarget | null; gen: THREE.PMREMGenerator }
  private roomEnv: { pm: THREE.Texture; cube: THREE.Texture } | null = null
  private indoors = false; private odd = false
  private lightDir = new THREE.Vector3(); private shadowAt = ''; private lastPos = new THREE.Vector3()
  private sun = new THREE.DirectionalLight(0xffb067, 5)
  private hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1)
  private frame: Frame = { ...SHOTS.arrive, pos: new THREE.Vector3(), look: new THREE.Vector3() }
  private anchors: { y: number; shot: Shot; cut: boolean }[] = []
  private covers: HTMLElement[] = []
  private f = 0
  private inside = -1
  private zone = -1
  private pointer = new THREE.Vector2(); private lean = new THREE.Vector2()
  private clock = new THREE.Timer()
  private slow = 0; private scale = 1; private frames = 0
  private raf = 0
  private lastLift = -1; private animUntil = 0
  labels: Label[] = []
  readonly low: boolean

  constructor(canvas: HTMLCanvasElement, palette: Palette, private still: boolean) {
    this.low = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 560 || (navigator.hardwareConcurrency ?? 8) <= 4
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false })
    this.r.toneMapping = THREE.NoToneMapping
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.VSMShadowMap; this.r.shadowMap.autoUpdate = false
    this.r.info.autoReset = true
    U.uAccent.value.set(palette.accent); U.uDeep.value.set(palette.deep); U.uMetal.value.set(palette.metal); U.uInk.value.set(palette.ink); U.uBlush.value.set(palette.blush)
    this.post = new Post(this.r, this.low ? 2 : 4, this.low ? 14 : 26, !this.low)
    this.mirrorRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    const s = this.sun
    s.castShadow = true; s.shadow.mapSize.set(this.low ? 1024 : 2048, this.low ? 1024 : 2048); s.shadow.radius = 3; s.shadow.blurSamples = 12
    this.scene.add(s, s.target, this.hemi)
  }

  async load(onProgress: (p: number) => void) {
    const gl = new GLTFLoader(); let done = 0
    const tick = <T,>(p: Promise<T>) => p.then((v) => { onProgress((++done / 10) * 0.35); return v })
    const layer = this.low ? 256 : 512, aniso = this.low ? 2 : 6, texture = (p: string) => new THREE.TextureLoader().loadAsync(asset(p)).then((t) => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; return t })
    const [props, cloth, data, flow, street, light, roomLight, albedo, surface] = await Promise.all([
      tick(gl.loadAsync(asset('models/props.glb'))), tick(gl.loadAsync(asset('models/cloth.glb'))),
      tick(fetch(asset('data/city.json')).then((r) => r.json())), tick(texture('data/river.png')), tick(gl.loadAsync(asset('models/city.glb'))), tick(texture('data/light.webp')), tick(texture('data/room-light.webp')),
      tick(loadLayers(asset('textures/albedo.webp'), layer, aniso)), tick(loadLayers(asset('textures/surface.webp'), layer, aniso)),
      tick(document.fonts.load('500 150px "Imbue Variable"').catch(() => [])),
    ])
    U.tLight.value = light; U.tRoomLight.value = roomLight; U.tAlbedo.value = albedo; U.tSurface.value = surface
    const P: Props = {}, S: Props = {}
    street.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) S[m.name] = withCol(m.geometry) })
    for (const g of [props, cloth]) g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) P[g === cloth ? 'tablecloth' : m.name] = m.geometry })
    this.sky = new Sky(this.low); this.water = new Water(flow, this.low); this.life = new Life(data, S, this.water, this.low)
    this.city = new City(data, S, flow, '"Imbue Variable", serif', this.low)
    this.room = new Room(P, this.low ? 500 : 1600)
    this.water.mirror.tReflect.value = this.room.floorUniforms.tReflect.value = this.mirrorRT.texture
    this.scene.add(this.sky.mesh, this.city.group, this.water.mesh, this.life.group, this.room.group, this.room.lights)
    // A blank environment of the final size, so materials compile once in their final form.
    const size = this.low ? 128 : 256, blank = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType }), gen = new THREE.PMREMGenerator(this.r)
    const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cam = new THREE.CubeCamera(4, 9000, cube)
    cam.position.set(690, 66, 806); cam.updateMatrixWorld(true)
    this.live = { cube, cam, at: -9, face: 0, pm: null, gen }
    this.scene.environment = gen.fromCubemap(blank.texture).texture; U.tCity.value = blank.texture; this.room.glass.uniforms.tEnv.value = blank.texture
    this.resize(); this.setNight(0); this.setInside(1)
    this.cam.position.set(20, 3, 3); this.cam.updateMatrixWorld()
    this.r.setRenderTarget(this.post.main)
    const world = this.r.compileAsync(this.scene, this.cam)
    await Promise.all([world, this.post.compile(), this.sky.compile(this.r), this.water.compile(this.r), this.life.drift.compile(this.r)])
    onProgress(0.6); await new Promise(requestAnimationFrame)
    this.sky.full(this.r); this.setInside(0); this.lightShadows(cam.position, 700); this.bakeCity(true)
    onProgress(0.8); await new Promise(requestAnimationFrame)
    this.bakeRoom(); onProgress(1)
  }

  /** Surroundings for mirror glass, car paint and sky light outdoors. */
  private bakeCity(all = false) {
    const l = this.live, n = U.uNight.value
    if (!all && !l.face && Math.abs(n - l.at) < 0.025) return
    if (!l.face) l.at = n
    // CubeCamera draws six faces at once; spread them over frames when the light is moving
    const cams = l.cam.children as THREE.PerspectiveCamera[], blank = U.tCity.value; if (l.cam.coordinateSystem !== this.r.coordinateSystem) { l.cam.coordinateSystem = this.r.coordinateSystem; l.cam.updateCoordinateSystem(); l.cam.updateMatrixWorld(true) }
    const vis = this.life.drift.points.visible; this.life.drift.points.visible = this.water.mesh.visible = false; U.uCheap.value = 1
    // a texture cannot be read while it is being drawn, so mirrors show the previous cube meanwhile
    if (blank === l.cube.texture) U.tCity.value = this.roomEnv?.cube ?? blank
    const mips = l.cube.texture.generateMipmaps
    do { l.cube.texture.generateMipmaps = mips && l.face === 5; this.r.setRenderTarget(l.cube, l.face); this.r.clear(); this.r.render(this.scene, cams[l.face]); l.face++ } while (all && l.face < 6)
    l.cube.texture.generateMipmaps = mips; U.uCheap.value = 0; this.life.drift.points.visible = vis; this.water.mesh.visible = true
    if (l.face === 6) { l.face = 0; l.pm = l.gen.fromCubemap(l.cube.texture, l.pm as unknown as THREE.WebGLCubeRenderTarget) }
    U.tCity.value = l.cube.texture
  }

  private bakeRoom() {
    const rt = new THREE.WebGLCubeRenderTarget(this.low ? 128 : 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    const cc = new THREE.CubeCamera(0.1, 3000, rt); cc.position.set(0.1, 1.75, 7.4)
    this.setNight(0.04); this.setInside(1); this.scene.environment = this.live.pm!.texture; this.scene.environmentIntensity = 0.35
    this.room.update(0, 0, 0, 0, 0); this.room.floorUniforms.uReflectOn.value = 0; this.water.mesh.visible = this.room.hero.visible = this.life.drift.points.visible = false
    this.recast(); this.scene.add(cc); cc.updateMatrixWorld(true); cc.update(this.r, this.scene); this.scene.remove(cc)
    this.roomEnv = { pm: this.live.gen.fromCubemap(rt.texture).texture, cube: rt.texture }; this.room.glass.uniforms.tEnv.value = rt.texture
    this.room.floorUniforms.uReflectOn.value = 1; this.water.mesh.visible = this.room.hero.visible = true
  }

  /** Moves the sun, or the moon after dark, and sets everything that depends on it. */
  private setNight(n: number) {
    const smooth = THREE.MathUtils.smoothstep, d = sunAt(n, U.uDisc.value), moonUp = n > 0.62, inn = this.inside === 1
    U.uNight.value = n; U.uSun.value.copy(moonUp ? MOON : d)
    const up = smooth(d.y, -0.02, 0.16), k = moonUp ? smooth(n, 0.62, 0.86) : up
    if (moonUp) { this.sun.color.setRGB(0.56, 0.7, 1); this.sun.intensity = 1.15 * k; U.uSunColor.value.setRGB(0.56, 0.7, 1).multiplyScalar(0.15 * k) }
    else { kelvin(lerp(2300, 5500, smooth(d.y, 0, 0.55)), this.sun.color); this.sun.intensity = (inn ? 10 : 7.6) * k; U.uSunColor.value.copy(this.sun.color).multiplyScalar(1.22 * k) }
    const day = 1 - smooth(n, 0.3, 0.72)
    this.hemi.color.setRGB(lerp(0.1, 0.62, day), lerp(0.15, 0.8, day), lerp(0.32, 1, day)); this.hemi.groundColor.setRGB(lerp(0.08, 0.5, day), lerp(0.06, 0.45, day), lerp(0.05, 0.36, day))
    this.hemi.intensity = inn ? lerp(0.1, 0.42, day) : lerp(0.2, 0.6, day)
    const env = inn && this.roomEnv ? this.roomEnv.pm : this.live?.pm?.texture
    if (env) { this.scene.environment = env; this.scene.environmentIntensity = inn ? 0.85 : lerp(0.5, 0.6, day) }
    if (this.lightDir.angleTo(U.uSun.value) > 0.006) { this.lightDir.copy(U.uSun.value); this.shadowAt = '' }
  }

  /** One light, two jobs: wide shadows over the city, crisp window-grid shadows inside. */
  private setInside(v: 0 | 1, table = false) {
    const zone = v ? (table ? 2 : 1) : 0
    if (zone !== this.zone) {
      this.zone = zone; this.inside = v; this.shadowAt = ''
      for (const g of [this.city.group, this.life.group]) g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.userData.cast ??= m.castShadow; m.castShadow = v ? false : m.userData.cast } })
      this.setNight(U.uNight.value)
    }
    if (v) this.lightShadows(null, table ? 1.7 : 15)
  }
  private lightShadows(centre: THREE.Vector3 | null, half: number) {
    const c = this.sun.shadow.camera, t = this.sun.target.position, step = half / 6
    if (centre) t.set(Math.round(centre.x / step) * step, 0, Math.round(centre.z / step) * step); else if (half < 5) t.set(HERO.x, 0.8, HERO.z); else t.set(-2, 1.5, 2)
    const key = `${this.zone},${half},${t.x},${t.z}`
    if (key === this.shadowAt) return
    this.shadowAt = key; this.lightDir.copy(U.uSun.value)
    c.left = c.bottom = -half; c.right = c.top = half; c.near = 1; c.far = centre ? 2600 : 70
    this.sun.position.copy(t).addScaledVector(U.uSun.value, centre ? 1300 : 34)
    this.sun.shadow.bias = centre ? -0.0006 : -0.0004; this.sun.shadow.normalBias = centre ? Math.min(0.7, half / 900) : 0.012
    c.updateProjectionMatrix(); this.sun.target.updateMatrixWorld(); this.recast()
  }

  /** Redraws shadow maps; the table lamp only needs its own when the room is on show. */
  private recast() { this.r.shadowMap.needsUpdate = true; this.room.spot.shadow.needsUpdate = this.zone > 0 }

  /** Reads [data-shot] anchors and [data-cover] opaque sections from the page. */
  measure() {
    const vh = innerHeight
    this.anchors = [...document.querySelectorAll<HTMLElement>('[data-shot]')].map((el) => {
      const b = el.getBoundingClientRect()
      return { y: b.top + scrollY + b.height / 2 - vh / 2, shot: SHOTS[el.dataset.shot as ShotId], cut: 'cut' in el.dataset }
    })
    this.covers = [...document.querySelectorAll<HTMLElement>('[data-cover]')]
  }

  resize = () => {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, this.low ? 1.25 : 1.5) * this.scale
    this.r.setPixelRatio(1); this.r.setSize(Math.round(w * dpr), Math.round(h * dpr), false)
    this.post.setSize(Math.round(w * dpr), Math.round(h * dpr)); this.mirrorRT.setSize(Math.round((w * dpr) / 2), Math.round((h * dpr) / 2))
    this.cam.aspect = w / h; this.measure()
  }

  setLayout(l: Layout) { this.room.setLayout(l, this.still); this.animUntil = performance.now() + 2300 }

  start() {
    addEventListener('resize', this.resize)
    addEventListener('pointermove', this.onPointer, { passive: true })
    const loop = () => { this.raf = requestAnimationFrame(loop); if (!document.hidden) this.tick() }
    this.warm(); this.f = this.target(); loop()
  }
  /** Draws every set-up once behind the curtain, so scrolling never waits on a shader or a buffer upload. */
  private warm() { for (let i = 0; i < this.anchors.length; i++) this.tick(i); this.frames = 0 }
  dispose() { cancelAnimationFrame(this.raf); removeEventListener('resize', this.resize); removeEventListener('pointermove', this.onPointer); this.r.dispose() }
  private onPointer = (e: PointerEvent) => { if (e.pointerType === 'mouse') this.pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1) }

  private target() {
    const y = scrollY, a = this.anchors
    if (!a.length || y <= a[0].y) return 0
    for (let i = 0; i < a.length - 1; i++) if (y < a[i + 1].y) return i + (y - a[i].y) / (a[i + 1].y - a[i].y)
    return a.length - 1
  }

  private reflect(planeY: number, u: { uReflectM: { value: THREE.Matrix4 } }) {
    const c = this.cam, m = this.mirror
    const p = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld), d = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion)
    m.position.set(p.x, 2 * planeY - p.y, p.z); m.up.set(up.x, -up.y, up.z).negate()
    // reflecting flips handedness: a mirrored "up" keeps the picture upright in texture space
    m.up.negate(); m.lookAt(p.x + d.x, 2 * planeY - (p.y + d.y), p.z + d.z); m.updateMatrixWorld()
    m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrixInverse.copy(c.projectionMatrixInverse)
    u.uReflectM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse)
    // both mirrors read this target, so neither may be drawn into it
    const d0 = this.life.drift.points; const seen = d0.visible; this.room.floor.visible = this.water.mesh.visible = d0.visible = this.city.detail.visible = false; U.uCheap.value = 1; const far = this.life.group.visible; if (planeY === 0) this.life.group.visible = false
    this.r.setRenderTarget(this.mirrorRT); this.r.clear(); this.r.render(this.scene, m)
    this.room.floor.visible = this.water.mesh.visible = true; d0.visible = seen; this.city.detail.visible = this.city.far.visible = !this.indoors; this.life.group.visible = far; U.uCheap.value = 0
  }

  private covered() {
    const vh = innerHeight
    return this.covers.some((el) => { const b = el.getBoundingClientRect(); return b.top <= 0 && b.bottom >= vh })
  }

  private tick(force?: number) {
    this.clock.update()
    const raw = this.clock.getDelta(), dt = Math.min(raw, 0.05)
    if (force === undefined && this.covered()) { this.f = this.target(); this.slow = 0; return }
    U.uTime.value += this.still ? dt * 0.25 : dt
    const t = U.uTime.value, tgt = force ?? this.target()
    this.f = force !== undefined || this.still || Math.abs(tgt - this.f) > 1.6 ? tgt : damp(this.f, tgt, 7, dt)
    const fr = this.frame
    sample(this.anchors.map((a) => a.shot), new Set(this.anchors.flatMap((a, i) => (a.cut ? [i] : []))), this.f, fr)

    // the first flight arcs over the towers between the river and River North
    if (this.f < 1) fr.pos.y += 80 * Math.sin(Math.PI * this.f) ** 2

    // camera
    const c = this.cam, vw = innerWidth, vh = innerHeight, aspect = vw / vh, wide = aspect > 1
    this.lean.x = damp(this.lean.x, this.still ? 0 : this.pointer.x, 2.5, dt); this.lean.y = damp(this.lean.y, this.still ? 0 : this.pointer.y, 2.5, dt)
    const dist = fr.pos.distanceTo(fr.look), sway = dist * 0.022
    c.position.copy(fr.pos)
    const right = new THREE.Vector3().subVectors(fr.look, fr.pos).cross(c.up).normalize()
    if (!this.still) { c.position.addScaledVector(right, this.lean.x * sway + Math.sin(t * 0.21) * sway * 0.25); c.position.y += -this.lean.y * sway * 0.5 + Math.sin(t * 0.27) * sway * 0.12 }
    c.up.set(0, 1, 0); c.lookAt(fr.look)
    c.fov = wide ? fr.fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fr.fov) / 2) * Math.min(1.75, 0.62 / aspect + 0.3)))
    const inRoom = (c.position.y < 6 || fr.tower < 1) && Math.abs(c.position.x + 2) < 26 && Math.abs(c.position.z) < 40 ? 1 : 0
    c.near = inRoom && c.position.y < 6 ? 0.06 : 0.8
    const s = wide ? fr.shift : 0
    c.setViewOffset(vw, vh, -s * vw, wide ? 0 : fr.shift ? vh * 0.14 : 0, vw, vh) // also sets the aspect ratio
    c.updateProjectionMatrix(); c.updateMatrixWorld()

    // light
    this.setNight(fr.night)
    const cut = force !== undefined || c.position.distanceTo(this.lastPos) > Math.max(30, c.position.y * 0.6); this.lastPos.copy(c.position)
    if (inRoom && fr.beacon < 0.5) this.setInside(1, fr.close > 0.55)
    else {
      this.setInside(0)
      const ahead = new THREE.Vector3().subVectors(fr.look, c.position).setY(0), half = c.position.y > 40 ? 720 : c.position.y > 10 ? 260 : 90
      this.lightShadows(ahead.setLength(Math.min(ahead.length(), half * 0.72)).add(c.position), half)
    }
    if (cut) this.sky.full(this.r); else { this.odd = !this.odd; if (this.odd) this.sky.update(this.r) }
    if (!inRoom) this.bakeCity(cut)

    // state
    this.city.tower.visible = this.room.lid.visible = fr.tower > 0.03; this.city.tower.scale.y = Math.max(0.001, fr.tower)
    this.city.setBeacon(fr.beacon)
    this.room.update(this.still ? 1 : dt, t, THREE.MathUtils.smoothstep(fr.night, 0.25, 0.7), fr.lift, fr.close)
    this.room.group.visible = c.position.length() < 110 || fr.tower < 1
    this.city.nearTrees.visible = c.position.length() < 420
    const river = !inRoom && c.position.z > 330
    this.indoors = !!inRoom && c.position.y < 6 && c.position.x < 8; this.city.detail.visible = this.city.far.visible = !this.indoors
    this.life.update(dt, t, river); this.life.group.visible = fr.tower === 1
    const skyline = river; this.life.flock.mesh.visible = skyline; if (skyline) this.life.flock.update(dt, t)
    const motes = this.life.drift.points; motes.visible = !inRoom && fr.night < 0.6 && c.position.y < 40; if (motes.visible) this.life.drift.step(this.r, c.position, dt)
    if (river) this.water.step(this.r, dt)
    if (Math.abs(fr.lift - this.lastLift) > 0.002 || performance.now() < this.animUntil || this.frames < 3) { this.recast(); this.lastLift = fr.lift }

    if (inRoom) this.reflect(0, this.room.floorUniforms)
    else if (c.position.y > 12) this.reflect(WATER_Y, this.water.mirror)
    const u = this.post.u
    u.uInside.value = inRoom ? THREE.MathUtils.smoothstep(26 - c.position.x, 0, 10) * (fr.tower < 1 ? 0.25 : 1) : 0
    u.uFocus.value = Math.max(0.2, fr.close > 0.5 ? c.position.distanceTo(new THREE.Vector3(fr.look.x, 0.8, ROOM.z1 - 1.29)) : dist); u.uAperture.value = fr.aperture; u.uHaze.value = fr.tower < 0.5 ? 0.2 : 1
    // where the sun (or moon) sits on screen, for shafts
    const sp = c.position.clone().addScaledVector(U.uSun.value, 5000).project(c), ahead = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld).dot(U.uSun.value)
    u.uSunAt.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5, inRoom ? 0 : THREE.MathUtils.smoothstep(ahead, 0.15, 0.6))
    this.post.render(this.scene, c, dt, cut)
    this.placeLabels(fr.beacon)
    this.govern(raw)
  }

  private placeLabels(on: number) {
    const v = new THREE.Vector3()
    for (const l of this.labels) {
      if (on < 0.4) { l.el.style.opacity = '0'; continue }
      v.copy(l.at).project(this.cam)
      const ok = v.z < 1 && Math.abs(v.x) < 1 - 130 / innerWidth && Math.abs(v.y) < 0.9
      l.el.style.opacity = ok ? String((on - 0.4) / 0.6) : '0'
      l.el.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px,${((1 - v.y) / 2) * innerHeight}px)`
    }
  }

  /** Drops render resolution when the machine cannot hold a smooth frame rate. */
  private govern(raw: number) {
    if (++this.frames < 90 || raw > 0.4) return
    this.slow = raw > 0.024 ? this.slow + 1 : Math.max(0, this.slow - 0.5)
    if (this.slow > 45 && this.scale > 0.62) { this.scale *= 0.85; this.slow = 0; this.resize() }
  }

  /** Development aid: average milliseconds per frame, GPU flushed. */
  bench(n = 30) { const gl = this.r.getContext(), px = new Uint8Array(4), t = performance.now(); for (let i = 0; i < n; i++) { this.tick(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) } return { ms: (performance.now() - t) / n, scale: this.scale, f: this.f } }
}
