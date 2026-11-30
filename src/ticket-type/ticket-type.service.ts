import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { DbExecutor } from '../database/database.provider';
import { EventService } from '../event/event.service';
import { CreateTicketTypeDto } from './dto/create-ticket-type.dto';
import { UpdateTicketTypeDto } from './dto/update-ticket-type.dto';
import type {
  CreateTicketBatchDto,
  UpdateTicketBatchDto,
} from './dto/ticket-batch.dto';
import type { TicketBatchMode, TicketTypeModality } from '../database/schema';
import { batchStates, isClosedState } from './ticket-type-sales';
import { TicketTypeRepository } from './ticket-type.repository';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';

@Injectable()
export class TicketTypeService {
  constructor(
    private readonly ticketTypeRepository: TicketTypeRepository,
    private readonly eventService: EventService,
  ) {}

  /** Consulta o evento visível para que rascunhos sem permissão e eventos inexistentes dêem 404. */
  async findAll(eventId: string, viewer?: AuthenticatedUser) {
    await this.eventService.findVisible(eventId, viewer);
    return this.ticketTypeRepository.findAll(eventId);
  }

  /** Versão pública de findOne: rascunho sem permissão responde 404. */
  async findVisible(eventId: string, id: string, viewer?: AuthenticatedUser) {
    await this.eventService.findVisible(eventId, viewer);
    return this.findWithSalesStatus(eventId, id);
  }

  /** Uso interno: confere se o lote pertence ao evento sem checar visibilidade de rascunho. */
  async findOne(eventId: string, id: string) {
    await this.eventService.findOne(eventId);
    return this.findTicketTypeOfEvent(eventId, id);
  }

  /**
   * Lotes de qualquer evento, travados para a compra. Só faz sentido dentro de
   * uma transaction, que é quem solta a trava.
   */
  lockForPurchase(ids: string[], executor: DbExecutor) {
    return this.ticketTypeRepository.findManyForPurchase(ids, executor);
  }

  async findOnSaleIds(
    eventIds: string[],
    executor: DbExecutor,
    now: Date = new Date(),
  ): Promise<Set<string>> {
    const lots = await this.ticketTypeRepository.findAllWithSalesStatus(
      eventIds,
      executor,
      now,
    );
    return new Set(lots.filter((lot) => lot.onSale).map((lot) => lot.id));
  }

  async create(eventId: string, dto: CreateTicketTypeDto) {
    await this.findEditableEvent(eventId);
    validateSalesWindow(dto.salesStartDate, dto.salesEndDate);
    const { batchId, batch: label, ...fields } = dto;
    const modality = dto.modality ?? 'inteira';
    const batch = batchId
      ? await this.findBatchOfEvent(eventId, batchId)
      : await this.findOrCreateBatchByName(eventId, batchNameOf(label ?? ''));
    if (batch.closedAt) {
      throw new UnprocessableEntityException(
        'Não é possível adicionar categoria a um lote encerrado.',
      );
    }
    await this.ensureModalityFree(batch.id, batch.name, modality);

    const ticketType = await this.ticketTypeRepository.create({
      ...fields,
      modality,
      eventId,
      batchId: batch.id,
      batch: batchId ? categoryLabel(batch.name, modality) : (label ?? ''),
    });
    return this.findWithSalesStatus(eventId, ticketType.id);
  }

  async update(eventId: string, id: string, dto: UpdateTicketTypeDto) {
    await this.findEditableEvent(eventId);
    const current = await this.findTicketTypeOfEvent(eventId, id);
    validateSalesWindow(
      dto.salesStartDate !== undefined
        ? dto.salesStartDate
        : current.salesStartDate,
      dto.salesEndDate !== undefined ? dto.salesEndDate : current.salesEndDate,
    );

    if (dto.quantity !== undefined) {
      const committed = await this.ticketTypeRepository.countCommitted(id);
      if (dto.quantity < committed) {
        throw new UnprocessableEntityException(
          'A capacidade do lote não pode ser menor do que a quantidade já reservada ou vendida.',
        );
      }
    }

    const changes: Partial<typeof current> = { ...dto };
    if (dto.modality !== undefined && dto.modality !== current.modality) {
      const batch = await this.findBatchOfEvent(eventId, current.batchId);
      await this.ensureModalityFree(batch.id, batch.name, dto.modality, id);
      if (current.batch === categoryLabel(batch.name, current.modality)) {
        changes.batch = categoryLabel(batch.name, dto.modality);
      }
    }

    await this.ticketTypeRepository.update(eventId, id, changes);
    return this.findWithSalesStatus(eventId, id);
  }

