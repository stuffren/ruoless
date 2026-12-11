/**
 * 共享格式化工具（shared formatters）- 通用 Vanilla JS 模块
 *
 * 特性：
 * - HTML 转义（esc）：防 XSS 的基础工具，零配置
 * - 数值格式化（金额/百分比/数值/比值）：单位、小数位、空值占位全部可配
 * - 标签生成（板数/连板层级）：文案可配，默认沿用中文「板」语义
 * - 样式类名（封板时段/涨跌方向）：类名前缀与阈值可配，便于对接不同 CSS 体系
 * - 零第三方依赖、无 DOM 依赖、无副作用，浏览器与 Node（SSG）通用
 *
 * 设计取舍：
 * 本模块无状态、无生命周期、默认配置即最优，因此**不提供工厂函数**，直接导出纯函数；
 * 业务差异（单位文案、CSS 类名、时段阈值）通过「每个函数的最后一个 options 参数」注入，
 * 既保证原调用（单参数）行为完全不变，又让新项目可按需定制。
 * 若某项目需要全局统一配置，可选用末尾的 createFormatters(options) 做一次绑定。
 *
 * 使用示例：
 *   import { esc, fmtAmount, sealClass } from './core/format/index.js';
 *   esc('<script>');                                   // &lt;script&gt;
 *   fmtAmount(123456789);                              // 1.23亿
 *   sealClass('09:20:00');                             // seal-auction
 *   fmtAmount(123456789, { units: [{ limit: 1e6, suffix: 'M', digits: 1 }] });
 */

/** 默认空值占位符 */
const EMPTY = '—';

/** 默认金额单位阶梯（由大到小匹配） */
const DEFAULT_AMOUNT_UNITS = [
  { limit: 1e8, suffix: '亿', digits: 2 },
  { limit: 1e4, suffix: '万', digits: 0 }
];

/** 默认封板时段阈值（HH:MM:SS 字符串，按字典序比较） */
const DEFAULT_SEAL_BOUNDS = {
  auctionEnd: '09:25:59',
  tailStart: '14:57:00'
};

/** 默认封板样式类名 */
const DEFAULT_SEAL_CLASSES = {
  prefix: 'seal-',
  auction: 'auction',
  tail: 'tail',
  intraday: 'intraday',
  unknown: 'unknown'
};

/** 默认涨跌样式类名 */
const DEFAULT_DIFF_CLASSES = {
  up: 'is-up',
  down: 'is-down',
  flat: 'is-flat'
};

/** 默认板数文案 */
const DEFAULT_BOARD_LABELS = {
  first: '首板',
  suffix: '板'
};

/** 默认连板层级文案 */
const DEFAULT_TIER_LABELS = {
  max: '8+',
  maxLabel: '8板+',
  suffix: '板'
};

/**
 * 合并默认配置与调用方配置（浅合并，options 为 undefined 时直接返回默认值）
 * @param {Object} defaults 默认配置
 * @param {Object} [options] 调用方配置
 * @returns {Object}
 */
function withDefaults(defaults, options) {
  return options ? { ...defaults, ...options } : defaults;
}

/**
 * HTML 转义：把 5 个危险字符替换为实体，防止 XSS
 * @param {*} s 任意值（null / undefined 视为空串）
 * @returns {string}
 */
export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * 金额格式化：按单位阶梯自动缩略（亿 / 万 …）
 * @param {number|null} v 原始金额
 * @param {Object} [options]
 * @param {Array<{limit:number, suffix:string, digits:number}>} [options.units] 单位阶梯，由大到小
 * @param {string} [options.empty='—'] 空值占位
 * @returns {string}
 */
export function fmtAmount(v, options = {}) {
  const empty = options.empty === undefined ? EMPTY : options.empty;
  if (v == null) return empty;
  const units = options.units || DEFAULT_AMOUNT_UNITS;
  for (const unit of units) {
    if (v >= unit.limit) {
      return `${(v / unit.limit).toFixed(unit.digits)}${unit.suffix}`;
    }
  }
  return String(v);
}

