import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { guardErrors, transactionError } from './common/money-guards';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super();
    this.$use(guardErrors);
    const transaction = this.$transaction.bind(this) as (...args: unknown[]) => Promise<unknown>;
    this.$transaction = ((...args: unknown[]) =>
      transaction(...args).catch((error) => {
        throw transactionError(error);
      })) as PrismaClient['$transaction'];
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
