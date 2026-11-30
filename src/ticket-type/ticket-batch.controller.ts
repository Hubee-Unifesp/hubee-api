import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { OrgAccess } from '../auth/decorators/org-access.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { toResponse } from '../common/serialization/to-response';
import {
  CreateTicketBatchDto,
  TicketBatchListResponseDto,
  TicketBatchResponseDto,
  UpdateTicketBatchDto,
} from './dto/ticket-batch.dto';
import { TicketTypeService } from './ticket-type.service';

@ApiTags('ticket-types')
@Controller('events/:eventId/batches')
export class TicketBatchController {
  constructor(private readonly ticketTypeService: TicketTypeService) {}

  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  @ApiOperation({
    summary: 'Lista os lotes do evento em ordem de venda, com as categorias',
  })
  @ApiOkResponse({ type: TicketBatchListResponseDto })
  async findAll(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() viewer?: AuthenticatedUser,
  ) {
    return toResponse(
      TicketBatchListResponseDto,
      await this.ticketTypeService.findBatches(eventId, viewer),
    );
  }

  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Cria um lote no fim da fila de vendas' })
  @ApiCreatedResponse({ type: TicketBatchResponseDto })
  @ApiConflictResponse({ description: 'Já existe um lote com esse nome' })
  async create(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: CreateTicketBatchDto,
  ) {
    return toResponse(
      TicketBatchResponseDto,
      await this.ticketTypeService.createBatch(eventId, dto),
    );
  }

  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Patch(':id')
  @ApiOkResponse({ type: TicketBatchResponseDto })
  @ApiUnprocessableEntityResponse({
    description: 'Evento cancelado ou encerrado, ou datas de lote encerrado',
  })
  async update(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketBatchDto,
  ) {
    return toResponse(
      TicketBatchResponseDto,
      await this.ticketTypeService.updateBatch(eventId, id, dto),
    );
  }

  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Encerra o lote de vez e passa a venda para o próximo',
  })
  @ApiOkResponse({ type: TicketBatchResponseDto })
  @ApiUnprocessableEntityResponse({ description: 'Lote já encerrado' })
  async close(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toResponse(
      TicketBatchResponseDto,
      await this.ticketTypeService.closeBatch(eventId, id),
    );
  }

  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiConflictResponse({
    description: 'Lote com ingressos ou pedidos vinculados',
  })
  async remove(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.ticketTypeService.removeBatch(eventId, id);
  }
}
