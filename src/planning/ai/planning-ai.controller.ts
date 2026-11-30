import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AiRateLimited } from '../../ai/decorators/ai-rate-limited.decorator';
import { OrgAccess } from '../../auth/decorators/org-access.decorator';
import {
  PlanningInterviewTurnDto,
  PlanningInterviewTurnResponseDto,
} from './dto/planning-interview.dto';
import { PlanningReviewResponseDto } from './dto/planning-review.dto';
import { PlanningScheduleResponseDto } from './dto/planning-schedule.dto';
import { PlanningAiService } from './planning-ai.service';

const errorSchema = { $ref: '#/components/schemas/ErrorResponse' };

@ApiTags('planning')
@Controller('events/:eventId/planning/ai')
export class PlanningAiController {
  constructor(private readonly planningAi: PlanningAiService) {}

  @AiRateLimited()
  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Post('interview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Processa uma rodada da entrevista do orçamento com IA',
    description:
      'Recebe a lista de despesas da entrevista, o tema perguntado e a resposta do organizador. Devolve a lista atualizada, a próxima pergunta e done. A IA só registra despesas que o organizador citou e só preenche valores que ele informou. Nada é salvo.',
  })
  @ApiOkResponse({ type: PlanningInterviewTurnResponseDto })
  @ApiBadRequestResponse({
    description: 'Resposta ausente, longa demais ou rascunho inválido.',
    schema: errorSchema,
  })
  @ApiServiceUnavailableResponse({
    description:
      'IA indisponível, sem chave configurada ou com resposta inválida.',
    schema: errorSchema,
  })
  interview(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: PlanningInterviewTurnDto,
  ): Promise<PlanningInterviewTurnResponseDto> {
    return this.planningAi.interviewTurn(eventId, dto);
  }

  @AiRateLimited()
  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Post('review')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Analisa o planejamento do evento com IA',
    description:
      'Calcula no código os fatos do planejamento (resumo financeiro, prazo, itens sem cotação, pagamentos vencidos e maiores categorias) e pede à IA até 6 alertas com recomendações. Os números vêm sempre do cálculo da API. Nada é salvo.',
  })
  @ApiOkResponse({ type: PlanningReviewResponseDto })
  @ApiServiceUnavailableResponse({
    description:
      'IA indisponível, sem chave configurada ou com resposta inválida.',
    schema: errorSchema,
  })
  review(
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ): Promise<PlanningReviewResponseDto> {
    return this.planningAi.reviewPlanning(eventId);
  }

  @AiRateLimited()
  @OrgAccess('write', { from: 'event', param: 'eventId' })
  @Post('schedule')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sugere datas para o calendário do planejamento com IA',
    description:
      'Usa as despesas e parcelas do evento para sugerir até 8 ações com data (cotar, contratar, pagar, confirmar, divulgar), sempre sobre despesas que já estão no orçamento. As datas ficam entre hoje e o início do evento. Nada é salvo.',
  })
  @ApiOkResponse({ type: PlanningScheduleResponseDto })
  @ApiServiceUnavailableResponse({
    description:
      'IA indisponível, sem chave configurada ou com resposta inválida.',
    schema: errorSchema,
  })
  schedule(
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ): Promise<PlanningScheduleResponseDto> {
    return this.planningAi.suggestSchedule(eventId);
  }
}
