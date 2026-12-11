/**
 * 导航配置（唯一来源）
 *
 * 新增、删除、调整导航项顺序，只改本文件。
 * Header 组件按此数组渲染，构建期（SSG）与运行期（SPA）共用同一份顺序。
 *
 * 注意：
 *   href 写成「不含 basePath 的站内绝对路径」，由 Header 通过 ctx.url() 拼接前缀。
 *   这样切换部署环境（根路径 / 子路径）时，本文件无需改动。
 */

export const navItems = [
  { label: '首页', href: '/' },
  { label: '分类', href: '/categories/' },
  { label: '标签', href: '/tags/' },
  { label: '关于', href: '/about/' }
];

export default navItems;