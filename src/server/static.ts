/**
 * Serves the built browser client. Files answer HTTP byte ranges, which media players need: Safari
 * will not play the music without them, and Chrome needs them to seek. Every file carries an ETag
 * and Last-Modified, without which browsers do not keep the ranges they fetched, so the music would
 * download again on every visit. Unknown paths get the app shell, and hashed files under /assets/
 * are cached for good.
 */
import { createReadStream, type Stats } from 'node:fs';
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

/** The client already has this version of the file (If-None-Match, or else If-Modified-Since). */
function fresh(req: IncomingMessage, etag: string, modified: number): boolean {
  const match = req.headers['if-none-match'];
  if (match !== undefined) return match.split(',').some((tag) => ['*', etag, `W/${etag}`].includes(tag.trim()));
  const since = Date.parse(req.headers['if-modified-since'] ?? '');
  return !Number.isNaN(since) && modified <= since;
}

function send(req: IncomingMessage, res: ServerResponse, file: string, info: Stats, cache: string): void {
  const { size } = info;
  // Last-Modified counts whole seconds.
  const modified = Math.floor(info.mtimeMs / 1000) * 1000;
  const etag = `"${size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  const validators = { 'cache-control': cache, etag, 'last-modified': new Date(modified).toUTCString() };
  if (fresh(req, etag, modified)) {
    res.writeHead(304, validators).end();
    return;
  }
  const headers = { ...validators, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
  // A range of a file that has changed since the client got its other parts (If-Range) gets the whole file instead.
  const ifRange = req.headers['if-range'];
  const same = ifRange === undefined || ifRange === etag || (typeof ifRange === 'string' && Date.parse(ifRange) === modified);
  const range = same ? byteRange(req.headers.range, size) : null;
  if (range === 'unsatisfiable') {
    res.writeHead(416, { 'accept-ranges': 'bytes', 'content-range': `bytes */${size}`, 'content-length': 0 }).end();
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
      send(req, res, target, info, target.startsWith(assets) ? 'public, max-age=31536000, immutable' : 'no-cache');
    } catch {
      // Unknown paths fall back to the app shell.
      try {
        const shell = join(root, 'index.html');
        send(req, res, shell, await stat(shell), 'no-cache');
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('The client is not built. Run `npm run build`, or use `npm run dev` during development.');
      }
    }
  };
}
