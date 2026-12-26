import '@fontsource-variable/imbue/opsz.css'
import '@fontsource-variable/jost'
import { createRoot } from 'react-dom/client'
import App from './App'
import { activePalette, applyPalette } from './palettes'
import './style.css'

applyPalette(activePalette())
createRoot(document.getElementById('root')!).render(<App />)
