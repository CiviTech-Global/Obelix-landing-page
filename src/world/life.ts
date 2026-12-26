import * as THREE from 'three'
import type { CityData, Props } from './city'
import { NOISE, U, WATER_Y, patch, rand } from './shared'
import type { Water } from './water'

/** Reynolds flocking: separation, alignment, cohesion, plus a leash that keeps the flock over the river. */
export class Flock {
  mesh: THREE.InstancedMesh
  private p: Float32Array; private v: Float32Array; private o = new THREE.Object3D()
  private n: number
  constructor(n: number) {
    this.n = n
    const r = rand(11)
    this.p = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 78 + r() * 16 : (i % 3 === 0 ? 905 : 806) + (r() - 0.5) * 60))
    this.v = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 0 : (r() - 0.5) * 14))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.55, 0, 0, -0.6, -1.35, 0, -0.25, 0, 0, 0.55, 1.35, 0, -0.25, 0, 0, -0.6], 3))
    const ph = new THREE.InstancedBufferAttribute(new Float32Array(n).map(() => r() * 6.28), 1)
    g.setAttribute('aPh', ph)
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: U,
      vertexShader: `uniform float uTime; attribute float aPh;
        void main(){ vec3 p=position; float w=abs(p.x); p.y+=w*sin(uTime*9.+aPh)*.55; p.x*=1.-.12*abs(sin(uTime*9.+aPh));
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.); }`,
      fragmentShader: 'uniform float uNight; void main(){ gl_FragColor=vec4(mix(vec3(1.25,1.22,1.15),vec3(.02),smoothstep(.2,.6,uNight)),1.); }',
    }), n)
    this.mesh.frustumCulled = false
  }
  update(dt: number, t: number) {
    const { p, v, n, o } = this
    // gulls over the river, a hundred-odd metres ahead of the arrival shot
    const cx = 905 + Math.sin(t * 0.21) * 34, cz = 806 + Math.cos(t * 0.16) * 14, cy = 84 + Math.sin(t * 0.27) * 9
    for (let i = 0; i < n; i++) {
      const a = i * 3
      let sx = 0, sy = 0, sz = 0, ax = 0, ay = 0, az = 0, gx = 0, gy = 0, gz = 0, c = 0
      for (let j = 0; j < n; j++) {
        if (j === i) continue
        const b = j * 3, dx = p[a] - p[b], dy = p[a + 1] - p[b + 1], dz = p[a + 2] - p[b + 2], d2 = dx * dx + dy * dy + dz * dz
        if (d2 > 420) continue
        c++; ax += v[b]; ay += v[b + 1]; az += v[b + 2]; gx += p[b]; gy += p[b + 1]; gz += p[b + 2]
        if (d2 < 26) { const k = 1 / (d2 + 0.5); sx += dx * k; sy += dy * k; sz += dz * k }
      }
      if (c) {
        v[a] += ((ax / c - v[a]) * 0.9 + (gx / c - p[a]) * 0.32 + sx * 26) * dt
        v[a + 1] += ((ay / c - v[a + 1]) * 0.9 + (gy / c - p[a + 1]) * 0.32 + sy * 26) * dt
        v[a + 2] += ((az / c - v[a + 2]) * 0.9 + (gz / c - p[a + 2]) * 0.32 + sz * 26) * dt
      }
      v[a] += (cx - p[a]) * 0.11 * dt; v[a + 1] += (cy - p[a + 1]) * 0.35 * dt; v[a + 2] += (cz - p[a + 2]) * 0.11 * dt
      const sp = Math.hypot(v[a], v[a + 1], v[a + 2]) || 1, k = Math.min(17, Math.max(9, sp)) / sp
      for (let q = 0; q < 3; q++) { v[a + q] *= k; p[a + q] += v[a + q] * dt }
      o.position.set(p[a], p[a + 1], p[a + 2]); o.lookAt(p[a] + v[a], p[a + 1] + v[a + 1], p[a + 2] + v[a + 2]); o.updateMatrix()
      this.mesh.setMatrixAt(i, o.matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}


/** Particles whose positions and velocities live in textures and are integrated on the GPU through curl noise. */
class Drift {
  points: THREE.Points
  private rt: THREE.WebGLRenderTarget[]; private i = 0
  private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private sim: THREE.ShaderMaterial; private tP = { value: null as THREE.Texture | null }
  constructor(n: number) {
    const mk = () => new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, count: 2, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    this.rt = [mk(), mk()]
    this.sim = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { ...U, tP: { value: null }, tV: { value: null }, uCam: { value: new THREE.Vector3() }, uDt: { value: 0 }, uInit: { value: 1 } },
      vertexShader: 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `in vec2 vUv; layout(location=0) out vec4 oP; layout(location=1) out vec4 oV; uniform sampler2D tP,tV; uniform vec3 uCam; uniform float uTime,uDt,uInit; ${NOISE}
        const vec3 B=vec3(26.,13.,26.);
        vec3 pot(vec3 p){ return vec3(vnoise3(p),vnoise3(p+31.4),vnoise3(p+67.1)); }
        vec3 curl(vec3 p){ const float e=.08; vec3 dx=pot(p+vec3(e,0.,0.))-pot(p-vec3(e,0.,0.)),dy=pot(p+vec3(0.,e,0.))-pot(p-vec3(0.,e,0.)),dz=pot(p+vec3(0.,0.,e))-pot(p-vec3(0.,0.,e)); return vec3(dy.z-dz.y,dz.x-dx.z,dx.y-dy.x)/(2.*e); }
        void main(){ vec3 s=vec3(h21(vUv*91.3),h21(vUv*57.7+3.),h21(vUv*33.9+7.)); vec4 p=texture(tP,vUv); vec3 v=texture(tV,vUv).xyz; if(uInit>.5){ p=vec4(uCam+(s*2.-1.)*B,s.x); v=vec3(0.); }
          vec3 want=curl(p.xyz*.11+vec3(0.,uTime*.05,0.))*1.5+vec3(.7,-.10-.12*s.y,.25); v+=(want-v)*min(uDt*1.8,1.); p.xyz+=v*uDt; if(p.y<.12){ p.y=.12; v.y=abs(v.y)*.4+.3*step(.6,vnoise(p.xz*.2+uTime*.4)); }
          vec3 r=p.xyz-uCam; p.xyz=uCam+mod(r+B,2.*B)-B; p.y=max(p.y,.12); oP=p; oV=vec4(v,1.); }`,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sim); quad.frustumCulled = false; this.scene.add(quad)
    const g = new THREE.BufferGeometry(), a = new Float32Array(n * n * 3); for (let k = 0; k < n * n; k++) { a[k * 3] = ((k % n) + 0.5) / n; a[k * 3 + 1] = (Math.floor(k / n) + 0.5) / n }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3))
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, tP: this.tP, uH: { value: 800 } },
      vertexShader: `uniform sampler2D tP; uniform vec3 uSun,uSunColor; uniform float uNight,uH; varying vec4 vC; void main(){ vec4 p=texture2D(tP,position.xy); vec4 mv=viewMatrix*vec4(p.xyz,1.); gl_Position=projectionMatrix*mv; float d=-mv.z; vec3 V=normalize(p.xyz-cameraPosition); float b=pow(max(dot(V,uSun),0.),4.);
        float sz=uH*(.011+.016*p.w)/max(d,.3); gl_PointSize=clamp(sz,1.,14.); vC=vec4(vec3(.95,.97,1.)*.75+uSunColor*(.35+1.8*b),min(sz,1.)*.62*smoothstep(26.,16.,d)*smoothstep(.6,2.,d)*(1.-smoothstep(.35,.6,uNight))); }`,
      fragmentShader: 'varying vec4 vC; void main(){ vec2 q=gl_PointCoord-.5; float d=length(q)*2.; float a=smoothstep(1.,.0,d); a*=.55+.45*step(.0,sin(atan(q.y,q.x)*9.)); if(a*vC.a<.01) discard; gl_FragColor=vec4(vC.rgb,a*vC.a); }',
    }))
    this.points.frustumCulled = false
  }
  step(r: THREE.WebGLRenderer, cam: THREE.Vector3, dt: number) {
    const u = this.sim.uniforms, a = this.rt[this.i], b = this.rt[(this.i ^= 1)]
    u.tP.value = a.textures[0]; u.tV.value = a.textures[1]; (u.uCam.value as THREE.Vector3).copy(cam); u.uDt.value = dt
    r.setRenderTarget(b); r.render(this.scene, this.cam); this.tP.value = b.textures[0]; u.uInit.value = 0
  }
  compile(r: THREE.WebGLRenderer) { r.setRenderTarget(this.rt[0]); return r.compileAsync(this.scene, this.cam) }
}

