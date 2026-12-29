import type { RuntimeTool } from './llm-adapter.interface';

// The assistant answers information requests by "showing a card" rather than writing prose.
// It is a presentation step, not a registry tool: it needs no permission, changes nothing,
// and ends the turn (no second model call to talk about what is already on screen).
export const ANSWER_CARD_TOOL = 'ui.card';

const ICONS = [
  'info', 'list', 'flight', 'wallet', 'finance', 'event', 'weather', 'place',
  'shop', 'food', 'ride', 'music', 'sport', 'news', 'health', 'game',
] as const;

const SCREENS = [
  'wallet', 'send_money', 'travel', 'events', 'food', 'shopping', 'ride', 'games', 'health', 'finance',
] as const;

interface AnswerCardRow {
  title: string;
  detail?: string;
  value?: string;
  badge?: string;
  action?: CardAction;
}

/** A button: tapping it sends `prompt` as the user's next message. */
interface CardAction {
  label: string;
  prompt: string;
}

interface CardPlace {
  code: string;
  name?: string;
  time?: string;
}

export interface AnswerCard {
  summary: string;
  title: string;
  subtitle?: string;
  icon: (typeof ICONS)[number];
  layout: (typeof LAYOUTS)[number];
  route?: { from: CardPlace; to: CardPlace };
  highlight?: { value: string; label?: string };
  rows?: AnswerCardRow[];
  note?: string;
  sources?: { title: string; url: string }[];
  actions?: CardAction[];
  openScreen?: (typeof SCREENS)[number];
}

const LAYOUTS = ['list', 'options', 'steps', 'stats'] as const;

// where to send the user when the model names no screen itself
const SCREEN_FOR_ICON: Partial<Record<(typeof ICONS)[number], (typeof SCREENS)[number]>> = {
  flight: 'travel', wallet: 'wallet', finance: 'finance', event: 'events', shop: 'shopping',
  food: 'food', ride: 'ride', health: 'health', game: 'games',
};

const str = { type: 'string' } as const;
const action = { type: 'object', properties: { label: str, prompt: str }, required: ['label', 'prompt'] } as const;

export const ANSWER_CARD_DEFINITION: RuntimeTool = {
  name: ANSWER_CARD_TOOL,
  description:
    'Show your answer as a visual card. Use it for every answer that carries information: facts, ' +
    'balances, prices, times, schedules, search results, comparisons, lists, plans, how-to steps or ' +
    'status. This ends your turn, so call it only once you have everything. Do not use it for ' +
    'greetings, small talk, opinions, advice chat or when you need to ask the user a question.',
  inputSchema: {
    type: 'object',
    properties: {
      summary: { ...str, description: 'One short spoken sentence with the answer. Read aloud in voice mode; not shown on screen.' },
      title: { ...str, description: 'Short headline, e.g. "Johannesburg to Cape Town".' },
      subtitle: { ...str, description: 'Context line, e.g. "Today, direct flights".' },
      icon: { type: 'string', enum: [...ICONS] },
      layout: {
        type: 'string',
        enum: [...LAYOUTS],
        description: 'options: rows the user picks one of. steps: a plan they tick off. stats: rows are figures shown as tiles (title = label, value = figure). list: everything else.',
      },
      route: {
        type: 'object',
        description: 'For a journey (flight, ride, bus): where from and to.',
        properties: {
          from: { type: 'object', properties: { code: { ...str, description: 'Short code, e.g. JNB.' }, name: str, time: str }, required: ['code'] },
          to: { type: 'object', properties: { code: str, name: str, time: str }, required: ['code'] },
        },
        required: ['from', 'to'],
      },
      highlight: {
        type: 'object',
        description: 'The one figure that answers the question, if there is one (a balance, a price, a temperature).',
        properties: { value: str, label: str },
        required: ['value'],
      },
      rows: {
        type: 'array',
        description: 'Up to 8 items.',
        items: {
          type: 'object',
          properties: {
            title: { ...str, description: 'Main text of the row.' },
            detail: { ...str, description: 'Short secondary line.' },
            value: { ...str, description: 'Right-aligned figure: time, price, score.' },
            badge: { ...str, description: 'One or two words, e.g. "Cheapest".' },
            action: { ...action, description: 'A button for this row, e.g. {label: "Book", prompt: "Book flight SA343"}.' },
          },
          required: ['title'],
        },
      },
      note: { ...str, description: 'One short caveat, e.g. what you could not verify.' },
      sources: {
        type: 'array',
        description: 'Web pages you used. Put links here, never in text.',
        items: { type: 'object', properties: { title: str, url: str }, required: ['url'] },
      },
      actions: {
        type: 'array',
        description: '2 or 3 buttons for the most likely next steps. prompt is what the user would say.',
        items: action,
      },
      openScreen: { type: 'string', enum: [...SCREENS], description: 'The part of Guranda where the user can act on this.' },
    },
    required: ['summary', 'title', 'layout', 'actions'],
  },
};

