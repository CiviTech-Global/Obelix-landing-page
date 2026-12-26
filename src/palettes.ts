/**
 * One palette drives both the page (CSS custom properties) and the 3D world (materials, haze, lamps).
 * The default comes from the city itself; the other four are inspired by the publicly recognisable colours of famous French houses, and none is an official specification.
 * Preview any of them with ?palette=<id>. Change DEFAULT_PALETTE to change the live site.
 */
export interface Palette {
  /** darkest ground */ ink: string
  /** saturated dark, used for whole sections and leather */ deep: string
  /** the signature colour */ accent: string
  /** text colour that sits on the signature colour */ onAccent: string
  /** light ground */ paper: string
  /** small secondary note */ blush: string
  /** metal trim in the room */ metal: string
  /** signature colour when set as text on paper (contrast-safe) */ accentOnPaper: string
}

export const palettes = {
  // Chicago on a sunny morning: lake teal, taxi yellow, terrace umbrellas, limestone
  lakefront: { ink: '#0b2a3c', deep: '#0f5c73', accent: '#ffc52e', onAccent: '#0b2a3c', paper: '#fffaf0', blush: '#ff8a66', metal: '#d9a441', accentOnPaper: '#b93a0a' },
  // Ladurée: celadon, deep salon green, shell pink, gilding
  celadon: { ink: '#0d1713', deep: '#1d3b31', accent: '#b4d3c0', onAccent: '#0d1713', paper: '#f7f8f4', blush: '#e0b1b8', metal: '#c8a566', accentOnPaper: '#2d6150' },
  // Hermès: box orange, saddle brown, chalk
  sellier: { ink: '#1a100b', deep: '#4a2413', accent: '#f37021', onAccent: '#1a100b', paper: '#faf7f3', blush: '#f0c9a4', metal: '#c99a5b', accentOnPaper: '#b0480c' },
  // Veuve Clicquot: yolk yellow, black, white
  clicquot: { ink: '#11110f', deep: '#2b2a24', accent: '#f6a81c', onAccent: '#11110f', paper: '#fbfaf6', blush: '#f4dba6', metal: '#d3a64a', accentOnPaper: '#8f5a00' },
  // Maxim's de Paris: belle-époque red and gold
  maxim: { ink: '#150808', deep: '#560f16', accent: '#d9b365', onAccent: '#150808', paper: '#faf6f1', blush: '#e39a92', metal: '#d1a351', accentOnPaper: '#8c1420' },
} satisfies Record<string, Palette>

export type PaletteId = keyof typeof palettes
export const DEFAULT_PALETTE: PaletteId = 'lakefront'

export function activePalette(): Palette {
  const q = new URLSearchParams(location.search).get('palette')
  return palettes[q && q in palettes ? (q as PaletteId) : DEFAULT_PALETTE]
}

export function applyPalette(p: Palette) {
  const s = document.documentElement.style
  for (const [k, v] of Object.entries(p)) s.setProperty(`--${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`, v)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.deep)
}
