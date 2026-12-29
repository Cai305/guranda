import { Module } from '@nestjs/common';
import { LiveService } from './live.service';
import { LiveController } from './live.controller';
import { LiveGateway } from './live.gateway';
import { ShoppingModule } from '../shopping/shopping.module';
import { EatModule } from '../eat/eat.module';
import { ChatModule } from '../chat/chat.module';
import { RankingModule } from '../ranking/ranking.module';
import { LiveAiToolsProvider } from './live-ai-tools.provider';
import { LivePromptsService } from './live-prompts.service';
import { LiveAiService } from './live-ai.service';
import { AiRuntimeModule } from '../ai-runtime/ai-runtime.module';
import { ChessModule } from '../chess/chess.module';
import { FriendsModule } from '../friends/friends.module';
import { ProfileModule } from '../profile/profile.module';
import { RideModule } from '../ride/ride.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AchievementsModule } from '../achievements/achievements.module';

@Module({
  imports: [ShoppingModule, EatModule, ChatModule, RankingModule, ChessModule, FriendsModule, ProfileModule, RideModule, NotificationsModule, AchievementsModule, AiRuntimeModule],
  controllers: [LiveController],
  providers: [LiveService, LiveGateway, LiveAiToolsProvider, LivePromptsService, LiveAiService],
  exports: [LiveGateway, LiveService],
})
export class LiveModule {}
