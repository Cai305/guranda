import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ChessService } from './chess.service';
import { JwtAuthGuard } from '../auth/auth.guard';

@Controller('chess')
@UseGuards(JwtAuthGuard)
export class ChessController {
  constructor(private readonly chessService: ChessService) {}

  // Fixed routes first so ':id' doesn't swallow them.
  @Get('ratings/me')
  myRatings(@Req() req: any) {
    return this.chessService.getRatings(req.user.userId);
  }

  @Get('ratings/user/:userId')
  userRatings(@Param('userId') userId: string) {
    return this.chessService.getRatings(userId);
  }

  @Get('leaderboard')
  leaderboard(@Query('category') category = 'blitz', @Query('take') take?: string) {
    return this.chessService.leaderboard(category, take ? Number(take) : 50);
  }

  @Get('active')
  active(@Req() req: any) {
    return this.chessService.activeGames(req.user.userId);
  }

  @Get('history')
  history(
    @Req() req: any,
    @Query('userId') userId?: string,
    @Query('take') take?: string,
    @Query('before') before?: string,
  ) {
    return this.chessService.history(
      userId || req.user.userId,
      take ? Number(take) : 30,
      before,
    );
  }

  @Post('challenge')
  challenge(
    @Req() req: any,
    @Body()
    body: {
      opponentId: string;
      timeControl?: number;
      increment?: number;
      rated?: boolean;
      color?: 'white' | 'black' | 'random';
    },
  ) {
    return this.chessService.challenge(
      req.user.userId,
      body.opponentId,
      Math.max(0, Number(body.timeControl) || 0),
      Math.max(0, Number(body.increment) || 0),
      !!body.rated,
      body.color ?? 'random',
    );
  }

  @Get(':id')
  async getGame(@Param('id') id: string) {
    const game = await this.chessService.getGame(id);
    if (!game) throw new NotFoundException('Game not found');
    return game;
  }
}
