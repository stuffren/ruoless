/**
 * 极简 frontmatter 解析器（Node 侧，无第三方依赖）
 *
 * 只支持本项目实际用到的两种写法，故意不做 YAML 全量解析：
 *   key: value
 *   key: [a, b, c]
 *   key:
 *     - a
 *     - b
 *
 * 不支持（遇到即报错或按字面处理）：多行字符串、嵌套对象、锚点、注释块。
 * 这样做的原因：内容源由本项目自己维护，不需要通用 YAML 能力；
 * 引入 js-yaml 会让构建链多一个依赖，且解析结果类型（如 date 变 Date 对象）不可控。
 */

/**
 * 去掉成对的单/双引号
 * @param {string} value
 * @returns {string}
 */
function unquote(value) {
  const v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

/**
 * 解析 frontmatter 区块为对象
 * @param {string} block 两个 --- 之间的内容
 * @param {string} label 用于报错的来源标识（通常是文件路径）
 * @returns {Record<string, string|string[]>}
 */
function parseBlock(block, label) {
  const data = {};
  let pendingKey = null;
  const lines = block.split('\n');

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();

    if (!line || line.startsWith('#')) continue;

    // 块数组项：- item
    if (line.startsWith('- ')) {
      if (!pendingKey) {
        throw new Error(`${label}: 第 ${i + 1} 行的数组项没有对应的 key`);
      }
      if (!Array.isArray(data[pendingKey])) data[pendingKey] = [];
      data[pendingKey].push(unquote(line.slice(2)));
      continue;
    }

    const colon = line.indexOf(':');
    if (colon === -1) {
      throw new Error(`${label}: 第 ${i + 1} 行不是合法的 "key: value" 结构：${line}`);
    }

    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();

    if (!key) {
      throw new Error(`${label}: 第 ${i + 1} 行缺少字段名`);
    }
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      throw new Error(`${label}: 字段 "${key}" 重复出现`);
    }

    if (rest === '') {
      // 可能是空字符串，也可能是块数组的起始；先置空串，遇到 - 项再转数组
      data[key] = '';
      pendingKey = key;
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      const inner = rest.slice(1, -1).trim();
      data[key] = inner
        ? inner.split(',').map((s) => unquote(s)).filter(Boolean)
        : [];
      pendingKey = null;
    } else {
      data[key] = unquote(rest);
      pendingKey = null;
    }
  }

  return data;
}

/**
 * 拆分 frontmatter 与正文
 * @param {string} raw 文件原始内容
 * @param {Object} [options]
 * @param {string} [options.label='frontmatter'] 报错来源标识
 * @returns {{ data: Record<string, string|string[]>, body: string, hasFrontmatter: boolean }}
 */
export function parseFrontmatter(raw, options = {}) {
  const label = options.label || 'frontmatter';
  const text = String(raw ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  if (!text.startsWith('---\n')) {
    return { data: {}, body: text, hasFrontmatter: false };
  }

  const match = text.match(/^---\n([\s\S]*?)\n---(\n|$)/);
  if (!match) {
    throw new Error(`${label}: frontmatter 未闭合，缺少结束的 "---"`);
  }

  const data = parseBlock(match[1], label);
  const body = text.slice(match[0].length);

  return { data, body, hasFrontmatter: true };
}

export default parseFrontmatter;