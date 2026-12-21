import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, stat } from 'node:fs/promises';
import footballHandler from './netlify/functions/football.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 10000);
const HOST = '0.0.0.0';
const MIME = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.txt':'text/plain; charset=utf-8', '.png':'image/png', '.ico':'image/x-icon'
};

const server = http.createServer(async (incoming, outgoing) => {
  const requestUrl = new URL(incoming.url || '/', `http://${incoming.headers.host || 'localhost'}`);
  if (requestUrl.pathname === '/health') {
    outgoing.writeHead(200, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
    outgoing.end(JSON.stringify({ok:true,service:'barca-command-centre',time:new Date().toISOString()}));
    return;
  }
  if (requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/')) {
    if (incoming.method !== 'GET') {
      outgoing.writeHead(405, {'content-type':'application/json; charset=utf-8'});
      outgoing.end(JSON.stringify({ok:false,error:'Method not allowed'}));
      return;
    }
    try {
      const request = new Request(requestUrl, {method:'GET',headers:incoming.headers});
      const response = await footballHandler(request);
      const headers = Object.fromEntries(response.headers.entries());
      outgoing.writeHead(response.status, headers);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(502, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
      outgoing.end(JSON.stringify({ok:false,error:'The football data service is temporarily unavailable.'}));
    }
    return;
  }
  if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
    outgoing.writeHead(405, {'content-type':'text/plain; charset=utf-8','allow':'GET, HEAD'});
    outgoing.end('Method not allowed');
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(requestUrl.pathname); }
  catch { outgoing.writeHead(400); outgoing.end('Bad request'); return; }
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    outgoing.writeHead(403); outgoing.end('Forbidden'); return;
  }
  try {
    const info = await stat(filePath);
    const target = info.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    const body = await readFile(target);
    const extension = path.extname(target).toLowerCase();
    outgoing.writeHead(200, {
      'content-type':MIME[extension] || 'application/octet-stream',
      'cache-control':extension === '.html' ? 'no-cache' : 'public, max-age=3600',
      'x-content-type-options':'nosniff',
      'referrer-policy':'strict-origin-when-cross-origin',
      'x-frame-options':'DENY'
    });
    outgoing.end(incoming.method === 'HEAD' ? undefined : body);
  } catch {
    outgoing.writeHead(404, {'content-type':'text/plain; charset=utf-8'});
    outgoing.end('Not found');
  }
});

server.listen(PORT, HOST, () => console.log(`Barça Command Centre listening on ${HOST}:${PORT}`));
