import * as THREE from 'three'
import { ATMOS, NOISE, U } from './shared'

const W = 2048, H = 640, SLICES = 16
const HEAD = `uniform float uTime,uNight; uniform vec3 uSun,uDisc,uMoon,uSunColor; ${NOISE}${ATMOS}`

/** Clouds are ray-marched into a panorama, one strip per frame, so the whole scene can look at them for free. */
export class Sky {
  mesh: THREE.Mesh
  private rt: THREE.WebGLRenderTarget[]
  private slice = 0; private back = 1
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private scene = new THREE.Scene()
  private t = { value: 0 }

  constructor(low: boolean) {
    const k = low ? 0.5 : 1
    this.rt = [0, 1].map(() => new THREE.WebGLRenderTarget(W * k, H * k, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping }))
    const march = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { ...U, uTime: this.t },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 vUv; ${HEAD}
        // cumulus: the shared field gives the footprint, height and 3D noise give the billow
        float dens(vec3 p){ float h=clamp((p.y-1100.)/620.,0.,1.); float f=cloudField(p.xz); float d=f-mix(.555,.74,h*h)-.12*smoothstep(.55,.85,uNight)-.10*smoothstep(.12,0.,h);
          if(d<-.09) return 0.; d-=(fbm3(p*vec3(.0065,.009,.0065)+vec3(uTime*.012,0.,0.))-.44)*.24; return clamp(d*9.,0.,1.); }
        void main(){ float el=vUv.y*vUv.y*1.5707963, az=(vUv.x-.5)*6.2831853; vec3 d=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)); vec3 c=skyGrad(d);
          float n=smoothstep(.52,.86,uNight), g=smoothstep(.1,.42,uNight)*(1.-n); vec3 L=uSun; float mu=dot(d,L);
          // cirrus: combed, wind-drawn ice high above
          float hy=max(d.y,.03); vec2 q=d.xz/hy*3.1+uTime*.0011; vec2 w=vec2(fbm(q*.35),fbm(q*.35+8.)); vec2 s=mat2(.86,.5,-.5,.86)*(q+w*2.6);
          float ci=fbm(vec2(s.x*.42,s.y*2.1)+fbm(s*.8)*1.3); ci=smoothstep(.40,.86,ci)*smoothstep(.25,.6,fbm(q*.22+3.))*smoothstep(.02,.16,d.y);
          vec3 iceCol=mix(mix(vec3(1.02,1.05,1.10),vec3(1.25,.62,.42),g),vec3(.10,.12,.19),n); c=mix(c,iceCol,ci*mix(.72,.5,n));
          if(d.y>.018){
            float t0=1100./d.y,t1=1720./d.y; float st=(min(t1,t0+5200.)-t0)/18.; float t=t0+st*h21(gl_FragCoord.xy); float T=1.; vec3 A=vec3(0.);
            float ph=mix(.72,1.9,pow(clamp(mu*.5+.5,0.,1.),7.));
            vec3 sunC=mix(mix(vec3(1.18,1.12,1.02),vec3(1.7,.74,.32),g),vec3(.16,.20,.30),n), amb=mix(mix(vec3(.46,.58,.74),vec3(.36,.26,.34),g),vec3(.045,.045,.07),n);
            for(int i=0;i<18;i++){ vec3 p=d*t; float r=dens(p); if(r>.01){ float o=dens(p+L*90.)+.7*dens(p+L*230.); float light=exp(-o*1.7)*(1.-exp(-r*5.-.35)); float h=clamp((p.y-1100.)/620.,0.,1.);
                vec3 s2=sunC*light*ph*1.25+amb*mix(.55,1.15,h); float a=1.-exp(-r*st*.011); A+=T*a*s2; T*=1.-a; if(T<.03) break; } t+=st; }
            float far=smoothstep(.02,.11,d.y); c=mix(c,c*T+A,far);
          }
          gl_FragColor=vec4(c,1.); }`,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), march); quad.frustumCulled = false; this.scene.add(quad)
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: U,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }',
      fragmentShader: `uniform sampler2D tSky; ${HEAD} varying vec3 vD;
        void main(){ vec3 d=normalize(vD); vec3 c=d.y>0.?textureLod(tSky,skyUV(d),0.).rgb:skyGrad(vec3(d.x,0.,d.z));
          float n=smoothstep(.52,.86,uNight), clear=1.-smoothstep(.02,.16,dot(abs(c-skyGrad(d)),vec3(.4)));
          c+=vec3(1.,.95,.84)*smoothstep(.99990,.99996,dot(d,uDisc))*30.*(1.-n)*smoothstep(-.02,.02,d.y);
          // the moon: maria, limb shading, slight gibbous phase
          vec3 mx=normalize(cross(uMoon,vec3(0.,1.,0.))),my=cross(mx,uMoon); vec2 m=vec2(dot(d,mx),dot(d,my))/.030; float r2=dot(m,m);
          if(r2<1.&&dot(d,uMoon)>0.){ vec3 nn=vec3(m,sqrt(1.-r2)); float lit=smoothstep(-.12,.5,dot(nn,normalize(vec3(.62,.25,.75)))); float mr=fbm(m*1.7+5.),cr=fbm(m*7.); c=mix(c,vec3(1.9,1.85,1.7)*lit*(1.-.55*smoothstep(.42,.62,mr))*(.8+.35*cr),smoothstep(1.,.94,r2)*n*mix(.45,1.,clear)); }
          vec3 sd=floor(d*300.); c+=step(.9982,h31(sd))*h31(sd+3.)*smoothstep(.12,.45,d.y)*n*clear*.55;
          // an airliner on approach and the twin vapour trails behind it
          float tt=uTime*.0042+.38; float hd=fract(tt)*2.4-1.2; vec3 ax=normalize(vec3(.35,0.,-.94)),up=normalize(vec3(.80,.60,.30)); vec3 N=normalize(cross(ax,up)); up=normalize(cross(N,ax));
          float th=atan(dot(d,ax),dot(d,up)), off=asin(clamp(dot(d,N),-1.,1.)); float age=hd-th;
          if(age>-.002&&age<.95&&d.y>.02){ float wd=.0007+age*.0052; float br=fbm(vec2(th*34.,off*160.)+7.); float o2=off+(br-.5)*wd*1.3; float gap=mix(.0011,.0032,min(age*3.,1.));
            float tr=(exp(-pow((o2-gap)/wd,2.))+exp(-pow((o2+gap)/wd,2.)))*smoothstep(.0,.012,age)*(1.-smoothstep(.35,.95,age))*smoothstep(.2,.55,br+.25*(1.-age));
            c=mix(c,mix(vec3(1.35,1.32,1.28),vec3(.20,.22,.28),n),clamp(tr,0.,1.)*.85); c+=vec3(1.4)*exp(-(age*age+off*off)*9e5)*(1.-n)+vec3(3.,.6,.4)*exp(-(age*age+off*off)*4e5)*n*step(.8,sin(uTime*5.)); }
          gl_FragColor=vec4(c,1.); }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1
  }

  private strip(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, i: number, n: number) {
    const w = rt.width / n; rt.scissorTest = true; rt.scissor.set(Math.floor(i * w), 0, Math.ceil(w), rt.height)
    r.setRenderTarget(rt); r.render(this.scene, this.cam)
  }
  /** Redraws everything now: at load, or after a jump in the time of day. */
  full(r: THREE.WebGLRenderer) { this.t.value = U.uTime.value; const rt = this.rt[this.back]; this.strip(r, rt, 0, 1); U.tSky.value = rt.texture; this.back ^= 1; this.slice = 0 }
  update(r: THREE.WebGLRenderer) {
    if (!this.slice) this.t.value = U.uTime.value
    const rt = this.rt[this.back]; this.strip(r, rt, this.slice, SLICES)
    if (++this.slice === SLICES) { this.slice = 0; U.tSky.value = rt.texture; this.back ^= 1 }
  }
  compile(r: THREE.WebGLRenderer) { r.setRenderTarget(this.rt[0]); return r.compileAsync(this.scene, this.cam) }
}
