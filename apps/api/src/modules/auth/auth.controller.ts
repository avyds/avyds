import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { ApiJwtAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import {
  RATE_LIMIT_BLOCK_DURATION_MS,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMITS,
} from '../rate-limit/rate-limit.constants';
import type { AuthenticatedUser } from './auth.types';
import { SessionSummary } from './auth.types';
import { AuthService } from './auth.service';
import {
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from './auth.constants';
import { CurrentUser } from './decorators/current-user.decorator';
import { JwtOnly } from './decorators/jwt-only.decorator';
import { Public } from './decorators/public.decorator';
import { ChangeEmailDto } from './dto/change-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { TokenDto } from './dto/token.dto';
import type { PublicUser } from '../users/users.types';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

interface AuthSessionResponse {
  user: PublicUser;
  accessToken: string;
}

interface RegisterVerificationResponse {
  user: PublicUser;
  requiresEmailVerification: true;
}

type RegisterResponse = AuthSessionResponse | RegisterVerificationResponse;

interface RefreshResponse {
  accessToken: string;
}

const AUTH_SESSION_EXAMPLE = {
  user: {
    id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    email: 'user@example.com',
    displayName: null,
    role: 'USER',
    emailVerifiedAt: null,
    createdAt: '2026-11-17T10:00:00.000Z',
  },
  accessToken: '<access-token>',
};

const REGISTER_VERIFICATION_EXAMPLE = {
  user: AUTH_SESSION_EXAMPLE.user,
  requiresEmailVerification: true,
};

const ACCESS_TOKEN_EXAMPLE = { accessToken: '<access-token>' };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('register')
  @Public()
  @Throttle({
    default: {
      limit: RATE_LIMITS.register,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Register a user',
    description:
      'Creates the account and its free subscription and sends a non-blocking verification email when mail is configured. With REQUIRE_VERIFIED_EMAIL=true it returns the user with requiresEmailVerification: true and starts no session (no access token, no refresh cookie); the user verifies the email and then logs in. With the flag off it returns a short-lived access token and sets the HttpOnly refresh cookie.',
  })
  @ApiBody({ type: RegisterDto })
  @ApiCreatedResponse({
    description:
      'Account created. The body is a session when REQUIRE_VERIFIED_EMAIL=false, or a verification-required response when it is true.',
    examples: {
      session: {
        summary: 'REQUIRE_VERIFIED_EMAIL=false: session started',
        value: AUTH_SESSION_EXAMPLE,
      },
      verificationRequired: {
        summary: 'REQUIRE_VERIFIED_EMAIL=true: verify the email, then log in',
        value: REGISTER_VERIFICATION_EXAMPLE,
      },
    },
  })
  @ApiErrorResponse(
    400,
    'INVALID_REQUEST',
    'validation failed',
    'Invalid registration payload.',
    { validation: ['email must be an email'] },
  )
  @ApiErrorResponse(
    409,
    'CONFLICT',
    'email already registered',
    'An account with this email already exists.',
  )
  @ApiErrorResponse(
    429,
    'RATE_LIMITED',
    'too many requests',
    'Registration rate limit exceeded.',
  )
  async register(
    @Body() dto: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RegisterResponse> {
    const result = await this.authService.register(
      dto,
      this.getUserAgent(request),
    );

    if ('accessToken' in result) {
      this.setRefreshCookie(response, result.refreshToken);

      return {
        user: result.user,
        accessToken: result.accessToken,
      };
    }

    return {
      user: result.user,
      requiresEmailVerification: true,
    };
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: RATE_LIMITS.login,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Log in',
    description:
      'Verifies credentials, returns a short-lived access token and rotates the HttpOnly refresh cookie.',
  })
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({
    description: 'Credentials accepted and session started.',
    schema: { example: AUTH_SESSION_EXAMPLE },
  })
  @ApiErrorResponse(
    400,
    'INVALID_REQUEST',
    'validation failed',
    'Invalid login payload.',
    { validation: ['email must be an email'] },
  )
  @ApiErrorResponse(
    401,
    'UNAUTHORIZED',
    'invalid email or password',
    'Credentials were rejected.',
  )
  @ApiErrorResponse(
    403,
    'ACCOUNT_DISABLED',
    'account is disabled',
    'The account has been disabled by an administrator.',
  )
  @ApiErrorResponse(
    429,
    'RATE_LIMITED',
    'too many requests',
    'Login rate limit exceeded.',
  )
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionResponse> {
    const session = await this.authService.login(
      dto,
      this.getUserAgent(request),
    );
    this.setRefreshCookie(response, session.refreshToken);

    return {
      user: session.user,
      accessToken: session.accessToken,
    };
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('refresh-cookie')
  @ApiOperation({
    summary: 'Refresh the access token',
    description:
      'Uses the HttpOnly refresh cookie (path /api/auth), rotates the refresh token and returns a new access token. The cookie is never accepted as a bearer credential.',
  })
  @ApiOkResponse({
    description: 'Access token refreshed.',
    schema: { example: ACCESS_TOKEN_EXAMPLE },
  })
  @ApiErrorResponse(
    401,
    'UNAUTHORIZED',
    'invalid refresh token',
    'The refresh cookie is missing, expired or revoked.',
  )
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RefreshResponse> {
    const session = await this.authService.refresh(
      this.getRefreshToken(request),
      this.getUserAgent(request),
    );
    this.setRefreshCookie(response, session.refreshToken);

    return { accessToken: session.accessToken };
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth('refresh-cookie')
  @ApiOperation({
    summary: 'Log out',
    description:
      'Revokes the refresh token from the HttpOnly cookie and clears the cookie. Always returns 204, even when no session is present.',
  })
  @ApiNoContentResponse({ description: 'Session revoked (no response body).' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logout(this.getRefreshToken(request));
    this.clearRefreshCookie(response);
  }

  @Post('password/change')
  @JwtOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiJwtAuth()
  @Throttle({
    default: {
      limit: RATE_LIMITS.passwordChange,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Change the current password',
    description:
      'Requires the current password. Other sessions are revoked, pending reset/email-change links are invalidated, and the current refresh cookie is kept. API keys stay active.',
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiNoContentResponse({ description: 'Password changed.' })
  @ApiStandardErrors()
  async changePassword(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const user = this.requireUser(currentUser);

    // The cookie path is /api/auth, so it is present on this endpoint.
    await this.authService.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
      this.getRefreshToken(request),
    );
    // Keep the current browser session; other sessions were revoked.
    response.setHeader('Cache-Control', 'no-store');
  }

  @Post('password/forgot')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({
    default: {
      limit: RATE_LIMITS.passwordForgot,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Request a password reset email',
    description:
      'Always returns 202 so account existence is not revealed. A reset link is sent only when the account exists and is active.',
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiAcceptedResponse({
    description: 'Request accepted.',
    schema: { example: { status: 'accepted' } },
  })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ status: 'accepted' }> {
    await this.authService.requestPasswordReset(dto.email);

    return { status: 'accepted' };
  }

  @Post('password/reset')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({
    default: {
      limit: RATE_LIMITS.passwordReset,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Reset a password with an email token',
    description:
      'Consumes a single-use reset token, revokes every refresh session and every active API key, and invalidates pending reset/email-change links.',
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiNoContentResponse({ description: 'Password reset.' })
  @ApiErrorResponse(
    400,
    'INVALID_TOKEN',
    'token is invalid or expired',
    'The reset token is invalid, expired or already used.',
  )
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.resetPassword(dto.token, dto.newPassword);
    this.clearRefreshCookie(response);
  }

  @Post('email/verify')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({
    default: {
      limit: RATE_LIMITS.emailVerify,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Verify an email address',
    description: 'Consumes a single-use email verification token.',
  })
  @ApiBody({ type: TokenDto })
  @ApiNoContentResponse({ description: 'Email verified.' })
  async verifyEmail(@Body() dto: TokenDto): Promise<void> {
    await this.authService.verifyEmail(dto.token);
  }

  @Post('email/verify/resend')
  @JwtOnly()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiJwtAuth()
  @Throttle({
    default: {
      limit: RATE_LIMITS.emailVerifyResend,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Resend the verification email',
    description:
      'Issues a fresh verification token and invalidates the previous one.',
  })
  @ApiAcceptedResponse({ description: 'Verification email requested.' })
  @ApiStandardErrors()
  async resendVerification(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
  ): Promise<{ status: 'accepted' }> {
    const user = this.requireUser(currentUser);
    await this.authService.requestEmailVerification(user.id);

    return { status: 'accepted' };
  }

  @Post('email/change')
  @JwtOnly()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiJwtAuth()
  @Throttle({
    default: {
      limit: RATE_LIMITS.emailChange,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Request an email change',
    description:
      'Requires the current password and sends a confirmation link to the new address. The email is not changed until that link is consumed.',
  })
  @ApiBody({ type: ChangeEmailDto })
  @ApiAcceptedResponse({ description: 'Email change requested.' })
  @ApiStandardErrors()
  async requestEmailChange(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: ChangeEmailDto,
  ): Promise<{ status: 'accepted' }> {
    const user = this.requireUser(currentUser);
    await this.authService.requestEmailChange(
      user.id,
      dto.currentPassword,
      dto.newEmail,
    );

    return { status: 'accepted' };
  }

  @Post('email/change/confirm')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({
    default: {
      limit: RATE_LIMITS.emailChange,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Confirm an email change',
    description:
      'Consumes a single-use token sent to the new address, changes the email, revokes all sessions, and invalidates pending reset/email-change links. API keys stay active.',
  })
  @ApiBody({ type: TokenDto })
  @ApiNoContentResponse({ description: 'Email changed.' })
  async confirmEmailChange(
    @Body() dto: TokenDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.confirmEmailChange(dto.token);
    this.clearRefreshCookie(response);
  }

  @Get('sessions')
  @JwtOnly()
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'List active sessions',
    description:
      'Returns active refresh-session families. The current browser session is marked with `current: true`.',
  })
  @ApiOkResponse({ description: 'Active sessions.' })
  @ApiStandardErrors()
  async listSessions(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Req() request: Request,
  ): Promise<{ sessions: SessionSummary[] }> {
    const user = this.requireUser(currentUser);
    const sessions = await this.authService.listSessions(
      user.id,
      this.getRefreshToken(request),
    );

    return { sessions };
  }

  @Delete('sessions/:sessionId')
  @JwtOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'Revoke a session',
    description:
      'Revokes all refresh tokens belonging to one session family owned by the current user.',
  })
  @ApiParam({ name: 'sessionId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Session revoked.' })
  @ApiStandardErrors()
  async revokeSession(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
  ): Promise<void> {
    const user = this.requireUser(currentUser);
    await this.authService.revokeSession(user.id, sessionId);
  }

  @Post('logout-all')
  @JwtOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'Log out of all sessions',
    description:
      'Revokes every refresh session and pending reset/email-change link for the current user and clears the refresh cookie. API keys are not revoked.',
  })
  @ApiNoContentResponse({ description: 'All sessions revoked.' })
  @ApiStandardErrors()
  async logoutAll(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const user = this.requireUser(currentUser);
    await this.authService.revokeAllSessions(user.id);
    this.clearRefreshCookie(response);
  }

  private requireUser(user: AuthenticatedUser | undefined): AuthenticatedUser {
    if (!user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return user;
  }

  private getUserAgent(request: Request): string | undefined {
    const value = request.headers['user-agent'];

    return typeof value === 'string' ? value.slice(0, 255) : undefined;
  }

  private getRefreshToken(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[REFRESH_TOKEN_COOKIE];

    return typeof value === 'string' ? value : undefined;
  }

  private setRefreshCookie(response: Response, token: string): void {
    response.cookie(REFRESH_TOKEN_COOKIE, token, {
      ...this.refreshCookieOptions(),
      maxAge:
        this.config.getOrThrow<number>('REFRESH_TOKEN_TTL_DAYS') * DAY_IN_MS,
    });
  }

  private clearRefreshCookie(response: Response): void {
    response.clearCookie(REFRESH_TOKEN_COOKIE, this.refreshCookieOptions());
  }

  private refreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'strict',
      path: REFRESH_TOKEN_COOKIE_PATH,
      secure: this.config.get<string>('NODE_ENV') === 'production',
    };
  }
}
