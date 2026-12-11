import { defineConfig } from 'vite';
import { createProjectEnv } from './scripts/env-schema.js';

/**
 * 环境变量：与 scripts/build.js 共用 scripts/env-schema.js 的同一份加载逻辑
 */
const env = createProjectEnv();

export default defineConfig({
  // 部署前缀（根路径为 '/'，GitHub Pages 子路径为 '/<repo>/'）
  base: env.getBasePath(),

  // 把 __BASE_PATH__ 等常量注入前端代码
  define: env.getDefine(),

  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    // 每次构建先清空 dist，避免残留旧产物破坏幂等
    emptyOutDir: true,
    // SSG 会接管页面生成，Vite 侧只负责打包 assets
    rollupOptions: {
      input: 'index.html'
    }
  },

  server: {
    port: 5173
  },

  preview: {
    port: 4173
  }
});