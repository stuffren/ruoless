/**
 * 页面模块契约（page contract）- 通用 Vanilla JS 模块
 *
 * 特性：
 * - 定义页面类型枚举与路由元数据（registry）的通用结构
 * - 提供 alias（别名页）、priority（sitemap 优先级）、ogType 的统一查询入口
 * - 静态页 meta 可按路由配置（对象或函数），并与页面模块自身的 title/description 合成
 * - 提供页面模块契约校验（load / title / description / render / header / footer / mount）
 * - 零第三方依赖，浏览器端与 Node（SSG）端均可使用
 *
 * 设计取舍：
 * 本模块无 I/O、无异步、无生命周期，但**必须**由宿主提供路由元数据（registry）与静态页 meta，
 * 因此采用「工厂绑定配置 + 返回纯函数」的形式；不提供全局可变状态，多个实例互不影响。
 *
 * 使用示例：
 *   import { createPageContract, PAGE_TYPES } from './core/page-types/index.js';
 *   const contract = createPageContract({
 *     registry: { '/': { type: PAGE_TYPES.DATA, priority: '1.0' } },
 *     staticMeta: { '/days/': { title: '归档' } }
 *   });
 *   const meta = contract.resolveMeta('/', page, data, ctx);
 */

/** 页面类型枚举（通用，不含任何业务语义） */
export const PAGE_TYPES = {
  LIST: 'list',
  DETAIL: 'detail',
  DATA: 'data',
  STATIC: 'static'
};

/** 路由元数据的默认值 */
const REGISTRY_DEFAULTS = {
  priority: '0.5',
  ogType: 'website'
};

/**
 * 归一化路由元数据条目
 * @param {Object} entry 原始条目
 * @returns {{ type?: string, priority: string, ogType: string, alias: string|null, canonical?: string }}
 */
function normalizeEntry(entry) {
  const raw = entry || {};
  return {
    type: raw.type,
    priority: raw.priority == null ? REGISTRY_DEFAULTS.priority : String(raw.priority),
    ogType: raw.ogType || REGISTRY_DEFAULTS.ogType,
    alias: raw.alias || null,
    canonical: raw.canonical
  };
}

/**
 * 安全调用页面模块的分段方法：非函数返回 undefined，异常可被 onError 降级
 * @param {Function|undefined} fn 目标函数
 * @param {*} self 调用上下文（页面模块本身）
 * @param {Array} args 参数
 * @param {string} phase 阶段名（用于错误上报）
 * @param {Function} [onError] 错误钩子，返回 false 可吞掉异常
 * @returns {*}
 */
function safeCall(fn, self, args, phase, onError) {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn.apply(self, args);
  } catch (err) {
    if (typeof onError === 'function') {
      if (onError(err, { phase }) === false) return undefined;
      return undefined;
    }
    throw err;
  }
}

/**
 * 创建页面契约实例
 * @param {Object} [options]
 * @param {Record<string, Object>} [options.registry] 路由元数据表，键为路由模板（如 '/posts/:id/'）
 * @param {Record<string, Object|Function>} [options.staticMeta] 静态页 meta 表
 *   值为对象时直接返回；为函数时接收 (params, ctx) 返回 { title, description }
 * @param {string} [options.defaultPriority='0.5'] 未登记路由的默认 sitemap 优先级
 * @param {string} [options.defaultOgType='website'] 未登记路由的默认 og:type
 * @param {Function} [options.onError] 错误钩子 (err, { phase })，返回 false 可吞掉异常
 * @returns {PageContract}
 */
