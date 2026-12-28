import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/auth.guard';
import { SeriesService } from './series.service';

const split = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

// Fixed routes first so Nest never reads "mine" or "lookup" as a series id.
@UseGuards(JwtAuthGuard)
@Controller('series')
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  create(@Request() req: any, @Body() body: any) {
    return this.series.create(req.user.userId, body ?? {});
  }

  @Get('mine')
  mine(@Request() req: any) {
    return this.series.mine(req.user.userId);
  }

  @Get('following')
  following(@Request() req: any) {
    return this.series.following(req.user.userId);
  }

  @Get('discover')
  discover(@Request() req: any, @Query('take') take?: string) {
    return this.series.discover(req.user.userId, take ? Number(take) : undefined);
  }

  @Get('picker')
  picker(@Request() req: any) {
    return this.series.picker(req.user.userId);
  }

  @Get('lookup')
  lookup(@Request() req: any, @Query('videoIds') videoIds?: string, @Query('postIds') postIds?: string) {
    return this.series.lookup(req.user.userId, split(videoIds), split(postIds));
  }

  @Get('user/:userId')
  byUser(@Request() req: any, @Param('userId') userId: string) {
    return this.series.byUser(req.user.userId, userId);
  }

  @Get(':id')
  get(@Request() req: any, @Param('id') id: string) {
    return this.series.get(req.user.userId, id);
  }

  @Patch(':id')
  update(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.series.update(req.user.userId, id, body ?? {});
  }

  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.series.remove(req.user.userId, id);
  }

  @Post(':id/items')
  addItems(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.series.addItems(req.user.userId, id, body ?? {});
  }

  @Put(':id/order')
  reorder(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.series.reorder(req.user.userId, id, body ?? {});
  }

  @Delete(':id/items/:itemId')
  removeItem(@Request() req: any, @Param('id') id: string, @Param('itemId') itemId: string) {
    return this.series.removeItem(req.user.userId, id, itemId);
  }

  @Post(':id/follow')
  follow(@Request() req: any, @Param('id') id: string) {
    return this.series.follow(req.user.userId, id);
  }

  @Delete(':id/follow')
  unfollow(@Request() req: any, @Param('id') id: string) {
    return this.series.unfollow(req.user.userId, id);
  }
}
