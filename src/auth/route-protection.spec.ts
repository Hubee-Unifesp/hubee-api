import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { INestApplication, RequestMethod, Type } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createAiRateLimitStoreProvider } from '../ai/guards/ai-throttler.guard';
import { EventAiAssistantController } from '../event/ai-assistant/event-ai-assistant.controller';
import { EventController } from '../event/event.controller';
import { EventService } from '../event/event.service';
import { ExpensesController } from '../expenses/expenses.controller';
import { InstallmentsController } from '../expenses/installments/installments.controller';
import { HealthController } from '../health/health.controller';
import { NotificationsController } from '../notifications/notifications.controller';
import { OrganizationEventController } from '../organization-event/organization-event.controller';
import { OrganizationUsersController } from '../organization-users/organization-users.controller';
import { OrderController } from '../order/order.controller';
import { OrganizationController } from '../organization/organization.controller';
import { CheckoutController } from '../payment/checkout.controller';
import { PaymentController } from '../payment/payment.controller';
import { PlanningAiController } from '../planning/ai/planning-ai.controller';
import { PlanningController } from '../planning/planning.controller';
import { SuppliersController } from '../suppliers/suppliers.controller';
import { TaskController } from '../task/task.controller';
import { TicketController } from '../ticket/ticket.controller';
import { TicketBatchController } from '../ticket-type/ticket-batch.controller';
import { TicketTypeController } from '../ticket-type/ticket-type.controller';
import { TicketTypeService } from '../ticket-type/ticket-type.service';
import { VenueController } from '../venue/venue.controller';
import { DRIZZLE } from '../database/database.constants';
import { events } from '../database/schema';

/**
 * Controllers cobertos pela GOL-114 (rotas de organizador na GOL-144). Users
 * fica na GOL-105; o resto de orders (checagem de dono) na GOL-103.
 */
const CONTROLLERS: Type[] = [
  EventController,
  EventAiAssistantController,
  TicketTypeController,
  TicketBatchController,
  OrganizationController,
  VenueController,
  SuppliersController,
  ExpensesController,
  InstallmentsController,
  PlanningController,
  PlanningAiController,
  TaskController,
  PaymentController,
  CheckoutController,
  TicketController,
  OrderController,
  OrganizationUsersController,
  OrganizationEventController,
  HealthController,
  NotificationsController,
];

/**
 * Únicas rotas desses controllers que continuam públicas: a home do front
 * lista eventos, organizações, locais e tipos de ingresso sem login.
 * Qualquer rota fora das listas deste arquivo precisa exigir token de ADMIN.
 */
const PUBLIC_ROUTES = [
  'GET /events',
  'GET /events/summary',
  'GET /events/:id',
  'GET /events/:eventId/ticket-types',
  'GET /events/:eventId/ticket-types/:id',
  'GET /events/:eventId/batches',
  'GET /organizations',
  'GET /organizations/:id',
  'GET /venues',
  'GET /venues/:id',
  'GET /health',
  'GET /health/ping',
];

/**
 * Qualquer usuário logado: o comprador cria o pedido, paga pelo checkout e
 * consulta o que é seu; qualquer usuário autenticado também pode cadastrar uma
 * organização (`POST /organizations`, GOL-197). O service responde 404 para
 * recurso de outra pessoa (coberto nos specs dos services, já que aqui o
 * service é falso). `POST /orders/:orderId/payments` não está aqui de propósito:
 * o corpo aceita `amount` e `status`, então registrar pagamento à mão é só ADMIN.
 */
const AUTHENTICATED_ROUTES = [
  'POST /organizations',
  'GET /users/me/invites',
  'PATCH /organizations/:orgId/users/me',
  'POST /orders',
  'POST /payments',
  'GET /orders/:orderId/payments',
  'GET /orders/:orderId/tickets',
  'GET /tickets',
  'GET /users/me/tickets',
  'GET /tickets/:id',
  'GET /notifications',
  'PATCH /notifications/read-all',
  'PATCH /notifications/:id/read',
];

/**
 * ADMIN ou membro da organização com `write` (`@OrgAccess`, GOL-144 e GOL-206).
 * Em `POST /events` a organização vem do body, em `POST /venues` vale qualquer
 * organização aceita, e nas demais vem do evento (quem é de fora da organização
 * recebe 404 em vez de 403).
 */
