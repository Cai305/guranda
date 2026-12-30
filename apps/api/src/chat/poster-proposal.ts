import type { RuntimeTool } from '../ai-runtime/llm-adapter.interface';
import { catalogText, posterDraft, posterInputProperties } from '../poster/poster-draft';

// A poster @ai designed from what was said in the chat. It is only a draft:
// whoever opens it edits their own copy and chooses whether to send it.
export const POSTER_DRAFT_CARD = '__posterDraftCard';
export const PROPOSE_POSTER = 'propose_poster';

export const proposePosterTool = (): RuntimeTool => ({
  name: PROPOSE_POSTER,
  description:
    'Put a poster, invite or announcement in the chat as a draft anyone here can open and finish. ' +
    `Templates (id: sample lines):\n${catalogText()}`,
  inputSchema: {
    type: 'object',
    properties: { ...posterInputProperties },
    required: ['templateId', 'texts'],
  },
});

export const posterProposal = (input: any): string =>
  JSON.stringify({ [POSTER_DRAFT_CARD]: true, ...posterDraft(input) });
