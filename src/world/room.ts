import * as THREE from 'three'
import { BAY, NOISE, PANE, ROOM, U, WINDOW_LIGHT, kelvin, patch, rand, withCol } from './shared'

export type Layout = 'seated' | 'family' | 'reception'
export type Props = Record<string, THREE.BufferGeometry>

const { x0, x1, z0, z1, h: H, sill, head } = ROOM
const N_TABLES = 26
/** The table the camera sits down at: window row, against the banquette. */
export const HERO = new THREE.Vector3(0.1, 0, 9.86)
const TOP = 0.757

interface Slot { x: number; z: number; ry: number; chairs: [boolean, boolean] }

function layouts(): Record<Layout, Slot[]> {
  const seated: Slot[] = [], family: Slot[] = [], reception: Slot[] = []
  const wall = (z: number, near: boolean) => {
    for (let i = 0; i < 7; i++) seated.push({ x: HERO.x + (near ? [0, -2.4, 2.4, -4.8, 4.8, -7.2, -9.4][i] : [0, -2.4, 2.4, -4.8, 4.8, -7.2, -9.4][i]), z, ry: 0, chairs: near ? [false, i > 0] : [true, false] })
  }
  wall(HERO.z, true); wall(-5.86, false)
  for (const z of [-2.5, 1.5, 5.9]) for (const x of [-6.2, -3, 0.2, 3.6]) seated.push({ x, z, ry: 0, chairs: [true, true] })
  for (let i = 0; i < N_TABLES; i++) {
    const row = i % 3, k = Math.floor(i / 3)
    family.push({ x: -6 + k * 0.772 * 1.0 + 1.1, z: [7.4, 2.4, -3.4][row], ry: 0, chairs: [true, true] })
  }
  for (let i = 0; i < N_TABLES; i++) {
    if (i < 14) reception.push({ ...seated[i], chairs: [false, false] })
    else { const k = i - 14, w = k % 2; reception.push({ x: w ? 5.6 : -7.4, z: -3.2 + Math.floor(k / 2) * 2.1, ry: 0, chairs: [false, false] }) }
  }
  return { seated, family, reception }
}

function laceTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S
  const x = c.getContext('2d')!
  x.fillStyle = '#b9b9b9'; x.fillRect(0, 0, S, S)
  x.fillStyle = '#1a1a1a'
  for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { x.beginPath(); x.arc(i * 8 + (j % 2) * 4 + 2, j * 8 + 4, 2.2, 0, 7); x.fill() }
  const flower = (cx: number, cy: number, r: number) => {
    x.fillStyle = '#fff'
    for (let k = 0; k < 8; k++) { x.save(); x.translate(cx, cy); x.rotate((k / 8) * 6.283); x.beginPath(); x.ellipse(0, -r * 0.58, r * 0.2, r * 0.42, 0, 0, 7); x.fill(); x.restore() }
    x.fillStyle = '#222'; x.beginPath(); x.arc(cx, cy, r * 0.13, 0, 7); x.fill()
  }
  flower(64, 80, 46); flower(192, 80, 46); flower(128, 170, 30); flower(0, 170, 30); flower(256, 170, 30)
  x.fillStyle = '#fff'; x.fillRect(0, 0, S, 10)
  for (let k = 0; k < 8; k++) { x.beginPath(); x.arc(k * 32 + 16, 236, 16, 0, 7); x.fill() }
  x.fillStyle = '#000'; for (let k = 0; k < 8; k++) { x.beginPath(); x.arc(k * 32 + 16, 238, 6, 0, 7); x.fill() }
  x.globalCompositeOperation = 'source-over'
  for (let k = 0; k < 8; k++) { x.beginPath(); x.moveTo(k * 32, 256); x.lineTo(k * 32, 240); x.quadraticCurveTo(k * 32 + 4, 256, k * 32 + 8, 256); x.fill(); x.beginPath(); x.moveTo(k * 32 + 32, 256); x.lineTo(k * 32 + 32, 240); x.quadraticCurveTo(k * 32 + 28, 256, k * 32 + 24, 256); x.fill() }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t
}

export class Room {
  group = new THREE.Group()
  /** hidden when the camera looks down into the room as a floor plan */
  lid = new THREE.Group()
  hero = new THREE.Group()
  /** lamps stay in the scene even when the room is hidden: a changing light count would recompile every material */
  readonly lights = new THREE.Group()
  private tableLights = new THREE.Group()
  floor!: THREE.Mesh
  readonly floorUniforms = { tReflect: { value: null as THREE.Texture | null }, uReflectM: { value: new THREE.Matrix4() }, uReflectOn: { value: 1 } }
  readonly glass: THREE.ShaderMaterial
  private lamps: THREE.PointLight[] = []
  readonly spot = new THREE.SpotLight(kelvin(3000), 0, 6, 0.62, 0.85, 2)
  private candle = new THREE.PointLight(kelvin(1950), 0, 4, 2)
  private cloche!: THREE.Object3D
  private steamU = { uSteam: { value: 0 } }
  private layouts = layouts()
  private from: Slot[] = this.layouts.seated
  private to: Slot[] = this.layouts.seated
  private mixT = 1
  private sets: { mesh: THREE.InstancedMesh; local: THREE.Matrix4[]; per: number; chair?: boolean; heroless?: boolean }[] = []
  current: Layout = 'seated'

