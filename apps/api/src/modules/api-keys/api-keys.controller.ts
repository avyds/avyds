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
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtOnly } from '../auth/decorators/jwt-only.decorator';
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
import { ApiKeysService } from './api-keys.service';
import type { ApiKeyRecord } from './api-keys.types';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { ListApiKeysQueryDto } from './dto/list-api-keys-query.dto';

const CREATED_API_KEY_EXAMPLE = {
  apiKey: {
    id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    name: 'cli',
    prefix: '0123456789abcdef',
    key: 'sgk_<16-hex-prefix>_<64-hex-secret>',
    createdAt: '2026-11-17T10:00:00.000Z',
  },
};

const API_KEYS_EXAMPLE = {
  apiKeys: [
    {
      id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
      name: 'cli',
      prefix: '0123456789abcdef',
      lastUsedAt: '2026-11-17T11:00:00.000Z',
      revokedAt: null,
      createdAt: '2026-11-17T10:00:00.000Z',
    },
  ],
  nextCursor: null,
};

@ApiTags('api-keys')
@ApiJwtAuth()
@JwtOnly()
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Post()
  @Throttle({
    default: {
      limit: RATE_LIMITS.apiKeyCreate,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Create an API key',
    description:
      'Creates a long-lived machine credential. The full key is returned only once in this response; only its prefix and SHA-256 hash are stored. Each user may hold at most 100 key rows in total, including revoked keys; beyond that the request is rejected with 409 API_KEY_LIMIT_REACHED. Requires a Bearer JWT, not an API key.',
  })
  @ApiBody({ type: CreateApiKeyDto })
  @ApiCreatedResponse({
    description: 'Key created. The `key` value is shown only once.',
    schema: { example: CREATED_API_KEY_EXAMPLE },
  })
  @ApiStandardErrors()
  @ApiErrorResponse(
    409,
    'API_KEY_LIMIT_REACHED',
    'api key limit reached',
    'The user already has the maximum number of API key rows (100, revoked keys included).',
  )
  @ApiErrorResponse(
    403,
    'FORBIDDEN',
    'api key authentication is not allowed for this endpoint',
    'This endpoint requires a Bearer JWT; X-API-Key is rejected.',
  )
  async create(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: CreateApiKeyDto,
  ): Promise<{
    apiKey: {
      id: string;
      name: string;
      prefix: string;
      key: string;
      createdAt: Date;
    };
  }> {
    const user = this.requireUser(currentUser);
    const { record, key } = await this.apiKeysService.create(user.id, dto.name);

    return {
      apiKey: {
        id: record.id,
        name: record.name,
        prefix: record.prefix,
        key,
        createdAt: record.createdAt,
      },
    };
  }

  @Get()
  @ApiOperation({
    summary: 'List API keys',
    description:
      'Lists key metadata for the current user, newest first. Never returns the secret or its hash. Bounded by `limit` (default 50, max 200); pass `cursor` from `nextCursor` to fetch the next page.',
  })
  @ApiOkResponse({
    description: 'API key metadata page (no secret, no hash).',
    schema: { example: API_KEYS_EXAMPLE },
  })
  @ApiStandardErrors()
  async list(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Query() query: ListApiKeysQueryDto,
  ): Promise<{ apiKeys: ApiKeyRecord[]; nextCursor: string | null }> {
    const user = this.requireUser(currentUser);

    return this.apiKeysService.list(user.id, query);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke an API key',
    description:
      'Revokes a key owned by the current user. Revoking an already revoked key is idempotent. Requires a Bearer JWT.',
  })
  @ApiParam({
    name: 'id',
    description: 'API key identifier.',
    format: 'uuid',
    example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
  })
  @ApiNoContentResponse({ description: 'Key revoked (no response body).' })
  @ApiStandardErrors()
  async revoke(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<void> {
    const user = this.requireUser(currentUser);
    await this.apiKeysService.revoke(user.id, id);
  }

  private requireUser(
    currentUser: AuthenticatedUser | undefined,
  ): AuthenticatedUser {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return currentUser;
  }
}
