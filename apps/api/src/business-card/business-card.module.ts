import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BusinessCardController } from './business-card.controller';
import { BusinessCardService } from './business-card.service';

@Module({
  imports: [AuthModule],
  controllers: [BusinessCardController],
  providers: [BusinessCardService],
})
export class BusinessCardModule {}
