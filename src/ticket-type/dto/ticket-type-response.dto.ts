import { Expose } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { ticketTypeModality } from '../../database/schema';
import { BATCH_STATES, type BatchState } from '../ticket-type-sales';

/** Contrato de saída (público) de um tipo de ingresso. */
export class TicketTypeResponseDto {
  @Expose()
  @ApiProperty({ format: 'uuid' })
  id: string;

  @Expose()
  @ApiProperty({ format: 'uuid' })
  eventId: string;

  @Expose()
  @ApiProperty({
    format: 'uuid',
    description: 'Lote a que a categoria pertence',
  })
  batchId: string;

  @Expose()
  @ApiProperty({ description: 'Nome do lote, como "1º Lote"' })
  batchName: string;

  @Expose()
  @ApiProperty({ description: 'Ordem de venda do lote' })
  batchPosition: number;

  @Expose()
  @ApiProperty({
    enum: BATCH_STATES,
    description: 'Situação do lote na fila de vendas',
  })
  batchState: BatchState;

  @Expose()
  @ApiProperty()
  batch: string;

  @Expose()
  @ApiProperty({ type: Number })
  price: number;

  @Expose()
  @ApiProperty({
    type: Number,
    description: 'Capacidade total do lote (não é o saldo restante)',
  })
  quantity: number;

  @Expose()
  @ApiProperty({
    type: Number,
    description:
      'Saldo disponível: capacidade menos ingressos vendidos e reservas de pedidos pendentes ainda no prazo',
  })
  available: number;

  @Expose()
  @ApiProperty({
    type: Boolean,
    description:
      'Se o lote está à venda agora. Os lotes de cada modalidade abrem um por vez: o próximo só abre quando o anterior esgota ou encerra',
  })
  onSale: boolean;

  @Expose()
  @ApiProperty({ enum: ticketTypeModality.enumValues })
  modality: string;

  @Expose()
  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description:
      'O que o lote inclui ou exige, como benefícios do VIP ou condições da meia-entrada',
  })
  description: string | null;

  @Expose()
  @ApiProperty({
    nullable: true,
    required: false,
    description: 'Início das vendas do lote (null segue o evento)',
  })
  salesStartDate: Date | null;

  @Expose()
  @ApiProperty({
    nullable: true,
    required: false,
    description: 'Fim das vendas do lote (null vende até o fim do evento)',
  })
  salesEndDate: Date | null;

  @Expose()
  @ApiProperty()
  createdAt: Date;

  @Expose()
  @ApiProperty()
  updatedAt: Date;
}
