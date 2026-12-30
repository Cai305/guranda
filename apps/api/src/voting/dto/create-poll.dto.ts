import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength,
} from 'class-validator';

export class CreatePollDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  question: string;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  options: string[];

  @IsOptional()
  @IsBoolean()
  multiple?: boolean;

  @IsOptional()
  @IsBoolean()
  anonymous?: boolean;

  @IsOptional()
  @IsBoolean()
  friends?: boolean;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(60 * 24 * 30)
  closesInMinutes?: number;

  /** Post it in this chat straight away. */
  @IsOptional()
  @IsUUID()
  chatId?: string;
}

export class VotePollDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  choices: number[];
}

export class ShareToChatDto {
  @IsUUID()
  chatId: string;
}
