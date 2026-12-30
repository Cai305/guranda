import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Request,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { VotingService } from './voting.service';
import { JwtAuthGuard } from '../auth/auth.guard';
import { CreateStructureDto } from './dto/create-structure.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { CreateElectionDto } from './dto/create-election.dto';
import { CreatePositionDto } from './dto/create-position.dto';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { CheckInDto } from './dto/checkin.dto';
import { CastVoteDto } from './dto/cast-vote.dto';
import { CreatePollDto, ShareToChatDto, VotePollDto } from './dto/create-poll.dto';
import { PollService } from './poll.service';
import { BallotService } from './ballot.service';

@Controller('voting')
@UseGuards(JwtAuthGuard)
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
export class VotingController {
  constructor(
    private readonly voting: VotingService,
    private readonly polls: PollService,
    private readonly ballot: BallotService,
  ) {}

  @Get('inbox')
  inbox(@Request() req: any) {
    return this.ballot.inbox(req.user.userId);
  }

  @Post('polls')
  createPoll(@Request() req: any, @Body() body: CreatePollDto) {
    return this.polls.create(req.user.userId, body);
  }

  @Get('polls/:id')
  getPoll(@Request() req: any, @Param('id') id: string) {
    return this.polls.get(id, req.user.userId);
  }

  @Post('polls/:id/vote')
  votePoll(@Request() req: any, @Param('id') id: string, @Body() body: VotePollDto) {
    return this.polls.vote(id, req.user.userId, body.choices);
  }

  @Post('polls/:id/close')
  closePoll(@Request() req: any, @Param('id') id: string) {
    return this.polls.close(id, req.user.userId);
  }

  @Post('polls/:id/share')
  sharePoll(@Request() req: any, @Param('id') id: string, @Body() body: ShareToChatDto) {
    return this.polls.share(id, req.user.userId, body.chatId);
  }

  @Delete('polls/:id')
  deletePoll(@Request() req: any, @Param('id') id: string) {
    return this.polls.remove(id, req.user.userId);
  }

  @Get('elections/:id/results')
  electionResults(@Request() req: any, @Param('id') id: string) {
    return this.voting.getElectionResults(id, req.user.userId);
  }

  @Post('elections/:id/announce')
  announce(@Request() req: any, @Param('id') id: string) {
    return this.voting.announce(id, req.user.userId);
  }

  @Post('elections/:id/close')
  closeElection(@Request() req: any, @Param('id') id: string) {
    return this.voting.closeElection(id, req.user.userId);
  }

  @Post('elections/:id/share')
  shareElection(@Request() req: any, @Param('id') id: string, @Body() body: ShareToChatDto) {
    return this.voting.shareElection(id, req.user.userId, body.chatId);
  }

  @Post('structures')
  createStructure(@Request() req: any, @Body() body: CreateStructureDto) {
    return this.voting.createStructure(req.user.userId, body);
  }

  @Get('structures/mine')
  myStructures(@Request() req: any) {
    return this.voting.myStructures(req.user.userId);
  }

  @Get('structures/:id')
  getStructure(@Request() req: any, @Param('id') id: string) {
    return this.voting.getStructure(id, req.user.userId);
  }

  @Post('structures/:id/members')
  addMember(@Request() req: any, @Param('id') id: string, @Body() body: AddMemberDto) {
    return this.voting.addMember(id, req.user.userId, body);
  }

  @Post('structures/:id/elections')
  createElection(@Request() req: any, @Param('id') id: string, @Body() body: CreateElectionDto) {
    return this.voting.createElection(id, req.user.userId, body);
  }

  @Post('elections/:id/positions')
  createPosition(@Request() req: any, @Param('id') id: string, @Body() body: CreatePositionDto) {
    return this.voting.createPosition(id, req.user.userId, body);
  }

  @Post('positions/:id/candidates')
  createCandidate(@Request() req: any, @Param('id') id: string, @Body() body: CreateCandidateDto) {
    return this.voting.createCandidate(id, req.user.userId, body);
  }

  @Get('elections/:id')
  getElection(@Request() req: any, @Param('id') id: string) {
    return this.voting.getElection(id, req.user.userId);
  }

  @Post('elections/:id/checkin')
  checkIn(@Request() req: any, @Param('id') id: string, @Body() body: CheckInDto) {
    return this.voting.checkIn(id, req.user.userId, body.method);
  }

  @Post('positions/:id/vote')
  castVote(@Request() req: any, @Param('id') id: string, @Body() body: CastVoteDto) {
    return this.voting.castVote(id, req.user.userId, body.selection);
  }
}