  async findBatches(eventId: string, viewer?: AuthenticatedUser) {
    const event = await this.eventService.findVisible(eventId, viewer);
    return {
      mode: event.batchMode,
      batches: await this.buildBatchViews(eventId, event.batchMode),
    };
  }

  async createBatch(eventId: string, dto: CreateTicketBatchDto) {
    await this.findEditableEvent(eventId);
    validateSalesWindow(dto.salesStartDate, dto.salesEndDate);
    if (await this.ticketTypeRepository.findBatchByName(eventId, dto.name)) {
      throw new ConflictException(`Já existe um lote chamado "${dto.name}".`);
    }
    const batch = await this.ticketTypeRepository.createBatch({
      eventId,
      name: dto.name,
      position: await this.ticketTypeRepository.nextBatchPosition(eventId),
      salesStartDate: dto.salesStartDate ?? null,
      salesEndDate: dto.salesEndDate ?? null,
    });
    return this.findBatchView(eventId, batch.id);
  }

  async updateBatch(eventId: string, id: string, dto: UpdateTicketBatchDto) {
    await this.findEditableEvent(eventId);
    const current = await this.findBatchOfEvent(eventId, id);
    const changesDates =
      dto.salesStartDate !== undefined || dto.salesEndDate !== undefined;
    if (current.closedAt && changesDates) {
      throw new UnprocessableEntityException(
        'As datas de um lote encerrado não podem ser alteradas.',
      );
    }
    validateSalesWindow(
      dto.salesStartDate !== undefined
        ? dto.salesStartDate
        : current.salesStartDate,
      dto.salesEndDate !== undefined ? dto.salesEndDate : current.salesEndDate,
    );
    if (dto.name && dto.name !== current.name) {
      const homonym = await this.ticketTypeRepository.findBatchByName(
        eventId,
        dto.name,
      );
      if (homonym) {
        throw new ConflictException(`Já existe um lote chamado "${dto.name}".`);
      }
    }

    await this.ticketTypeRepository.updateBatch(eventId, id, dto);
    if (dto.name && dto.name !== current.name) {
      const categories =
        await this.ticketTypeRepository.findCategoriesOfBatch(id);
      for (const category of categories) {
        await this.ticketTypeRepository.update(eventId, category.id, {
          batch: categoryLabel(dto.name, category.modality),
        });
      }
    }
    return this.findBatchView(eventId, id);
  }

  /** Encerra o lote de vez: o próximo da fila passa a ser o da vez. */
  async closeBatch(eventId: string, id: string) {
    await this.findEditableEvent(eventId);
    const view = await this.findBatchView(eventId, id);
    if (isClosedState(view.state)) {
      throw new UnprocessableEntityException('Este lote já está encerrado.');
    }
    await this.ticketTypeRepository.updateBatch(eventId, id, {
      closedAt: new Date(),
    });
    return this.findBatchView(eventId, id);
  }

  async removeBatch(eventId: string, id: string): Promise<void> {
    await this.findEditableEvent(eventId);
    await this.findBatchOfEvent(eventId, id);
    const categories =
      await this.ticketTypeRepository.findCategoriesOfBatch(id);
    for (const category of categories) {
      if (
        await this.ticketTypeRepository.hasLinkedTicketsOrOrders(category.id)
      ) {
        throw new ConflictException(
          'Não é possível excluir um lote que já possui ingressos ou pedidos vinculados.',
        );
      }
    }
    await this.ticketTypeRepository.deleteBatch(eventId, id);
  }

  private async findBatchView(eventId: string, id: string) {
    const event = await this.eventService.findOne(eventId);
    const views = await this.buildBatchViews(eventId, event.batchMode);
    const view = views.find((batch) => batch.id === id);
    if (!view) {
      throw new NotFoundException(`Lote ${id} não encontrado`);
    }
    return view;
  }

