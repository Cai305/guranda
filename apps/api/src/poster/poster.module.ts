import { Module } from '@nestjs/common';
import { PosterAiToolsProvider } from './poster-ai-tools.provider';

@Module({ providers: [PosterAiToolsProvider] })
export class PosterModule {}