/**
 * 百分比格式化
 * @param {number|null} v 百分比数值（已是百分数，如 12.3 表示 12.3%）
 * @param {Object} [options]
 * @param {number} [options.digits=1] 小数位
 * @param {string} [options.empty='—'] 空值占位
 * @returns {string}
 */
export function fmtPct(v, options = {}) {
  const empty = options.empty === undefined ? EMPTY : options.empty;
  if (v == null) return empty;
  const digits = options.digits === undefined ? 1 : options.digits;
  return `${v.toFixed(digits)}%`;
}

/**
 * 比值格式化（如封单额 / 流通市值），分母非法时返回占位符
 * @param {number|null} numerator 分子
 * @param {number|null} denominator 分母（必须为正数）
 * @param {Object} [options]
 * @param {number} [options.digits=2] 小数位
 * @param {string} [options.empty='—'] 空值 / 非法值占位
 * @returns {string}
 */
export function fmtSealRatio(numerator, denominator, options = {}) {
  const empty = options.empty === undefined ? EMPTY : options.empty;
  if (!denominator || denominator <= 0) return empty;
  if (numerator == null || numerator <= 0) return empty;
  const digits = options.digits === undefined ? 2 : options.digits;
  return `${((numerator / denominator) * 100).toFixed(digits)}%`;
}

/**
 * 数值格式化：仅做空值兜底，其余原样转字符串
 * @param {*} v 原始值
 * @param {Object} [options]
 * @param {string} [options.empty='—'] 空值占位
 * @returns {string}
 */
export function fmtNum(v, options = {}) {
  const empty = options.empty === undefined ? EMPTY : options.empty;
  return v == null ? empty : String(v);
}

/**
 * 连板层级标签：把层级值转成展示文案（如 '8+' → '8板+'）
 * @param {string|number} t 层级值
 * @param {Object} [options]
 * @param {string} [options.max='8+'] 最高层级标记
 * @param {string} [options.maxLabel='8板+'] 最高层级文案
 * @param {string} [options.suffix='板'] 普通层级后缀
 * @returns {string}
 */
export function tierLabel(t, options = {}) {
  const cfg = withDefaults(DEFAULT_TIER_LABELS, options);
  return t === cfg.max ? cfg.maxLabel : `${t}${cfg.suffix}`;
}

/**
 * 板数标签：1 板特殊文案，其余按「N板」展示
 * @param {number} n 板数
 * @param {Object} [options]
 * @param {string} [options.first='首板'] 1 板文案
 * @param {string} [options.suffix='板'] 普通板数后缀
 * @returns {string}
 */
export function boardLabel(n, options = {}) {
  const cfg = withDefaults(DEFAULT_BOARD_LABELS, options);
  return n === 1 ? cfg.first : `${n}${cfg.suffix}`;
}

/**
 * 封板时段样式类名：按时间点划分 集合竞价 / 盘中 / 尾盘
 * 说明：时间以 'HH:MM:SS' 字符串按字典序比较，因此要求入参已补齐前导零。
 * @param {string|null} t 封板时间
 * @param {Object} [options]
 * @param {string} [options.auctionEnd='09:25:59'] 集合竞价截止时间
 * @param {string} [options.tailStart='14:57:00'] 尾盘起始时间
 * @param {string} [options.prefix='seal-'] 类名前缀
 * @param {string} [options.auction='auction'] 竞价类名后缀
 * @param {string} [options.tail='tail'] 尾盘类名后缀
 * @param {string} [options.intraday='intraday'] 盘中类名后缀
 * @param {string} [options.unknown='unknown'] 未知类名后缀
 * @returns {string}
 */