export function createPageContract(options = {}) {
  const registry = options.registry || {};
  const staticMeta = options.staticMeta || {};
  const defaults = {
    priority: options.defaultPriority || REGISTRY_DEFAULTS.priority,
    ogType: options.defaultOgType || REGISTRY_DEFAULTS.ogType
  };
  const onError = options.onError;

  /**
   * 获取路由元数据（未登记时返回 null）
   * @param {string} routePath 路由模板
   * @returns {Object|null}
   */
  function getRouteMeta(routePath) {
    const entry = registry[routePath];
    return entry ? normalizeEntry(entry) : null;
  }

  /**
   * 获取路由的 sitemap 优先级
   * @param {string} routePath 路由模板
   * @returns {string}
   */
  function priorityOf(routePath) {
    return getRouteMeta(routePath)?.priority || defaults.priority;
  }

  /**
   * 获取路由的 og:type
   * @param {string} routePath 路由模板
   * @returns {string}
   */
  function ogTypeOf(routePath) {
    return getRouteMeta(routePath)?.ogType || defaults.ogType;
  }

  /**
   * 获取路由的别名目标（用于「最新一期」这类别名页）
   * @param {string} routePath 路由模板
   * @returns {string|null}
   */
  function aliasTarget(routePath) {
    return getRouteMeta(routePath)?.alias || null;
  }

  /**
   * 解析静态页 meta（未配置返回 null）
   * @param {string} routePath 路由模板
   * @param {Object} [params] 路由参数
   * @param {Object} [ctx] 渲染上下文
   * @returns {{ title?: string, description?: string }|null}
   */
  function metaForStatic(routePath, params = {}, ctx = {}) {
    const entry = staticMeta[routePath];
    if (!entry) return null;
    if (typeof entry === 'function') {
      const result = safeCall(entry, null, [params, ctx], 'staticMeta', onError);
      return result || null;
    }
    return entry;
  }

  /**
   * 合成页面 meta：静态页配置 > 页面模块 title/description
   * @param {string} routePath 路由模板
   * @param {Object} page 页面模块
   * @param {*} data 页面数据
   * @param {Object} [ctx] 渲染上下文（含 params）
   * @returns {{ title: string, description: string }}
   */
  function resolveMeta(routePath, page, data, ctx = {}) {
    const params = (ctx && ctx.params) || {};
    const fallback = metaForStatic(routePath, params, ctx);
    if (fallback) {
      return {
        title: fallback.title || '',
        description: fallback.description || ''
      };
    }
    const title = safeCall(page?.title, page, [data], 'title', onError);
    const description = safeCall(page?.description, page, [data, ctx], 'description', onError);
    return {
      title: title == null ? '' : String(title),
      description: description == null ? '' : String(description)
    };
  }

  return {
    registry,
    staticMeta,
    getRouteMeta,
    priorityOf,
    ogTypeOf,
    aliasTarget,
    metaForStatic,
    resolveMeta
  };
}

/**
 * 页面模块契约校验（可选工具，便于开发期自检）
 *
 * 必需：render；推荐：load / title / description / header / footer；可选：mount / adSlot
 *
 * @param {Object} page 页面模块
 * @param {Object} [options]
 * @param {string[]} [options.required=['render']] 必需方法列表
 * @param {string[]} [options.recommended=['load','title','description','header','footer']] 推荐方法列表
 * @returns {{ valid: boolean, missing: string[], warnings: string[] }}
 */
export function validatePageModule(page, options = {}) {
  const required = options.required || ['render'];
  const recommended = options.recommended || ['load', 'title', 'description', 'header', 'footer'];
  const missing = [];
  const warnings = [];

  if (!page || typeof page !== 'object') {
    return { valid: false, missing: required, warnings: ['page 必须是对象'] };
  }

  for (const name of required) {
    if (typeof page[name] !== 'function') missing.push(name);
  }
  for (const name of recommended) {
    if (typeof page[name] !== 'function') warnings.push(`缺少推荐方法: ${name}`);
  }

  if (page.adSlot !== undefined && page.adSlot !== false && typeof page.adSlot !== 'function') {
    warnings.push('adSlot 只能是函数或 false');
  }
  if (page.mount !== undefined && typeof page.mount !== 'function') {
    warnings.push('mount 必须是函数');
  }

  return { valid: missing.length === 0, missing, warnings };
}

export default createPageContract;