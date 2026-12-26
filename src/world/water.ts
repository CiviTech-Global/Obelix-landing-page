import * as THREE from 'three'
import { ATMOS, MAP, NOISE, U, WATER_Y } from './shared'

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
/** The stretch of river that is simulated, in metres. */
export const POOL = { cx: 640, cz: 800, half: 480 }
const WAKES = 8

/** River and lake: a height-field wave simulation for wakes, a solved flow map for current, a planar mirror for the city. */
export class Water {
  mesh: THREE.Mesh
  readonly mirror = { tReflect: { value: null as THREE.Texture | null }, uReflectM: { value: new THREE.Matrix4() } }
  /** (x, z, strength, radius) in metres; written by the boats every frame */
  readonly wakes = Array.from({ length: WAKES }, () => new THREE.Vector4(0, 0, 0, 1))
  private rt: THREE.WebGLRenderTarget[]; private i = 0
  private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private sim: THREE.ShaderMaterial; private acc = 0
  private tSim = { value: null as THREE.Texture | null }

  constructor(flow: THREE.Texture, low: boolean) {
    const N = low ? 384 : 768, tFlow = { value: flow }
    this.rt = [0, 1].map(() => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false }))
    // damped wave equation; banks reflect because dry cells copy their neighbour
    this.sim = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { tA: { value: null }, tFlow, uW: { value: this.wakes }, uTime: U.uTime },
      vertexShader: VERT,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tA,tFlow; uniform vec4 uW[${WAKES}]; uniform float uTime; ${NOISE}
        const float H=${(POOL.half * 2).toFixed(1)};
        void main(){ vec2 e=vec2(1./${N}.,0.); vec4 c=texture2D(tA,vUv); vec2 m=(vUv-.5)*H+vec2(${POOL.cx}.,${POOL.cz}.); vec2 fu=(m-vec2(${MAP.cx}.,${MAP.cz}.))/${(MAP.half * 2).toFixed(1)}+.5; vec3 fl=texture2D(tFlow,fu).rgb; if(fl.r<.5){ gl_FragColor=vec4(0.); return; }
          vec2 drift=(fl.gb*2.-1.)*.00004; vec2 u=vUv-drift; float l=texture2D(tA,u-e.xy).r,r=texture2D(tA,u+e.xy).r,d=texture2D(tA,u-e.yx).r,t=texture2D(tA,u+e.yx).r; float h=texture2D(tA,u).r;
          float v=c.g+((l+r+d+t)*.25-h)*.92; v*=.988; h=(h+v)*.9985;
          for(int k=0;k<${WAKES};k++){ vec2 q=m-uW[k].xy; float f=exp(-dot(q,q)/(uW[k].w*uW[k].w)); h-=f*uW[k].z; }
          float foam=max(texture2D(tA,u).b*.985,0.); for(int k=0;k<${WAKES};k++){ vec2 q=m-uW[k].xy; foam+=exp(-dot(q,q)/(uW[k].w*uW[k].w*.8))*min(uW[k].z*2.,.25); }
          h+=(vnoise(m*.35+uTime*2.)-.5)*.0016; vec2 b=min(vUv,1.-vUv); float k=smoothstep(0.,.04,min(b.x,b.y)); gl_FragColor=vec4(clamp(h,-1.5,1.5)*k,clamp(v,-1.,1.)*k,min(foam,1.)*k,1.); }`,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sim); quad.frustumCulled = false; this.scene.add(quad)

    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000, 60, 60).rotateX(-Math.PI / 2).translate(0, WATER_Y, 0), new THREE.ShaderMaterial({
      uniforms: { ...U, ...this.mirror, tFlow, tSim: this.tSim },
      vertexShader: 'uniform mat4 uReflectM; varying vec4 vR; varying vec3 vP; void main(){ vP=position; vR=uReflectM*vec4(position,1.); gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tReflect,tFlow,tSim; uniform float uTime,uNight; uniform vec3 uSun,uDisc,uMoon,uSunColor; varying vec4 vR; varying vec3 vP; ${NOISE}${ATMOS}
        float hgt(vec2 p){ return vnoise(p*.16)*.55+vnoise(p*.47+3.)*.30+vnoise(p*1.35)*.15; }
        vec2 grad(vec2 p){ float e=.4,h=hgt(p); return vec2(hgt(p+vec2(e,0.))-h,hgt(p+vec2(0.,e))-h)/e; }
        void main(){ vec2 mu=(vP.xz-vec2(${MAP.cx}.,${MAP.cz}.))/${(MAP.half * 2).toFixed(1)}+.5; bool in_=all(lessThan(abs(mu-.5),vec2(.4985))); vec3 f=in_?texture2D(tFlow,mu).rgb:vec3(1.,.4,.55);
          vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; float lake=smoothstep(2050.,2500.,vP.x+max(0.,-vP.z)*.75-max(0.,vP.z-1000.)*.05);
          vec2 flow=(f.gb*2.-1.)*20.; float T=uTime*.085, a=fract(T),b=fract(T+.5),w=abs(a*2.-1.); vec2 p=vP.xz*mix(1.,.42,lake);
          vec2 g=mix(grad(p-flow*a),grad(p-flow*b+37.),w)*mix(.62,.9,lake); g*=1.-.72*smoothstep(150.,1400.,dist); float foam=0.;
          vec2 su=(vP.xz-vec2(${POOL.cx}.,${POOL.cz}.))/${(POOL.half * 2).toFixed(1)}+.5; if(all(lessThan(abs(su-.5),vec2(.499)))){ vec2 e=vec2(1./${N}.,0.); vec3 s=texture2D(tSim,su).rgb; g+=vec2(texture2D(tSim,su+e.xy).r-texture2D(tSim,su-e.xy).r,texture2D(tSim,su+e.yx).r-texture2D(tSim,su-e.yx).r)*2.6; foam=s.b; }
          vec3 n=normalize(vec3(-g.x*.55,1.,-g.y*.55)); vec2 uv=vR.xy/vR.w+n.xz*vec2(.05,.085); vec3 refl=texture2D(tReflect,clamp(uv,.002,.998)).rgb;
          float nd=clamp(dot(V,n),0.,1.), F=.025+.975*pow(1.-nd,5.); F=mix(F,.55*F+.08,smoothstep(400.,2500.,dist)*.5);
          // green-blue body colour: light that went in, scattered and came back
          float cs=cloudShade(vP), day=max(uSun.y,0.)*(1.-smoothstep(.55,.8,uNight)), sh=in_?smoothstep(.5,.95,f.r):1.;
          vec3 body=mix(vec3(.022,.150,.140),mix(vec3(.10,.42,.40),vec3(.018,.205,.300),sh),lake); vec3 c=body*(uSunColor*day*cs*1.05+skyGrad(vec3(0.,.8,.6))*.75); c+=body*vec3(.5,1.3,1.1)*pow(max(dot(-V,uSun),0.),3.)*day*.8;
          c=mix(c,refl,clamp(F,0.,1.)); vec3 H=normalize(V+uSun); float ndh=max(dot(n,H),0.); float gl=vnoise(vP.xz*3.1+uTime*1.7)*vnoise(vP.zx*2.3-uTime*1.3);
          c+=uSunColor*(pow(ndh,340.)*9.+pow(ndh,60.)*.55+pow(ndh,24.)*step(.52,gl)*2.2)*cs;
          foam=smoothstep(.10,.75,foam*(.55+.9*vnoise(vP.xz*1.1+uTime*.3))); foam=max(foam,(1.-smoothstep(.5,.545,f.r))*.35*vnoise(vP.xz*.9+uTime*.5)*float(in_)); c=mix(c,vec3(.86,.92,.92)*(uSunColor*day*cs*.75+skyGrad(vec3(0.,1.,0.))*.8),foam);
          gl_FragColor=vec4(c,1.); }`,
    }))
    this.mesh.frustumCulled = false
  }

  /** Fixed 60 Hz steps keep the wave speed the same on every machine. */
  step(r: THREE.WebGLRenderer, dt: number) {
    this.acc = Math.min(this.acc + dt, 0.05)
    while (this.acc > 1 / 60) {
      this.acc -= 1 / 60; const a = this.rt[this.i], b = this.rt[(this.i ^= 1)]
      this.sim.uniforms.tA.value = a.texture; r.setRenderTarget(b); r.render(this.scene, this.cam); this.tSim.value = b.texture
    }
  }
  compile(r: THREE.WebGLRenderer) { r.setRenderTarget(this.rt[0]); this.tSim.value = this.rt[0].texture; return r.compileAsync(this.scene, this.cam) }
}
