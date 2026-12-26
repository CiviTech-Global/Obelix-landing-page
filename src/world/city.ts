import * as THREE from 'three'
import { NOISE, ROOM, U, patch, rand, withCol } from './shared'

interface CityData { buildings: number[][]; roads: number[][]; trees: number[] }

const EXTENT = 900

/** Extruded footprints. aFac = (metres along the facade, per-building seed, building top). */
function extrude(list: { ring: [number, number][]; h: number; base: number; seed: number }[]) {
  const pos: number[] = [], nor: number[] = [], fac: number[] = [], idx: number[] = []
  for (const { ring: r0, h, base, seed } of list) {
    const a = r0.reduce((s, p, i) => { const q = r0[(i + 1) % r0.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)
    const ring = a < 0 ? [...r0].reverse() : r0
    let u = 0
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]
      const dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz)
      if (len < 0.05) return
      const n = pos.length / 3
      pos.push(p[0], base, p[1], q[0], base, q[1], q[0], h, q[1], p[0], h, p[1])
      for (let k = 0; k < 4; k++) nor.push(dz / len, 0, -dx / len)
      fac.push(u, seed, h, u + len, seed, h, u + len, seed, h, u, seed, h)
      idx.push(n, n + 2, n + 1, n, n + 3, n + 2)
      u += len
    })
    const n = pos.length / 3
    for (const p of ring) { pos.push(p[0], h, p[1]); nor.push(0, 1, 0); fac.push(0, seed, h) }
    for (const t of THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), [])) idx.push(n + t[2], n + t[1], n + t[0])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('aFac', new THREE.Float32BufferAttribute(fac, 3))
  g.setIndex(idx)
  return withCol(g)
}

const facadeMaterial = () =>
  patch(new THREE.MeshStandardMaterial({ roughness: 0.85, envMapIntensity: 0.5 }), 'facade', {
    common: `
      varying vec3 vFac;
      #ifdef IS_VERT
      attribute vec3 aFac;
      #endif
      float glassMask, litMask; vec3 litColor;`,
    vertex: 'vFac=aFac;',
    color: `
      { float s=h21(vec2(vFac.y,3.1)), s2=h21(vec2(vFac.y,8.7)), s3=h21(vec2(vFac.y,1.9));
        vec3 brick=mix(vec3(.30,.135,.095),vec3(.42,.30,.22),s2), stone=mix(vec3(.50,.46,.41),vec3(.26,.27,.27),s2), glass=vec3(.10,.13,.13);
        vec3 wall=s<.5?brick:(s<.84?stone:glass);
        float roof=step(.5,vWNormal.y);
        vec2 cell=vec2(mix(1.7,3.4,s3),3.3); vec2 q=vec2(vFac.x,vWPos.y)/cell; vec2 id=floor(q), f=fract(q); vec2 w=fwidth(q)+1e-4;
        vec2 m=s<.84?vec2(.24,.2):vec2(.05,.08);
        vec2 e=smoothstep(m-w,m+w,f)*smoothstep(m-w,m+w,1.-f);
        float win=e.x*e.y*(1.-roof)*step(vWPos.y,vFac.z-.8);
        float far=clamp(max(w.x,w.y)*1.4-.35,0.,1.);
        win=mix(win,(1.-2.*m.x)*(1.-2.*m.y)*.8*(1.-roof),far);
        float r=h21(id+vFac.y*17.3);
        float open=mix(.16,.5,s2)*mix(.35,1.,uNight);
        litMask=mix(step(1.-open,r),open*.7,far)*win; glassMask=win;
        float warm=h21(id*1.7+vFac.y);
        litColor=mix(vec3(1.,.55,.22),vec3(1.,.78,.50),warm);
        litColor*=.35+.9*h21(id+4.4)*(.6+.4*f.y);
        float grime=fbm(vec2(vFac.x*.23,vWPos.y*.08)+vFac.y);
        wall*=.62+.6*grime; wall*=mix(.55,1.,smoothstep(0.,9.,vWPos.y));
        wall=mix(wall,vec3(.13,.125,.12)*(.7+.5*vnoise(vWPos.xz*.3)),roof);
        diffuseColor.rgb=mix(wall,vec3(.03,.04,.045),win);
      }`,
    surface: 'roughnessFactor=mix(roughnessFactor,.16,glassMask); metalnessFactor=glassMask*.55;',
    emissive: 'totalEmissiveRadiance+=litColor*litColor*litMask*mix(.55,1.75,uNight);',
  })

