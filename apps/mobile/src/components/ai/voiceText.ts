import type { AiBubble } from '../../context/AiConversationContext';

/** What to say aloud for a message, or '' for one that is only for the eyes. */
export function toSpeech(bubble: AiBubble): string {
  if (bubble.role === 'user') return '';
  // "You approved: …" repeats what the user just said.
  if (bubble.role === 'system' && /^[✅❌]/u.test(bubble.text)) return '';
  const card = bubble.widgets?.find((w) => w.renderAs === 'answer-card');
  const text = clean((card?.data as { summary?: string } | undefined)?.summary || bubble.text);
  if (text) return text;
  return bubble.widgets?.length ? 'Here it is.' : '';
}

/** Drops what a voice would read out badly: links, markdown marks and emoji. */
export function clean(text: string): string {
  return (text ?? '')
    .replace(/\(?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)\)?/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>]+/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Short pieces: some browsers cut a long utterance off and never say they finished. */
export function sentences(text: string, max = 180): string[] {
  const out: string[] = [];
  for (const part of text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]) {
    const last = out[out.length - 1];
    if (last && last.length + part.length <= max) out[out.length - 1] = last + part;
    else out.push(part);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

const YES = /^(yes|yeah|yep|yup|sure|ok|okay|approve( it)?|approved|confirm( it)?|confirmed|go ahead|do it)( (yes|please|thanks|thank you|go ahead|do it|approve( it)?|confirm( it)?))*$/;
const NO = /^(no|nope|nah|cancel|decline|stop|don't|do not)\b/;

/**
 * A spoken answer to an approval. Only a plain yes approves, because it can
 * spend money: anything with more to it ("yes but…") is asked again.
 */
export function readApproval(text: string): boolean | null {
  const said = text.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (NO.test(said)) return false;
  if (YES.test(said)) return true;
  return null;
}
