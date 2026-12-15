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
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtOnly } from '../auth/decorators/jwt-only.decorator';
import { ApiJwtAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import { ApiKeysService } from './api-keys.service';
import type { ApiKeyRecord } from './api-keys.types';
import { CreateApiKeyDto } from './dto/create-api-key.dto';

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
};

@ApiTags('api-keys')
@ApiJwtAuth()
@JwtOnly()
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Post()
  @ApiOperation({
    summary: 'Create an API key',
    description:
      'Creates a long-lived machine credential. The full key is returned only once in this response; only its prefix and SHA-256 hash are stored. Requires a Bearer JWT, not an API key.',
  })
  @ApiBody({ type: CreateApiKeyDto })
  @ApiCreatedResponse({
    description: 'Key created. The `key` value is shown only once.',
    schema: { example: CREATED_API_KEY_EXAMPLE },
  })
  @ApiStandardErrors()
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
      'Lists key metadata for the current user. Neither the secret nor its hash is ever returned.',
  })
  @ApiOkResponse({
    description: 'API key metadata (no secret, no hash).',
    schema: { example: API_KEYS_EXAMPLE },
  })
  @ApiStandardErrors()
  async list(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
  ): Promise<{ apiKeys: ApiKeyRecord[] }> {
    const user = this.requireUser(currentUser);

    return {
      apiKeys: await this.apiKeysService.list(user.id),
    };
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
