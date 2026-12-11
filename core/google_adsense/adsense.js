/**
 * Google AdSense 广告位（google_adsense）- 通用 Vanilla JS 模块
 *
 * 特性：
 * - 广告位 HTML 生成（双端同源：SSG 构建期写盘 / SPA 运行期 innerHTML 赋值）
 * - SPA 运行时激活（手动 push adsbygoogle，解决路由切换后 SDK 不自动扫描的问题）
 * - head 注入（所有权验证 meta + 投放脚本，两者解耦）
 * - ads.txt 内容生成（由 client 推导发布商 ID，无需第二处配置）
 * - 构建期自检（校验 HTML 含 meta、ads.txt 存在且记录匹配）
 * - 零第三方依赖、无硬编码客户 ID，浏览器与 Node（SSG）通用
 *
 * 设计取舍：
 * 本模块无状态、无生命周期，但**客户 ID / 广告位 ID 属于站点身份数据**，每次调用都要用到，
 * 因此提供「纯函数 + 单一 options 对象」为主 API，另附 createAdSense(config) 工厂做一次绑定，
 * 避免在每个调用点重复传 client / slot。
 *
 * 核心认知（务必保留）：所有权验证与广告投放是两件独立的事——
 *   验证只需 client；投放才需要 client + slot。二者不可共用一个开关。
 *
 * 使用示例：
 *   import { adSlotHTML, mountAdSlot, adsenseHead, adsTxtContent } from './core/google_adsense/index.js';
 *   const html = adSlotHTML({ client: 'ca-pub-xxx', slot: '1234567890' });
 *   mountAdSlot(el, { client: 'ca-pub-xxx', slot: '1234567890' });
 */

/** 默认类名（改这些时要同步改 CSS；ins 类名必须保留 adsbygoogle，SDK 靠它自动扫描） */
const DEFAULT_CLASS_NAMES = {
  section: 'ad-slot',
  label: 'ad-slot-label',
  body: 'ad-slot-body',
  ins: 'adsbygoogle ad-slot-ins',
  placeholder: 'ad-slot-placeholder'
};

/** 默认 ins 附加属性（style 单独先输出，以保持与原实现一致的属性顺序） */
const DEFAULT_INS_ATTRIBUTES = {
  style: 'display:block',
  'data-ad-format': 'auto',
  'data-full-width-responsive': 'true'
};

/** 默认 ads.txt 记录模板 */
const DEFAULT_ADS_TXT = {
  domain: 'google.com',
  authorityId: 'f08c47fec0942fa0',
  /** 从 client 推导发布商 ID：'ca-pub-123' → 'pub-123' */
  accountId: (client) => String(client).replace(/^ca-/, '')
};

