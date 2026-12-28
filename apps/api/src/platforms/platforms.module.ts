import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlatformsController } from './platforms.controller';
import { PlatformsService } from './platforms.service';
import { PlatformsScheduler } from './platforms.scheduler';

@Module({
  imports: [NotificationsModule],
  controllers: [PlatformsController],
  providers: [PlatformsService, PlatformsScheduler],
  exports: [PlatformsService],
})
export class PlatformsModule {}
