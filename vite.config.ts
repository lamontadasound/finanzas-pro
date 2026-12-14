/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// ── Excluye el arnés de pruebas visuales (src/dev/**) del build de
// producción — DE VERDAD, no solo por ruta inalcanzable. Antes, el
// `import()` dinámico de `DevPreview` en App.tsx generaba igualmente un
// chunk en `dist/` (Rollup detecta `import()` de forma estática con
// independencia de si el `if (import.meta.env.DEV)` que lo envuelve es
// "muerto" en producción — no lo elimina solo por eso). Este plugin
// sustituye cualquier módulo bajo `src/dev/` por un stub vacío cuando
// `mode === 'production'`, así ni el código del arnés ni sus fixtures
// llegan al bundle final. Verificado: `grep -r "fixtureFacturas" dist/`
// no debe encontrar nada tras `npm run build`.
function stripDevHarnessInProd(mode: string): Plugin {
  // Cubre tanto la ruta absoluta ya resuelta (.../src/dev/algo.ts) como el
  // especificador relativo del primer import ("./dev/DevPreview" desde
  // App.tsx, que no contiene "src/" porque ya está dentro de src/).
  const ABSOLUTA = /[\\/]src[\\/]dev[\\/]/;
  const RELATIVA = /(^|[\\/])dev[\\/]/;
  return {
    name: 'strip-dev-harness-in-prod',
    enforce: 'pre',
    resolveId(source, importer) {
      if (mode !== 'production') return null;
      const esDelArnes =
        ABSOLUTA.test(source) ||
        (source.startsWith('.') && RELATIVA.test(source)) ||
        (importer != null && ABSOLUTA.test(importer) && source.startsWith('.'));
      if (esDelArnes) return '\0empty-dev-harness';
      return null;
    },
    load(id) {
      if (id === '\0empty-dev-harness') {
        return 'export const DevPreview = () => null; export default {};';
      }
      return null;
    },
  };
}

// ── Las variables VITE_* se copian tal cual en el JavaScript público de la web.
// Este plugin hace fallar el build si el código usa alguna que parezca secreta
// (contraseñas, claves privadas, service role…) y avisa si existen en el entorno.
// Antes, VITE_ADMIN_PASSWORD llegó así al JS publicado.
const PARECE_SECRETA = /PASSWORD|SECRET|SERVICE_ROLE|PRIVATE|JWT/i;
function sinSecretosEnElCliente(): Plugin {
  return {
    name: 'sin-secretos-en-el-cliente',
    buildStart() {
      const sospechosas = Object.keys(process.env).filter((k) => k.startsWith('VITE_') && PARECE_SECRETA.test(k));
      if (sospechosas.length) this.warn(`Variables VITE_ que parecen secretas (bórralas de Vercel y de .env): ${sospechosas.join(', ')}. No las uses en el código: acabarían en la web pública.`);
    },
    transform(code, id) {
      if (id.includes('node_modules')) return null;
      const usa = [...code.matchAll(/import\.meta\.env\.(VITE_[A-Z0-9_]+)/g)].map((m) => m[1]).filter((k) => PARECE_SECRETA.test(k));
      if (usa.length) this.error(`${id} usa ${[...new Set(usa)].join(', ')}: las variables VITE_ son públicas. Usa una función del servidor o Supabase.`);
      return null;
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), stripDevHarnessInProd(mode), sinSecretosEnElCliente()],
  test: {
    environment: 'jsdom',
    globals: true,
  },
  resolve: {
    // Alias añadido únicamente para poder instalar componentes del registro
    // de Bklit (shadcn/ui), que importan entre sí con "@/...". No afecta a
    // ningún import relativo existente en la app.
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
}))