/** 默认脚本地址构造器 */
const DEFAULT_SCRIPT_URL = (client) =>
  `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;

/** 默认 HTML 转义（与 d6b 的 esc 行为一致，保证 5 个危险字符全转义） */
function defaultEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** 默认配置 */
const DEFAULTS = {
  client: '',
  slot: '',
  label: '广告',
  className: '',
  isDev: false,
  showPlaceholder: undefined,
  placeholderText: 'Ad placement（开发预览：slot 未配置）',
  mountMarker: 'data-ad-mounted',
  insSelector: null,
  pushDelay: 0,
  classNames: DEFAULT_CLASS_NAMES,
  insAttributes: DEFAULT_INS_ATTRIBUTES,
  scriptUrl: DEFAULT_SCRIPT_URL,
  adsTxt: DEFAULT_ADS_TXT,
  escape: defaultEscape,
  win: null,
  onError: null,
  onPush: null
};

/**
 * 归一化配置：合并默认值，并对其中的嵌套对象做二级浅合并
 * @param {Object} [options] 调用方配置（可同时包含配置项与单次渲染覆盖项）
 * @returns {Object} 完整配置
 */
function resolveConfig(options = {}) {
  const src = options || {};
  return {
    ...DEFAULTS,
    ...src,
    classNames: { ...DEFAULT_CLASS_NAMES, ...(src.classNames || {}) },
    insAttributes: { ...DEFAULT_INS_ATTRIBUTES, ...(src.insAttributes || {}) },
    adsTxt: { ...DEFAULT_ADS_TXT, ...(src.adsTxt || {}) }
  };
}

/**
 * 合并「基础配置」与「单次覆盖」，用于工厂绑定场景
 * @param {Object} base 基础配置
 * @param {Object} [override] 单次覆盖
 * @returns {Object}
 */
function mergeOptions(base, override) {
  if (!override) return base || {};
  return {
    ...(base || {}),
    ...override,
    classNames: { ...((base && base.classNames) || {}), ...(override.classNames || {}) },
    insAttributes: { ...((base && base.insAttributes) || {}), ...(override.insAttributes || {}) },
    adsTxt: { ...((base && base.adsTxt) || {}), ...(override.adsTxt || {}) }
  };
}

/**
 * 判断是否具备投放条件（client 与 slot 均有值）
 * @param {Object} cfg 已归一化配置
 * @returns {boolean}
 */
function canServe(cfg) {
  return Boolean(cfg.client && cfg.slot);
}

/**
 * 构造 ins 标签的属性串：先 style，再 client/slot，最后其余属性
 * 这样在默认配置下与原实现输出完全一致（便于 SSG 产物逐字节对比）
 * @param {Object} cfg 已归一化配置
 * @returns {{ styleAttr: string, restAttrs: string }}
 */
function buildInsAttrs(cfg) {
  const style = cfg.insAttributes.style;
  const styleAttr = style ? ` style="${cfg.escape(style)}"` : '';
  const restAttrs = Object.entries(cfg.insAttributes)
    .filter(([key]) => key !== 'style')
    .map(([key, value]) => ` ${key}="${cfg.escape(value)}"`)
    .join('');
  return { styleAttr, restAttrs };
}

/**
 * 生成广告位 HTML 字符串（SSG 与 SPA 共用同一份逻辑）
 *
 * 未配置 client 或 slot 时：
 * - 开发环境（isDev / showPlaceholder=true）返回占位块，便于本地预览排版
 * - 生产环境返回空串，不留空白广告位
 *
 * @param {Object} [options] 配置（client / slot / label / className / isDev 等）
 * @returns {string} HTML 字符串
 */
export function adSlotHTML(options = {}) {
  const cfg = resolveConfig(options);
  const cn = cfg.classNames;

  if (!canServe(cfg)) {
    const placeholderEnabled = cfg.showPlaceholder === undefined ? cfg.isDev : Boolean(cfg.showPlaceholder);
    if (!placeholderEnabled) return '';
    return `<section class="${cn.section}"><div class="${cn.placeholder}">${cfg.escape(cfg.placeholderText)}</div></section>`;
  }

  const extraClass = cfg.className ? ` ${cfg.className}` : '';
  const { styleAttr, restAttrs } = buildInsAttrs(cfg);
  const client = cfg.escape(cfg.client);
  const slot = cfg.escape(cfg.slot);

  return `<section class="${cn.section}${extraClass}" aria-label="${cfg.escape(cfg.label)}">
  <span class="${cn.label}">${cfg.escape(cfg.label)}</span>
  <div class="${cn.body}"><ins class="${cn.ins}"${styleAttr} data-ad-client="${client}" data-ad-slot="${slot}"${restAttrs}></ins></div>