/** Recursive branching (a stochastic fractal) with alpha-masked leaf clusters at the tips. */
function fractalTree(seed: number) {
  const r = rand(seed)
  const bp: number[] = [], bn: number[] = [], bi: number[] = []
  const lp: number[] = [], ln: number[] = [], lu: number[] = [], li: number[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const branch = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
    const q = p.clone().addScaledVector(d, len)
    const s1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up).normalize()
    const s2 = new THREE.Vector3().crossVectors(d, s1)
    const n = bp.length / 3, S = depth > 2 ? 6 : 3
    for (const [o, w] of [[p, rad], [q, rad * 0.68]] as const)
      for (let k = 0; k < S; k++) {
        const a = (k / S) * Math.PI * 2
        const v = s1.clone().multiplyScalar(Math.cos(a)).addScaledVector(s2, Math.sin(a))
        bp.push(o.x + v.x * w, o.y + v.y * w, o.z + v.z * w); bn.push(v.x, v.y, v.z)
      }
    for (let k = 0; k < S; k++) { const l = (k + 1) % S; bi.push(n + k, n + l, n + S + l, n + k, n + S + l, n + S + k) }
    if (depth <= 1)
      for (let k = 0; k < (depth ? 1 : 2); k++) {
        const c = q.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.7))
        const a = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
        const b = new THREE.Vector3().crossVectors(a, up).normalize(), t = new THREE.Vector3().crossVectors(a, b)
        const sz = 0.75 + r() * 0.5, m = lp.length / 3
        for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          lp.push(c.x + (b.x * x + t.x * y) * sz, c.y + (b.y * x + t.y * y) * sz, c.z + (b.z * x + t.z * y) * sz)
          const o = c.clone().sub(new THREE.Vector3(0, 4.6, 0)).normalize(); ln.push(o.x, o.y, o.z); lu.push(x * 0.5 + 0.5, y * 0.5 + 0.5)
        }
        li.push(m, m + 1, m + 2, m, m + 2, m + 3)
      }
    if (!depth) return
    const kids = depth > 3 ? 3 : 2 + (r() > 0.6 ? 1 : 0)
    for (let k = 0; k < kids; k++) {
      const az = (k / kids) * Math.PI * 2 + r() * 1.6, tilt = 0.42 + r() * 0.34
      const v = d.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(s1, Math.sin(tilt) * Math.cos(az)).addScaledVector(s2, Math.sin(tilt) * Math.sin(az))
      v.y += 0.12
      branch(q, v.normalize(), len * (0.68 + r() * 0.14), rad * 0.64, depth - 1)
    }
  }
  branch(new THREE.Vector3(), new THREE.Vector3(0.03, 1, 0.02).normalize(), 2.5, 0.16, 5)
  const make = (p: number[], n: number[], i: number[], u?: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))
    if (u) g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2))
    g.setIndex(i); return withCol(g)
  }
  return { wood: make(bp, bn, bi), leaf: make(lp, ln, li, lu) }
}

function leafMask() {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const x = c.getContext('2d')!, r = rand(5)
  x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#fff'
  for (let i = 0; i < 34; i++) {
    x.save(); const a = r() * 6.28, d = Math.sqrt(r()) * 50
    x.translate(64 + Math.cos(a) * d, 64 + Math.sin(a) * d); x.rotate(r() * 6.28)
    x.beginPath(); x.moveTo(0, -11); x.quadraticCurveTo(8, -1, 0, 11); x.quadraticCurveTo(-8, -1, 0, -11); x.fill(); x.restore()
  }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; return t
}