const pairs = (a: number[]) => { const o: THREE.Vector2[] = []; for (let k = 0; k + 1 < a.length; k += 2) o.push(new THREE.Vector2(a[k] / 10, a[k + 1] / 10)); return o }
/** Constant-speed travel along a polyline. */
class Path {
  private at: number[] = [0]; length = 0
  constructor(private p: THREE.Vector2[]) { for (let i = 1; i < p.length; i++) this.at.push((this.length += p[i].distanceTo(p[i - 1]))) }
  sample(s: number, out: THREE.Vector2) { const { at, p } = this; s = Math.min(this.length - 0.01, Math.max(0, s)); let i = 1; while (at[i] < s) i++; return out.lerpVectors(p[i - 1], p[i], (s - at[i - 1]) / (at[i] - at[i - 1] || 1)) }
}

const RIDE = `varying vec3 vPaint; `
export class Life {
  group = new THREE.Group()
  readonly flock: Flock
  readonly drift: Drift
  private trains: { path: Path; at: number; dir: number; speed: number }[] = []
  private trainMesh: THREE.InstancedMesh
  private boats: { mesh: THREE.InstancedMesh; id: number; at: number; dir: number; speed: number; side: number; size: number }[] = []
  private channel: Path
  private o = new THREE.Object3D(); private a = new THREE.Vector2(); private b = new THREE.Vector2()

