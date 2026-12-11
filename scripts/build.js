/**
 * SSG 构建入口（Node 侧）
 *
 * 职责边界：
 *   本文件只做「取内容 → 决定页面清单 → 交给 SSGEngine 落盘 → 补写轻量索引」。
 *   页面正文的 HTML 由 src/pages/*.js 生成，本文件不拼正文、不渲染 Markdown。
 *
 * 与 vite 的分工：
 *   `npm run build` 先跑 `vite build`（打包 assets 到 dist/），再跑本文件（写页面 HTML）。
 *   因此 assetsExtractor 能读到 dist/index.html 里带哈希的 JS/CSS 路径。
 *
 * 硬约束（违反即返工）：
 *   - 必须自定义 template.wrapper：header/footer 放 #app 内、路由容器独立为 #route-view，
 *     正文包在 <article data-page-body>，否则 P0-7 的 Router 接管会清空静态内容。
 *   - sitemap / robots 只由 SSGEngine 生成，禁止调用 core/seo 的 generateSitemap/generateRobotsTxt。
 *   - 环境变量只从 scripts/env-schema.js 取，本文件不写任何 `|| 默认值` 兜底。
 */

import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createSSGEngine } from '../core/ssg_build/ssg_build.js';
import { createPathResolver } from '../core/deploy_base-path_normalization/base-path.js';
import { createSiteSEO } from '../src/lib/seo-response.js';

import { createProjectEnv } from './env-schema.js';
import { loadContent } from './content.js';
import { runVerify } from './verify.js';

import { headerHTML } from '../src/layout/Header.js';
import { footerHTML } from '../src/layout/Footer.js';
import { adSlotMarkup, adSlotHead, adSlotAdsTxt } from '../src/layout/AdSlot.js';
import {
  DETAIL_PAGE_SIZE,
  HOME_PAGE_SIZE,
  createCtxFactory,
  paginate
} from '../src/lib/data.js';

import home from '../src/pages/home.js';
import post from '../src/pages/post.js';
import categoriesPage from '../src/pages/categories.js';
import tagsPage from '../src/pages/tags.js';
import category from '../src/pages/category.js';
import tag from '../src/pages/tag.js';
import aboutPage from '../src/pages/about.js';
import { title as notFoundTitle, description as notFoundDescription, render as notFoundRender } from '../src/pages/404.js';

/**
 * 从 Vite 产物中提取 assets 路径
 *
 * 不使用 SSGEngine 的默认提取器：它读不到 CSS 时会兜底成 /assets/main.css，
 * 而该文件并不存在，产物里会留下一个 404 引用。
 * 这里的策略是「读不到就不给」，由 wrapper 条件渲染，P0-8 产出 CSS 后自动生效。
 *
 * @param {string} distDir
 * @returns {Promise<{ js: string, css: string }}> css 为空串表示本次没有 CSS
 */
async function assetsExtractor(distDir) {
  const html = await readFile(join(distDir, 'index.html'), 'utf-8');

  const jsMatch = html.match(/src="(\/[^"]+\.js)"/);
  if (!jsMatch) {
    throw new Error('[build] dist/index.html 中找不到入口 JS，请确认 vite build 已成功');
  }

  const cssMatch = html.match(/href="(\/[^"]+\.css)"/);

  return {
    js: jsMatch[1],
    css: cssMatch ? cssMatch[1] : ''
  };
}

/**
 * 生成完整的 HTML 骨架
 *
 * 这是 P0-6 的核心：路由容器 #route-view 与页头页脚平级，
 * 使 Router 只清空 #route-view，header/footer 全程不消失。
 *
 * @param {Object} params
 * @param {string} params.head  <head> 内追加内容
 * @param {string} params.header 页头 HTML
 * @param {string} params.body   正文 HTML
 * @param {string} params.footer 页脚 HTML
 * @param {string} [params.adSlot] 广告位 HTML（位于 footer 上方、#route-view 之外）
 * @param {Object} params.assets  { js, css }；css 为空串时不输出 link
 * @param {string} params.lang   文档语言
 * @returns {string}
 */
