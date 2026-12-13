/**
 * Land of Rhuin game server: serves the built browser client and runs the lobby and dungeon
 * simulations over a WebSocket at /ws.
 *
 *   node dist/server.mjs [--port 8787] [--host 127.0.0.1] [--quick] [--countdown 5] [--clan orc] [--companions flameWarden]
 */
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { TICK_RATE } from '../shared/constants.js';
import { isHero } from '../shared/content/classes.js';
import { THEME_IDS, type ThemeId } from '../shared/content/monsters.js';
import type { ClientMsg, ServerMsg } from '../shared/protocol.js';
import { cleanName, Lobby, type LobbyOptions } from './lobby.js';
import { staticFiles } from './static.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

const port = Number(arg('port') ?? process.env.PORT ?? 8787);
const host = arg('host') ?? process.env.HOST ?? '127.0.0.1';
const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(arg('public') ?? join(here, 'public'));

const lobbyOpts: LobbyOptions = {
  instance: {
    // --quick makes monsters frail, for trying things out and for browser tests.
    ...(flag('quick') ? { enemyHp: 0.25 } : {}),
    ...(arg('countdown') !== undefined ? { countdown: Number(arg('countdown')) } : {}),
    // --clan orc|dragon|undead makes every dungeon belong to one clan.
    ...(arg('clan') && (THEME_IDS as string[]).includes(arg('clan') as string) ? { theme: arg('clan') as ThemeId } : {}),
  },
  // --companions flameWarden,bowmaster: AI companions play these heroes where their role has one.
  companions: (arg('companions') ?? '').split(',').filter(isHero),
};
const lobby = new Lobby(lobbyOpts);

const serveFile = staticFiles(publicDir);

const server = createServer((req, res) => {
  if (new URL(req.url ?? '/', 'http://localhost').pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, players: lobby.players.size, instances: lobby.instances.size }));
    return;
  }
  void serveFile(req, res);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws: WebSocket) => {
  let playerId: string | null = null;
  const conn = {
    send(msg: ServerMsg) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
  };
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(data)) as ClientMsg;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    if (msg.t === 'hello') {
      if (playerId) return;
      const name = cleanName(msg.name);
      if (!name) {
        conn.send({ t: 'error', message: 'Pick a name of 2 to 16 characters.' });
        return;
      }
      playerId = lobby.connect(conn, name, typeof msg.token === 'string' ? msg.token : undefined);
      return;
    }
    if (playerId) lobby.handle(playerId, msg);
  });
  ws.on('close', () => {
    if (playerId) lobby.disconnect(playerId, Date.now(), conn);
  });
});

// Fixed-step simulation loop that catches up if the timer runs late.
const stepMs = 1000 / TICK_RATE;
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += now - last;
  last = now;
  let steps = 0;
  while (acc >= stepMs && steps < 5) {
    lobby.tick();
    acc -= stepMs;
    steps++;
  }
  if (steps === 5) acc = 0;
}, stepMs / 2);

server.listen(port, host, () => {
  const shown = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`Land of Rhuin server running at http://${shown}:${port}/`);
  if (host === '127.0.0.1') console.log('Only this machine can connect. Start with --host 0.0.0.0 to let friends on your network join.');
});
