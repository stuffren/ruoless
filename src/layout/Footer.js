/**
 * 页脚组件（纯字符串拼接，Node 与浏览器通用）
 *
 * 设计约束：
 *   - 不触碰 document / window
 *   - 版权年份不写死为构建时间，避免每次构建产物变化（幂等要求）
 *     若需要跟随构建时间，应通过 ctx.buildYear 显式传入
 */

import { esc } from '../lib/format.js';

/**
 * 生成页脚 HTML
 *
 * @param {Object} ctx 页面上下文
 * @param {string} [ctx.siteName] 站点名
 * @param {number|string} [ctx.buildYear] 版权年份；缺省用固定值保证幂等
 * @returns {string}
 */
export function footerHTML(ctx = {}) {
  const siteName = ctx.siteName || 'ruoless';
  const year = ctx.buildYear || 2026;

  return (
    `<footer class="site-footer">` +
    `<div class="footer-inner">` +
    `<p class="copyright">&copy; ${esc(String(year))} -  ${esc(siteName)} by Vanilla JS Development - All rights reserved.</p>` +
    `</div>` +
    `</footer>`
  );
}

export default footerHTML;