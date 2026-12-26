import * as THREE from 'three'
import { MAP, NOISE, ATMOS, ROOM, U, WATER_Y, patch, rand, withCol } from './shared'

export interface CityData {
  buildings: number[][]; roads: number[][]; lanes: number[][]; trees: number[]; lamps: number[]; parks: number[][]; beaches: number[][]
  quays: number[][]; spans: number[][]; rails: number[][]; channel: number[]
}
export type Props = Record<string, THREE.BufferGeometry>

interface Block { ring: [number, number][]; h: number; base: number; style: number; col: number; seed: number; taper?: number }

/** Extruded footprints. aFac = (metres along the facade, seed, top, style); aTint = (colour, foot). */
function extrude(list: Block[]) {
  const pos: number[] = [], nor: number[] = [], fac: number[] = [], tint: number[] = [], idx: number[] = []
  const lin = (v: number) => (v / 15) ** 2.2
  for (const { ring: r0, h, base, style, col, seed, taper = 1 } of list) {
    const a = r0.reduce((s, p, i) => { const q = r0[(i + 1) % r0.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)
    const ring = a < 0 ? [...r0].reverse() : r0, n0 = pos.length / 3
    const mx = ring.reduce((s, p) => s + p[0], 0) / ring.length, mz = ring.reduce((s, p) => s + p[1], 0) / ring.length
    const up = (p: [number, number]): [number, number] => [mx + (p[0] - mx) * taper, mz + (p[1] - mz) * taper]
    let u = 0
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz)
      if (len < 0.05) return
      const n = pos.length / 3, P = up(p), Q = up(q)
      pos.push(p[0], base, p[1], q[0], base, q[1], Q[0], h, Q[1], P[0], h, P[1])
      for (let k = 0; k < 4; k++) nor.push(dz / len, 0, -dx / len)
      fac.push(u, seed, h, style, u + len, seed, h, style, u + len, seed, h, style, u, seed, h, style)
      idx.push(n, n + 2, n + 1, n, n + 3, n + 2)
      u += len
    })
    const n = pos.length / 3
    for (const p of ring) { const P = up(p); pos.push(P[0], h, P[1]); nor.push(0, 1, 0); fac.push(0, seed, h, style) }
    for (const t of THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), [])) idx.push(n + t[2], n + t[1], n + t[0])
    for (let k = pos.length / 3 - n0; k > 0; k--) tint.push(lin(col >> 8), lin((col >> 4) & 15), lin(col & 15), base)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('aFac', new THREE.Float32BufferAttribute(fac, 4)); g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 4))
  g.setIndex(idx)
  return withCol(g)
}

/**
 * Every facade in the city. Windows are cut back into the wall with view and sun parallax, rooms behind them are
 * interior-mapped, curtain walls mirror a captured skyline, stone carries strata and simulated rain erosion.
 */
