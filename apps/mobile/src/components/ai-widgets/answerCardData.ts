// Mirrors AnswerCard in apps/api/src/ai-runtime/answer-card.ts (which validates it).
export interface CardAction {
  label: string;
  prompt: string;
}

export interface CardPlace {
  code: string;
  name?: string;
  time?: string;
}

export interface AnswerCardData {
  summary: string;
  title: string;
  subtitle?: string;
  icon: string;
  layout?: 'list' | 'options' | 'steps' | 'stats';
  route?: { from: CardPlace; to: CardPlace };
  highlight?: { value: string; label?: string };
  rows?: { title: string; detail?: string; value?: string; badge?: string; action?: CardAction }[];
  note?: string;
  sources?: { title: string; url: string }[];
  actions?: CardAction[];
  openScreen?: string;
}

/** The card as a plain message: for chat threads, copying and sharing. */
export function cardAsText(card: AnswerCardData): string {
  const { route, highlight } = card;
  return [
    card.title,
    card.subtitle,
    route && `${route.from.code} ${route.from.time ?? ''} → ${route.to.code} ${route.to.time ?? ''}`.replace(/\s+/g, ' '),
    highlight && [highlight.value, highlight.label].filter(Boolean).join(' · '),
    ...(card.rows ?? []).map((r) => `• ${[r.title, r.value, r.detail].filter(Boolean).join(' — ')}`),
    card.note,
  ].filter(Boolean).join('\n');
}
