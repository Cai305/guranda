import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PlatformsService } from './platforms.service';

// Every minute: followers who asked for a reminder are told 15 minutes before
// a planned live. Plans start on :00 / :30, so this only fires on the :15 and
// :45 marks.
@Injectable()
export class PlatformsScheduler {
  private readonly logger = new Logger(PlatformsScheduler.name);

  constructor(private readonly platforms: PlatformsService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async remind() {
    try {
      const sent = await this.platforms.sendDueReminders();
      if (sent) this.logger.log(`Sent ${sent} platform reminder(s)`);
    } catch (err) {
      this.logger.warn(`Platform reminders failed: ${(err as Error).message}`);
    }
  }
}
