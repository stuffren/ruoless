/**
 * 404 页面模块（P1-9）
 *
 * 契约（core/page-types）：
 *   - render(data, ctx) 必需，返回 HTML 字符串
 *   - title / description 可选，由 SEO 管理器统一追加站点名
 *
 * 双端复用：
 *   构建期由 scripts/build.js 用同一份模块产出 dist/404.html，
 *   运行期由 src/router 在未匹配路径时调用，两处输出必须逐字一致，
 *   否则「直连错误地址」与「站内点错链接」会看到两种不同的 404 页。
 *
 * 硬约束：
 *   - 不读构建期注入的全局常量（Node 构建端不存在这些常量）
 *   - 不碰 document / window / fetch
 *   - 所有链接经 ctx.url() 拼接 basePath
 *
 * 为什么页面不提供「搜索框」等交互：
 *   404 页要保持「纯静态可读」，关闭 JS 时也应能正常显示并返回首页，
 *   因此只提供链接，不引入任何依赖运行期脚本的控件。
 */

import { esc } from '../lib/format.js';

/**
 * 页面标题
 *
 * 注意：这里返回「页面不存在」，SEO 层会拼成「页面不存在 | ruoless」。
 * 不写成 404 或 错误，是因为搜索结果里出现「页面不存在」比「Error 404」
 * 对普通访问者更清楚。
 *
 * @returns {string}
 */
export function title() {
  return '页面不存在';
}

/**
 * 页面描述
 *
 * 404 页不参与收录，描述仅在分享卡片等场景起作用，因此写得简短即可。
 *
 * @returns {string}
 */
export function description() {
  return '你访问的地址不存在或已被移除，可以从下面的入口返回。';
}

/**
 * 渲染 404 正文
 *
 * @param {Object} data
 * @param {Object} ctx 页面上下文
 * @param {(path: string) => string} ctx.url 路径解析函数（自动补 basePath）
 * @returns {string}
 */
export function render(data, ctx = {}) {
  const url = ctx.url || ((p) => p);

  return (
    `<section class="page-intro" data-page-404>` +
    `<h1 class="page-title">页面不存在</h1>` +
    `<p class="page-desc">你访问的地址不存在或已被移除，可以从下面的入口返回。</p>` +
    `</section>` +
    `<section class="not-found-links">` +
    `<p><a class="back-home" href="${esc(url('/'))}">返回首页</a></p>` +
    `<p class="not-found-hint">或者去 ` +
    `<a href="${esc(url('/categories/'))}">分类</a>、` +
    `<a href="${esc(url('/tags/'))}">标签</a>看看。</p>` +
    `</section>`
  );
}

export default render;