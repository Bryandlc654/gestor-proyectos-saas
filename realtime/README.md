# vertice-realtime — servidor WebSocket de Vértice Agency

Reparte avisos en tiempo real (chat, notificaciones). **No guarda datos**: la fuente de verdad es la
base de datos de la app en Hostinger. Si este servidor cae, la app debe seguir funcionando con sondeo.

**No se despliega en Hostinger** (el hosting compartido no admite WebSockets): corre en la VPS del ERP.

## Dónde está

| | |
|---|---|
| URL pública | `wss://realtime.verticeplatform.com/ws` · `https://realtime.verticeplatform.com/health` |
| DNS | **Cloudflare** (los nameservers de verticeplatform.com son de Cloudflare, no de Hostinger). Registro A `realtime` → `IP_DE_LA_VPS`, con proxy |
| VPS | `ssh vps-erpjc` (IP_DE_LA_VPS, la de Vértice ERP) |
| Nota | El repositorio es público: la IP real de la VPS no se guarda aquí. En `deploy/*.conf` sustituye `IP_DE_LA_VPS` antes de copiarlos (en la VPS ya están con la IP real). |
| Código | `/opt/vertice-realtime` (dueño root, solo lectura para el servicio) |
| Servicio | systemd `vertice-realtime`, usuario sin privilegios `vrealtime`, `127.0.0.1:4100` |
| Límites | `MemoryMax=200M`, `CPUQuota=50%` (para no afectar al ERP) |
| Secretos | `/etc/vertice-realtime.env` (root:vrealtime, 640). **Nunca en el repo ni en el chat** |
| nginx | `/etc/nginx/conf.d/realtime.verticeplatform.com.conf` — solo acepta tráfico vía Cloudflare |
| Certificado | Let's Encrypt por webroot, se renueva solo (`certbot.timer`, recarga nginx) |
| Logs | `journalctl -u vertice-realtime` · `/var/log/nginx/realtime.verticeplatform.com.*.log` |

## Protocolo

**Navegador → servidor**: `wss://realtime.verticeplatform.com/ws?token=<JWT>`

- JWT HS256 firmado por la app PHP con `REALTIME_JWT_SECRET`. Claims: `sub` (id de usuario),
  `ch` (lista de canales permitidos, p. ej. `["chat.channel.12","user.5"]`), `exp` (unix, corto: ~10 min;
  solo se comprueba al conectar y al reautenticar).
- El `Origin` debe estar en `REALTIME_ALLOWED_ORIGINS`.
- El servidor responde `{"type":"ready","channels":[...]}`.
- Para cambiar de canales sin reconectar: enviar `{"type":"auth","token":"<JWT nuevo>"}` (mismo `sub`).
- Eventos recibidos: `{"type":"event","channel":"...","event":"message.created","data":{...}}`.
- Máximo 10 conexiones por usuario y 200 canales por conexión. Latido (ping) cada 25 s: Cloudflare
  corta las conexiones con ~100 s sin tráfico.

**App PHP → servidor**: `POST https://realtime.verticeplatform.com/publish`

```
Authorization: Bearer <REALTIME_PUBLISH_SECRET>
Content-Type: application/json

{"channel": "chat.channel.12", "event": "message.created", "data": {"id": 381}}
```

También `"channels": [...]` (hasta 100). Respuesta `{"ok":true,"delivered":N}`. Cuerpo máximo 64 KB.
Recomendación: enviar en `data` solo ids ("hay un mensaje nuevo") y que el navegador pida el contenido
a la API de la app, que es la que aplica los permisos.

## Actualizar el código

```bash
cd realtime && npm install --omit=dev
tar czf - server.js package.json package-lock.json node_modules smoke-test.js deploy \
  | ssh vps-erpjc 'tar xzf - -C /opt/vertice-realtime && chown -R root:root /opt/vertice-realtime && systemctl restart vertice-realtime && sleep 1 && curl -s http://127.0.0.1:4100/health'
```

## Comprobar que funciona

```bash
# De punta a punta, por Cloudflare (se ejecuta en la VPS para no sacar los secretos)
ssh vps-erpjc 'cd /opt/vertice-realtime && set -a && . /etc/vertice-realtime.env && set +a && \
  REALTIME_URL=wss://realtime.verticeplatform.com REALTIME_HTTP=https://realtime.verticeplatform.com node smoke-test.js'
```

## Volver atrás

```bash
ssh vps-erpjc 'systemctl disable --now vertice-realtime && rm /etc/nginx/conf.d/realtime.verticeplatform.com.conf && nginx -t && systemctl reload nginx'
```

Respaldo de nginx previo a la instalación: `/root/backups/nginx-pre-realtime-20261205-071223.tar.gz`.
