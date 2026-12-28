import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PlatformsService } from './platforms.service';

// NOTE: every "mine" / fixed route is declared before the ":id" routes so
// Nest never reads "mine" or "moderating" as a platform id.
@UseGuards(JwtAuthGuard)
@Controller('platforms')
export class PlatformsController {
  constructor(private readonly platforms: PlatformsService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  create(@Request() req: any, @Body() body: any) {
    return this.platforms.create(req.user.userId, body ?? {});
  }

  @Get('mine')
  mine(@Request() req: any) {
    return this.platforms.getMine(req.user.userId);
  }

  @Patch('mine')
  update(@Request() req: any, @Body() body: any) {
    return this.platforms.updateMine(req.user.userId, body ?? {});
  }

  @Delete('mine')
  remove(@Request() req: any) {
    return this.platforms.deleteMine(req.user.userId);
  }

  @Put('mine/plan')
  plan(@Request() req: any, @Body() body: { plan: unknown; repeatWeekly?: boolean; platformId?: string }) {
    return this.platforms.setPlan(req.user.userId, body?.plan, body?.repeatWeekly, body?.platformId);
  }

  @Post('mine/skip-tonight')
  skip(@Request() req: any, @Body() body: { skip?: boolean }) {
    return this.platforms.skipTonight(req.user.userId, body?.skip !== false);
  }

  @Get('mine/lives')
  lives(@Request() req: any) {
    return this.platforms.pastLives(req.user.userId);
  }

  @Post('mine/lives/:roomId/hide')
  hide(@Request() req: any, @Param('roomId') roomId: string, @Body() body: { hidden?: boolean }) {
    return this.platforms.hideLive(req.user.userId, roomId, body?.hidden !== false);
  }

  @Get('mine/team')
  team(@Request() req: any) {
    return this.platforms.team(req.user.userId);
  }

  @Post('mine/team')
  addMember(@Request() req: any, @Body() body: { username: string }) {
    return this.platforms.addByUsername(req.user.userId, body?.username ?? '');
  }

  @Post('mine/team/:userId/respond')
  respond(@Request() req: any, @Param('userId') userId: string, @Body() body: { accept?: boolean }) {
    return this.platforms.respondToRequest(req.user.userId, userId, !!body?.accept);
  }

  @Patch('mine/team/:userId')
  perms(@Request() req: any, @Param('userId') userId: string, @Body() body: any) {
    return this.platforms.setPerms(req.user.userId, userId, body ?? {});
  }

  @Delete('mine/team/:userId')
  removeMember(@Request() req: any, @Param('userId') userId: string) {
    return this.platforms.removeMember(req.user.userId, userId);
  }

  @Get('moderating')
  moderating(@Request() req: any) {
    return this.platforms.moderating(req.user.userId);
  }

  // ── by id ──
  @Get(':id')
  page(@Request() req: any, @Param('id') id: string) {
    return this.platforms.publicPage(req.user.userId, id);
  }

  @Post(':id/follow')
  follow(@Request() req: any, @Param('id') id: string, @Body() body: { follow?: boolean }) {
    return this.platforms.follow(req.user.userId, id, body?.follow !== false);
  }

  @Post(':id/remind')
  remind(@Request() req: any, @Param('id') id: string, @Body() body: { remind?: boolean }) {
    return this.platforms.remind(req.user.userId, id, body?.remind !== false);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(':id/team/request')
  requestToHelp(@Request() req: any, @Param('id') id: string) {
    return this.platforms.requestToHelp(req.user.userId, id);
  }
}
