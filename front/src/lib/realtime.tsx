import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiGet } from './api';

/**
 * Conexión de tiempo real (WebSocket al servidor de la VPS). Una por pestaña.
 * - Pide un permiso firmado a la app (chat.php?action=token) y se conecta con él.
 * - Lo renueva antes de que caduque y cuando cambian los canales de la persona.
 * - Si se corta, reintenta con espera creciente (1 s → 30 s) y al volver a la pestaña.
 * Si no está disponible, la app sigue funcionando con sondeo: `connected` lo indica.
 */

export interface RealtimeEvent {
  channel: string;
  event: string;
  data: Record<string, unknown> | null;
}

type Listener = (event: RealtimeEvent) => void;

interface TokenResponse {
  enabled: boolean;
  url?: string;
  token?: string;
  expiresIn?: number;
}

interface RealtimeContextValue {
  connected: boolean;
  subscribe: (listener: Listener) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({ connected: false, subscribe: () => () => undefined });

export function RealtimeProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Set<Listener>());
  const [value] = useState<RealtimeContextValue>(() => ({
    connected: false,
    subscribe: (listener) => {
      listeners.current.add(listener);
      return () => { listeners.current.delete(listener); };
    },
  }));

  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return undefined;

    let socket: WebSocket | null = null;
    let disposed = false;
    let attempts = 0;
    let reconnectTimer: number | undefined;
    let refreshTimer: number | undefined;

    const fetchToken = () => apiGet<TokenResponse>('chat.php', { action: 'token' });

    const scheduleRefresh = (expiresIn: number) => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { void reauth(); }, Math.max(30, expiresIn - 90) * 1000);
    };

    // Permiso nuevo sin reconectar (renovación o canales nuevos)
    const reauth = async () => {
      try {
        const response = await fetchToken();
        if (!response.enabled || !response.token) return;
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'auth', token: response.token }));
        scheduleRefresh(response.expiresIn ?? 600);
      } catch {
        // Se reintentará en la próxima renovación o reconexión
      }
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      window.clearTimeout(reconnectTimer);
      const delay = Math.min(30_000, 1000 * 2 ** attempts) + Math.random() * 500;
      attempts = Math.min(attempts + 1, 6);
      reconnectTimer = window.setTimeout(() => { void connect(); }, delay);
    };

    const connect = async () => {
      if (disposed || (socket && socket.readyState <= WebSocket.OPEN)) return;
      let response: TokenResponse;
      try {
        response = await fetchToken();
      } catch {
        scheduleReconnect();
        return;
      }
      if (disposed || !response.enabled || !response.url || !response.token) return;

      const ws = new WebSocket(`${response.url}?token=${encodeURIComponent(response.token)}`);
      socket = ws;
      ws.onopen = () => {
        attempts = 0;
        setConnected(true);
        scheduleRefresh(response.expiresIn ?? 600);
      };
      ws.onmessage = (message) => {
        let payload: { type?: string; channel?: string; event?: string; data?: Record<string, unknown> | null };
        try {
          payload = JSON.parse(String(message.data));
        } catch {
          return;
        }
        if (payload.type !== 'event' || !payload.channel || !payload.event) return;
        const event: RealtimeEvent = { channel: payload.channel, event: payload.event, data: payload.data ?? null };
        if (event.event === 'channels.changed') void reauth();
        listeners.current.forEach((listener) => listener(event));
      };
      ws.onclose = () => {
        if (socket === ws) socket = null;
        setConnected(false);
        window.clearTimeout(refreshTimer);
        scheduleReconnect();
      };
      ws.onerror = () => ws.close();
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !socket) {
        attempts = 0;
        window.clearTimeout(reconnectTimer);
        void connect();
      }
    };

    void connect();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(refreshTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      socket?.close();
      socket = null;
      setConnected(false);
    };
  }, [enabled]);

  return <RealtimeContext.Provider value={{ connected, subscribe: value.subscribe }}>{children}</RealtimeContext.Provider>;
}

/** Si hay conexión de tiempo real (si no, conviene sondear más a menudo). */
export function useRealtimeConnected(): boolean {
  return useContext(RealtimeContext).connected;
}

/** Escucha los eventos de tiempo real mientras el componente está montado. */
export function useRealtimeEvents(listener: Listener): void {
  const { subscribe } = useContext(RealtimeContext);
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => subscribe((event) => latest.current(event)), [subscribe]);
}
