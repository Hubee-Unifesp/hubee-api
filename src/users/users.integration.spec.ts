import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PGlite } from '@electric-sql/pglite';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { DRIZZLE } from '../database/database.constants';
import * as schema from '../database/schema';
import { OrderService } from '../order/order.service';
import { TicketController } from '../ticket/ticket.controller';
import { TicketService } from '../ticket/ticket.service';
import { PNG_SIGNATURE } from '../common/validation/image-upload';

const VALID_CPF = '52998224725';
const OTHER_VALID_CPF = '11144477735';

describe('Users /me e controle de acesso (Postgres em memória)', () => {
  let app: INestApplication;
  let pg: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let jwt: JwtService;
  let adminToken: string;

  const http = () => request(app.getHttpServer());

  async function register(email: string, password = 'secret123') {
    const response = await http()
      .post('/auth/register')
      .send({ fullName: 'Pessoa Teste', email, password })
      .expect(201);
    return {
      id: response.body.user.id as string,
      token: response.body.access_token as string,
    };
  }

  beforeAll(async () => {
    pg = new PGlite();
    for (const migration of [
      '0000_lyrical_spencer_smythe',
      '0001_authentication_base',
      '0006_user_avatar_url',
      '0010_uneven_mongoose',
    ]) {
      await pg.exec(
        readFileSync(`src/database/migrations/${migration}.sql`, 'utf8'),
      );
    }
    db = drizzle(pg, { schema });
    const module = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'test-secret',
          signOptions: { expiresIn: '1d' },
        }),
      ],
      controllers: [AuthController, UsersController, TicketController],
      providers: [
        AuthService,
        UsersService,
        { provide: DRIZZLE, useValue: db },
        {
          provide: OrderService,
          useValue: { findAll: () => [], findAllWithDetails: () => [] },
        },
        { provide: TicketService, useValue: { findAllByHolder: () => [] } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    jwt = module.get(JwtService);

    const [admin] = await db
      .insert(schema.users)
      .values({
        fullName: 'Admin',
        email: 'admin@example.com',
        password: 'hash',
        role: 'ADMIN',
      })
      .returning();
    adminToken = await jwt.signAsync({
      sub: admin.id,
      email: admin.email,
      role: 'ADMIN',
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.close();
  });

  describe('GET /users/me — organizações', () => {
    it('lista só as organizações com convite aceito e o nível de cada uma', async () => {
      const { id, token } = await register('organizador@example.com');
      const [atletica, bateria, centro, rejeitou] = await db
        .insert(schema.organizations)
        .values([
          { name: 'Atlética' },
          { name: 'Bateria' },
          { name: 'Centro Acadêmico' },
          { name: 'Diretório' },
        ])
        .returning();
      await db.insert(schema.organizationUsers).values([
        {
          orgId: atletica.id,
          userId: id,
          role: 'admin',
          permission: 'full',
          inviteStatus: 'accepted',
        },
        {
          orgId: bateria.id,
          userId: id,
          role: 'member',
          permission: 'read_only',
          inviteStatus: 'accepted',
        },
        {
          orgId: centro.id,
          userId: id,
          role: 'member',
          permission: 'full',
          inviteStatus: 'pending',
        },
        {
          orgId: rejeitou.id,
          userId: id,
          role: 'member',
          permission: 'full',
          inviteStatus: 'rejected',
        },
      ]);

      const expected = [
        {
          orgId: atletica.id,
          organizationName: 'Atlética',
          role: 'admin',
          permission: 'full',
          level: 'manage',
        },
        {
          orgId: bateria.id,
          organizationName: 'Bateria',
          role: 'member',
          permission: 'read_only',
          level: 'read',
        },
      ];
      for (const path of ['/users/me', '/auth/me']) {
        const response = await http()
          .get(path)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        expect(response.body.organizations).toEqual(expected);
      }

      const updated = await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ fullName: 'Organizador' })
        .expect(200);
      expect(updated.body.organizations).toEqual(expected);
    });

    it('devolve lista vazia para quem não é membro de nenhuma organização', async () => {
      const { token } = await register('comprador@example.com');
      const response = await http()
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(response.body.organizations).toEqual([]);
    });
  });

  describe('PATCH /users/me', () => {
    it('completa o perfil com CPF e nascimento válidos', async () => {
      const { id, token } = await register('completa@example.com');
      const before = await http()
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(before.body).toMatchObject({ id, profileComplete: false });

      const response = await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf: VALID_CPF, birthDate: '1990-05-20' })
        .expect(200);
      expect(response.body).toMatchObject({
        id,
        cpf: VALID_CPF,
        birthDate: '1990-05-20',
        profileComplete: true,
      });
      expect(response.body).not.toHaveProperty('password');
      expect(response.body).not.toHaveProperty('deletedAt');

      const me = await http()
        .get('/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(me.body.profileComplete).toBe(true);
    });

    it('edita nome, e-mail e telefone sem completar o perfil', async () => {
      const { token } = await register('edita@example.com');
      const response = await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({
          fullName: ' Nome Novo ',
          email: ' EDITADO@Example.com ',
          phone: '11999999999',
        })
        .expect(200);
      expect(response.body).toMatchObject({
        fullName: 'Nome Novo',
        email: 'editado@example.com',
        phone: '11999999999',
        profileComplete: false,
      });
    });

    it('recusa CPF com dígito verificador inválido', async () => {
      const { token } = await register('cpf-invalido@example.com');
      const response = await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf: '52998224724' })
        .expect(400);
      expect(response.body.message).toContain('CPF inválido');
    });

    it('recusa CPF já usado por outra conta ativa com 409', async () => {
      const { token } = await register('cpf-duplicado@example.com');
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf: VALID_CPF })
        .expect(409);
    });

    it('responde 409, e não 500, quando o banco recusa o CPF pela constraint única', async () => {
      const cpf = '12345678909';
      const excluded = await register('cpf-excluido@example.com');
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${excluded.token}`)
        .send({ cpf })
        .expect(200);
      await pg.query(
        `UPDATE "users" SET "deleted_at" = now() WHERE "id" = $1`,
        [excluded.id],
      );
      await pg.exec(`
        DROP INDEX "users_cpf_unique";
        ALTER TABLE "users" ADD CONSTRAINT "users_cpf_unique" UNIQUE ("cpf");
      `);

      try {
        const { token } = await register('cpf-reaproveitado@example.com');
        const response = await http()
          .patch('/users/me')
          .set('Authorization', `Bearer ${token}`)
          .send({ cpf, birthDate: '1990-05-20' })
          .expect(409);
        expect(response.body.message).toBe('E-mail ou CPF já cadastrados.');
      } finally {
        await pg.exec(`
          ALTER TABLE "users" DROP CONSTRAINT "users_cpf_unique";
          CREATE UNIQUE INDEX "users_cpf_unique" ON "users" USING btree ("cpf") WHERE "users"."deleted_at" is null;
        `);
      }
    });

    it('recusa e-mail de outra conta ativa com 409', async () => {
      await register('email-ocupado@example.com');
      const { token } = await register('email-novo@example.com');
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'email-ocupado@example.com' })
        .expect(409);
    });

    it('não permite alterar um CPF já preenchido', async () => {
      const { token } = await register('cpf-fixo@example.com');
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf: OTHER_VALID_CPF })
        .expect(200);
      const response = await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf: '39053344705' })
        .expect(400);
      expect(response.body.message).toBe('CPF não pode ser alterado');

      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf: OTHER_VALID_CPF, fullName: 'Mesmo CPF' })
        .expect(200);
    });

    it('recusa data de nascimento no futuro', async () => {
      const { token } = await register('futuro@example.com');
      const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
      const response = await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ birthDate: tomorrow })
        .expect(400);
      expect(response.body.message).toContain(
        'A data de nascimento não pode estar no futuro',
      );
    });

    it.each([
      { role: 'ADMIN' },
      { status: 'ACTIVE' },
      { password: 'novasenha' },
      { signupIntent: 'BUY' },
    ])('recusa campo não editável %j', async (body) => {
      const { token } = await register(
        `campo-${Object.keys(body)[0]}@example.com`,
      );
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send(body)
        .expect(400);
    });

    it('exige token', async () => {
      await http().patch('/users/me').send({ fullName: 'X' }).expect(401);
    });
  });

  describe('PATCH /users/me/avatar', () => {
    it('salva a foto de perfil como Data URI e retorna no perfil do usuário', async () => {
      const { token } = await register('avatar@example.com');
      const imageBuffer = Buffer.concat([
        PNG_SIGNATURE,
        Buffer.from('fake-png-content'),
      ]);
      const expectedDataUri = `data:image/png;base64,${imageBuffer.toString('base64')}`;

      const response = await http()
        .patch('/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', imageBuffer, {
          filename: 'avatar.png',
          contentType: 'image/png',
        })
        .expect(200);

      expect(response.body.avatarUrl).toBe(expectedDataUri);

      const me = await http()
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(me.body.avatarUrl).toBe(expectedDataUri);
    });

    it('retorna 400 quando nenhum arquivo é enviado', async () => {
      const { token } = await register('sem-avatar@example.com');
      const response = await http()
        .patch('/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
      expect(response.body.message).toBe('Arquivo de imagem é obrigatório.');
    });

    it('retorna 400 para formato de arquivo inválido', async () => {
      const { token } = await register('avatar-invalido@example.com');
      const response = await http()
        .patch('/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from('gif-data'), {
          filename: 'avatar.gif',
          contentType: 'image/gif',
        })
        .expect(400);
      expect(response.body.message).toBe(
        'Formato inválido. Use uma imagem .jpg, .png ou .jpeg.',
      );
    });

    it('retorna 400 quando o arquivo excede 2MB', async () => {
      const { token } = await register('avatar-grande@example.com');
      const oversized = Buffer.alloc(2 * 1024 * 1024 + 1, 1);
      const response = await http()
        .patch('/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', oversized, {
          filename: 'avatar.jpg',
          contentType: 'image/jpeg',
        })
        .expect(400);
      expect(response.body.message).toBe('A imagem deve ter no máximo 2MB.');
    });

    it('exige token', async () => {
      await http().patch('/users/me/avatar').expect(401);
    });
  });

  describe('PATCH /users/me/password', () => {
    it('recusa senha atual incorreta com 401', async () => {
      const { token } = await register('senha-errada@example.com');
      await http()
        .patch('/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: 'errada', newPassword: 'nova1234' })
        .expect(401);
      await http()
        .post('/auth/login')
        .send({ email: 'senha-errada@example.com', password: 'secret123' })
        .expect(200);
    });

    it('troca a senha (inclusive com até 72 caracteres): só a nova funciona no login seguinte', async () => {
      const { token } = await register('troca@example.com');
      const longPassword = 'n'.repeat(72);
      await http()
        .patch('/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: 'secret123', newPassword: longPassword })
        .expect(204);
      await http()
        .post('/auth/login')
        .send({ email: 'troca@example.com', password: 'secret123' })
        .expect(401);
      await http()
        .post('/auth/login')
        .send({ email: 'troca@example.com', password: longPassword })
        .expect(200);
    });

    it.each([
      { currentPassword: 'secret123' },
      { currentPassword: 'secret123', newPassword: 'curta12' },
      { currentPassword: 'secret123', newPassword: 'x'.repeat(73) },
      { newPassword: 'nova1234' },
    ])('recusa payload inválido %j', async (body) => {
      const { token } = await register(
        `senha-payload-${Object.keys(body).length}-${body.newPassword?.length ?? 'x'}@example.com`,
      );
      await http()
        .patch('/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send(body)
        .expect(400);
    });
  });

  describe('DELETE /users/me', () => {
    it('exclui a conta logicamente e o login passa a falhar', async () => {
      const { id, token } = await register('exclui@example.com');
      await http()
        .delete('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(204);
      await http()
        .post('/auth/login')
        .send({ email: 'exclui@example.com', password: 'secret123' })
        .expect(401);
      const [row] = await pg
        .query<{
          deleted_at: Date | null;
          status: string;
        }>('SELECT deleted_at, status FROM users WHERE id = $1', [id])
        .then((result) => result.rows);
      expect(row.deleted_at).not.toBeNull();
      expect(row.status).toBe('INACTIVE');
    });

    it('invalida o token JWT após DELETE /users/me em GET /users/me/orders, GET /users/me/tickets, GET /users/me e GET /auth/me', async () => {
      const { token } = await register('token-revogado@example.com');

      await http()
        .get('/users/me/orders')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      await http()
        .get('/users/me/tickets')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      await http()
        .delete('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(204);

      for (const path of [
        '/users/me/orders',
        '/users/me/tickets',
        '/users/me',
        '/auth/me',
      ]) {
        await http()
          .get(path)
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
      }
    });

    it.each(['INACTIVE', 'BLOCKED'])(
      'rejeita o token JWT com 401 quando a conta passa para status %s',
      async (status) => {
        const { id, token } = await register(
          `status-${status.toLowerCase()}@example.com`,
        );

        await pg.query('UPDATE users SET status = $1 WHERE id = $2', [
          status,
          id,
        ]);

        for (const path of ['/users/me/orders', '/users/me/tickets']) {
          await http()
            .get(path)
            .set('Authorization', `Bearer ${token}`)
            .expect(401);
        }
      },
    );

    it('exclui a conta e libera e-mail e CPF para novo cadastro', async () => {
      const email = 'libera@example.com';
      const cpf = '39053344705';
      const { token } = await register(email);
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ cpf })
        .expect(200);
      await http()
        .delete('/users/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(204);

      const again = await http()
        .post('/auth/register')
        .send({ fullName: 'Fulano', email, password: 'secret123' })
        .expect(201);
      await http()
        .patch('/users/me')
        .set('Authorization', `Bearer ${again.body.access_token}`)
        .send({ cpf })
        .expect(200);
    });
  });

  describe('rotas administrativas', () => {
    let user: { id: string; token: string };

    beforeAll(async () => {
      user = await register('comum@example.com');
    });

    it.each([
      ['get', '/users'],
      ['post', '/users'],
      ['get', '/users/:id'],
      ['patch', '/users/:id'],
      ['delete', '/users/:id'],
    ] as const)('%s %s responde 401 sem token', async (method, path) => {
      await http()[method](path.replace(':id', user.id)).expect(401);
    });

    it.each([
      ['get', '/users'],
      ['post', '/users'],
      ['get', '/users/:id'],
      ['patch', '/users/:id'],
      ['delete', '/users/:id'],
    ] as const)('%s %s responde 403 para USER', async (method, path) => {
      await http()
        [method](path.replace(':id', user.id))
        .set('Authorization', `Bearer ${user.token}`)
        .send({ fullName: 'Hacker' })
        .expect(403);
    });

    it('ADMIN acessa a listagem e o detalhe no formato do UserResponseDto', async () => {
      const userResponseKeys = [
        'avatarUrl',
        'birthDate',
        'cpf',
        'createdAt',
        'email',
        'fullName',
        'id',
        'phone',
        'role',
        'signupIntent',
        'status',
        'updatedAt',
      ];
      const list = await http()
        .get('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(list.body.map((u: { id: string }) => u.id)).toContain(user.id);
      for (const item of list.body) {
        expect(Object.keys(item).sort()).toEqual(userResponseKeys);
      }
      const detail = await http()
        .get(`/users/${user.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(Object.keys(detail.body).sort()).toEqual(userResponseKeys);
    });

    it('sincroniza a role a partir do banco mesmo com token emitido antes da alteração', async () => {
      const { id, token } = await register('role-sync@example.com');

      await http()
        .get('/users')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await pg.query("UPDATE users SET role = 'ADMIN' WHERE id = $1", [id]);

      await http()
        .get('/users')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    });

    it('rotas /me não são capturadas por /:id', async () => {
      const response = await http()
        .get('/users/me')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(response.body.email).toBe('admin@example.com');
    });
  });
});
