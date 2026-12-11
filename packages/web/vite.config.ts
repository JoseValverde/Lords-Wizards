import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const RULEBOOK = fileURLToPath(new URL('../../documentacion/FGU0701 Lords & Wizards [1977].pdf', import.meta.url));

/**
 * Sirve el reglamento escaneado en /reglamento.pdf sin copiarlo: pesa 64 MB y
 * vive en documentacion/. Las ventanas de reglas enlazan a sus páginas.
 */
function rulebook(): Plugin {
  const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith('/reglamento.pdf') || !existsSync(RULEBOOK)) return next();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', statSync(RULEBOOK).size);
    createReadStream(RULEBOOK).pipe(res);
  };
  return {
    name: 'reglamento',
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
  };
}

export default defineConfig({
  // En GitHub Pages el juego vive en /<repo>/
  base: process.env.GITHUB_PAGES ? '/App-Wargame-Lords---Wizards--1977-/' : '/',
  plugins: [react(), rulebook()],
  server: { port: 5173, strictPort: true },
});
