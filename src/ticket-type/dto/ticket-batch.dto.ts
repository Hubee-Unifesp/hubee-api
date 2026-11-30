import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose, Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ticketBatchMode } from '../../database/schema';
import { BATCH_STATES, type BatchState } from '../ticket-type-sales';
import { TicketTypeResponseDto } from './ticket-type-response.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateTicketBatchDto {
  @ApiProperty({ maxLength: 100, example: '1º Lote' })
  @Transform(trim)
  @IsString({ message: 'O nome do lote deve ser um texto.' })
  @IsNotEmpty({ message: 'O nome do lote é obrigatório.' })
  @MaxLength(100, {
    message: 'O nome do lote deve ter no máximo 100 caracteres.',
  })
  name: string;

  @ApiPropertyOptional({
    type: Date,
    nullable: true,
    description: 'Início das vendas do lote (usado no modo por data)',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'Data de início das vendas inválida.' })
  salesStartDate?: Date | null;

  @ApiPropertyOptional({
    type: Date,
    nullable: true,
    description: 'Fim das vendas do lote (usado no modo por data)',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'Data de fim das vendas inválida.' })
  salesEndDate?: Date | null;
}

export class UpdateTicketBatchDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: 'O nome do lote deve ser um texto.' })
  @IsNotEmpty({ message: 'O nome do lote é obrigatório.' })
  @MaxLength(100, {
    message: 'O nome do lote deve ter no máximo 100 caracteres.',
  })
  name?: string;

  @ApiPropertyOptional({ type: Date, nullable: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'Data de início das vendas inválida.' })
  salesStartDate?: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'Data de fim das vendas inválida.' })
  salesEndDate?: Date | null;
}

export class TicketBatchResponseDto {
  @Expose()
  @ApiProperty({ format: 'uuid' })
  id: string;

  @Expose()
  @ApiProperty()
  name: string;

  @Expose()
  @ApiProperty({ description: 'Ordem de venda, começando em 1' })
  position: number;

  @Expose()
  @ApiProperty({ type: Date, nullable: true })
  salesStartDate: Date | null;

  @Expose()
  @ApiProperty({ type: Date, nullable: true })
  salesEndDate: Date | null;

  @Expose()
  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'Quando o organizador encerrou o lote (definitivo)',
  })
  closedAt: Date | null;

  @Expose()
  @ApiProperty({
    enum: BATCH_STATES,
    description:
      'on_sale: vendendo; scheduled: é o da vez, mas a data de início não chegou; waiting: espera o anterior; sold_out, expired, closed: fechado',
  })
  state: BatchState;

  @Expose()
  @ApiProperty({ type: TicketTypeResponseDto, isArray: true })
  @Type(() => TicketTypeResponseDto)
  categories: TicketTypeResponseDto[];
}

export class TicketBatchListResponseDto {
  @Expose()
  @ApiProperty({ enum: ticketBatchMode.enumValues })
  mode: string;

  @Expose()
  @ApiProperty({ type: TicketBatchResponseDto, isArray: true })
  @Type(() => TicketBatchResponseDto)
  batches: TicketBatchResponseDto[];
}