const facadeMaterial = () =>
  patch(new THREE.MeshStandardMaterial({ roughness: 0.85, envMapIntensity: 0.55 }), 'facade', {
    out: true,
    common: `
      varying vec4 vFac,vTint;
      #ifdef IS_VERT
        attribute vec4 aFac,aTint;
      #else
        uniform samplerCube tCity;
        float gGlass,gRough; vec3 gGlow,gBump,gT;
        // a room behind the pane: cast the view ray against its walls, then light it with one ceiling lamp
        vec3 room(vec2 f,vec2 size,vec3 rd,float id,float lamp,float T){
          vec3 p=vec3(f*size,0.), s=vec3(size,mix(3.6,6.5,h21(vec2(id,2.2)))); vec3 inv=1./(rd+vec3(1e-4)); vec3 t=(step(0.,rd)*s-p)*inv; float k=min(t.x,min(t.y,t.z)); vec3 q=p+rd*k, u=q/s;
          float hh=h21(vec2(id,5.1)); vec3 wall=mix(mix(vec3(.72,.66,.56),vec3(.52,.62,.66),step(.5,hh)),vec3(.74,.45,.32),step(.86,hh)); vec3 c;
          if(k==t.z){ c=wall; vec2 a=abs(u.xy-vec2(.5,.56))-vec2(.17,.13); c=mix(c,mix(vec3(.75,.36,.16),vec3(.12,.32,.42),h21(vec2(id,8.8))),step(max(a.x,a.y),0.)*step(.45,h21(vec2(id,9.3)))); c=mix(c,vec3(.13,.09,.07),step(u.y,.20+.10*step(.5,fract(u.x*2.3+hh)))); }
          else if(k==t.y) c=rd.y<0.?vec3(.30,.21,.14)*(.8+.3*step(.5,fract(q.x*1.5))):vec3(.80);
          else c=wall*.82;
          vec3 L=vec3(s.x*.5,s.y-.25,s.z*.5)-q; float d2=dot(L,L); vec3 lampc=blackbody(T)*lamp*3.4/(d2+.5);
          float day=exp(-q.z*.42)*.55+.10; return c*(lampc+vec3(.75,.88,1.)*day*(1.-smoothstep(.3,.62,uNight))); }
      #endif`,
    vertex: 'vFac=aFac; vTint=aTint;',
    color: `
      { float st=vFac.w, seed=vFac.y, s1=h21(vec2(seed*91.7,3.1)), s2=h21(vec2(seed*57.3,8.7)), s3=h21(vec2(seed*33.1,1.9));
        float roof=step(.5,vWNormal.y); float y=vWPos.y, u=vFac.x, topd=vFac.z-y; vec3 n=normalize(vec3(vWNormal.x,0.,vWNormal.z)+vec3(1e-5)); gT=vec3(-n.z,0.,n.x);
        vec3 tint=vTint.rgb; bool glassy=st>2.5&&st<4.5; if(glassy) tint=mix(vec3(dot(tint,vec3(.3,.5,.2))),tint,.55); bool low=vFac.z<26.;
        // --- bay rhythm and opening size per construction type
        vec2 cell=st<.5?vec2(mix(2.3,3.4,s3),3.5):st<1.5?vec2(mix(2.0,2.9,s3),3.7):st<2.5?vec2(mix(3.0,4.6,s3),3.2):st<3.5?vec2(1.7,3.9):st<4.5?vec2(mix(1.5,2.4,s3),3.9):st<5.5?vec2(3.1,4.):st<6.5?vec2(1.4,40.):vec2(3.3,3.7);
        vec2 m=st<.5?vec2(.25,.21):st<1.5?vec2(.24,.17):st<2.5?vec2(mix(.07,.16,s2),.19):st<3.5?vec2(.07,.14):st<4.5?vec2(.028,.035+.09*step(.5,s2)):st<5.5?vec2(.27,.02):st<6.5?vec2(.5):vec2(.12,.2);
        float depth=st<2.5?mix(.22,.6,step(1.5,st)):.05; bool shop=low&&st<2.5&&y<4.3&&vTint.a<1.; if(shop){ cell=vec2(4.4,4.3); m=vec2(.07,.16); depth=.45; }
        vec2 q=vec2(u,y)/cell, id=floor(q), f=fract(q), w=fwidth(q)+1e-4; float far=clamp(max(w.x,w.y)*1.5-.3,0.,1.); far=max(far,uCheap);
        vec3 V=normalize(vWPos-cameraPosition); vec3 vt=vec3(dot(V,gT),V.y,max(-dot(V,n),.04));
        // --- wall surface from photographs, layered stone and erosion
        float lay=st<.5?0.:st<1.5?1.:2.; vec2 pu=vec2(u,y)/(st<.5?2.2:st<1.5?4.6:6.); vec3 ph=photo(pu,lay); vec3 rl=relief(pu,lay); vec4 er=texture(tAlbedo,vec3(vec2(u,-y)/31.+seed*7.,8.)); vec3 en=relief(vec2(u,-y)/31.+seed*7.,8.);
        float sr=strata(u,y*.55+seed*40.); vec3 wall=(st<.5?mix(vec3(dot(tint,vec3(.33))),tint,.70)*.82:tint*.86)*mix(ph,vec3(1.),st<.5?.12:.35);
        if(st>.5&&st<1.5) wall*=mix(.80,1.14,sr)*mix(vec3(1.),vec3(1.05,.98,.90),sr); 
        if(st<2.5) wall*=mix(1.,.70,er.r*smoothstep(0.,14.,topd+3.)*.8)*mix(.88,1.06,er.g); gRough=mix(.55,.95,rl.z); gBump=vec3(rl.xy*(st<1.5?.85:.5)+en.xy*(st<2.5?.35:0.),1.);
        // cornice, string courses, plinth
        if(st<1.5&&!shop){ float c=step(topd,1.15)+step(abs(topd-4.6),.22)+step(abs(y-4.45),.24); wall=mix(wall,mix(tint,vec3(.80,.75,.66),.65)*(.82+.2*smoothstep(0.,1.2,topd)),clamp(c,0.,1.)*(st<.5?.9:.5)); }
        // --- the opening: shift the lookup by view parallax, so the reveal shows
        vec2 par=far<.6?vt.xy/vt.z*depth/cell:vec2(0.); vec2 g=f+par*(1.-far); vec2 e=smoothstep(m-w,m+w,f)*smoothstep(m-w,m+w,1.-f), e2=smoothstep(m-w,m+w,g)*smoothstep(m-w,m+w,1.-g);
        float body=(1.-roof)*step(shop?0.:1.3,topd)*step(vTint.a+.4,y)*(st>5.5&&st<6.5?0.:1.); float open=e.x*e.y*body, win=e2.x*e2.y*open; if(far>.99) win=open;
        win=mix(win,(1.-2.*m.x)*(1.-2.*m.y)*.93*body,far); open=mix(open,win,far);
        // sun does not reach the sides of the recess: trace back to the edge of the hole
        vec3 L=vec3(dot(uSun,gT),uSun.y,max(dot(uSun,n),.05)); vec2 sh=g-L.xy/L.z*depth/cell; float lit=step(m.x,sh.x)*step(sh.x,1.-m.x)*step(m.y,sh.y)*step(sh.y,1.-m.y); float shade=mix(1.,mix(.35,1.,lit),open*(1.-far));
        wall=mix(wall,wall*.62,open*(1.-win)*(1.-far)); 
        if(st>4.5&&st<5.5) wall=tint*(.9+.1*ph); if(st>2.5&&st<3.5) wall=tint*.7; if(st>5.5&&st<6.5) wall=tint*.9*(.8+.2*step(.5,fract(y*.2)));
        // Hancock: five tiers of X bracing on the outside
        if(st>6.5){ float side=abs(n.x)>.5?52.:80.; float wd=side*mix(1.,.60,clamp(y/344.,0.,1.)); float X=abs(dot(vWPos.xz-vec2(1296.,-430.),gT.xz))/(wd*.5); float ty=fract(y/61.)*2.-1.; float br=min(abs(X-abs(ty)),1.); float bw=2.3/wd*2.; br=1.-smoothstep(bw,bw+fwidth(X)*1.5,br); br=max(br,1.-smoothstep(.03,.05,abs(fract(y/61.+.5)-.5))); br=max(br,step(.955,X)); wall=vec3(.060,.056,.052)+.05*br; win*=1.-br; }
        // striped awnings over the shopfronts
        float aw=0.; if(shop&&far<1.){ float a=smoothstep(2.75,2.8,y)*step(y,3.65)*step(.35,h21(vec2(id.x,seed*77.))); vec3 ac=mix(mix(vec3(.80,.10,.07),vec3(.98,.62,.05),step(.4,h21(vec2(id.x,seed*31.)))),vec3(.03,.32,.38),step(.72,h21(vec2(id.x,seed*31.)))); wall=mix(wall,mix(ac,vec3(.93,.90,.82),step(.5,fract(u*1.7)))*(.75+.3*(y-2.75)),a*(1.-roof)); aw=a*(1.-roof); win*=1.-a; }
        // --- roofs: gravel, membranes, a few planted ones
        if(roof>.5){ vec2 rp=vWPos.xz/5.; vec3 rf=photo(rp,5.); vec3 a=mix(vec3(.26,.255,.24),vec3(.52,.505,.47),s2)*rf; a=mix(a,vec3(.10,.19,.05)*photo(rp*.6,6.)*(.7+.6*fbm(vWPos.xz*.35)),step(.87,s1)*step(.5,st+1.)); wall=a*(.86+.25*fbm(vWPos.xz*.12)); gBump=vec3(0.,0.,1.); gRough=.95; win=0.; }
        // --- behind the glass
        float r=h21(id+seed*17.3), r2=h21(id*1.7+seed); float night=smoothstep(.36,.66,uNight); float onAmt=mix(.10,shop?.98:mix(.34,.62,s2),night); float on=mix(step(1.-onAmt,r),onAmt,far); float T=(glassy||st>4.5)?mix(3300.,5200.,r2):mix(2350.,3400.,r2);
        float lamp=on*mix(.5,1.35,r2); if(r2>.965&&st<2.5){ T=7600.; lamp*=.35+1.3*flicker(uTime*1.6+r*90.); }
        vec3 inside;
        if(far<.75){ inside=room(clamp(g,0.,1.),cell,vt,r*77.+seed*13.,lamp,T); float dr=h21(id+seed*5.9); float blind=step(1.-dr*.75*step(.35,h21(id*2.3+seed)),(g.y-m.y)/(1.-2.*m.y)); if(!shop) inside=mix(inside,vec3(.72,.68,.60)*(.30*(1.-night)+.16*lamp*blackbody(T)),blind*.92); }
        vec3 avg=vec3(.07,.082,.09)*(1.-night)+blackbody(T)*lamp*.30; inside=far<.75?mix(inside,avg,smoothstep(.3,.75,far)):avg;
        // --- the glass itself: every pane sits at a slightly different angle, so the mirrored city breaks up
        vec2 pane=(vec2(h21(id+3.3+seed),h21(id+9.1+seed))-.5)*(glassy?.030:.016)+(vec2(vnoise(vec2(u,y)*.21+seed*9.),vnoise(vec2(y,u)*.19))-.5)*.028; vec3 gn=normalize(n+gT*pane.x+vec3(0.,pane.y,0.)); vec3 R=reflect(V,gn); R.y=abs(R.y);
        vec3 mir=textureLod(tCity,R,glassy?mix(0.,2.,far):1.2).rgb; float F=.05+.95*pow(1.-clamp(-dot(V,gn),0.,1.),5.); float metal=glassy?(st<3.5?.20:.58):.10; F=mix(F,1.,metal);
        vec3 gt=glassy&&st>3.5?mix(vec3(1.),tint*1.7,.62):vec3(1.); 
        gGlass=win; gGlow=(inside*(1.-F)*(glassy?mix(vec3(1.),tint*1.5,.5):vec3(1.))*mix(1.,3.4,night)+mir*F*gt)*win; diffuseColor.rgb=mix(wall*shade,vec3(.008),win); gRough=mix(gRough,.07,win); gBump=mix(gBump,vec3(0.,0.,1.),max(win,far));
      }`,
    surface: 'roughnessFactor=gRough; metalnessFactor=0.;',
    normal: 'if(vWNormal.y<.5) normal=bump(normal,gT,vec3(0.,1.,0.),gBump.xy);',
    emissive: 'totalEmissiveRadiance+=gGlow;',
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


/** Trees seen from the air: the same leaf clusters on a bare trunk, a fraction of the triangles. */
function farTree(seed: number) {
  const r = rand(seed), lp: number[] = [], ln: number[] = [], lu: number[] = [], li: number[] = []
  for (let k = 0; k < 15; k++) {
    const a = r() * 6.28, h = r() * 2 - 1, q = Math.sqrt(1 - h * h) * (0.4 + 0.6 * r()), c = new THREE.Vector3(Math.cos(a) * q * 2.3, 6 + h * 2.2, Math.sin(a) * q * 2.3)
    const x = new THREE.Vector3(r() - 0.5, r() * 0.5, r() - 0.5).normalize(), b = new THREE.Vector3().crossVectors(x, new THREE.Vector3(0, 1, 0)).normalize(), t = new THREE.Vector3().crossVectors(x, b), m = lp.length / 3
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { lp.push(c.x + (b.x * i + t.x * j) * 1.75, c.y + (b.y * i + t.y * j) * 1.75, c.z + (b.z * i + t.z * j) * 1.75); const o = c.clone().sub(new THREE.Vector3(0, 4.6, 0)).normalize(); ln.push(o.x, o.y, o.z); lu.push(i * 0.5 + 0.5, j * 0.5 + 0.5) }
    li.push(m, m + 1, m + 2, m, m + 2, m + 3)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(lu, 2)); g.setIndex(li)
  return withCol(g)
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


export function signTexture(font: string) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 192
  const x = c.getContext('2d')!; x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 192)
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `500 150px ${font}`
  if ('letterSpacing' in x) (x as unknown as { letterSpacing: string }).letterSpacing = '34px'
  x.fillText('OBÉLIX', 530, 104)
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t
}


const ribbon = (lines: { p: [number, number][]; w: number }[], y: number) => {
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (const { p, w } of lines) {
    let s = 0
    p.forEach((c, i) => {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / L) * w, nz = ((b[0] - a[0]) / L) * w
      if (i) s += Math.hypot(c[0] - p[i - 1][0], c[1] - p[i - 1][1])
      const n = pos.length / 3
      pos.push(c[0] + nx, y, c[1] + nz, c[0] - nx, y, c[1] - nz); uv.push(1, s, -1, s)
      if (i) idx.push(n - 2, n + 1, n - 1, n - 2, n, n + 1)
    })
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); return withCol(g)
}
const pairs = (a: number[], from = 0): [number, number][] => { const o: [number, number][] = []; for (let k = from; k + 1 < a.length; k += 2) o.push([a[k] / 10, a[k + 1] / 10]); return o }