const ORGANIZER_WRITE_ROUTES = [
  'POST /events',
  'PATCH /events/:id',
  'PATCH /events/:id/photo',
  'POST /events/:id/duplicate',
  'POST /events/:eventId/ticket-types',
  'PATCH /events/:eventId/ticket-types/:id',
  'DELETE /events/:eventId/ticket-types/:id',
  'POST /events/:eventId/batches',
  'PATCH /events/:eventId/batches/:id',
  'POST /events/:eventId/batches/:id/close',
  'DELETE /events/:eventId/batches/:id',
  'POST /venues',
  'POST /events/:eventId/tasks',
  'PATCH /events/:eventId/tasks/:id',
  'DELETE /events/:eventId/tasks/:id',
  'POST /events/:eventId/expenses',
  'POST /events/:eventId/expenses/batch',
  'GET /events/:eventId/expenses',
  'GET /events/:eventId/expenses/:id',
  'PATCH /events/:eventId/expenses/:id',
  'DELETE /events/:eventId/expenses/:id',
  'GET /events/:eventId/installments',
  'GET /events/:eventId/expenses/:expenseId/installments',
  'GET /events/:eventId/expenses/:expenseId/installments/:id',
  'POST /events/:eventId/expenses/:expenseId/installments',
  'PATCH /events/:eventId/expenses/:expenseId/installments/:id',
  'DELETE /events/:eventId/expenses/:expenseId/installments/:id',
  'GET /events/:eventId/planning/summary',
  'POST /events/:eventId/planning/ai/interview',
  'POST /events/:eventId/planning/ai/review',
  'POST /events/:eventId/planning/ai/schedule',
];

/**
 * Como `ORGANIZER_WRITE_ROUTES`, mas basta `read`: membro só leitura também
 * passa (GOL-290). Despesas ficam fora por serem dado financeiro.
 */
const ORGANIZER_READ_ROUTES = [
  'GET /events/:eventId/tasks',
  'GET /events/:eventId/tasks/:id',
];

/**
 * Como `ORGANIZER_WRITE_ROUTES`, mas exige `manage` (administrador da
 * organização), pela matriz RBAC (GOL-143 / GOL-197): membro com `full` recebe 403.
 */
const ORGANIZER_MANAGE_ROUTES = [
  'DELETE /events/:id',
  'PATCH /organizations/:id',
  'PATCH /organizations/:id/photo',
  'POST /organizations/:orgId/users',
  'GET /organizations/:orgId/users',
  'PATCH /organizations/:orgId/users/:userId',
  'DELETE /organizations/:orgId/users/:userId',
];

const ORGANIZER_ROUTES = [
  ...ORGANIZER_READ_ROUTES,
  ...ORGANIZER_WRITE_ROUTES,
  ...ORGANIZER_MANAGE_ROUTES,
];

/**
 * Rotas com `@OrgAccess(..., { from: 'event' | 'org' | 'param' })` resolvem a
 * organização a partir do recurso da URL (`:id`, `:orgId` ou `:eventId`) e
 * respondem 404 (e não 403) para quem não é membro da organização dona, evitando
 * revelar vínculo/existência. Rotas sem parâmetro de recurso (`POST /events`
 * com `{ from: 'body' }` e `POST /venues` com `{ from: 'any' }`) respondem 403.
 */
const isResourceScoped = (route: { template: string }) =>
  route.template.includes(':');

/**
 * ADMIN ou membro aceito de qualquer organização (`@OrganizerOnly`, GOL-202):
 * catálogo compartilhado de fornecedores e assistente de criação de evento com IA (GOL-291).
 */
const ORGANIZER_ONLY_ROUTES = [
  'POST /suppliers',
  'GET /suppliers',
  'GET /suppliers/:id',
  'PATCH /suppliers/:id',
  'DELETE /suppliers/:id',
  'POST /suppliers/:id/reviews',
  'GET /suppliers/:id/reviews',
  'POST /events/ai-assistant/turn',
];

/** Rotas de pedido que ganham proteção com checagem de dono na GOL-103. */
const PENDING_GOL_103_ROUTES = [
  'GET /orders',
  'GET /orders/:id',
  'DELETE /orders/:id',
];

