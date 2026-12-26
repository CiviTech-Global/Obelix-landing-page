import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { NOISE } from '../world/shared'

const V = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'

/** Photograph that melts into the next through displacement and a fractal alpha mask; the pointer drags the surface via a flow map. */
export function PlateViewer({ ids, active, alt }: { ids: string[]; active: number; alt: string }) {
  const host = useRef<HTMLDivElement>(null)
  const go = useRef<(i: number) => void>(() => {})

  useEffect(() => {
    const el = host.current!
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let r: THREE.WebGLRenderer
    try { r = new THREE.WebGLRenderer({ alpha: true, antialias: false, premultipliedAlpha: false }) } catch { return }
    r.setPixelRatio(Math.min(devicePixelRatio, 1.75)); r.outputColorSpace = THREE.LinearSRGBColorSpace
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad)
    const tl = new THREE.TextureLoader(), tex = ids.map((id) => tl.load(`${import.meta.env.BASE_URL}photos/${id}.webp`))
    const mk = () => new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, depthBuffer: false })
    let a = mk(), b = mk()
    const flow = new THREE.ShaderMaterial({ vertexShader: V, uniforms: { tP: { value: null }, uM: { value: new THREE.Vector2(-1, -1) }, uV: { value: new THREE.Vector2() } }, fragmentShader: 'varying vec2 vUv; uniform sampler2D tP; uniform vec2 uM,uV; void main(){ vec2 c=texture2D(tP,vUv).rg*.955; c+=uV*smoothstep(.22,0.,length(vUv-uM)); gl_FragColor=vec4(clamp(c,-1.,1.),0.,1.); }' })
    const show = new THREE.ShaderMaterial({
      vertexShader: V, transparent: true, uniforms: { tA: { value: tex[0] }, tB: { value: tex[0] }, tF: { value: null }, uT: { value: 1 }, uIn: { value: 0 }, uTime: { value: 0 } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D tA,tB,tF; uniform float uT,uIn,uTime; ${NOISE}
        void main(){ vec2 f=texture2D(tF,vUv).rg; float n=fbm(vUv*3.2+3.), n2=fbm(vUv*7.+n*2.); vec2 d=(vec2(n,n2)-.5);
          float m=smoothstep(0.,.16,uT*1.35-mix(n,1.-vUv.y,.45)-.02); vec2 z=(vUv-.5)*(1.-.05*uIn)+.5;
          vec3 A=texture2D(tA,z+d*uT*.32-f*.10).rgb,B; vec2 q=z+d*(1.-uT)*.32-f*.10; B=vec3(texture2D(tB,q+f*.012).r,texture2D(tB,q).g,texture2D(tB,q-f*.012).b);
          vec3 c=mix(A,B,m); float al=smoothstep(0.,.1,uIn*1.5-fbm(vUv*2.6+9.)*.9-length(vUv-.5)*.35); gl_FragColor=vec4(c,al); }`,
    })
    r.domElement.className = 'plate-canvas'; r.domElement.setAttribute('aria-hidden', 'true'); el.append(r.domElement)
    const size = () => r.setSize(el.clientWidth, el.clientHeight, false); size()
    const ro = new ResizeObserver(size); ro.observe(el)
    let cur = 0, vis = false, raf = 0, last = 0
    const m = new THREE.Vector2(-1, -1), v = new THREE.Vector2()
    const move = (e: PointerEvent) => { const q = el.getBoundingClientRect(), x = (e.clientX - q.left) / q.width, y = 1 - (e.clientY - q.top) / q.height; if (m.x >= 0) v.set((x - m.x) * 5, (y - m.y) * 5).clampLength(0, 0.6); m.set(x, y) }
    el.addEventListener('pointermove', move); el.addEventListener('pointerleave', () => m.set(-1, -1))
    go.current = (i) => { if (i === cur) return; show.uniforms.tA.value = tex[cur]; show.uniforms.tB.value = tex[i]; show.uniforms.uT.value = 0; cur = i }
    const loop = (now: number) => {
      raf = vis ? requestAnimationFrame(loop) : 0
      const dt = Math.min((now - last) / 1000, 0.05); last = now
      const u = show.uniforms; u.uT.value = Math.min(1, u.uT.value + dt / 1.1); u.uIn.value += (1 - u.uIn.value) * Math.min(1, dt * 1.9); u.uTime.value += dt
      flow.uniforms.tP.value = a.texture; flow.uniforms.uM.value.copy(m); flow.uniforms.uV.value.copy(v); v.multiplyScalar(0.85)
      quad.material = flow; r.setRenderTarget(b); r.render(scene, cam); [a, b] = [b, a]
      u.tF.value = a.texture; quad.material = show; r.setRenderTarget(null); r.render(scene, cam)
      if (u.uIn.value > 0.985) el.dataset.live = ''
    }
    const io = new IntersectionObserver(([e]) => { vis = e.isIntersecting; if (vis && !raf) { last = performance.now(); raf = requestAnimationFrame(loop) } }, { threshold: 0.15 }); io.observe(el)
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); r.dispose(); r.domElement.remove() }
  }, [ids])

  useEffect(() => go.current(active), [active])
  return (
    <div className="plate" ref={host}>
      <img src={`${import.meta.env.BASE_URL}photos/${ids[active]}.webp`} alt={alt} width={720} height={900} loading="lazy" />
    </div>
  )
}
