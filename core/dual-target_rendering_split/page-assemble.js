/**
 * 双端渲染拆分（Dual-target rendering split）
 *
 * 职责：把一个「页面模块」拆成 header / body / adSlot / footer 四段，
 * 让同一份页面定义同时产出两种形态：
 *   1. HTML 字符串 —— 供 SSG / SSR 在构建端落盘
 *   2. DOM 元素     —— 供浏览器 SPA 运行端插入容器
 *
 * 设计取舍：本模块无状态、无生命周期、配置全部有默认值，因此不提供工厂函数，
 * 只导出纯函数；所有业务差异（广告位实现、根节点类名、挂载顺序）通过 options 注入。
 *
 * 页面模块契约（page）：
 *   {
 *     render(data, ctx): string,                       // 必需：主体内容
 *     header?(data, ctx): string,                      // 可选：页头
 *     footer?(data, ctx): string,                      // 可选：页脚
 *     adSlot?: false | ((data, ctx) => string),        // 可选：false 表示禁用广告位
 *     mount?(el, data, ctx): void                      // 可选：挂载后的交互绑定
 *   }
 *
 * 使用示例：
 *   import { assembleHTML, assembleElement } from './index.js';
 *   const html = assembleHTML(page, data, ctx);
 *   const el = assembleElement(page, data, ctx, { adSlot: { render, mount } });
 */

/** 默认分段顺序（可被 options.segmentOrder 覆盖） */
const DEFAULT_SEGMENT_ORDER = ['header', 'body', 'adSlot', 'footer'];

/**
 * 断言页面模块的最低契约
 * @param {Object} page 页面模块对象
 */
function assertPage(page) {
  if (!page || typeof page !== 'object') {
    throw new TypeError('[page-assemble] page 必须是一个页面模块对象');
  }
  if (typeof page.render !== 'function') {
    throw new TypeError('[page-assemble] page.render 必须是函数');
  }
}

/**
 * 归一化分段返回值：null / undefined 视为空段，非字符串直接报错，
 * 避免把 [object Object] 这类脏数据静默写进 DOM。
 * @param {*} value 分段渲染结果
 * @param {string} name 分段名
 * @returns {string}
 */
function normalizeHTML(value, name) {
  if (value == null) return '';
  if (typeof value !== 'string') {
    throw new TypeError(`[page-assemble] 分段 ${name} 的返回值必须是字符串，实际为 ${typeof value}`);
  }
  return value;
}

/**
 * 解析广告位分段
 * 优先级：page.adSlot 函数 > page.adSlot === false（禁用）> options.adSlot.render > 空串
 * @param {Object} page 页面模块
 * @param {*} data 页面数据
 * @param {*} ctx 渲染上下文
 * @param {Object} options 配置项
 * @returns {string}
 */
function resolveAdSlot(page, data, ctx, options) {
  if (typeof page.adSlot === 'function') {
    return normalizeHTML(page.adSlot(data, ctx), 'adSlot');
  }
  if (page.adSlot === false) return '';
  const renderer = options.adSlot && options.adSlot.render;
  if (typeof renderer === 'function') {
    return normalizeHTML(renderer(data, ctx, page), 'adSlot');
  }
  return '';
}

/**
 * 渲染单个分段
 * - body 固定走 page.render
 * - adSlot 走专用解析逻辑
 * - 其余分段：page 上有同名函数则调用，否则视为空段（便于扩展自定义分段）
 * @param {string} name 分段名
 * @param {Object} page 页面模块
 * @param {*} data 页面数据
 * @param {*} ctx 渲染上下文
 * @param {Object} options 配置项
 * @returns {string}
 */
function resolveSegment(name, page, data, ctx, options) {
  if (name === 'body') {
    return normalizeHTML(page.render(data, ctx), 'render');
  }
  if (name === 'adSlot') {
    return resolveAdSlot(page, data, ctx, options);
  }
  const renderer = page[name];
  return typeof renderer === 'function'
    ? normalizeHTML(renderer(data, ctx), name)
    : '';
}

/**
 * 把页面模块拆成分段对象（不拼接，便于调用方按需组合）
 * @param {Object} page 页面模块
 * @param {*} data 页面数据
 * @param {*} ctx 渲染上下文
 * @param {Object} [options]
 * @param {string[]} [options.segmentOrder] 分段顺序，默认 ['header','body','adSlot','footer']
 * @param {{ render?: Function }} [options.adSlot] 广告位渲染器，接收 (data, ctx, page)
 * @returns {{ [segment: string]: string }}
 */
