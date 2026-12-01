// Static server that mirrors production compression: gzip for text, no gzip for woff2.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const [root, port] = [resolve(process.argv[2]), Number(process.argv[3])];
const TYPES = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.woff':'font/woff',
  '.png':'image/png', '.xml':'application/xml', '.txt':'text/plain; charset=utf-8', '.md':'text/markdown; charset=utf-8' };
const GZIP = new Set(['.html','.css','.js','.json','.svg','.xml','.txt','.md']);

createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(req.url.split('?')[0]);
    let file = join(root, p);
    const s = await stat(file).catch(() => null);
    if (!s || s.isDirectory()) file = join(root, p, 'index.html');
    const body = await readFile(file);
    const ext = extname(file);
    let out = body;
    const headers = { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Vary': 'Accept-Encoding',
      'Cache-Control': 'no-store' };
    if (GZIP.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      out = gzipSync(body, { level: 9 });
      headers['Content-Encoding'] = 'gzip';
    }
    res.writeHead(200, { ...headers, 'Content-Length': out.length });
    res.end(out);
  } catch { res.writeHead(404); res.end('404'); }
}).listen(port, '127.0.0.1', () => console.log(`serving ${root} on ${port}`));
