/**
 * Content DOM Utility 模块
 *
 * 从 content.js 提取的 DOM 操作函数，作为 ES Module 导出供测试。
 * content.js 本身保持不变（内联副本），此模块供测试框架直接引用。
 *
 * 函数逻辑与 content.js 保持完全一致。
 */

// ===== 标注类型常量 =====
export const ANNOTATION_TYPES = Object.freeze({
  WORD: 'word',
  PHRASE: 'phrase',
  SENTENCE: 'sentence',
});

// ===== 字符分类工具 =====

export function isWordChar(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[A-Za-z0-9À-ɏͰ-Ͽ'\-–]/.test(char);
}

export function isPunctBoundary(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[,.;:?!()\[\]{}<>"「」『』【】《》‘’“”—–]/.test(char);
}

export function countWords(text) {
  if (!text || typeof text !== 'string') return 0;
  const matches = text.match(/[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/g);
  return matches ? matches.length : 0;
}

export function clipToNWords(text, n) {
  const trimmed = text.trim();
  if (!trimmed || n < 1) return '';

  const wordPattern = /[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/g;
  const words = [];
  let match;
  while ((match = wordPattern.exec(trimmed)) !== null) {
    words.push({ word: match[0], index: match.index });
    if (words.length >= n) break;
  }

  if (words.length === 0) return '';

  let endIndex = words[0].index + words[0].word.length;
  for (let i = 1; i < words.length; i++) {
    const between = trimmed.slice(
      words[i - 1].index + words[i - 1].word.length,
      words[i].index
    );
    if (isPunctBoundary(between.trim())) break;
    endIndex = words[i].index + words[i].word.length;
  }

  return trimmed.slice(0, endIndex);
}

/**
 * 根据选中文本推断标注类型（content.js 版本）
 * 规则：1词→生词，6+词→长难句，3-5词+句末标点→长难句，其余→词组
 * @param {string} text
 * @returns {'word'|'phrase'|'sentence'}
 */
export function inferType(text) {
  const trimmed = text.trim();
  const wordPattern = /[A-Za-z]+(?:[''-][A-Za-z]+)*/g;
  const words = trimmed.match(wordPattern);
  if (!words || words.length <= 1) return 'word';
  // 6+ 词 → 长难句（足够长，大概率是句子）
  if (words.length >= 6) return 'sentence';
  // 3-5 词且以句末标点结尾 → 短句（如 "I love you."）
  if (words.length >= 3 && /[.?!;:。！？；）」』】》"'）]$/.test(trimmed)) return 'sentence';
  return 'phrase';
}

// ===== DOM Range 工具 =====

/**
 * 将 DOM Range 扩展到完整词边界
 * @param {Range} range 原始选区 Range
 * @returns {Range} 扩展后的 Range
 */
export function expandRangeToWords(range) {
  const expanded = range.cloneRange();

  try {
    // --- 扩展起始位置 ---
    if (expanded.startContainer.nodeType === Node.TEXT_NODE) {
      const text = expanded.startContainer.textContent;
      let off = expanded.startOffset;

      // ① 跳过前导空白
      while (off < text.length && /\s/.test(text[off])) off++;
      // ② 跳过前导非单词字符
      while (off < text.length && !isWordChar(text[off])) off++;
      // ③ 向后扩展到词首
      while (off > 0 && isWordChar(text[off - 1])) off--;

      expanded.setStart(expanded.startContainer, off);
    }

    // --- 扩展结束位置 ---
    if (expanded.endContainer.nodeType === Node.TEXT_NODE) {
      const text = expanded.endContainer.textContent;
      let off = expanded.endOffset;

      // ① 跳过后缀空白
      while (off > 0 && /\s/.test(text[off - 1])) off--;
      // ② 跳过后缀非单词字符
      while (off > 0 && !isWordChar(text[off - 1])) off--;
      // ③ 向前扩展到词尾
      while (off < text.length && isWordChar(text[off])) off++;

      expanded.setEnd(expanded.endContainer, off);
    }
  } catch (e) {
    console.warn('[ELT] expandRangeToWords error:', e.message);
    return range.cloneRange();
  }

  return expanded;
}

/**
 * 将 DOM Range 扩展到完整句子边界
 * @param {Range} range
 * @returns {Range}
 */
export function expandRangeToSentence(range) {
  const expanded = range.cloneRange();
  const sEnd = /[.!?]/;

  // start/end 必须在同一个 TextNode 内才能扩展
  if (expanded.startContainer !== expanded.endContainer ||
      expanded.startContainer.nodeType !== Node.TEXT_NODE) {
    return expanded;
  }

  const text = expanded.startContainer.textContent;

  // —— 向前扩展 start 到上一个句首标点之后（或文本开头）——
  let s = expanded.startOffset;
  while (s > 0 && !sEnd.test(text[s - 1])) s--;
  if (s > 0) {
    // 停在标点上，跳过标点和后面的空白
    let after = s;
    while (after < text.length && /\s/.test(text[after])) after++;
    s = after;
  }
  expanded.setStart(expanded.startContainer, s);

  // —— 向后扩展 end 到下一个句尾标点之后（或文本末尾）——
  let e = expanded.endOffset;
  while (e < text.length && !sEnd.test(text[e])) e++;
  if (e < text.length) {
    e++; // 包含标点
  }
  expanded.setEnd(expanded.endContainer, e);

  // 去掉末尾空白
  const trimmedText = expanded.toString();
  const trimmed = trimmedText.trimEnd();
  if (trimmed.length < trimmedText.length) {
    expanded.setEnd(expanded.endContainer, expanded.startOffset + trimmed.length);
  }

  return expanded;
}

/**
 * 将 Range 裁剪到第一个单词
 * @param {Range} range
 * @returns {Range}
 */
export function clipRangeToFirstWord(range) {
  const text = range.toString();
  const trimmed = text.trim();
  const match = trimmed.match(/^[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/);
  if (!match || match[0] === trimmed) return range;

  const firstWord = match[0];
  return clipRangeToPrefix(range, firstWord);
}

/**
 * 将 Range 裁剪到最多 N 个单词（遇标点边界停止）
 * @param {Range} range
 * @param {number} n
 * @returns {Range}
 */
export function clipRangeToWordCount(range, n) {
  const text = range.toString();
  const clipped = clipToNWords(text, n);
  if (clipped === text.trim()) return range;
  return clipRangeToPrefix(range, clipped);
}

/**
 * 将 Range 裁剪到前若干个字符匹配的前缀
 * @param {Range} range
 * @param {string} prefix
 * @returns {Range}
 */
export function clipRangeToPrefix(range, prefix) {
  if (!prefix) return range;

  const newRange = range.cloneRange();
  const startContainer = range.startContainer;
  const startOffset = range.startOffset;

  // 从 startContainer 的 startOffset 开始，向前步行 prefix.length 个字符
  let remaining = prefix.length;

  if (startContainer.nodeType === Node.TEXT_NODE) {
    const textLen = startContainer.textContent.length - startOffset;
    if (remaining <= textLen) {
      newRange.setEnd(startContainer, startOffset + remaining);
      return newRange;
    }
    remaining -= textLen;

    // 遍历后续兄弟文本节点
    let node = startContainer.nextSibling;
    while (node && remaining > 0) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent;
        if (remaining <= text.length) {
          newRange.setEnd(node, remaining);
          return newRange;
        }
        remaining -= text.length;
      }
      node = node.nextSibling;
    }
  }

  return range;
}

// ===== 标注检测 & 高亮 =====

/**
 * 检测选区是否落入已有标注范围
 * @param {Range} range
 * @returns {boolean}
 */
export function isInsideAnnotation(range) {
  const check = (node) => {
    while (node && node !== document.body) {
      if (node.nodeType === 1 && node.hasAttribute('data-ann-id')) return true;
      node = node.parentNode;
    }
    return false;
  };
  return check(range.startContainer) || check(range.endContainer);
}

/**
 * 高亮渲染
 * @param {Range} range
 * @param {string} id 标注 ID
 * @param {string} type 标注类型
 * @returns {boolean} 成功返回 true，失败返回 false
 */
export function highlightRange(range, id, type) {
  try {
    const text = range.toString().trim();
    if (!text) return false;

    const span = document.createElement('span');
    span.className = `ann-${type}`;
    span.dataset.annId = id;
    span.title = `[${type}] ${text}`;

    // 用 extractContents + insertNode 替代 surroundContents，
    // 解决跨多 TextNode 选区的兼容问题
    const fragment = range.extractContents();
    span.appendChild(fragment);
    range.insertNode(span);
    return true;
  } catch (e) {
    console.warn('[ELT] highlight error:', e.message);
    return false;
  }
}
