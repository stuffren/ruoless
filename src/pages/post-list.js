/**
 * 文章卡片渲染（首页 / 分类详情 / 标签详情共用）
 *
 * 为什么单独抽出来：
 *   首页、分类详情与标签详情都要渲染「文章列表」，三者的卡片标记必须完全一致。
 *   若各自写一份，任何一处调整都会造成三种页面视觉漂移，所以收敛到这里。
 *   P1-4 分页接入时，首页已从自带卡片实现切换到这里，成为唯一实现。
 *
 * 硬约束：
 *   - 纯函数，只收 (post, ctx)
 *   - 不碰 document / window / fetch，不读全局常量
 *   - 所有链接经 ctx.url() 拼接 basePath
 */

import { esc } from '../lib/format.js';

/**
 * 把 slug 解析为展示名（缺省回退到 slug，保证模块可独立运行）
 * @param {string} slug
 * @param {Object} map
 * @returns {string}
 */
function displayName(slug, map) {
  return (map && map[slug]) || slug;
}

/**
 * 渲染单篇文章的列表项
 * @param {Object} post
 * @param {Object} ctx
 * @returns {string}
 */
export function renderPostItem(post, ctx) {
  const href = ctx.url(`/posts/${post.slug}/`);

  const tags = (post.tags || [])
    .map((tag) => `<span class="post-tag">${esc(displayName(tag, ctx.tagNames))}</span>`)
    .join('');

  const category = post.category
    ? `<a class="post-category" href="${esc(ctx.url(`/categories/${post.category}/`))}">` +
      `${esc(displayName(post.category, ctx.categoryNames))}</a>`
    : '';

  return (
    `<article class="post-card">` +
    `<header class="post-card-head">` +
    `<h2 class="post-card-title"><a href="${esc(href)}">${esc(post.title)}</a></h2>` +
    `<div class="post-card-meta">` +
    `<time datetime="${esc(post.date)}">${esc(post.date)}</time>` +
    category +
    `</div>` +
    `</header>` +
    `<p class="post-card-excerpt">${esc(post.description)}</p>` +
    (tags ? `<div class="post-card-tags">${tags}</div>` : '') +
    `</article>`
  );
}

/**
 * 渲染文章列表区
 *
 * 空列表统一给 empty-hint，避免调用方各自判断。
 *
 * @param {Array} posts 当页文章切片
 * @param {Object} ctx
 * @returns {string}
 */
export function renderPostList(posts, ctx) {
  const items = posts || [];
  if (items.length === 0) {
    return `<section class="post-list"><p class="empty-hint">暂无文章。</p></section>`;
  }
  return `<section class="post-list">${items.map((post) => renderPostItem(post, ctx)).join('')}</section>`;
}

export default { renderPostItem, renderPostList };