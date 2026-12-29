/** Where a reply will be shown: the orb tray draws cards, a chat thread draws messages. */
export type ReplySurface = 'orb' | 'chat';

export const toReplySurface = (v: unknown): ReplySurface => (v === 'orb' ? 'orb' : 'chat');
