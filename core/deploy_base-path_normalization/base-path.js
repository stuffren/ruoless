/**
 * 基路径适配（base-path normalization）- 通用 Vanilla JS 模块
 *
 * 特性：
 * - 子路径前缀补全：把站内相对路径拼成带部署前缀的可访问地址
 * - canonical 归一：拼出绝对地址，并自动识别「站点域名本身已含子路径」的情况，避免重复前缀
 * - basePath / siteBaseUrl 做宽松归一：缺斜杠、多斜杠、带尾斜杠、空值均可安全处理
 * - 零第三方依赖、无 DOM 依赖、无全局变量读取，浏览器与 Node（SSG）通用
 *
 * 设计取舍：
 * 本模块无状态、无生命周期，但需要宿主提供 basePath 与 siteBaseUrl（属配置数据），
 * 因此主 API 为「纯函数 + 配置参数」，同时提供 createPathResolver 工厂做一次绑定，
 * 便于在页面模块、组件、构建脚本中反复调用时避免重复传参。
 *
 * 使用示例：
 *   import { url, canonicalUrl } from './core/deploy_base-path_normalization/index.js';
 *   url('/posts/1/', { basePath: '/d6b/' });                                  // /d6b/posts/1/
 *   canonicalUrl('/', { basePath: '/d6b/', siteBaseUrl: 'https://a.github.io/d6b' });
 *                                                                            // https://a.github.io/d6b/
 */

/** 默认配置 */
const DEFAULTS = {
  basePath: '/',
  siteBaseUrl: ''
};

/**
 * 归一化部署前缀：保证以 `/` 开头、以 `/` 结尾，并合并重复斜杠
 * @param {string} [basePath] 原始前缀（如 'd6b'、'/d6b'、'/d6b/'、''）
 * @returns {string} 形如 `/` 或 `/d6b/`
 */
export function normalizeBasePath(basePath) {
  if (basePath == null) return '/';
  let path = String(basePath).trim();
  if (!path) return '/';
  if (!path.startsWith('/')) path = `/${path}`;
  if (!path.endsWith('/')) path = `${path}/`;
  return path.replace(/\/{2,}/g, '/');
}

/**
 * 归一化站点基础地址：去掉末尾所有 `/`
 * @param {string} [siteBaseUrl] 原始地址
 * @returns {string} 形如 `https://example.com`，空值返回空串
 */
export function normalizeSiteBaseUrl(siteBaseUrl) {
  if (siteBaseUrl == null) return '';
  return String(siteBaseUrl).trim().replace(/\/+$/, '');
}

/**
 * 去掉路径前缀的所有前导斜杠（站内路径统一按「相对」处理）
 * @param {string} [path] 原始路径
 * @returns {string}
 */
function stripLeadingSlashes(path) {
  if (path == null) return '';
  return String(path).replace(/^\/+/, '');
}

/**
 * 子路径前缀补全：`url('/posts/1/')` → `/d6b/posts/1/`
 * 说明：入参是否带前导 `/` 均可，空路径返回前缀本身（保证站点根可点）。
 * @param {string} [path] 站内路径
 * @param {Object} [options]
 * @param {string} [options.basePath='/'] 部署前缀
 * @returns {string}
 */
export function url(path, options = {}) {
  const basePath = normalizeBasePath(options.basePath === undefined ? DEFAULTS.basePath : options.basePath);
  return `${basePath}${stripLeadingSlashes(path)}`;
}

/**
 * canonical 归一：拼出绝对地址
 * 若 siteBaseUrl 本身已以 basePath（去尾斜杠）结尾，说明域名已包含子路径，
 * 此时不再重复拼接前缀，只补一个 `/`，避免出现 `/d6b/d6b/`。
 * @param {string} [path] 站内路径
 * @param {Object} [options]
 * @param {string} [options.basePath='/'] 部署前缀
 * @param {string} [options.siteBaseUrl] 站点基础地址（如 `https://example.com`）
 * @returns {string}
 */
export function canonicalUrl(path, options = {}) {
  const basePath = normalizeBasePath(options.basePath === undefined ? DEFAULTS.basePath : options.basePath);
  const siteBaseUrl = normalizeSiteBaseUrl(options.siteBaseUrl === undefined ? DEFAULTS.siteBaseUrl : options.siteBaseUrl);
  const relative = stripLeadingSlashes(path);
  const alreadyIncluded = basePath !== '/' && siteBaseUrl.endsWith(basePath.replace(/\/$/, ''));
  return `${siteBaseUrl}${alreadyIncluded ? '/' : basePath}${relative}`;
}

/**
 * 可选扩展：把 basePath / siteBaseUrl 绑定一次，返回一组免传参的函数
 * @param {Object} [options]
 * @param {string} [options.basePath='/'] 部署前缀
 * @param {string} [options.siteBaseUrl] 站点基础地址
 * @returns {{
 *   basePath: string,
 *   basePathWithSlash: string,
 *   siteBaseUrl: string,
 *   url: (path?: string) => string,
 *   canonicalUrl: (path?: string) => string
 * }}
 */
export function createPathResolver(options = {}) {
  const basePath = normalizeBasePath(options.basePath === undefined ? DEFAULTS.basePath : options.basePath);
  const siteBaseUrl = normalizeSiteBaseUrl(options.siteBaseUrl === undefined ? DEFAULTS.siteBaseUrl : options.siteBaseUrl);

  return {
    basePath,
    basePathWithSlash: basePath,
    siteBaseUrl,
    url: (path) => url(path, { basePath }),
    canonicalUrl: (path) => canonicalUrl(path, { basePath, siteBaseUrl })
  };
}

export default {
  normalizeBasePath,
  normalizeSiteBaseUrl,
  url,
  canonicalUrl,
  createPathResolver
};