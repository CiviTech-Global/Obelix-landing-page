import Lenis from 'lenis'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { MENUS } from './content/menus'
import { DISHES, HOURS, LINKS, chicagoNow, clock, status } from './content/site'
import { activePalette } from './palettes'
import type { World } from './world/engine'
import type { Layout } from './world/room'

const NAV = [['The house', '#house'], ['Menus', '#menus'], ['Private events', '#events'], ['Visit', '#visit']] as const
const PLACES: { name: string; at: [number, number, number]; main?: boolean }[] = [
  { name: 'Obélix', at: [7, 50, 11], main: true },
  { name: 'Huron Street', at: [62, 2, 20] },
  { name: 'Sedgwick Street', at: [15, 2, -120] },
]
const PLANS: { id: Layout; name: string; text: string }[] = [
  { id: 'seated', name: 'Seated & coursed', text: 'A fully seated dinner, served course by course.' },
  { id: 'family', name: 'Family style', text: 'Long tables, with everything passed down the middle.' },
  { id: 'reception', name: 'Cocktails & hors d’oeuvres', text: 'Tables at the walls and the checkerboard left open.' },
]
const DISH_IDS = DISHES.map((d) => d.id)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

const Ext = (p: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a target="_blank" rel="noopener noreferrer" {...p} />
const Reserve = ({ children = 'Reserve a table' }: { children?: string }) => <Ext className="btn" href={LINKS.reserve}>{children}</Ext>

function useReveal() {
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }), { rootMargin: '0px 0px -12% 0px' })
    document.querySelectorAll('[data-r]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
}

function Header() {
  const [tone, setTone] = useState('dark')
  const dlg = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const paper = document.querySelectorAll('[data-tone="paper"]')
    const io = new IntersectionObserver((es) => es.forEach((e) => setTone(e.isIntersecting ? 'paper' : 'dark')), { rootMargin: '-36px 0px -95% 0px' })
    paper.forEach((p) => io.observe(p)); return () => io.disconnect()
  }, [])
  // steps aside on the way down so it never sits on a heading, returns on the way up
  const [away, setAway] = useState(false)
  useEffect(() => {
    let y = scrollY
    const on = () => { if (Math.abs(scrollY - y) > 6) { setAway(scrollY > y && scrollY > innerHeight * 0.6); y = scrollY } }
    addEventListener('scroll', on, { passive: true }); return () => removeEventListener('scroll', on)
  }, [])
  const close = () => dlg.current?.close()
  return (
    <header className="top" data-on={tone} data-away={away || undefined}>
      <a className="mark" href="#top" aria-label="Obélix, back to top">Obélix</a>
      <nav aria-label="Main">{NAV.map(([n, h]) => <a key={h} href={h}>{n}</a>)}</nav>
      <Ext className="btn small" href={LINKS.reserve}>Reserve</Ext>
      <button className="burger" onClick={() => dlg.current?.showModal()}>Menu</button>
      <dialog ref={dlg} className="sheet" aria-label="Site menu" data-lenis-prevent>
        <button className="burger" onClick={close}>Close</button>
        <nav>{NAV.map(([n, h]) => <a key={h} href={h} onClick={close}>{n}</a>)}</nav>
        <p><a href={LINKS.phone}>(312) 877-5348</a></p>
      </dialog>
    </header>
  )
}

// everything that needs three.js arrives after the page itself is on screen
const PlateViewer = lazy(() => import('./ui/PlateViewer').then((m) => ({ default: m.PlateViewer })))

