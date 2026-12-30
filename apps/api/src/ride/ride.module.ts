import { Module } from '@nestjs/common';
import { RideController } from './ride.controller';
import { RideService } from './ride.service';
import { RideGateway } from './ride.gateway';
import { RideAiToolsProvider } from './ride-ai-tools.provider';
import { WalletsModule } from '../wallets/wallets.module';
import { RideSocialService } from './ride-social.service';
import { ChatModule } from '../chat/chat.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BlocksModule } from '../blocks/blocks.module';

@Module({
  imports: [WalletsModule, ChatModule, NotificationsModule, BlocksModule],
  controllers: [RideController],
  providers: [RideService, RideGateway, RideSocialService, RideAiToolsProvider],
  exports: [RideService],
})
export class RideModule {}
