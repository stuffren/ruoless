/**
 * 标签总览页面模块
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - 不实现 header / footer 分段：本站的页头页脚由 src/layout 在路由容器外生成
 *
 * 职责边界：
 *   本模块只渲染「调用方传入的标签清单」。清单里带 count（文章篇数），
 *   由 scripts/build.js 构建期统计、由 src/router 运行期读 tags.json，
 *   两端口径一致，因此本模块不需要自己再算一遍。
 *
 * 与分类总览的差异：
 *   标签数量通常远多于分类，因此用「胶囊式」横向流式布局，而不是分类那样的卡片网格；
 *   同时不渲染标签的 description（标签描述往往为空，铺开会显得杂乱）。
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
  return '标签';
}

/**
 * 页面描述
 * @param {Object} data
 * @param {Object} ctx
 * @returns {string}
 */
export function description(data, ctx) {
  const items = validItems(data.tags);
  return `${ctx.siteName || 'ruoless'} 的 ${items.length} 个标签，按关键词找文章。`;
}

/**
 * 只保留有文章的标签
 * @param {Array} items
 * @returns {Array}
 */
function validItems(items) {
  return (items || []).filter((item) => item && item.slug && (item.count || 0) > 0);
}

/**
 * 渲染单个标签项
 * @param {Object} item
 * @param {Object} ctx
 * @returns {string}
 */
function renderItem(item, ctx) {
  const href = ctx.url(`/tags/${item.slug}/`);

  return (
    `<a class="taxonomy-chip" href="${esc(href)}">` +
    `<span class="taxonomy-name">${esc(item.name || item.slug)}</span>` +
    `<span class="taxonomy-count">${esc(String(item.count))}</span>` +
    `</a>`
  );
}

/**
 * 渲染标签总览正文
 * @param {Object} data
 * @param {Array} data.tags 标签清单（含 count）
 * @param {Object} ctx
 * @returns {string}
 */
export function render(data, ctx) {
  const items = validItems(data.tags);

  const intro =
    `<section class="page-intro">` +
    `<h1 class="page-title">标签</h1>` +
    `<p class="page-desc">按关键词浏览全部文章</p>` +
    `</section>`;

  if (items.length === 0) {
    return intro + `<p class="empty-hint">暂无标签。</p>`;
  }

  const chips = items.map((item) => renderItem(item, ctx)).join('');

  return intro + `<section class="taxonomy-chips">${chips}</section>`;
}

export default { title, description, render };