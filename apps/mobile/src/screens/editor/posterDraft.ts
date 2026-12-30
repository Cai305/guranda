// A poster before it's edited: a template, its words, and where it's headed.
// The poster maker, the assistant's card, chat and events all open the editor
// through here.
import { Dimensions } from 'react-native';
import { ASPECT_RATIOS, AspectRatioId, Layer, makeLayer, makeTransform, newLayerId } from './types';
import { POSTER_TEMPLATES, PosterTemplate } from './posterTemplates';

/** The editor's canvas. Capped so a wide browser window doesn't blow it up. */
export const CANVAS_WIDTH = Math.min(Dimensions.get('window').width - 32, 430);

export interface PosterEvent {
  id?: string;
  title: string;
  category?: string;
  venue: string;
  city: string;
  /** ISO date and time; may be empty while an event is still being written. */
  startsAt: string;
}

export interface PosterDraft {
  templateId: string;
  texts?: string[];
  aspect?: AspectRatioId;
  event?: PosterEvent;
}

/** Where the finished poster is wanted, beyond the usual share screen. */
export interface PosterTarget {
  returnScreen?: string;
  returnParamKey?: string;
  sendToChatId?: string;
  sendToName?: string;
  eventId?: string;
}

export const aspectOf = (id?: AspectRatioId) => ASPECT_RATIOS.find((a) => a.id === id) ?? ASPECT_RATIOS[2];

export const templateById = (id: string) => POSTER_TEMPLATES.find((t) => t.id === id) ?? null;

/** Breaks a long headline so it stays on the poster. */
function wrap(text: string, max: number): string {
  const lines = [''];
  for (const word of text.trim().split(/\s+/)) {
    const line = lines[lines.length - 1];
    if (line && `${line} ${word}`.length > max) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines.join('\n');
}

function eventLines(template: PosterTemplate, event: PosterEvent): string[] | null {
  if (!template.roles) return null;
  const start = new Date(event.startsAt);
  const dated = !Number.isNaN(start.getTime());
  const day = dated ? start.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' }) : '';
  const when = dated
    ? `${start.toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' })} · ${start.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}`
    : '';
  const where = [event.venue, event.city].filter(Boolean).join(', ');
  return template.texts.map((text, i) => {
    switch (template.roles![i]) {
      case 'title':
        return event.title ? wrap(event.title, text.fontSize >= 30 ? 16 : 24) : text.text;
      case 'date':
        return day || text.text;
      case 'details':
        return [when, wrap(where, 34)].filter(Boolean).join('\n') || text.text;
      default:
        // "LIVE TONIGHT" and "FREE WORKSHOP" may be untrue of a real event.
        if (template.id === 'event-live-concert') return 'LIVE';
        if (template.id === 'event-workshop') return (event.category || 'JOIN US').toUpperCase();
        return text.text;
    }
  });
}

/** The words a draft puts on a template: the given ones, then the event's, then the sample. */
export function posterLines(template: PosterTemplate, draft?: Partial<PosterDraft>): string[] {
  const fromEvent = draft?.event ? eventLines(template, draft.event) : null;
  return template.texts.map((text, i) => {
    // An event's date and place are facts: they beat whatever else was written on those lines.
    const fact = template.roles?.[i] === 'date' || template.roles?.[i] === 'details';
    return (fact && fromEvent?.[i]) || draft?.texts?.[i] || fromEvent?.[i] || text.text;
  });
}

export function posterLayers(template: PosterTemplate, lines: string[], width: number, height: number): Layer[] {
  const shapes = (template.shapes ?? []).map((sh) =>
    makeLayer(
      newLayerId(),
      {
        kind: 'shape',
        shapeType: sh.shapeType,
        color: sh.color,
        width: sh.widthPct * width,
        height: sh.heightPct * height,
        cornerRadius: sh.cornerRadius,
      },
      makeTransform(sh.xPct * width, sh.yPct * height),
    ),
  );
  const texts = template.texts.map((tx, i) =>
    makeLayer(
      newLayerId(),
      {
        kind: 'text',
        text: lines[i] ?? tx.text,
        color: tx.color,
        fontSize: tx.fontSize,
        fontFamily: tx.fontFamily,
        bold: tx.bold,
        align: tx.align,
        backgroundColor: tx.backgroundColor ?? null,
      },
      makeTransform(tx.xPct * width, tx.yPct * height),
    ),
  );
  return [...shapes, ...texts];
}

/** Opens the editor on a draft, or on a blank canvas when there's no template. */
export function openPosterEditor(navigation: any, draft: Partial<PosterDraft> | null, target: PosterTarget = {}) {
  const template = draft?.templateId ? templateById(draft.templateId) : null;
  const ratio = aspectOf(draft?.aspect).ratio;
  navigation.navigate('MediaEditor', {
    mode: 'poster',
    aspectRatio: ratio,
    initialGradient: template?.gradient ?? null,
    initialLayers: template
      ? posterLayers(template, posterLines(template, draft ?? undefined), CANVAS_WIDTH, CANVAS_WIDTH / ratio)
      : [],
    templateCategory: template?.category ?? 'poster',
    ...target,
    eventId: target.eventId ?? draft?.event?.id,
  });
}