// Chaves de metadata que o Nest grava via @Controller/@Get/@Post/... (as
// constantes não são exportadas publicamente pelo @nestjs/common).
const PATH_METADATA = 'path';
const METHOD_METADATA = 'method';

type HttpMethod = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Route {
  method: HttpMethod;
  template: string;
  label: string;
}

const METHOD_NAMES: Partial<Record<RequestMethod, HttpMethod>> = {
  [RequestMethod.GET]: 'get',
  [RequestMethod.POST]: 'post',
  [RequestMethod.PUT]: 'put',
  [RequestMethod.PATCH]: 'patch',
  [RequestMethod.DELETE]: 'delete',
};

/** Lê as rotas declaradas no controller, sem depender de lista manual. */
function routesOf(controller: Type): Route[] {
  const base: string = Reflect.getMetadata(PATH_METADATA, controller) ?? '';
  return Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
    const handler = controller.prototype[name];
    const path: string | undefined = Reflect.getMetadata(
      PATH_METADATA,
      handler,
    );
    if (path === undefined || name === 'constructor') return [];
    const method =
      METHOD_NAMES[
        Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod
      ];
    if (!method) return [];
    const template =
      '/' + [base, path].filter((part) => part && part !== '/').join('/');
    return [{ method, template, label: `${method.toUpperCase()} ${template}` }];
  });
}

/** Service falso: todo método resolve com um objeto vazio. */
function mockServiceOf(controller: Type) {
  const [serviceClass]: Type[] = Reflect.getMetadata(
    'design:paramtypes',
    controller,
  );
  const methods = Object.getOwnPropertyNames(serviceClass.prototype).filter(
    (name) => name !== 'constructor',
  );
  const mock = Object.fromEntries(
    methods.map((name) => [name, jest.fn(async () => ({}))]),
  );
  return { provide: serviceClass, useValue: mock };
}

const ID = '11111111-1111-4111-8111-111111111111';
const ROUTES = CONTROLLERS.flatMap(routesOf);
const publicRoutes = ROUTES.filter((r) => PUBLIC_ROUTES.includes(r.label));
const authenticatedRoutes = ROUTES.filter((r) =>
  AUTHENTICATED_ROUTES.includes(r.label),
);
const organizerRoutes = ROUTES.filter((r) =>
  ORGANIZER_ROUTES.includes(r.label),
);
const organizerOnlyRoutes = ROUTES.filter((r) =>
  ORGANIZER_ONLY_ROUTES.includes(r.label),
);
const protectedRoutes = ROUTES.filter(
  (r) =>
    ![
      ...PUBLIC_ROUTES,
      ...AUTHENTICATED_ROUTES,
      ...ORGANIZER_ROUTES,
      ...ORGANIZER_ONLY_ROUTES,
      ...PENDING_GOL_103_ROUTES,
    ].includes(r.label),
);

/**
 * Banco falso para o `OrganizationAccessGuard` e o `OrganizerGuard`: todo
 * evento é da organização `ID`, e o vínculo do usuário com ela é o que
 * estiver em `membership.current`.
 */
const membership: { current?: Record<string, string> } = {};
const fakeDrizzle = {
  select: () => ({
    from: (table: unknown) => ({
      where: async () => {
        if (table === events) return [{ organizerId: ID }];
        return membership.current ? [membership.current] : [];
      },
      innerJoin: () => ({
        where: () => ({
          orderBy: async () =>
            membership.current
              ? [
                  {
                    orgId: ID,
                    organizationName: 'Hubee',
                    ...membership.current,
                  },
                ]
              : [],
        }),
      }),
    }),
  }),
};

