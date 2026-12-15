import {
  Body,
  Controller,
  Delete,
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
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { ApiJwtAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtOnly } from '../auth/decorators/jwt-only.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { requireAdminActor } from '../admin/utils/admin-actor';
import { adminNotFound } from '../admin/utils/admin-errors';
import { BlogService } from './blog.service';
import {
  BlogAdminListQueryDto,
  CreateBlogPostDto,
  CreateBlogTagDto,
  UpdateBlogPostDto,
} from './blog.dto';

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
@Controller('admin/blog')
export class AdminBlogController {
  constructor(private readonly blogService: BlogService) {}

  @Get('posts')
  @ApiOperation({ summary: 'List blog posts (all statuses)' })
  @ApiOkResponse({ description: 'Posts.' })
  async listPosts(@Query() query: BlogAdminListQueryDto) {
    const limit = query.limit ?? 10;
    const offset = query.offset ?? 0;
    const { posts, total } = await this.blogService.listAll({
      limit,
      offset,
      status: query.status,
    });
    return { posts, total, limit, offset };
  }

  @Get('posts/:id')
  @ApiOperation({ summary: 'Get a blog post by id' })
  @ApiParam({ name: 'id', type: String })
  @ApiOkResponse({ description: 'Post.' })
  @ApiErrorResponse(404, 'NOT_FOUND', 'blog post not found', 'Unknown id.')
  async getPost(@Param('id', new ParseUUIDPipe()) id: string) {
    const post = await this.blogService.getById(id);
    if (!post) {
      throw adminNotFound('blog post not found');
    }
    return { post };
  }

  @Post('posts')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a blog post' })
  @ApiBody({ type: CreateBlogPostDto })
  @ApiCreatedResponse({ description: 'Created post.' })
  async create(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: CreateBlogPostDto,
    @Req() request: Request,
  ) {
    const actor = requireAdminActor(currentUser);
    const post = await this.blogService.create(
      dto,
      currentUser?.id,
      actor,
      request.requestId,
    );
    return { post };
  }

  @Patch('posts/:id')
  @ApiOperation({ summary: 'Update a blog post' })
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: UpdateBlogPostDto })
  @ApiOkResponse({ description: 'Updated post.' })
  async update(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBlogPostDto,
    @Req() request: Request,
  ) {
    const actor = requireAdminActor(currentUser);
    const post = await this.blogService.update(
      id,
      dto,
      actor,
      request.requestId,
    );
    return { post };
  }

  @Delete('posts/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a blog post' })
  @ApiParam({ name: 'id', type: String })
  async delete(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    const actor = requireAdminActor(currentUser);
    await this.blogService.delete(id, actor, request.requestId);
  }

  @Post('tags')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a blog tag' })
  @ApiBody({ type: CreateBlogTagDto })
  @ApiCreatedResponse({ description: 'Created tag.' })
  async createTag(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: CreateBlogTagDto,
    @Req() request: Request,
  ) {
    const actor = requireAdminActor(currentUser);
    const tag = await this.blogService.createTag(dto, actor, request.requestId);
    return { tag };
  }

  @Delete('tags/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a blog tag' })
  @ApiParam({ name: 'id', type: String })
  async deleteTag(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    const actor = requireAdminActor(currentUser);
    await this.blogService.deleteTag(id, actor, request.requestId);
  }
}
