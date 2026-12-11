/**
 * 标签详情页面模块
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - 不实现 header / footer 分段：本站的页头页脚由 src/layout 在路由容器外生成
 *
 * 职责边界：
 *   本模块只渲染「调用方传入的当页文章切片 + 标签元信息」。
 *   取哪些文章、按页码切哪 20 篇，由调用方决定：构建期在 scripts/build.js，
 *   运行期在 src/router。这样 P1-4 接入分页时无需改动本文件。
 *
 * 与 P1-1 标签总览的区别：
 *   总览是「铺满、不翻页」的胶囊流；本页是「面包屑 + 统计 + 简介 + 文章列表」。
 *
 * 硬约束：
 *   - 不读构建期注入的全局常量（Node 构建端不存在这些常量）
 *   - 不碰 document / window / fetch
 *   - 所有链接经 ctx.url() 拼接 basePath
 */

import { esc } from '../lib/format.js';
import { breadcrumbHTML } from '../../core/breadcrumb/breadcrumb.js';
import { paginationHTML } from '../../core/Pagination/Pagination.js';
import { renderPostList } from './post-list.js';

/**
 * 页面标题
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function title(data) {
  const name = (data.tag && data.tag.name) || '标签';
  if (data.page && data.page > 1) {
    return `${name} · 第 ${data.page} 页`;
  }
  return name;
}

/**
 * 页面描述
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function description(data, ctx) {
  const tag = data.tag || {};
  if (tag.description) return tag.description;
  const name = tag.name || tag.slug || '标签';
  return `${ctx.siteName || 'ruoless'} 中带有「${name}」标签的全部文章。`;
}

/**
 * 渲染标签详情正文
 * @param {Object} data
 * @param {Object} data.tag 标签元信息（slug / name / description / count）
 * @param {Array} data.posts 当页文章切片
 * @param {number} [data.page=1] 当前页码
 * @param {number} [data.totalPages=1] 总页数
 * @param {Object} ctx
 * @returns {string}
 */
export function render(data, ctx) {
  const tag = data.tag || {};
  const name = tag.name || tag.slug || '标签';
  const total = tag.count != null ? tag.count : (data.posts || []).length;
  const page = data.page || 1;
  const totalPages = data.totalPages || 1;

  const crumbs = breadcrumbHTML([
    { label: '首页', href: ctx.url('/') },
    { label: '标签', href: ctx.url('/tags/') },
    { label: name }
  ]);

  const intro =
    `<section class="page-intro">` +
    `<h1 class="page-title">${esc(name)}</h1>` +
    (tag.description
      ? `<p class="page-desc">${esc(tag.description)}</p>`
      : '') +
    `<p class="taxonomy-stat">共 ${esc(String(total))} 篇文章</p>` +
    `</section>`;

  // 分页链接形如 /tags/<slug>/?page=2，路径段与 canonical 口径一致
  const pager = paginationHTML({
    current: page,
    total: totalPages,
    baseUrl: `${ctx.url(`/tags/${tag.slug}/`)}?page=`
  });

  return crumbs + intro + renderPostList(data.posts, ctx) + pager;
}

export default { title, description, render };