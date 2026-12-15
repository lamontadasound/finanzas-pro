// Empaqueta el conector MCP (server/mcp) en api/mcp.js y la tarea diaria del
// CRM (server/crm) en api/crm.js: un único archivo cada uno, sin
// importaciones relativas, para que Vercel lo ejecute tal cual.
import { build } from 'esbuild';
for (const f of ['mcp', 'crm']) await build({
  entryPoints: [`server/${f}/handler.ts`], outfile: `api/${f}.js`, bundle: true, platform: 'node', target: 'node20', format: 'esm',
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  legalComments: 'none', logLevel: 'warning',
});
console.log('api/mcp.js y api/crm.js listos');
