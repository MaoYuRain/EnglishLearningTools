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
  ANNOTATION_TYPES,
  TYPE_LABELS,
  TYPE_COLORS,
};
