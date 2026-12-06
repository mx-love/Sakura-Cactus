import type { APIRoute } from 'astro';
import { getAdminTags } from '@/features/tags/tag.service';
import { jsonError, jsonOk } from '@/lib/response';
import { reportError } from '@/lib/logging';

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const tags = await getAdminTags();
    return jsonOk({ tags });
  } catch (error) {
    reportError('List admin tags failed.', error);
    return jsonError('TAG_LIST_FAILED', '无法加载标签列表。', { status: 500 });
  }
};
