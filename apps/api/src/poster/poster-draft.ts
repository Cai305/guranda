// A poster described in words: which template, and what goes on each line. The
// app draws it and the person finishes it in the editor; nothing is published.
import { POSTER_CATALOG, PosterTemplateInfo } from './poster-catalog';

export const POSTER_ASPECTS = ['story', 'post', 'portrait', 'landscape'] as const;

/** Facts about an event; the app lays them onto an event template itself. */
export interface PosterEvent {
  id: string;
  title: string;
  category: string;
  venue: string;
  city: string;
  startsAt: string;
}

export interface PosterDraft {
  templateId: string;
  /** One per line of the template; an empty string keeps the template's own. */
  texts?: string[];
  aspect: (typeof POSTER_ASPECTS)[number];
  event?: PosterEvent;
}

const MAX_LINE = 120;

/** The template list as a model reads it. */
export const catalogText = () =>
  POSTER_CATALOG.map((t) => `${t.id}: ${t.slots.map((s) => s.replace(/\n/g, ' ')).join(' | ')}`).join('\n');

function template(id: unknown, event?: PosterEvent): PosterTemplateInfo {
  return (
    POSTER_CATALOG.find((t) => t.id === id) ??
    POSTER_CATALOG.find((t) => t.id === (event ? 'event-invited' : 'social-new-post'))!
  );
}

/** Turns whatever a model asked for into a draft the app can draw. */
export function posterDraft(input: any, event?: PosterEvent): PosterDraft {
  const chosen = template(input?.templateId, event);
  const lines = Array.isArray(input?.texts)
    ? chosen.slots.map((_, i) => (typeof input.texts[i] === 'string' ? input.texts[i].trim().slice(0, MAX_LINE) : ''))
    : undefined;
  return {
    templateId: chosen.id,
    ...(lines?.some(Boolean) ? { texts: lines } : {}),
    aspect: POSTER_ASPECTS.includes(input?.aspect) ? input.aspect : 'portrait',
    ...(event ? { event } : {}),
  };
}

export const posterInputProperties = {
  templateId: { type: 'string', enum: POSTER_CATALOG.map((t) => t.id) },
  texts: {
    type: 'array',
    items: { type: 'string' },
    description:
      "The words, one per line of the chosen template, in order. Never make a line much longer than the sample it replaces: " +
      'a short headline sample is in huge type, so a name added beside a number will not fit (put the name on a smaller line, ' +
      'e.g. "Celebrating Thandi" above "30 Years"). Use \\n to break a long headline.',
  },
  aspect: { type: 'string', enum: [...POSTER_ASPECTS] },
} as const;
