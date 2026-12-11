/**
 * 运行期路由接管（P0-7）
 *
 * 职责边界：
 *   本文件只做「注册路由 + 让 handler 产出字符串」，页面正文一律交给 src/pages/*.js，
 *   与 scripts/build.js 复用同一份页面模块与同一套 ctx 结构（全局约束 #9）。
 *
 * 两个必须守住的点：
 *   1. header/footer 在 SSG wrapper 里位于 #route-view 之外，Router 只清空 #route-view，
 *      因此页面切换全程不会把页头页脚冲掉。
 *   2. Router.init() 会无条件 resolve() 一次，而 _render() 对字符串结果是
 *      `container.innerHTML = result`。若首次解析照常渲染，SSG 产出的静态正文
 *      会在页面加载瞬间被替换（甚至被清空）。所以首次解析必须「原样返回当前
 *      #route-view.innerHTML」——字符串分支不会先清空容器，等价于一次无操作。
 *
 * 硬约束：
 *   - 路径一律经 createPathResolver 拼接，不硬编码 basePath
 *   - 页面模块只收 (data, ctx)，本文件不往页面模块里塞全局依赖
 *   - 轻量索引走 fetch + 模块级缓存，每份 JSON 至多取一次
 */

import { createRouter } from '../../core/spa_router/router.js';
import { createPathResolver } from '../../core/deploy_base-path_normalization/base-path.js';
import { createShellSync, toSitePath } from '../layout/shell.js';
import { createResponder, createSiteSEO } from '../lib/seo-response.js';
import {
  DETAIL_PAGE_SIZE,
  HOME_PAGE_SIZE,
  bodyFromDoc,
  createCtxFactory,
  createCtxProvider,
  createJsonLoader,
  createStaticDocLoader,
  headMetaFromDoc,
  pageNumber,
  paginate
} from '../lib/data.js';
import home from '../pages/home.js';
import categories from '../pages/categories.js';
import tags from '../pages/tags.js';
import category from '../pages/category.js';
import tag from '../pages/tag.js';
import {
  title as notFoundTitle,
  description as notFoundDescription,
  render as notFoundRender
} from '../pages/404.js';

const paths = createPathResolver({
  basePath: __BASE_PATH__,
  siteBaseUrl: __SITE_BASE_URL__
});

/**
 * 运行期 SEO
 *
 * 与 scripts/build.js 同一套口径：页面模块的 title() 只给「页面部分」，
 * 站点名后缀由 SEO 管理器统一追加，避免出现「标题 | ruoless | ruoless」。
 * 实现见 src/lib/seo-response.js，构建期与运行期共用同一份配置。
 */
const seo = createSiteSEO({
  siteName: __SITE_NAME__,
  baseUrl: __SITE_BASE_URL__
});

/**
 * 渲染前先刷新 head，再返回正文
 *
 * 为什么必须显式刷 head、canonical 口径、noindex 的处理，见
 * src/lib/seo-response.js 中 createResponder 的说明。
 */
const respond = createResponder({
  seo,
  canonicalUrl: paths.canonicalUrl
});

/**
 * 创建并注册运行期路由
 *
 * @param {HTMLElement} container 路由容器（#route-view）
 * @returns {{ router: Object, init: () => void }}
 */