  constructor(props: Props, dust: number) {
    for (const g of Object.values(props)) withCol(g)
    const g = this.group
    this.glass = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...U, tEnv: { value: null }, uTint: { value: 0.05 } },
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `varying vec3 vN,vP; void main(){ mat4 m=modelMatrix;
        #ifdef USE_INSTANCING
          m=m*instanceMatrix;
        #endif
        vec4 w=m*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(m)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform samplerCube tEnv; uniform vec3 uSun,uSunColor; uniform float uNight,uTint; varying vec3 vN,vP;
        void main(){ vec3 V=normalize(vP-cameraPosition),n=normalize(vN); if(dot(n,V)>0.) n=-n; float F=.04+.96*pow(clamp(1.+dot(n,V),0.,1.),4.);
          vec3 R=reflect(V,n); vec3 c=textureCube(tEnv,R).rgb*F*1.3; c+=uSunColor*pow(max(dot(R,uSun),0.),500.)*6.*(1.-uNight);
          gl_FragColor=vec4(c,clamp(F*.5+uTint,0.,1.)); }`,
    })
    this.shell(g)
    this.furniture(props)
    this.heroTable(props)
    this.particles(dust)
    this.apply()
  }

  private instBoxes(boxes: [number, number, number, number, number, number][], mat: THREE.Material, parent: THREE.Object3D = this.group, cast = true) {
    const m = new THREE.InstancedMesh(withCol(new THREE.BoxGeometry(1, 1, 1)), mat, boxes.length)
    const o = new THREE.Object3D()
    boxes.forEach(([x, y, z, w, hh, d], i) => { o.position.set(x, y, z); o.scale.set(w, hh, d); o.updateMatrix(); m.setMatrixAt(i, o.matrix) })
    m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; parent.add(m); return m
  }

  private shell(g: THREE.Group) {
    const W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2

    // --- floor: procedural marble checkerboard with a planar reflection
    this.floor = new THREE.Mesh(withCol(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2)), patch(new THREE.MeshStandardMaterial({ roughness: 0.32, envMapIntensity: 0.12 }), 'floor', {
      uniforms: this.floorUniforms,
      common: `uniform sampler2D tReflect; uniform float uReflectOn; uniform mat4 uReflectM; varying vec4 vR; float gRough;
        float vein(vec2 p){ vec2 w=vec2(fbm(p*1.3),fbm(p*1.3+7.7)); float r=abs(fbm(p*1.1+w*2.6)-.5)*2.; return pow(1.-clamp(r*3.2,0.,1.),5.); }`,
      vertex: 'vR=uReflectM*modelMatrix*vec4(transformed,1.);',
      color: `{ vec2 p=mat2(.7071,.7071,-.7071,.7071)*vWPos.xz/.62; vec2 id=floor(p),f=fract(p); float ck=mod(id.x+id.y,2.);
        vec2 q=vWPos.xz+h21(id)*31.; float v=vein(q*1.6), cl=fbm(q*2.4);
        vec3 light=mix(vec3(.80,.785,.75),vec3(.62,.61,.59),cl)-v*vec3(.30,.29,.27); vec3 dark=mix(uInk*.55,uDeep*.55,cl*.6)+v*vec3(.24,.25,.23);
        vec2 e=min(f,1.-f); float aa=fwidth(p.x)+fwidth(p.y); float joint=1.-smoothstep(.006,.006+aa,min(e.x,e.y));
        diffuseColor.rgb=mix(mix(light,dark,ck),vec3(.05),joint*.8);
        float scuff=fbm(vWPos.xz*3.3); gRough=mix(.12,.34,scuff)+joint*.4; }`,
      surface: 'roughnessFactor=gRough+.12;',
      emissive: `{ vec3 V=normalize(cameraPosition-vWPos); float F=.045+.75*pow(clamp(1.-V.y,0.,1.),4.); vec2 uv=vR.xy/vR.w+(vnoise(vWPos.xz*9.)-.5)*.004;
        vec3 r=vec3(0.); float lod=gRough*9.*clamp(length(cameraPosition-vWPos)*.12,.4,1.4);
        r+=textureLod(tReflect,uv,lod).rgb*.5; r+=textureLod(tReflect,uv+vec2(.004,.002),lod+.7).rgb*.25; r+=textureLod(tReflect,uv-vec2(.003,.003),lod+.7).rgb*.25;
        totalEmissiveRadiance+=min(r,vec3(6.))*F*uReflectOn; }`,
    }))
    this.floor.position.set(cx, 0, cz); this.floor.receiveShadow = true; g.add(this.floor)

    // --- painted steel; the paint is rubbed back to metal along the edges
    const steel = patch(new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), 'steel', {
      common: 'varying vec3 vSc; float gWear;',
      vertex: 'vSc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));',
      color: `{ vec3 e=(.5-abs(vLocal))*vSc; float lo=min(e.x,min(e.y,e.z)), hi=max(e.x,max(e.y,e.z)); float mid=e.x+e.y+e.z-lo-hi;
        float n=fbm(vWPos.xy*14.+vWPos.z*11.); gWear=(1.-smoothstep(0.,.004+.012*n,mid))*smoothstep(.36,.62,n);
        diffuseColor.rgb=mix(uInk*.7+.012,vec3(.38,.36,.33),gWear*.7); }`,
      surface: 'roughnessFactor=mix(.5,.28,gWear); metalnessFactor=mix(.25,1.,gWear);',
    })
    const lacquer = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.4, envMapIntensity: 0.7, clearcoat: 0.85, clearcoatRoughness: 0.06 }), 'lacquer', {
      common: 'varying vec3 vSc2; float gw;', vertex: 'vSc2=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));',
      color: `{ vec3 e=(.5-abs(vLocal))*vSc2; float lo=min(e.x,min(e.y,e.z)), hi=max(e.x,max(e.y,e.z)); float mid=e.x+e.y+e.z-lo-hi;
        float n=fbm(vWPos.xy*9.+vWPos.z*7.); gw=(1.-smoothstep(0.,.003+.01*n,mid))*smoothstep(.42,.66,n);
        diffuseColor.rgb=uDeep*1.5*(.62+.35*fbm(vec2(vWPos.x+vWPos.z,vWPos.y*.2)*2.)); diffuseColor.rgb=mix(diffuseColor.rgb,uMetal*.6,gw*.8); }`,
      surface: 'roughnessFactor=mix(.26,.42,vnoise(vWPos.yz*3.))+gw*.1; metalnessFactor=gw*.8;',
    })
    const brass = patch(new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 1 }), 'brass', { color: 'diffuseColor.rgb=uMetal;', surface: 'roughnessFactor=.22+.2*fbm(vWPos.xy*21.+vWPos.z*17.);' })
    const plaster = patch(new THREE.MeshStandardMaterial({ roughness: 0.95 }), 'concrete', {
      color: 'float cn=fbm(vWPos.xy*1.7+vWPos.z*1.3), cp=vnoise(vWPos.xy*22.+vWPos.z*19.); diffuseColor.rgb=vec3(.36,.35,.33)*(.65+.55*cn)*(1.-.35*smoothstep(.82,.95,cp));',
    })

    const wall: [number, number, number, number, number, number][] = [], bars: typeof wall = [], piers: typeof wall = []
    // window walls: south (z1) and east (x1)
    wall.push([cx, sill / 2, z1 + 0.15, W + 0.6, sill, 0.3], [cx, (head + H) / 2 + 0.15, z1 + 0.15, W + 0.6, H - head + 0.3, 0.3])
    wall.push([x1 + 0.15, sill / 2, cz, 0.3, sill, D], [x1 + 0.15, (head + H) / 2 + 0.15, cz, 0.3, H - head + 0.3, D])
    const mh = head - sill, my = (head + sill) / 2
    for (let i = 0; i <= W / PANE.w + 0.01; i++) {
      const big = Math.abs((i * PANE.w) % BAY) < 0.01, w = big ? 0.18 : 0.036
      ;(big ? piers : bars).push([x0 + i * PANE.w, my, z1 + 0.1, w, mh, big ? 0.24 : 0.07], [x1 + 0.1, my, z0 + i * PANE.w, big ? 0.24 : 0.07, mh, w])
    }
    for (let j = 1; j < 4; j++) bars.push([cx, sill + j * PANE.h, z1 + 0.1, W, 0.036, 0.07], [x1 + 0.1, sill + j * PANE.h, cz, 0.07, 0.036, D])
    // solid walls: north and west, panelled
    wall.push([cx, H / 2, z0 - 0.2, W + 0.4, H, 0.4], [x0 - 0.2, H / 2, cz, 0.4, H, D + 0.8])
    for (let i = 0; i < 9; i++) wall.push([x0 + 1.1 + i * 2, 2.55, z0 + 0.02, 1.55, 2.5, 0.05], [x0 + 1.1 + i * 2, 2.55, z0 + 0.045, 1.3, 2.25, 0.05])
    this.instBoxes(wall, lacquer); this.instBoxes(piers, steel); this.instBoxes(bars, steel)

    // window glass
    for (const [px, pz, ry, len] of [[cx, z1 + 0.1, 0, W], [x1 + 0.1, cz, Math.PI / 2, D]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, mh), this.glass); m.position.set(px, my, pz); m.rotation.y = ry; g.add(m)
    }

    // concrete columns with panelled bases
    const cols: typeof wall = [], bases: typeof wall = []
    for (const x of [-4.6, 1.9]) { cols.push([x, H / 2, -0.5, 0.62, H, 0.62]); bases.push([x, 0.6, -0.5, 0.95, 1.2, 0.95], [x, 1.22, -0.5, 1.1, 0.05, 1.1]) }
    this.instBoxes(cols, plaster); this.instBoxes(bases, lacquer)

    // slatted black ceiling
    const slats: typeof wall = [[cx, H + 0.22, cz, W + 0.6, 0.12, D + 0.6]]
    for (let i = 0; i < 40; i++) slats.push([x0 + 0.25 + i * 0.455, H - 0.12, cz, 0.05, 0.16, D])
    for (let i = 0; i < 5; i++) slats.push([cx, H + 0.02, z0 + 1.8 + i * 3.6, W, 0.16, 0.12])
    this.instBoxes(slats, steel, this.lid); g.add(this.lid)

    // bar on the west wall: counter, shelves, backlight, bottles
    this.instBoxes([[x0 + 1.75, 0.54, 2, 0.62, 1.08, 9.4], ...[1.55, 2.05, 2.55].map((y) => [x0 + 0.2, y, 2, 0.32, 0.03, 9] as [number, number, number, number, number, number])], lacquer)
    this.instBoxes([[x0 + 1.75, 1.1, 2, 0.74, 0.05, 9.6], [x0 + 2.12, 0.24, 2, 0.04, 0.04, 9.2]], brass)
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.5).rotateY(Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: U, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 uAccent; uniform float uNight; varying vec2 vUv; void main(){ float r=fract(vUv.y*3.); float g=exp(-r*3.2); gl_FragColor=vec4(mix(vec3(1.,.62,.32),uAccent,.35)*(.08+g)*mix(.55,1.25,uNight),1.); }`,
    }))
    glow.position.set(x0 + 0.03, 2.3, 2); g.add(glow)

    // lace café curtains on a brass rail
    const lace = laceTexture()
    const curtainMat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95, alphaMap: lace, alphaTest: 0.3, color: 0xffffff }), 'lace', {
      vertex: 'float fold=sin(position.x*26.+sin(position.x*7.)*1.4); transformed.z+=fold*.026*(1.1-uv.y*.45)+.012*sin(uTime*.7+position.x*3.)*(1.-uv.y);',
      vertexNormal: 'objectNormal=normalize(vec3(-cos(position.x*26.+sin(position.x*7.)*1.4)*.62,0.,1.));',
      color: 'diffuseColor.rgb=vec3(.86,.85,.82);',
      emissive: 'totalEmissiveRadiance+=vec3(1.,.93,.84)*uSunColor*(.42+.4*max(0.,dot(normalize(vWPos-cameraPosition),uSun)))*(1.-uNight)*.85+vec3(1.,.7,.42)*.035*uNight;',
    })
    const rods: typeof wall = []
    for (const [px, pz, ry, len] of [[cx, z1 - 0.04, 0, W], [x1 - 0.04, cz, -Math.PI / 2, D]]) {
      const cg = new THREE.PlaneGeometry(len, 0.84, 560, 4), uv = cg.getAttribute('uv')
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (len / 0.62))
      const m = new THREE.Mesh(withCol(cg), curtainMat); m.position.set(px, 1.36, pz); m.rotation.y = ry
      m.receiveShadow = false; g.add(m)
      rods.push(ry ? [px, 1.79, pz, 0.02, 0.02, len] : [px, 1.79, pz, len, 0.02, 0.02])
    }
    this.instBoxes(rods, brass)
  }

  private furniture(P: Props) {
    const g = this.group, o = new THREE.Object3D()
    const wood = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.46, clearcoat: 0.5, clearcoatRoughness: 0.2 }), 'wood', {
      color: `{ float gr=fbm(vec2(vLocal.y*3.,atan(vLocal.x,vLocal.z)*2.)*vec2(1.,3.)+vLocal.xz*24.); vec3 w=mix(vec3(.085,.035,.018),vec3(.20,.085,.04),gr);
        float wear=smoothstep(.25,.75,vCol.g)*smoothstep(.35,.7,fbm(vLocal.xy*30.+vLocal.z*20.)); diffuseColor.rgb=mix(w,vec3(.42,.24,.12),wear*.75); }`,
      surface: 'roughnessFactor=.34+.25*vnoise(vLocal.xy*40.);',
    })
    const leather = patch(new THREE.MeshPhysicalMaterial({ roughness: 0.46, clearcoat: 0.18, clearcoatRoughness: 0.35 }), 'leather', {
      common: 'float lg;',
      color: `lg=vnoise(vWPos.xy*150.+vWPos.z*130.); float wr=smoothstep(.25,.9,vCol.g)*fbm(vWPos.xy*18.+vWPos.z*9.); diffuseColor.rgb=uDeep*1.45*mix(vec3(1.),photo(vWPos.xy*1.6,7.),.45)*(1.05+.5*fbm(vWPos.xz*3.))*(.86+.2*lg)+wr*uDeep*.9;`,
      surface: 'roughnessFactor=.34+.2*lg;', normal: 'normal=bump(normal,vec3(1.,0.,0.),vec3(0.,1.,0.),relief(vWPos.xy*1.6+vWPos.z,7.).xy*.55);',
    })
    const linen = patch(new THREE.MeshStandardMaterial({ roughness: 0.92, envMapIntensity: 0.6 }), 'linen', {
      common: 'float fold(vec2 p){ return fbm(p*7.+fbm(p*3.)*1.5); }',
      // displacement mapping: pressed-linen creases lift the surface itself
      vertex: 'float top_=step(.74,position.y); transformed+=objectNormal*(fold(position.xz+instanceMatrix[3].xz)-.5)*mix(.012,.0035,top_);',
      color: `diffuseColor.rgb=vec3(.87,.865,.845); vec2 wv=vLocal.xz*900.+vLocal.y*900.; float near=1.-smoothstep(.5,2.2,length(cameraPosition-vWPos)); diffuseColor.rgb*=1.-near*.09*(sin(wv.x)*sin(wv.y)*.5+.5);`,
      normal: `{ vec2 p=vWPos.xz+vWPos.y; float e=.006,a=fold(p); vec2 gr=vec2(fold(p+vec2(e,0.))-a,fold(p+vec2(0.,e))-a)/e; normal=normalize(normal-(viewMatrix*vec4(gr.x,0.,gr.y,0.)).xyz*.022); }`,
      // candle glow bleeding through the cloth around each flame
      emissive: 'float cd=length(vec3(vLocal.x-.17,(vLocal.y-.86)*.8,vLocal.z-.13)); totalEmissiveRadiance+=vec3(1.,.48,.16)*(.055/(cd*cd*9.+.12))*mix(.12,.62,uNight)*vCol.r; totalEmissiveRadiance+=vec3(1.,.8,.6)*uSunColor*.03*(1.-uNight);',
    })
    const china = patch(new THREE.MeshStandardMaterial({ roughness: 0.16 }), 'china', {
      color: 'float pr=length(vLocal.xz); diffuseColor.rgb=mix(vec3(.88,.875,.86),uMetal*.8,smoothstep(.1318,.1326,pr)*(1.-smoothstep(.1352,.136,pr)));', surface: 'roughnessFactor=.13+.1*vnoise(vWPos.xz*60.);',
    })
    const silver = patch(new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 1, envMapIntensity: 1.5 }), 'silver', {
      color: 'diffuseColor.rgb=vec3(.80,.78,.74)*(1.-.35*smoothstep(.45,.0,vCol.r));', surface: 'roughnessFactor=.12+.16*fbm(vLocal.xz*70.+vLocal.y*50.)-.05*vCol.g;',
    })
    const brass = patch(new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.3 }), 'brass2', { color: 'diffuseColor.rgb=uMetal*(.75+.5*vCol.g);', surface: 'roughnessFactor=.32-.14*vCol.g+.14*vnoise(vLocal.xy*90.);' })
    const wax = patch(new THREE.MeshStandardMaterial({ roughness: 0.55 }), 'wax', {
      color: 'diffuseColor.rgb=vec3(.93,.90,.82);',
      // subsurface scattering: flame light diffusing down through the wax, plus sun wrap
      emissive: 'float dd=max(0.,.104-vLocal.y); totalEmissiveRadiance+=(vec3(1.,.42,.10)*exp(-dd*30.)*1.5+vec3(1.,.16,.03)*exp(-dd*11.)*.4)*mix(.6,1.,uNight); totalEmissiveRadiance+=vec3(.9,.5,.3)*uSunColor*pow(clamp(.5+.5*dot(vWNormal,-uSun),0.,1.),2.)*.16*(1.-uNight);',
    })
    this.mats = { linen, china, silver, brass, wax, wood }

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, local: [number, number, number, number, number?][], opt: { chair?: boolean; heroless?: boolean; cast?: boolean } = {}) => {
      const mesh = new THREE.InstancedMesh(geo, mat, N_TABLES * local.length)
      mesh.castShadow = opt.cast ?? true; mesh.receiveShadow = !(mat instanceof THREE.ShaderMaterial); mesh.frustumCulled = false
      this.sets.push({ mesh, per: local.length, chair: opt.chair, heroless: opt.heroless, local: local.map(([x, y, z, ry, s]) => { o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.setScalar(s ?? 1); o.updateMatrix(); return o.matrix.clone() }) })
      g.add(mesh); return mesh
    }
    const PI = Math.PI
    add(P.tablecloth, linen, [[0, 0, 0, 0]])
    // chair 0 on the +z side looking -z, chair 1 on the -z side looking +z
    add(P.chair, wood, [[0, 0, 0.72, 0], [0, 0, -0.72, PI]], { chair: true })
    add(P.plate, china, [[0, TOP, 0.21, 0], [0, TOP, -0.21, 0]], { heroless: true })
    add(P.napkin, linen, [[0, TOP + 0.007, 0.21, 0.1, 0.8], [0, TOP + 0.007, -0.21, 0.1, 0.8]], { heroless: true, cast: false })
    add(P.fork, silver, [[-0.165, TOP, 0.21, 0], [0.165, TOP, -0.21, PI]], { heroless: true, cast: false })
    add(P.knife, silver, [[0.165, TOP, 0.21, 0], [-0.165, TOP, -0.21, PI]], { heroless: true, cast: false })
    add(P.holder, brass, [[0.17, TOP, 0.13, 0]])
    add(P.candle, wax, [[0.17, TOP + 0.06, 0.13, 0]])
    add(new THREE.PlaneGeometry(0.05, 0.075).translate(0, 0.03, 0), this.flameMat(), [[0.17, TOP + 0.158, 0.13, 0]], { cast: false })
    add(P.wineglass, this.glass, [[0.2, TOP, -0.03, 0], [-0.2, TOP, 0.03, 0]], { cast: false })
    add(P.tumbler, this.glass, [[-0.26, TOP, -0.1, 0]], { cast: false })

    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number, number][], parent: THREE.Object3D = g) => {
      const m = new THREE.InstancedMesh(geo, mat, at.length); at.forEach(([x, y, z, ry], i) => { o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.setScalar(1); o.updateMatrix(); m.setMatrixAt(i, o.matrix) })
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; parent.add(m); return m
    }
    const ban: [number, number, number, number][] = []
    for (let i = 0; i < 15; i++) ban.push([x0 + 0.6 + i * 1.2, 0, z1 - 0.08, 0], [x0 + 0.6 + i * 1.2, 0, z0 + 0.1, PI])
    put(P.banquette, leather, ban)

    const r = rand(9), bottles: [number, number, number, number][] = []
    for (const y of [1.565, 2.065, 2.565]) for (let z = -2.3; z < 6.3; z += 0.115 + r() * 0.05) if (r() > 0.12) bottles.push([x0 + 0.17 + r() * 0.08, y, z, r() * 6])
    const bm = put(P.bottle, patch(new THREE.MeshStandardMaterial({ roughness: 0.1, envMapIntensity: 1.4 }), 'bottle', { color: 'float bl=step(.07,vLocal.y)*step(vLocal.y,.15); float bs=h21(floor(vWPos.zz*8.)); diffuseColor.rgb=mix(mix(vec3(.02,.045,.02),vec3(.10,.02,.015),step(.6,bs)),vec3(.72,.68,.58),bl*.8); if(vLocal.y>.255) diffuseColor.rgb=mix(uMetal*.5,uDeep,step(.5,bs));' }), bottles)
    bm.castShadow = false

    // pendants
    const lampAt: [number, number, number, number][] = []
    for (const x of [-7.2, -2, 3.2]) for (const z of [-3.6, 2, 7.6]) lampAt.push([x, 2.85, z, 0])
    put(P.pendant, patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.3 }), 'shade', {
      color: 'float inn=gl_FrontFacing?0.:1.; diffuseColor.rgb=mix(uDeep*.8,vec3(.9,.8,.62),step(vWNormal.y,-.05)); diffuseColor.rgb=mix(diffuseColor.rgb,uMetal,smoothstep(.4,.8,vCol.g)*.6);',
      emissive: 'totalEmissiveRadiance+=vec3(1.,.62,.3)*step(vWNormal.y,-.05)*mix(.25,1.1,uNight);',
    }), lampAt, this.lid)
    put(P.globe, new THREE.ShaderMaterial({ uniforms: U, vertexShader: 'void main(){ gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }', fragmentShader: 'uniform float uNight; void main(){ gl_FragColor=vec4(vec3(1.,.70,.40)*mix(1.6,4.5,uNight),1.); }' }), lampAt.map(([x, y, z]) => [x, y - 0.03, z, 0]), this.lid).castShadow = false
    this.instCords(lampAt)
    for (const [x, z] of [[-6, -1.5], [2.4, -2.5], [-5.5, 6.2], [3, 6]]) {
      const l = new THREE.PointLight(kelvin(2750), 0, 14, 2); l.position.set(x, 2.7, z); this.lamps.push(l); this.lights.add(l)
    }
  }
  private mats!: Record<string, THREE.Material>

  private instCords(at: [number, number, number, number][]) {
    this.instBoxes(at.map(([x, , z]) => [x, (3.1 + H) / 2, z, 0.012, H - 3.1, 0.012]), new THREE.MeshBasicMaterial({ color: 0x080808 }), this.lid, false)
  }

  private flameMat() {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
      vertexShader: `varying vec2 vUv; varying float vS; void main(){ vUv=uv; vec4 c=modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.); vS=c.x*3.1+c.z*1.7; float s=length(instanceMatrix[0].xyz);
        vec3 rt=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); vec3 p=c.xyz+rt*position.x*s+vec3(0.,position.y*s,0.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vS; ${NOISE}
        void main(){ vec2 p=vUv; float t=uTime*2.2+vS; p.x+=(vnoise(vec2(t,p.y*2.))-.5)*.22*p.y; float y=p.y; float w=.17*sqrt(max(y,0.))*(1.-smoothstep(.25,.98,y)*1.02)*1.6; w=max(w,.004); float d=abs(p.x-.5);
          float f=(1.-smoothstep(w*.25,w,d))*smoothstep(0.,.1,y)*(1.-smoothstep(.86,.97,y)); vec3 c=mix(vec3(1.,.34,.05),vec3(1.,.82,.45),f*smoothstep(.75,.2,y))*f*7.; c+=vec3(.1,.2,.9)*smoothstep(.16,.02,y)*smoothstep(.12,0.,d)*.8;
          float halo=exp(-length((vUv-vec2(.5,.38))*vec2(1.,1.4))*7.)*.35; gl_FragColor=vec4(c+vec3(1.,.4,.1)*halo*smoothstep(.5,.3,length(vUv-.5)),1.); }`,
    })
  }

  private heroTable(P: Props) {
    const { china, silver, linen } = this.mats
    const one = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0, cast = true) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, TOP + y, z); m.rotation.y = ry; m.castShadow = cast; m.receiveShadow = !(mat instanceof THREE.ShaderMaterial); this.hero.add(m); return m
    }
    // linen shader reads instanceMatrix, so its non-instanced copy goes through a one-off instanced mesh
    const nap = new THREE.InstancedMesh(P.napkin, linen, 1); nap.setMatrixAt(0, new THREE.Matrix4().makeRotationY(0.12).setPosition(-0.235, TOP, -0.17)); nap.castShadow = nap.receiveShadow = true; this.hero.add(nap)
    one(P.plate, china, 0, 0, -0.15)
    this.cloche = one(P.cloche, silver, 0, 0.004, -0.15)
    one(P.fork, silver, -0.232, 0.0135, -0.17, Math.PI); one(P.knife, silver, 0.185, 0, -0.16, Math.PI)
    const shell = (tint: 'uBlush' | 'uAccent') => patch(new THREE.MeshStandardMaterial({ roughness: 0.62 }), 'macaron' + tint, {
      color: `float mn=vnoise(vLocal.xz*900.); diffuseColor.rgb=${tint}*(.80+.16*mn); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.90,.80),.35*smoothstep(.45,.75,fbm(vLocal.xz*420.))*step(abs(vLocal.y-.0163),.0062));`,
      emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*uSunColor*pow(clamp(.5+.5*dot(vWNormal,uSun),0.,1.),2.)*.12*(1.-uNight);',
    })
    const fill = patch(new THREE.MeshStandardMaterial({ roughness: 0.4 }), 'filling', { color: 'diffuseColor.rgb=vec3(.34,.13,.075);' })
    const shells = [shell('uAccent'), shell('uBlush')]
    const at: [number, number, number, number, number, number][] = [[-0.028, 0.006, -0.17, 0.3, 0, 0], [0.026, 0.006, -0.165, 1.2, 0, 0], [0.002, 0.006, -0.121, 2.2, 0, 0], [0.0, 0.0375, -0.154, 0.8, 0.09, 0.05]]
    at.forEach(([x, y, z, ry, rx, rz], i) => { for (const [geo, mat] of [[P.macaron, shells[+(i === 1 || i === 3)]], [P.filling, fill]] as const) { const m = one(geo, mat, x, y, z, ry); m.rotation.x = rx; m.rotation.z = rz } })
    const wine = new THREE.MeshStandardMaterial({ color: 0x2a0207, roughness: 0.05, envMapIntensity: 1.2 })
    one(withCol(P.wine), patch(wine, 'wine', { color: 'diffuseColor.rgb=vec3(.10,.004,.012);', emissive: 'totalEmissiveRadiance+=vec3(.55,.02,.03)*uSunColor*pow(max(dot(normalize(vWPos-cameraPosition),uSun),0.),1.5)*.9*(1.-uNight)+vec3(.14,.004,.008)*uNight;' }), 0.2, 0, -0.03, 0, false)

    // steam released when the cloche lifts
    const steam = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.5).translate(0, 0.25, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, ...this.steamU },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; vec4 c=modelMatrix*vec4(0.,0.,0.,1.); vec3 rt=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); gl_Position=projectionMatrix*viewMatrix*vec4(c.xyz+rt*position.x+vec3(0.,position.y,0.),1.); }',
      fragmentShader: `uniform float uTime,uSteam,uNight; uniform vec3 uSunColor; varying vec2 vUv; ${NOISE}
        void main(){ vec2 p=vec2((vUv.x-.5)*2.4,vUv.y*1.9-uTime*.26); vec2 w=vec2(fbm(p*1.5+uTime*.08),fbm(p*1.5+9.-uTime*.06)); float n=fbm(p*1.3+w*2.1); float x=abs(vUv.x-.5+(w.x-.5)*.34*vUv.y);
          float a=smoothstep(mix(.16,.46,vUv.y),0.,x)*smoothstep(.36,.78,n)*smoothstep(0.,.12,vUv.y)*pow(clamp(1.-vUv.y,0.,1.),1.2); gl_FragColor=vec4(mix(vec3(1.05,.86,.7),vec3(.55,.44,.35),uNight),a*uSteam*.8); }`,
    }))
    steam.position.set(0, TOP + 0.02, -0.15); this.hero.add(steam)

    this.spot.position.set(0.35, 2.5, -0.7); this.spot.target.position.set(0, TOP, -0.08)
    this.spot.castShadow = true; this.spot.shadow.mapSize.set(1024, 1024); this.spot.shadow.radius = 7; this.spot.shadow.bias = -0.0006; this.spot.shadow.camera.near = 0.5
    this.candle.position.set(0.17, TOP + 0.21, 0.13)
    this.spot.shadow.autoUpdate = false; this.tableLights.add(this.spot, this.spot.target, this.candle); this.lights.add(this.tableLights)
    this.group.add(this.hero)
  }

  /** Dust, lit only where it drifts through a shaft of sun. */
  private particles(n: number) {
    const r = rand(4), p = new Float32Array(n * 3), s = new Float32Array(n)
    for (let i = 0; i < n; i++) { p[i * 3] = x0 + r() * (x1 - x0); p[i * 3 + 1] = 0.2 + r() * 4; p[i * 3 + 2] = z0 + r() * (z1 - z0); s[i] = r() }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1))
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
      vertexShader: `uniform float uTime,uNight; uniform vec3 uSun,uSunColor; attribute float aS; varying vec3 vC; ${NOISE}${WINDOW_LIGHT}
        void main(){ vec3 p=position; float t=uTime*.07; p+=vec3(sin(t*3.+aS*40.),sin(t*2.3+aS*91.)*.6,cos(t*2.7+aS*63.))*.35; p.y=mod(p.y-t*.12*(.4+aS),4.2)+.1;
          float l=sunInRoom(p,uSun,.03); vC=uSunColor*l*(.5+.9*aS)*(1.-uNight)*1.3+vec3(1.,.6,.3)*.035*uNight; vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
          gl_PointSize=clamp((3.+aS*5.)*2.2/max(-mv.z,.25),1.,9.); }`,
      fragmentShader: 'varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.1,d); if(a<.01) discard; gl_FragColor=vec4(vC*a*.8,1.); }',
    }))
    m.frustumCulled = false; this.group.add(m)
  }

  setLayout(l: Layout, instant = false) {
    if (l === this.current && !instant) return
    this.from = this.blend(this.mixT); this.to = this.layouts[l]; this.mixT = instant ? 1 : 0; this.current = l
    if (instant) this.apply()
  }
  private chairT: [number, number][] = []
  private blend(t: number): Slot[] {
    return this.to.map((b, i) => {
      const a = this.from[i], k = THREE.MathUtils.smootherstep(t * 1.7 - (i % 13) * 0.054, 0, 1)
      this.chairT[i] = [THREE.MathUtils.lerp(+a.chairs[0], +b.chairs[0], k), THREE.MathUtils.lerp(+a.chairs[1], +b.chairs[1], k)]
      return { x: THREE.MathUtils.lerp(a.x, b.x, k), z: THREE.MathUtils.lerp(a.z, b.z, k), ry: 0, chairs: b.chairs }
    })
  }
  private apply() {
    const now = this.blend(this.mixT), T = new THREE.Matrix4(), M = new THREE.Matrix4(), S = new THREE.Matrix4()
    for (const s of this.sets) {
      now.forEach((sl, i) => {
        T.makeTranslation(sl.x, 0, sl.z)
        for (let k = 0; k < s.per; k++) {
          M.multiplyMatrices(T, s.local[k])
          const f = s.chair ? this.chairT[i][k] : s.heroless && i === 0 ? 0 : 1
          if (f < 1) M.multiply(S.makeScale(Math.max(f, 1e-4), Math.max(f, 1e-4), Math.max(f, 1e-4)))
          s.mesh.setMatrixAt(i * s.per + k, M)
        }
      })
      s.mesh.instanceMatrix.needsUpdate = true
    }
    this.hero.position.set(now[0].x, 0, now[0].z); this.tableLights.position.copy(this.hero.position)
  }

  /** @param lift 0..1 cloche  @param close 0..1 camera is at the hero table */
  update(dt: number, t: number, night: number, lift: number, close: number) {
    if (this.mixT < 1) { this.mixT = Math.min(1, this.mixT + dt / 1.9); this.apply() }
    const e = lift * lift * (3 - 2 * lift)
    this.cloche.position.set(0.16 * e * e, TOP + 0.004 + 0.42 * e, -0.15 + 0.03 * e)
    this.cloche.rotation.z = -0.5 * e; this.cloche.rotation.x = 0.15 * e
    this.cloche.visible = lift < 0.995
    this.steamU.uSteam.value = THREE.MathUtils.smoothstep(lift, 0.08, 0.5) * (1 - THREE.MathUtils.smoothstep(lift, 0.95, 1) * 0.55)
    // 1/f flicker: a slow wander with faster, smaller tremors on top
    const flick = 0.92 + 0.06 * Math.sin(t * 1.7 + Math.sin(t * 0.9)) + 0.04 * Math.sin(t * 5.3 + 2 * Math.sin(t * 2.1)) + 0.025 * Math.sin(t * 13.7 + 3 * Math.sin(t * 4.7))
    for (const l of this.lamps) l.intensity = THREE.MathUtils.lerp(5, 30, night)
    this.spot.intensity = close * THREE.MathUtils.lerp(3, 11, night)
    this.candle.intensity = THREE.MathUtils.lerp(0.25, 0.75, night) * flick
    U.uFlame.value.set(this.hero.position.x + 0.17, TOP + 0.21, this.hero.position.z + 0.13)
  }
}