  private async buildBatchViews(eventId: string, mode: TicketBatchMode) {
    const [batches, categories] = await Promise.all([
      this.ticketTypeRepository.findBatches([eventId]),
      this.ticketTypeRepository.findAll(eventId),
    ]);
    const states = batchStates(batches, categories, mode);
    return batches.map((batch) => ({
      ...batch,
      state: states.get(batch.id) ?? 'waiting',
      categories: categories.filter((lot) => lot.batchId === batch.id),
    }));
  }

  private async findBatchOfEvent(eventId: string, id: string) {
    const batch = await this.ticketTypeRepository.findBatch(eventId, id);
    if (!batch) {
      throw new NotFoundException(`Lote ${id} não encontrado`);
    }
    return batch;
  }

  private async findOrCreateBatchByName(eventId: string, name: string) {
    const existing = await this.ticketTypeRepository.findBatchByName(
      eventId,
      name,
    );
    if (existing) return existing;
    return this.ticketTypeRepository.createBatch({
      eventId,
      name,
      position: await this.ticketTypeRepository.nextBatchPosition(eventId),
    });
  }

  private async ensureModalityFree(
    batchId: string,
    batchName: string,
    modality: TicketTypeModality,
    ignoreId?: string,
  ) {
    const categories =
      await this.ticketTypeRepository.findCategoriesOfBatch(batchId);
    if (
      categories.some(
        (category) =>
          category.modality === modality && category.id !== ignoreId,
      )
    ) {
      throw new ConflictException(
        `O lote "${batchName}" já tem a categoria ${MODALITY_LABELS[modality]}.`,
      );
    }
  }

  async remove(eventId: string, id: string): Promise<void> {
    await this.findEditableEvent(eventId);
    await this.findTicketTypeOfEvent(eventId, id);

    const hasLinkedRecords =
      await this.ticketTypeRepository.hasLinkedTicketsOrOrders(id);
    if (hasLinkedRecords) {
      throw new ConflictException(
        'Não é possível excluir um lote que já possui ingressos ou pedidos vinculados.',
      );
    }

    try {
      await this.ticketTypeRepository.delete(eventId, id);
    } catch (error: unknown) {
      const pgCode =
        typeof error === 'object' && error !== null
          ? ((error as { code?: string; cause?: { code?: string } }).code ??
            (error as { cause?: { code?: string } }).cause?.code)
          : undefined;
      if (pgCode === '23503') {
        throw new ConflictException(
          'Não é possível excluir um lote que já possui ingressos ou pedidos vinculados.',
        );
      }
      throw error;
    }
  }

  /** Lote de evento cancelado ou encerrado não muda mais. */
  private async findEditableEvent(eventId: string) {
    const event = await this.eventService.findOne(eventId);
    if (event.status === 'cancelled' || event.status === 'finished') {
      throw new UnprocessableEntityException(
        'Lotes de evento cancelado ou encerrado não podem ser alterados',
      );
    }
    return event;
  }

  private async findWithSalesStatus(eventId: string, id: string) {
    const lots = await this.ticketTypeRepository.findAll(eventId);
    const ticketType = lots.find((lot) => lot.id === id);
    if (!ticketType) {
      throw new NotFoundException(`Tipo de ingresso ${id} não encontrado`);
    }
    return ticketType;
  }

  private async findTicketTypeOfEvent(eventId: string, id: string) {
    const ticketType = await this.ticketTypeRepository.findById(eventId, id);
    if (!ticketType) {
      throw new NotFoundException(`Tipo de ingresso ${id} não encontrado`);
    }
    return ticketType;
  }
}

function validateSalesWindow(
  start: Date | null | undefined,
  end: Date | null | undefined,
): void {
  if (start && end && end <= start) {
    throw new BadRequestException(
      'O fim das vendas do lote deve ser posterior ao início',
    );
  }
}

export const MODALITY_LABELS: Record<TicketTypeModality, string> = {
  inteira: 'Inteira',
  meia: 'Meia',
  estudante: 'Estudante',
  vip: 'VIP',
  cortesia: 'Cortesia',
};

export function categoryLabel(
  batchName: string,
  modality: TicketTypeModality,
): string {
  return `${batchName} - ${MODALITY_LABELS[modality]}`.slice(0, 100);
}

/** "1º Lote - Meia" vira "1º Lote"; rótulos sem separador são o próprio lote. */
export function batchNameOf(label: string): string {
  const name = label.split(' - ')[0]?.trim();
  return (name || label.trim()).slice(0, 100);
}
