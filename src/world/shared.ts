import * as THREE from 'three'

/** The dining room, in metres, sitting at the south-east corner of the real building footprint. */
export const ROOM = { x0: -11, x1: 7, z0: -7, z1: 11, h: 4.7, sill: 0.95, head: 4.15 }
/** Window bays: identical maths in the mullion geometry, the light shafts and the dust. */
export const BAY = 2.25
export const PANE = { w: 0.75, h: 0.8 }
/** The mapped area behind river.png and light.webp. */
export const MAP = { cx: 800, cz: 600, half: 1800 }
export const WATER_Y = -4.2

/** Late-morning sun from the south-east: it reaches both street fronts and the dining room. */
export const MORNING = new THREE.Vector3(0.55, 0.62, 0.56).normalize()
const NOON = new THREE.Vector3(-0.12, 0.66, 0.74).normalize(), DUSK = new THREE.Vector3(-0.86, 0.1, 0.4).normalize(), DOWN = new THREE.Vector3(-0.9, -0.3, 0.2).normalize()
export const MOON = new THREE.Vector3(0.07, 0.2, 0.88).normalize()

/** Where the sun stands: 0 morning, 0.5 sunset, beyond that below the horizon. */
export function sunAt(n: number, out: THREE.Vector3) {
  if (n < 0.25) out.lerpVectors(MORNING, NOON, n / 0.25)
  else if (n < 0.5) out.lerpVectors(NOON, DUSK, (n - 0.25) / 0.25)
  else out.lerpVectors(DUSK, DOWN, Math.min(1, (n - 0.5) / 0.2))
  return out.normalize()
}

/** Colour of a glowing body at a temperature in kelvin, as linear RGB. */
export function kelvin(t: number, out = new THREE.Color()) {
  const k = t / 100
  const r = k <= 66 ? 1 : 1.2929 * (k - 60) ** -0.1332
  const g = k <= 66 ? 0.39008 * Math.log(k) - 0.63184 : 1.1299 * (k - 60) ** -0.0755
  const b = k >= 66 ? 1 : k <= 19 ? 0 : 0.54321 * Math.log(k - 10) - 1.19625
  return out.setRGB(...([r, g, b].map((v) => Math.min(1, Math.max(0, v)) ** 2.2) as [number, number, number]))
}

const tex = () => ({ value: null as THREE.Texture | null })
/** Uniforms shared by every material in the world. */
export const U = {
  uTime: { value: 0 },
  /** 0 sunny morning, 0.5 sunset, 1 moonlit night */ uNight: { value: 0 },
  /** the light that casts shadows: the sun by day, the moon by night */ uSun: { value: MORNING.clone() },
  uSunColor: { value: new THREE.Color(1, 0.93, 0.82) },
  /** the sun itself, even below the horizon */ uDisc: { value: MORNING.clone() },
  uMoon: { value: MOON.clone() },
  uAccent: { value: new THREE.Color() },
  uDeep: { value: new THREE.Color() },
  uMetal: { value: new THREE.Color() },
  uInk: { value: new THREE.Color() },
  uBlush: { value: new THREE.Color() },
  uFlame: { value: new THREE.Vector3() },
  /** 1 while drawing mirror images: materials take their cheap path */ uCheap: { value: 0 },
  tAlbedo: tex(), tSurface: tex(), tLight: tex(), tRoomLight: tex(), tSky: tex(), tCity: tex(),
}

export const NOISE = /* glsl */ `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float vnoise3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
const mat2 ROT=mat2(.8,-.6,.6,.8);
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=ROT*p*2.03+17.1; a*=.5; } return s; }
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<3;i++){ s+=a*vnoise3(p); p=p*2.07+9.2; a*=.5; } return s; }
// sedimentary layers: beds of uneven thickness that bend gently along their length
float strata(float along,float up){ float b=up+.55*vnoise(vec2(along*.045,up*.12)); return .5*vnoise(vec2(b*1.6,3.7))+.32*vnoise(vec2(b*5.1,9.1))+.18*vnoise(vec2(b*13.,along*.3)); }
// 1/f noise: slow drift with quick stutters on top
float flicker(float t){ return .5*vnoise(vec2(t*1.3,1.7))+.27*vnoise(vec2(t*3.1,5.2))+.15*vnoise(vec2(t*7.3,8.8))+.08*vnoise(vec2(t*17.,2.1)); }
`

