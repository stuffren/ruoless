/**
 * 分类总览页面模块
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - 不实现 header / footer 分段：本站的页头页脚由 src/layout 在路由容器外生成
 *
 * 职责边界：
 *   本模块只渲染「调用方传入的分类清单」。清单里带 count（文章篇数），
 *   由 scripts/build.js 构建期统计、由 src/router 运行期读 categories.json，
 *   两端口径一致，因此本模块不需要自己再算一遍。
 *
 * 空分类处理：
 *   在模块内过滤 count 为 0 的项。这样无论调用方传全量清单还是已过滤清单，
 *   「空分类不出现」这条验收都成立，不依赖调用方记得先过滤。
 *
 * 硬约束：
 *   - 不读构建期注入的全局常量（Node 构建端不存在这些常量）
 *   - 不碰 document / window / fetch
 *   - 所有链接经 ctx.url() 拼接 basePath
 */

import { esc } from '../lib/format.js';

/**
 * 页面标题
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function title() {
  return '分类';
}

/**
 * 页面描述
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function description(data, ctx) {
  const items = validItems(data.categories);
  return `${ctx.siteName || 'ruoless'} 的 ${items.length} 个分类，按主题浏览全部文章。`;
}

/**
 * 只保留有文章的分类
 * @param {Array} items
 * @returns {Array}
 */
function validItems(items) {
  return (items || []).filter((item) => item && item.slug && (item.count || 0) > 0);
}

/**
 * 渲染单个分类卡
 * @param {Object} item
 * @param {Object} ctx
 * @returns {string}
 */
function renderCard(item, ctx) {
  const href = ctx.url(`/categories/${item.slug}/`);
  const desc = item.description
    ? `<p class="taxonomy-desc">${esc(item.description)}</p>`
    : '';

  return (
    `<a class="taxonomy-card" href="${esc(href)}">` +
    `<h2 class="taxonomy-name">${esc(item.name || item.slug)}</h2>` +
    desc +
    `<span class="taxonomy-count">${esc(String(item.count))} 篇</span>` +
    `</a>`
  );
}

/**
 * 渲染分类总览正文
 * @param {Object} data
 * @param {Array} data.categories 分类清单（含 count）
 * @param {Object} ctx
 * @returns {string}
 */
export function render(data, ctx) {
  const items = validItems(data.categories);

  const intro =
    `<section class="page-intro">` +
    `<h1 class="page-title">分类</h1>` +
    `<p class="page-desc">按主题浏览全部文章</p>` +
    `</section>`;

  if (items.length === 0) {
    return intro + `<p class="empty-hint">暂无分类。</p>`;
  }

  const cards = items.map((item) => renderCard(item, ctx)).join('');

  return intro + `<section class="taxonomy-list">${cards}</section>`;
}

export default { title, description, render };