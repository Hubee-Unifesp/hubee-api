import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { expenseGroup, type ExpenseGroup } from '../../../database/schema';

export const INTERVIEW_TOPICS = [
  'venue',
  'structure',
  'attractions',
  'staff',
  'bar',
  'marketing',
  'legal',
  'other',
] as const;

export type InterviewTopic = (typeof INTERVIEW_TOPICS)[number];

export const INTERVIEW_ANSWER_MAX_LENGTH = 2000;
export const INTERVIEW_MAX_ITEMS = 60;
export const INTERVIEW_REPLY_MAX_LENGTH = 300;

export class InterviewItemDto {
  @Expose()
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description: string;

  @Expose()
  @ApiProperty({ enum: expenseGroup.enumValues })
  @IsIn(expenseGroup.enumValues)
  group: ExpenseGroup;

  @Expose()
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category: string;

  @Expose()
  @ApiProperty({ description: 'Quantidade informada; 1 quando não foi dita' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  quantity: number;

  @Expose()
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Valor unitário dito pelo organizador; null quando ele não informou (item a cotar)',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice: number | null;

  @Expose()
  @ApiProperty({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes: string | null;

  @Expose()
  @ApiProperty({ enum: INTERVIEW_TOPICS })
  @IsIn(INTERVIEW_TOPICS)
  topic: InterviewTopic;
}

export class InterviewDraftDto {
  @Expose()
  @ApiProperty({ type: [InterviewItemDto] })
  @IsArray()
  @ArrayMaxSize(INTERVIEW_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => InterviewItemDto)
  items: InterviewItemDto[];

  @Expose()
  @ApiProperty({
    enum: INTERVIEW_TOPICS,
    isArray: true,
    description: 'Temas já respondidos ou pulados',
  })
  @IsArray()
  @IsIn(INTERVIEW_TOPICS, { each: true })
  answered: InterviewTopic[];
}

export class PlanningInterviewTurnDto {
  @ApiPropertyOptional({
    type: InterviewDraftDto,
    description: 'Rascunho devolvido na rodada anterior. Ausente na primeira.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => InterviewDraftDto)
  draft?: InterviewDraftDto;

  @ApiPropertyOptional({
    enum: INTERVIEW_TOPICS,
    description:
      'Tema da pergunta respondida. Ausente na primeira mensagem e nas correções depois do fim.',
  })
  @IsOptional()
  @IsIn(INTERVIEW_TOPICS, { message: 'Tema da pergunta inválido.' })
  topic?: InterviewTopic;

  @ApiPropertyOptional({ maxLength: INTERVIEW_ANSWER_MAX_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((dto: PlanningInterviewTurnDto) => dto.skip !== true)
  @IsString({ message: 'A resposta deve ser um texto.' })
  @IsNotEmpty({ message: 'Escreva uma resposta para continuar.' })
  @MaxLength(INTERVIEW_ANSWER_MAX_LENGTH, {
    message: `A resposta deve ter no máximo ${INTERVIEW_ANSWER_MAX_LENGTH} caracteres.`,
  })
  answer?: string;

  @ApiPropertyOptional({ description: 'true para pular a pergunta do tema' })
  @IsOptional()
  @IsBoolean()
  skip?: boolean;
}

export class InterviewQuestionDto {
  @Expose()
  @ApiProperty({ enum: INTERVIEW_TOPICS })
  topic: InterviewTopic;

  @Expose()
  @ApiProperty()
  text: string;
}

export class PlanningInterviewTurnResponseDto {
  @Expose()
  @ApiProperty({ type: InterviewDraftDto })
  @Type(() => InterviewDraftDto)
  draft: InterviewDraftDto;

  @Expose()
  @ApiProperty({ type: String, nullable: true })
  reply: string | null;

  @Expose()
  @ApiProperty({ type: InterviewQuestionDto, nullable: true })
  @Type(() => InterviewQuestionDto)
  question: InterviewQuestionDto | null;

  @Expose()
  @ApiProperty({ description: 'true quando todos os temas foram respondidos' })
  done: boolean;
}