export function createAppRouter(container) {
  // 捕获接管前的静态正文：首次解析时原样吐回，避免 SSG 内容被冲掉
  let pendingStatic = container.innerHTML;
  if (!pendingStatic.trim()) pendingStatic = null;

  /**
   * 当前站内路径（去掉 basePath 前缀，与 router 内部的匹配口径一致）
   * @param {string} [rawPath] 待转换的原始路径；缺省时取当前 location
   * @returns {string}
   */
  function currentPath(rawPath = window.location.pathname) {
    return toSitePath(rawPath, __BASE_PATH__);
  }

  /**
   * 同步外壳（当前导航高亮）
   *
   * 外壳位于 #route-view 之外，SPA 切换不会重绘它，因此每次解析路由后
   * 都要按当前路径重新标记。实现见 src/layout/shell.js 的外壳同步契约。
   *
   * @param {string} [rawPath] 目标路径（可含 basePath）；缺省时取当前 location
   */
  const syncHeader = createShellSync({ basePath: __BASE_PATH__ });

  /**
   * 取出（且只取一次）静态正文
   *
   * 校验静态内容归属：
   *   #route-view 上有构建期写入的 data-route-path，只有它与当前 URL 一致时才复用。
   *   原因：SPA fallback（本地 preview、部分托管平台）会把任意未命中路径回退到
   *   index.html。若不加校验，直连 /categories/archive/ 这类「构建期没产页」的路径
   *   会拿到首页 HTML 并原样展示——URL 是分类页、内容是首页，属于静默错误。
   *
   * 另外必须校验页码：
   *   currentPath() 只取 pathname，/?page=2 与 / 的 pathname 完全相同。
   *   若只比对路径，第 2 页会复用首页静态的第 1 页内容——URL 是第 2 页、
   *   内容是第 1 页，与上面的串页缺陷同源。因此 page > 1 时一律不复用静态内容。
   *
   * @param {string} path 当前站内路径（不含 query）
   * @param {number} [page=1] 当前页码
   * @returns {string|null} 需要原样保留的 HTML；null 表示走正常渲染
   */
  function takeStatic(path = currentPath(), page = 1) {
    const html = pendingStatic;
    pendingStatic = null;
    if (html === null) return null;

    if (page > 1) return null;

    const declared = container.getAttribute('data-route-path');
    if (declared && declared !== path) return null;

    return html;
  }

  // ---------------- 取数与上下文（实现见 src/lib/data.js，与构建期共用） ----------------
  const loadJSON = createJsonLoader({ url: paths.url });
  const loadStaticDoc = createStaticDocLoader({ url: paths.url });
  const makeCtx = createCtxFactory({
    url: paths.url,
    canonicalUrl: paths.canonicalUrl,
    siteName: __SITE_NAME__,
    siteDescription: __SITE_DESCRIPTION__
  });
  const getCtx = createCtxProvider({ loadJSON, makeCtx });

  // ---------------- 路由注册 ----------------
  /**
   * 渲染 404 兜底页
   *
   * 正文由 src/pages/404.js 产出，与构建期 dist/404.html 是同一份模块，
   * 保证「直连错误地址」与「站内点错链接」看到的页面一致。
   *
   * 供两处复用：
   *   1. 未匹配任何路由的路径（经 router 的 notFound 回调）
   *   2. 分类/标签详情中「元信息不存在或 0 篇」的情况
   *
   * 为什么第 2 种也要走这里：
   *   构建期只为「有文章的分类/标签」产页，空项在 dist 下没有对应文件。
   *   若运行期仍渲染出「共 0 篇文章」的空壳页，就与构建期口径不一致了。
   *
   * 为什么不用 throw：
   *   router 的 handler 调用没有 try/catch 兜底，抛出会变成未捕获的 Promise 拒绝，
   *   表现为整块白屏，比展示 404 页糟糕得多。
   *
   * noindex 必传：否则从内容页切到 404 时，head 里会残留上一页的 canonical 与
   * 可收录标记，让搜索引擎把「不存在的地址」当成有效页面收录。
   */
  function notFoundHTML() {
    return respond(notFoundRender({}, makeCtx()), {
      title: notFoundTitle(),
      description: notFoundDescription(),
      noindex: true
    });
  }

  const router = createRouter({
    base: __BASE_PATH__,
    container,
    // 未匹配路径统一落到 404 页（与构建期 dist/404.html 同源）
    notFound: notFoundHTML
  });

  router.register('/', async (params, query) => {
    const page = pageNumber(query);
    const staticHTML = takeStatic(currentPath(), page);
    if (staticHTML !== null) return staticHTML;

    const posts = await loadJSON('posts.json');
    const ctx = await getCtx();
    const slice = paginate(posts, page, HOME_PAGE_SIZE);

    return respond(
      home.render(
        {
          posts: slice.posts,
          page: slice.page,
          totalPages: slice.totalPages,
          totalPosts: posts.length
        },
        ctx
      ),
      {
        title: home.title({ page: slice.page }, ctx),
        description: home.description({}, ctx),
        path: '/'
      }
    );
  });

  router.register('/posts/:slug/', async (params) => {
    const staticHTML = takeStatic();
    if (staticHTML !== null) return staticHTML;

    const routePath = `/posts/${params.slug}/`;
    const doc = await loadStaticDoc(`${routePath}index.html`);
    const meta = headMetaFromDoc(doc, __SITE_NAME__);

    return respond(bodyFromDoc(doc, `${routePath}index.html`), {
      title: meta.title,
      description: meta.description,
      type: 'article',
      path: routePath
    });
  });

  router.register('/about/', async () => {
    const staticHTML = takeStatic();
    if (staticHTML !== null) return staticHTML;

    // About 同样走「直接命中静态 HTML」：文档只定义了 posts.json 索引，
    // 没有 about 索引，因此运行期复用 dist/about/index.html 里的正文区，
    // 与文章详情保持一致，避免为此再造一条取数链路。
    // about.md 缺失时构建期不产页，这里取不到文件会抛错，兜底到站内提示页。
    try {
      const doc = await loadStaticDoc('/about/index.html');
      const meta = headMetaFromDoc(doc, __SITE_NAME__);
      return respond(bodyFromDoc(doc, '/about/index.html'), {
        title: meta.title,
        description: meta.description,
        path: '/about/'
      });
    } catch {
      return notFoundHTML();
    }
  });

  router.register('/categories/', async () => {
    const staticHTML = takeStatic();
    if (staticHTML !== null) return staticHTML;

    const [list, ctx] = await Promise.all([loadJSON('categories.json'), getCtx()]);
    return respond(categories.render({ categories: list }, ctx), {
      title: categories.title({ categories: list }, ctx),
      description: categories.description({ categories: list }, ctx),
      path: '/categories/'
    });
  });

  router.register('/tags/', async () => {
    const staticHTML = takeStatic();
    if (staticHTML !== null) return staticHTML;

    const [list, ctx] = await Promise.all([loadJSON('tags.json'), getCtx()]);
    return respond(tags.render({ tags: list }, ctx), {
      title: tags.title({ tags: list }, ctx),
      description: tags.description({ tags: list }, ctx),
      path: '/tags/'
    });
  });

  router.register('/categories/:slug/', async (params, query) => {
    const page = pageNumber(query);
    const staticHTML = takeStatic(currentPath(), page);
    if (staticHTML !== null) return staticHTML;

    const [list, ctx] = await Promise.all([loadJSON('categories.json'), getCtx()]);
    const meta = list.find((item) => item.slug === params.slug);
    if (!meta || (meta.count || 0) <= 0) return notFoundHTML();

    const posts = await loadJSON('posts.json');
    const pagePosts = posts.filter((p) => p.category === params.slug);
    const slice = paginate(pagePosts, page, DETAIL_PAGE_SIZE);

    const data = {
      category: meta,
      posts: slice.posts,
      page: slice.page,
      totalPages: slice.totalPages
    };
    return respond(category.render(data, ctx), {
      title: category.title(data, ctx),
      description: category.description(data, ctx),
      path: `/categories/${params.slug}/`
    });
  });

  router.register('/tags/:slug/', async (params, query) => {
    const page = pageNumber(query);
    const staticHTML = takeStatic(currentPath(), page);
    if (staticHTML !== null) return staticHTML;

    const [list, ctx] = await Promise.all([loadJSON('tags.json'), getCtx()]);
    const meta = list.find((item) => item.slug === params.slug);
    if (!meta || (meta.count || 0) <= 0) return notFoundHTML();

    const posts = await loadJSON('posts.json');
    const pagePosts = posts.filter((p) => (p.tags || []).includes(params.slug));
    const slice = paginate(pagePosts, page, DETAIL_PAGE_SIZE);

    const data = {
      tag: meta,
      posts: slice.posts,
      page: slice.page,
      totalPages: slice.totalPages
    };
    return respond(tag.render(data, ctx), {
      title: tag.title(data, ctx),
      description: tag.description(data, ctx),
      path: `/tags/${params.slug}/`
    });
  });

  return {
    router,
    /**
     * 初始化路由
     *
     * init() 内部会同步触发一次 resolve（handler 的同步段先于 init 返回执行），
     * 静态正文在这里已被消费；随后清空 pendingStatic，保证未匹配任何路由时
     * 也不会把旧的静态内容带到下一次导航。
     */
    init() {
      router.beforeEach((to) => {
        syncHeader(to);
        return true;
      });
      window.addEventListener('popstate', () => syncHeader());
      router.init();
      pendingStatic = null;
      syncHeader();
    }
  };
}

export default createAppRouter;