  constructor(data: CityData, props: Props, private water: Water, low: boolean) {
    const r = rand(17), g = this.group
    this.flock = new Flock(low ? 60 : 130); g.add(this.flock.mesh)
    this.drift = new Drift(low ? 24 : 56); g.add(this.drift.points)

    // ---- traffic: the vertex shader drives every car along its street
    const lanes = data.lanes.map(([w, ...c]) => ({ w, a: new THREE.Vector2(c[0] / 10, c[1] / 10), b: new THREE.Vector2(c[2] / 10, c[3] / 10) }))
    const reach = (l: (typeof lanes)[number]) => { const d = (x: number, z: number) => { const ab = l.b.clone().sub(l.a), t = Math.min(1, Math.max(0, new THREE.Vector2(x, z).sub(l.a).dot(ab) / ab.lengthSq())); return l.a.clone().addScaledVector(ab, t).distanceTo(new THREE.Vector2(x, z)) }; return Math.min(d(0, 0), d(420, 800), d(800, 800)) }
    const from: number[] = [], to: number[] = [], mv: number[] = [], paint: number[] = []
    const PAINT = [0xf4f4f0, 0xf4f4f0, 0x20242a, 0x20242a, 0xb8bec4, 0x8a9299, 0xb3201c, 0x1c4f8f, 0x0f6b6b, 0xe8e2d2].map((c) => new THREE.Color(c)), taxi = new THREE.Color(0xffb400)
    for (const l of lanes) {
      const d = reach(l); if (d > (low ? 260 : 620)) continue
      const L = l.a.distanceTo(l.b), n = Math.min(26, Math.round((L / 46) * (l.w > 12 ? 1.5 : 0.8) * (0.5 + r()))), ux = (l.b.x - l.a.x) / L, uz = (l.b.y - l.a.y) / L
      for (let k = 0; k < n; k++) {
        const dir = r() > 0.5 ? 1 : -1, off = -dir * l.w * (l.w > 12 && r() > 0.5 ? 0.36 : 0.15) , A = dir > 0 ? l.a : l.b, B = dir > 0 ? l.b : l.a, x = uz * off, z = -ux * off, c = r() > 0.86 ? taxi : PAINT[Math.floor(r() * PAINT.length)]
        from.push(A.x + x, A.y + z); to.push(B.x + x, B.y + z); mv.push(k / n + r() * 0.04, (7 + (l.w > 12 ? 4 : 1) + (dir > 0 ? 0.6 : 0)) / L); paint.push(c.r, c.g, c.b)
      }
    }
    const cg = new THREE.InstancedBufferGeometry(); cg.index = props.car.index; for (const k of ['position', 'normal', 'aCol']) cg.setAttribute(k, props.car.getAttribute(k))
    cg.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(from), 2)); cg.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(to), 2)); cg.setAttribute('aM', new THREE.InstancedBufferAttribute(new Float32Array(mv), 2)); cg.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(paint), 3))
    cg.instanceCount = mv.length / 2
    const cars = new THREE.Mesh(cg, patch(new THREE.MeshPhysicalMaterial({ roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 }), 'car', {
      out: true, common: `${RIDE}
        #ifdef IS_VERT
          attribute vec2 aA,aB,aM; attribute vec3 aP;
        #endif`,
      place: `vPaint=aP; float tt=fract(aM.x+uTime*aM.y); vec2 rd_=normalize(aB-aA), c_=mix(aA,aB,tt); float k_=smoothstep(0.,.012,tt)*smoothstep(1.,.988,tt); mat3 R_=mat3(rd_.x,0.,rd_.y, 0.,1.,0., -rd_.y,0.,rd_.x);
        wp_=vec4(R_*(transformed*k_)+vec3(c_.x,.1,c_.y),1.); wn_=R_*objectNormal;`,
      color: '{ float pt=floor(vCol.b*4.+.5); diffuseColor.rgb=pt<.5?vPaint:(pt<1.5?vec3(.015,.02,.024):(pt<2.5?vec3(.02):(pt<3.5?vec3(.9):vec3(.55,.02,.01)))); }',
      surface: 'if(vCol.b>.4&&vCol.b<.6) roughnessFactor=.9; else if(vCol.b>.1&&vCol.b<.4) roughnessFactor=.05;',
      emissive: '{ float pt=floor(vCol.b*4.+.5); float n=smoothstep(.4,.62,uNight); totalEmissiveRadiance+=(pt>3.5?vec3(3.2,.10,.05):(pt>2.5?blackbody(4300.)*9.:vec3(0.)))*mix(.04,1.,n); }',
    })); cars.frustumCulled = false; g.add(cars)

    // ---- the 'L'
    const lines = [...data.rails].map((l) => new Path(pairs(l))).sort((x, y) => y.length - x.length).slice(0, 4)
    for (const path of lines) for (let k = 0; k < Math.max(1, Math.round(path.length / 1500)); k++) this.trains.push({ path, at: r() * path.length, dir: k % 2 ? -1 : 1, speed: 11 + r() * 3 })
    this.trainMesh = new THREE.InstancedMesh(props.lcar, patch(new THREE.MeshPhysicalMaterial({ roughness: 0.3, metalness: 0.75, clearcoat: 0.4, envMapIntensity: 1.1 }), 'lcar', { out: true,
      color: '{ float pt=floor(vCol.b*4.+.5); diffuseColor.rgb=pt<.5?vec3(.74,.77,.79)*(.86+.14*step(.5,fract(vLocal.y*9.))*step(vLocal.y,1.9)):(pt<1.5?vec3(.02,.03,.035):(pt<2.5?vec3(.06):vec3(.05,.22,.62))); }', surface: 'if(vCol.b>.1){ metalnessFactor=0.; roughnessFactor=vCol.b<.4?.06:.6; }',
      emissive: 'totalEmissiveRadiance+=blackbody(4600.)*step(.1,vCol.b)*step(vCol.b,.4)*mix(.10,1.9,smoothstep(.35,.62,uNight));' }), this.trains.length * 4)
    this.trainMesh.frustumCulled = false; this.trainMesh.castShadow = false; g.add(this.trainMesh)

    // ---- boats up and down the main stem
    this.channel = new Path(pairs(data.channel))
    const boat = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.1, side: THREE.DoubleSide }), 'boat', { out: true,
      color: '{ float pt=floor(vCol.b*4.+.5); diffuseColor.rgb=pt<.5?mix(vec3(.93,.93,.90),vec3(.02,.20,.33),step(vLocal.y,.42)):(pt<1.5?vec3(.02,.035,.045):vec3(.96,.45,.06)); }', surface: 'if(vCol.b>.1&&vCol.b<.4) roughnessFactor=.06;', emissive: 'totalEmissiveRadiance+=blackbody(3000.)*step(.1,vCol.b)*step(vCol.b,.4)*1.6*smoothstep(.35,.62,uNight);' })
    const fleet = [[props.tour, 3, 3.4, 4.2], [props.yacht, 5, 5.2, 2.4]] as const
    fleet.forEach(([geo, n, speed, size]) => {
      const mesh = new THREE.InstancedMesh(geo, boat, n); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; g.add(mesh)
      for (let id = 0; id < n; id++) this.boats.push({ mesh, id, at: this.channel.length * (0.04 + (id + (size > 3 ? 0.12 : 0.55)) / n * 0.62), dir: id % 2 ? -1 : 1, speed: speed * (0.85 + r() * 0.3), side: (id % 2 ? 1 : -1) * (9 + r() * 6), size })
    })
  }

  update(dt: number, t: number, river: boolean) {
    const { o, a, b } = this
    let i = 0
    for (const tr of this.trains) {
      tr.at += tr.dir * tr.speed * dt; if (tr.at > tr.path.length + 70) tr.at = -70; if (tr.at < -70) tr.at = tr.path.length + 70
      for (let k = 0; k < 4; k++) {
        const s = tr.at - tr.dir * k * 15.1; tr.path.sample(s - 5, a); tr.path.sample(s + 5, b)
        o.position.set((a.x + b.x) / 2, 6.5, (a.y + b.y) / 2); o.rotation.set(0, -Math.atan2(b.y - a.y, b.x - a.x), 0); o.scale.setScalar(s < 0 || s > tr.path.length ? 1e-4 : 1); o.updateMatrix(); this.trainMesh.setMatrixAt(i++, o.matrix)
      }
    }
    this.trainMesh.instanceMatrix.needsUpdate = true
    if (!river) return
    this.boats.forEach((c, k) => {
      c.at += c.dir * c.speed * dt; if (c.at > this.channel.length - 20) c.dir = -1; if (c.at < 20) c.dir = 1
      this.channel.sample(c.at - 14, a); this.channel.sample(c.at + 14, b); const dx = b.x - a.x, dz = b.y - a.y, L = Math.hypot(dx, dz) || 1, x = (a.x + b.x) / 2 - (dz / L) * c.side, z = (a.y + b.y) / 2 + (dx / L) * c.side
      o.position.set(x, WATER_Y + 0.12 * Math.sin(t * 1.1 + k), z); o.rotation.set(0.018 * Math.sin(t * 0.9 + k * 2), -Math.atan2(dz * c.dir, dx * c.dir), 0.012 * Math.sin(t * 1.3 + k)); o.scale.setScalar(1); o.updateMatrix(); c.mesh.setMatrixAt(c.id, o.matrix); c.mesh.instanceMatrix.needsUpdate = true
      this.water.wakes[k].set(x + (dx / L) * c.dir * c.size * 1.6, z + (dz / L) * c.dir * c.size * 1.6, 0.035 * c.speed * 0.3, c.size * 0.75)
    })
  }
}
