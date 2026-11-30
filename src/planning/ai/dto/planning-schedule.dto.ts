import { ApiProperty } from '@nestjs/swagger';
import { Expose, Type } from 'class-transformer';

export const SCHEDULE_SUGGESTION_KINDS = [
  'quote',
  'hire',
  'pay',
  'confirm',
  'promote',
] as const;

export type ScheduleSuggestionKind = (typeof SCHEDULE_SUGGESTION_KINDS)[number];

export class ScheduleSuggestionDto {
  @Expose()
  @ApiProperty({
    example: '2026-12-10',
    description: 'Dia sugerido (AAAA-MM-DD)',
  })
  date: string;

  @Expose()
  @ApiProperty({ enum: SCHEDULE_SUGGESTION_KINDS })
  kind: ScheduleSuggestionKind;

  @Expose()
  @ApiProperty({ maxLength: 120 })
  title: string;

  @Expose()
  @ApiProperty({ maxLength: 400 })
  detail: string;

  @Expose()
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Despesa do evento a que a sugestão se refere',
  })
  expenseId: string | null;

  @Expose()
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Valor sugerido para a parcela, quando a sugestão é de pagamento',
  })
  amount: number | null;
}

export class PlanningScheduleResponseDto {
  @Expose()
  @ApiProperty({ type: ScheduleSuggestionDto, isArray: true })
  @Type(() => ScheduleSuggestionDto)
  suggestions: ScheduleSuggestionDto[];
}
