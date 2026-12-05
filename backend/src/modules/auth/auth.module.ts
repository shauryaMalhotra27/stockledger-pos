import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Global,
  Injectable,
  Module,
  Post,
  Req,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/http';
import { PrismaService } from '../../core/prisma/prisma.module';

export interface PosUser {
  sub: string;
  organizationId: string;
  email: string;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'INVENTORY_CLERK' | 'ACCOUNTANT';
  branchIds: string[];
}

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Array<PosUser['role']>) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const hdr = req.headers.authorization as string | undefined;
    if (!hdr?.startsWith('Bearer ')) throw new UnauthorizedException({ error: 'UNAUTHORIZED', message: 'Missing token' });
    try {
      req.user = this.jwt.verify<PosUser>(hdr.slice(7).trim(), {
        secret: process.env.JWT_SECRET || 'stockledger-dev-access-secret-32chars-min',
      });
      return true;
    } catch {
      throw new UnauthorizedException({ error: 'UNAUTHORIZED', message: 'Invalid token' });
    }
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Array<PosUser['role']>>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!required?.length) return true;
    const u = ctx.switchToHttp().getRequest().user as PosUser | undefined;
    if (!u || !required.includes(u.role)) throw new ForbiddenException({ error: 'FORBIDDEN_ROLE', message: 'Role forbidden' });
    return true;
  }
}

const LoginSchema = z.object({ email: z.string().email(), password: z.string().min(6) });

@Controller()
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  @Post('auth/login')
  async login(@Body(new ZodValidationPipe(LoginSchema)) b: z.infer<typeof LoginSchema>) {
    const user = await this.prisma.user.findUnique({
      where: { email: b.email.toLowerCase() },
      include: { branches: { include: { branch: true } } },
    });
    if (!user || !(await bcrypt.compare(b.password, user.passwordHash))) {
      throw new UnauthorizedException({ error: 'UNAUTHORIZED', message: 'Invalid credentials' });
    }
    const branches = user.branches.map((ub) => ub.branch);
    const payload: PosUser = {
      sub: user.id,
      organizationId: user.organizationId,
      email: user.email,
      role: user.role,
      branchIds: branches.map((br) => br.id),
    };
    const accessToken = this.jwt.sign(payload, {
      secret: process.env.JWT_SECRET || 'stockledger-dev-access-secret-32chars-min',
      expiresIn: '2h',
    });
    return {
      accessToken,
      user: {
        id: user.id,
        organizationId: user.organizationId,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        branches,
      },
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get('auth/me')
  async me(@Req() req: { user: PosUser }) {
    const user = await this.prisma.user.findUnique({
      where: { id: req.user.sub },
      include: { branches: { include: { branch: true } } },
    });
    return {
      id: user?.id,
      organizationId: user?.organizationId,
      email: user?.email,
      fullName: user?.fullName,
      role: user?.role,
      branches: user?.branches.map((b) => b.branch) || [],
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get('branches')
  listBranches(@Req() req: { user: PosUser }) {
    return this.prisma.branch.findMany({
      where: { organizationId: req.user.organizationId, isActive: true },
      orderBy: { code: 'asc' },
    });
  }
}

@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [JwtAuthGuard, RolesGuard],
  exports: [JwtAuthGuard, RolesGuard, JwtModule],
})
export class AuthModule {}
