/**
 * 环境变量唯一来源（single source of truth）
 *
 * 本文件同时供两处使用，保证优先级链完全一致：
 *   - vite.config.js      （构建期打包，注入 define）
 *   - scripts/build.js    （SSG 构建，读写产物）
 *
 * 优先级链（唯一口径）：
 *   process.env（CI 注入） > .env > 部署预设 > schema 默认值
 *
 * 约定：
 *   - 默认值只在 envSchema 里出现一次，下游禁止再写 `|| 默认值` 兜底。
 *   - 部署预设由 core/deploy-presets 推导，不在此处重复计算 base path。
 */

import { createEnvManager } from '../core/multiple_env/multi_env.js';
import { deployPresets } from '../core/deploy-presets/deploy-presets.js';

/**
 * 环境变量 schema
 *
 * type 仅用于 validate() 的类型校验；default 是空值时的唯一落点。
 */
export const envSchema = {
  // ---- 部署路径 ----
  BASE_PATH: { type: 'string', default: '/' },
  SITE_BASE_URL: { type: 'string', default: '' },

  // ---- 站点信息 ----
  SITE_NAME: { type: 'string', default: 'Ruoless' },
  SITE_DESCRIPTION: { type: 'string', default: '' },
  SITE_LANG: { type: 'string', default: 'zh-CN' },

  // ---- 自定义域名 ----
  CUSTOM_DOMAIN: { type: 'string', default: '' },

  // ---- Google AdSense ----
  ADSENSE_CLIENT: { type: 'string', default: 'ca-pub-5246023826032601' },
  ADSENSE_SLOT: { type: 'string', default: '8501189894' },

  // ---- 构建 ----
  // 留空表示不写入产物时间戳，以保证构建幂等
  BUILD_TIMESTAMP: { type: 'string', default: '' }
};

/**
 * Vite define 映射：常量名 → 环境变量名
 *
 * 仅这些常量会被注入前端代码；Node 侧的构建脚本直接读 env.get()，不走 define。
 */
export const defineMap = {
  __BASE_PATH__: 'BASE_PATH',
  __SITE_BASE_URL__: 'SITE_BASE_URL',
  __SITE_NAME__: 'SITE_NAME',
  __SITE_DESCRIPTION__: 'SITE_DESCRIPTION',
  __SITE_LANG__: 'SITE_LANG',
  __ADSENSE_CLIENT__: 'ADSENSE_CLIENT',
  __ADSENSE_SLOT__: 'ADSENSE_SLOT',
  __BUILD_TIMESTAMP__: 'BUILD_TIMESTAMP'
};

/**
 * 解析当前环境名
 *
 * CI 工作流注入 DEPLOY_ENV（gh-pages / custom-domain），本地则看 NODE_ENV。
 * 二者都没有时按 development 处理。
 *
 * @returns {string}
 */
function resolveEnvName() {
  return process.env.DEPLOY_ENV || process.env.NODE_ENV || 'development';
}

/**
 * 创建并加载项目环境管理器
 *
 * vite.config.js 与 scripts/build.js 都必须调用本函数，不得各自 new 一份配置。
 *
 * @param {Object} [options]
 * @param {string} [options.envName] 显式指定环境名（默认按 resolveEnvName 推导）
 * @param {string} [options.envFile='.env'] .env 文件路径
 * @returns {import('../core/multiple_env/multi_env.js').EnvManager}
 */
export function createProjectEnv(options = {}) {
  const envName = options.envName || resolveEnvName();

  // 部署预设返回整张表（development / preview / gh-pages / custom-domain）
  const presets = deployPresets(envName, {
    repository: process.env.GITHUB_REPOSITORY,
    customDomain: process.env.CUSTOM_DOMAIN
  });

  const env = createEnvManager({
    schema: envSchema,
    define: defineMap,
    presets,
    envFile: options.envFile || '.env',
    envName
  });

  env.load();
  env.validate();

  return env;
}

export default createProjectEnv;