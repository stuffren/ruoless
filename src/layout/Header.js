/**
 * 页头组件（纯字符串拼接，Node 与浏览器通用）
 *
 * 设计约束：
 *   - 不触碰 document / window，构建期（SSG）必须能直接调用
 *   - 链接一律经 ctx.url() 拼接 basePath，禁止硬编码前缀
 *   - 导航顺序取自 NavigationConfig.js，本文件不维护第二份列表
 *
 * 高亮规则：
 *   首页仅在完全相等时高亮；其余项在路径前缀匹配时高亮，
 *   这样 /categories/tech/ 也能让「分类」项保持高亮。
 */

import { esc } from '../lib/format.js';
import { navItems } from './NavigationConfig.js';

/**
 * 判断某个导航项在当前路径下是否处于激活状态
 * @param {string} itemHref 导航项配置里的 href（不含 basePath）
 * @param {string} activePath 当前页面路径（不含 basePath，以 / 开头）
 * @returns {boolean}
 */
function isActive(itemHref, activePath) {
  if (!activePath) return false;
  if (itemHref === '/') return activePath === '/';
  return activePath === itemHref || activePath.startsWith(itemHref);
}

/**
 * 把激活状态同步到已渲染的导航项上（仅浏览器端调用）
 *
 * 为什么需要：页头位于 #route-view 之外，SPA 切换只重绘正文，
 * 构建期写死的 active 类会停留在初始页。这里复用与 headerHTML 相同的
 * isActive 判定，原地同步 class / aria-current，不重建 DOM，
 * 因此不会冲掉 bindHeader 已绑定的汉堡菜单监听。
 *
 * @param {HTMLElement} root 页头容器或 document
 * @param {string} activePath 当前页面路径（不含 basePath，以 / 开头）
 */
export function syncActive(root, activePath) {
  if (typeof document === 'undefined' || !root || !root.querySelectorAll) return;

  navItems.forEach((item, index) => {
    const active = isActive(item.href, activePath);
    root.querySelectorAll('.nav-link').forEach((link) => {
      if (link.dataset.navIndex !== String(index)) return;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  });
}

/**
 * 生成页头 HTML
 *
 * @param {string} activePath 当前页面路径（不含 basePath），如 '/categories/tech/'
 * @param {Object} ctx 页面上下文
 * @param {(path: string) => string} ctx.url 路径解析函数（自动补 basePath）
 * @param {string} [ctx.siteName] 站点名
 * @returns {string}
 */
export function headerHTML(activePath, ctx = {}) {
  const url = ctx.url || ((p) => p);
  const siteName = ctx.siteName || 'ruoless';

  const renderLinks = navItems
    .map((item, index) => {
      const href = url(item.href);
      const active = isActive(item.href, activePath);
      const cls = active ? 'nav-link active' : 'nav-link';
      const current = active ? ' aria-current="page"' : '';
      return `<a class="${cls}" href="${esc(href)}" data-nav-index="${index}"${current}>${esc(item.label)}</a>`;
    })
    .join('');

  return (
    `<header class="site-header">` +
    `<div class="header-inner">` +
    `<a class="site-brand" href="${esc(url('/'))}">${esc(siteName)}</a>` +
    `<nav class="nav-desktop" aria-label="主导航">${renderLinks}</nav>` +
    `<button class="nav-toggle" type="button" aria-label="展开导航" aria-expanded="false" aria-controls="nav-mobile">` +
    `<span class="nav-toggle-bar"></span>` +
    `<span class="nav-toggle-bar"></span>` +
    `<span class="nav-toggle-bar"></span>` +
    `</button>` +
    `</div>` +
    `<nav class="nav-mobile" id="nav-mobile" aria-label="移动端导航">${renderLinks}</nav>` +
    `</header>`
  );
}

/**
 * 绑定汉堡菜单交互（仅浏览器端调用）
 *
 * 幂等要求：重复调用不得重复挂监听。
 * 用 dataset.bound 标记，页面切换后重复 mount 也安全。
 *
 * 三条必须处理的细节：
 *   1. 点击链接后收起菜单——否则导航过去了菜单还开着，遮住正文
 *   2. 视口拉宽到桌面宽度时重置为收起——否则桌面态残留 open 状态
 *   3. aria-expanded 与视觉状态始终同步，键盘/读屏用户才能感知开合
 *
 * @param {HTMLElement} root 页头容器或 document
 */
export function bindHeader(root) {
  if (typeof document === 'undefined' || !root) return;

  const toggle = root.querySelector ? root.querySelector('.nav-toggle') : null;
  const mobile = root.querySelector ? root.querySelector('.nav-mobile') : null;
  if (!toggle || !mobile) return;

  if (toggle.dataset.bound === '1') return;
  toggle.dataset.bound = '1';

  const setOpen = (opened) => {
    mobile.classList.toggle('open', opened);
    toggle.setAttribute('aria-expanded', opened ? 'true' : 'false');
  };

  toggle.addEventListener('click', () => {
    setOpen(!mobile.classList.contains('open'));
  });

  mobile.addEventListener('click', (event) => {
    const link = event.target && event.target.closest ? event.target.closest('a') : null;
    if (link) setOpen(false);
  });

  const desktopQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(min-width: 768px)')
    : null;

  if (desktopQuery) {
    const onChange = (event) => {
      if (event.matches) setOpen(false);
    };
    if (typeof desktopQuery.addEventListener === 'function') {
      desktopQuery.addEventListener('change', onChange);
    } else if (typeof desktopQuery.addListener === 'function') {
      desktopQuery.addListener(onChange);
    }
  }
}

export default headerHTML;