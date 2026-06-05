/**
 * 标注数据模型 & 核心工具函数
 *
 * 从 text-annotator-v15.html 提取并适配为 ES Module 版本
 */

// ===== UUID 生成 =====
function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxx-xxxx-xxxx'.replace(/x/g, () =>
        ((Math.random() * 16) | 0).toString(16)
      );
}

// ===== 标注类型 =====
const ANNOTATION_TYPES = Object.freeze({
  WORD: 'word',
  PHRASE: 'phrase',
  SENTENCE: 'sentence',
});

const TYPE_LABELS = Object.freeze({
  word: '生词',
  phrase: '词组',
  sentence: '长难句',
});

const TYPE_COLORS = Object.freeze({
  word: '#fff3a3',
  phrase: '#bfe1ff',
  sentence: '#c7f5c2',
});

// ===== 标注对象工厂 =====

/**
 * 创建一个标注对象
 * @param {string} text    选中文本
 * @param {'word'|'phrase'|'sentence'} type
 * @param {number} start   在全文中的起始偏移
 * @param {number} end     在全文中的结束偏移
 * @param {string} [note]  用户备注
 * @returns {object}
 */
function createAnnotation(text, type, start, end, note = '') {
  return {
    id: uid(),
    text: text.trim(),
    normalizedText: text.trim().toLowerCase(),
    type,
    note,
    start,
    end,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// ===== 重叠检测 =====

/**
 * 两个区间是否重叠
 */
function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * 是否有任何已有标注与新标注重叠
 * @param {object[]} annotations
 * @param {number} start
 * @param {number} end
 * @param {string} [excludeId] 排除自身（更新时用）
 * @returns {boolean}
 */
function hasOverlap(annotations, start, end, excludeId = null) {
  return annotations.some(
    (a) => a.id !== excludeId && rangesOverlap(a.start, a.end, start, end)
  );
}

// ===== 去重 & 排序 =====

/**
 * 去重并排序（按 start 升序）
 * 同偏移 + 同类型 → 去重
 */
function dedupeAnnotations(annotations) {
  const seen = new Set();
  return annotations
    .filter((a) => {
      const key = `${a.start}-${a.end}-${a.type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.start - b.start);
}

// ===== 字符分类 =====

/**
 * 判断字符是否为单词的有效组成部分
 * 含字母（含重音）、数字、连字符、撇号、破折号
 * @param {string} char
 * @returns {boolean}
 */
function isWordChar(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[A-Za-z0-9À-ɏͰ-Ͽ'\-—]/.test(char);
}

/**
 * 判断字符是否为标点边界（词组/句子不应跨越这些标点）
 * 逗号、句号、分号、冒号、引号、括号等
 * @param {string} char
 * @returns {boolean}
 */
function isPunctBoundary(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[,.;:?!()\[\]{}<>"「」『』【】《》‘’“”]/.test(char);
}

/**
 * 统计英文单词数量（复合词如 well-known 计为 1 个）
 * @param {string} text
 * @returns {number}
 */
function countWords(text) {
  if (!text || typeof text !== 'string') return 0;
  const matches = text.match(/[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/g);
  return matches ? matches.length : 0;
}

// ===== 偏移扩展 & 裁剪 =====

/**
 * 将文本偏移扩展到完整词边界
 * 步骤：① 跳过首尾空白 ② 跳过首尾非单词字符 ③ 扩展至单词边界
 * @param {string} text 全文
 * @param {number} start 选中起始偏移
 * @param {number} end 选中结束偏移
 * @returns {{ start: number, end: number }}
 */
function expandOffsets(text, start, end) {
  const len = text.length;
  start = Math.max(0, start);
  end = Math.min(len, end);
  if (start >= end) return { start, end };

  // ① 跳过首尾空白
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return { start, end };

  // ② 跳过首尾非单词字符（如选中内容首尾的标点）
  while (start < end && !isWordChar(text[start])) start++;
  while (end > start && !isWordChar(text[end - 1])) end--;
  if (start >= end) return { start, end };

  // ③ 向后扩展起始位置到词首
  while (start > 0 && isWordChar(text[start - 1])) start--;
  // ④ 向前扩展结束位置到词尾
  while (end < len && isWordChar(text[end])) end++;

  return { start, end };
}

/**
 * 裁剪文本到前 N 个单词，遇标点边界停止（不跨越逗号句号等）
 * @param {string} text 要裁剪的文本
 * @param {number} n 最多保留的单词数（n >= 1）
 * @returns {string}
 */
function clipToNWords(text, n) {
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

  // 逐词检查间隔中是否有标点边界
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
 * 查找完整的句子偏移范围
 * 规则：句首前一个非空白字符为句末标点（. ! ?），句末最后一个非空字符为句末标点
 * @param {string} fullText 全文
 * @param {number} start 标注起始偏移
 * @param {number} end 标注结束偏移
 * @returns {{ start: number, end: number }}
 */
function findSentenceOffsets(fullText, start, end) {
  const len = fullText.length;
  start = Math.max(0, start);
  end = Math.min(len, end);
  if (start >= end) return { start, end };

  const sentenceEndChars = /[.!?]/;

  // 向后扩展至上一个句末标点
  let s = start;
  while (s > 0 && !sentenceEndChars.test(fullText[s - 1])) {
    s--;
  }
  // 跳过标点后的空白
  while (s < len && /\s/.test(fullText[s])) s++;

  // 向前扩展至下一个句末标点（包含标点）
  let e = end;
  while (e < len && !sentenceEndChars.test(fullText[e])) {
    e++;
  }
  if (e < len) e++; // 包含标点

  // 去掉末尾空白
  while (e > s && /\s/.test(fullText[e - 1])) e--;

  return { start: s, end: e };
}

// ===== 类型推断 =====

/**
 * 根据选中文本推断标注类型
 * @param {string} text
 * @returns {'word'|'phrase'|'sentence'}
 */
function inferType(text) {
  const trimmed = text.trim();
  // 单个单词 → word
  const wordPattern = /[A-Za-z]+(?:[''-][A-Za-z]+)*/g;
  const words = trimmed.match(wordPattern);
  if (!words || words.length <= 1) return ANNOTATION_TYPES.WORD;

  // 末尾有句号等结束标点且词数 >= 4 → sentence
  if (/[.?!;:。！？；]$/.test(trimmed) && words.length >= 4) {
    return ANNOTATION_TYPES.SENTENCE;
  }

  return ANNOTATION_TYPES.PHRASE;
}

// ===== 句子上下文提取 =====

/**
 * 从全文的偏移位置向两侧扩展，找到所在句子的范围
 * @param {string} fullText
 * @param {number} start 标注起始偏移
 * @param {number} end   标注结束偏移
 * @returns {{ sentenceStart: number, sentenceEnd: number, text: string }}
 */
function findSentenceContext(fullText, start, end) {
  const sentenceEndChars = /[.!?。！？\n]/;
  let s = Math.max(0, start);
  while (s > 0 && !sentenceEndChars.test(fullText[s - 1])) {
    s--;
  }
  let e = Math.min(fullText.length, end);
  while (e < fullText.length && !sentenceEndChars.test(fullText[e])) {
    e++;
  }
  if (e < fullText.length) e++; // 包含标点
  return {
    sentenceStart: s,
    sentenceEnd: e,
    text: fullText.slice(s, e).trim(),
  };
}

// ===== 导出 =====
export {
  createAnnotation,
  rangesOverlap,
  hasOverlap,
  dedupeAnnotations,
  inferType,
  findSentenceContext,
  isWordChar,
  isPunctBoundary,
  countWords,
  expandOffsets,
  clipToNWords,
  findSentenceOffsets,
  ANNOTATION_TYPES,
  TYPE_LABELS,
  TYPE_COLORS,
};