export function sealClass(t, options = {}) {
  const bounds = withDefaults(DEFAULT_SEAL_BOUNDS, options.bounds);
  const cls = withDefaults(DEFAULT_SEAL_CLASSES, options.classes);
  if (!t) return `${cls.prefix}${cls.unknown}`;
  if (t <= bounds.auctionEnd) return `${cls.prefix}${cls.auction}`;
  if (t >= bounds.tailStart) return `${cls.prefix}${cls.tail}`;
  return `${cls.prefix}${cls.intraday}`;
}

/**
 * 差值文案：正数补 `+`，空值返回占位符
 * @param {number|null} delta 差值
 * @param {Object} [options]
 * @param {string} [options.empty='—'] 空值占位
 * @param {string} [options.plus='+'] 正数前缀
 * @returns {string}
 */
export function diffLabel(delta, options = {}) {
  const empty = options.empty === undefined ? EMPTY : options.empty;
  const plus = options.plus === undefined ? '+' : options.plus;
  if (delta == null) return empty;
  if (delta > 0) return `${plus}${delta}`;
  return String(delta);
}

/**
 * 差值样式类名：上涨 / 下跌 / 持平
 * @param {number|null} delta 差值
 * @param {Object} [options]
 * @param {string} [options.up='is-up'] 上涨类名
 * @param {string} [options.down='is-down'] 下跌类名
 * @param {string} [options.flat='is-flat'] 持平 / 空值类名
 * @returns {string}
 */
export function diffClass(delta, options = {}) {
  const cfg = withDefaults(DEFAULT_DIFF_CLASSES, options);
  if (delta == null || delta === 0) return cfg.flat;
  return delta > 0 ? cfg.up : cfg.down;
}

/**
 * 可选扩展：把同一份配置绑定到所有格式化函数
 * 适用于「全站统一单位 / 统一 CSS 类名」的场景，避免每个调用点重复传 options。
 * @param {Object} [options] 各函数配置，键名与函数名对应（esc 无配置，不参与）
 * @param {Object} [options.amount] fmtAmount 配置
 * @param {Object} [options.pct] fmtPct 配置
 * @param {Object} [options.ratio] fmtSealRatio 配置
 * @param {Object} [options.num] fmtNum 配置
 * @param {Object} [options.tier] tierLabel 配置
 * @param {Object} [options.board] boardLabel 配置
 * @param {Object} [options.seal] sealClass 配置
 * @param {Object} [options.diffLabel] diffLabel 配置
 * @param {Object} [options.diffClass] diffClass 配置
 * @returns {Object} 绑定后的函数集合
 */
export function createFormatters(options = {}) {
  return {
    esc,
    fmtAmount: (v, o) => fmtAmount(v, { ...(options.amount || {}), ...(o || {}) }),
    fmtPct: (v, o) => fmtPct(v, { ...(options.pct || {}), ...(o || {}) }),
    fmtSealRatio: (n, d, o) => fmtSealRatio(n, d, { ...(options.ratio || {}), ...(o || {}) }),
    fmtNum: (v, o) => fmtNum(v, { ...(options.num || {}), ...(o || {}) }),
    tierLabel: (t, o) => tierLabel(t, { ...(options.tier || {}), ...(o || {}) }),
    boardLabel: (n, o) => boardLabel(n, { ...(options.board || {}), ...(o || {}) }),
    sealClass: (t, o) => sealClass(t, {
      ...(options.seal || {}),
      ...(o || {}),
      bounds: { ...((options.seal && options.seal.bounds) || {}), ...((o && o.bounds) || {}) },
      classes: { ...((options.seal && options.seal.classes) || {}), ...((o && o.classes) || {}) }
    }),
    diffLabel: (d, o) => diffLabel(d, { ...(options.diffLabel || {}), ...(o || {}) }),
    diffClass: (d, o) => diffClass(d, { ...(options.diffClass || {}), ...(o || {}) })
  };
}

export default {
  esc,
  fmtAmount,
  fmtPct,
  fmtSealRatio,
  fmtNum,
  tierLabel,
  boardLabel,
  sealClass,
  diffLabel,
  diffClass,
  createFormatters
};