import { Module } from '@nestjs/common';
import { AutomationGatewayModule } from '../automation-gateway/automation-gateway.module';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';

@Module({
  imports: [AutomationGatewayModule],
  controllers: [ConnectionsController],
  providers: [ConnectionsService],
  exports: [ConnectionsService],
})
export class ConnectionsModule {}
