import { Module } from '@nestjs/common';
import { ContextManagerService } from './context-manager.service';
import { ActionExecutorService } from './action-executor.service';
import { AgentRuntimeService } from './agent-runtime.service';
import { ConversationHistoryService } from './conversation-history.service';
import { CompanionChatService } from './companion-chat.service';
import { AnthropicAdapter } from './anthropic-adapter';
import { OpenAiAdapter } from './openai-adapter';
import { LLM_ADAPTER } from './llm-adapter.token';
import { WidgetActionResolverService } from './widget-action-resolver.service';
import { InteractionEngineService } from './interaction-engine.service';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { CapabilitiesModule } from '../capabilities/capabilities.module';
import { AutomationGatewayModule } from '../automation-gateway/automation-gateway.module';
import { ConnectionsModule } from '../connections/connections.module';

import { orchestratorToolsProvider } from './orchestrator-tools.provider';

@Module({
  imports: [FeatureFlagsModule, CapabilitiesModule, AutomationGatewayModule, ConnectionsModule],
  providers: [
    ContextManagerService,
    ActionExecutorService,
    AgentRuntimeService,
    ConversationHistoryService,
    CompanionChatService,
    WidgetActionResolverService,
    InteractionEngineService,
    // AI_PROVIDER=openai switches every AI feature to OpenAI; anything else keeps Claude.
    {
      provide: LLM_ADAPTER,
      useFactory: () => (process.env.AI_PROVIDER === 'openai' ? new OpenAiAdapter() : new AnthropicAdapter()),
    },
    orchestratorToolsProvider,
  ],
  exports: [
    AgentRuntimeService,
    ActionExecutorService,
    ContextManagerService,
    ConversationHistoryService,
    CompanionChatService,
    WidgetActionResolverService,
    InteractionEngineService,
    LLM_ADAPTER,
  ],
})
export class AiRuntimeModule {}
