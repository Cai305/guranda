import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { ConversationHistoryService } from './conversation-history.service';
import { LLM_ADAPTER } from './llm-adapter.token';
import type { LlmAdapter } from './llm-adapter.interface';
import { FIXED_COMPANIONS, getFixedCompanion } from './fixed-companions';
import {
  ANSWER_CARD_DEFINITION,
  ANSWER_CARD_PROMPT,
  ANSWER_CARD_TOOL,
  toAnswerCard,
} from './answer-card';
import type { ReplySurface } from './reply-surface';

// A deliberately simple sibling to AgentRuntimeService's runLoop(): no tool
// registry, no ActionExecutor, no permissions — Sipho/Thandi/Guranda
// Assistant are pure conversation, one LLM call per turn, no approval loop.
@Injectable()
export class CompanionChatService {
  constructor(
    @Inject(LLM_ADAPTER) private llm: LlmAdapter,
    private prisma: PrismaService,
    private conversationHistory: ConversationHistoryService,
  ) {}

  async listCompanions(userId?: string) {
    const ids = FIXED_COMPANIONS.map((c) => c.id);
    const lastMessageTimes = userId
      ? await this.conversationHistory.getLastMessageTimes(userId, ids)
      : {};
    return FIXED_COMPANIONS.map((c) => ({
      id: c.id,
      name: c.name,
      tagline: c.tagline,
      lastMessageAt: lastMessageTimes[c.id] ?? null,
    }));
  }

  async getHistory(userId: string, companionId: string) {
    if (!getFixedCompanion(companionId))
      throw new NotFoundException('Unknown companion');
    return this.conversationHistory.getRecent(userId, 50, companionId);
  }

  async chat(
    userId: string,
    companionId: string,
    message: string,
    surface: ReplySurface = 'chat',
  ): Promise<{ reply: string; widgets?: unknown[] }> {
    const companion = getFixedCompanion(companionId);
    if (!companion) throw new NotFoundException('Unknown companion');

    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
    });
    const recentHistory = await this.conversationHistory.getRecentSummary(
      userId,
      6,
      companionId,
    );
    const system = companion.systemPrompt(
      profile?.displayName || 'there',
      recentHistory,
    );

    await this.conversationHistory.record(userId, 'user', message, companionId);

    const turn = await this.llm.runTurn({
      system: surface === 'orb' ? `${system}\n${ANSWER_CARD_PROMPT}` : system,
      messages: [{ role: 'user', content: message }],
      // in the orb they can answer with a card, like the personal assistant
      tools: surface === 'orb' ? [ANSWER_CARD_DEFINITION] : [],
    });

    const call = turn.toolCalls.find((c) => c.name === ANSWER_CARD_TOOL);
    const card = call ? toAnswerCard(call.input) : null;
    if (call && card) {
      const widgets = [{ toolCallId: call.id, toolName: ANSWER_CARD_TOOL, renderAs: 'answer-card', data: card }];
      await this.conversationHistory.record(userId, 'assistant', card.summary, companionId, widgets);
      return { reply: card.summary, widgets };
    }
    const reply = turn.content || "Sorry, I didn't catch that. Say it another way?";

    await this.conversationHistory.record(
      userId,
      'assistant',
      reply,
      companionId,
    );
    return { reply };
  }
}
