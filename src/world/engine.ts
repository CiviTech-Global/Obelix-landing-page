import * as THREE from 'three'
export { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Palette } from '../palettes'
import { City, skyMaterial } from './city'
import { Post } from './post'
import { HERO, Room, type Layout, type Props } from './room'
import { ROOM, SUN, U } from './shared'
import { SHOTS, sample, type Frame, type Shot, type ShotId } from './shots'

export interface Label { el: HTMLElement; at: THREE.Vector3 }
const damp = THREE.MathUtils.damp, lerp = THREE.MathUtils.lerp
const asset = (p: string) => import.meta.env.BASE_URL + p

export class World {
  private r: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private cam = new THREE.PerspectiveCamera(40, 1, 0.5, 3200)
  private mirror = new THREE.PerspectiveCamera()
  private mirrorRT: THREE.WebGLRenderTarget
  private post: Post
  private city!: City
  private room!: Room
  private sun = new THREE.DirectionalLight(0xffb067, 5)
  private hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1)
  private envs: { pm: THREE.Texture; cube: THREE.Texture }[] = []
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
    const tick = <T,>(p: Promise<T>) => p.then((v) => { onProgress((++done / 5) * 0.3); return v })
    const [props, cloth, data, flow] = await Promise.all([
      tick(gl.loadAsync(asset('models/props.glb'))), tick(gl.loadAsync(asset('models/cloth.glb'))),
      tick(fetch(asset('data/city.json')).then((r) => r.json())), tick(new THREE.TextureLoader().loadAsync(asset('data/river.png'))),
      tick(document.fonts.load('500 150px "Imbue Variable"').catch(() => [])),
    ])
    const P: Props = {}
    for (const g of [props, cloth]) g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) P[g === cloth ? 'tablecloth' : m.name] = m.geometry })
    this.city = new City(data, flow, this.low ? 60 : 130, '"Imbue Variable", serif')
    this.room = new Room(P, this.low ? 500 : 1600)
    this.city.riverUniforms.tReflect.value = this.room.floorUniforms.tReflect.value = this.mirrorRT.texture
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMaterial()); sky.frustumCulled = false; sky.renderOrder = -1
    this.scene.add(sky, this.city.group, this.room.group)
    // A blank environment of the final size, so materials compile once in their final form.
    const size = this.low ? 128 : 256, blank = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType }), pg = new THREE.PMREMGenerator(this.r)
    const pm = pg.fromCubemap(blank.texture).texture; pg.dispose()
    this.envs = [{ pm, cube: blank.texture }, { pm, cube: blank.texture }]
    this.resize(); this.setInside(1); this.setNight(0)
    this.cam.position.set(20, 3, 3); this.cam.updateMatrixWorld()
    this.r.setRenderTarget(this.post.main)
    const world = this.r.compileAsync(this.scene, this.cam)
    await Promise.all([world, this.post.compile()])
    onProgress(0.55); await new Promise(requestAnimationFrame)
    this.bakeEnv(0); this.bakeEnv(1); onProgress(0.9); await new Promise(requestAnimationFrame)
    onProgress(1)
  }

  private bakeEnv(night: number) {
    const rt = new THREE.WebGLCubeRenderTarget(this.low ? 128 : 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    const cc = new THREE.CubeCamera(0.1, 900, rt); cc.position.set(0.1, 1.75, 7.4)
    this.setNight(night); this.room.update(0, 0, night, 0, 0); this.room.floorUniforms.uReflectOn.value = 0; this.city.river.visible = false; this.room.hero.visible = false
    this.r.shadowMap.needsUpdate = true; this.scene.add(cc); cc.updateMatrixWorld(true); cc.update(this.r, this.scene); this.scene.remove(cc)
    const pg = new THREE.PMREMGenerator(this.r), pm = pg.fromCubemap(rt.texture).texture; pg.dispose()
    this.envs[night] = { pm, cube: rt.texture }
    this.room.floorUniforms.uReflectOn.value = 1; this.city.river.visible = true; this.room.hero.visible = true
  }

  private setNight(n: number) {
    U.uNight.value = n
    const k = 1 - THREE.MathUtils.smoothstep(n, 0.25, 0.9)
    U.uSunColor.value.setRGB(1, lerp(0.5, 0.63, k), lerp(0.2, 0.34, k)).multiplyScalar(lerp(0.4, 1.35, k))
    this.sun.color.setRGB(1, lerp(0.5, 0.66, k), lerp(0.26, 0.38, k)); this.sun.intensity = 8.5 * k
    const inn = this.inside === 1
    this.hemi.color.setRGB(lerp(0.2, 0.95, k), lerp(0.24, 0.72, k), lerp(0.28, 0.62, k)); this.hemi.groundColor.setRGB(0.22, 0.16, 0.12)
    this.hemi.intensity = inn ? lerp(0.1, 0.34, k) : lerp(0.35, 1.05, k)
    const env = this.envs[n > 0.5 ? 1 : 0]
    if (env) { this.scene.environment = env.pm; this.scene.environmentIntensity = inn ? 0.85 : 0.6; this.room.glass.uniforms.tEnv.value = env.cube }
  }

  /** One sun, two jobs: city-wide shadows outside, crisp window-grid shadows inside. */
  private setInside(v: 0 | 1, table = false) {
    const zone = v ? (table ? 2 : 1) : 0
    if (zone === this.zone) return
    this.zone = zone; this.inside = v
    const c = this.sun.shadow.camera, t = this.sun.target.position
    if (v) { const e = table ? 1.7 : 15; if (table) t.set(HERO.x, 0.8, HERO.z); else t.set(-2, 1.5, 2); c.left = -e; c.right = e; c.bottom = table ? -e : -6.5; c.top = table ? e : 6.5; c.near = 1; c.far = 70; this.sun.position.copy(t).addScaledVector(SUN, 34); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.012 }
    else { t.set(-20, 0, 10); c.left = c.bottom = -420; c.right = c.top = 420; c.near = 10; c.far = 1700; this.sun.position.copy(t).addScaledVector(SUN, 800); this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.6 }
    c.updateProjectionMatrix(); this.sun.target.updateMatrixWorld()
    this.city.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.cast === undefined) m.userData.cast = m.castShadow; if (m.isMesh) m.castShadow = v ? false : m.userData.cast })
    this.r.shadowMap.needsUpdate = true
  }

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
    this.room.floor.visible = this.city.river.visible = false
    this.r.setRenderTarget(this.mirrorRT); this.r.clear(); this.r.render(this.scene, m)
    this.room.floor.visible = this.city.river.visible = true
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

    // camera
    const c = this.cam, vw = innerWidth, vh = innerHeight, aspect = vw / vh, wide = aspect > 1
    this.lean.x = damp(this.lean.x, this.still ? 0 : this.pointer.x, 2.5, dt); this.lean.y = damp(this.lean.y, this.still ? 0 : this.pointer.y, 2.5, dt)
    const dist = fr.pos.distanceTo(fr.look), sway = dist * 0.022
    c.position.copy(fr.pos)
    const right = new THREE.Vector3().subVectors(fr.look, fr.pos).cross(c.up).normalize()
    if (!this.still) { c.position.addScaledVector(right, this.lean.x * sway + Math.sin(t * 0.21) * sway * 0.25); c.position.y += -this.lean.y * sway * 0.5 + Math.sin(t * 0.27) * sway * 0.12 }
    c.up.set(0, 1, 0); c.lookAt(fr.look)
    c.fov = wide ? fr.fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fr.fov) / 2) * Math.min(1.75, 0.62 / aspect + 0.3)))
    const near = (c.position.y < 6 && c.position.x < 24) || fr.tower < 1
    const inRoom = near && Math.abs(c.position.x + 2) < 26 ? 1 : 0
    c.near = inRoom && c.position.y < 6 ? 0.06 : 0.8
    const s = wide ? fr.shift : 0
    c.setViewOffset(vw, vh, -s * vw, wide ? 0 : fr.shift ? vh * 0.14 : 0, vw, vh) // also sets the aspect ratio
    c.updateProjectionMatrix(); c.updateMatrixWorld()

    // state
    this.setInside(inRoom && fr.night < 0.95 && fr.beacon < 0.5 ? 1 : 0, fr.close > 0.55)
    this.setNight(fr.night)
    this.city.tower.visible = this.room.lid.visible = fr.tower > 0.03; this.city.tower.scale.y = Math.max(0.001, fr.tower)
    this.city.setBeacon(fr.beacon)
    this.room.update(this.still ? 1 : dt, t, fr.night, fr.lift, fr.close)
    const roomSeen = c.position.length() < 60 || fr.tower < 1
    this.room.group.visible = roomSeen
    const skyline = this.f < 1.4
    this.city.flock.mesh.visible = skyline; if (skyline) this.city.flock.update(dt, t)
    if (Math.abs(fr.lift - this.lastLift) > 0.002 || performance.now() < this.animUntil || this.frames < 3) { this.r.shadowMap.needsUpdate = true; this.lastLift = fr.lift }

    if (inRoom) this.reflect(0, this.room.floorUniforms)
    else this.reflect(-0.55, this.city.riverUniforms)
    const u = this.post.u
    u.uInside.value = inRoom ? THREE.MathUtils.smoothstep(26 - c.position.x, 0, 10) * (fr.tower < 1 ? 0.25 : 1) : 0
    u.uFocus.value = Math.max(0.2, fr.close > 0.5 ? c.position.distanceTo(new THREE.Vector3(fr.look.x, 0.8, ROOM.z1 - 1.29)) : dist); u.uAperture.value = fr.aperture; u.uHaze.value = fr.tower < 0.5 ? 0.2 : 1
    this.post.render(this.scene, c)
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
    if (this.slow > 45 && this.scale > 0.5) { this.scale *= 0.85; this.slow = 0; this.resize() }
  }

  /** Development aid: average milliseconds per frame, GPU flushed. */
  bench(n = 30) { const gl = this.r.getContext(), px = new Uint8Array(4), t = performance.now(); for (let i = 0; i < n; i++) { this.tick(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) } return { ms: (performance.now() - t) / n, scale: this.scale, f: this.f } }
}
