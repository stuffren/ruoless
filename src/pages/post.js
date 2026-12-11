/**
 * 文章详情页面模块
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - 不实现 header / footer 分段（由 src/layout 在路由容器外统一生成）
 *
 * 职责边界：
 *   正文 Markdown 的渲染发生在本模块内（调用 core/markdown 的 renderMarkdown），
 *   这样构建期与运行期共用同一条渲染管线，不会出现「静态页正文与 SPA 渲染正文不一致」。
 *
 * 硬约束：
 *   - 不读构建期注入的全局常量（Node 构建端不存在这些常量）
 *   - 不碰 document / window / fetch
 *   - 所有链接经 ctx.url() 拼接 basePath
 */

import { esc } from '../lib/format.js';
import { renderMarkdown } from '../../core/markdown/md.js';
import { breadcrumbHTML } from '../../core/breadcrumb/breadcrumb.js';

/**
 * 页面标题
 * @param {Object} data
 * @returns {string}
 */
export function title(data) {
  return data.post.title;
}

/**
 * 页面描述
 * @param {Object} data
 * @returns {string}
 */
export function description(data) {
  return data.post.description || '';
}

/**
 * 把 slug 解析为展示名
 *
 * ctx.categoryNames / ctx.tagNames 由调用方（build.js / router）注入的 slug→name 映射。
 * 缺省时回退到 slug 本身，保证模块单独可运行、不依赖外部数据完整性。
 *
 * @param {string} slug
 * @param {Object} map
 * @returns {string}
 */
function displayName(slug, map) {
  return (map && map[slug]) || slug;
}

/**
 * 渲染文章头部信息（日期、分类、标签）
 * @param {Object} post
 * @param {Object} ctx
 * @returns {string}
 */
function renderPostMeta(post, ctx) {
  const date = `<time class="post-date" datetime="${esc(post.date)}">${esc(post.date)}</time>`;

  const category = post.category
    ? `<a class="post-category" href="${esc(ctx.url(`/categories/${post.category}/`))}">` +
      `${esc(displayName(post.category, ctx.categoryNames))}</a>`
    : '';

  const tags = (post.tags || [])
    .map(
      (tag) =>
        `<a class="post-tag" href="${esc(ctx.url(`/tags/${tag}/`))}">` +
        `${esc(displayName(tag, ctx.tagNames))}</a>`
    )
    .join('');

  return `<div class="post-meta">${date}${category}${tags ? `<span class="post-tags">${tags}</span>` : ''}</div>`;
}

/**
 * 渲染文章详情正文
 * @param {Object} data
 * @param {Object} data.post 文章对象（含 body 与 slug）
 * @param {Object} ctx
 * @returns {string}
 */
export function render(data, ctx) {
  const post = data.post;

  // 面包屑：首页 / （有分类时插入分类）/ 文章标题
  // 注意 breadcrumbHTML 只接受一个参数，且末项与 href 为空的项都会渲染成 current
  const crumbItems = [{ label: '首页', href: ctx.url('/') }];
  if (post.category) {
    crumbItems.push({
      label: displayName(post.category, ctx.categoryNames),
      href: ctx.url(`/categories/${post.category}/`)
    });
  }
  crumbItems.push({ label: post.title });

  const crumbs = breadcrumbHTML(crumbItems);

  const content = renderMarkdown(post.body || '');

  return (
    `<article class="post-detail" data-page-body>` +
    crumbs +
    `<header class="post-head">` +
    `<h1 class="post-title">${esc(post.title)}</h1>` +
    renderPostMeta(post, ctx) +
    `</header>` +
    `<div class="post-content">${content}</div>` +
    `</article>`
  );
}

export default { title, description, render };