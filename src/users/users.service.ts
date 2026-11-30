import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
  Inject,
} from '@nestjs/common';
import {
  type ImageUploadFile,
  validateImageUpload,
} from '../common/validation/image-upload';
import { normalizeEmail } from '../common/validation/normalize-email';
import { eq, or, and, isNull, ne } from 'drizzle-orm';
import { users } from '../database/schema';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import * as bcrypt from 'bcrypt';
import { DRIZZLE } from '../database/database.constants';
import { findUserOrganizations } from '../auth/organization-membership';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../common/database/pg-error';

const DUPLICATE_USER_MESSAGE = 'E-mail ou CPF já cadastrados.';

function rethrowAsConflict(error: unknown): never {
  if (pgErrorCode(error) === PG_UNIQUE_VIOLATION) {
    throw new ConflictException(DUPLICATE_USER_MESSAGE);
  }
  throw error;
}

@Injectable()
export class UsersService {
  constructor(@Inject(DRIZZLE) private readonly db: any) {}

  async create(data: CreateUserDto) {
    data = { ...data, email: normalizeEmail(data.email) };
    const existingUser = await this.db
      .select()
      .from(users)
      .where(
        and(
          data.cpf
            ? or(eq(users.email, data.email), eq(users.cpf, data.cpf))
            : eq(users.email, data.email),
          isNull(users.deletedAt),
        ),
      );

    if (existingUser.length > 0) {
      throw new ConflictException(DUPLICATE_USER_MESSAGE);
    }

    const hashedPassword = await bcrypt.hash(data.password, 10);

    const [newUser] = await this.db
      .insert(users)
      .values({
        ...data,
        role: 'USER',
        password: hashedPassword,
        birthDate: data.birthDate
          ? new Date(data.birthDate).toISOString().split('T')[0]
          : undefined,
      })
      .returning()
      .catch(rethrowAsConflict);

    return newUser;
  }

  async findAll() {
    return this.db.select().from(users).where(isNull(users.deletedAt));
  }

  async findOne(id: string) {
    const [user] = await this.db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)));

    if (!user) throw new NotFoundException('Usuário não encontrado.');

    return user;
  }

  async findActiveUser(id: string) {
    const [user] = await this.db
      .select()
      .from(users)
      .where(
        and(
          eq(users.id, id),
          isNull(users.deletedAt),
          eq(users.status, 'ACTIVE'),
        ),
      );

    return user ?? null;
  }

  async findMe(id: string) {
    return this.toMe(await this.findOne(id));
  }

  async findByEmail(email: string) {
    const [user] = await this.db
      .select()
      .from(users)
      .where(
        and(eq(users.email, normalizeEmail(email)), isNull(users.deletedAt)),
      );
    return user;
  }

  async update(id: string, data: UpdateUserDto) {
    if (data.email !== undefined) {
      data = { ...data, email: normalizeEmail(data.email) };
    }
    await this.findOne(id);

    if (data.email || data.cpf) {
      const conflictConditions = [
        data.email ? eq(users.email, data.email) : undefined,
        data.cpf ? eq(users.cpf, data.cpf) : undefined,
      ].filter((c) => c !== undefined);

      const conflictingUser = await this.db
        .select()
        .from(users)
        .where(
          and(
            or(...conflictConditions),
            isNull(users.deletedAt),
            ne(users.id, id),
          ),
        );

      if (conflictingUser.length > 0) {
        throw new ConflictException(DUPLICATE_USER_MESSAGE);
      }
    }

    const updateData: any = { ...data, updatedAt: new Date() };

    if (data.password) {
      updateData.password = await bcrypt.hash(data.password, 10);
    }
    if (data.birthDate) {
      updateData.birthDate = new Date(data.birthDate)
        .toISOString()
        .split('T')[0];
    }
    const [updatedUser] = await this.db
      .update(users)
      .set(updateData)
      .where(eq(users.id, id))
      .returning()
      .catch(rethrowAsConflict);

    return updatedUser;
  }

  async remove(id: string): Promise<void> {
    await this.findOne(id);
    await this.db
      .update(users)
      .set({ deletedAt: new Date(), status: 'INACTIVE' })
      .where(eq(users.id, id));
  }

  async updateMe(id: string, data: UpdateMeDto) {
    if (data.cpf !== undefined) {
      const current = await this.findOne(id);
      if (current.cpf && current.cpf !== data.cpf) {
        throw new BadRequestException('CPF não pode ser alterado');
      }
    }
    return this.toMe(await this.update(id, data));
  }

  async updateAvatar(id: string, file?: ImageUploadFile) {
    const { mimetype, buffer } = validateImageUpload(file);

    await this.findOne(id);

    const avatarUrl = `data:${mimetype};base64,${buffer.toString('base64')}`;

    const [updatedUser] = await this.db
      .update(users)
      .set({ avatarUrl, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    return this.toMe(updatedUser);
  }

  async changePassword(id: string, data: ChangePasswordDto): Promise<void> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)));
    if (!user) throw new NotFoundException('Usuário não encontrado.');

    const isMatch = await bcrypt.compare(data.currentPassword, user.password);
    if (!isMatch) throw new UnauthorizedException('Senha atual incorreta');

    await this.db
      .update(users)
      .set({
        password: await bcrypt.hash(data.newPassword, 10),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));
  }

  /** Dados da sessão: perfil completo e organizações em que o usuário é membro. */
  private async toMe<
    T extends { id: string; cpf: string | null; birthDate: string | null },
  >(user: T) {
    return {
      ...user,
      profileComplete: Boolean(user.cpf && user.birthDate),
      organizations: await findUserOrganizations(this.db, user.id),
    };
  }
}
