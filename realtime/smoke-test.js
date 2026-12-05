'use strict';
/**
 * Prueba de humo contra un servidor en marcha:
 *   REALTIME_URL=ws://127.0.0.1:4100 REALTIME_HTTP=http://127.0.0.1:4100 \
 *   REALTIME_JWT_SECRET=... REALTIME_PUBLISH_SECRET=... [REALTIME_ORIGIN=https://...] node smoke-test.js
 * Comprueba: conexión con token válido, entrega de lo publicado, aislamiento de canales,
 * rechazo de token falso / caducado y de /publish sin secreto.
 */
const crypto = require('node:crypto');
const WebSocket = require('ws');

const WS_URL = process.env.REALTIME_URL || 'ws://127.0.0.1:4100';
const HTTP_URL = process.env.REALTIME_HTTP || 'http://127.0.0.1:4100';
const ORIGIN = process.env.REALTIME_ORIGIN || 'https://verticeplatform.com';
const JWT_SECRET = process.env.REALTIME_JWT_SECRET;
const PUBLISH_SECRET = process.env.REALTIME_PUBLISH_SECRET;

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function token(payload, secret = JWT_SECRET) {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
const exp = () => Math.floor(Date.now() / 1000) + 300;

function connect(tok) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${WS_URL}/ws?token=${encodeURIComponent(tok)}`, { headers: { Origin: ORIGIN } });
    const inbox = [];
    ws.on('message', (m) => inbox.push(JSON.parse(m.toString())));
    ws.on('open', () => setTimeout(() => resolve({ ok: true, ws, inbox }), 150));
    ws.on('unexpected-response', (_req, res) => resolve({ ok: false, status: res.statusCode }));
    ws.on('error', (e) => resolve({ ok: false, status: e.message }));
  });
}

async function publish(body, secret = PUBLISH_SECRET) {
  const res = await fetch(`${HTTP_URL}/publish`, { method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

(async () => {
  const results = [];
  const check = (name, cond, extra = '') => results.push(`${cond ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);

  const a = await connect(token({ sub: 1, ch: ['chat.channel.1'], exp: exp() }));
  const b = await connect(token({ sub: 2, ch: ['chat.channel.2'], exp: exp() }));
  check('conecta con token válido', a.ok && b.ok);
  check('recibe "ready" con sus canales', a.inbox[0]?.type === 'ready' && a.inbox[0].channels[0] === 'chat.channel.1');

  const pub = await publish({ channel: 'chat.channel.1', event: 'message.created', data: { id: 7 } });
  await new Promise((r) => setTimeout(r, 200));
  check('publica y entrega al canal', pub.status === 200 && pub.body.delivered === 1 && a.inbox.some((m) => m.event === 'message.created' && m.data.id === 7));
  check('no entrega a otro canal', !b.inbox.some((m) => m.type === 'event'));

  check('rechaza token con firma falsa', (await connect(token({ sub: 1, ch: ['x'], exp: exp() }, 'otra-clave-cualquiera-de-32-caracteres!!'))).status === 401);
  check('rechaza token caducado', (await connect(token({ sub: 1, ch: ['x'], exp: 1 }))).status === 401);
  check('rechaza /publish sin secreto', (await publish({ channel: 'chat.channel.1', event: 'x' }, 'incorrecto')).status === 401);

  a.ws?.send(JSON.stringify({ type: 'auth', token: token({ sub: 1, ch: ['chat.channel.2'], exp: exp() }) }));
  await new Promise((r) => setTimeout(r, 200));
  await publish({ channel: 'chat.channel.2', event: 'message.created', data: { id: 8 } });
  await new Promise((r) => setTimeout(r, 200));
  check('cambia de canales con un token nuevo', a.inbox.some((m) => m.event === 'message.created' && m.data.id === 8));

  const health = await (await fetch(`${HTTP_URL}/health`)).json().catch(() => null);
  if (health) check('health', health.ok === true, `conexiones=${health.connections}`);

  a.ws?.close(); b.ws?.close();
  console.log(results.join('\n'));
  process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
})();
