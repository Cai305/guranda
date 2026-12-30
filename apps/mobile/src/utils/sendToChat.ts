// Sending into a chat from somewhere that isn't the chat screen.
import type { Socket } from 'socket.io-client';
import { fetchApi } from './api';
import { encodeEventCard } from '../components/cards/EventMiniCard';

/** Resolves once the server has the message, so "Sent" is only said when it's true. */
export function sendToChat(
  socket: Socket | null,
  userId: string,
  chatId: string,
  message: { content?: string; mediaUrl?: string },
): Promise<void> {
  if (!socket?.connected) return Promise.reject(new Error("You're offline. Try again in a moment."));
  const content = message.content ?? '';
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      socket.off('new_message', saved);
      socket.off('message_error', failed);
      if (error) reject(error);
      else resolve();
    };
    const saved = (m: any) => {
      if (m.chatId === chatId && (m.content ?? '') === content && (m.mediaUrl || undefined) === message.mediaUrl) finish();
    };
    const failed = (e: any) => {
      if (!e?.chatId || e.chatId === chatId) finish(new Error(e?.message || 'Could not send'));
    };
    const timer = setTimeout(() => finish(new Error("It didn't go through. Check the chat before trying again.")), 15_000);
    socket.on('new_message', saved);
    socket.on('message_error', failed);
    socket.emit('send_message', { chatId, senderId: userId, content, mediaUrl: message.mediaUrl });
  });
}

/** The card people in the chat can view and book from. */
export async function sendEventToChat(socket: Socket | null, userId: string, chatId: string, eventId: string) {
  const res = await fetchApi(`/entertainment/events/${eventId}/share-card`, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error('Could not load that event');
  await sendToChat(socket, userId, chatId, { content: encodeEventCard(await res.json()) });
}
