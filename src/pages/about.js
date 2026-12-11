/**
 * About 页面模块
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - 不实现 header / footer 分段（由 src/layout 在路由容器外统一生成）
 *
 * 职责边界：
 *   正文 Markdown 的渲染发生在模块内（调用 core/markdown 的 renderMarkdown），
 *   与 post.js 走同一条渲染管线，保证构建期与运行期产出一致。
 *
 * 与 post.js 的差异：
 *   文章正文在运行期复用静态页里的 [data-page-body]（不重算 Markdown）；
 *   About 只有一页、内容极短，直接由模块渲染即可，不必为此再造一条静态页取数链路。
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
  return (data.about && data.about.title) || '关于';
}

/**
 * 页面描述
 * @param {Object} data
 * @returns {string}
 */
export function description(data) {
  return (data.about && data.about.description) || '';
}

/**
 * 渲染 About 正文
 * @param {Object} data
 * @param {Object} data.about About 内容（title / description / body）
 * @param {Object} ctx
 * @returns {string}
 */
export function render(data, ctx) {
  const about = data.about || {};
  const titleText = about.title || '关于';

  const crumbs = breadcrumbHTML([
    { label: '首页', href: ctx.url('/') },
    { label: titleText }
  ]);

  const content = renderMarkdown(about.body || '');

  return (
    `<article class="about-page" data-page-body>` +
    crumbs +
    `<header class="page-intro">` +
    `<h1 class="page-title">${esc(titleText)}</h1>` +
    (about.description
      ? `<p class="page-desc">${esc(about.description)}</p>`
      : '') +
    `</header>` +
    `<div class="post-content">${content}</div>` +
    `</article>`
  );
}

export default { title, description, render };