export function assembleSegments(page, data, ctx, options = {}) {
  assertPage(page);
  const order = options.segmentOrder || DEFAULT_SEGMENT_ORDER;
  const segments = {};
  for (const name of order) {
    segments[name] = resolveSegment(name, page, data, ctx, options);
  }
  return segments;
}

/**
 * 拼接为完整 HTML 字符串（SSG / SSR 端使用）
 * @param {Object} page 页面模块
 * @param {*} data 页面数据
 * @param {*} ctx 渲染上下文
 * @param {Object} [options]
 * @param {string[]} [options.segmentOrder] 分段顺序
 * @param {{ render?: Function }} [options.adSlot] 广告位渲染器
 * @param {string} [options.separator='\n'] 分段连接符
 * @param {boolean} [options.trim=true] 是否去掉首尾空白
 * @returns {string}
 */
export function assembleHTML(page, data, ctx, options = {}) {
  const order = options.segmentOrder || DEFAULT_SEGMENT_ORDER;
  const segments = assembleSegments(page, data, ctx, options);
  const html = order.map((name) => segments[name] ?? '').join(options.separator ?? '\n');
  return options.trim === false ? html : html.trim();
}

/**
 * 默认元素工厂：依赖浏览器 DOM
 * @returns {HTMLElement}
 */
function defaultCreateElement() {
  if (typeof document === 'undefined') {
    throw new Error('[page-assemble] assembleElement 需要 DOM 环境；构建端请改用 assembleHTML，或通过 options.createElement 注入元素工厂');
  }
  return document.createElement('div');
}

/**
 * 统一的错误处理：有 onError 钩子时交由调用方决定是否吞掉异常
 * @param {Error} err 异常对象
 * @param {Object} info 上下文信息 { phase, segment }
 * @param {Function} [onError] 错误钩子，返回 false 表示吞掉异常
 */
function handleError(err, info, onError) {
  if (typeof onError === 'function') {
    const result = onError(err, info);
    if (result === false) return;
  }
  throw err;
}

/**
 * 生成 DOM 元素（浏览器 SPA 端使用）
 * 顺序：创建节点 → 写入 HTML → page.mount → 广告位 mount → onMount 钩子
 * @param {Object} page 页面模块
 * @param {*} data 页面数据
 * @param {*} ctx 渲染上下文
 * @param {Object} [options]
 * @param {string|false} [options.rootClass='page-root'] 根节点类名，false 表示不设置
 * @param {string[]} [options.segmentOrder] 分段顺序
 * @param {{ render?: Function, mount?: Function }} [options.adSlot] 广告位渲染器与挂载器
 * @param {Function} [options.createElement] 自定义元素工厂（Node / jsdom 场景）
 * @param {Function} [options.onMount] 全部挂载完成后的钩子，接收 (el, page, data, ctx)
 * @param {Function} [options.onError] 挂载阶段错误钩子，接收 (err, { phase })
 * @returns {HTMLElement}
 */
export function assembleElement(page, data, ctx, options = {}) {
  assertPage(page);
  const html = assembleHTML(page, data, ctx, options);
  const create = typeof options.createElement === 'function' ? options.createElement : defaultCreateElement;
  const el = create();

  const rootClass = options.rootClass === undefined ? 'page-root' : options.rootClass;
  if (rootClass !== false) el.className = rootClass;
  el.innerHTML = html;

  if (typeof page.mount === 'function') {
    try {
      page.mount(el, data, ctx);
    } catch (err) {
      handleError(err, { phase: 'page.mount' }, options.onError);
    }
  }

  const adSlotMount = options.adSlot && options.adSlot.mount;
  if (typeof adSlotMount === 'function') {
    try {
      adSlotMount(el, data, ctx);
    } catch (err) {
      handleError(err, { phase: 'adSlot.mount' }, options.onError);
    }
  }

  if (typeof options.onMount === 'function') {
    try {
      options.onMount(el, page, data, ctx);
    } catch (err) {
      handleError(err, { phase: 'onMount' }, options.onError);
    }
  }

  return el;
}

export default { assembleSegments, assembleHTML, assembleElement };