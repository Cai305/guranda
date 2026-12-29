import { useCallback, useRef, useState } from 'react';
import { fetchApi } from '../../utils/api';
import type { AiBubble } from '../../context/AiConversationContext';

// Conversations with the fixed companions (Sipho, Thandi, Guranda AI) while they are open in
// the orb. The history itself lives on the server, shared with their chat screen.

// negative ids, so they never collide with the personal assistant's bubbles
let seq = 0;
const nextId = () => --seq;

export interface Companion {
  id: string;
  name: string;
}

export function useCompanionThreads() {
  const [threads, setThreads] = useState<Record<string, AiBubble[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const loaded = useRef(new Set<string>());

  const add = useCallback((id: string, bubble: Omit<AiBubble, 'id'>) => {
    setThreads((all) => ({ ...all, [id]: [...(all[id] ?? []), { id: nextId(), ...bubble }] }));
  }, []);

  const load = useCallback(async ({ id, name }: Companion) => {
    if (loaded.current.has(id)) return;
    loaded.current.add(id);
    try {
      const res = await fetchApi(`/ai/companions/${id}/history`, { headers: { 'Cache-Control': 'no-cache' } });
      const history = res.ok ? await res.json() : [];
      const past: AiBubble[] = (Array.isArray(history) ? history : []).map((m: any) => ({
        id: nextId(), role: m.role, text: m.content, widgets: m.widgets ?? undefined,
      }));
      if (!past.length) past.push({ id: nextId(), role: 'assistant', text: `Hey, it's ${name} 👋 What's on your mind?` });
      // anything already sent while this was loading stays after the history
      setThreads((all) => ({ ...all, [id]: [...past, ...(all[id] ?? [])] }));
    } catch {
      loaded.current.delete(id);
      add(id, { role: 'system', text: "Couldn't load this chat. Check your connection." });
    }
  }, [add]);

  const send = useCallback(async (id: string, text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    add(id, { role: 'user', text: message });
    setBusy(id);
    try {
      const res = await fetchApi(`/ai/companions/${id}/chat`, { method: 'POST', body: JSON.stringify({ message, surface: 'orb' }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      add(id, { role: 'assistant', text: data.reply ?? '', widgets: data.widgets, fresh: true });
    } catch (e: any) {
      console.error('Companion chat failed:', e?.message);
      add(id, { role: 'system', text: "Couldn't reach the AI service right now. Please try again in a moment.", fresh: true });
    } finally {
      setBusy(null);
    }
  }, [add, busy]);

  return { threads, busy, load, send };
}
