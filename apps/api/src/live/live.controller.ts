import {
  BadRequestException,
  Body,
  ForbiddenException,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Patch,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { LiveService } from './live.service';
import { LiveGateway } from './live.gateway';
import { LivePromptsService } from './live-prompts.service';
import { JwtAuthGuard } from '../auth/auth.guard';

@Controller('live')
export class LiveController {
  constructor(
    private readonly liveService: LiveService,
    private readonly liveGateway: LiveGateway,
    private readonly prompts: LivePromptsService,
  ) {}

  // Public, unauthenticated feed — viewerId only tweaks personalization
  // (e.g. proximity ordering) for this one read, never gates access or
  // attributes a write. Spoofing it just changes what a public list looks
  // like to the spoofer, not a real identity boundary — safe to exempt from
  // the client-header-identity lint rule that governs everywhere else.
  // eslint-disable-next-line no-restricted-syntax
  @Get('rooms')
  async listRooms(@Headers('x-user-id') viewerId?: string) {
    return this.liveService.listLive(viewerId);
  }

  @Get('rooms/:id/state')
  async getRoomState(@Param('id') id: string) {
    return this.liveService.getRoomState(id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms')
  async goLive(
    @Request() req: any,
    @Body()
    body: {
      title: string;
      categoryId: string;
      conversationTopic?: string;
      liveType?: string;
      platformId?: string;
    },
  ) {
    return this.liveService.goLive(
      req.user.userId,
      req.user.username,
      body.title,
      body.categoryId,
      body.conversationTopic,
      { liveType: body.liveType, platformId: body.platformId },
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/join')
  async joinRoom(@Request() req: any, @Param('id') id: string) {
    return this.liveService.join(id, req.user.userId, req.user.username);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/end')
  async endRoom(@Request() req: any, @Param('id') id: string) {
    const { roomName } = await this.liveService.end(id, req.user.userId);
    await this.prompts.closeAllForRoom(id).catch(() => {});
    this.liveGateway.broadcastRoomEnded(roomName);
    return { success: true };
  }

  // ── Live questions (prepared by the host, answered with one tap) ─────────
  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/prompts')
  listPrompts(@Request() req: any, @Param('id') id: string) {
    return this.prompts.list(req.user.userId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/prompts')
  createPrompt(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.prompts.create(req.user.userId, id, body ?? {});
  }

  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/prompts/active')
  activePrompt(@Request() req: any, @Param('id') id: string) {
    return this.prompts.activeFor(req.user.userId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('prompts/:promptId')
  updatePrompt(@Request() req: any, @Param('promptId') promptId: string, @Body() body: any) {
    return this.prompts.update(req.user.userId, promptId, body ?? {});
  }

  @UseGuards(JwtAuthGuard)
  @Delete('prompts/:promptId')
  deletePrompt(@Request() req: any, @Param('promptId') promptId: string) {
    return this.prompts.remove(req.user.userId, promptId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('prompts/:promptId/open')
  openPrompt(@Request() req: any, @Param('promptId') promptId: string) {
    return this.prompts.open(req.user.userId, promptId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('prompts/:promptId/close')
  closePrompt(@Request() req: any, @Param('promptId') promptId: string) {
    return this.prompts.close(req.user.userId, promptId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('prompts/:promptId/view')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  viewPrompt(@Request() req: any, @Param('promptId') promptId: string) {
    return this.prompts.markViewed(req.user.userId, promptId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('prompts/:promptId/respond')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  respondPrompt(@Request() req: any, @Param('promptId') promptId: string, @Body() body: { choices?: number[] }) {
    return this.prompts.respond(req.user.userId, promptId, body?.choices);
  }

  // ── Conversation Live ────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Patch('rooms/:id/topic')
  async updateTopic(
    @Request() req: any,
    @Param('id') id: string,
    @Body('topic') topic: string,
  ) {
    const room = await this.liveService.updateTopic(req.user.userId, id, topic);
    this.liveGateway.broadcastToRoom(room.roomName, 'live_topic_update', {
      topic: room.conversationTopic,
    });
    return room;
  }

  // ── Live Shopping ────────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/pin-product')
  async pinProduct(
    @Request() req: any,
    @Param('id') id: string,
    @Body('productId') productId: string,
  ) {
    const room = await this.liveService.pinShoppingProduct(
      req.user.userId,
      id,
      productId,
    );
    this.liveGateway.broadcastToRoom(room.roomName, 'live_pinned_product', {
      productId,
    });
    return room;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/buy-pinned')
  async buyPinned(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { quantity?: number; shippingAddress: string },
  ) {
    return this.liveService.buyPinnedProduct(req.user.userId, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/showcase')
  async saveShowcase(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { productIds: string[]; style: 'SPOTLIGHT' | 'SHELF' },
  ) {
    const state = await this.liveService.saveShowcase(req.user.userId, id, body);
    this.liveGateway.broadcastToRoom(state.roomName, 'live_showcase_update', {
      showcaseProducts: state.showcaseProducts,
      shopStyle: state.shopStyle,
      spotlightIndex: state.spotlightIndex,
    });
    return state;
  }

  @UseGuards(JwtAuthGuard)
  @Patch('rooms/:id/showcase/spotlight')
  async setShowcaseSpotlight(
    @Request() req: any,
    @Param('id') id: string,
    @Body('index') index: number,
  ) {
    const room = await this.liveService.setShowcaseSpotlight(
      req.user.userId,
      id,
      index,
    );
    this.liveGateway.broadcastToRoom(room.roomName, 'live_showcase_update', {
      spotlightIndex: room.spotlightIndex,
    });
    return room;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/showcase/buy')
  async buyShowcaseProduct(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: { productId: string; quantity?: number; shippingAddress: string },
  ) {
    return this.liveService.buyShowcaseProduct(req.user.userId, id, body);
  }

  // ── Food Live ────────────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/pin-food')
  async pinFood(
    @Request() req: any,
    @Param('id') id: string,
    @Body('productId') productId: string,
  ) {
    const room = await this.liveService.pinEatProduct(
      req.user.userId,
      id,
      productId,
    );
    this.liveGateway.broadcastToRoom(room.roomName, 'live_pinned_food', {
      productId,
    });
    return room;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/order-pinned')
  async orderPinned(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { quantity?: number; deliveryAddress: string },
  ) {
    return this.liveService.orderPinnedFood(req.user.userId, id, body);
  }

  // ── Gaming Live ──────────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/link-game')
  async linkGame(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { gameType: string; gameId: string },
  ) {
    const room = await this.liveService.linkGame(req.user.userId, id, body);
    this.liveGateway.broadcastToRoom(room.roomName, 'live_linked_game', {
      gameType: room.linkedGameType,
      gameId: room.linkedGameId,
    });
    return room;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/chess/start')
  async startChessMatch(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      mode: 'HOST_PLAYS' | 'HOST_MANAGES';
      opponentId?: string;
      whiteId?: string;
      blackId?: string;
    },
  ) {
    const room = await this.liveService.startChessMatch(
      req.user.userId,
      id,
      body,
    );
    this.liveGateway.broadcastToRoom(room.roomName, 'live_linked_game', {
      gameType: room.linkedGameType,
      gameId: room.linkedGameId,
      gameMode: room.gameMode,
    });
    return room;
  }

  // ── Business Live ────────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/connect')
  async connect(@Request() req: any, @Param('id') id: string) {
    return this.liveService.connectWithHost(req.user.userId, id);
  }

  // ── Education Live: quizzes ──────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/quiz')
  async launchQuiz(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      question: string;
      options: string[];
      correctIndex: number;
      prizePool?: number;
    },
  ) {
    const quiz = await this.liveService.launchQuiz(req.user.userId, id, body);
    this.liveGateway.broadcastToRoom(quiz.room.roomName, 'live_quiz_update', {
      quiz,
    });
    return quiz;
  }

  @UseGuards(JwtAuthGuard)
  @Post('quiz/:quizId/answer')
  async answerQuiz(
    @Request() req: any,
    @Param('quizId') quizId: string,
    @Body('optionIndex') optionIndex: number,
  ) {
    return this.liveService.answerQuiz(req.user.userId, quizId, optionIndex);
  }

  @UseGuards(JwtAuthGuard)
  @Post('quiz/:quizId/resolve')
  async resolveQuiz(@Request() req: any, @Param('quizId') quizId: string) {
    const quiz = await this.liveService.resolveQuiz(req.user.userId, quizId);
    this.liveGateway.broadcastToRoom(quiz.room.roomName, 'live_quiz_update', {
      quiz,
    });
    return quiz;
  }

  // ── Entertainment Live: polls ─────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/poll')
  async launchPoll(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { question: string; options: string[] },
  ) {
    const poll = await this.liveService.launchPoll(req.user.userId, id, body);
    this.liveGateway.broadcastToRoom(poll.room.roomName, 'live_poll_update', {
      poll,
      counts: poll.options.map(() => 0),
      total: 0,
    });
    return poll;
  }

  @UseGuards(JwtAuthGuard)
  @Post('poll/:pollId/vote')
  async votePoll(
    @Request() req: any,
    @Param('pollId') pollId: string,
    @Body('optionIndex') optionIndex: number,
  ) {
    const result = await this.liveService.votePoll(
      req.user.userId,
      pollId,
      optionIndex,
    );
    this.liveGateway.broadcastToRoom(
      result.poll.room.roomName,
      'live_poll_update',
      result,
    );
    return result;
  }

  // ── Sports Live: scoreboard + predictions ─────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Patch('rooms/:id/score')
  async updateScore(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: { teamA?: string; teamB?: string; scoreA?: number; scoreB?: number },
  ) {
    const room = await this.liveService.updateScoreboard(
      req.user.userId,
      id,
      body,
    );
    this.liveGateway.broadcastToRoom(room.roomName, 'live_score_update', {
      teamA: room.scoreTeamA,
      teamB: room.scoreTeamB,
      scoreA: room.scoreA,
      scoreB: room.scoreB,
    });
    return room;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/prediction')
  async launchPrediction(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { question: string; optionA: string; optionB: string },
  ) {
    const prediction = await this.liveService.launchPrediction(
      req.user.userId,
      id,
      body,
    );
    this.liveGateway.broadcastToRoom(
      prediction.room.roomName,
      'live_prediction_update',
      { prediction },
    );
    return prediction;
  }

  @UseGuards(JwtAuthGuard)
  @Post('prediction/:predictionId/bet')
  async placeBet(
    @Request() req: any,
    @Param('predictionId') predictionId: string,
    @Body() body: { pick: 'A' | 'B'; amount: number },
  ) {
    return this.liveService.placeBet(req.user.userId, predictionId, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post('prediction/:predictionId/resolve')
  async resolvePrediction(
    @Request() req: any,
    @Param('predictionId') predictionId: string,
    @Body('winningPick') winningPick: 'A' | 'B',
  ) {
    const prediction = await this.liveService.resolvePrediction(
      req.user.userId,
      predictionId,
      winningPick,
    );
    this.liveGateway.broadcastToRoom(
      prediction!.room.roomName,
      'live_prediction_update',
      { prediction },
    );
    return prediction;
  }

  // ── Career Live: job postings ──────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/job')
  async postJob(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { title: string; description?: string; salary?: string },
  ) {
    const job = await this.liveService.postJob(req.user.userId, id, body);
    this.liveGateway.broadcastToRoom(job.room.roomName, 'live_job_posted', {
      job,
    });
    return job;
  }

  @UseGuards(JwtAuthGuard)
  @Post('job/:jobId/apply')
  async applyToJob(
    @Request() req: any,
    @Param('jobId') jobId: string,
    @Body('message') message?: string,
  ) {
    return this.liveService.applyToJob(req.user.userId, jobId, message);
  }

  @UseGuards(JwtAuthGuard)
  @Get('job/:jobId/applicants')
  async getApplicants(@Request() req: any, @Param('jobId') jobId: string) {
    return this.liveService.getJobApplicants(req.user.userId, jobId);
  }

  // ── Social Live: Q&A queue ──────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/question')
  async askQuestion(
    @Request() req: any,
    @Param('id') id: string,
    @Body('text') text: string,
  ) {
    const question = await this.liveService.askQuestion(
      req.user.userId,
      id,
      text,
    );
    this.liveGateway.broadcastToRoom(
      question.room.roomName,
      'live_question_asked',
      { question },
    );
    return question;
  }

  @UseGuards(JwtAuthGuard)
  @Patch('question/:questionId/answered')
  async markAnswered(
    @Request() req: any,
    @Param('questionId') questionId: string,
  ) {
    return this.liveService.markQuestionAnswered(req.user.userId, questionId);
  }

  // ── Dating Live: host-run matchmaking show ────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/dating/apply')
  async applyDating(
    @Request() req: any,
    @Param('id') id: string,
    @Body('bio') bio: string,
  ) {
    return this.liveService.applyDating(req.user.userId, id, bio);
  }

  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/dating/applicants')
  async getDatingApplicants(@Request() req: any, @Param('id') id: string) {
    return this.liveService.getDatingApplicants(req.user.userId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/dating/feature')
  async featureDatingPair(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { applicantAId: string; applicantBId: string },
  ) {
    const state = await this.liveService.featureDatingPair(
      req.user.userId,
      id,
      body,
    );
    this.liveGateway.broadcastToRoom(state.roomName, 'live_dating_update', {
      featuredApplicantA: state.featuredApplicantA,
      featuredApplicantB: state.featuredApplicantB,
    });
    return state;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/dating/pass')
  async passDatingPair(@Request() req: any, @Param('id') id: string) {
    const state = await this.liveService.passDatingPair(req.user.userId, id);
    this.liveGateway.broadcastToRoom(state.roomName, 'live_dating_update', {
      featuredApplicantA: null,
      featuredApplicantB: null,
    });
    return state;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/dating/match')
  async declareDatingMatch(@Request() req: any, @Param('id') id: string) {
    const room = await this.liveService.getRoomState(id);
    const result = await this.liveService.declareDatingMatch(
      req.user.userId,
      id,
    );
    this.liveGateway.broadcastToRoom(room.roomName, 'live_dating_update', {
      matched: true,
      featuredApplicantA: null,
      featuredApplicantB: null,
    });
    return result;
  }

  // ── Ride Live: driver online/offline, wired into the Ride mini-app ──────
  @UseGuards(JwtAuthGuard)
  @Patch('rooms/:id/ride/online')
  async setRideOnline(
    @Request() req: any,
    @Param('id') id: string,
    @Body('isOnline') isOnline: boolean,
  ) {
    const { roomName, ...status } = await this.liveService.setRideOnlineStatus(
      req.user.userId,
      id,
      !!isOnline,
    );
    this.liveGateway.broadcastToRoom(roomName, 'live_ride_status_update', status);
    return status;
  }

  // ── Live moderation ────────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/moderation')
  async getModerationState(@Request() req: any, @Param('id') id: string) {
    return this.liveService.getModerationState(req.user.userId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/moderators')
  async assignModerator(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const mod = await this.liveService.assignModerator(req.user.userId, id, userId);
    return mod;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/moderators/revoke')
  async revokeModerator(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    return this.liveService.revokeModerator(req.user.userId, id, userId);
  }

  /** The host's switch for "@ai" in this live's chat. */
  @UseGuards(JwtAuthGuard)
  @Put('rooms/:id/ai')
  async setAiChat(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { enabled?: unknown },
  ) {
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    const room = await this.liveService.setAiChat(id, req.user.userId, body.enabled);
    this.liveGateway.setAiEnabled(room.roomName, body.enabled);
    return { enabled: body.enabled };
  }

  // ── Watercooler shared state + signals ──────────────────────────────────
  // State (current slide, song, offer, stock...) is written by the host or a
  // moderator and broadcast to everyone in the room.
  @UseGuards(JwtAuthGuard)
  @Put('rooms/:id/wc-state')
  async setWcState(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { patch?: Record<string, unknown> },
  ) {
    const room = await this.liveService.requireStaff(id, req.user.userId);
    const patch = body?.patch;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new BadRequestException('patch must be an object');
    }
    if (JSON.stringify(patch).length > 8000) throw new BadRequestException('That update is too large');
    return this.liveGateway.patchWcState(room.roomName, patch);
  }

  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/wc-state')
  async getWcState(@Request() req: any, @Param('id') id: string) {
    const room = await this.liveService.requireLiveViewer(id, req.user.userId);
    return this.liveGateway.getWcState(room.roomName);
  }

  // A viewer (or moderator) tells the host and moderators something: a song
  // request, a raised hand, "I am lost", "tell the host the sound is low".
  // Delivered only to the staff socket room, so other viewers never see it.
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @Post('rooms/:id/wc-signal')
  async sendWcSignal(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { kind?: string; data?: Record<string, unknown> },
  ) {
    const room = await this.liveService.requireLiveViewer(id, req.user.userId);
    const kind = typeof body?.kind === 'string' ? body.kind.slice(0, 32) : '';
    if (!kind) throw new BadRequestException('kind is required');
    const data = body?.data && typeof body.data === 'object' ? body.data : {};
    if (JSON.stringify(data).length > 2000) throw new BadRequestException('That message is too long');
    const signal = {
      id: randomUUID(),
      kind,
      data,
      from: { userId: req.user.userId, name: req.user.username },
      ts: Date.now(),
    };
    this.liveGateway.sendStaffSignal(room.roomName, signal);
    return { id: signal.id };
  }

  // ── Chat commands (@host / @all / @mods) ───────────────────────────────
  // Authenticated on purpose: socket chat does not verify who is typing, and
  // @all must be host-only.
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('rooms/:id/mention')
  async sendMention(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { command?: string; text?: string },
  ) {
    const command = String(body?.command || '').toLowerCase().replace(/^@/, '');
    const text = String(body?.text || '').trim();
    if (!text) throw new BadRequestException('Write something after the command');
    if (text.length > 300) throw new BadRequestException('That message is too long');
    const who = await this.liveService.authorizeMention(req.user.userId, id, command);
    if (this.liveGateway.isMuted(who.roomName, req.user.userId)) {
      throw new ForbiddenException('You are muted in this live');
    }
    return this.liveGateway.emitMention(who.roomName, {
      senderId: req.user.userId,
      senderName: who.senderName,
      text,
      command,
      role: who.role,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/mention-rules')
  async getMentionRules(@Param('id') id: string) {
    return this.liveService.getMentionRules(id);
  }

  @UseGuards(JwtAuthGuard)
  @Put('rooms/:id/mention-rules')
  async setMentionRules(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { host?: string; mods?: string },
  ) {
    return this.liveService.setMentionRules(req.user.userId, id, body ?? {});
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/mute')
  async muteUser(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const { roomName } = await this.liveService.muteUser(req.user.userId, id, userId);
    this.liveGateway.setMuted(roomName, userId, true);
    this.liveGateway.broadcastToRoom(roomName, 'live_moderation_update', {});
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/unmute')
  async unmuteUser(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const { roomName } = await this.liveService.unmuteUser(req.user.userId, id, userId);
    this.liveGateway.setMuted(roomName, userId, false);
    this.liveGateway.broadcastToRoom(roomName, 'live_moderation_update', {});
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/kick')
  async kickUser(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const { roomName } = await this.liveService.kickUser(req.user.userId, id, userId);
    this.liveGateway.kickUser(roomName, userId, 'kicked');
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/ban')
  async banUser(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const { roomName } = await this.liveService.banUser(req.user.userId, id, userId);
    this.liveGateway.kickUser(roomName, userId, 'banned');
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/unban')
  async unbanUser(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    return this.liveService.unbanUser(req.user.userId, id, userId);
  }

  // ── Multi-guest streaming ────────────────────────────────────────────────
  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/guests')
  async listGuests(@Request() req: any, @Param('id') id: string) {
    return this.liveService.listGuests(req.user.userId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('rooms/:id/guests/mine')
  async getMyGuestInvite(@Request() req: any, @Param('id') id: string) {
    return this.liveService.getMyGuestInvite(req.user.userId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/guests/invite')
  async inviteGuest(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const guest = await this.liveService.inviteGuest(req.user.userId, id, userId);
    this.liveGateway.broadcastToRoom(guest.roomName, 'live_guest_update', {});
    return guest;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/guests/respond')
  async respondGuestInvite(
    @Request() req: any,
    @Param('id') id: string,
    @Body('accept') accept: boolean,
  ) {
    const guest = await this.liveService.respondGuestInvite(req.user.userId, id, !!accept);
    this.liveGateway.broadcastToRoom(guest.roomName, 'live_guest_update', {});
    return guest;
  }

  @UseGuards(JwtAuthGuard)
  @Post('rooms/:id/guests/remove')
  async removeGuest(
    @Request() req: any,
    @Param('id') id: string,
    @Body('userId') userId: string,
  ) {
    const { roomName } = await this.liveService.removeGuest(req.user.userId, id, userId);
    this.liveGateway.kickUser(roomName, userId, 'kicked');
    this.liveGateway.broadcastToRoom(roomName, 'live_guest_update', {});
    return { success: true };
  }
}
