import * as THREE from 'three'
import { ATMOS, NOISE, ROOM, U, WINDOW_LIGHT } from './shared'

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
const LEVELS = 6

/** Scene -> AO, contact shadows, light shafts (half res) -> haze, heat shimmer -> motion blur -> bokeh -> bloom -> eye adaptation -> grade. */
export class Post {
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private scene = new THREE.Scene()
  readonly main: THREE.WebGLRenderTarget
  private lit: THREE.WebGLRenderTarget; private half: THREE.WebGLRenderTarget[]; private dof: THREE.WebGLRenderTarget; private moved: THREE.WebGLRenderTarget; private eye: THREE.WebGLRenderTarget[]; private e = 0
  private vp = new THREE.Matrix4()
  private mips: THREE.WebGLRenderTarget[] = []; private ups: THREE.WebGLRenderTarget[] = []
  private px = new THREE.Vector2()
  private mats: Record<'half' | 'blur' | 'lit' | 'motion' | 'meter' | 'dof' | 'down' | 'up' | 'final', THREE.ShaderMaterial>
  /** set per frame by the engine */
  readonly u = {
    uInvP: { value: new THREE.Matrix4() }, uCamW: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector3() },
    uInside: { value: 0 }, uFocus: { value: 10 }, uAperture: { value: 0 }, uHaze: { value: 1 }, uFade: { value: 0 }, uAspect: { value: 1 },
    /** last frame's view-projection */ uPrev: { value: new THREE.Matrix4() }, /** sun on screen: uv, visibility */ uSunAt: { value: new THREE.Vector3() }, uDt: { value: 0.016 }, uSnap: { value: 1 }, uSunV: { value: new THREE.Vector3() }, uP: { value: new THREE.Matrix4() },
  }

  constructor(private r: THREE.WebGLRenderer, samples: number, steps: number, private bokeh: boolean) {
    const rt = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o })
    this.main = rt({ depthBuffer: true, samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) })
    this.lit = rt(); this.half = [rt(), rt()]; this.dof = rt(); this.moved = rt()
    this.eye = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
    for (let i = 0; i < LEVELS; i++) { this.mips.push(rt()); this.ups.push(rt()) }
    this.quad.frustumCulled = false; this.scene.add(this.quad)
    const depth = `uniform sampler2D tDepth; uniform mat4 uInvP;
      vec3 viewPos(vec2 uv){ float d=textureLod(tDepth,uv,0.).r; vec4 p=uInvP*vec4(vec3(uv,d)*2.-1.,1.); return p.xyz/p.w; }`
    const mk = (fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms: { ...U, ...this.u, ...uniforms }, depthTest: false, depthWrite: false })
    const tDepth = { value: this.main.depthTexture }
    this.mats = {
      half: mk(`varying vec2 vUv; uniform mat4 uCamW; uniform vec2 uProj; uniform vec3 uCam,uSun,uSunColor,uFlame; uniform float uTime,uNight,uInside,uAspect; uniform vec3 uSunAt,uSunV; uniform mat4 uP; ${NOISE}${WINDOW_LIGHT}${depth}
        void main(){
          vec3 P=viewPos(vUv); float dz=-P.z; vec2 fr=gl_FragCoord.xy; float ign=fract(52.9829189*fract(dot(fr,vec2(.06711056,.00583715))));
          // --- ambient occlusion
          float ao=1.;
          if(dz<900.){
            vec2 t=1./vec2(textureSize(tDepth,0))*2.; vec3 r=viewPos(vUv+vec2(t.x,0.))-P,l=P-viewPos(vUv-vec2(t.x,0.)),u=viewPos(vUv+vec2(0.,t.y))-P,d=P-viewPos(vUv-vec2(0.,t.y));
            vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(d.z)?u:d));
            float R=clamp(dz*.16,.05,mix(16.,.7,uInside)); float sum=0.; float a0=ign*6.283;
            for(int i=0;i<12;i++){ float k=(float(i)+.5)/12.; float a=a0+float(i)*2.4; vec2 o=vec2(cos(a),sin(a))*k*R*uProj/dz*.5;
              vec3 v=viewPos(vUv+o)-P; float d2=dot(v,v); sum+=max(0.,dot(v,n)-.004*dz-.002)/(d2+R*R*.02)*pow(max(0.,1.-d2/(R*R)),2.); }
            ao=clamp(1.-sum*R*.30,0.,1.); ao=mix(ao,1.,smoothstep(500.,900.,dz));
            // --- contact shadows: a short march toward the light through the depth buffer, for what the shadow map is too coarse to hold
            if(dot(n,uSunV)>.02){ float len=mix(clamp(dz*.03,.5,9.),clamp(dz*.045,.03,.22),uInside), th=len*.55, k=0.; for(int i=1;i<=9;i++){ float t=(float(i)-.6*ign)/9.; vec3 q=P+n*len*.02+uSunV*len*t; vec4 c=uP*vec4(q,1.); vec2 uv=c.xy/c.w*.5+.5; if(any(greaterThan(abs(uv-.5),vec2(.5)))) break; float dd=viewPos(uv).z-q.z; if(dd>len*.018+dz*.0012&&dd<th){ k=1.-t*.6; break; } } ao*=1.-k*.42*(1.-smoothstep(.55,.8,uNight)*.5)*smoothstep(420.,160.,dz); }
          }
          // --- light shafts: march the view ray through the room and trace each step back to the window grid
          vec3 vol=vec3(0.); vec3 W=(uCamW*vec4(P,1.)).xyz; vec3 rd=W-uCam; float L=length(rd); rd/=L;
          vec3 inv=1./rd; vec3 a=(vec3(${ROOM.x0.toFixed(1)},0.,${ROOM.z0.toFixed(1)})-uCam)*inv,b=(vec3(${ROOM.x1.toFixed(1)},${ROOM.h.toFixed(1)},${ROOM.z1.toFixed(1)})-uCam)*inv;
          vec3 mn=min(a,b),mx=max(a,b); float t0=max(max(mn.x,mn.y),max(mn.z,0.)),t1=min(min(mx.x,mx.y),min(mx.z,L));
          if(t1>t0&&uInside>.01){
            float st=(t1-t0)/float(STEPS),t=t0+st*ign,acc=0.;
            if(uNight<.98) for(int i=0;i<STEPS;i++){ vec3 p=uCam+rd*t; float s=sunInRoom(p,uSun,.05); if(s>.01) acc+=s*(.45+1.1*vnoise3(p*1.1+vec3(uTime*.09,-uTime*.05,uTime*.06))); t+=st; }
            float c=dot(rd,uSun),g=.62; float ph=(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.55+.35;
            vol+=uSunColor*acc*st*ph*.052*(1.-uNight)*uInside;
            // closed-form airlight around the hero flame
            vec3 q=uCam-uFlame; float bq=dot(rd,q),h=sqrt(max(dot(q,q)-bq*bq,1e-5)); float fl=(atan((t1+bq)/h)-atan((t0+bq)/h))/h; vol+=vec3(1.,.45,.14)*fl*.0011*mix(.6,1.6,uNight)*uInside;
          }
          // --- outdoor sun shafts: how much open sky lies between this pixel and the sun
          if(uSunAt.z>.01){ vec2 to=(uSunAt.xy-vUv)*.72/22., q=vUv+to*ign; float s=0.; for(int i=0;i<22;i++){ if(all(lessThan(abs(q-.5),vec2(.5)))) s+=step(1.,textureLod(tDepth,q,0.).r)*(1.-float(i)/26.); q+=to; } vec2 dd=(uSunAt.xy-vUv)*vec2(uAspect,1.); vol+=uSunColor*s/22.*uSunAt.z*exp(-dot(dd,dd)*1.1)*.34; }
          gl_FragColor=vec4(vol,ao); }`.replaceAll('STEPS', String(steps)), { tDepth }),
      blur: mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uDir; ${depth}
        void main(){ float z=viewPos(vUv).z; vec4 s=vec4(0.); float w=0.; for(int i=-3;i<=3;i++){ vec2 q=vUv+uDir*float(i); float k=exp(-float(i*i)*.16)*exp(-abs(viewPos(q).z-z)/(abs(z)*.04+.02)); s+=textureLod(tA,q,0.)*k; w+=k; } gl_FragColor=s/w; }`,
        { tDepth, tA: { value: null }, uDir: { value: new THREE.Vector2() } }),
      lit: mk(`varying vec2 vUv; uniform sampler2D tColor,tHalf; uniform mat4 uCamW; uniform vec3 uCam,uDisc,uSunColor,uDeep,uInk; uniform float uNight,uHaze,uFocus,uAperture,uTime,uInside,uAspect; uniform vec3 uSun,uMoon,uFlame; uniform mat4 uP,uViewM; ${NOISE}${ATMOS}${depth}
        void main(){ vec2 at=vUv; { // heat: air shimmering over sunlit streets, and above the candle
            vec3 P0=viewPos(vUv); float L0=length(P0); vec3 W0=(uCamW*vec4(P0,1.)).xyz; float hot=smoothstep(90.,420.,L0)*(1.-smoothstep(900.,2600.,L0))*exp(-max(W0.y,0.)*.09)*(1.-smoothstep(.3,.55,uNight))*(1.-uInside)*step(-1.,W0.y);
            vec4 fc=uP*uViewM*vec4(uFlame,1.); vec2 fs=(vUv-(fc.xy/fc.w*.5+.5))*vec2(uAspect,1.)*max(fc.w,.2); float col=fc.w>.1?exp(-fs.x*fs.x*900.)*smoothstep(-.005,.03,fs.y)*exp(-max(fs.y,0.)*9.)*uInside:0.;
            vec2 w=vec2(vnoise(vec2(vUv.x*150.,vUv.y*70.-uTime*3.4)),vnoise(vec2(vUv.x*120.+9.,vUv.y*90.-uTime*4.1)))-.5; at+=w*(hot*.0032+col*.009); }
          vec3 c=texture2D(tColor,at).rgb; vec4 h=texture2D(tHalf,vUv); c=min(max(c,vec3(0.)),vec3(40.)); h=min(max(h,vec4(0.)),vec4(20.,20.,20.,1.)); vec3 P=viewPos(vUv); vec3 W=(uCamW*vec4(P,1.)).xyz; vec3 rd=W-uCam; float L=length(rd); rd/=L;
          float lum=dot(c,vec3(.3,.6,.1)); c*=mix(h.a,1.,clamp(lum*.35,0.,1.)*.8);
          if(textureLod(tDepth,vUv,0.).r<1.){ float y0=max(uCam.y,0.),y1=max(W.y,0.); float dn=(exp(-y0/70.)+exp(-(y0+y1)*.5/70.)+exp(-y1/70.))/3.; float gold=smoothstep(.15,.45,uNight); float f=1.-exp(-max(L-30.,0.)*dn*mix(.00034,.00062,gold)*mix(1.,.5,smoothstep(.6,.9,uNight))*uHaze);
            // haze takes the colour of the sky behind it
            c=mix(c,skyGrad(normalize(vec3(rd.x,.025,rd.z)))*mix(vec3(.86,.93,1.),vec3(1.),gold),f); }
          c+=h.rgb; float coc=clamp((1./uFocus-1./max(-P.z,.05))*uAperture,-1.,1.); gl_FragColor=vec4(c,coc); }`, { tDepth, tColor: { value: this.main.texture }, tHalf: { value: null }, uViewM: { value: new THREE.Matrix4() } }),
      // camera motion blur: where was this pixel a frame ago?
      motion: mk(`varying vec2 vUv; uniform sampler2D tA; uniform mat4 uPrev,uCamW; ${depth}
        void main(){ vec4 c=texture2D(tA,vUv); vec4 W=uCamW*vec4(viewPos(vUv),1.); vec4 p=uPrev*W; vec2 v=(vUv-(p.xy/p.w*.5+.5))*.55; float l=length(v); v*=min(1.,.035/max(l,1e-5)); float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5; vec3 s=c.rgb; for(int i=1;i<9;i++) s+=textureLod(tA,vUv+v*((float(i)+j)/8.-.5),0.).rgb; gl_FragColor=vec4(s/9.,c.a); }`, { tDepth, tA: { value: this.lit.texture } }),
      // the eye: log-average brightness, centre-weighted, easing toward its target
      meter: mk(`uniform sampler2D tA,tE; uniform float uDt,uSnap; void main(){ float s=0.,w=0.; for(int y=0;y<9;y++) for(int x=0;x<9;x++){ vec2 u=(vec2(x,y)+.5)/9.; vec2 d=u-.5; float k=exp(-dot(d,d)*3.); vec3 c=min(textureLod(tA,u,0.).rgb,vec3(6.)); s+=log(dot(c,vec3(.25,.65,.1))+.012)*k; w+=k; } float want=exp(s/w), was=texture2D(tE,vec2(.5)).r; float rate=want>was?3.2:1.5; gl_FragColor=vec4(uSnap>.5?want:mix(was,want,1.-exp(-uDt*rate)),0.,0.,1.); }`, { tA: { value: this.lit.texture }, tE: { value: null } }),
      dof: mk(`varying vec2 vUv; uniform sampler2D tA; uniform float uAspect;
        void main(){ vec4 c=texture2D(tA,vUv); vec3 s=min(c.rgb,vec3(14.)); float w=1.; float ig=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))*6.283; const float R=.017;
          for(int i=1;i<44;i++){ float k=sqrt(float(i)/44.); float a=float(i)*2.39996+ig*.15; vec2 o=vec2(cos(a)/uAspect,sin(a))*k*R; vec4 q=textureLod(tA,vUv+o,0.);
            float reach=q.a>c.a?min(abs(q.a),abs(c.a)*1.6+.02):abs(q.a); float m=smoothstep(k-.12,k+.05,reach); s+=min(q.rgb,vec3(14.))*m; w+=m; } gl_FragColor=vec4(s/w,c.a); }`, { tA: { value: null } }),
      down: mk(`varying vec2 vUv; uniform sampler2D tA; uniform float uFirst; void main(){ vec2 p=1./vec2(textureSize(tA,0)); vec3 s=vec3(0.);
          s+=texture2D(tA,vUv).rgb*4.; s+=texture2D(tA,vUv+p).rgb+texture2D(tA,vUv-p).rgb+texture2D(tA,vUv+vec2(p.x,-p.y)).rgb+texture2D(tA,vUv+vec2(-p.x,p.y)).rgb; s/=8.;
          if(uFirst>.5){ float l=max(s.r,max(s.g,s.b)); s*=smoothstep(1.3,3.4,l); s=min(s,vec3(9.)); } gl_FragColor=vec4(s,1.); }`, { tA: { value: null }, uFirst: { value: 0 } }),
      up: mk(`varying vec2 vUv; uniform sampler2D tA,tB; void main(){ vec2 p=1./vec2(textureSize(tA,0)); vec3 s=vec3(0.);
          for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.); s+=texture2D(tA,vUv+vec2(x,y)*p).rgb*w; } gl_FragColor=vec4(texture2D(tB,vUv).rgb+s/16.*.85,1.); }`, { tA: { value: null }, tB: { value: null } }),
      final: mk(`varying vec2 vUv; uniform sampler2D tA,tDof,tBloom,tE; uniform float uTime,uNight,uFade,uDofOn,uAspect; uniform vec3 uInk,uDeep; ${NOISE}
        vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
        void main(){ vec2 d=vUv-.5; vec4 a=texture2D(tA,vUv); vec3 c=a.rgb; vec2 px=1./vec2(textureSize(tA,0)); if(uDofOn<.5||abs(a.a)<.02){ vec3 n_=texture2D(tA,vUv+vec2(px.x,0.)).rgb,s_=texture2D(tA,vUv-vec2(px.x,0.)).rgb,e_=texture2D(tA,vUv+vec2(0.,px.y)).rgb,w_=texture2D(tA,vUv-vec2(0.,px.y)).rgb; vec3 lo=min(min(n_,s_),min(e_,min(w_,c))),hi=max(max(n_,s_),max(e_,max(w_,c))); c=clamp(c+(c-(n_+s_+e_+w_)*.25)*.55,lo*.85,hi*1.1); } vec2 dp=1.1/vec2(textureSize(tDof,0));
          if(uDofOn>.5) c=mix(c,(texture2D(tDof,vUv+dp).rgb+texture2D(tDof,vUv-dp).rgb+texture2D(tDof,vUv+vec2(dp.x,-dp.y)).rgb+texture2D(tDof,vUv+vec2(-dp.x,dp.y)).rgb)*.25,smoothstep(.02,.14,abs(a.a)));
          c+=texture2D(tBloom,vUv).rgb*mix(.065,.13,uNight); float eye=texture2D(tE,vec2(.5)).r; c*=clamp(mix(.29,.20,smoothstep(.45,.85,uNight))/(eye+.03),.55,2.3);
          float vg=1.-dot(d*vec2(min(uAspect,1.6)*.72,1.),d*vec2(min(uAspect,1.6)*.72,1.))*mix(.42,.9,uNight); c*=vg;
          c=aces(c); float l=dot(c,vec3(.25,.65,.1));
          // colour grade by time of day: lift, gain and saturation
          float dusk=smoothstep(.12,.42,uNight)*(1.-smoothstep(.55,.82,uNight)), nite=smoothstep(.55,.85,uNight);
          vec3 lift=mix(mix(vec3(.000,.007,.014),vec3(.018,.004,.016),dusk),vec3(.002,.006,.020),nite), gain=mix(mix(vec3(1.035,1.01,.965),vec3(1.07,1.,.92),dusk),vec3(1.03,1.,.99),nite);
          c=mix(vec3(l),c,mix(mix(1.10,1.12,dusk),1.14,nite)); c=max(c*gain+lift*(1.-l),0.); c=mix(c,c*c*(3.-2.*c),mix(.16,.26,nite)); c=mix(c,uInk*.6,uFade);
          c=mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c)); c+=(h21(gl_FragCoord.xy+fract(uTime)*61.)-.5)*.022; gl_FragColor=vec4(c,1.); }`,
        { tA: { value: this.lit.texture }, tDof: { value: this.dof.texture }, tBloom: { value: this.ups[0].texture }, tE: { value: null }, uDofOn: { value: 0 } }),
    }
  }

  /** Compiles every pass at once on the driver's own threads, against the kind of target each will draw to. */
  compile() {
    const all = Object.entries(this.mats).map(([k, m]) => {
      const s = new THREE.Scene(), q = new THREE.Mesh(this.quad.geometry, m); q.frustumCulled = false; s.add(q)
      this.r.setRenderTarget(k === 'final' ? null : this.lit)
      return this.r.compileAsync(s, this.cam)
    })
    this.r.setRenderTarget(null)
    return Promise.all(all)
  }

  setSize(w: number, h: number) {
    this.px.set(w, h); this.main.setSize(w, h); this.lit.setSize(w, h); this.moved.setSize(w, h)
    const s = (d: number) => [Math.max(2, Math.round(w / d)), Math.max(2, Math.round(h / d))] as const
    this.half.forEach((t) => t.setSize(...s(2))); this.dof.setSize(...s(2))
    this.mips.forEach((t, i) => { t.setSize(...s(2 ** (i + 1))); this.ups[i].setSize(...s(2 ** (i + 1))) })
    this.u.uAspect.value = w / h
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.scene, this.cam) }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number, cut: boolean) {
    const { mats: m, u, half } = this
    this.r.setRenderTarget(this.main); this.r.clear(); this.r.render(scene, camera)
    u.uInvP.value.copy(camera.projectionMatrixInverse); u.uCamW.value.copy(camera.matrixWorld); u.uCam.value.setFromMatrixPosition(camera.matrixWorld)
    u.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5])
    u.uP.value.copy(camera.projectionMatrix); m.lit.uniforms.uViewM.value.copy(camera.matrixWorldInverse); u.uDt.value = dt; u.uSnap.value = cut ? 1 : 0
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (cut) u.uPrev.value.copy(this.vp)
    u.uSunV.value.copy(U.uSun.value).transformDirection(camera.matrixWorldInverse)
    this.pass(m.half, half[0])
    const hw = half[0].width, hh = half[0].height
    m.blur.uniforms.tA.value = half[0].texture; m.blur.uniforms.uDir.value.set(1 / hw, 0); this.pass(m.blur, half[1])
    m.blur.uniforms.tA.value = half[1].texture; m.blur.uniforms.uDir.value.set(0, 1 / hh); this.pass(m.blur, half[0])
    m.lit.uniforms.tHalf.value = half[0].texture; this.pass(m.lit, this.lit)
    // how far a point 40 m ahead slid across the screen since the last frame
    const p = new THREE.Vector3(0, 0, -40).applyMatrix4(camera.matrixWorld), q = p.clone().applyMatrix4(this.vp); p.applyMatrix4(u.uPrev.value)
    const blur = this.bokeh && !cut && Math.hypot(p.x - q.x, p.y - q.y) > 0.004, sharp = blur ? this.moved : this.lit
    if (blur) this.pass(m.motion, this.moved)
    u.uPrev.value.copy(this.vp); m.final.uniforms.tA.value = sharp.texture
    const was = this.eye[this.e], now = this.eye[(this.e ^= 1)]; m.meter.uniforms.tE.value = was.texture; m.meter.uniforms.tA.value = sharp.texture; this.pass(m.meter, now); m.final.uniforms.tE.value = now.texture
    const dof = this.bokeh && u.uAperture.value > 0.01
    m.final.uniforms.uDofOn.value = dof ? 1 : 0
    if (dof) { m.dof.uniforms.tA.value = sharp.texture; this.pass(m.dof, this.dof) }
    let src = dof ? this.dof.texture : sharp.texture
    this.mips.forEach((t, i) => { m.down.uniforms.tA.value = src; m.down.uniforms.uFirst.value = i ? 0 : 1; this.pass(m.down, t); src = t.texture })
    let low = this.mips[LEVELS - 1].texture
    for (let i = LEVELS - 2; i >= 0; i--) { m.up.uniforms.tA.value = low; m.up.uniforms.tB.value = this.mips[i].texture; this.pass(m.up, this.ups[i]); low = this.ups[i].texture }
    this.pass(m.final, null)
  }
}
