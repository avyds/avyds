import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { ApiJwtAuth } from '../../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../../common/swagger/api-errors.decorator';
import type { AuthenticatedUser } from '../../auth/auth.types';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { JwtOnly } from '../../auth/decorators/jwt-only.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import {
  AdminDisableUserDto,
  AdminListUsersQueryDto,
  AdminRevokeApiKeysDto,
  AdminUpdateProfileDto,
  AdminUpdateRoleDto,
} from '../dto/admin-users.dto';
import { AdminPageQueryDto } from '../dto/admin-page-query.dto';
import { AdminUsersService } from '../services/admin-users.service';
import type { UsageSummary } from '../../metering/metering.types';
import type { SessionSummary } from '../../auth/auth.types';
import type {
  AdminApiKeyView,
  AdminPage,
  AdminUserDetail,
  AdminUserListItem,
} from '../types/admin.types';
import { requireAdminActor } from '../utils/admin-actor';

const USER_ID_PARAM = {
  name: 'userId',
  description: 'User identifier.',
  format: 'uuid',
  example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
} as const;

@ApiTags('admin')
@Roles(UserRole.ADMIN)
@JwtOnly()
@ApiJwtAuth()
@ApiErrorResponse(
  403,
  'FORBIDDEN',
  'admin access required',
  'The caller is not an active administrator.',
)
@ApiStandardErrors()
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

  @Get()
  @ApiOperation({
    summary: 'List users',
    description:
      'Cursor-paginated user directory with search and status, role, verification and plan filters.',
  })
  @ApiOkResponse({ description: 'User page.' })
  list(
    @Query() query: AdminListUsersQueryDto,
  ): Promise<AdminPage<AdminUserListItem>> {
    return this.usersService.list(query);
  }

  @Get(':userId')
  @ApiOperation({
    summary: 'Get a user',
    description:
      'Returns the safe user profile and the active subscription. Password hashes are never selected.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'User detail.' })
  get(
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<AdminUserDetail> {
    return this.usersService.getDetail(userId);
  }

  @Patch(':userId/profile')
  @ApiOperation({
    summary: 'Update a user profile',
    description:
      'Updates the display name. Send null or an empty string to clear it.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminUpdateProfileDto })
  @ApiOkResponse({ description: 'Updated user detail.' })
  updateProfile(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminUpdateProfileDto,
    @Req() request: Request,
  ): Promise<AdminUserDetail> {
    return this.usersService.updateProfile(
      requireAdminActor(currentUser),
      userId,
      dto,
      request.requestId,
    );
  }

  @Patch(':userId/role')
  @ApiOperation({
    summary: 'Change a user role',
    description:
      'Promotes or demotes a user. Self-demotion and removal of the last administrator are rejected.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminUpdateRoleDto })
  @ApiOkResponse({ description: 'Updated user detail.' })
  @ApiErrorResponse(
    409,
    'CANNOT_MODIFY_SELF',
    'cannot modify your own account',
    'Administrators cannot change their own role.',
  )
  @ApiErrorResponse(
    409,
    'LAST_ADMIN',
    'cannot remove the last administrator',
    'The platform must keep at least one administrator.',
  )
  updateRole(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminUpdateRoleDto,
    @Req() request: Request,
  ): Promise<AdminUserDetail> {
    return this.usersService.updateRole(
      requireAdminActor(currentUser),
      userId,
      dto,
      request.requestId,
    );
  }

  @Post(':userId/disable')
  @ApiOperation({
    summary: 'Disable a user',
    description:
      'Sets disabledAt and revokes every active refresh session. Self-disable and disabling the last administrator are rejected.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminDisableUserDto })
  @ApiOkResponse({ description: 'Updated user detail.' })
  @ApiErrorResponse(
    409,
    'CANNOT_MODIFY_SELF',
    'cannot modify your own account',
    'Administrators cannot disable themselves.',
  )
  @ApiErrorResponse(
    409,
    'LAST_ADMIN',
    'cannot remove the last administrator',
    'The platform must keep at least one administrator.',
  )
  disable(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminDisableUserDto,
    @Req() request: Request,
  ): Promise<AdminUserDetail> {
    return this.usersService.disable(
      requireAdminActor(currentUser),
      userId,
      dto,
      request.requestId,
    );
  }

  @Post(':userId/enable')
  @ApiOperation({
    summary: 'Enable a user',
    description:
      'Clears disabledAt and any pending deletion request. Revoked refresh tokens stay revoked.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Updated user detail.' })
  enable(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: Request,
  ): Promise<AdminUserDetail> {
    return this.usersService.enable(
      requireAdminActor(currentUser),
      userId,
      request.requestId,
    );
  }

  @Post(':userId/sessions/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke all user sessions',
    description: 'Revokes every non-revoked refresh token for the user.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiNoContentResponse({ description: 'Sessions revoked.' })
  async revokeSessions(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: Request,
  ): Promise<void> {
    await this.usersService.revokeSessions(
      requireAdminActor(currentUser),
      userId,
      request.requestId,
    );
  }

  @Get(':userId/sessions')
  @ApiOperation({
    summary: 'List user sessions',
    description: 'Returns active refresh-session families for the user.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Active sessions.' })
  async listSessions(
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<{ sessions: SessionSummary[] }> {
    return { sessions: await this.usersService.listSessions(userId) };
  }

  @Get(':userId/api-keys')
  @ApiOperation({
    summary: 'List user API keys',
    description:
      'Returns key metadata only (id, name, prefix, lastUsedAt, revokedAt, createdAt), newest first. Bounded by `limit` (default 25, max 100); pass `cursor` from `nextCursor` for the next page.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'API key metadata page.' })
  async listApiKeys(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Query() query: AdminPageQueryDto,
  ): Promise<{ apiKeys: AdminApiKeyView[]; nextCursor: string | null }> {
    const page = await this.usersService.listApiKeys(userId, query);

    return { apiKeys: page.items, nextCursor: page.nextCursor };
  }

  @Post(':userId/api-keys/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke user API keys',
    description:
      'Revokes the supplied key, or every non-revoked key when apiKeyId is omitted.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminRevokeApiKeysDto, required: false })
  @ApiNoContentResponse({ description: 'API keys revoked.' })
  async revokeApiKeys(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminRevokeApiKeysDto,
    @Req() request: Request,
  ): Promise<void> {
    await this.usersService.revokeApiKeys(
      requireAdminActor(currentUser),
      userId,
      dto,
      request.requestId,
    );
  }

  @Post(':userId/verification/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Resend email verification',
    description:
      'Issues a fresh single-use verification token for the user when the address is not verified.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiAcceptedResponse({ description: 'Verification email requested.' })
  async resendVerification(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: Request,
  ): Promise<{ status: 'accepted' }> {
    await this.usersService.resendVerification(
      requireAdminActor(currentUser),
      userId,
      request.requestId,
    );

    return { status: 'accepted' };
  }

  @Post(':userId/password-reset')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Send a password reset email',
    description:
      'Sends the standard single-use password reset link to the user address.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiAcceptedResponse({ description: 'Password reset email requested.' })
  async sendPasswordReset(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: Request,
  ): Promise<{ status: 'accepted' }> {
    await this.usersService.sendPasswordReset(
      requireAdminActor(currentUser),
      userId,
      request.requestId,
    );

    return { status: 'accepted' };
  }

  @Post(':userId/deletion/cancel')
  @ApiOperation({
    summary: 'Cancel a pending deletion request',
    description:
      'Clears the pending deletion request. When the disable was created by that request the account is re-enabled; an independent disable is preserved.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Updated user detail.' })
  cancelDeletion(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: Request,
  ): Promise<AdminUserDetail> {
    return this.usersService.cancelDeletion(
      requireAdminActor(currentUser),
      userId,
      request.requestId,
    );
  }

  @Get(':userId/usage')
  @ApiOperation({
    summary: 'Get user usage',
    description:
      'Returns daily, monthly and concurrent quota usage for the user active plan.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Usage for the active billing period.' })
  async getUsage(
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<{ usage: UsageSummary }> {
    return { usage: await this.usersService.getUsage(userId) };
  }
}