function wrapper({ head, header, body, footer, adSlot = '', assets, lang = 'zh-CN', routePath = '' }) {
  const cssLink = assets.css
    ? `  <link rel="stylesheet" crossorigin href="${assets.css}">\n`
    : '';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
${head}
${cssLink}</head>
<body>
  <div id="app">
${header}
    <main class="site-main">
      <div id="route-view" data-route-path="${routePath}">
${body}
      </div>
    </main>
${adSlot}${footer}
  </div>
  <script type="module" crossorigin src="${assets.js}"></script>
</body>
</html>`;
}

/**
 * 把文章对象裁剪为轻量索引项
 *
 * 关键：绝不包含 body。正文只存在于 posts/<slug>/index.html，
 * posts.json 只做列表页取数，否则索引体积会随正文膨胀。
 *
 * @param {Object} p
 * @returns {Object}
 */
function toIndexItem(p) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    date: p.date,
    category: p.category || '',
    tags: p.tags || [],
    description: p.description || ''
  };
}

/**
 * 构建主流程
 * @returns {Promise<void>}
 */
async function build() {
  const env = createProjectEnv();

  const basePath = env.getBasePath();
  const siteBaseUrl = env.get('SITE_BASE_URL');
  const siteName = env.get('SITE_NAME');
  const siteDescription = env.get('SITE_DESCRIPTION');
  const siteLang = env.get('SITE_LANG');

  const adsenseClient = env.get('ADSENSE_CLIENT');
  const adsenseSlot = env.get('ADSENSE_SLOT');

  const paths = createPathResolver({ basePath, siteBaseUrl });
  const distDir = 'dist';

  const content = loadContent();
  const { posts, categories, tags, about } = content;

  // slug → 展示名，供页面模块把 tech 显示成「技术」
  const categoryNames = Object.fromEntries(categories.map((c) => [c.slug, c.name]));
  const tagNames = Object.fromEntries(tags.map((t) => [t.slug, t.name]));

  /**
   * 页面模块统一的渲染上下文
   * 页面模块只认这个对象，不读任何全局常量
   */
  const makeCtx = createCtxFactory({
    url: paths.url,
    canonicalUrl: paths.canonicalUrl,
    siteName,
    siteDescription,
    defaults: { categoryNames, tagNames }
  });

  // SEO 配置与运行期共用同一份（titleSeparator 等口径见 src/lib/seo-response.js）
  const seo = createSiteSEO({ siteName, baseUrl: siteBaseUrl });

  /**
   * 广告配置：构建期 isDev 恒为 false
   *
   * 生产产物永远是「上线后给真实用户看」的那一份，因此未配置 client/slot 时
   * 必须产出空串而不是占位块——否则读者会在正式站点看到开发用的占位方块。
   * dev 占位只走运行期（src/main.js 按 import.meta.env.DEV 判定）。
   */
  const adsConfig = {
    client: adsenseClient,
    slot: adsenseSlot,
    isDev: false
  };

  /**
   * head 生成：页面模块若导出 title/description，优先采用
   *
   * 职责分工（与运行期 respond() 同一口径）：
   *   页面模块的 title() 只返回「页面部分」（首页第 1 页返回空串表示纯站点名），
   *   站点名后缀由 seo.generateHeadHTML 统一追加，页面模块不自己拼站点名。
   *   这样构建期与运行期产出的 title 完全一致，也不会出现
   *   「分类 | ruoless | ruoless」这类重复拼接。
   */
  function head(pageData) {
    return (
      seo.generateHeadHTML({
        title: pageData.title,
        description: pageData.description,
        type: pageData.type || 'website',
        url: pageData.url,
        image: pageData.image,
        // 404 等兜底页必须带 noindex，否则会被搜索引擎收录成有效页面
        noindex: pageData.noindex === true
      }) +
      adSlotHead(adsConfig)
    );
  }

  // ---------------- sitemap 清单 ----------------
  // 只收「已经真实产出的页面」；P1 补齐七个页面后在此追加
  const sitemapUrls = [{ loc: paths.canonicalUrl('/'), priority: '1.0' }];

  // 当前正在渲染的页面路由，由 header 回调写入、wrapper 读取（见下方 template.header）
  let lastActivePath = '/';

  const ssg = createSSGEngine({
    distDir,
    baseUrl: siteBaseUrl || 'http://localhost:5173',
    basePath,
    siteName,
    template: {
      head,
      header: (pageData) => {
        // wrapper 只收到 { head, header, body, footer, assets }，拿不到 pageData，
        // 这里借 header 回调把当前页面的路由路径暂存下来，供 wrapper 写进
        // #route-view 的 data-route-path。
        // 用途：运行期首次解析时用它校验「静态内容是否真的属于当前 URL」，
        // 避免 SPA fallback 把别的页面 HTML 当成当前页静态内容原样展示。
        lastActivePath = pageData.activePath || '/';
        return headerHTML(lastActivePath, makeCtx());
      },
      footer: () => footerHTML(makeCtx()),
      wrapper: (params) =>
        wrapper({
          ...params,
          lang: siteLang,
          routePath: lastActivePath,
          adSlot: adSlotMarkup(adsConfig)
        })
    },
    sitemap: { urls: sitemapUrls },
    robotsTxt: {
      content: `User-agent: *\nAllow: /\nSitemap: ${paths.canonicalUrl('/sitemap.xml')}`
    },
    assetsExtractor
  });

  // ---------------- 首页 ----------------
  // 首页只静态产出第 1 页；第 2 页起由运行期按 ?page= 渲染（sitemap 不收 ?page=）
  const homeSlice = paginate(posts, 1, HOME_PAGE_SIZE);

  ssg.addPage(
    'index.html',
    async () => ({
      // 交给 SSGEngine 的 meta（title 由页面模块决定，这里只传原始值）
      title: home.title({ posts: homeSlice.posts, page: 1 }, makeCtx()),
      description: home.description({}, makeCtx()),
      type: 'website',
      url: paths.canonicalUrl('/'),
      activePath: '/',
      // 下面两项供 renderFn 使用
      posts: homeSlice.posts,
      page: 1,
      totalPages: homeSlice.totalPages,
      totalPosts: posts.length
    }),
    (data) =>
      home.render(
        {
          posts: data.posts,
          page: data.page,
          totalPages: data.totalPages,
          totalPosts: data.totalPosts
        },
        makeCtx()
      )
  );

  // ---------------- 分类总览 ----------------
  ssg.addPage(
    'categories/index.html',
    async () => ({
      title: categoriesPage.title({ categories }, makeCtx()),
      description: categoriesPage.description({ categories }, makeCtx()),
      type: 'website',
      url: paths.canonicalUrl('/categories/'),
      activePath: '/categories/',
      categories
    }),
    (data) => categoriesPage.render({ categories: data.categories }, makeCtx())
  );

  sitemapUrls.push({ loc: paths.canonicalUrl('/categories/'), priority: '0.8' });

  // ---------------- 标签总览 ----------------
  ssg.addPage(
    'tags/index.html',
    async () => ({
      title: tagsPage.title({ tags }, makeCtx()),
      description: tagsPage.description({ tags }, makeCtx()),
      type: 'website',
      url: paths.canonicalUrl('/tags/'),
      activePath: '/tags/',
      tags
    }),
    (data) => tagsPage.render({ tags: data.tags }, makeCtx())
  );

  sitemapUrls.push({ loc: paths.canonicalUrl('/tags/'), priority: '0.8' });

  // ---------------- About ----------------
  // about.md 缺失时跳过产页（loadAbout 返回 null），不视为构建失败。
  if (about) {
    ssg.addPage(
      'about/index.html',
      async () => ({
        title: aboutPage.title({ about }, makeCtx()),
        description: aboutPage.description({ about }, makeCtx()),
        type: 'website',
        url: paths.canonicalUrl('/about/'),
        activePath: '/about/',
        about
      }),
      (data) => aboutPage.render({ about: data.about }, makeCtx())
    );

    sitemapUrls.push({ loc: paths.canonicalUrl('/about/'), priority: '0.8' });
  }

  // ---------------- 404 ----------------
  // 产出 dist/404.html，供静态托管平台在「路径未命中」时原样返回。
  //
  // 三点约定：
  //   1. url 显式置空：ssg 的 _writePage 会为未提供 url 的页面自动补一个
  //      baseUrl + path 的地址，而 404 页不该有 canonical（noindex 页给 canonical
  //      会向抓取方传递「这是正规地址」的错误信号）。置空后 head 里不会输出 link。
  //   2. noindex: true 不写进 sitemap：404 是兜底页，收录它只会污染索引。
  //   3. activePath 用 '/404.html'：它与任何真实路由都不相等，因此运行期
  //      takeStatic() 的归属校验不会把 404 的静态正文当成当前页内容复用。
  ssg.addPage(
    '404.html',
    async () => ({
      title: notFoundTitle(),
      description: notFoundDescription(),
      type: 'website',
      url: '',
      noindex: true,
      activePath: '/404.html'
    }),
    () => notFoundRender({}, makeCtx())
  );

  // ---------------- 分类详情 ----------------
  // 只为「有文章的分类」产页：空分类不生成详情页，避免出现无内容的空壳页面。
  // 静态只产出第 1 页（前 20 篇），第 2 页起由运行期按 ?page= 渲染。
  for (const c of categories.filter((item) => item.count > 0)) {
    const routePath = `/categories/${c.slug}/`;
    const pagePosts = posts.filter((p) => p.category === c.slug);
    const detailSlice = paginate(pagePosts, 1, DETAIL_PAGE_SIZE);

    ssg.addPage(
      `categories/${c.slug}/index.html`,
      async () => ({
        title: category.title({ category: c, page: 1 }, makeCtx()),
        description: category.description({ category: c }, makeCtx()),
        type: 'website',
        url: paths.canonicalUrl(routePath),
        activePath: routePath,
        category: c,
        posts: detailSlice.posts,
        page: 1,
        totalPages: detailSlice.totalPages
      }),
      (data) =>
        category.render(
          { category: data.category, posts: data.posts, page: data.page, totalPages: data.totalPages },
          makeCtx()
        )
    );

    sitemapUrls.push({ loc: paths.canonicalUrl(routePath), priority: '0.6' });
  }

  // ---------------- 标签详情 ----------------
  // 只为「有文章的标签」产页，理由同上；静态只产出第 1 页（前 20 篇）。
  for (const t of tags.filter((item) => item.count > 0)) {
    const routePath = `/tags/${t.slug}/`;
    const pagePosts = posts.filter((p) => (p.tags || []).includes(t.slug));
    const detailSlice = paginate(pagePosts, 1, DETAIL_PAGE_SIZE);

    ssg.addPage(
      `tags/${t.slug}/index.html`,
      async () => ({
        title: tag.title({ tag: t, page: 1 }, makeCtx()),
        description: tag.description({ tag: t }, makeCtx()),
        type: 'website',
        url: paths.canonicalUrl(routePath),
        activePath: routePath,
        tag: t,
        posts: detailSlice.posts,
        page: 1,
        totalPages: detailSlice.totalPages
      }),
      (data) =>
        tag.render(
          { tag: data.tag, posts: data.posts, page: data.page, totalPages: data.totalPages },
          makeCtx()
        )
    );

    sitemapUrls.push({ loc: paths.canonicalUrl(routePath), priority: '0.6' });
  }

  // ---------------- 文章详情 ----------------
  for (const p of posts) {
    const pagePath = `posts/${p.slug}/index.html`;
    const routePath = `/posts/${p.slug}/`;

    ssg.addPage(
      pagePath,
      async () => ({
        title: post.title({ post: p }),
        description: post.description({ post: p }),
        type: 'article',
        url: paths.canonicalUrl(routePath),
        activePath: routePath,
        post: p
      }),
      (data) => post.render({ post: data.post }, makeCtx())
    );

    sitemapUrls.push({ loc: paths.canonicalUrl(routePath), priority: '0.6' });
  }

  await ssg.build();

  // ---------------- 轻量索引（供 SPA 列表页取数） ----------------
  await mkdir(distDir, { recursive: true });

  await writeFile(
    join(distDir, 'posts.json'),
    JSON.stringify(posts.map(toIndexItem), null, 2)
  );

  await writeFile(
    join(distDir, 'categories.json'),
    JSON.stringify(
      categories.map((c) => ({
        slug: c.slug,
        name: c.name,
        description: c.description || '',
        count: c.count
      })),
      null,
      2
    )
  );

  await writeFile(
    join(distDir, 'tags.json'),
    JSON.stringify(
      tags.map((t) => ({
        slug: t.slug,
        name: t.name,
        description: t.description || '',
        count: t.count
      })),
      null,
      2
    )
  );

  // ---------------- ads.txt ----------------
  // 仅在配置了 ADSENSE_CLIENT 时写盘：没有 client 就说明全站不投放，
  // 此时写一个空 ads.txt 反而会让抓取方以为「声明了但内容为空」。
  const adsTxt = adSlotAdsTxt(adsConfig);
  if (adsTxt) {
    await writeFile(join(distDir, 'ads.txt'), adsTxt);
  }

  // ---------------- 产物自检（构建内置门禁） ----------------
  // 所有产物写盘完毕后立刻自检：只要有一项不达标就抛出，
  // 由底部 catch 转成非零退出码，使 CI 在「产物坏了」这一步就拦住，
  // 而不是等到部署之后才发现线上缺文件。
  await runVerify();

  console.log(
    `[build] 完成：${posts.length} 篇文章 / ` +
      `首页 ${Math.min(posts.length, HOME_PAGE_SIZE)} 篇 / ` +
      `basePath ${basePath}`
  );
}

build().catch((err) => {
  console.error(`[build] 构建失败：${err.message}`);
  process.exit(1);
});