/** Needs NOISE, uTime, uNight, uSun, uDisc and uMoon. */
export const ATMOS = /* glsl */ `
vec3 blackbody(float T){ float k=T/100.; vec3 c;
  c.r=k<=66.?1.:1.2929*pow(max(k-60.,.1),-.1332); c.g=k<=66.?.39008*log(k)-.63184:1.1299*pow(max(k-60.,.1),-.0755); c.b=k>=66.?1.:(k<=19.?0.:.54321*log(k-10.)-1.19625);
  c=clamp(c,0.,1.); return c*c*(.12+.88*c); }
// one cloud field, in metres on the cloud layer, drives both the sky and the shadows on the ground
float cloudField(vec2 m){ vec2 p=m/1500.+vec2(uTime*.0052,uTime*.0019); return fbm(p*1.7+fbm(p*.9+4.)*.7); }
float cloudShade(vec3 p){ float up=max(uSun.y,.12); vec2 q=p.xz+uSun.xz/up*(1250.-p.y); return 1.-.62*smoothstep(.53,.68,cloudField(q)); }
vec3 skyGrad(vec3 d){ float h=clamp(d.y,0.,1.), s=max(dot(d,uDisc),0.);
  float g=smoothstep(.1,.42,uNight)*(1.-smoothstep(.55,.82,uNight)), n=smoothstep(.52,.86,uNight);
  float k=pow(h,.52);
  vec3 day=mix(vec3(.46,.70,.93),vec3(.030,.165,.60),smoothstep(0.,.95,k))+vec3(1.,.93,.78)*(pow(s,6.)*.10+pow(s,90.)*.45);
  vec3 dusk=mix(mix(vec3(1.05,.42,.13),vec3(.62,.40,.46),smoothstep(0.,.42,k)),vec3(.07,.13,.36),smoothstep(.3,.95,k))+vec3(1.,.5,.2)*(pow(s,5.)*.35+pow(s,60.)*.9);
  vec3 night=mix(vec3(.060,.085,.17),vec3(.008,.018,.062),smoothstep(0.,.8,k))+vec3(.20,.10,.04)*exp(-h*11.)*.6+vec3(.5,.6,.8)*pow(max(dot(d,uMoon),0.),40.)*.10;
  return mix(mix(day,dusk,g),night,n); }
vec2 skyUV(vec3 d){ return vec2(atan(d.z,d.x)*.1591549+.5, sqrt(clamp(asin(clamp(d.y,0.,1.))/1.5707963,0.,1.))); }
`
const MAPUV = `((p)-vec2(${MAP.cx.toFixed(1)},${MAP.cz.toFixed(1)}))/${(MAP.half * 2).toFixed(1)}+.5`

/** How much direct sun reaches a point inside the room, by tracing back to whichever window wall the ray meets first. */
export const WINDOW_LIGHT = /* glsl */ `
float paneMask(vec2 q, float soft){ // q = metres along the wall, metres above sill
  vec2 b=vec2(mod(q.x,${BAY.toFixed(3)}),q.y);
  float bay=smoothstep(0.,soft,b.x-.09)*smoothstep(0.,soft,${(BAY - 0.09).toFixed(3)}-b.x);
  vec2 c=vec2(mod(b.x,${PANE.w.toFixed(3)}),mod(b.y,${PANE.h.toFixed(3)}));
  c=min(c,vec2(${PANE.w.toFixed(3)},${PANE.h.toFixed(3)})-c);
  float bars=smoothstep(.0,soft,c.x-.018)*smoothstep(.0,soft,c.y-.018);
  float v=smoothstep(0.,soft,b.y)*smoothstep(0.,soft,${(ROOM.head - ROOM.sill).toFixed(3)}-b.y);
  return bay*mix(1.,bars,.85)*v;
}
float sunInRoom(vec3 p, vec3 sun, float soft){
  float ts=sun.z>.001?(${ROOM.z1.toFixed(2)}-p.z)/sun.z:1e3, te=sun.x>.001?(${ROOM.x1.toFixed(2)}-p.x)/sun.x:1e3, t=min(ts,te); vec3 h=p+sun*t;
  if(t>900.||h.y>${ROOM.h.toFixed(2)}||h.x<${ROOM.x0.toFixed(2)}||h.z<${ROOM.z0.toFixed(2)}) return 0.;
  float along=ts<te?h.x-(${ROOM.x0.toFixed(2)}):h.z-(${ROOM.z0.toFixed(2)});
  return mix(.3,1.,smoothstep(1.72,1.82,h.y))*paneMask(vec2(along,h.y-${ROOM.sill.toFixed(2)}),soft+t*.006); // the lace filters the lower light
}
`

