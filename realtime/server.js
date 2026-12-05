'use strict';
/**
 * Servidor de tiempo real de Vértice Agency (WebSocket).
 *
 * No guarda datos: la fuente de verdad es la base de datos de la app (Hostinger). Solo reparte avisos.
 *  - El navegador se conecta a  wss://realtime.verticeplatform.com/ws?token=<JWT>
 *    El JWT (HS256) lo firma la app PHP con REALTIME_JWT_SECRET y lleva:
 *      sub: id de usuario · ch: canales permitidos (lista) · exp: caducidad (s)
 *    La conexión queda suscrita a esos canales. Para cambiar de canales se envía
 *      {"type":"auth","token":"<JWT nuevo>"}
 *  - La app PHP publica con  POST /publish  (Authorization: Bearer REALTIME_PUBLISH_SECRET)
 *      {"channel":"chat.channel.12","event":"message.created","data":{...}}
 *    y se reenvía a quienes estén suscritos a ese canal.
 *  - GET /health  →  estado y número de conexiones.
 *
 * Configuración por variables de entorno (ver README.md).
 */
const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');

const config = {
  host: process.env.REALTIME_HOST || '127.0.0.1',
  port: Number(process.env.REALTIME_PORT || 4100),
  jwtSecret: process.env.REALTIME_JWT_SECRET || '',
  publishSecret: process.env.REALTIME_PUBLISH_SECRET || '',
  allowedOrigins: (process.env.REALTIME_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  maxConnectionsPerUser: Number(process.env.REALTIME_MAX_CONN_PER_USER || 10),
  maxChannelsPerConnection: Number(process.env.REALTIME_MAX_CHANNELS || 200),
  heartbeatMs: 25_000,
};

if (config.jwtSecret.length < 32 || config.publishSecret.length < 32) {
  console.error('Faltan REALTIME_JWT_SECRET / REALTIME_PUBLISH_SECRET (mínimo 32 caracteres).');
  process.exit(1);
}

const CHANNEL_RE = /^[a-z0-9][a-z0-9._:-]{0,99}$/i;

/** canal → conexiones suscritas */
const channels = new Map();
/** usuario → número de conexiones abiertas */
const userConnections = new Map();

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Verifica un JWT HS256. Devuelve { sub, ch } o null. */
function verifyToken(token) {
  if (typeof token !== 'string' || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signature] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!header || header.alg !== 'HS256') return null;
  const expected = base64url(crypto.createHmac('sha256', config.jwtSecret).update(`${headerB64}.${payloadB64}`).digest());
  if (!safeEqual(signature, expected)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < now) return null;
  const sub = Number(payload.sub);
  if (!Number.isInteger(sub) || sub <= 0) return null;
  const ch = Array.isArray(payload.ch)
    ? [...new Set(payload.ch.filter((c) => typeof c === 'string' && CHANNEL_RE.test(c)))].slice(0, config.maxChannelsPerConnection)
    : [];
  return { sub, ch };
}

function subscribe(ws, list) {
  for (const channel of ws.channels) {
    const set = channels.get(channel);
    if (set) {
      set.delete(ws);
      if (set.size === 0) channels.delete(channel);
    }
  }
  ws.channels = new Set(list);
  for (const channel of ws.channels) {
    if (!channels.has(channel)) channels.set(channel, new Set());
    channels.get(channel).add(ws);
  }
}

function send(ws, message) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/health') {
    json(res, 200, { ok: true, connections: wss.clients.size, channels: channels.size });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/publish') {
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer ') || !safeEqual(auth.slice(7), config.publishSecret)) {
      json(res, 401, { ok: false, error: 'unauthorized' });
      return;
    }
    let body;
    try {
      body = JSON.parse(await readBody(req, 64 * 1024));
    } catch (error) {
      json(res, error.message === 'too_large' ? 413 : 400, { ok: false, error: 'invalid_body' });
      return;
    }
    const targets = Array.isArray(body.channels) ? body.channels : [body.channel];
    const event = typeof body.event === 'string' ? body.event.slice(0, 100) : '';
    if (!event || targets.length === 0 || targets.length > 100 || !targets.every((c) => typeof c === 'string' && CHANNEL_RE.test(c))) {
      json(res, 422, { ok: false, error: 'invalid_channel_or_event' });
      return;
    }
    let delivered = 0;
    const sentTo = new Set();
    for (const channel of targets) {
      for (const ws of channels.get(channel) ?? []) {
        if (sentTo.has(ws)) continue;
        sentTo.add(ws);
        send(ws, { type: 'event', channel, event, data: body.data ?? null });
        delivered++;
      }
    }
    json(res, 200, { ok: true, delivered });
    return;
  }

  json(res, 404, { ok: false, error: 'not_found' });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  const reject = (status, reason) => {
    socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };
  if (url.pathname !== '/ws') return reject(404, 'Not Found');
  const origin = String(req.headers.origin || '');
  if (config.allowedOrigins.length > 0 && !config.allowedOrigins.includes(origin)) return reject(403, 'Forbidden');
  const claims = verifyToken(url.searchParams.get('token'));
  if (!claims) return reject(401, 'Unauthorized');
  if ((userConnections.get(claims.sub) ?? 0) >= config.maxConnectionsPerUser) return reject(429, 'Too Many Requests');

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.userId = claims.sub;
    ws.channels = new Set();
    ws.isAlive = true;
    userConnections.set(ws.userId, (userConnections.get(ws.userId) ?? 0) + 1);
    subscribe(ws, claims.ch);
    send(ws, { type: 'ready', channels: [...ws.channels] });

    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw) => {
      let message;
      try { message = JSON.parse(raw.toString('utf8')); } catch { return; }
      if (message?.type === 'ping') {
        send(ws, { type: 'pong' });
      } else if (message?.type === 'auth') {
        const next = verifyToken(message.token);
        if (!next || next.sub !== ws.userId) {
          send(ws, { type: 'error', error: 'invalid_token' });
          return;
        }
        subscribe(ws, next.ch);
        send(ws, { type: 'ready', channels: [...ws.channels] });
      }
    });
    ws.on('close', () => {
      subscribe(ws, []);
      const count = (userConnections.get(ws.userId) ?? 1) - 1;
      if (count <= 0) userConnections.delete(ws.userId); else userConnections.set(ws.userId, count);
    });
    ws.on('error', () => {});
  });
});

// Latido: cierra conexiones muertas y evita que Cloudflare corte las inactivas (~100 s).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, config.heartbeatMs);

function shutdown() {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1012, 'restart');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(config.port, config.host, () => log(`vertice-realtime escuchando en ${config.host}:${config.port}`));
