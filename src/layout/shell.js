/**
 * 外壳（header / footer / 广告位）运行期同步契约
 *
 * 为什么单独成文件：
 *   页头页脚位于 #route-view 之外，由 SSG wrapper 静态产出，SPA 切换只重绘
 *   #route-view，不会重绘外壳。因此「路由变化后由谁更新外壳」必须有明确归属，
 *   否则会出现「URL 变了、外壳还停留在进入站点时那一页」的静默错误
 *   （导航高亮滞后就是这类错误的典型表现）。
 *
 * 契约（新增外壳交互时必须遵守）：
 *   1. 外壳的静态内容只由构建期 wrapper 产出，运行期不得重建外壳 DOM
 *      （重建会冲掉已绑定的交互监听，例如汉堡菜单）
 *   2. 外壳中「随路由变化的部分」（当前导航高亮等）必须通过本模块的 sync()
 *      更新，不得在 router、页面模块或 main.js 里各自实现一套
 *   3. sync() 的判定口径与构建期 headerHTML 共用 Header 的 isActive，
 *      保证静态产物与运行期状态一致
 *
 * 边界：
 *   - 本模块只负责「原地更新已渲染的外壳」，不生成外壳 HTML
 *   - 构建期（Node）不需要调用本模块，因此不得在模块顶层触碰 document
 */

import { syncActive } from './Header.js';

/**
 * 把含 basePath 的原始路径还原为站内路径
 *
 * 部署在子路径（如 /repo/）时，location.pathname 带前缀，而导航配置与
 * 路由匹配都用「不含 basePath」的站内路径，统一在这里做一次转换。
 *
 * basePath 先去掉尾斜杠再比对：环境变量可能写成 '/repo/'，而路径截取
 * 若按带斜杠的长度进行，会得到 'categories/' 这种缺前导斜杠的结果，
 * 与 router 内部 basePrefix（已去尾斜杠）的口径不一致。
 *
 * 另外要求前缀后必须紧跟 '/' 或已到结尾，避免 '/app' 误吃 '/application/'。
 *
 * @param {string} rawPath 原始路径，可含 basePath
 * @param {string} [basePath='/'] 部署前缀
 * @returns {string} 站内路径，以 / 开头
 */
export function toSitePath(rawPath, basePath = '/') {
  const base = basePath && basePath !== '/' ? basePath.replace(/\/$/, '') : '';
  if (base && (rawPath === base || rawPath.startsWith(`${base}/`))) {
    return rawPath.slice(base.length) || '/';
  }
  return rawPath;
}

/**
 * 创建外壳同步器
 *
 * @param {Object} options
 * @param {string} [options.basePath='/'] 部署前缀
 * @param {HTMLElement|Document} [options.root] 外壳容器，默认 document
 * @returns {(rawPath?: string) => void} sync 函数；不传参时取当前 location
 */
export function createShellSync({ basePath = '/', root } = {}) {
  const container = root || (typeof document === 'undefined' ? null : document);

  return function syncShell(rawPath) {
    if (!container) return;
    const target = rawPath || (typeof window === 'undefined' ? '/' : window.location.pathname);
    syncActive(container, toSitePath(target, basePath));
  };
}