type Shader = THREE.WebGLProgramParametersWithUniforms

export interface PatchOptions {
  /** outdoors: cloud shadows and traced street light. indoors: traced bounce light */ out?: boolean
  /** declarations for both stages */ common?: string
  /** vertex: edit `transformed`, objectNormal available earlier via `beginNormal` */ vertex?: string
  vertexNormal?: string
  /** vertex: replaces the instance transform; write wp_ (world position) and wn_ (world normal) */ place?: string
  /** fragment: edit diffuseColor (rgb) — vWPos is world position, vCol the baked AO/wear */ color?: string
  /** fragment: edit roughnessFactor / metalnessFactor */ surface?: string
  /** fragment: edit normal (view space) */ normal?: string
  /** fragment: add to totalEmissiveRadiance */ emissive?: string
  uniforms?: Record<string, THREE.IUniform>
  /** fragment discard, early */ mask?: string
}

/** Extends the physical materials with photographic layers, procedural hooks, baked AO, edge wear and traced light. */
export function patch<T extends THREE.MeshStandardMaterial>(m: T, key: string, o: PatchOptions): T {
  // the dining-room lamps never reach the street
  const SUN_ONLY = THREE.ShaderChunk.lights_fragment_begin.replace('( NUM_POINT_LIGHTS > 0 )', '0').replace('( NUM_SPOT_LIGHTS > 0 )', '0')
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, U, o.uniforms)
    const decl = `
      uniform float uTime,uNight,uCheap; uniform vec3 uSun,uSunColor,uDisc,uMoon,uAccent,uDeep,uMetal,uInk,uBlush,uFlame;
      varying vec3 vWPos; varying vec3 vWNormal; varying vec3 vLocal; varying vec4 vCol;
      ${NOISE}${ATMOS}
      #ifndef IS_VERT
        uniform highp sampler2DArray tAlbedo,tSurface; uniform sampler2D tLight,tRoomLight;
        vec3 photo(vec2 uv,float layer){ return texture(tAlbedo,vec3(uv,layer)).rgb*2.; }
        vec3 relief(vec2 uv,float layer){ vec3 t=texture(tSurface,vec3(uv,layer)).rgb; return vec3(t.xy*2.-1.,t.z); }
        // tangent-space detail on a surface whose texture axes are t (u) and b (v), both in world space
        vec3 bump(vec3 n,vec3 t,vec3 b,vec2 d){ return normalize(n-(viewMatrix*vec4(t*-d.x+b*-d.y,0.)).xyz); }
        vec2 streetLight(vec2 p){ vec2 u=${MAPUV.replace('(p)', 'p')}; if(any(greaterThan(abs(u-.5),vec2(.498)))) return vec2(.95,0.); vec2 t=texture2D(tLight,u).rg; return t*t*vec2(1.,1.6); }
      #endif
      ${o.common ?? ''}\n`
    s.vertexShader = '#define IS_VERT\n' + s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aCol;\n${decl}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vertexNormal ?? ''}`)
      .replace('#include <project_vertex>', `
        ${o.vertex ?? ''}
        vLocal=position; vCol=aCol;
        vec4 wp_=vec4(transformed,1.); vec3 wn_=objectNormal;
        ${o.place ?? `
        #ifdef USE_INSTANCING
          wp_=instanceMatrix*wp_; wn_=mat3(instanceMatrix)*wn_;
        #endif
        wp_=modelMatrix*wp_; wn_=mat3(modelMatrix)*wn_;`}
        vWPos=wp_.xyz; vWNormal=normalize(wn_);
        ${o.place ? 'vNormal=normalize(mat3(viewMatrix)*wn_); vec4 mvPosition=viewMatrix*wp_; gl_Position=projectionMatrix*mvPosition;' : '#include <project_vertex>'}`)
    if (o.place) s.vertexShader = s.vertexShader.replace('#include <worldpos_vertex>', 'vec4 worldPosition=wp_;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${decl}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${o.mask ?? ''}\n${o.color ?? ''}\ndiffuseColor.rgb*=mix(.35,1.,vCol.r);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.surface ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive ?? ''}`)
      .replace('#include <lights_fragment_begin>', o.out ? SUN_ONLY : '#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${o.out ? 'float cs_=cloudShade(vWPos); reflectedLight.directDiffuse*=cs_; reflectedLight.directSpecular*=cs_;' : ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        ${o.out ? `vec2 sl_=streetLight(vWPos.xz+vWNormal.xz*4.5); float sk_=mix(sl_.x,1.,smoothstep(2.,75.,vWPos.y)); reflectedLight.indirectDiffuse*=sk_; reflectedLight.indirectSpecular*=mix(.35,1.,sk_);
          reflectedLight.indirectDiffuse+=diffuseColor.rgb*blackbody(2900.)*sl_.y*exp(-max(vWPos.y,0.)*.16)*1.15*smoothstep(.45,.8,uNight);`
        : `{ vec2 g=clamp((vWPos.xz-vec2(${ROOM.x0.toFixed(1)},${ROOM.z0.toFixed(1)}))/18.,.02,.98); vec3 lo=texture2D(tRoomLight,vec2(g.x*.5,g.y)).rgb, hi=texture2D(tRoomLight,vec2(.5+g.x*.5,g.y)).rgb;
          vec3 gi=mix(lo*lo,hi*hi,clamp(.5-.5*vWNormal.y,0.,1.)*.8); reflectedLight.indirectDiffuse+=diffuseColor.rgb*gi*uSunColor*.62*(1.-smoothstep(.35,.6,uNight)); }`}
        reflectedLight.indirectDiffuse*=vCol.r; reflectedLight.indirectSpecular*=mix(.4,1.,vCol.r);`)
  }
  m.customProgramCacheKey = () => key
  return m
}

