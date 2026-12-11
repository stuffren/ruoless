/**
 * 部署预设（deploy presets）- 通用 Node.js 模块
 *
 * 特性：
 * - 按环境名（development / preview / gh-pages / custom-domain）产出部署变量预设
 * - GitHub Pages 子路径与站点地址可由 `owner/repo` 自动推导，零配置
 * - 自定义域名可直接传入域名生成根路径预设
 * - 预设键名可自定义（默认 BASE_PATH / SITE_BASE_URL，兼容 Vite define 注入）
 * - 输出做归一化：BASE_PATH 首尾补 `/`，SITE_BASE_URL 去掉末尾 `/`
 * - 零第三方依赖，可在任何 Node.js 项目中使用
 *
 * 定位：本模块只负责「预设值计算」，不读取 .env、不校验 schema、不注入 process.env；
 * 与 core/multiple_env 组合使用时，作为其 `presets` 配置项的数据源即可。
 *
 * 使用示例：
 *   import { deployPresets, resolveDeployPreset } from './core/deploy-presets/index.js';
 *   const presets = deployPresets('gh-pages', { repository: 'owner/repo' });
 *   const preset = resolveDeployPreset('custom-domain', { customDomain: 'example.com' });
 */

/** 默认预设键名（可用 options.keys 覆盖） */
const DEFAULT_KEYS = {
  basePath: 'BASE_PATH',
  siteBaseUrl: 'SITE_BASE_URL'
};

/** 默认本地开发 / 预览端口 */
const DEFAULT_LOCAL_PORTS = {
  development: 5173,
  preview: 4173
};

/**
 * 归一化部署路径前缀：保证以 `/` 开头、以 `/` 结尾
 * @param {string} [path] 原始前缀
 * @returns {string}
 */
function normalizeBasePath(path) {
  if (!path) return '/';
  const withLeading = path.startsWith('/') ? path : `/${path}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

/**
 * 归一化站点基础地址：去掉末尾 `/`（根路径 `/` 归一为空串，交由调用方兜底）
 * @param {string} [url] 原始地址
 * @returns {string}
 */
function normalizeBaseUrl(url) {
  if (!url) return '';
  return url.replace(/\/+$/, '');
}

/**
 * 按自定义键名组装预设对象
 * @param {string} basePath 部署路径前缀
 * @param {string} siteBaseUrl 站点基础地址
 * @param {{ basePath: string, siteBaseUrl: string }} keys 键名映射
 * @returns {{ [key: string]: string }}
 */
function makePreset(basePath, siteBaseUrl, keys) {
  return {
    [keys.basePath]: normalizeBasePath(basePath),
    [keys.siteBaseUrl]: normalizeBaseUrl(siteBaseUrl)
  };
}

/**
 * 合并键名配置
 * @param {Object} [keys] 调用方传入的键名
 * @returns {{ basePath: string, siteBaseUrl: string }}
 */
function mergeKeys(keys) {
  return { ...DEFAULT_KEYS, ...(keys || {}) };
}

/**
 * 解析 `owner/repo` 形式（大小写、多余空格均容错）
 * @param {string} repository GitHub 仓库全名
 * @returns {{ owner: string, name: string } | null}
 */
function parseRepository(repository) {
  if (typeof repository !== 'string') return null;
  const parts = repository.trim().split('/');
  if (parts.length !== 2) return null;
  const [owner, name] = parts.map((s) => s.trim());
  if (!owner || !name) return null;
  return { owner, name };
}

/**
 * 生成 GitHub Pages 预设（子路径 + `<owner>.github.io/<repo>`）
 * 仓库格式非法时：默认返回 null（由调用方跳过），可传 onInvalidRepository: 'throw' 改为抛错。
 * @param {string} repository 形如 'owner/repo'
 * @param {Object} [options]
 * @param {{ basePath?: string, siteBaseUrl?: string }} [options.keys] 键名映射
 * @param {'ignore'|'throw'} [options.onInvalidRepository='ignore'] 非法仓库名的处理策略
 * @returns {{ [key: string]: string } | null}
 */
export function githubPagesPreset(repository, options = {}) {
  const keys = mergeKeys(options.keys);
  const parsed = parseRepository(repository);
  if (!parsed) {
    if (options.onInvalidRepository === 'throw') {
      throw new TypeError(`[deploy-presets] 无法解析 GitHub 仓库名：${String(repository)}（期望形如 owner/repo）`);
    }
    return null;
  }
  const owner = parsed.owner.toLowerCase();
  return makePreset(`/${parsed.name}/`, `https://${owner}.github.io/${parsed.name}`, keys);
}

