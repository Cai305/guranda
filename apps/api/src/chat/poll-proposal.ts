import type { RuntimeTool } from '../ai-runtime/llm-adapter.interface';
import { POLL_DRAFT_CARD } from '../voting/ballot-cards';

// A poll @ai worded from what was said. Nothing is started until a person taps it.
export const PROPOSE_POLL = 'propose_poll';

export const proposePollTool = (): RuntimeTool => ({
  name: PROPOSE_POLL,
  description: 'Put a poll in the chat as a draft anyone here can start. Use when asked to make a poll or to let people vote.',
  inputSchema: {
    type: 'object',
    properties: {
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'string' }, description: '2 to 10 short answers' },
      multiple: { type: 'boolean', description: 'People may pick more than one' },
    },
    required: ['question', 'options'],
  },
});

/** Null when there isn't enough for a poll, so the written reply is used instead. */
export const pollProposal = (input: any): string | null => {
  const question = String(input?.question ?? '').trim().slice(0, 200);
  const seen = new Set<string>();
  const options = (Array.isArray(input?.options) ? input.options : [])
    .map((o: unknown) => String(o ?? '').trim().slice(0, 100))
    .filter((o: string) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()))
    .slice(0, 10);
  if (!question || options.length < 2) return null;
  return JSON.stringify({ [POLL_DRAFT_CARD]: true, question, options, multiple: !!input.multiple });
};
