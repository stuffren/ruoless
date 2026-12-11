/**
 * 广告位组件（P1-6）
 *
 * 职责边界：
 *   本文件只是「装配层」，真正的 HTML 生成与 SDK 激活逻辑全部来自
 *   core/google_adsense/adsense.js，这里不复制任何一份实现。
 *   之所以单独包一层，是为了把「站点身份配置从哪来」和「组件怎么渲染」
 *   分开：组件只收 (config, options)，不读环境变量、不读全局常量。
 *
 * 双端约束：
 *   - 构建期（Node）只能调用 adSlotHTML()，本文件不得触碰 document / window
 *   - 运行期才有 mountAdSlot()，由 src/main.js 在浏览器里显式调用
 *   - SSG 阶段调 mountAdSlot 会因 Node 无 window 而失败（见常见坑清单）
 *
 * 位置约定：
 *   广告位必须落在 footer 上方且**在 #route-view 之外**。
 *   #route-view 每次导航都会被 Router 整体清空，广告位若放进去会被反复销毁重建，
 *   既拿不到稳定曝光，也会让 SDK 反复扫描产生 TagError。
 *
 * 开关口径（与需求文档一致）：
 *   - client 或 slot 缺失：dev 出占位块便于看排版，prod 出空串不留空白
 *   - client + slot 齐备：出真实 <ins>，并按需注入 head 脚本与 ads.txt
 */

import {
  adSlotHTML,
  mountAdSlot,
  adsenseHead,
  adsTxtContent,
  checkAdSenseOutputs
} from '../../core/google_adsense/adsense.js';

/**
 * 归一化广告配置
 *
 * 只做字段收敛，不提供业务默认值——默认值唯一来源是 scripts/env-schema.js，
 * 这里再写一遍 `|| 'xxx'` 就成了第二个口径。
 *
 * @param {Object} [config]
 * @param {string} [config.client] 发布商 ID，形如 ca-pub-xxxxxxxxxxxxxxxx
 * @param {string} [config.slot] 广告位 ID
 * @param {boolean} [config.isDev] 是否为开发环境（决定未配置时是否出占位）
 * @returns {{ client: string, slot: string, isDev: boolean }}
 */
function normalizeConfig(config = {}) {
  return {
    client: config.client || '',
    slot: config.slot || '',
    isDev: Boolean(config.isDev)
  };
}

/**
 * 生成广告位 HTML（双端通用）
 *
 * @param {Object} [config] 见 normalizeConfig
 * @param {Object} [options] 透传给 core 的覆盖项（label / className 等）
 * @returns {string} 未配置且非 dev 时返回空串
 */
const PROJECT_INS_ATTRIBUTES = {
  'data-ad-format': 'horizontal',
  'data-full-width-responsive': 'false'
};

export function adSlotMarkup(config = {}, options = {}) {
  const cfg = normalizeConfig(config);
  return adSlotHTML({
    client: cfg.client,
    slot: cfg.slot,
    isDev: cfg.isDev,
    ...options,
    insAttributes: {
      ...PROJECT_INS_ATTRIBUTES,
      ...(options.insAttributes || {})
    }
  });
}

/**
 * 生成 head 注入片段（所有权验证 meta + 投放脚本）
 *
 * @param {Object} [config] 见 normalizeConfig
 * @param {Object} [options] 透传给 core 的覆盖项
 * @returns {string} client 为空时返回空串
 */
export function adSlotHead(config = {}, options = {}) {
  const cfg = normalizeConfig(config);
  return adsenseHead({ client: cfg.client, slot: cfg.slot, ...options });
}

/**
 * 生成 ads.txt 内容
 *
 * @param {Object} [config] 见 normalizeConfig
 * @param {Object} [options] 透传给 core 的覆盖项
 * @returns {string} client 为空时返回空串，表示无需写出文件
 */
export function adSlotAdsTxt(config = {}, options = {}) {
  const cfg = normalizeConfig(config);
  return adsTxtContent({ client: cfg.client, ...options });
}

/**
 * 浏览器端激活广告位（仅运行期调用）
 *
 * 未配置 client/slot 时直接返回 0，不会无谓地延迟 setTimeout，
 * 也不会在占位块上做任何 SDK 操作。
 *
 * @param {HTMLElement} el 广告位所在根节点（通常为 document）
 * @param {Object} [config] 见 normalizeConfig
 * @param {Object} [options] 透传给 core 的覆盖项（pushDelay / onError 等）
 * @returns {number} 本次标记待渲染的 ins 数量
 */
export function activateAdSlot(el, config = {}, options = {}) {
  const cfg = normalizeConfig(config);
  if (!cfg.client || !cfg.slot) return 0;
  return mountAdSlot(el, { client: cfg.client, slot: cfg.slot, ...options });
}

/**
 * 构建期自检：校验产物是否满足投放条件
 *
 * @param {Object} outputs 见 core 的 checkAdSenseOutputs
 * @param {Object} [config] 见 normalizeConfig
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function verifyAdSlotOutputs(outputs = {}, config = {}) {
  const cfg = normalizeConfig(config);
  return checkAdSenseOutputs(outputs, { client: cfg.client });
}

export default adSlotMarkup;