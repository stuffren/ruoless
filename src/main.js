/**
 * 前端入口（P0-7 运行期接管 + P1-6 广告激活）
 *
 * 只做四件事：
 *   1. 找到路由容器 #route-view
 *   2. 交给 src/router 注册路由并初始化（首次解析保留 SSG 静态正文）
 *   3. 绑定页头汉堡菜单（幂等，重复调用安全）
 *   4. 激活位于 #route-view 之外的广告位
 *
 * 注意：header / footer / 广告位位于 #route-view 之外，本文件不碰它们的内容，
 * 只对页头做一次交互绑定，保证页面切换后菜单仍可用。
 *
 * 广告位为什么只激活一次：
 *   广告位由 wrapper 静态产出在 footer 上方，与 #route-view 平级，
 *   路由切换只会清空 #route-view，广告位 DOM 本身不会被销毁。
 *   因此首次激活后 ins 一直有效；mountAdSlot 内部还有 data-ad-mounted
 *   幂等标记，即便重复调用也不会重复 push 造成 TagError。
 */

import { createAppRouter } from './router/index.js';
import { bindHeader } from './layout/Header.js';
import { adSlotMarkup, activateAdSlot } from './layout/AdSlot.js';
import './styles/main.css';

/**
 * 运行期广告配置
 *
 * import.meta.env.DEV 由 Vite 在构建期静态替换：dev 下为 true、prod 下为 false。
 * 未配置 client/slot 时，dev 出占位块便于核对排版，prod 出空串不留空白——
 * 与构建期产物口径一致（构建期 isDev 恒为 false）。
 */
const adsConfig = {
  client: __ADSENSE_CLIENT__,
  slot: __ADSENSE_SLOT__,
  isDev: import.meta.env.DEV
};

const routeView = document.getElementById('route-view');

if (routeView) {
  const app = createAppRouter(routeView);
  app.init();
}

bindHeader(document);

/**
 * 广告位挂载：优先复用 SSG 已产出的节点，缺失时补一个
 *
 * 构建期未配置 client/slot 时产物里没有广告位，而 dev 下需要看到占位块，
 * 因此这里按「有则用、无则建」处理。挂载点选在 footer 之前，
 * 与构建期 wrapper 的位置保持同一顺序，避免 dev 与 prod 版式不一致。
 */
function mountAdSlot() {
  const footer = document.querySelector('.site-footer');
  if (!footer || !footer.parentElement) return null;

  let slot = document.querySelector('.ad-slot');
  if (!slot) {
    const html = adSlotMarkup(adsConfig);
    if (!html) return null;

    const template = document.createElement('template');
    template.innerHTML = html.trim();
    slot = template.content.firstElementChild;
    footer.parentElement.insertBefore(slot, footer);
  }

  return slot;
}

const adSlot = mountAdSlot();
if (adSlot) {
  activateAdSlot(document, adsConfig);
}