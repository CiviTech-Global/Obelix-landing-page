import * as THREE from 'three'

/** The dining room, in metres, sitting at the south-east corner of the real building footprint. */
export const ROOM = { x0: -11, x1: 7, z0: -7, z1: 11, h: 4.7, sill: 0.95, head: 4.15 }
/** Window bays: identical maths in the mullion geometry, the light shafts and the dust. */
export const BAY = 2.25
export const PANE = { w: 0.75, h: 0.8 }

/** Direction towards the low sun, west-south-west over the river. */
export const SUN = new THREE.Vector3(-0.74, 0.27, 0.62).normalize()

/** Where the disc is drawn: lower than the lighting sun so it sits on the skyline. */
export const DISC = new THREE.Vector3(-0.75, 0.105, 0.65).normalize()

/** Uniforms shared by every material in the world. */
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uSun: { value: SUN.clone() },
  uDisc: { value: DISC.clone() },
  uSunColor: { value: new THREE.Color(1, 0.62, 0.3) },
  uAccent: { value: new THREE.Color() },
  uDeep: { value: new THREE.Color() },
  uMetal: { value: new THREE.Color() },
  uInk: { value: new THREE.Color() },
  uBlush: { value: new THREE.Color() },
  uFlame: { value: new THREE.Vector3() },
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
`

/** How much direct sun reaches a point inside the room, by tracing back to the south windows. */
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
  float t=(${ROOM.z1.toFixed(2)}-p.z)/max(sun.z,.001); vec3 h=p+sun*t;
  float inX=step(${ROOM.x0.toFixed(2)},h.x)*step(h.x,${ROOM.x1.toFixed(2)});
  float curtain=mix(.3,1.,smoothstep(1.72,1.82,h.y)); // lace café curtain filters the lower light
  return inX*curtain*paneMask(vec2(h.x-(${ROOM.x0.toFixed(2)}),h.y-${ROOM.sill.toFixed(2)}),soft+t*.006);
}
`

type Shader = THREE.WebGLProgramParametersWithUniforms

export interface PatchOptions {
  /** declarations for both stages */ common?: string
  /** vertex: edit `transformed`, objectNormal available earlier via `beginNormal` */ vertex?: string
  vertexNormal?: string
  /** fragment: edit diffuseColor (rgb) — vWPos is world position, vCol the baked AO/wear */ color?: string
  /** fragment: edit roughnessFactor / metalnessFactor */ surface?: string
  /** fragment: edit normal (view space) */ normal?: string
  /** fragment: add to totalEmissiveRadiance */ emissive?: string
  uniforms?: Record<string, THREE.IUniform>
  /** fragment discard, early */ mask?: string
}

/** Extends MeshStandardMaterial with procedural texture hooks, baked AO and edge wear. */
export function patch<T extends THREE.MeshStandardMaterial>(m: T, key: string, o: PatchOptions): T {
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, U, o.uniforms)
    const decl = `
      uniform float uTime,uNight; uniform vec3 uSun,uSunColor,uAccent,uDeep,uMetal,uInk,uBlush,uFlame;
      varying vec3 vWPos; varying vec3 vWNormal; varying vec3 vLocal; varying vec4 vCol;
      ${NOISE}\n${o.common ?? ''}\n`
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aCol;\n${decl}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vertexNormal ?? ''}`)
      .replace('#include <project_vertex>', `
        ${o.vertex ?? ''}
        vLocal=position; vCol=aCol;
        vec4 wp_=vec4(transformed,1.); vec3 wn_=objectNormal;
        #ifdef USE_INSTANCING
          wp_=instanceMatrix*wp_; wn_=mat3(instanceMatrix)*wn_;
        #endif
        vWPos=(modelMatrix*wp_).xyz; vWNormal=normalize(mat3(modelMatrix)*wn_);
        #include <project_vertex>`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${decl}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${o.mask ?? ''}\n${o.color ?? ''}\ndiffuseColor.rgb*=mix(.35,1.,vCol.r);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.surface ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive ?? ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=vCol.r; reflectedLight.indirectSpecular*=mix(.4,1.,vCol.r);`)
  }
  m.customProgramCacheKey = () => key
  return m
}

/** Every patched geometry needs aCol; default is fully open, no wear. */
export function withCol(g: THREE.BufferGeometry) {
  if (!g.getAttribute('aCol')) {
    const src = g.getAttribute('color')
    const n = g.getAttribute('position').count
    const a = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      a[i * 4] = src ? src.getX(i) : 1
      a[i * 4 + 1] = src ? src.getY(i) : 0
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
