/**
 * 幂等校验（Node 侧）
 *
 * 目标：连跑两次 `npm run build`，dist/ 内容必须逐字节一致。
 *
 * 为什么不塞进 scripts/verify.js：
 *   单次 self-check 只能看到「当前这一份产物」，无法判断它与「下一次构建」是否相同。
 *   幂等必须真的构建两次再比对，而 build.js 已内置 runVerify()，
 *   两次构建期间 dist/ 会被 emptyOutDir 清空重建，故此处独立成脚本。
 *
 * 实现要点：
 *   1. 不复用 dist/，而是每次构建后把产物快照到临时目录，避免第二次构建把第一次覆盖掉。
 *   2. 比对「相对路径 + 文件内容哈希」，同时比对文件清单——只比内容会漏掉「多出来一个文件」。
 *   3. 任一处不一致即非零退出，并打印具体差异，便于定位是哪个产物带了不确定性。
 */

import { cp, mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';

const DIST_DIR = 'dist';

/**
 * 递归列出目录下的所有文件（相对路径，统一用 / 分隔）
 * @param {string} root 根目录
 * @param {string} [dir=root] 当前遍历目录
 * @returns {Promise<string[]>}
 */
async function listFiles(root, dir = root) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, full)));
    } else if (entry.isFile()) {
      files.push(relative(root, full).split(sep).join('/'));
    }
  }

  return files;
}

/**
 * 计算单个文件的 sha256
 * @param {string} path
 * @returns {Promise<string>}
 */
async function hashFile(path) {
  const buf = await readFile(path);
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * 为当前 dist/ 生成「路径 → 哈希」清单
 * @param {string} root
 * @returns {Promise<Map<string, string>>}
 */
async function snapshot(root) {
  const map = new Map();
  const files = await listFiles(root);
  for (const rel of files) {
    map.set(rel, await hashFile(join(root, rel)));
  }
  return map;
}

/**
 * 执行一次构建（同步等待完成，失败即抛错）
 */
function runBuild() {
  execFileSync('npm', ['run', 'build'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    shell: true
  });
}

/**
 * 比对两次快照
 * @param {Map<string, string>} a
 * @param {Map<string, string>} b
 * @returns {string[]} 差异描述列表
 */
function diffSnapshots(a, b) {
  const problems = [];

  const allKeys = new Set([...a.keys(), ...b.keys()]);
  for (const key of allKeys) {
    const inA = a.has(key);
    const inB = b.has(key);
    if (inA && !inB) {
      problems.push(`仅第一次构建存在：${key}`);
    } else if (!inA && inB) {
      problems.push(`仅第二次构建存在：${key}`);
    } else if (a.get(key) !== b.get(key)) {
      problems.push(`内容不一致：${key}`);
    }
  }

  return problems;
}

/**
 * 主流程：构建 → 快照 → 构建 → 快照 → 比对
 * @returns {Promise<void>}
 */
async function main() {
  const tempRoot = await mkdtemp(join(tmpdir(), 'ruoless-idem-'));
  const snapA = join(tempRoot, 'a');
  const snapB = join(tempRoot, 'b');

  try {
    console.log('[idem] 第 1 次构建…');
    runBuild();
    await cp(DIST_DIR, snapA, { recursive: true });

    console.log('[idem] 第 2 次构建…');
    runBuild();
    await cp(DIST_DIR, snapB, { recursive: true });

    const a = await snapshot(snapA);
    const b = await snapshot(snapB);
    const problems = diffSnapshots(a, b);

    if (problems.length > 0) {
      const lines = problems.map((p, i) => `  ${i + 1}. ${p}`).join('\n');
      throw new Error(`构建不幂等（${problems.length} 处差异）：\n${lines}`);
    }

    console.log(`[idem] 通过：两次构建均产出 ${a.size} 个文件，内容逐字节一致`);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[idem] ${err.message}`);
  process.exit(1);
});