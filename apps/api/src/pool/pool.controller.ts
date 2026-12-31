import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Request,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PoolService } from './pool.service';

// 8-Ball Pool. Stakes against the computer are play coins, never Rand.

@Controller('pool')
@UseGuards(JwtAuthGuard)
export class PoolController {
  constructor(private readonly poolService: PoolService) {}

  @Get(':id')
  async getGame(@Request() req: any, @Param('id') id: string) {
    const game = await this.poolService.getGame(id);
    if (!game) throw new NotFoundException('Game not found');
    if (this.poolService.seatOf(game, req.user.userId) === null) {
      throw new NotFoundException('You are not a player in this game');
    }
    return game;
  }

  @Post('ai-match')
  startAIMatch(@Request() req: any, @Body() body: { wager: number }) {
    return this.poolService.startAIMatch(req.user.userId, req.user.username ?? 'Player', body.wager);
  }

  @Post('ai-match/:id/result')
  finishAIMatch(@Request() req: any, @Param('id') id: string, @Body() body: { won: boolean }) {
    return this.poolService.finishAIMatch(req.user.userId, id, body.won === true);
  }
}
