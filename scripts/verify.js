/**
 * 产物自检（Node 侧）
 *
 * 定位：这是「构建内置门禁」，不是可选的测试脚本。
 *   - `npm run verify` 单独跑一次，检查手上已有的 dist/
 *   - `scripts/build.js` 在写盘收尾时调用 runVerify()，构建失败即非零退出
 *
 * 与构建脚本的分工：
 *   本文件只读 dist/，不写盘、不改产物、不重新构建。
 *   任何一项不通过都直接抛错终止进程——门禁的意义在于「不通过就不许发布」，
 *   而不是打一行 warning 继续往下走。
 *
 * 校验清单：
 *   P2-1：
 *   1. 关键产物文件齐备
 *   2. posts.json 是纯索引，不含 `<`（正文 HTML 只存在于 posts/<slug>/index.html）
 *   3. 空分类 / 空标签不产出目录
 *   4. 404 页：noindex、无 canonical、不进 sitemap
 *   5. sitemap 的 loc 与 canonical 只认带尾斜杠的地址
 *   P2-3：
 *   6. 字体只打包 latin 子集（中文走系统字体栈，无需 latin-ext 等）
 *   7. 产物无时间戳泄漏（sitemap 无 lastmod、文本产物无 ISO 时间）
 *
 * 幂等的「连跑两次逐字节一致」无法在单次自检内完成，
 * 由 `npm run verify:idempotent`（scripts/verify-idempotent.js）单独承担。
 */

import { readFile, readdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIST_DIR = 'dist';

/** 必须存在的产物；缺任一项直接判失败 */
const REQUIRED_FILES = [
  'index.html',
  '404.html',
  'posts.json',
  'categories.json',
  'tags.json',
  'sitemap.xml',
  'robots.txt'
];

/**
 * 检查单个文件是否可读
 * @param {string} path
 * @returns {Promise<boolean>}
 */
async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取 JSON 产物；解析失败视为门禁失败
 * @param {string} path
 * @returns {Promise<any>}
 */
async function readJSON(path) {
  const raw = await readFile(path, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`${path} 不是合法 JSON：${err.message}`);
  }
}

/**
 * 校验关键产物齐备
 * @param {string[]} errors
 */
async function checkRequiredFiles(errors) {
  for (const name of REQUIRED_FILES) {
    if (!(await fileExists(join(DIST_DIR, name)))) {
      errors.push(`缺少关键产物：${name}`);
    }
  }
}

/**
 * 校验 posts.json 为纯索引
 *
 * 这里查 `<` 而不是查 body 字段：`<` 是 HTML 标签的充分信号，
 * 无论字段名叫 body / content 还是别的什么，只要混进正文 HTML 就必然含 `<`。
 * 同时顺带断言数组结构与非空，避免产物被写成空数组后列表页静默空转。
 *
 * @param {string[]} errors
 */
async function checkPostsIndex(errors) {
  const path = join(DIST_DIR, 'posts.json');
  if (!(await fileExists(path))) return;

  const raw = await readFile(path, 'utf-8');
  if (raw.includes('<')) {
    errors.push('posts.json 含有 "<"，正文 HTML 不应进入索引文件');
  }

  const list = await readJSON(path);
  if (!Array.isArray(list)) {
    errors.push('posts.json 必须是数组');
    return;
  }
  if (list.length === 0) {
    errors.push('posts.json 为空数组，列表页将无内容可取');
  }
}

/**
 * 校验空分类 / 空标签不产出详情目录
 *
 * 判定依据是 categories.json / tags.json 里的 count 字段：
 * count 为 0 的条目对应目录必须不存在，否则会留下无内容的空壳页面。
 *
 * @param {string[]} errors
 */
async function checkEmptyTaxonomyDirs(errors) {
  const cases = [
    { json: 'categories.json', dir: 'categories', label: '分类' },
    { json: 'tags.json', dir: 'tags', label: '标签' }
  ];

  for (const { json, dir, label } of cases) {
    const jsonPath = join(DIST_DIR, json);
    if (!(await fileExists(jsonPath))) continue;

    const list = await readJSON(jsonPath);
    if (!Array.isArray(list)) {
      errors.push(`${json} 必须是数组`);
      continue;
    }

    for (const item of list) {
      if (!item || typeof item.slug !== 'string') continue;
      if (item.count !== 0) continue;

      const dirPath = join(DIST_DIR, dir, item.slug);
      if (await fileExists(dirPath)) {
        errors.push(`空${label} "${item.slug}" 不应产出目录 ${dir}/${item.slug}`);
      }
    }
  }
}

/**
 * 校验 404 页与 sitemap 的互斥关系
 *
 * 三条互相独立的规则，合在一起才构成 noindex 页的完整语义：
 *   - 404.html 必须含 robots=noindex（声明「不要收录」）
 *   - 404.html 不得含 canonical（canonical 会把 404 说成正规地址）
 *   - sitemap 不得含 404（收录即污染索引）
 *
 * @param {string[]} errors
 */
async function checkNotFoundAndSitemap(errors) {
  const notFoundPath = join(DIST_DIR, '404.html');
  if (await fileExists(notFoundPath)) {
    const html = await readFile(notFoundPath, 'utf-8');
    if (!html.includes('noindex')) {
      errors.push('404.html 缺少 noindex');
    }
    if (html.includes('rel="canonical"')) {
      errors.push('404.html 不应包含 canonical');
    }
  }

  const sitemapPath = join(DIST_DIR, 'sitemap.xml');
  if (await fileExists(sitemapPath)) {
    const xml = await readFile(sitemapPath, 'utf-8');
    if (xml.includes('404')) {
      errors.push('sitemap.xml 不应包含 404');
    }
  }
}

