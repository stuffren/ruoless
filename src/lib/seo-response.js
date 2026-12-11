/**
 * 运行期 SEO 应答（head 刷新 + canonical 补全）
 *
 * 为什么需要这个文件：
 *   构建期与运行期共用同一套 SEO 口径（站点名后缀由 SEO 管理器统一追加），
 *   此前 titleSeparator、respond() 的刷 head 逻辑都写在 router 内部，
 *   与 scripts/build.js 各有一份配置，靠注释维持一致。集中到这里后，
 *   两端 import 同一份实现，口径由代码保证。
 *
 * 与构建期的分工：
 *   构建期用 seo.generateHeadHTML() 产出静态 head；
 *   运行期用 seo.setPageMeta() 在导航后原地刷新 head。
 *   本模块只负责运行期这一侧，不生成静态 head。
 *
 * 设计约束：
 *   - 模块顶层不得触碰 window / document（构建期会 import 本模块）
 *   - canonical 一律经调用方传入的 canonicalUrl 拼接，不硬编码 basePath
 */

import { createSEOManager } from '../../core/seo/seo.js';

/** title 分隔符：构建期与运行期共用，避免出现「关于 | ruoless | ruoless」 */
export const TITLE_SEPARATOR = ' | ';

/**
 * 创建站点 SEO 管理器
 *
 * 构建期与运行期都从这里创建，保证 titleSeparator 等口径只有一处。
 *
 * @param {{ siteName: string, baseUrl: string }} options
 * @returns {Object} core/seo 的 SEO 管理器实例
 */
export function createSiteSEO({ siteName, baseUrl }) {
  return createSEOManager({
    siteName,
    baseUrl,
    titleSeparator: TITLE_SEPARATOR
  });
}

/**
 * 把站内路径补成绝对地址
 *
 * SITE_BASE_URL 留空时（本地 dev / 预览）canonicalUrl() 只能产出站内相对路径，
 * 而浏览器端的 canonical 应当是绝对地址。此时按当前 origin 补全，
 * 保证 dev 与线上产出的 head 结构一致，且不会写入相对 canonical。
 *
 * @param {string} path 站内或绝对地址
 * @param {string} origin 当前站点 origin，如 https://example.com
 * @returns {string}
 */
export function toAbsoluteUrl(path, origin) {
  return /^https?:\/\//i.test(path) ? path : `${origin}${path}`;
}

/**
 * 创建应答函数：渲染前先刷新 head，再返回正文
 *
 * 为什么必须显式刷 head：core 的 _render() 对字符串返回值是
 * `container.innerHTML = result; return;`——提前 return 就不会走 onTitleChange，
 * 因此 title / canonical / OG 只能由本函数显式更新，否则 SPA 导航后 head
 * 会一直停留在上一页，出现「URL 变了、标题还是旧的」这类静默错误。
 *
 * canonical 一律取列表页第 1 页的地址：分页靠 ?page= 区分内容，但搜索结果
 * 应收敛到列表页本身，避免 ?page=2 被当作独立页面重复收录。
 *
 * 404 等兜底页传 noindex: true：SEO 管理器会写入 robots=noindex 并移除 canonical，
 * 避免这些页面被收录，也避免残留上一个页面的正规地址。
 *
 * @param {Object} deps
 * @param {Object} deps.seo createSiteSEO 产出的 SEO 管理器
 * @param {(path: string) => string} deps.canonicalUrl 站内路径 → 规范地址
 * @param {() => string} [deps.getOrigin] 当前 origin 取值函数（默认读 window.location）
 * @returns {(html: string, page?: Object) => string}
 */
export function createResponder({ seo, canonicalUrl, getOrigin }) {
  const origin =
    getOrigin ||
    (() => (typeof window === 'undefined' ? '' : window.location.origin));

  return function respond(html, page = {}) {
    const { title, description, type = 'website', path, noindex = false } = page;

    if (noindex) {
      seo.setPageMeta({
        title: title || '',
        description: description || '',
        type,
        noindex: true
      });
      return html;
    }

    const canonical = canonicalUrl(path);
    seo.setPageMeta({
      title: title || '',
      description: description || '',
      type,
      url: toAbsoluteUrl(canonical, origin())
    });
    return html;
  };
}