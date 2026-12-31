// Empaqueta el conector MCP (server/mcp) en api/mcp.js y la tarea diaria del
// CRM (server/crm) en api/crm.js: un único archivo cada uno, sin
// importaciones relativas, para que Vercel lo ejecute tal cual.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
for (const f of ['mcp', 'crm']) await build({
  entryPoints: [`server/${f}/handler.ts`], outfile: `api/${f}.js`, bundle: true, platform: 'node', target: 'node20', format: 'esm',
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  legalComments: 'none', logLevel: 'warning',
});
// Si se cuela código de la pantalla o no se puede cargar, se para la publicación:
// en Vercel la función devolvería 500 en todas las llamadas.
for (const f of ['mcp', 'crm']) {
  const archivo = new URL(`../api/${f}.js`, import.meta.url);
  if (readFileSync(archivo, 'utf8').includes('import.meta.env')) throw new Error(`api/${f}.js incluye src/lib/supabase.ts (import.meta.env): importa solo módulos sin conexión.`);
  const m = await import(archivo.href);
  if (typeof m.default !== 'function') throw new Error(`api/${f}.js no exporta su handler.`);
}
console.log('api/mcp.js y api/crm.js listos');