/** Added to every agent system prompt. */
export const ANSWER_CARD_PROMPT = `
HOW YOUR ANSWER APPEARS ON SCREEN — follow this exactly:
- Information goes on a card: if the user asked for facts, figures, times, prices, results, a list, a plan or a status, call ${ANSWER_CARD_TOOL}. Do your lookups first, then call it once. Never put that information in plain text.
- Conversation stays text: greetings, thanks, jokes, feelings, opinions, chat, and questions you need to ask the user. Reply in one to three short sentences, no card.
- Your card replaces search result lists, so put what matters on it. If a tool already shows a live card (ride status, trips), do not repeat it; add one short line.
- Booking or buying: if it is clear which one they mean, call the booking tool instead of showing a card. The app asks them to approve it.
- Never write URLs or markdown in text.
- Make cards something to act on, not just read: give 2 or 3 action buttons, a row button when a single row can be chosen or booked, and the layout that fits (options to choose between, steps to tick off, stats for figures).
- Flights, rides and bus trips always include route. On an options card, do not add buttons that repeat the rows.`;

/** Used instead of the card rules when the user is in a normal chat thread. */
export const CHAT_REPLY_PROMPT = `
You are in a chat thread, so reply like a chat message: short and natural. When the user asks for information, put it in the message itself as a few short lines. No markdown headers, tables or link syntax.`;

const clean = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

const webUrl = (v: unknown): string | undefined => {
  try {
    const url = new URL(String(v));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    url.searchParams.delete('utm_source');
    return url.toString();
  } catch {
    return undefined;
  }
};

function toAction(v: any): CardAction | undefined {
  const label = clean(v?.label, 28);
  const prompt = clean(v?.prompt, 160);
  return label && prompt ? { label, prompt } : undefined;
}

function toRoute(v: any): AnswerCard['route'] {
  const place = (p: any): CardPlace | undefined => {
    const code = clean(p?.code, 6);
    return code ? { code, name: clean(p.name, 28), time: clean(p.time, 12) } : undefined;
  };
  const from = place(v?.from);
  const to = place(v?.to);
  return from && to ? { from, to } : undefined;
}

/** The model's input is untrusted shape-wise: keep only what the client can render. */
export function toAnswerCard(input: unknown): AnswerCard | null {
  const raw = (input ?? {}) as Record<string, any>;
  const title = clean(raw.title, 90);
  if (!title) return null;

  const highlightValue = clean(raw.highlight?.value, 24);
  const rows = list(raw.rows)
    .map((r) => ({
      title: clean(r?.title, 90),
      detail: clean(r?.detail, 140),
      value: clean(r?.value, 24),
      badge: clean(r?.badge, 18),
      action: toAction(r?.action),
    }))
    .filter((r): r is typeof r & AnswerCardRow => !!r.title)
    .slice(0, 8);
  const sources = list(raw.sources)
    .map((s) => {
      const url = webUrl(s?.url);
      return url ? { url, title: new URL(url).hostname.replace(/^www\./, '') } : null;
    })
    .filter((s): s is { url: string; title: string } => !!s)
    .filter((s, i, all) => all.findIndex((o) => o.title === s.title) === i)
    .slice(0, 4);
  const actions = list(raw.actions)
    .map(toAction)
    .filter((a): a is CardAction => !!a)
    .slice(0, 3);

  return {
    summary: clean(raw.summary, 240) ?? title,
    title,
    subtitle: clean(raw.subtitle, 110),
    icon: ICONS.includes(raw.icon) ? raw.icon : 'info',
    layout: LAYOUTS.includes(raw.layout) ? raw.layout : 'list',
    route: toRoute(raw.route),
    highlight: highlightValue ? { value: highlightValue, label: clean(raw.highlight?.label, 60) } : undefined,
    rows: rows.length ? rows : undefined,
    note: clean(raw.note, 200),
    sources: sources.length ? sources : undefined,
    actions: actions.length ? actions : undefined,
    openScreen: SCREENS.includes(raw.openScreen) ? raw.openScreen : SCREEN_FOR_ICON[raw.icon as (typeof ICONS)[number]],
  };
}

/** Compact text form, so later sessions remember what a card said. */
export function answerCardText(card: AnswerCard): string {
  const rows = (card.rows ?? []).map((r) => [r.title, r.value, r.detail].filter(Boolean).join(' '));
  return [card.title, card.highlight?.value, ...rows].filter(Boolean).join('; ').slice(0, 600);
}