/** Reynolds flocking: separation, alignment, cohesion, plus a leash that keeps the flock over the river. */
class Flock {
  mesh: THREE.InstancedMesh
  private p: Float32Array; private v: Float32Array; private o = new THREE.Object3D()
  private n: number
  constructor(n: number) {
    this.n = n
    const r = rand(11)
    this.p = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 108 + r() * 16 : (i % 3 === 0 ? -350 : 60) + (r() - 0.5) * 60))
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
      fragmentShader: 'uniform float uNight; void main(){ gl_FragColor=vec4(mix(vec3(.045,.03,.025),vec3(.01),uNight),1.); }',
    }), n)
    this.mesh.frustumCulled = false
  }
  update(dt: number, t: number) {
    const { p, v, n, o } = this
    // in the open sky ahead of the arrival shot, a hundred-odd metres out
    const cx = -354 + Math.sin(t * 0.21) * 34, cz = 60 + Math.cos(t * 0.16) * 30, cy = 116 + Math.sin(t * 0.27) * 7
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

export const skyMaterial = () => new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: U,
  vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }',
  fragmentShader: `uniform float uTime,uNight; uniform vec3 uDisc,uSunColor,uDeep,uInk,uAccent; varying vec3 vD; ${NOISE}
    void main(){ vec3 d=normalize(vD); float h=max(d.y,0.); float s=max(dot(d,uDisc),0.);
      vec3 day=mix(vec3(.74,.30,.11),vec3(.36,.22,.19),smoothstep(0.,.17,h)); day=mix(day,vec3(.055,.10,.12),smoothstep(.08,.5,h));
      day=mix(day,uAccent*.22,.16); day+=uSunColor*(pow(s,7.)*.20+pow(s,60.)*.55+pow(s,700.)*1.6);
      vec3 night=mix(mix(uDeep*.55,vec3(.10,.06,.045),.5),uInk*.35,smoothstep(0.,.42,h));
      vec2 q=d.xz/(d.y+.16)*1.25+uTime*.004; float w=fbm(q+fbm(q*1.7)*1.4); float cl=smoothstep(.46,.8,w)*smoothstep(.015,.2,d.y);
      vec3 lit=mix(vec3(.20,.12,.12),vec3(1.25,.52,.20),pow(s,3.)*.85+smoothstep(.8,.5,w)*.3);
      day=mix(day,lit,cl*.75); night=mix(night,night*1.7+.004,cl*.6);
      vec3 sd=floor(d*260.); float st=step(.9985,h31(sd))*h31(sd+3.)*smoothstep(.1,.4,h)*(1.-cl);
      night+=st*.8;
      vec3 c=mix(day,night,uNight); c+=uSunColor*smoothstep(.99935,.99965,s)*26.*(1.-uNight)*(1.-cl*.6);
      gl_FragColor=vec4(c,1.); }`,
})

export function signTexture(font: string) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 192
  const x = c.getContext('2d')!; x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 192)
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `500 150px ${font}`
  if ('letterSpacing' in x) (x as unknown as { letterSpacing: string }).letterSpacing = '34px'
  x.fillText('OBÉLIX', 530, 104)
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t
}

export class City {
  group = new THREE.Group()
  /** upper floors of the real 400 W Huron; scale.y lifts them off for the plan view */
  tower: THREE.Mesh
  river: THREE.Mesh
  flock: Flock
  private beacon: THREE.Mesh
  readonly riverUniforms = { tReflect: { value: null as THREE.Texture | null }, uReflectM: { value: new THREE.Matrix4() }, tFlow: { value: null as THREE.Texture | null } }

