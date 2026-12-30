import { Module } from '@nestjs/common';
import { ChatGateway } from './chat.gateway';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { SelfDestructService } from './self-destruct.service';
import { ChatPrivacyService } from './chat-privacy.service';
import { ChatPrivacyController } from './chat-privacy.controller';
import { ChatAiToolsProvider } from './chat-ai-tools.provider';
import { CallService } from '../calls/call.service';
import { CallsController } from '../calls/calls.controller';
import { ChatAiService } from './chat-ai.service';
import { AiRuntimeModule } from '../ai-runtime/ai-runtime.module';
import { UsersModule } from '../users/users.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BlocksModule } from '../blocks/blocks.module';
import { AchievementsModule } from '../achievements/achievements.module';

@Module({
  imports: [UsersModule, NotificationsModule, BlocksModule, AchievementsModule, AiRuntimeModule],
  controllers: [ChatController, ChatPrivacyController, CallsController],
  providers: [
    ChatGateway,
    ChatService,
    ChatPrivacyService,
    SelfDestructService,
    ChatAiService,
    ChatAiToolsProvider,
    CallService,
  ],
  exports: [ChatGateway, ChatService],
})
export class ChatModule {}
