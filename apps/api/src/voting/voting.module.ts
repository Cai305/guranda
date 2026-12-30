import { Module } from '@nestjs/common';
import { VotingController } from './voting.controller';
import { VotingService } from './voting.service';
import { TallyService } from './tally.service';
import { PollService } from './poll.service';
import { BallotService } from './ballot.service';
import { BallotAiToolsProvider } from './ballot-ai-tools.provider';
import { XrplService } from '../finance/xrpl.service';
import { VerificationModule } from '../verification/verification.module';
import { ChatModule } from '../chat/chat.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [VerificationModule, ChatModule, NotificationsModule],
  controllers: [VotingController],
  providers: [VotingService, TallyService, PollService, BallotService, BallotAiToolsProvider, XrplService],
  exports: [VotingService],
})
export class VotingModule {}
