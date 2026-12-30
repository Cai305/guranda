import { Module } from '@nestjs/common';
import { RelationshipsController } from './relationships.controller';
import { RelationshipsService } from './relationships.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AchievementsModule } from '../achievements/achievements.module';
import { ChatModule } from '../chat/chat.module';
import { BlocksModule } from '../blocks/blocks.module';

@Module({
  imports: [NotificationsModule, AchievementsModule, ChatModule, BlocksModule],
  controllers: [RelationshipsController],
  providers: [RelationshipsService],
  exports: [RelationshipsService],
})
export class RelationshipsModule {}
