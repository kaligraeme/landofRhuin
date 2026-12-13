/** The static file server: byte ranges for the music, the app shell, caching and the path check. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { byteRange, staticFiles } from '../src/server/static.js';

const song = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
let dir: string;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'rhuin-static-'));
  mkdirSync(join(dir, 'public', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'public', 'index.html'), '<!doctype html><title>Land of Rhuin</title>');
  writeFileSync(join(dir, 'public', 'assets', 'song-abc123.mp3'), song);
  writeFileSync(join(dir, 'secret.txt'), 'not for you');
  const handle = staticFiles(join(dir, 'public'));
  server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const get = (path: string, range?: string, method = 'GET', more: Record<string, string> = {}) => fetch(base + path, { method, headers: { ...(range ? { range } : {}), ...more } });

describe('byte ranges', () => {
  it('reads single byte ranges and ignores the rest', () => {
    expect(byteRange(undefined, 1000)).toBeNull();
    expect(byteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(byteRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange('bytes=-50', 1000)).toEqual({ start: 950, end: 999 });
    expect(byteRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 });
    expect(byteRange('bytes=990-5000', 1000)).toEqual({ start: 990, end: 999 });
    expect(byteRange('bytes=1000-', 1000)).toBe('unsatisfiable');
    expect(byteRange('bytes=-0', 1000)).toBe('unsatisfiable');
    expect(byteRange('bytes=5-3', 1000)).toBeNull();
    expect(byteRange('bytes=0-1,5-9', 1000)).toBeNull();
    expect(byteRange('items=0-1', 1000)).toBeNull();
    expect(byteRange('bytes=-', 1000)).toBeNull();
  });
});

describe('the static file server', () => {
  it('serves a whole MP3 and says it takes ranges', async () => {
    const res = await get('/assets/song-abc123.mp3');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-length')).toBe('1000');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(Buffer.from(await res.arrayBuffer()).equals(song)).toBe(true);
  });

  it.each([
    ['bytes=100-199', 100, 199],
    ['bytes=900-', 900, 999],
    ['bytes=-50', 950, 999],
    ['bytes=990-5000', 990, 999],
  ])('answers %s with 206 and just those bytes', async (range, start, end) => {
    const res = await get('/assets/song-abc123.mp3', range);
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes ${start}-${end}/1000`);
    expect(res.headers.get('content-length')).toBe(String(end - start + 1));
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(Buffer.from(await res.arrayBuffer()).equals(song.subarray(start, end + 1))).toBe(true);
  });

  it('answers a range past the end with 416', async () => {
    const res = await get('/assets/song-abc123.mp3', 'bytes=1000-');
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */1000');
    expect(res.headers.get('content-length')).toBe('0');
    expect((await res.arrayBuffer()).byteLength).toBe(0);
  });

  it('sends an ETag and Last-Modified on every answer, so browsers keep the ranges they fetched', async () => {
    const whole = await get('/assets/song-abc123.mp3');
    const etag = whole.headers.get('etag') as string;
    const modified = whole.headers.get('last-modified') as string;
    expect(etag).toMatch(/^"[0-9a-f]+-[0-9a-f]+"$/);
    expect(Number.isNaN(Date.parse(modified))).toBe(false);
    for (const res of [await get('/assets/song-abc123.mp3', 'bytes=0-9'), await get('/assets/song-abc123.mp3', 'bytes=0-9', 'HEAD')]) {
      expect(res.status).toBe(206);
      expect(res.headers.get('etag')).toBe(etag);
      expect(res.headers.get('last-modified')).toBe(modified);
    }
  });

  it('answers a range only while the file is the one the client has part of (If-Range)', async () => {
    const etag = (await get('/assets/song-abc123.mp3', undefined, 'HEAD')).headers.get('etag') as string;
    const modified = (await get('/assets/song-abc123.mp3', undefined, 'HEAD')).headers.get('last-modified') as string;
    for (const ifRange of [etag, modified]) {
      const res = await get('/assets/song-abc123.mp3', 'bytes=100-199', 'GET', { 'if-range': ifRange });
      expect(res.status, ifRange).toBe(206);
      expect(Buffer.from(await res.arrayBuffer()).equals(song.subarray(100, 200))).toBe(true);
    }
    for (const ifRange of ['"0-0"', 'Thu, 01 Jan 2004 00:00:00 GMT']) {
      const res = await get('/assets/song-abc123.mp3', 'bytes=100-199', 'GET', { 'if-range': ifRange });
      expect(res.status, ifRange).toBe(200);
      expect(Buffer.from(await res.arrayBuffer()).equals(song)).toBe(true);
    }
  });

  it('answers 304 when the client already has the file', async () => {
    const first = await get('/');
    const etag = first.headers.get('etag') as string;
    const modified = first.headers.get('last-modified') as string;
    const same: Record<string, string>[] = [{ 'if-none-match': etag }, { 'if-none-match': `"x", W/${etag}` }, { 'if-modified-since': modified }];
    for (const headers of same) {
      const res = await get('/', undefined, 'GET', headers);
      expect(res.status, JSON.stringify(headers)).toBe(304);
      expect(res.headers.get('etag')).toBe(etag);
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect((await res.arrayBuffer()).byteLength).toBe(0);
    }
    const changed: Record<string, string>[] = [{ 'if-none-match': '"other"' }, { 'if-modified-since': 'Thu, 01 Jan 2004 00:00:00 GMT' }, { 'if-none-match': '"other"', 'if-modified-since': modified }];
    for (const headers of changed) {
      const res = await get('/', undefined, 'GET', headers);
      expect(res.status, JSON.stringify(headers)).toBe(200);
      expect(await res.text()).toContain('Land of Rhuin');
    }
  });

  it('sends the whole file for a range it does not take', async () => {
    const res = await get('/assets/song-abc123.mp3', 'bytes=5-3');
    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(1000);
  });

  it('answers HEAD with the headers alone', async () => {
    const res = await get('/assets/song-abc123.mp3', 'bytes=0-9', 'HEAD');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-length')).toBe('10');
    expect((await res.arrayBuffer()).byteLength).toBe(0);
  });

  it('serves the app shell for the root and for unknown paths, not cached', async () => {
    for (const path of ['/', '/lobby/somewhere']) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(res.headers.get('accept-ranges')).toBe('bytes');
      expect(await res.text()).toContain('Land of Rhuin');
    }
  });

  it('refuses paths that climb out of the client folder, and bad escapes', async () => {
    expect((await get('/..%2fsecret.txt')).status).toBe(403);
    expect((await get('/..%2fpublic-other%2fx')).status).toBe(403);
    expect((await get('/%E0%A4%A')).status).toBe(400);
  });
});
