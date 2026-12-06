import { env } from 'cloudflare:workers';
import { getDb, nowIso } from '@/lib/db';
import { getSiteSettings } from './settings.service';
import { optionalPublicHttpsUrl } from '@/lib/site-public-urls';

export interface AdminRuntimeStatus {
  checkedAt: string;
  counts: {
    publishedPosts: number;
    totalTags: number;
    unusedTags: number;
    activeAssets: number;
    totalAssetBytes: number;
    approvedFriends: number;
    pendingFriends: number;
    unhealthyFriends: number;
    activeSessions: number;
  };
  maintenance: {
    lastRunAt: string | null;
    friendApplyEnabled: boolean;
    friendHealthEnabled: boolean;
    commentEnabled: boolean;
    viewCountEnabled: boolean;
  };
  checks: Array<{
    key: string;
    label: string;
    ok: boolean;
    detail: string;
  }>;
}

function toCount(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}

export async function getAdminRuntimeStatus(): Promise<AdminRuntimeStatus> {
  const db = getDb();
  const now = nowIso();

  const [
    settings,
    postRow,
    tagRow,
    unusedTagRow,
    assetRow,
    friendRow,
    sessionRow
  ] = await Promise.all([
    getSiteSettings(),
    db
      .prepare("SELECT COUNT(*) AS count FROM posts WHERE status = 'published' AND visibility = 'public' AND slug != 'about'")
      .first<{ count: number }>(),
    db.prepare('SELECT COUNT(*) AS count FROM tags').first<{ count: number }>(),
    db
      .prepare('SELECT COUNT(*) AS count FROM tags LEFT JOIN post_tags ON post_tags.tag_id = tags.id WHERE post_tags.post_id IS NULL')
      .first<{ count: number }>(),
    db
      .prepare("SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM assets WHERE deleted_at IS NULL AND visibility != 'deleted'")
      .first<{ count: number; total_bytes: number }>(),
    db
      .prepare(
        `SELECT
          SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN status = 'approved' AND health_status IN ('warning', 'down') THEN 1 ELSE 0 END) AS unhealthy
         FROM friend_links`
      )
      .first<{ approved: number | null; pending: number | null; unhealthy: number | null }>(),
    db
      .prepare('SELECT COUNT(*) AS count FROM sessions WHERE revoked_at IS NULL AND expires_at > ?')
      .bind(now)
      .first<{ count: number }>()
  ]);

  const rawSiteUrl = env.SITE_URL?.trim() || '';
  const isHttpsSiteUrl = rawSiteUrl.startsWith('https://');
  const hasSessionSecret = (env.SESSION_SECRET?.trim().length ?? 0) >= 32;
  const hasCommentsServer = Boolean(optionalPublicHttpsUrl(env.PUBLIC_COMMENTS_SERVER_URL));
  const hasR2Binding = Boolean(env.MEDIA_BUCKET);

  return {
    checkedAt: now,
    counts: {
      publishedPosts: toCount(postRow?.count),
      totalTags: toCount(tagRow?.count),
      unusedTags: toCount(unusedTagRow?.count),
      activeAssets: toCount(assetRow?.count),
      totalAssetBytes: toCount(assetRow?.total_bytes),
      approvedFriends: toCount(friendRow?.approved),
      pendingFriends: toCount(friendRow?.pending),
      unhealthyFriends: toCount(friendRow?.unhealthy),
      activeSessions: toCount(sessionRow?.count)
    },
    maintenance: {
      lastRunAt: settings.maintenanceLastRunAt,
      friendApplyEnabled: settings.friendApplyEnabled,
      friendHealthEnabled: settings.friendHealthEnabled,
      commentEnabled: settings.commentEnabled,
      viewCountEnabled: settings.viewCountEnabled
    },
    checks: [
      {
        key: 'd1',
        label: 'D1 数据库连接',
        ok: true,
        detail: '已连通并正常响应查询'
      },
      {
        key: 'r2',
        label: 'R2 私有媒体存储',
        ok: hasR2Binding,
        detail: hasR2Binding ? 'MEDIA_BUCKET 绑定已就绪' : '未检测到 MEDIA_BUCKET 绑定'
      },
      {
        key: 'site_url',
        label: '生产站点地址（SITE_URL）',
        ok: isHttpsSiteUrl,
        detail: isHttpsSiteUrl
          ? '已配置 HTTPS 站点地址'
          : rawSiteUrl
            ? '当前非 HTTPS 地址（仅适合本地开发）'
            : '未配置 SITE_URL（生产部署需设置完整 HTTPS 地址）'
      },
      {
        key: 'session_secret',
        label: '独立会话密钥（SESSION_SECRET）',
        ok: hasSessionSecret,
        detail: hasSessionSecret
          ? '已配置独立的 32+ 字符会话密钥'
          : '未单独配置（当前自动从管理员密码派生，属可用状态）'
      },
      {
        key: 'comments',
        label: 'Waline 评论服务',
        ok: !settings.commentEnabled || hasCommentsServer,
        detail: settings.commentEnabled
          ? hasCommentsServer
            ? '已开启评论且 HTTPS 服务端地址有效'
            : '已开启评论开关，但尚未配置有效的 HTTPS PUBLIC_COMMENTS_SERVER_URL'
          : '评论入口当前关闭'
      }
    ]
  };
}