/** Every patched geometry needs aCol = baked AO, edge wear, part id; the default is fully open with no wear. */
export function withCol(g: THREE.BufferGeometry) {
  if (!g.getAttribute('aCol')) {
    const src = g.getAttribute('color')
    const n = g.getAttribute('position').count
    const a = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      a[i * 4] = src ? src.getX(i) : 1
      a[i * 4 + 1] = src ? src.getY(i) : 0
      a[i * 4 + 2] = src ? src.getZ(i) : 0
      a[i * 4 + 3] = 1
    }
    g.setAttribute('aCol', new THREE.BufferAttribute(a, 4))
  }
  g.deleteAttribute('color')
  return g
}

export const rand = (seed: number) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A tall strip of square tiles becomes one texture array. */
export async function loadLayers(url: string, size: number, aniso: number) {
  const img = await new THREE.ImageLoader().loadAsync(url), n = Math.round(img.height / img.width)
  const c = document.createElement('canvas'); c.width = size; c.height = size
  const x = c.getContext('2d', { willReadFrequently: true })!, data = new Uint8Array(size * size * 4 * n)
  for (let i = 0; i < n; i++) { x.drawImage(img, 0, i * img.width, img.width, img.width, 0, 0, size, size); data.set(x.getImageData(0, 0, size, size).data, i * size * size * 4) }
  const t = new THREE.DataArrayTexture(data, size, size, n)
  t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true
  return t
}
