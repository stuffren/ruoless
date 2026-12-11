/**
 * 首页页面模块
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - 不实现 header / footer 分段：本站的页头页脚由 src/layout 在路由容器外生成，
 *     若页面模块再返回一份，装配后会重复出现
 *
 * 职责边界：
 *   本模块只渲染「调用方传入的当页文章切片 + 分页控件」。
 *   切片（按页码取哪 10 篇）由调用方决定：构建期在 scripts/build.js，
 *   运行期在 src/router。页面模块只负责「按 totalPages 决定是否显示翻页」。
 *
 * 硬约束：
 *   - 不读构建期注入的全局常量（Node 构建端不存在这些常量）
 *   - 不碰 document / window / fetch
 *   - 所有链接经 ctx.url() 拼接 basePath
 */

import { esc } from '../lib/format.js';
import { paginationHTML } from '../../core/Pagination/Pagination.js';
import { renderPostList } from './post-list.js';

/**
 * 页面标题
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function title(data) {
  if (data.page && data.page > 1) {
    return `第 ${data.page} 页`;
  }
  return '';
}

/**
 * 页面描述
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function description(data, ctx) {
  return ctx.siteDescription || `${ctx.siteName || 'ruoless'} 的文章列表`;
}

/**
 * 渲染首页正文
 * @param {Object} data
 * @param {Object} data.posts 当页文章切片
 * @param {number} [data.page=1] 当前页码
 * @param {number} [data.totalPages=1] 总页数
 * @param {number} [data.totalPosts=0] 文章总数
 * @param {Object} ctx
 * @returns {string}
 */
export function render(data, ctx) {
  const posts = data.posts || [];
  const page = data.page || 1;
  const totalPages = data.totalPages || 1;

  const intro =
    `<section class="page-intro">` +
    `<h1 class="page-title">Latest Posts</h1>` +
    (ctx.siteDescription ? `<p class="page-desc">${esc(ctx.siteDescription)}</p>` : '') +
    `</section>`;

  // 分页链接形如 /?page=2：baseUrl 以「首页地址 + ?page=」结尾，
  // 首页地址本身带尾斜杠，符合全站 URL 口径（sitemap 不收 ?page=）。
  const pager = paginationHTML({
    current: page,
    total: totalPages,
    baseUrl: `${ctx.url('/')}?page=`
  });

  return intro + renderPostList(posts, ctx) + pager;
}

export default { title, description, render };