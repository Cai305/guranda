import { Body, Controller, Get, NotFoundException, Param, Put, Req, Request, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request as ExpressRequest, Response } from 'express';
import { JwtAuthGuard } from '../auth/auth.guard';
import { BusinessCardService } from './business-card.service';
import { renderCardPage, renderMissingPage, renderVCard } from './business-card.util';

// Public pages are reached through the web app's proxy, so every visitor shares
// one address as far as the rate limit can see. The limit is set for that.
const PUBLIC_LIMIT = { default: { limit: 600, ttl: 60_000 } };

// Fetching a link preview is not somebody looking at the card.
const PREVIEW_BOTS = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|discord|skype|curl/i;

/** Where card links point. Set in production; falls back to this server. */
function cardUrl(req: ExpressRequest, username: string): string {
  const base = process.env.PUBLIC_CARD_BASE || `${req.protocol}://${req.get('host')}`;
  return `${base.replace(/\/$/, '')}/u/${encodeURIComponent(username)}`;
}

function appUrl(username: string, userId?: string): string {
  const base = (process.env.PUBLIC_CARD_BASE || 'http://localhost:8090').replace(/\/$/, '');
  return userId ? `${base}/profile/${encodeURIComponent(username)}?uid=${userId}` : base;
}

function secure(res: Response) {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data:; base-uri 'none'; form-action 'none'");
}

@Controller()
export class BusinessCardController {
  constructor(private readonly cards: BusinessCardService) {}

  @UseGuards(JwtAuthGuard)
  @Get('business-cards/me')
  async mine(@Request() req: any) {
    const { userId, ...card } = await this.cards.mine(req.user.userId);
    return { ...card, url: cardUrl(req, card.username) };
  }

  @UseGuards(JwtAuthGuard)
  @Put('business-cards/me')
  async save(@Request() req: any, @Body() body: any) {
    const { userId, ...card } = await this.cards.save(req.user.userId, body);
    return { ...card, url: cardUrl(req, card.username) };
  }

  @UseGuards(JwtAuthGuard)
  @Get('business-cards/:username')
  async view(@Request() req: any, @Param('username') username: string) {
    const card = await this.cards.publicCard(username, req.user.userId);
    if (!card) throw new NotFoundException('This card is not available');
    return { ...card, url: cardUrl(req, card.username) };
  }

  @Throttle(PUBLIC_LIMIT)
  @Get('u/:username/contact.vcf')
  async contact(@Req() req: ExpressRequest, @Res() res: Response, @Param('username') username: string) {
    const card = await this.cards.publicCard(username);
    secure(res);
    if (!card) return res.status(404).type('html').send(renderMissingPage(appUrl(username)));
    const file = card.username.replace(/[^A-Za-z0-9_-]+/g, '_') || 'contact';
    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file}.vcf"`);
    return res.send(renderVCard(card, cardUrl(req, card.username)));
  }

  @Throttle(PUBLIC_LIMIT)
  @Get('u/:username')
  async page(@Req() req: ExpressRequest, @Res() res: Response, @Param('username') username: string) {
    const card = await this.cards.publicCard(username);
    secure(res);
    if (!card) return res.status(404).type('html').send(renderMissingPage(appUrl(username)));
    if (!PREVIEW_BOTS.test(req.get('user-agent') ?? '')) await this.cards.countView(card.userId);
    return res.type('html').send(renderCardPage(card, { card: cardUrl(req, card.username), app: appUrl(card.username, card.userId) }));
  }
}
