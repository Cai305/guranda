import { Module } from '@nestjs/common';
import { LudoService } from './ludo.service';
import { LudoGateway } from './ludo.gateway';
import { LudoController } from './ludo.controller';
import { LudoAiToolsProvider } from './ludo-ai-tools.provider';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [NotificationsModule],
  controllers: [LudoController],
  providers: [LudoService, LudoGateway, LudoAiToolsProvider],
})
export class LudoModule {}