const STONE = `vec2 su=vec2(abs(vWNormal.x)>.5?vWPos.z:vWPos.x,vWPos.y); vec3 sp=photo(su/4.,1.); float sg=strata(su.x,su.y*1.3); vec4 se=texture(tAlbedo,vec3(vec2(su.x,-su.y)/14.,8.));`

export class City {
  group = new THREE.Group()
  /** upper floors of the real 400 W Huron; scale.y lifts them off for the plan view */
  tower: THREE.Mesh
  /** trees near the restaurant and near the river, drawn only when the camera is there */
  readonly nearTrees = new THREE.Group()
  /** small things a mirror can do without */ readonly detail = new THREE.Group()
  /** everything the dining room cannot see */ readonly far = new THREE.Group()
  private beacon: THREE.Mesh

  constructor(data: CityData, props: Props, flow: THREE.Texture, font: string, low: boolean) {
    const g = this.group, detail = this.detail, far = this.far, o = new THREE.Object3D(), r = rand(3)
    flow.colorSpace = THREE.NoColorSpace; flow.minFilter = flow.magFilter = THREE.LinearFilter; flow.flipY = false
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number, number, (number | [number, number, number])?][], cast = true, parent: THREE.Object3D = g) => {
      const m = new THREE.InstancedMesh(geo, mat, at.length)
      at.forEach(([x, y, z, ry, s = 1], i) => { o.position.set(x, y, z); o.rotation.set(0, ry, 0); if (typeof s === 'number') o.scale.setScalar(s); else o.scale.set(...s); o.updateMatrix(); m.setMatrixAt(i, o.matrix) })
      m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; parent.add(m); return m
    }

    g.add(detail, far)
    // ---- buildings
    const fac = facadeMaterial()
    const list: Block[] = data.buildings.map((b, i) => ({ ring: pairs(b, 4), h: b[0] / 10, base: b[1] / 10, style: b[2], col: b[3], seed: (i * 0.6180339) % 1 }))
    // low-rise neighbourhoods carry on past the edge of the map
    for (let k = 0; k < (low ? 500 : 1500); k++) {
      const side = r(), x = side < 0.4 ? -1050 - r() * 1500 : -900 + r() * 3000, z = side < 0.4 ? -1600 + r() * 4600 : side < 0.72 ? -980 - r() * 1500 : 2200 + r() * 1300
      if (x > 1000 && z < 0) continue
      const gx = Math.round(x / 60) * 60, gz = Math.round(z / 34) * 34, w = 9 + r() * 20, d = 7 + r() * 5, tall = r() > 0.965
      list.push({ ring: [[gx - w, gz - d], [gx + w, gz - d], [gx + w, gz + d], [gx - w, gz + d]], h: tall ? 40 + r() * 50 : 6 + r() * 9, base: 0, style: tall ? 2 : r() > 0.3 ? 0 : 1, col: [0xa54, 0xb65, 0xc86, 0xeda, 0xddc][Math.floor(r() * 5)], seed: r() })
    }
    // 875 North Michigan, the former Hancock: tapered, cross-braced, twin masts
    list.push({ ring: [[1256, -456], [1336, -456], [1336, -404], [1256, -404]], h: 344, base: 0, style: 7, col: 0x222, seed: 0.42, taper: 0.6 })
    const { x0, x1, z0, z1, h } = ROOM
    // the rest of our own block's ground floor, around the dining room
    list.push({ ring: [[-37.5, -18.5], [x0 - 0.4, -18.5], [x0 - 0.4, z1 + 0.15], [-37.5, z1 + 0.15]], h: h + 0.3, base: 0, style: 0, col: 0xa54, seed: 0.31 })
    list.push({ ring: [[x0 - 0.4, -18.5], [x1 + 0.15, -18.5], [x1 + 0.15, z0 - 0.4], [x0 - 0.4, z0 - 0.4]], h: h + 0.3, base: 0, style: 0, col: 0xa54, seed: 0.31 })
    const blocks = new THREE.Mesh(extrude(list), fac); blocks.castShadow = blocks.receiveShadow = true
    this.tower = new THREE.Mesh(extrude([{ ring: [[-37.5, -18.5], [x1 + 0.15, -18.5], [x1 + 0.15, z1 + 0.15], [-37.5, z1 + 0.15]], h: 44, base: 0.02, style: 0, col: 0xb65, seed: 0.31 }]), fac)
    this.tower.position.y = h + 0.3; this.tower.castShadow = this.tower.receiveShadow = true
    g.add(blocks, this.tower)

    // ---- Marina City: scalloped balcony slabs, one draw call, 60 storeys, two towers
    const petal = new THREE.Shape(), N = 16, pts: THREE.Vector2[] = []
    for (let k = 0; k < N * 9; k++) { const a = (k / (N * 9)) * Math.PI * 2, c = Math.abs(Math.cos((a * N) / 2)); pts.push(new THREE.Vector2(Math.cos(a), Math.sin(a)).multiplyScalar(12.6 + 4.6 * c ** 0.62)) }
    petal.setFromPoints(pts)
    const slab = withCol(new THREE.ExtrudeGeometry(petal, { depth: 1, bevelEnabled: false }).rotateX(-Math.PI / 2))
    const concrete = patch(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), 'marina', { out: true, color: 'diffuseColor.rgb=vec3(.70,.66,.57)*mix(vec3(1.),photo(vWPos.xz/5.+vWPos.y*.13,2.),.7);', normal: 'normal=normalize(normal);' })
    const floors: [number, number, number, number, [number, number, number]][] = [], cores: Block[] = []
    for (const [x, z, ry] of [[850, 747, 0], [796, 775, 0.2]]) {
      for (let k = 0; k < 19; k++) floors.push([x, 3 + k * 2.55, z, ry, [0.97, 0.75, 0.97]])
      for (let k = 0; k < 41; k++) floors.push([x, 58 + k * 2.86, z, ry, [1, k % 41 === 40 ? 1.4 : 0.95, 1]])
      const ring = (q: number): [number, number][] => Array.from({ length: 24 }, (_, i) => [x + Math.cos((i / 24) * 6.2832) * q, z + Math.sin((i / 24) * 6.2832) * q])
      cores.push({ ring: ring(5.4), h: 58, base: 0, style: 2, col: 0xdcb, seed: 0.2 }, { ring: ring(12.3), h: 175, base: 57, style: 4, col: 0x567, seed: 0.77 }, { ring: ring(5.6), h: 187, base: 175, style: 6, col: 0xddc, seed: 0.1 })
    }
    inst(slab, concrete, floors, true, far)
    const core = new THREE.Mesh(extrude(cores), fac); core.castShadow = core.receiveShadow = true; far.add(core)
    // broadcast masts: Hancock's pair, Trump's spire
    inst(withCol(new THREE.CylinderGeometry(0.35, 1.5, 1, 8).translate(0, 0.5, 0)), patch(new THREE.MeshStandardMaterial({ roughness: 0.5 }), 'mast', { out: true, color: 'diffuseColor.rgb=mix(vec3(.85),vec3(.75,.10,.06),step(.5,fract(vWPos.y/22.)));', emissive: 'totalEmissiveRadiance+=vec3(6.,.3,.2)*step(.96,vLocal.y)*uNight*step(0.,sin(uTime*2.4));' }), [[1281, 344, -431, 0, [1, 113, 1]], [1312, 344, -431, 0, [1, 105, 1]]])

    // ---- ground: city blocks out to the horizon, with water and dining room cut out of it
    const flowU = { tFlow: { value: flow } }
    const LAND = `uniform sampler2D tFlow; float sdfAt(vec2 p){ vec2 u=(p-vec2(${MAP.cx}.,${MAP.cz}.))/${(MAP.half * 2).toFixed(1)}+.5; if(all(lessThan(abs(u-.5),vec2(.4985)))) return texture2D(tFlow,u).r*2.-1.; return p.x>2590.||(p.y<-1190.&&p.x>1130.+(p.y+1190.)*.42)||(p.y>2390.&&p.x>2100.)?1.:-1.; }`
    const ground = new THREE.Mesh(withCol(new THREE.PlaneGeometry(26000, 26000, 40, 40).rotateX(-Math.PI / 2)), patch(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.3 }), 'ground', {
      out: true, uniforms: flowU, common: `varying float vG; float gr_; vec2 gb_;
        #ifndef IS_VERT
          ${LAND}
        #endif`,
      mask: `if(sdfAt(vWPos.xz)>-.06) discard; if(vWPos.x>${x0.toFixed(1)}&&vWPos.x<${x1.toFixed(1)}&&vWPos.z>${z0.toFixed(1)}&&vWPos.z<${z1.toFixed(1)}) discard;`,
      color: `{ vec2 p=vWPos.xz; float d=length(cameraPosition-vWPos); vec3 pv=photo(p/3.1,4.); vec3 rl=relief(p/3.1,4.); gr_=rl.z; gb_=rl.xy*(1.-smoothstep(20.,90.,d));
        vec3 pave=vec3(.33,.315,.29)*mix(pv,vec3(1.),smoothstep(30.,220.,d)*.7)*(.80+.34*fbm(p*.055));
        // yards and verges of the outer neighbourhoods
        float yard=smoothstep(.47,.60,fbm(p*.026))*smoothstep(260.,620.,length(p))*(1.-smoothstep(300.,620.,p.y))*(1.-smoothstep(600.,1100.,p.x)); pave=mix(pave,mix(vec3(.12,.23,.05),vec3(.22,.33,.08),fbm(p*.16)),yard*.85);
        // beyond the mapped streets: a quilt of roofs, yards and avenues
        float out_=smoothstep(1500.,2100.,max(abs(p.x-800.),abs(p.y-600.))); vec2 b=p/vec2(100.,64.), bi=floor(b), bf=fract(b); vec2 aa=fwidth(b)+.02; vec2 rd=smoothstep(.5-.07-aa,vec2(.5-.07),abs(bf-.5)); float road=max(rd.x,rd.y);
        vec2 l=floor(p/vec2(11.,15.)); float lr=h21(l); vec3 q=mix(vec3(.42,.36,.30),vec3(.58,.55,.50),lr); q=mix(q,vec3(.42,.20,.14),step(.72,lr)); q=mix(q,vec3(.13,.25,.07),max(step(h21(l+7.),.36),step(h21(bi+3.),.09))); q=mix(q,vec3(.22,.215,.21),road);
        q=mix(q,vec3(.33,.33,.25),smoothstep(1400.,5000.,d)); diffuseColor.rgb=mix(pave,q,out_); }`,
      surface: 'roughnessFactor=mix(.7,1.,gr_);', normal: 'normal=bump(normal,vec3(1.,0.,0.),vec3(0.,0.,1.),gb_);',
      emissive: '{ vec2 b=vWPos.xz/vec2(100.,64.); vec2 e=abs(fract(b)-.5); float far=smoothstep(1500.,2100.,max(abs(vWPos.x-800.),abs(vWPos.z-600.))); float av=smoothstep(.47,.5,max(e.x,e.y)); totalEmissiveRadiance+=blackbody(2300.)*(av*.55+.10*step(.80,h21(floor(vWPos.xz/14.))))*far*smoothstep(.5,.85,uNight); }',
    }))
    ground.receiveShadow = true; g.add(ground)

    // ---- lawns and sand
    const flat = (rings: number[][], y: number) => {
      const pos: number[] = [], idx: number[] = []
      for (const a of rings) { let p = pairs(a); if (p.reduce((s, c, i) => { const q = p[(i + 1) % p.length]; return s + c[0] * q[1] - q[0] * c[1] }, 0) < 0) p = p.reverse(); const n = pos.length / 3; for (const c of p) pos.push(c[0], y, c[1]); for (const t of THREE.ShapeUtils.triangulateShape(p.map((c) => new THREE.Vector2(...c)), [])) idx.push(n + t[2], n + t[1], n + t[0]) }
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); q.setIndex(idx); return withCol(q)
    }
    const lawn = new THREE.Mesh(flat(data.parks, 0.06), patch(new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.25 }), 'lawn', { out: true, color: 'diffuseColor.rgb=mix(vec3(.13,.27,.045),vec3(.25,.38,.08),fbm(vWPos.xz*.07))*mix(photo(vWPos.xz/3.,6.),vec3(1.),.35)*(.92+.10*step(.5,fract((vWPos.x+vWPos.z*.4)/9.)));' }))
    const sand = new THREE.Mesh(flat(data.beaches, 0.05), patch(new THREE.MeshStandardMaterial({ roughness: 1 }), 'sand', { out: true, color: 'diffuseColor.rgb=vec3(.86,.70,.47)*(.85+.25*fbm(vWPos.xz*.2));' }))
    lawn.receiveShadow = sand.receiveShadow = true; detail.add(lawn, sand)

    // ---- roads with lane paint; the paint wears where tyres run
    const roads = new THREE.Mesh(ribbon(data.roads.map((a) => ({ p: pairs(a, 1), w: a[0] / 2 })), 0.09), patch(new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.4 }), 'road', {
      out: true, common: `varying vec2 vRd; float rr_; vec2 rb_;`, vertex: 'vRd=uv;',
      color: `{ vec2 p=vWPos.xz; float d=length(cameraPosition-vWPos); vec3 rl=relief(p/4.,3.); rr_=rl.z; rb_=rl.xy*(1.-smoothstep(15.,70.,d)); diffuseColor.rgb=vec3(.145,.145,.150)*mix(photo(p/4.,3.),vec3(1.),smoothstep(60.,300.,d))*(.78+.5*fbm(p*.13));
        float a=abs(vRd.x), aw=fwidth(vRd.x)+.012; float mid=(1.-smoothstep(.018,.018+aw,abs(a-.028))), dash=(1.-smoothstep(.014,.014+aw,abs(a-.5)))*step(.45,fract(vRd.y/9.)), kerb=1.-smoothstep(.02,.02+aw,abs(a-.955)); float wear=smoothstep(.25,.6,fbm(p*.9)); float fd=1.-smoothstep(500.,1300.,d);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.88,.62,.08),mid*wear*fd*.9); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80),dash*wear*fd*.8); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.55,.53,.48),kerb*.8); }`,
      surface: 'roughnessFactor=mix(.55,.95,rr_)-.2*smoothstep(.55,.7,fbm(vWPos.xz*.2));', normal: 'normal=bump(normal,vec3(1.,0.,0.),vec3(0.,0.,1.),rb_);',
    }))
    roads.receiveShadow = true; g.add(roads)

    // ---- quays: layered limestone, a promenade on top
    const qp: number[] = [], qn: number[] = [], qi: number[] = [], prom: { p: [number, number][]; w: number }[] = []
    for (const q of data.quays) {
      const s = q[0], p = pairs(q, 1)
      for (let i = 1; i < p.length; i++) {
        const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / L) * s, nz = ((bx - ax) / L) * s, n = qp.length / 3
        qp.push(ax, WATER_Y - 1, az, bx, WATER_Y - 1, bz, bx, 0.75, bz, ax, 0.75, az); for (let k = 0; k < 4; k++) qn.push(nx, 0, nz)
        qi.push(...(s > 0 ? [n, n + 1, n + 2, n, n + 2, n + 3] : [n, n + 2, n + 1, n, n + 3, n + 2]))
      }
      prom.push({ w: 3.4, p: p.map((c, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [c[0] + ((b[1] - a[1]) / L) * s * 3.4, c[1] - ((b[0] - a[0]) / L) * s * 3.4] }) })
    }
    const qg = new THREE.BufferGeometry(); qg.setAttribute('position', new THREE.Float32BufferAttribute(qp, 3)); qg.setAttribute('normal', new THREE.Float32BufferAttribute(qn, 3)); qg.setIndex(qi)
    const quay = new THREE.Mesh(withCol(qg), patch(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), 'quay', { out: true,
      color: `{ ${STONE} diffuseColor.rgb=mix(vec3(.60,.53,.42),vec3(.80,.74,.62),sg)*sp*mix(1.,.62,se.r*.8); float wl=vWPos.y-(${WATER_Y.toFixed(1)}); diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.42,.50,.38),diffuseColor.rgb,smoothstep(.2,1.3,wl+.4*vnoise(su*.8))); }` }))
    const walk = new THREE.Mesh(ribbon(prom, 0.13), patch(new THREE.MeshStandardMaterial({ roughness: 0.9 }), 'walk', { out: true, color: 'diffuseColor.rgb=vec3(.74,.67,.55)*photo(vWPos.xz/2.4,4.)*(.88+.2*fbm(vWPos.xz*.2));' }))
    quay.receiveShadow = walk.receiveShadow = true; far.add(quay); detail.add(walk)

    // ---- bridges: deck, two cut trusses, a pair of bridgehouses
    const maroon = patch(new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.2 }), 'maroon', { out: true, color: 'float rn=fbm(vWPos.xy*.8+vWPos.z*.7); diffuseColor.rgb=mix(vec3(.30,.045,.035),vec3(.36,.14,.07),smoothstep(.55,.75,rn));' })
    const cop = patch(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'house', { out: true, color: `{ ${STONE} float pt=floor(vCol.b*4.+.5); diffuseColor.rgb=pt<.5?vec3(.78,.72,.60)*sp*mix(.88,1.1,sg)*mix(1.,.8,se.r):pt<1.5?vec3(.03,.05,.06):vec3(.20,.46,.38)*(.8+.4*fbm(vWPos.xz*2.+vWPos.y)); }`, surface: 'if(abs(vCol.b-.25)<.1) roughnessFactor=.1;' })
    const deckAt: [number, number, number, number, [number, number, number]][] = [], trussAt: typeof deckAt = [], houseAt: [number, number, number, number, number][] = []
    for (const [kind, w, ax, az, bx, bz] of data.spans.map((s) => s.map((v, i) => (i ? v / 10 : v)))) {
      const L = Math.hypot(bx - ax, bz - az) + 5, cx = (ax + bx) / 2, cz = (az + bz) / 2, ry = -Math.atan2(bz - az, bx - ax), nx = -(bz - az) / L, nz = (bx - ax) / L
      if (!kind) deckAt.push([cx, -0.42, cz, ry, [L, 0.9, w + 4]])
      for (const s of [-1, 1]) trussAt.push([cx + nx * s * (w / 2 + 1.6), 0.4, cz + nz * s * (w / 2 + 1.6), ry, [L / 64, kind ? 1.5 : 1, 1]])
      if (!kind) for (const s of [-1, 1]) houseAt.push([(s < 0 ? ax : bx) + nx * s * (w / 2 + 6), -0.6, (s < 0 ? az : bz) + nz * s * (w / 2 + 6), ry, 0.86])
    }
    inst(withCol(new THREE.BoxGeometry(1, 1, 1)), maroon, deckAt, true, far); inst(props.truss, maroon, trussAt, true, far); inst(props.house, cop, houseAt, true, far)

    // ---- the 'L': track deck and paired columns
    const beam: [number, number, number, number, [number, number, number]][] = [], posts: typeof beam = []
    for (const line of data.rails) { const p = pairs(line); let k = 0; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az); if (L < 0.6) continue; const ry = -Math.atan2(bz - az, bx - ax); beam.push([(ax + bx) / 2, 6.1, (az + bz) / 2, ry, [L + 0.4, 0.75, 3.6]]); for (; k < L; k += 15) for (const s of [-1, 1]) posts.push([ax + ((bx - ax) * k) / L - ((bz - az) / L) * s * 2.6, 2.9, az + ((bz - az) * k) / L + ((bx - ax) / L) * s * 2.6, ry, [0.4, 5.8, 0.4]]); k -= L } }
    const elev = patch(new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), 'elev', { out: true, color: 'diffuseColor.rgb=mix(vec3(.30,.27,.22),vec3(.34,.17,.09),smoothstep(.5,.75,fbm(vWPos.xz*.7+vWPos.y)));' })
    inst(withCol(new THREE.BoxGeometry(1, 1, 1)), elev, [...beam, ...posts], true, far)

    // ---- rooftops: plant with cut fan wells, timber water tanks
    const plantAt: [number, number, number, number, number][] = [], tankAt: typeof plantAt = [], near = (x: number, z: number) => Math.min(Math.hypot(x - 700, z - 780), Math.hypot(x, z)) < (low ? 330 : 700)
    for (const b of list) {
      const xs = b.ring.map((p) => p[0]), zs = b.ring.map((p) => p[1]), a = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)], w = a[1] - a[0], d = a[3] - a[2], cx = (a[0] + a[1]) / 2, cz = (a[2] + a[3]) / 2
      if (w < 12 || d < 9 || b.h < 7 || b.style > 5 || !near(cx, cz) || b.ring.length > 9) continue
      const n = 1 + Math.floor(r() * Math.min(4, (w * d) / 260))
      for (let k = 0; k < n; k++) plantAt.push([cx + (r() - 0.5) * w * 0.55, b.h, cz + (r() - 0.5) * d * 0.5, r() > 0.5 ? 0 : 1.5708, 0.8 + r() * 0.7])
      if (b.style === 0 && b.h > 14 && b.h < 45 && r() > 0.62) tankAt.push([cx + w * 0.24, b.h, cz - d * 0.2, r(), 0.8])
    }
    const metal = patch(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.3 }), 'plant', { out: true, color: 'diffuseColor.rgb=mix(vec3(.62,.64,.64),vec3(.10),step(.3,vCol.b))*(.85+.3*vnoise(vWPos.xz*.9));' })
    const timber = patch(new THREE.MeshStandardMaterial({ roughness: 0.9 }), 'tank', { out: true, color: 'diffuseColor.rgb=mix(vec3(.34,.21,.12)*(.7+.6*vnoise(vec2(atan(vLocal.x,vLocal.z)*14.,vLocal.y*.6))),vec3(.17,.15,.13),step(.3,vCol.b));' })
    inst(props.plant, metal, plantAt, false, detail); inst(props.tank, timber, tankAt, true, detail)

    // ---- river terraces: striped umbrellas along the sunny bank
    const umb: [number, number, number, number, number][] = []
    for (const { p } of prom) for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), x = p[i][0], z = p[i][1]; if (z < 560 || z > 1000 || x < 40 || x > 1500 || r() > 0.55) continue; for (let s = 2; s < Math.min(L, 40); s += 4.6) if (r() > 0.25) umb.push([p[i - 1][0] + ((x - p[i - 1][0]) * s) / L + r() * 1.6, 0.13, p[i - 1][1] + ((z - p[i - 1][1]) * s) / L + r() * 1.6, r() * 3, 1.15]) }
    inst(props.umbrella, patch(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), 'umbrella', { out: true, color: '{ float k=h21(floor(vWPos.xz/9.)); vec3 a=k<.34?vec3(.86,.09,.06):(k<.67?vec3(1.,.60,.03):vec3(.02,.38,.47)); float pt=floor(vCol.b*4.+.5); diffuseColor.rgb=pt<.5?a:(pt>2.5?vec3(.95,.92,.84):vec3(.75)); }', emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*uSunColor*.22*step(1.8,vLocal.y)*(1.-smoothstep(.3,.6,uNight));' }), umb, true, detail)

    // ---- street lamps near the camera path
    const lampAt: [number, number, number, number, number][] = []
    for (const [x, z] of pairs(data.lamps)) if (Math.hypot(x, z) < 260 || Math.hypot(x - 760, z - 800) < (low ? 200 : 420)) lampAt.push([x, 0, z, r() * 3, 1])
    inst(props.lamp, patch(new THREE.MeshStandardMaterial({ roughness: 0.5 }), 'lamp', { out: true, color: 'diffuseColor.rgb=mix(vec3(.05,.10,.09),vec3(.93),step(.6,vCol.b));', emissive: 'totalEmissiveRadiance+=blackbody(2900.)*9.*step(.6,vCol.b)*smoothstep(.42,.7,uNight);' }), lampAt, false, detail)

    // ---- trees in full summer leaf
    const spots = pairs(data.trees), close: [number, number][] = [], away: [number, number][] = []
    for (let x = -34; x < 5; x += 9.5) spots.push([x, 15.2])
    for (let z = -16; z < 0; z += 9.5) spots.push([11, z])
    // OpenStreetMap maps park trees better than street trees: plant the kerbs of River North
    for (const a of data.roads) {
      const w = a[0] / 2 + 2.4, p = pairs(a, 1); let k = 6
      for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L; for (; k < L; k += 13) { const x = ax + ux * k, z = az + uz * k; if (Math.hypot(x, z) > (low ? 420 : 860) || Math.hypot(x, z) < 34) continue; for (const s of [-1, 1]) if (r() > 0.42) spots.push([x - uz * w * s, z + ux * w * s]) } k -= L }
    }
    for (const p of spots) (Math.hypot(p[0], p[1]) < 95 ? close : away).push(p)
    const mask = leafMask()
    const wood = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), 'wood-tree', { out: true, color: 'diffuseColor.rgb=vec3(.19,.14,.10)*(.6+.8*vnoise(vLocal.xy*9.));' })
    const leafFor = (key: string) => patch(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, alphaMap: mask, alphaTest: 0.4 }), key, {
      out: true, vertex: 'transformed+=.05*sin(uTime*1.3+position.yzx*2.+instanceMatrix[3].x);',
      color: 'diffuseColor.rgb=mix(vec3(.085,.21,.028),vec3(.27,.40,.055),h31(floor(vWPos*.8)))*mix(.62,1.12,smoothstep(3.,8.,vLocal.y));',
      // sunlight passing through the leaf: subsurface approximation
      emissive: 'totalEmissiveRadiance+=vec3(.36,.52,.04)*uSunColor*(pow(max(dot(normalize(vWPos-cameraPosition),uSun),0.),2.)*.55+.07)*(1.-smoothstep(.35,.65,uNight))*cloudShade(vWPos);',
    })
    const depth = () => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: mask, alphaTest: 0.4 })
    const put = (p: [number, number][], v: number) => p.map(([x, z], i): [number, number, number, number, number] => { const q = rand(i * 7 + v); return [x, 0, z, q() * 6.28, 0.75 + q() * 0.4] })
    ;[21, 34, 55].forEach((seed, v) => {
      const t = fractalTree(seed), at = put(close.filter((_, i) => i % 3 === v), v)
      inst(t.wood, wood, at, true, this.nearTrees); inst(t.leaf, leafFor('leaf'), at, true, this.nearTrees).customDepthMaterial = depth()
    })
    g.add(this.nearTrees)
    const some = low ? away.filter((_, i) => i % 3 === 0) : away
    ;[5, 6].forEach((seed, v) => { inst(farTree(seed), leafFor('leaf-far'), put(some.filter((_, i) => i % 2 === v), v), true, far).customDepthMaterial = depth() })

    // ---- rooftop steam: short volumes marched through 3D noise, lit by the sun
    const plumes = list.filter((b) => b.h > 30 && b.h < 200 && b.ring.length < 9 && near(b.ring[0][0], b.ring[0][1])).filter((_, i) => i % 5 === 0).slice(0, low ? 4 : 10)
    const steam = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide, uniforms: U,
      vertexShader: 'varying vec3 vP,vC; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; vC=instanceMatrix[3].xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform float uTime,uNight; uniform vec3 uSun,uSunColor,uDisc,uMoon; varying vec3 vP,vC; ${NOISE}${ATMOS}
        const vec3 B=vec3(9.,13.,9.);
        float d_(vec3 p){ float h=(p.y+13.)/26.; vec3 q=p; q.x-=h*h*6.; q.z-=h*h*2.5; float w=mix(.9,5.4,h); float r=length(q.xz)/w; float n=fbm3(vec3(q.x*.36,q.y*.27-uTime*1.05,q.z*.36)+vC*.1); return clamp((n*1.5-.42-r*.62)*2.2,0.,1.)*smoothstep(0.,.06,h)*pow(max(1.-h,0.),1.2); }
        void main(){ vec3 ro=cameraPosition-vC,rd=normalize(vP-cameraPosition); vec3 iv=1./rd; vec3 a=(-B-ro)*iv,b=(B-ro)*iv; vec3 mn=min(a,b),mx=max(a,b); float t0=max(max(mn.x,mn.y),max(mn.z,0.)),t1=min(mx.x,min(mx.y,mx.z)); if(t1<=t0) discard;
          float st=(t1-t0)/14., t=t0+st*h21(gl_FragCoord.xy), T=1.; vec3 A=vec3(0.); vec3 sky=skyGrad(vec3(0.,.6,.8));
          for(int i=0;i<14;i++){ vec3 p=ro+rd*t; float r=d_(p); if(r>.01){ float s=exp(-d_(p+uSun*2.2)*2.2); float al=1.-exp(-r*st*.34); A+=T*al*(uSunColor*s*.95+sky*.55); T*=1.-al; } t+=st; }
          gl_FragColor=vec4(A/max(1.-T,.001),1.-T); }`,
    }), plumes.length)
    plumes.forEach((b, i) => { o.position.set(b.ring[0][0] * 0.6 + b.ring[2][0] * 0.4, b.h + 13, b.ring[0][1] * 0.6 + b.ring[2][1] * 0.4); o.rotation.set(0, 0, 0); o.scale.set(18, 26, 18); o.updateMatrix(); steam.setMatrixAt(i, o.matrix) })
    steam.frustumCulled = false; g.add(steam)

    // ---- illuminated name on both street fronts
    const sign = new THREE.ShaderMaterial({ uniforms: { ...U, map: { value: signTexture(font) } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      // painted cream by day, neon by night with the odd hesitation of an old transformer
      fragmentShader: `uniform sampler2D map; uniform float uTime,uNight; uniform vec3 uAccent; varying vec2 vUv; ${NOISE} void main(){ float a=texture2D(map,vUv).r; if(a<.02) discard; float f=mix(1.,.82+.36*flicker(uTime),uNight); gl_FragColor=vec4(mix(vec3(1.,.95,.84)*1.15,mix(uAccent,vec3(1.,.9,.75),.45)*4.2*f,smoothstep(.3,.6,uNight)),a); }` })
    for (const [x, z, ry] of [[x1 + 0.42, 2, Math.PI / 2], [-2, z1 + 0.42, 0]]) {
      const back = new THREE.Mesh(withCol(new THREE.BoxGeometry(9.2, 1.0, 0.16)), patch(new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.9, clearcoatRoughness: 0.08 }), 'fascia', { out: true, color: 'diffuseColor.rgb=uDeep;' }))
      back.position.set(x - (ry ? 0.1 : 0), 4.75, z - (ry ? 0 : 0.1)); back.rotation.y = ry; back.castShadow = true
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