/**
 * 校验站内地址一律带尾斜杠
 *
 * 全局约束第 5 条要求「所有页面 URL 以 / 结尾」。这里抽出 sitemap 的 <loc>，
 * 逐个检查：带尾斜杠、且不含 ?page=（分页页不进 sitemap）。
 * sitemap.xml 自身作为非页面资源允许出现一次 .xml 结尾的 loc，故排除之。
 *
 * @param {string[]} errors
 */
async function checkTrailingSlash(errors) {
  const sitemapPath = join(DIST_DIR, 'sitemap.xml');
  if (!(await fileExists(sitemapPath))) return;

  const xml = await readFile(sitemapPath, 'utf-8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  if (locs.length === 0) {
    errors.push('sitemap.xml 未包含任何 <loc>');
    return;
  }

  for (const loc of locs) {
    if (loc.includes('?page=')) {
      errors.push(`sitemap.xml 不应包含分页地址：${loc}`);
    }
    if (!loc.endsWith('/')) {
      errors.push(`sitemap.xml 的地址未以 "/" 结尾：${loc}`);
    }
  }
}

/**
 * 校验字体只引拉丁子集
 *
 * @fontsource-variable/inter 提供 latin / latin-ext / cyrillic / greek / vietnamese
 * 等多份 woff2，一旦有人误写成 `inter/files/*.woff2` 或整包 import，
 * 产物里会多出几个几十 KB 的无用字体文件——中文本来走系统字体栈，用不上它们。
 * 这里断言：assets 下所有 woff2 文件名都必须含 `latin`，且不含 `latin-ext`。
 *
 * @param {string[]} errors
 */
async function checkFontSubset(errors) {
  const assetsDir = join(DIST_DIR, 'assets');
  if (!(await fileExists(assetsDir))) return;

  const files = await readdir(assetsDir);
  const fontFiles = files.filter((name) => /\.woff2$/i.test(name));

  if (fontFiles.length === 0) {
    errors.push('assets 下未找到任何 woff2 字体，Inter 字体可能未被打包');
    return;
  }

  for (const name of fontFiles) {
    if (name.includes('latin-ext')) {
      errors.push(`不应打包拉丁扩展子集：assets/${name}（只需 latin 子集）`);
    } else if (!name.includes('latin')) {
      errors.push(`意外打包了非拉丁子集字体：assets/${name}（只需 latin 子集）`);
    }
  }
}

/**
 * 校验产物无非确定性内容
 *
 * 幂等的最大杀手是「构建时把当前时间写进产物」。这里对纯文本产物做特征扫描：
 * 出现 ISO 时间戳或本地化日期串就说明有人写了 new Date()。
 * 说明：真正「连跑两次逐字节一致」需要跑两次构建比对，由 `npm run verify:idempotent` 承担；
 * 本函数只负责在单次构建内拦住最典型的时间戳泄漏。
 *
 * @param {string[]} errors
 */
async function checkDeterministic(errors) {
  const suspects = [
    'index.html',
    '404.html',
    'sitemap.xml',
    'robots.txt',
    'posts.json',
    'categories.json',
    'tags.json'
  ];

  for (const name of suspects) {
    const path = join(DIST_DIR, name);
    if (!(await fileExists(path))) continue;

    const text = await readFile(path, 'utf-8');
    // 形如 2026-12-08T12:34:56Z / 2026-12-08T12:34:56.123Z 的 ISO 时间戳
    const iso = text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/);
    if (iso) {
      errors.push(`${name} 含 ISO 时间戳 "${iso[0]}"，会破坏构建幂等`);
    }
  }

  // sitemap 若带 lastmod，每次构建都会变；本项目的 sitemap 只允许 loc/priority/changefreq
  const sitemapPath = join(DIST_DIR, 'sitemap.xml');
  if (await fileExists(sitemapPath)) {
    const xml = await readFile(sitemapPath, 'utf-8');
    if (xml.includes('<lastmod>')) {
      errors.push('sitemap.xml 含 <lastmod>，其值随时间变化会破坏构建幂等');
    }
  }
}

/**
 * 执行全部门禁校验
 *
 * 采用「收集所有错误再一次性抛」的策略：一次运行就能看到全部问题，
 * 不必修一个、跑一次、再发现下一个。
 *
 * @param {Object} [options]
 * @param {boolean} [options.silent=false] 成功时是否静默（供 build.js 调用时减少噪音）
 * @returns {Promise<void>}
 */
export async function runVerify(options = {}) {
  const errors = [];

  if (!(await fileExists(DIST_DIR))) {
    throw new Error(`产物目录 ${DIST_DIR}/ 不存在，请先执行 npm run build`);
  }

  await checkRequiredFiles(errors);
  await checkPostsIndex(errors);
  await checkEmptyTaxonomyDirs(errors);
  await checkNotFoundAndSitemap(errors);
  await checkTrailingSlash(errors);
  await checkFontSubset(errors);
  await checkDeterministic(errors);

  if (errors.length > 0) {
    const lines = errors.map((e, i) => `  ${i + 1}. ${e}`).join('\n');
    throw new Error(`产物自检未通过（${errors.length} 项）：\n${lines}`);
  }

  if (!options.silent) {
    const posts = await readJSON(join(DIST_DIR, 'posts.json'));
    console.log(`[verify] 通过：${REQUIRED_FILES.length} 项关键产物齐备 / ${posts.length} 篇索引 / 404 与 sitemap 一致 / 字体仅 latin 子集 / 无时间戳泄漏`);
  }
}

/**
 * CLI 入口：`npm run verify`
 *
 * 独立运行时不吞异常，直接以非零退出码结束进程。
 */
async function main() {
  try {
    await runVerify();
  } catch (err) {
    console.error(`[verify] ${err.message}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

export default runVerify;