function Dishes() {
  const [i, set] = useState(0)
  return (
    <section className="dishes" aria-labelledby="dishes-h">
      <div className="dishes-in">
        <Suspense fallback={<div className="plate"><img src={`${import.meta.env.BASE_URL}photos/${DISHES[i].id}.webp`} alt={DISHES[i].name} loading="lazy" /></div>}><PlateViewer ids={DISH_IDS} active={i} alt={DISHES[i].name} /></Suspense>
        <div>
          <h2 id="dishes-h" data-r>Six from the kitchen</h2>
          <ul>
            {DISHES.map((d, k) => (
              <li key={d.id}>
                <button aria-pressed={k === i} onClick={() => set(k)} onPointerEnter={(e) => e.pointerType === 'mouse' && set(k)} onFocus={() => set(k)}>
                  <span className="n">{d.name}</span><span className="p">{d.price}</span><span className="d">{d.note}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function Menus() {
  const [id, set] = useState(MENUS[0].id)
  const m = MENUS.find((x) => x.id === id)!
  const tabs = useRef<HTMLDivElement>(null)
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    const n = (MENUS.findIndex((x) => x.id === id) + d + MENUS.length) % MENUS.length
    set(MENUS[n].id); (tabs.current!.children[n] as HTMLElement).focus()
  }
  useEffect(() => { dispatchEvent(new Event('resize')) }, [id])
  return (
    <section id="menus" className="menus" data-tone="paper" aria-labelledby="menus-h">
      <svg className="lace" aria-hidden="true"><defs><pattern id="lace" width="48" height="40" patternUnits="userSpaceOnUse"><path fillRule="evenodd" d="M0 40V22a24 20 0 0 1 48 0V40ZM24 10a4 4 0 1 0 .01 0M11 19a3 3 0 1 0 .01 0M37 19a3 3 0 1 0 .01 0M24 24a5 5 0 1 0 .01 0" /></pattern></defs><rect width="100%" height="40" fill="url(#lace)" /></svg>
      <h2 id="menus-h" data-r>The menus</h2>
      <div className="tabs" role="tablist" aria-label="Menus" ref={tabs} onKeyDown={key}>
        {MENUS.map((x) => <button key={x.id} role="tab" id={`tab-${x.id}`} aria-selected={x.id === id} aria-controls="menu-card" tabIndex={x.id === id ? 0 : -1} onClick={() => set(x.id)}>{x.name}</button>)}
      </div>
      <div className="card" id="menu-card" role="tabpanel" aria-labelledby={`tab-${id}`}>
        <div className="card-in" key={id}>
          <p className="when">{m.when}</p>
          <div className="courses">
            {m.courses.map((c) => (
              <section key={c.title}>
                <h3><span>{c.title}</span></h3>
                {c.note && <p className="cn">{c.note}</p>}
                <dl>{c.items.map(([n, d, p]) => <div key={n}><dt>{n}</dt><dd className="p">{p}</dd>{d && <dd className="d">{d}</dd>}</div>)}</dl>
              </section>
            ))}
          </div>
          <p className="fine">*Served raw, undercooked or cooked to order, or contains raw or undercooked ingredients. Consuming raw or undercooked meats, poultry, seafood, shellfish or eggs may increase your risk of foodborne illness. A 4% charge is added for staff retention and given directly to back of house employees.</p>
        </div>
      </div>
      <p className="more"><Ext href={m.pdf}>{m.name} menu, PDF</Ext><Ext href={LINKS.wineList}>Full wine list, PDF</Ext><Ext href={LINKS.pastry}>Pastry to go</Ext><Ext href={LINKS.giftCards}>Gift cards</Ext></p>
    </section>
  )
}

function Hours() {
  const today = useMemo(() => chicagoNow().day, [])
  return (
    <table className="hours">
      <caption>Hours</caption>
      <tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => { const h = HOURS[d]; return <tr key={h.day} aria-current={d === today ? 'date' : undefined}><th scope="row">{h.day}</th><td>{h.open.length ? h.open.map(([a, b]) => <span key={a}>{clock(a)} – {clock(b)}</span>) : 'Closed'}</td></tr> })}</tbody>
    </table>
  )
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null), labels = useRef<(HTMLSpanElement | null)[]>([]), world = useRef<World | null>(null), wanted = useRef<Layout>('seated')
  const [p, setP] = useState(0), [ready, setReady] = useState(false), [lit, setLit] = useState(false), [plan, setPlan] = useState<Layout>('seated')
  const open = useMemo(() => status(), [])
  useReveal()

  useEffect(() => {
    const root = document.documentElement
    const lenis = reduced ? null : new Lenis({ autoRaf: true, lerp: 0.09, anchors: true })
    let w: World | undefined, ro: ResizeObserver | undefined, gone = false
    const done = () => { root.dataset.ready = ''; setReady(true) }
    const run = async () => {
      const { World, Vector3 } = await import('./world/engine')
      if (gone) return
      const v = w = new World(canvas.current!, activePalette(), reduced)
      if (import.meta.env.DEV || location.search.includes('bench')) Object.assign(window, { world: v, lenis })
      await v.load(setP)
      if (gone) return
      v.labels = PLACES.map((x, i) => ({ el: labels.current[i]!, at: new Vector3(...x.at) }))
      v.measure(); v.start(); ro = new ResizeObserver(() => v.measure()); ro.observe(document.body); done()
      world.current = v; if (wanted.current !== 'seated') v.setLayout(wanted.current)
    }
    run().catch((e) => { console.error(e); if (!gone) { root.dataset.flat = ''; done() } })
    return () => { gone = true; ro?.disconnect(); w?.dispose(); lenis?.destroy() }
  }, [])

  // the page is readable as soon as the type and the still are in; the live world fades in over the still when it is compiled
  useEffect(() => {
    const still = new Image(); still.src = `${import.meta.env.BASE_URL}poster.webp`
    const cap = new Promise((r) => setTimeout(r, 2500))
    Promise.race([Promise.allSettled([still.decode(), document.fonts.load('300 100px "Imbue Variable"')]), cap]).then(() => setLit(true))
  }, [])

  const choose = (l: Layout) => { setPlan(l); wanted.current = l; world.current?.setLayout(l) }

  return (
    <>
      <a className="skip" href="#house">Skip to content</a>
      <img className="still" src={`${import.meta.env.BASE_URL}poster.webp`} alt="" data-gone={(ready && !('flat' in document.documentElement.dataset)) || undefined} />
      <canvas ref={canvas} className="world" aria-hidden="true" />
      <div className="labels" aria-hidden="true">{PLACES.map((x, i) => <span key={x.name} ref={(el) => { labels.current[i] = el }}><i className={x.main ? 'main' : ''}>{x.name}</i></span>)}</div>
      <div className="curtain" data-open={lit || undefined} aria-hidden="true"><span className="mark">Obélix</span></div>
      <b className="progress" aria-hidden="true" data-done={ready || undefined} style={{ transform: `scaleX(${p})` }} />
      <Header />
      <main id="top">
        <section className="hero" data-shot="arrive">
          <h1 data-lit={lit || undefined}><span>Obélix</span></h1>
          <div className="hero-foot panel">
            <p>French cooking on the corner of Huron and Sedgwick, in Chicago’s River North.</p>
            <div className="acts"><Reserve /><span className="open">{open}</span></div>
          </div>
        </section>
        <div className="glide" data-shot="over" />
        <div className="glide" data-shot="descend" />
        <div className="glide" data-shot="threshold" />

        <div id="house" className="beat left" data-shot="room">
          <div className="copy" data-r>
            <h2>A family trade</h2>
            <p>Obélix belongs to Oliver and Nicolas Poilevey, sons of chef Jean-Claude Poilevey. The brothers also carry on Le Bouchon, the Bucktown bistro their parents began.</p>
          </div>
        </div>
        <div className="beat left" data-shot="brothers">
          <div className="copy" data-r>
            <h2>Thirteen at La Sardine</h2>
            <p>Oliver’s first kitchen was La Sardine, at 13. At 19 he left for a French vineyard and Le Duc Bistro in Paris, then cooked in Hawaii, Los Angeles and Florida before coming home to The Publican and Le Bouchon.</p>
          </div>
        </div>
        <div className="beat right" data-shot="kitchen">
          <div className="copy" data-r>
            <h2>In the kitchen</h2>
            <dl className="team">
              <div><dt>Sam Handwerger</dt><dd>Executive Chef. Alinea, Yugen, Alla Vita, Claudia.</dd></div>
              <div><dt>Olivia Fitzgerald</dt><dd>Executive Sous Chef. Jean-Robert de Cavel, Monteverde.</dd></div>
              <div><dt>Courtney Kenyon</dt><dd>Executive Pastry Chef. North Pond, Oriole, Bouchon Bistro.</dd></div>
              <div><dt>Ashleigh Lyons</dt><dd>Pastry Sous Chef. Boka, Lost Larson, Sepia and Proxi.</dd></div>
            </dl>
          </div>
        </div>
        <div className="beat left tall" data-shot="table"><div className="copy" data-r><h2>Your table is ready</h2></div></div>
        <div className="beat left tall" data-shot="reveal" data-cut="">
          <div className="copy" data-r>
            <h2>Macaron au foie gras</h2>
            <p>Foie gras mousse and date jam, 7 each. It opens the duck section of the dinner menu.</p>
          </div>
        </div>

        <div data-cover="" className="cover"><Dishes /><Menus /></div>

        <section id="events" className="beat left tall plan" data-shot="plan" aria-labelledby="events-h">
          <div className="copy" data-r>
            <h2 id="events-h">Take the whole room</h2>
            <p>Full buyouts run any day of the week, lunch or dinner. Tuesdays and Wednesdays, when we are closed for service, come at a discounted rate.</p>
            <div className="plans" role="group" aria-label="Show the room arranged for">
              {PLANS.map((x) => <button key={x.id} aria-pressed={plan === x.id} onClick={() => choose(x.id)}><b>{x.name}</b><span>{x.text}</span></button>)}
            </div>
            <p className="sub">Bringing a large group without a buyout? We set big tables Thursday to Monday, for brunch, lunch and dinner.</p>
            <Ext className="btn" href={LINKS.privateEvents}>Ask about an event</Ext>
          </div>
        </section>

        <section id="visit" className="beat left tall" data-shot="night" aria-labelledby="visit-h">
          <div className="copy" data-r>
            <h2 id="visit-h">700 North Sedgwick</h2>
            <p>Chicago, IL 60654. <a href={LINKS.phone}>(312) 877-5348</a>. Reservations open 30 days ahead on OpenTable.</p>
            <Hours />
            <div className="acts"><Reserve /><Ext className="text" href={LINKS.directions}>Open the map</Ext></div>
          </div>
        </section>
      </main>
      <footer>
        <p className="big" aria-hidden="true">Obélix</p>
        <div className="foot">
          <nav aria-label="Footer">{NAV.map(([n, h]) => <a key={h} href={h}>{n}</a>)}<Ext href={LINKS.pastry}>Pastry to go</Ext><Ext href={LINKS.giftCards}>Gift cards</Ext><Ext href={LINKS.instagram}>Instagram</Ext></nav>
          <p>Neighbourhood model built from map data © <Ext href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</Ext></p>
        </div>
      </footer>
    </>
  )
}
