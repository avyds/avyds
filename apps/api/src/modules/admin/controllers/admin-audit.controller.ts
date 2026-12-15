import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { ApiJwtAuth } from '../../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../../common/swagger/api-errors.decorator';
import { JwtOnly } from '../../auth/decorators/jwt-only.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AdminListAuditQueryDto } from '../dto/admin-audit.dto';
import { AdminAuditQueryService } from '../services/admin-audit-query.service';
import type { AdminAuditView, AdminPage } from '../types/admin.types';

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
@Controller('admin')
export class AdminAuditController {
  constructor(private readonly auditService: AdminAuditQueryService) {}

  @Get('audit')
  @ApiOperation({
    summary: 'List audit records',
    description:
      'Read-only, cursor-paginated admin audit trail with action, actor, target and date filters.',
  })
  @ApiOkResponse({ description: 'Audit page.' })
  list(
    @Query() query: AdminListAuditQueryDto,
  ): Promise<AdminPage<AdminAuditView>> {
    return this.auditService.list(query);
  }

  @Get('users/:userId/audit')
  @ApiOperation({
    summary: 'List a user audit records',
    description: 'Audit records whose target is the given user.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Audit page.' })
  listForUser(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Query() query: AdminListAuditQueryDto,
  ): Promise<AdminPage<AdminAuditView>> {
    return this.auditService.listForUser(userId, query);
  }
}
