import { Injectable, BadRequestException } from '@nestjs/common';
import {
  LlmAdapter,
  RuntimeMessage,
  RuntimeTool,
  RuntimeTurnResult,
} from './llm-adapter.interface';

// OpenAI's Responses API, called with fetch (as entertainment.service.ts already does for images),
// so switching provider adds no dependency.
const URL = 'https://api.openai.com/v1/responses';
const DEFAULT_MODEL = 'gpt-6-luna';

// Function names must match ^[a-zA-Z0-9_-]+$; the registry uses dot names ('wallet.send').
const toWireName = (name: string) => name.replace(/\./g, '__');
const fromWireName = (name: string) => name.replace(/__/g, '.');

function toInput(messages: RuntimeMessage[]): unknown[] {
  const input: unknown[] = [];
  for (const m of messages) {
    if (m.role === 'tool_result') {
      input.push({ type: 'function_call_output', call_id: m.toolCallId, output: m.content });
    } else if (m.role === 'assistant' && m.toolCall) {
      if (m.content) input.push({ role: 'assistant', content: m.content });
      input.push({
        type: 'function_call',
        call_id: m.toolCall.id,
        name: toWireName(m.toolCall.name),
        arguments: JSON.stringify(m.toolCall.input ?? {}),
      });
    } else {
      input.push({ role: m.role, content: m.content });
    }
  }
  return input;
}

function parseArguments(raw: unknown): unknown {
  try {
    return JSON.parse(String(raw || '{}'));
  } catch {
    throw new BadRequestException('AI provider error: the model sent a malformed tool call. Try again.');
  }
}

@Injectable()
export class OpenAiAdapter implements LlmAdapter {
  private readonly model = process.env.OPENAI_MODEL || DEFAULT_MODEL;
  // Set OPENAI_REASONING_EFFORT to an empty value for models that have no reasoning setting.
  private readonly effort = process.env.OPENAI_REASONING_EFFORT ?? 'low';

  async runTurn({
    system,
    messages,
    tools,
    internetAccessGranted,
  }: {
    system: string;
    messages: RuntimeMessage[];
    tools: RuntimeTool[];
    internetAccessGranted?: boolean;
  }): Promise<RuntimeTurnResult> {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      throw new BadRequestException(
        'AI is not configured on this server: set OPENAI_API_KEY in apps/api/.env and restart the API.',
      );
    }

    const wireTools: unknown[] = tools.map((t) => ({
      type: 'function',
      name: toWireName(t.name),
      description: t.description,
      parameters: t.inputSchema,
      // our schemas have optional properties, which strict mode does not allow
      strict: false,
    }));
    // OpenAI's hosted web search, the counterpart of the one the Claude adapter turns on.
    if (internetAccessGranted) wireTools.push({ type: 'web_search' });

    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: this.model,
        instructions: system,
        input: toInput(messages),
        tools: wireTools,
        parallel_tool_calls: false,
        // includes reasoning tokens, so it is higher than the Claude adapter's 2048
        max_output_tokens: 4096,
        ...(this.effort ? { reasoning: { effort: this.effort } } : {}),
        // conversation history lives in our database, not on OpenAI's side
        store: false,
      }),
      signal: AbortSignal.timeout(90_000),
    }).catch((e: Error) => {
      throw new BadRequestException(`AI provider error: could not reach OpenAI (${e.name})`);
    });

    const body: any = await res.json().catch(() => null);
    if (!res.ok || !body) {
      throw new BadRequestException(
        `AI provider error: ${body?.error?.message ?? `OpenAI returned ${res.status}`}`,
      );
    }

    const output: any[] = body.output ?? [];
    // A reply can hold a working message before the final one (sometimes the same words twice),
    // so keep only the final answer.
    const texts = output.filter((o) => o.type === 'message');
    const finals = texts.filter((o) => o.phase === 'final_answer');
    const content = (finals.length ? finals : texts)
      .slice(-1)
      .flatMap((o) => o.content ?? [])
      .map((c: any) => (c.type === 'output_text' ? c.text : c.type === 'refusal' ? c.refusal : ''))
      .join('\n')
      .trim();
    const call = output.find((o) => o.type === 'function_call');
    const cutOff = body.status === 'incomplete' && body.incomplete_details?.reason === 'max_output_tokens';

    return {
      content,
      toolCalls: call
        ? [{ id: call.call_id, name: fromWireName(call.name), input: parseArguments(call.arguments) }]
        : [],
      stopReason: cutOff ? 'max_tokens' : call ? 'tool_use' : body.status === 'completed' ? 'end_turn' : 'other',
    };
  }
}
