/**
 * Serves the built browser client. Files answer HTTP byte ranges, which media players need: Safari
 * will not play the music without them, and Chrome needs them to seek. Unknown paths get the app
 * shell, and hashed files under /assets/ are cached for good.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.map': 'application/json',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
};

/**
 * The bytes a Range header asks for: a span, null for the whole file, or 'unsatisfiable'. Only a
 * single byte range counts; anything else is ignored, as HTTP allows.
 */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | null | 'unsatisfiable' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    // The last n bytes.
    const n = Number(m[2]);
    return n > 0 && size > 0 ? { start: Math.max(0, size - n), end: size - 1 } : 'unsatisfiable';
  }
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : Infinity;
  if (end < start) return null;
  if (start >= size) return 'unsatisfiable';
  return { start, end: Math.min(end, size - 1) };
}

function send(req: IncomingMessage, res: ServerResponse, file: string, size: number, cache: string): void {
  const headers = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': cache, 'accept-ranges': 'bytes' };
  const range = byteRange(req.headers.range, size);
  if (range === 'unsatisfiable') {
    res.writeHead(416, { 'accept-ranges': 'bytes', 'content-range': `bytes */${size}` }).end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  res.writeHead(range ? 206 : 200, { ...headers, 'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return;
  }
  pipeline(createReadStream(file, { start, end }), res, () => {
    // A player that hangs up mid-file is normal (it seeks, or the page goes away).
  });
}

/** A request handler for the files in `publicDir`. */
export function staticFiles(publicDir: string): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const root = resolve(publicDir);
  const assets = join(root, 'assets') + sep;
  return async (req, res) => {
    let rel: string;
    try {
      rel = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(root, rel));
    if (!file.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      let target = file;
      let info = await stat(target);
      if (info.isDirectory()) {
        target = join(file, 'index.html');
        info = await stat(target);
      }
      send(req, res, target, info.size, target.startsWith(assets) ? 'public, max-age=31536000, immutable' : 'no-cache');
    } catch {
      // Unknown paths fall back to the app shell.
      try {
        const shell = join(root, 'index.html');
        send(req, res, shell, (await stat(shell)).size, 'no-cache');
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('The client is not built. Run `npm run build`, or use `npm run dev` during development.');
      }
    }
  };
}
