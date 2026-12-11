import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { parseFrontmatter } from './lib/frontmatter.js';
import { slugify } from '../core/markdown/md.js';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const DESCRIPTION_MAX = 160;

const CATEGORY_META = {
  tech:    { name: '技术',  description: '工程实践、架构取舍与实现细节。' },
  reading: { name: '读书',  description: '读过的书，以及读完之后留下的笔记。' },
  notes:   { name: '随笔',  description: '零散记录，不成体系的想法。' }
};

const TAG_META = {
  javascript:       { name: 'JavaScript' },
  ssg:              { name: 'SSG' },
  tooling:          { name: '工具链' },
  'reading-notes':  { name: '读书笔记' },
  git:              { name: 'Git' }
};

function assertSlug(slug, label) {
  if (!SLUG_RE.test(slug)) {
    throw new Error(
      `${label}: slug "${slug}" 格式非法，只允许小写字母、数字与单个连字符（如 hello-world）`
    );
  }
  return slug;
}

function normalizePostMeta(data, fallbackSlug, label) {
  let slug = typeof data.slug === 'string' ? data.slug.trim() : '';

  if (!slug) {
    slug = slugify(fallbackSlug);
    if (!slug) {
      throw new Error(`${label}: 缺少 slug，且无法从文件名 "${fallbackSlug}" 推导出合法 slug`);
    }
  } else {
    assertSlug(slug, label);
  }

  if (typeof data.title !== 'string' || !data.title.trim()) {
    throw new Error(`${label}: 缺少 title`);
  }

  if (typeof data.date !== 'string' || !DATE_RE.test(data.date.trim())) {
    throw new Error(`${label}: date 缺失或格式非法（应为 YYYY-MM-DD）`);
  }

  let tags = [];
  if (Array.isArray(data.tags)) {
    tags = data.tags.map((t) => String(t).trim()).filter(Boolean);
  } else if (typeof data.tags === 'string' && data.tags.trim()) {
    throw new Error(`${label}: tags 必须写成数组，如 tags: [a, b]`);
  }

  let description = typeof data.description === 'string' ? data.description.trim() : '';
  if (description.length > DESCRIPTION_MAX) {
    description = description.slice(0, DESCRIPTION_MAX);
    console.warn(`[content] ${label}: description 超过 ${DESCRIPTION_MAX} 字，已截断`);
  }

  return {
    slug,
    title: data.title.trim(),
    date: data.date.trim(),
    tags,
    description
  };
}

function loadAbout(filePath) {
  if (!existsSync(filePath)) return null;

  const label = 'about.md';
  const raw = readFileSync(filePath, 'utf8');
  const { data, body, hasFrontmatter } = parseFrontmatter(raw, { label });

  if (!hasFrontmatter) {
    throw new Error(`${label}: 缺少 frontmatter（文件需以 --- 开头）`);
  }

  if (typeof data.title !== 'string' || !data.title.trim()) {
    throw new Error(`${label}: 缺少 title`);
  }

  const description = typeof data.description === 'string' ? data.description.trim() : '';

  if (!body.trim()) {
    throw new Error(`${label}: 正文为空`);
  }

  return { title: data.title.trim(), description, body };
}

function scanCategoryDirs(postsDir) {
  const entries = readdirSync(postsDir).map((name) => ({
    name,
    path: join(postsDir, name),
    stat: statSync(join(postsDir, name))
  }));
  const dirs = entries.filter((e) => e.stat.isDirectory());
  if (dirs.length === 0) {
    throw new Error(`${postsDir} 下没有分类子目录`);
  }
  return dirs.map((d) => d.name).sort();
}

function loadPostsFromCategory(categoryDirPath, categorySlug) {
  const label = `posts/${categorySlug}`;
  let mdFiles;
  try {
    mdFiles = readdirSync(categoryDirPath).filter((name) => name.toLowerCase().endsWith('.md')).sort();
  } catch {
    return [];
  }

  const posts = [];
  for (const fileName of mdFiles) {
    const filePath = join(categoryDirPath, fileName);
    const fileLabel = `${label}/${fileName}`;
    const raw = readFileSync(filePath, 'utf8');

    const { data, body, hasFrontmatter } = parseFrontmatter(raw, { label: fileLabel });
    if (!hasFrontmatter) {
      throw new Error(`${fileLabel}: 缺少 frontmatter（文件需以 --- 开头）`);
    }

    const fallbackSlug = fileName.replace(/\.md$/i, '');
    const meta = normalizePostMeta(data, fallbackSlug, fileLabel);

    if (!body.trim()) {
      throw new Error(`${fileLabel}: 正文为空`);
    }

    posts.push({
      id: meta.slug,
      slug: meta.slug,
      title: meta.title,
      date: meta.date,
      category: categorySlug,
      tags: meta.tags,
      description: meta.description,
      body,
      file: `${categorySlug}/${fileName}`
    });
  }
  return posts;
}

function buildTaxonomy(posts) {
  const categoryCount = new Map();
  const tagCount = new Map();
  for (const post of posts) {
    if (post.category) {
      categoryCount.set(post.category, (categoryCount.get(post.category) || 0) + 1);
    }
    for (const tag of post.tags) {
      tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
    }
  }

  const categories = Array.from(categoryCount.entries())
    .map(([slug, count]) => {
      const meta = CATEGORY_META[slug] || {};
      return {
        slug,
        name: meta.name || slug,
        description: meta.description || '',
        count
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const tags = Array.from(tagCount.entries())
    .map(([slug, count]) => {
      const meta = TAG_META[slug] || {};
      return {
        slug,
        name: meta.name || slug,
        description: meta.description || '',
        count
      };
    })
    .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));

  return { categories, tags, categoryCount, tagCount };
}

export function loadContent(options = {}) {
  const contentDir = options.contentDir || 'content';
  const postsDir = join(contentDir, 'posts');

  if (!existsSync(postsDir)) {
    throw new Error(`缺少文章目录：${postsDir}`);
  }

  const about = loadAbout(join(contentDir, 'about.md'));
  const categorySlugs = scanCategoryDirs(postsDir);

  const allPosts = [];
  const seenSlugs = new Set();

  for (const catSlug of categorySlugs) {
    const catDir = join(postsDir, catSlug);
    const posts = loadPostsFromCategory(catDir, catSlug);
    for (const post of posts) {
      if (seenSlugs.has(post.slug)) {
        throw new Error(`posts/${post.file}: slug "${post.slug}" 与其他文章重复`);
      }
      seenSlugs.add(post.slug);
      allPosts.push(post);
    }
  }

  if (allPosts.length === 0) {
    throw new Error(`${postsDir} 下没有任何 .md 文章`);
  }

  allPosts.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });

  const { categories, tags, categoryCount, tagCount } = buildTaxonomy(allPosts);

  const stats = {
    postCount: allPosts.length,
    categoryTotal: categories.length,
    categoryValid: categories.filter((c) => c.count > 0).length,
    tagTotal: tags.length,
    tagValid: tags.filter((t) => t.count > 0).length
  };

  return { posts: allPosts, categories, tags, about, stats };
}

function runCli() {
  try {
    const { stats } = loadContent();
    console.log(
      `[content] 文章 ${stats.postCount} 篇 / ` +
        `分类 ${stats.categoryTotal} 个（有效 ${stats.categoryValid}） / ` +
        `标签 ${stats.tagTotal} 个（有效 ${stats.tagValid}）`
    );
  } catch (err) {
    console.error(`[content] 校验失败：${err.message}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  runCli();
}

export default loadContent;