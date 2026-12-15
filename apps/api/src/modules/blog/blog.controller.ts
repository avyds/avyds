import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorResponse } from '../../common/swagger/api-errors.decorator';
import { BlogService } from './blog.service';
import { BlogListQueryDto } from './blog.dto';

@ApiTags('blog')
@Public()
@Controller('blog')
export class BlogController {
  constructor(private readonly blogService: BlogService) {}

  @Get('posts')
  @ApiOperation({ summary: 'List published blog posts' })
  @ApiOkResponse({ description: 'Published posts.' })
  async listPosts(@Query() query: BlogListQueryDto) {
    const limit = query.limit ?? 10;
    const offset = query.offset ?? 0;
    const { posts, total } = await this.blogService.listPublished({
      limit,
      offset,
      tag: query.tag?.trim() ? query.tag.trim() : undefined,
      q: query.q?.trim() ? query.q.trim() : undefined,
    });
    return { posts, total, limit, offset };
  }

  @Get('posts/:slug')
  @ApiOperation({ summary: 'Get a published blog post by slug' })
  @ApiParam({ name: 'slug', type: String })
  @ApiOkResponse({ description: 'Published post.' })
  @ApiErrorResponse(404, 'NOT_FOUND', 'blog post not found', 'Unknown slug.')
  async getPost(@Param('slug') slug: string) {
    const post = await this.blogService.getBySlug(slug, true);
    if (!post) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'blog post not found',
      });
    }
    return { post };
  }

  @Get('tags')
  @ApiOperation({ summary: 'List blog tags' })
  @ApiOkResponse({ description: 'Tags.' })
  async listTags() {
    return { tags: await this.blogService.listTags() };
  }
}
