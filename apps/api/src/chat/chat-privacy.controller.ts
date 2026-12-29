import { Body, Controller, Delete, Get, Headers, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { ChatPrivacyService, chatIsLocked } from './chat-privacy.service';
import type { ChatPrivacyMode } from './chat-privacy.service';
import { ChatService } from './chat.service';
import { ChatGateway } from './chat.gateway';

@Controller('chat-privacy')
@UseGuards(JwtAuthGuard)
export class ChatPrivacyController {
  constructor(
    private readonly privacy: ChatPrivacyService,
    private readonly chats: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  @Get()
  summary(@Request() req: any) {
    return this.privacy.summary(req.user.userId);
  }

  @Post('pin')
  setPin(@Request() req: any, @Body() body: { pin: string; currentPin?: string; password?: string }) {
    return this.privacy.setPin(req.user.userId, body ?? ({} as any));
  }

  @Post('unlock')
  unlock(@Request() req: any, @Body('pin') pin: string) {
    return this.privacy.unlock(req.user.userId, pin);
  }

  /** The locked and hidden chats themselves, only after the PIN. */
  @Get('chats')
  async protectedChats(@Request() req: any, @Headers('x-chat-unlock') token: string) {
    if (!(await this.privacy.tokenIsValid(req.user.userId, token))) throw chatIsLocked();
    return this.chats.getProtectedChats(req.user.userId);
  }

  @Put('chats/:chatId')
  async protect(@Request() req: any, @Param('chatId') chatId: string, @Body('mode') mode: ChatPrivacyMode) {
    const result = await this.privacy.protect(req.user.userId, chatId, mode);
    // Stop live delivery to this user's open connections.
    this.gateway.leaveUserSockets(req.user.userId, chatId);
    return result;
  }

  @Delete('chats/:chatId')
  async unprotect(
    @Request() req: any,
    @Param('chatId') chatId: string,
    @Headers('x-chat-unlock') token: string,
  ) {
    const result = await this.privacy.unprotect(req.user.userId, chatId, token);
    await this.gateway.joinUserSockets(req.user.userId, chatId);
    return result;
  }
}
