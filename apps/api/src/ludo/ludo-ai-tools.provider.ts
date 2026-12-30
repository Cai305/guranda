import { Injectable, OnModuleInit } from '@nestjs/common';
import { ToolRegistryService } from '../tool-registry/tool-registry.service';
import { defineTools } from '../tool-registry/define-tools';
import { LudoService } from './ludo.service';
import { PrismaService } from '../prisma.service';

@Injectable()
export class LudoAiToolsProvider implements OnModuleInit {
  constructor(
    private registry: ToolRegistryService,
    private ludo: LudoService,
    private prisma: PrismaService,
  ) {}

  onModuleInit() {
    this.registry.registerMany(
      defineTools('ludo', [
        {
          name: 'myGame',
          description: 'Get the current state of a Ludo game by id.',
          inputSchema: {
            type: 'object',
            properties: { gameId: { type: 'string' } },
            required: ['gameId'],
          },
          permissionKey: 'ludo.read',
          sensitive: false,
          defaultGranted: true,
          handler: (_ctx, input) => this.ludo.getGame(input.gameId),
        },
        {
          name: 'rollDice',
          description: 'Roll the dice on your turn in a Ludo game.',
          inputSchema: {
            type: 'object',
            properties: { gameId: { type: 'string' } },
            required: ['gameId'],
          },
          permissionKey: 'ludo.play',
          sensitive: false,
          defaultGranted: true,
          handler: (ctx, input) => this.ludo.rollDice(input.gameId, ctx.userId),
          describeResult: () => 'Dice rolled.',
        },
        {
          name: 'create',
          description:
            'Start a Ludo game against the computer for the user. Modes: 1v1, ffa4 (four players), 2v2 (team up), 2v2v2, 4v4, 1v5. Variants: classic, quick, master, arrow.',
          inputSchema: {
            type: 'object',
            properties: { mode: { type: 'string' }, variant: { type: 'string' } },
            required: ['mode'],
          },
          permissionKey: 'ludo.play',
          sensitive: false,
          defaultGranted: true,
          handler: async (ctx, input) => {
            const profile = await this.prisma.userProfile.findUnique({ where: { userId: ctx.userId } });
            return this.ludo.startAIGame(
              { mode: input.mode, variant: input.variant },
              { userId: ctx.userId, displayName: profile?.displayName || 'You', avatarUrl: profile?.avatarUrl },
            );
          },
          describeResult: () => 'Ludo game created.',
        },
        {
          name: 'move',
          description: 'Move a token in an ongoing Ludo game.',
          inputSchema: {
            type: 'object',
            properties: {
              gameId: { type: 'string' },
              tokenIndex: { type: 'number' },
            },
            required: ['gameId', 'tokenIndex'],
          },
          permissionKey: 'ludo.play',
          sensitive: false,
          defaultGranted: true,
          handler: (ctx, input) =>
            this.ludo.moveToken(
              input.gameId,
              ctx.userId,
              Number(input.tokenIndex),
            ),
          describeResult: () => 'Token moved.',
        },
      ]),
    );
  }
}
