/**
 * 共享格式化工具桥接层
 *
 * 只做转发，不实现任何逻辑。
 *
 * 为什么需要这个文件：
 *   core/seo/seo.js、core/ssg_build/ssg_build.js、core/breadcrumb/breadcrumb.js、
 *   core/Pagination/Pagination.js 四个模块都 `import { esc } from '../../src/lib/format.js'`。
 *   该文件缺失会导致上述模块在 Node 端加载即报 ERR_MODULE_NOT_FOUND，构建第一步就崩。
 *
 * 保持"薄桥接"的原因：
 *   esc 的唯一实现在 core/format/format.js，此处若再写一份会造成双来源，
 *   两边转义口径一旦分叉就是 XSS 隐患。
 */

export { esc } from '../../core/format/format.js';