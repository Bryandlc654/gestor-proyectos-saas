import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeEvents } from '../../lib/realtime';

/**
 * Traduce los avisos de tiempo real del chat en recargas de datos: el aviso solo trae ids y la
 * app vuelve a pedir el contenido a su API (que es la que comprueba los permisos).
 */
export function ChatRealtimeBridge() {
  const queryClient = useQueryClient();
  useRealtimeEvents((event) => {
    if (event.event === 'channels.changed') {
      void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['chat-unread'] });
      return;
    }
    const match = /^chat\.(\d+)$/.exec(event.channel);
    if (!match) return;
    void queryClient.invalidateQueries({ queryKey: ['chat-messages', Number(match[1])] });
    void queryClient.invalidateQueries({ queryKey: ['chat-unread'] });
    void queryClient.invalidateQueries({ queryKey: ['chat-bootstrap'] });
  });
  return null;
}
