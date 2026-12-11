/**
 * 运行期取数与分页工具（Node 与浏览器通用）
 *
 * 为什么需要这个文件：
 *   分页常量、分页算法、ctx 结构、静态正文抽取这些逻辑，构建期
 *   （scripts/build.js）与运行期（src/router）各写过一份，此前只靠
 *   「与 build.js 同一口径」这类注释维持一致——改了一处忘另一处就会
 *   产生静默错误（例如首页静态产 10 篇、SPA 分页按 8 篇切）。
 *   集中到这里后，两端 import 同一份实现，一致由代码保证，不再靠注释。
 *
 * 设计约束：
 *   - 不读任何构建期注入的全局常量（Node 构建端不存在 __SITE_NAME__ 等），
 *     站点信息一律由调用方以参数传入
 *   - 不碰 document / window；DOMParser 只在被调用的函数体内使用
 *   - 取数地址一律经调用方传入的 url() 拼接，不硬编码 basePath
 */

/** 首页每页篇数（构建期与运行期共用） */
export const HOME_PAGE_SIZE = 10;

/** 分类详情 / 标签详情每页篇数（构建期与运行期共用） */
export const DETAIL_PAGE_SIZE = 20;

/** 静态页文档缓存上限：超出后按插入顺序淘汰最旧项，避免 SPA 会话内 DOM 树无限累积 */
const STATIC_DOC_CACHE_LIMIT = 30;

/**
 * 从 query 中解析页码
 *
 * 口径：非数字、负数、0、1 一律视为第 1 页，保证「首屏 URL 不带 ?page=」
 * 与「?page=1」渲染出同一份内容，不会出现空列表。
 *
 * @param {Object} query router 传入的 query 对象
 * @returns {number} ≥1 的整数页码
 */
export function pageNumber(query) {
  const parsed = Number.parseInt(query && query.page, 10);
  return Number.isFinite(parsed) && parsed > 1 ? parsed : 1;
}

/**
 * 按页码切出当页数据
 *
 * 页码越界时收敛到最后一页，避免 ?page=999 得到空列表却仍显示「第 999 页」。
 *
 * @param {Array} all 全量数据
 * @param {number} page 请求页码（≥1）
 * @param {number} size 每页条数
 * @returns {{ posts: Array, page: number, totalPages: number }}
 */
export function paginate(all, page, size) {
  const list = all || [];
  const totalPages = Math.ceil(list.length / size) || 1;
  const current = Math.min(Math.max(page, 1), totalPages);
  const start = (current - 1) * size;
  return { posts: list.slice(start, start + size), page: current, totalPages };
}

/**
 * 创建一个有容量上限的缓存容器
 *
 * 为什么需要上限：静态页缓存存的是 DOMParser 解析出的 Document，
 * 一棵 DOM 树往往数百 KB。无界 Map 会让内存随浏览篇数持续增长，
 * 而 SPA 会话内用户可能翻阅几十篇。超出上限时按插入顺序淘汰最旧项
 * （最近写入的项会被 delete 后重新 set，从而落到队尾，近似 LRU）。
 *
 * @param {number} [limit=Infinity] 最大条目数，Infinity 表示不限制
 * @returns {{ get: Function, has: Function, set: Function, delete: Function, size: number }}
 */
export function createCache(limit = Infinity) {
  const store = new Map();

  return {
    get(key) {
      return store.get(key);
    },
    has(key) {
      return store.has(key);
    },
    set(key, value) {
      if (store.has(key)) store.delete(key);
      store.set(key, value);
      if (Number.isFinite(limit) && store.size > limit) {
        store.delete(store.keys().next().value);
      }
      return value;
    },
    delete(key) {
      return store.delete(key);
    },
    get size() {
      return store.size;
    }
  };
}

/**
 * 缓存一个取数 Promise，失败时自动剔除缓存项
 *
 * 为什么必须剔除：
 *   Map 里存的是 Promise，一旦这次请求失败（HTTP 非 2xx 或网络中断），
 *   这个已 rejected 的 Promise 会被永久复用，导致该资源在整个会话内
 *   再也取不到——用户刷新页面也救不回来，属于「一次抖动、全程白屏」。
 *   失败即删除缓存，后续调用会发起新请求，使缓存只固定「成功」的结果。
 *
 * @param {Object} cache 缓存容器（createCache 的返回值）
 * @param {string} key 缓存键
 * @param {() => Promise<any>} loader 只在未命中时调用的取数函数
 * @returns {Promise<any>}
 */
export function cached(cache, key, loader) {
  if (!cache.has(key)) {
    const promise = loader().catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, promise);
  }
  return cache.get(key);
}

/**
 * 创建轻量索引 JSON 的取数器（每个文件至多一次成功请求）
 *
 * @param {{ url: (path: string) => string }} deps url 为拼接 basePath 的函数
 * @returns {(name: string) => Promise<any>}
 */
