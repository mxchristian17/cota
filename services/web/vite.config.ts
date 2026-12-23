import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { docsSite } from './tools/docsSite'
import { serviceWorker } from './tools/serviceWorker'
import { examples } from './tools/examples'
import { occtGlueStub, occtModule, occtVersion } from './tools/occtModule'

// Destino del backend para el proxy de dev. En Docker: http://api:8000.
const apiTarget = process.env.API_PROXY_TARGET || 'http://localhost:8000'

// Config de Vite + Vitest. El frontend llama al backend same-origin bajo `/api`
// (proxeado por Vite), evitando CORS y problemas de puerto/host.
export default defineConfig({
  // Ruta base del sitio: `/` en local; la demo en GitHub Pages se publica bajo `/<repositorio>/`.
  base: process.env.COTA_BASE || '/',
  // La app es instalable (PWA): el service worker se genera en el build. Las docs (`/docs/`) son páginas estáticas aparte.
  // Los ejemplos de la bienvenida salen de `examples/` de la raíz del repositorio.
  plugins: [react(), docsSite(), examples(), occtModule(process.env.COTA_BASE || '/'), occtGlueStub(), serviceWorker()],
  // Núcleo de sólidos exacto (OpenCascade): su versión arma la ruta del módulo `occt/<versión>/`. Vite no lo pre-empaqueta.
  define: { __OCCT_VERSION__: JSON.stringify(occtVersion()) },
  // `three-gpu-pathtracer` está en dos versiones (la app y `engines/webgpu`): pedida acá, siempre se empaqueta la de la app.
  optimizeDeps: { include: ['three-gpu-pathtracer', 'three/examples/jsm/loaders/EXRLoader.js', 'three/examples/jsm/loaders/RGBELoader.js'], exclude: ['occt-wasm'] },
  // La librería de DWG (acad-ts) busca sus clases por nombre (`constructor.name`): al minificar sin conservarlos, abrir
  // o guardar algunos DWG fallaba ("Rt is not a DXF subclass"). También en el hilo aparte que lee los DWG.
  build: { rolldownOptions: { output: { keepNames: true } } },
  worker: { plugins: () => [occtGlueStub()], rolldownOptions: { output: { keepNames: true } } },
  server: {
    port: 5173,
    // Sólo esta máquina; el contenedor de desarrollo pasa `--host 0.0.0.0`.
    host: process.env.VITE_HOST || 'localhost',
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'node',
    // Los tests de CSG son pesados: en paralelo (y en las máquinas del CI) pueden pasar de los 5 s por defecto.
    testTimeout: 15_000,
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
  },
})
