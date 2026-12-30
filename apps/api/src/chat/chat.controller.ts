import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  Headers,
  Request,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { ChatService } from './chat.service';
import { ChatPrivacyService } from './chat-privacy.service';
import { SelfDestructService } from './self-destruct.service';
import { ChatGateway } from './chat.gateway';
import { JwtAuthGuard } from '../auth/auth.guard';

@Controller('chats')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly chatGateway: ChatGateway,
    private readonly privacy: ChatPrivacyService,
    private readonly selfDestruct: SelfDestructService,
  ) {}

  @Get()
  async getUserChats(@Request() req: any) {
    const userId = req.user.userId;
    if (!userId) throw new BadRequestException('Missing user id');
    return this.chatService.getUserChats(userId);
  }

  // Registered before ':id/messages' — 'public' would otherwise be parsed as
  // a chat id by that route.
  @Get('public')
  async getPublicChannels() {
    return this.chatService.getPublicChannels();
  }

  @Get(':id/messages')
  async getChatMessages(
    @Param('id') chatId: string,
    @Request() req: any,
    @Headers('x-chat-unlock') unlock?: string,
  ) {
    const userId = req.user.userId;
    await this.privacy.assertUnlocked(userId, chatId, unlock);
    const messages = await this.chatService.getMessages(chatId, userId);
    // Fire-and-forget — lets the OTHER participant's open thread flip their
    // sent messages to "seen" live, instead of only on that thread's next
    // fetch. Never blocks the response on it.
    this.chatGateway.notifyRead(chatId, userId);
    return messages;
  }

  @Get(':id/read-state')
  async getReadState(@Param('id') chatId: string, @Request() req: any) {
    return this.chatService.getReadState(chatId, req.user.userId);
  }

  @Get(':id/messages/search')
  async searchMessages(
    @Param('id') chatId: string,
    @Request() req: any,
    @Query('q') q: string,
    @Headers('x-chat-unlock') unlock?: string,
  ) {
    await this.privacy.assertUnlocked(req.user.userId, chatId, unlock);
    return this.chatService.searchMessages(chatId, req.user.userId, q || '');
  }

  @Get(':id/pinned')
  async getPinnedMessages(
    @Param('id') chatId: string,
    @Request() req: any,
    @Headers('x-chat-unlock') unlock?: string,
  ) {
    await this.privacy.assertUnlocked(req.user.userId, chatId, unlock);
    return this.chatService.getPinnedMessages(chatId, req.user.userId);
  }

  // Pass mutedUntil: null to unmute. An ISO date string mutes until then —
  // the mobile client's "Mute forever" preset just sends a far-future date.
  @Patch(':id/mute')
  async setMuted(
    @Param('id') chatId: string,
    @Request() req: any,
    @Body('mutedUntil') mutedUntil: string | null,
  ) {
    return this.chatService.setMuted(
      chatId,
      req.user.userId,
      mutedUntil ? new Date(mutedUntil) : null,
    );
  }

  @Patch(':id/pin')
  async setPinned(@Param('id') chatId: string, @Request() req: any, @Body('pinned') pinned: boolean) {
    return this.chatService.setPinned(chatId, req.user.userId, pinned === true);
  }

  @Post(':id/read')
  async markRead(@Param('id') chatId: string, @Request() req: any) {
    const result = await this.chatService.markRead(chatId, req.user.userId);
    this.chatGateway.notifyRead(chatId, req.user.userId);
    return result;
  }

  @Post(':id/unread')
  async markUnread(@Param('id') chatId: string, @Request() req: any) {
    return this.chatService.markUnread(chatId, req.user.userId);
  }

  @Get(':id/screenshot')
  async getScreenshotMessages(
    @Param('id') chatId: string,
    @Request() req: any,
    @Headers('x-chat-unlock') unlock?: string,
  ) {
    await this.privacy.assertUnlocked(req.user.userId, chatId, unlock);
    const messages = await this.chatService.getScreenshotMessages(chatId, req.user.userId);
    this.chatGateway.notifyRead(chatId, req.user.userId);
    return messages;
  }

  /** Opens a view-limited message, spending one of the caller's views. */
  @Post('messages/:messageId/view')
  async openMessage(
    @Param('messageId') messageId: string,
    @Request() req: any,
    @Headers('x-chat-unlock') unlock?: string,
  ) {
    const userId = req.user.userId;
    const opened = await this.selfDestruct.view(userId, messageId, (chatId) =>
      this.privacy.assertUnlocked(userId, chatId, unlock),
    );
    this.chatGateway.emitToChat(opened.chatId, 'message_opened', {
      id: messageId,
      chatId: opened.chatId,
      userId,
      viewsUsed: opened.viewsUsed,
      destroyed: opened.destroyed,
    });
    return opened;
  }

  // Sets the default wallpaper applied to every chat this user has —
  // "for everyone". Pass wallpaperUrl: null to clear it back to the app
  // default.
  @Patch('wallpaper')
  async setGlobalWallpaper(
    @Request() req: any,
    @Body('wallpaperUrl') wallpaperUrl: string | null,
  ) {
    return this.chatService.setGlobalWallpaper(req.user.userId, wallpaperUrl ?? null);
  }

  // Resolved wallpaper for one chat — this chat's own override if set,
  // otherwise the caller's global default.
  @Get(':id/wallpaper')
  async getChatWallpaper(@Param('id') chatId: string, @Request() req: any) {
    return this.chatService.getWallpaper(chatId, req.user.userId);
  }

  // Sets a wallpaper for just this one chat — "for an individual" — this
  // member's row only, doesn't touch the other participant's wallpaper or
  // this user's global default. Pass wallpaperUrl: null to clear the
  // override and fall back to the global default again.
  @Patch(':id/wallpaper')
  async setChatWallpaper(
    @Param('id') chatId: string,
    @Request() req: any,
    @Body('wallpaperUrl') wallpaperUrl: string | null,
  ) {
    return this.chatService.setChatWallpaper(chatId, req.user.userId, wallpaperUrl ?? null);
  }

  @Post('direct')
  async createDirectChat(
    @Request() req: any,
    @Body('targetUserId') targetUserId: string,
  ) {
    const userId = req.user.userId;
    if (!userId || !targetUserId) {
      throw new BadRequestException('Missing userId or targetUserId');
    }
    const chat = await this.chatService.createDirectChat(userId, targetUserId);
    // Both sides need to be in the room immediately, not just whoever opens
    // ChatRoom first — otherwise the other party misses realtime delivery
    // for this chat until their next reconnect.
    await this.chatGateway.joinUserSockets(userId, chat.id);
    await this.chatGateway.joinUserSockets(targetUserId, chat.id);
    return chat;
  }

  @Post('group')
  async createGroupChat(
    @Request() req: any,
    @Body() body: { name: string; memberUserIds: string[] },
  ) {
    const userId = req.user.userId;
    const chat = await this.chatService.createGroupChat(
      userId,
      body.name,
      body.memberUserIds || [],
    );
    for (const member of chat.members)
      await this.chatGateway.joinUserSockets(member.userId, chat.id);
    return chat;
  }

  // ── Relationship-partner shared chats ──────────────────────────────────
  // Explicit per-chat opt-in — the owner shares one of their own direct
  // chats with their active relationship partner, who then reads/replies
  // appearing as the owner. The chat's other participant is never told.

  @Post(':id/share')
  async shareChat(
    @Param('id') chatId: string,
    @Request() req: any,
    @Body()
    body: {
      delegateId: string;
      canRead?: boolean;
      canWrite?: boolean;
      canUpdateMessages?: boolean;
      canDeleteMessages?: boolean;
    },
    @Headers('x-chat-unlock') unlock?: string,
  ) {
    const ownerId = req.user.userId;
    // Sharing hands the conversation to another account.
    await this.privacy.assertUnlocked(ownerId, chatId, unlock);
    if (!body?.delegateId) throw new BadRequestException('Missing delegateId');
    const share = await this.chatService.shareChat(ownerId, chatId, body.delegateId, {
      canRead: body.canRead,
      canWrite: body.canWrite,
      canUpdateMessages: body.canUpdateMessages,
      canDeleteMessages: body.canDeleteMessages,
    });
    // The delegate needs to be in this chat's room immediately, not just on
    // their next reconnect — same reasoning as createDirectChat above.
    await this.chatGateway.joinUserSockets(body.delegateId, chatId);
    return share;
  }

  @Post(':id/unshare')
  async unshareChat(
    @Param('id') chatId: string,
    @Request() req: any,
    @Body('delegateId') delegateId: string,
  ) {
    const ownerId = req.user.userId;
    if (!delegateId) throw new BadRequestException('Missing delegateId');
    const result = await this.chatService.unshareChat(ownerId, chatId, delegateId);
    // Stop live delivery now, not at their next reconnect.
    if (!(await this.chatService.isMember(chatId, delegateId))) {
      this.chatGateway.leaveUserSockets(delegateId, chatId);
    }
    return result;
  }

  @Get(':id/shares')
  async getChatShares(@Param('id') chatId: string, @Request() req: any) {
    return this.chatService.getChatShares(chatId, req.user.userId);
  }
}
