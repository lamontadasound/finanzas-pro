// Empaqueta el conector MCP (server/mcp) en api/mcp.js: un único archivo sin
// importaciones relativas, para que Vercel lo ejecute tal cual.
import { build } from 'esbuild';
await build({
  entryPoints: ['server/mcp/handler.ts'], outfile: 'api/mcp.js', bundle: true, platform: 'node', target: 'node20', format: 'esm',
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  legalComments: 'none', logLevel: 'warning',
});
console.log('api/mcp.js listo');