  constructor(data: CityData, flow: THREE.Texture, birds: number, font: string) {
    const g = this.group
    flow.colorSpace = THREE.NoColorSpace; flow.minFilter = flow.magFilter = THREE.LinearFilter; flow.flipY = false
    this.riverUniforms.tFlow.value = flow

    const fac = facadeMaterial()
    const fc = fac.onBeforeCompile
    fac.onBeforeCompile = (s, r) => { fc.call(fac, s, r); s.vertexShader = '#define IS_VERT\n' + s.vertexShader }
    const list = data.buildings.map((b, i) => {
      const ring: [number, number][] = []
      for (let k = 2; k < b.length; k += 2) ring.push([b[k] / 10, b[k + 1] / 10])
      return { ring, h: b[0] / 10, base: b[1] / 10, seed: (i * 0.6180339) % 1 }
    })
    // the rest of our own block's ground floor, around the dining room
    const { x0, x1, z0, z1, h } = ROOM
    list.push({ ring: [[-37.5, -18.5], [x0 - 0.4, -18.5], [x0 - 0.4, z1 + 0.15], [-37.5, z1 + 0.15]], h: h + 0.3, base: 0, seed: 0.31 })
    list.push({ ring: [[x0 - 0.4, -18.5], [x1 + 0.15, -18.5], [x1 + 0.15, z0 - 0.4], [x0 - 0.4, z0 - 0.4]], h: h + 0.3, base: 0, seed: 0.31 })
    const blocks = new THREE.Mesh(extrude(list), fac)
    blocks.castShadow = blocks.receiveShadow = true
    this.tower = new THREE.Mesh(extrude([{ ring: [[-37.5, -18.5], [x1 + 0.15, -18.5], [x1 + 0.15, z1 + 0.15], [-37.5, z1 + 0.15]], h: 44, base: 0.02, seed: 0.31 }]), fac)
    this.tower.position.y = h + 0.3; this.tower.castShadow = this.tower.receiveShadow = true
    g.add(blocks, this.tower)

    // ground with the river and the dining room cut out
    const flowU = { tFlow: this.riverUniforms.tFlow }
    const ground = new THREE.Mesh(withCol(new THREE.PlaneGeometry(2600, 2600).rotateX(-Math.PI / 2)), patch(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.3 }), 'ground', {
      uniforms: flowU, common: `uniform sampler2D tFlow; float sdfAt(vec2 p){ vec2 u=p/${(EXTENT * 2).toFixed(1)}+.5; return all(lessThan(abs(u-.5),vec2(.499)))?texture2D(tFlow,u).r*2.-1.:-1.; }`,
      mask: `if(sdfAt(vWPos.xz)>.0) discard; if(vWPos.x>${x0.toFixed(1)}&&vWPos.x<${x1.toFixed(1)}&&vWPos.z>${z0.toFixed(1)}&&vWPos.z<${z1.toFixed(1)}) discard;`,
      color: `float gn=fbm(vWPos.xz*.05), gf=vnoise(vWPos.xz*2.2); float near=1.-smoothstep(25.,70.,length(vWPos.xz));
        diffuseColor.rgb=mix(vec3(.13,.125,.115),vec3(.22,.205,.185),gn)*(.85+.3*gf);
        vec2 sl=abs(fract(vWPos.xz/1.5)-.5); diffuseColor.rgb*=1.-near*.35*smoothstep(.485,.495,max(sl.x,sl.y));`,
    }))
    ground.receiveShadow = true; g.add(ground)

    // roads
    const rp: number[] = [], ri: number[] = []
    const lp: number[] = [], lq: number[] = [], lm: number[] = [] // light points: a, b, (phase, speed, kind)
    const r = rand(3)
    for (const road of data.roads) {
      const w = road[0] / 2
      for (let k = 1; k + 3 < road.length; k += 2) {
        const ax = road[k] / 10, az = road[k + 1] / 10, bx = road[k + 2] / 10, bz = road[k + 3] / 10
        const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue
        const nx = (-(bz - az) / L) * w, nz = ((bx - ax) / L) * w, n = rp.length / 3
        rp.push(ax + nx, 0.03, az + nz, ax - nx, 0.03, az - nz, bx - nx, 0.03, bz - nz, bx + nx, 0.03, bz + nz)
        ri.push(n, n + 2, n + 1, n, n + 3, n + 2)
        const cars = Math.floor((L / 34) * (road[0] > 12 ? 3 : 1.4) + r())
        for (let c = 0; c < cars; c++) {
          const dir = r() > 0.5 ? 1 : -1, o = dir * w * 0.42, ox = (nx / w) * o, oz = (nz / w) * o, ph = r(), sp = (6 + r() * 7) / L
          const A = dir > 0 ? [ax, az, bx, bz] : [bx, bz, ax, az]
          for (const kind of [0, 1]) { lp.push(A[0] + ox, 0.75, A[1] + oz); lq.push(A[2] + ox, 0.75, A[3] + oz); lm.push(ph + (kind ? -4 / L : 0), sp, kind) }
        }
        for (let s = r() * 32; s < L; s += 24) {
          const t = s / L, side = r() > 0.5 ? 1.12 : -1.12
          const x = ax + (bx - ax) * t + nx * side, z = az + (bz - az) * t + nz * side
          lp.push(x, 7.5, z); lq.push(x, 7.5, z); lm.push(0, 0, 2)
        }
      }
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3))
    rg.setAttribute('normal', new THREE.Float32BufferAttribute(rp.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); rg.setIndex(ri)
    const roads = new THREE.Mesh(withCol(rg), patch(new THREE.MeshStandardMaterial({ roughness: 0.7, envMapIntensity: 0.4 }), 'road', {
      uniforms: flowU, common: `uniform sampler2D tFlow;`,
      color: 'diffuseColor.rgb=vec3(.045,.045,.047)*(.75+.6*fbm(vWPos.xz*.4));', surface: 'roughnessFactor=mix(.45,.85,vnoise(vWPos.xz*.21));',
      emissive: 'totalEmissiveRadiance+=vec3(1.,.52,.22)*(.018+.03*vnoise(vWPos.xz*.07))*uNight;',
    }))
    roads.receiveShadow = true; g.add(roads)

    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); pg.setAttribute('aTo', new THREE.Float32BufferAttribute(lq, 3)); pg.setAttribute('aM', new THREE.Float32BufferAttribute(lm, 3))
    const lights = new THREE.Points(pg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, uPx: { value: 1 } },
      vertexShader: `uniform float uTime,uNight,uPx; attribute vec3 aTo,aM; varying vec3 vC;
        void main(){ vec3 p=mix(position,aTo,fract(aM.x+uTime*aM.y)); vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        vC=aM.z<.5?vec3(1.,.86,.66)*2.2:(aM.z<1.5?vec3(1.,.07,.035)*2.:vec3(1.,.60,.28)*2.6); vC*=mix(aM.z<1.5?.35:0.,1.,uNight);
        gl_PointSize=min((aM.z>1.5?2300.:1300.)/max(-mv.z,1.),44.)+1.6; }`,
      fragmentShader: 'varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=exp(-d*d*5.)*(1.-smoothstep(.8,1.,d)); if(a<.01||vC.r<.01) discard; gl_FragColor=vec4(vC*a,1.); }',
    }))
    lights.frustumCulled = false; g.add(lights)

    // trees: mapped OSM trees plus the ones on our two kerbs
    const spots: [number, number][] = []
    for (let k = 0; k < data.trees.length; k += 2) spots.push([data.trees[k] / 10, data.trees[k + 1] / 10])
    for (let x = -34; x < 5; x += 9.5) spots.push([x, 15.2])
    for (let z = -16; z < 0; z += 9.5) spots.push([11, z])
    const mask = leafMask()
    const wood = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), 'wood-tree', { color: 'diffuseColor.rgb=vec3(.10,.075,.055)*(.6+.8*vnoise(vLocal.xy*9.));' })
    const leaf = patch(new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide, alphaMap: mask, alphaTest: 0.42 }), 'leaf', {
      vertex: 'transformed+=.05*sin(uTime*1.3+position.yzx*2.+instanceMatrix[3].x);',
      color: 'diffuseColor.rgb=mix(vec3(.10,.15,.06),vec3(.27,.20,.07),h31(floor(vWPos*.9)));',
      // light passing through the leaf: subsurface approximation
      emissive: 'totalEmissiveRadiance+=vec3(.55,.42,.08)*uSunColor*pow(max(dot(normalize(vWPos-cameraPosition),uSun),0.),2.)*.55*(1.-uNight);',
    })
    const o = new THREE.Object3D()
    ;[21, 34, 55].forEach((seed, v) => {
      const t = fractalTree(seed), mine = spots.filter((_, i) => i % 3 === v)
      for (const [geo, mat, cast] of [[t.wood, wood, true], [t.leaf, leaf, true]] as const) {
        const m = new THREE.InstancedMesh(geo, mat, mine.length)
        mine.forEach(([x, z], i) => { const q = rand(i * 7 + v); o.position.set(x, 0, z); o.rotation.y = q() * 6.28; o.scale.setScalar(0.75 + q() * 0.35); o.updateMatrix(); m.setMatrixAt(i, o.matrix) })
        m.castShadow = cast; m.frustumCulled = false
        if (geo === t.leaf) m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: mask, alphaTest: 0.42 })
        g.add(m)
      }
    })

    // river
    this.river = new THREE.Mesh(new THREE.PlaneGeometry(EXTENT * 2, EXTENT * 2, 180, 180).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { ...U, ...this.riverUniforms },
      vertexShader: `uniform mat4 uReflectM; uniform float uTime; varying vec4 vR; varying vec3 vP; ${NOISE}
        void main(){ vec3 p=position; p.y=-.55+.22*(vnoise(p.xz*.09+uTime*.35)-.5); vP=p; vR=uReflectM*vec4(p,1.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `uniform sampler2D tReflect,tFlow; uniform float uTime,uNight; uniform vec3 uDisc,uSunColor,uDeep; varying vec4 vR; varying vec3 vP; ${NOISE}
        float hgt(vec2 p){ return vnoise(p*.22)*.55+vnoise(p*.61+3.)*.3+vnoise(p*1.7)*.15; }
        vec2 grad(vec2 p){ float e=.35,h=hgt(p); return vec2(hgt(p+vec2(e,0.))-h,hgt(p+vec2(0.,e))-h)/e; }
        void main(){ vec3 f=texture2D(tFlow,vP.xz/${(EXTENT * 2).toFixed(1)}+.5).rgb; if(f.r<.5) discard;
          vec2 flow=(f.gb*2.-1.)*22.; float T=uTime*.09; float a=fract(T),b=fract(T+.5); float w=abs(a*2.-1.);
          vec2 g=mix(grad(vP.xz-flow*a),grad(vP.xz-flow*b+37.),w);
          vec3 V=normalize(cameraPosition-vP); float dist=length(cameraPosition-vP); vec3 n=normalize(vec3(-g.x*.55,1.,-g.y*.55)); n=normalize(mix(n,vec3(0.,1.,0.),smoothstep(120.,900.,dist)*.6));
          vec2 uv=vR.xy/vR.w+n.xz*.055; vec3 refl=texture2D(tReflect,clamp(uv,.002,.998)).rgb;
          float F=.04+.96*pow(clamp(1.-dot(V,n),0.,1.),4.); vec3 H=normalize(V+uDisc);
          vec3 c=mix(mix(vec3(.05,.07,.06),uDeep*.12,uNight)*(1.-uNight*.7),refl,clamp(F*1.15+.08,0.,1.));
          c+=uSunColor*(pow(max(dot(n,H),0.),260.)*7.+pow(max(dot(n,H),0.),40.)*.5)*(1.-uNight);
          c*=mix(.55,1.,smoothstep(.5,.62,f.r)); gl_FragColor=vec4(c,1.); }`,
    }))
    this.river.frustumCulled = false; g.add(this.river)

    // rooftop steam
    const plumes = list.filter((b) => b.h > 22).slice(0, 26)
    const steam = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: `varying vec2 vUv; varying float vS; void main(){ vUv=uv; vec3 o=instanceMatrix[3].xyz; vS=o.x*.13+o.z*.07; vec3 rt=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]));
        vec3 p=o+rt*position.x*9.+vec3(5.*uv.y*uv.y,position.y*20.,2.*uv.y); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `uniform float uTime,uNight; uniform vec3 uSunColor; varying vec2 vUv; varying float vS; ${NOISE}
        void main(){ vec2 p=vec2((vUv.x-.5)*2.2,vUv.y*2.6-uTime*.32)+vS; float n=fbm(p+fbm(p*1.6+uTime*.05)*.9); float w=mix(.10,.44,vUv.y); float x=abs(vUv.x-.5+(n-.5)*.3*vUv.y);
        float a=smoothstep(w,0.,x)*smoothstep(.3,.72,n)*smoothstep(0.,.08,vUv.y)*pow(clamp(1.-vUv.y,0.,1.),1.3)*.75; gl_FragColor=vec4(mix(uSunColor*.95+.1,vec3(.10,.10,.10),uNight),a); }`,
    }), plumes.length)
    plumes.forEach((b, i) => { o.position.set(b.ring[0][0] * 0.6 + b.ring[2][0] * 0.4, b.h, b.ring[0][1] * 0.6 + b.ring[2][1] * 0.4); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix(); steam.setMatrixAt(i, o.matrix) })
    steam.frustumCulled = false; g.add(steam)

    this.flock = new Flock(birds); g.add(this.flock.mesh)

    // illuminated name on both street fronts
    const sign = new THREE.MeshBasicMaterial({ map: signTexture(font), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    sign.color.copy(U.uAccent.value).lerp(new THREE.Color(1, 0.9, 0.75), 0.55).multiplyScalar(3.2)
    for (const [x, z, ry] of [[x1 + 0.42, 2, Math.PI / 2], [-2, z1 + 0.42, 0]]) {
      const back = new THREE.Mesh(withCol(new THREE.BoxGeometry(9.2, 1.0, 0.16)), patch(new THREE.MeshStandardMaterial({ roughness: 0.35 }), 'fascia', { color: 'diffuseColor.rgb=uDeep*.5;' }))
      back.position.set(x - (ry ? 0.1 : 0), 4.75, z - (ry ? 0 : 0.1)); back.rotation.y = ry
      const m = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.975), sign); m.position.set(x, 4.75, z); m.rotation.y = ry
      g.add(back, m)
    }

    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.6, 210, 32, 1, true).translate(0, 105, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...U, uOn: { value: 0 } },
      vertexShader: 'varying float vY; varying vec3 vN,vV; void main(){ vY=uv.y; vec4 w=modelMatrix*vec4(position,1.); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: 'uniform vec3 uAccent; uniform float uOn; varying float vY; varying vec3 vN,vV; void main(){ float r=pow(abs(dot(normalize(vN),vV)),5.); gl_FragColor=vec4(uAccent*r*pow(max(1.-vY,0.),2.2)*smoothstep(0.,.05,vY)*uOn*1.3,1.); }',
    }))
    this.beacon.position.set(-15, h + 44, -4); g.add(this.beacon)
  }

  setBeacon(v: number) {
    ;(this.beacon.material as THREE.ShaderMaterial).uniforms.uOn.value = v
    this.beacon.visible = v > 0.01
  }
}