describe('Proteção de rotas (GOL-114)', () => {
  let app: INestApplication;
  let userToken: string;
  let adminToken: string;

  const call = (route: Route, token?: string) => {
    const req = request(app.getHttpServer())[route.method](
      route.template.replace(/:\w+/g, ID),
    );
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: CONTROLLERS,
      providers: [
        ...CONTROLLERS.map(mockServiceOf),
        { provide: DRIZZLE, useValue: fakeDrizzle },
        createAiRateLimitStoreProvider(),
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              ({ AI_RATE_LIMIT_MAX: 1000, AI_RATE_LIMIT_WINDOW_MS: 60_000 })[
                key
              ],
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();

    const jwt = module.get(JwtService);
    userToken = await jwt.signAsync({
      sub: 'user-id',
      email: 'user@example.com',
      role: 'USER',
    });
    adminToken = await jwt.signAsync({
      sub: 'admin-id',
      email: 'admin@example.com',
      role: 'ADMIN',
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('documentação OpenAPI', () => {
    let document: ReturnType<typeof SwaggerModule.createDocument>;
    const operationOf = (route: Route) => {
      document ??= SwaggerModule.createDocument(
        app,
        new DocumentBuilder().addBearerAuth().build(),
      );
      const path = route.template.replace(/:(\w+)/g, '{$1}');
      return document.paths[path]?.[route.method];
    };

    it.each(protectedRoutes.map((r) => [r.label, r] as const))(
      '%s documenta Bearer e respostas 401/403',
      (_label, route) => {
        const operation = operationOf(route);
        expect(operation?.security).toEqual([{ bearer: [] }]);
        expect(Object.keys(operation?.responses ?? {})).toEqual(
          expect.arrayContaining(['401', '403']),
        );
      },
    );

    it.each(organizerRoutes.map((r) => [r.label, r] as const))(
      '%s documenta Bearer e respostas 401/403',
      (_label, route) => {
        const operation = operationOf(route);
        expect(operation?.security).toEqual([{ bearer: [] }]);
        const statuses = Object.keys(operation?.responses ?? {});
        expect(statuses).toEqual(expect.arrayContaining(['401', '403']));
        if (isResourceScoped(route)) expect(statuses).toContain('404');
      },
    );

    it.each(organizerOnlyRoutes.map((r) => [r.label, r] as const))(
      '%s documenta Bearer e respostas 401/403',
      (_label, route) => {
        const operation = operationOf(route);
        expect(operation?.security).toEqual([{ bearer: [] }]);
        expect(Object.keys(operation?.responses ?? {})).toEqual(
          expect.arrayContaining(['401', '403']),
        );
      },
    );

    it.each(authenticatedRoutes.map((r) => [r.label, r] as const))(
      '%s documenta Bearer e resposta 401',
      (_label, route) => {
        const operation = operationOf(route);
        expect(operation?.security).toEqual([{ bearer: [] }]);
        expect(Object.keys(operation?.responses ?? {})).toContain('401');
      },
    );

    it.each(publicRoutes.map((r) => [r.label, r] as const))(
      '%s não exige token',
      (_label, route) => {
        const operation = operationOf(route);
        expect(operation).toBeDefined();
        expect(operation?.security).toBeUndefined();
      },
    );
  });

  it('toda rota das listas existe nos controllers', () => {
    const labels = ROUTES.map((r) => r.label);
    for (const route of [
      ...PUBLIC_ROUTES,
      ...AUTHENTICATED_ROUTES,
      ...ORGANIZER_ROUTES,
      ...ORGANIZER_ONLY_ROUTES,
      ...PENDING_GOL_103_ROUTES,
    ])
      expect(labels).toContain(route);
    expect(protectedRoutes.length).toBeGreaterThan(0);
  });

  it.each([
    'GET /events/:eventId/tasks',
    'POST /events/:eventId/tasks',
    'GET /events/:eventId/expenses',
    'POST /events/:eventId/expenses',
  ])('%s não é mais só ADMIN (GOL-290)', (label) => {
    expect(protectedRoutes.map((r) => r.label)).not.toContain(label);
    expect(organizerRoutes.map((r) => r.label)).toContain(label);
  });

  it('GET /events/:eventId/planning/summary exige write como as despesas (GOL-297)', () => {
    const label = 'GET /events/:eventId/planning/summary';
    expect(organizerRoutes.map((r) => r.label)).toContain(label);
    expect(ORGANIZER_WRITE_ROUTES).toContain(label);
    expect(ORGANIZER_READ_ROUTES).not.toContain(label);
  });

  it('POST /events/:eventId/expenses/batch exige write como as despesas (GOL-305)', () => {
    const label = 'POST /events/:eventId/expenses/batch';
    expect(organizerRoutes.map((r) => r.label)).toContain(label);
    expect(ORGANIZER_WRITE_ROUTES).toContain(label);
    expect(ORGANIZER_READ_ROUTES).not.toContain(label);
  });

  it.each([
    'POST /events/:eventId/planning/ai/interview',
    'POST /events/:eventId/planning/ai/review',
    'POST /events/:eventId/planning/ai/schedule',
  ])('%s exige write como o planejamento (GOL-304, GOL-307)', (label) => {
    expect(organizerRoutes.map((r) => r.label)).toContain(label);
    expect(ORGANIZER_WRITE_ROUTES).toContain(label);
    expect(ORGANIZER_READ_ROUTES).not.toContain(label);
  });

  it.each([
    'GET /events/:eventId/installments',
    'GET /events/:eventId/expenses/:expenseId/installments',
    'POST /events/:eventId/expenses/:expenseId/installments',
    'PATCH /events/:eventId/expenses/:expenseId/installments/:id',
    'DELETE /events/:eventId/expenses/:expenseId/installments/:id',
  ])('%s exige write como as despesas (GOL-300)', (label) => {
    expect(organizerRoutes.map((r) => r.label)).toContain(label);
    expect(ORGANIZER_WRITE_ROUTES).toContain(label);
    expect(ORGANIZER_READ_ROUTES).not.toContain(label);
  });

  it.each([
    'PATCH /orders/:orderId/payments',
    'POST /orders/:orderId/tickets',
    'PATCH /tickets/:id',
    'PATCH /orders/:id',
  ])('%s é só ADMIN', (label) => {
    expect(protectedRoutes.map((r) => r.label)).toContain(label);
  });

  describe.each(publicRoutes.map((r) => [r.label, r] as const))(
    '%s (pública)',
    (_label, route) => {
      it('responde sem token', async () => {
        const response = await call(route);
        expect(response.status).toBeLessThan(300);
      });

      it('responde com token de USER', async () => {
        const response = await call(route, userToken);
        expect(response.status).toBeLessThan(300);
      });
    },
  );

  describe('eventos não publicados', () => {
    const eventService = () =>
      app.get(EventService) as unknown as {
        findAll: jest.Mock;
        findVisible: jest.Mock;
      };

    it('GET /events?status=draft sem token repassa o filtro sem usuário', async () => {
      await request(app.getHttpServer())
        .get('/events?status=draft')
        .expect(200);
      expect(eventService().findAll).toHaveBeenLastCalledWith(
        { status: 'draft' },
        undefined,
      );
    });

    it('GET /events com token de ADMIN repassa o ADMIN para o service', async () => {
      await request(app.getHttpServer())
        .get('/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(eventService().findAll).toHaveBeenLastCalledWith(
        {},
        expect.objectContaining({ role: 'ADMIN' }),
      );
    });

    it('GET /events/:id com token inválido dá 401 em vez da visão pública', async () => {
      await request(app.getHttpServer())
        .get(`/events/${ID}`)
        .set('Authorization', 'Bearer token-invalido')
        .expect(401);
    });

    const ticketTypeService = () =>
      app.get(TicketTypeService) as unknown as {
        findAll: jest.Mock;
        findVisible: jest.Mock;
      };

    it('GET /events/:eventId/ticket-types com token inválido dá 401', async () => {
      await request(app.getHttpServer())
        .get(`/events/${ID}/ticket-types`)
        .set('Authorization', 'Bearer token-invalido')
        .expect(401);
    });

    it('GET /events/:eventId/ticket-types/:id com token inválido dá 401', async () => {
      await request(app.getHttpServer())
        .get(`/events/${ID}/ticket-types/${ID}`)
        .set('Authorization', 'Bearer token-invalido')
        .expect(401);
    });

    it('GET /events/:eventId/ticket-types com token de ADMIN repassa o ADMIN para o service', async () => {
      await request(app.getHttpServer())
        .get(`/events/${ID}/ticket-types`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(ticketTypeService().findAll).toHaveBeenLastCalledWith(
        ID,
        expect.objectContaining({ role: 'ADMIN' }),
      );
    });

    it('GET /events/:eventId/ticket-types/:id com token de ADMIN repassa o ADMIN para o service', async () => {
      await request(app.getHttpServer())
        .get(`/events/${ID}/ticket-types/${ID}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(ticketTypeService().findVisible).toHaveBeenLastCalledWith(
        ID,
        ID,
        expect.objectContaining({ role: 'ADMIN' }),
      );
    });
  });

  describe.each(authenticatedRoutes.map((r) => [r.label, r] as const))(
    '%s (qualquer usuário logado)',
    (_label, route) => {
      it('401 sem token', async () => {
        await call(route).expect(401);
      });

      it('401 com token inválido', async () => {
        await call(route, 'token-invalido').expect(401);
      });

      it.each([
        ['USER', () => userToken],
        ['ADMIN', () => adminToken],
      ])('2xx com token de %s', async (_role, token) => {
        const response = await call(route, token());
        expect(response.status).toBeLessThan(300);
      });
    },
  );

  describe.each(organizerRoutes.map((r) => [r.label, r] as const))(
    '%s (ADMIN ou organizador)',
    (_label, route) => {
      const send = (token?: string) =>
        call(route, token).send({ organizerId: ID });
      const asMember = (permission?: string, role = 'member') => {
        membership.current = permission
          ? { role, permission, inviteStatus: 'accepted' }
          : undefined;
        return send(userToken);
      };
      const byEvent = isResourceScoped(route);
      const needsManage = ORGANIZER_MANAGE_ROUTES.includes(route.label);
      const readOnlyAllowed = ORGANIZER_READ_ROUTES.includes(route.label);

      afterEach(() => {
        membership.current = undefined;
      });

      it('401 sem token', async () => {
        await send().expect(401);
      });

      it('401 com token inválido', async () => {
        await send('token-invalido').expect(401);
      });

      it(`${byEvent ? '404' : '403'} para USER sem vínculo com a organização`, async () => {
        await asMember(undefined).expect(byEvent ? 404 : 403);
      });

      if (readOnlyAllowed) {
        it('2xx para membro só leitura', async () => {
          const response = await asMember('read_only');
          expect(response.status).toBeLessThan(300);
        });
      } else {
        it('403 para membro só leitura', async () => {
          await asMember('read_only').expect(403);
        });
      }

      if (needsManage) {
        it('403 para membro com permissão full que não é administrador', async () => {
          await asMember('full').expect(403);
        });

        it('2xx para administrador da organização', async () => {
          const response = await asMember('full', 'admin');
          expect(response.status).toBeLessThan(300);
        });
      } else {
        it('2xx para membro com permissão full', async () => {
          const response = await asMember('full');
          expect(response.status).toBeLessThan(300);
        });
      }

      it('2xx com token de ADMIN, sem vínculo', async () => {
        const response = await send(adminToken);
        expect(response.status).toBeLessThan(300);
      });
    },
  );

  describe.each(organizerOnlyRoutes.map((r) => [r.label, r] as const))(
    '%s (ADMIN ou membro de organização)',
    (_label, route) => {
      afterEach(() => {
        membership.current = undefined;
      });

      it('401 sem token', async () => {
        await call(route).expect(401);
      });

      it('401 com token inválido', async () => {
        await call(route, 'token-invalido').expect(401);
      });

      it('403 para USER sem organização ativa', async () => {
        await call(route, userToken).expect(403);
      });

      it('2xx para membro de organização', async () => {
        membership.current = {
          role: 'member',
          permission: 'full',
          inviteStatus: 'accepted',
        };
        const response = await call(route, userToken);
        expect(response.status).toBeLessThan(300);
      });

      it('2xx com token de ADMIN', async () => {
        const response = await call(route, adminToken);
        expect(response.status).toBeLessThan(300);
      });
    },
  );

  describe.each(protectedRoutes.map((r) => [r.label, r] as const))(
    '%s (só ADMIN)',
    (_label, route) => {
      it('401 sem token', async () => {
        await call(route).expect(401);
      });

      it('401 com token inválido', async () => {
        await call(route, 'token-invalido').expect(401);
      });

      it('403 com token de USER', async () => {
        await call(route, userToken).expect(403);
      });

      it('2xx com token de ADMIN', async () => {
        const response = await call(route, adminToken);
        expect(response.status).toBeLessThan(300);
      });
    },
  );
});