export function createJsonLoader({ url }) {
  const jsonCache = createCache();

  return function loadJSON(name) {
    return cached(jsonCache, name, () =>
      fetch(url(`/${name}`)).then((res) => {
        if (!res.ok) throw new Error(`[router] 取数失败 ${name}：HTTP ${res.status}`);
        return res.json();
      })
    );
  };
}

/**
 * 创建静态页文档的取数器（按路径缓存，正文与 head 元信息共用一次 fetch）
 *
 * @param {{ url: (path: string) => string, limit?: number }} deps
 * @returns {(path: string) => Promise<Document>}
 */
export function createStaticDocLoader({ url, limit = STATIC_DOC_CACHE_LIMIT }) {
  const pageCache = createCache(limit);

  return function loadStaticDoc(path) {
    return cached(pageCache, path, () =>
      fetch(url(path))
        .then((res) => {
          if (!res.ok) throw new Error(`[router] 取数失败 ${path}：HTTP ${res.status}`);
          return res.text();
        })
        .then((html) => new DOMParser().parseFromString(html, 'text/html'))
    );
  };
}

/**
 * 从静态页文档中取出正文 HTML
 *
 * 说明：正文只存在于产物页（posts/:slug/index.html、about/index.html），
 * 运行期不重算 Markdown，直接复用 SSG 产物，保证「静态页正文」与
 * 「SPA 渲染正文」永远一致。
 *
 * @param {Document} doc 静态页文档
 * @param {string} path 站内路径（仅用于报错定位）
 * @returns {string}
 */
export function bodyFromDoc(doc, path) {
  // 优先取约定的正文区；取不到再退回整个路由容器，避免因标记缺失而整页失败
  const body = doc.querySelector('[data-page-body]');
  if (body) return body.outerHTML;
  const view = doc.getElementById('route-view');
  if (!view) throw new Error(`[router] 静态页缺少正文区与 #route-view：${path}`);
  return view.innerHTML.trim();
}

/**
 * 从静态页文档的 head 还原页面标题与描述
 *
 * 构建期 head 里的 title 是「页面部分 | 站点名」，而 SEO 管理器会再追加一次
 * 站点名，因此这里必须先剥掉后缀，否则会得到「关于 | ruoless | ruoless」。
 *
 * @param {Document} doc 静态页文档
 * @param {string} [siteName] 站点名（用于剥掉 title 后缀）
 * @returns {{ title: string, description: string }}
 */
export function headMetaFromDoc(doc, siteName) {
  const suffix = siteName ? ` | ${siteName}` : '';
  const raw = (doc.querySelector('title') && doc.querySelector('title').textContent) || '';
  const title = suffix && raw.endsWith(suffix) ? raw.slice(0, -suffix.length) : raw;
  const descEl = doc.querySelector('meta[name="description"]');
  return { title, description: (descEl && descEl.getAttribute('content')) || '' };
}

/**
 * 创建页面模块的渲染上下文工厂
 *
 * 构建期与运行期必须产出同结构的 ctx，页面模块只认这个对象，
 * 因此两端都从这里生成，不再各写一份。
 *
 * @param {Object} deps
 * @param {(path: string) => string} deps.url
 * @param {(path: string) => string} deps.canonicalUrl
 * @param {string} [deps.siteName]
 * @param {string} [deps.siteDescription]
 * @param {Object} [deps.defaults] 每次都要注入的固定字段（如构建期的 slug→展示名映射）
 * @returns {(extra?: Object) => Object}
 */
export function createCtxFactory({ url, canonicalUrl, siteName, siteDescription, defaults = {} }) {
  return function makeCtx(extra = {}) {
    return {
      url,
      canonicalUrl,
      siteName,
      siteDescription,
      ...defaults,
      ...extra
    };
  };
}

/**
 * 创建共享 ctx 提供器（运行期专用）
 *
 * slug → 展示名映射由 categories.json / tags.json 还原，只取一次。
 *
 * 不能在失败时留住 Promise：依赖的两份 JSON 若取数失败，ctxPromise
 * 会变成永久 rejected，之后所有页面都拿不到 ctx。失败时清空引用，
 * 下次调用重新计算。
 *
 * @param {{ loadJSON: Function, makeCtx: Function }} deps
 * @returns {() => Promise<Object>}
 */
export function createCtxProvider({ loadJSON, makeCtx }) {
  let ctxPromise = null;

  return function getCtx() {
    if (!ctxPromise) {
      ctxPromise = Promise.all([loadJSON('categories.json'), loadJSON('tags.json')])
        .then(([categories, tags]) =>
          makeCtx({
            categoryNames: Object.fromEntries(categories.map((c) => [c.slug, c.name])),
            tagNames: Object.fromEntries(tags.map((t) => [t.slug, t.name]))
          })
        )
        .catch((error) => {
          ctxPromise = null;
          throw error;
        });
    }
    return ctxPromise;
  };
}