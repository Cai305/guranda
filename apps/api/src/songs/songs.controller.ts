import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { SongsService } from './songs.service';
import { CreateSongDto } from './dto/create-song.dto';

@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
@Controller('songs')
@UseGuards(JwtAuthGuard)
export class SongsController {
  constructor(private readonly songsService: SongsService) {}

  @Post()
  async upload(@Request() req: any, @Body() body: CreateSongDto) {
    return this.songsService.uploadSong(req.user.userId, body);
  }

  @Get()
  async list(
    @Request() req: any,
    @Query('mine') mine?: string,
    @Query('saved') saved?: string,
    @Query('sort') sort?: string,
    @Query('query') query?: string,
  ) {
    return this.songsService.listSongs(req.user.userId, {
      mine: mine === 'true',
      saved: saved === 'true',
      trending: sort === 'trending',
      query,
    });
  }

  @Get(':id')
  async get(@Request() req: any, @Param('id') id: string) {
    return this.songsService.getSong(req.user.userId, id);
  }

  @Post(':id/save')
  async save(@Request() req: any, @Param('id') id: string) {
    return this.songsService.setSaved(req.user.userId, id, true);
  }

  @Delete(':id/save')
  async unsave(@Request() req: any, @Param('id') id: string) {
    return this.songsService.setSaved(req.user.userId, id, false);
  }

  @Delete(':id')
  async remove(@Request() req: any, @Param('id') id: string) {
    return this.songsService.deleteSong(req.user.userId, id);
  }
}