/**
 * 生成自定义域名预设（根路径 + `https://<domain>`）
 * @param {string} domain 自定义域名（可带协议前缀）
 * @param {Object} [options]
 * @param {{ basePath?: string, siteBaseUrl?: string }} [options.keys] 键名映射
 * @returns {{ [key: string]: string }}
 */
export function customDomainPreset(domain, options = {}) {
  const keys = mergeKeys(options.keys);
  const host = String(domain || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return makePreset('/', `https://${host}`, keys);
}

/**
 * 生成全部环境预设映射（保持与原实现一致：返回整张表，而非单个预设）
 *
 * 优先级：options.presets（完全自定义） > 内置默认预设 > 推导预设（gh-pages / custom-domain）
 *
 * @param {string} [envName='development'] 当前环境名（仅用于保持签名兼容，不影响返回整表）
 * @param {Object} [options]
 * @param {string} [options.repository] GitHub 仓库名；缺省时读取 options.env / process.env 的 GITHUB_REPOSITORY
 * @param {Object} [options.env] 环境变量对象（默认 process.env），便于测试注入
 * @param {string} [options.customDomain] 自定义域名；提供时才生成 custom-domain 预设
 * @param {Object} [options.presets] 完全自定义预设表，直接返回（不再叠加默认值）
 * @param {Object} [options.basePresets] 追加/覆盖默认预设表中的条目
 * @param {{ basePath?: string, siteBaseUrl?: string }} [options.keys] 键名映射
 * @param {number} [options.devPort=5173] 本地开发端口
 * @param {number} [options.previewPort=4173] 本地预览端口
 * @param {'ignore'|'throw'} [options.onInvalidRepository='ignore'] 非法仓库名的处理策略
 * @returns {Record<string, { [key: string]: string }>}
 */
export function deployPresets(envName = 'development', options = {}) {
  if (options.presets) return options.presets;

  const keys = mergeKeys(options.keys);
  const env = options.env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const repository = options.repository !== undefined
    ? options.repository
    : env.GITHUB_REPOSITORY;

  const devPort = options.devPort || DEFAULT_LOCAL_PORTS.development;
  const previewPort = options.previewPort || DEFAULT_LOCAL_PORTS.preview;

  const presets = {
    development: makePreset('/', `http://localhost:${devPort}`, keys),
    preview: makePreset('/', `http://localhost:${previewPort}`, keys)
  };

  const ghPages = githubPagesPreset(repository, {
    keys,
    onInvalidRepository: options.onInvalidRepository
  });
  if (ghPages) presets['gh-pages'] = ghPages;

  if (options.customDomain) {
    presets['custom-domain'] = customDomainPreset(options.customDomain, { keys });
  }

  if (options.basePresets) {
    Object.assign(presets, options.basePresets);
  }

  return presets;
}

/**
 * 解析单个环境预设（便于直接拿到当前环境需要的变量）
 * @param {string} [envName='development'] 环境名
 * @param {Object} [options] 同 deployPresets
 * @returns {{ [key: string]: string } | null} 未命中返回 null
 */
export function resolveDeployPreset(envName = 'development', options = {}) {
  const presets = deployPresets(envName, options);
  return presets[envName] || null;
}

export default deployPresets;