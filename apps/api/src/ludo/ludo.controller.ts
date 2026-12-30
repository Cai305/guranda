import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { LudoService } from './ludo.service';
import { JwtAuthGuard } from '../auth/auth.guard';

@Controller('ludo')
@UseGuards(JwtAuthGuard)
export class LudoController {
  constructor(private readonly ludo: LudoService) {}

  @Get('me')
  me(@Request() req: any) {
    return this.ludo.getProfile(req.user.userId);
  }

  @Get('active')
  active(@Request() req: any) {
    return this.ludo.activeFor(req.user.userId);
  }

  @Get('leaderboard')
  leaderboard(@Request() req: any) {
    return this.ludo.leaderboard(req.user.userId);
  }

  @Post('daily')
  daily(@Request() req: any) {
    return this.ludo.claimDaily(req.user.userId);
  }

  @Post('skins/:id')
  skin(@Request() req: any, @Param('id') id: string) {
    return this.ludo.useSkin(req.user.userId, id);
  }

  @Post(':id/invite')
  invite(@Request() req: any, @Param('id') id: string, @Body() body: { userId: string }) {
    return this.ludo.invite(id, req.user.userId, String(body?.userId || ''));
  }

  @Get(':id')
  getGame(@Param('id') id: string) {
    return this.ludo.getGame(id);
  }
}
