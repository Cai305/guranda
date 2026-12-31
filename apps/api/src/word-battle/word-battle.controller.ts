import {
  Controller,
  Get,
  Param,
  Request,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { WordBattleService } from './word-battle.service';

@Controller('word-battle')
@UseGuards(JwtAuthGuard)
export class WordBattleController {
  constructor(private readonly wordBattleService: WordBattleService) {}

  @Get(':id')
  async getGame(@Request() req: any, @Param('id') id: string) {
    const game = await this.wordBattleService.getGame(id);
    if (!game) throw new NotFoundException('Game not found');
    const seatIndex = this.wordBattleService.seatOf(game, req.user.userId);
    if (seatIndex === null)
      throw new NotFoundException('You are not a player in this game');
    return this.wordBattleService.sanitizeGameForSeat(game, seatIndex);
  }


}