</section>`;
}

/**
 * 解析 ins 选择器：优先 options.insSelector，否则取 ins 类名的最后一个 token
 * @param {Object} cfg 已归一化配置
 * @returns {string}
 */
function resolveInsSelector(cfg) {
  if (cfg.insSelector) return cfg.insSelector;
  const tokens = String(cfg.classNames.ins).trim().split(/\s+/);
  const last = tokens[tokens.length - 1] || 'adsbygoogle';
  return `.${last}`;
}

/**
 * 统一错误出口：有 onError 钩子时交由调用方决定是否吞掉异常
 * @param {Error} err 异常
 * @param {Object} info 上下文
 * @param {Function} [onError] 错误钩子，返回 false 表示吞掉
 */
function handleError(err, info, onError) {
  if (typeof onError === 'function') {
    const result = onError(err, info);
    if (result === false) return;
  }
  throw err;
}

/**
 * SPA 运行时激活广告位：标记未渲染的 ins 并 push({})
 *
 * 为什么必须 setTimeout：SDK 初始化时只自动扫描一次 document；
 * 路由切换新增的 ins 不会再被自动扫描，必须手动 push。
 * 而 push 会扫描整个 document，若旧页面的 ins 尚未被 router 清除，
 * 会触发 TagError 导致导航失败——因此延迟到下一个 tick，等 DOM 切换完成。
 *
 * @param {HTMLElement} el 页面根节点
 * @param {Object} [options] 配置（需 client + slot；可注入 win / pushDelay / onError）
 * @returns {number} 本次标记待渲染的 ins 数量（0 表示无需 push）
 */
export function mountAdSlot(el, options = {}) {
  const cfg = resolveConfig(options);
  if (!canServe(cfg)) return 0;
  if (!el || typeof el.querySelectorAll !== 'function') return 0;

  const units = el.querySelectorAll(resolveInsSelector(cfg));
  let pending = 0;
  for (const unit of units) {
    if (!unit || typeof unit.getAttribute !== 'function') continue;
    if (unit.getAttribute(cfg.mountMarker) === '1') continue;
    unit.setAttribute(cfg.mountMarker, '1');
    pending += 1;
  }
  if (!pending) return 0;

  const win = cfg.win || (typeof window !== 'undefined' ? window : null);
  if (!win) return pending;

  const delay = typeof cfg.pushDelay === 'number' ? cfg.pushDelay : 0;
  const run = () => {
    try {
      const queue = (win.adsbygoogle = win.adsbygoogle || []);
      queue.push({});
      if (typeof cfg.onPush === 'function') cfg.onPush(queue);
    } catch (err) {
      handleError(err, { phase: 'adsbygoogle.push' }, cfg.onError);
    }
  };

  if (typeof setTimeout === 'function') setTimeout(run, delay);
  else run();

  return pending;
}

/**
 * 生成 head 注入片段：所有权验证 meta + 投放脚本
 *
 * 解耦规则：
 * - client 有值 → 输出验证 meta
 * - client + slot 均有值 → 额外输出投放脚本
 * - client 为空 → 返回空串（全站关闭）
 *
 * @param {Object} [options] 配置（client / slot / scriptUrl / escape）
 * @returns {string} 可直接拼进 <head> 的 HTML 片段
 */
export function adsenseHead(options = {}) {
  const cfg = resolveConfig(options);
  if (!cfg.client) return '';
  const meta = `\n  <meta name="google-adsense-account" content="${cfg.escape(cfg.client)}">`;
  if (!cfg.slot) return meta;
  const url = typeof cfg.scriptUrl === 'function' ? cfg.scriptUrl(cfg.client) : cfg.scriptUrl;
  return `${meta}\n  <script async crossorigin="anonymous" src="${cfg.escape(url)}"></script>`;
}

/**
 * 生成 ads.txt 内容（client 为空时返回空串，表示无需写出文件）
 * @param {Object} [options] 配置（client / adsTxt）
 * @returns {string}
 */
export function adsTxtContent(options = {}) {
  const cfg = resolveConfig(options);
  if (!cfg.client) return '';
  const accountId = typeof cfg.adsTxt.accountId === 'function'
    ? cfg.adsTxt.accountId(cfg.client)
    : cfg.adsTxt.accountId;
  return `${cfg.adsTxt.domain}, ${accountId}, DIRECT, ${cfg.adsTxt.authorityId}\n`;
}

/**
 * 构建期自检：校验 HTML 是否含验证 meta、ads.txt 是否存在且记录匹配
 *
 * @param {Object} outputs 产物
 * @param {Array<string|{path:string, content:string}>} [outputs.html] HTML 内容或条目
 * @param {string|null} [outputs.adsTxt] ads.txt 内容（null 表示文件缺失）
 * @param {Object} [options] 配置（client / adsTxt）
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function checkAdSenseOutputs(outputs = {}, options = {}) {
  const cfg = resolveConfig(options);
  const errors = [];
  if (!cfg.client) return { ok: true, errors };

  const { html = [], adsTxt = null } = outputs;
  const metaNeedle = '<meta name="google-adsense-account"';

  for (const item of html) {
    const isEntry = item && typeof item === 'object';
    const label = isEntry ? (item.path || '(anonymous)') : '(anonymous)';
    const content = isEntry ? String(item.content || '') : String(item || '');
    if (!content.includes(metaNeedle)) {
      errors.push(`${label}: 缺少 google-adsense-account 元标记`);
    }
  }

  if (adsTxt == null) {
    errors.push('ads.txt: 文件缺失');
  } else {
    const expected = adsTxtContent(cfg).trim();
    if (!String(adsTxt).trim().includes(expected)) {
      errors.push('ads.txt: 记录内容与 client 不匹配');
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * 可选扩展：把 client / slot 等站点身份配置绑定一次，返回免传参的函数集合
 * @param {Object} [config] 站点配置（client / slot / label / classNames / adsTxt …）
 * @returns {{
 *   config: Object,
 *   adSlotHTML: (override?: Object) => string,
 *   mountAdSlot: (el: HTMLElement, override?: Object) => number,
 *   head: (override?: Object) => string,
 *   adsTxt: (override?: Object) => string,
 *   checkOutputs: (outputs: Object, override?: Object) => { ok: boolean, errors: string[] }
 * }}
 */
export function createAdSense(config = {}) {
  const base = config || {};
  return {
    config: resolveConfig(base),
    adSlotHTML: (override) => adSlotHTML(mergeOptions(base, override)),
    mountAdSlot: (el, override) => mountAdSlot(el, mergeOptions(base, override)),
    head: (override) => adsenseHead(mergeOptions(base, override)),
    adsTxt: (override) => adsTxtContent(mergeOptions(base, override)),
    checkOutputs: (outputs, override) => checkAdSenseOutputs(outputs, mergeOptions(base, override))
  };
}

export default {
  adSlotHTML,
  mountAdSlot,
  adsenseHead,
  adsTxtContent,
  checkAdSenseOutputs,
  createAdSense
};