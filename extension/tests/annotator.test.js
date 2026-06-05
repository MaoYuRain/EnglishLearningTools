/**
 * 第一轮：annotator.js 纯函数测试
 *
 * 覆盖:
 *   createAnnotation, inferType, rangesOverlap, hasOverlap,
 *   dedupeAnnotations, findSentenceContext
 */

import {
  createAnnotation,
  inferType,
  rangesOverlap,
  hasOverlap,
  dedupeAnnotations,
  findSentenceContext,
  isWordChar,
  isPunctBoundary,
  countWords,
  expandOffsets,
  clipToNWords,
  findSentenceOffsets,
  ANNOTATION_TYPES,
} from '../lib/annotator.js';

// ==================== createAnnotation ====================

describe('createAnnotation()', () => {
  test('返回对象包含所有必需字段', () => {
    const a = createAnnotation('hello', 'word', 10, 15);
    expect(a).toHaveProperty('id');
    expect(a).toHaveProperty('text', 'hello');
    expect(a).toHaveProperty('normalizedText', 'hello');
    expect(a).toHaveProperty('type', 'word');
    expect(a).toHaveProperty('note', '');
    expect(a).toHaveProperty('start', 10);
    expect(a).toHaveProperty('end', 15);
    expect(a).toHaveProperty('createdAt');
    expect(a).toHaveProperty('updatedAt');
  });

  test('normalizedText 小写化', () => {
    const a = createAnnotation('Hello World', 'phrase', 0, 11);
    expect(a.normalizedText).toBe('hello world');
  });

  test('text 自动 trim', () => {
    const a = createAnnotation('  spaced  ', 'word', 0, 10);
    expect(a.text).toBe('spaced');
    expect(a.normalizedText).toBe('spaced');
  });

  test('note 传入可选备注', () => {
    const a = createAnnotation('hello', 'word', 0, 5, 'my note');
    expect(a.note).toBe('my note');
  });

  test('连续创建 ID 不重复', () => {
    const a1 = createAnnotation('a', 'word', 0, 1);
    const a2 = createAnnotation('a', 'word', 0, 1);
    expect(a1.id).not.toBe(a2.id);
  });

  test('createdAt 和 updatedAt 是 ISO 字符串', () => {
    const a = createAnnotation('test', 'word', 0, 4);
    expect(() => new Date(a.createdAt)).not.toThrow();
    expect(() => new Date(a.updatedAt)).not.toThrow();
  });
});

// ==================== inferType ====================

describe('inferType()', () => {
  test('单个英文单词 → WORD', () => {
    expect(inferType('hello')).toBe(ANNOTATION_TYPES.WORD);
    expect(inferType('apple')).toBe(ANNOTATION_TYPES.WORD);
    expect(inferType('I')).toBe(ANNOTATION_TYPES.WORD);
  });

  test('带连字符或撇号的复合词 → WORD', () => {
    expect(inferType('well-known')).toBe(ANNOTATION_TYPES.WORD);
    expect(inferType("don't")).toBe(ANNOTATION_TYPES.WORD);
  });

  test('多个单词无句号 → PHRASE', () => {
    expect(inferType('hello world')).toBe(ANNOTATION_TYPES.PHRASE);
    expect(inferType('how are you')).toBe(ANNOTATION_TYPES.PHRASE);
  });

  test('多个单词且末尾句号，词数 >= 4 → SENTENCE', () => {
    expect(inferType('This is a test.')).toBe(ANNOTATION_TYPES.SENTENCE);       // 4 words + .
    expect(inferType('How are you today?')).toBe(ANNOTATION_TYPES.SENTENCE);     // 4 words + ?
    expect(inferType('I am waiting for it!')).toBe(ANNOTATION_TYPES.SENTENCE);   // 5 words + !
  });

  test('多个单词末尾句号但词数 < 4 → PHRASE', () => {
    expect(inferType('Hello there.')).toBe(ANNOTATION_TYPES.PHRASE);   // 2 words
    expect(inferType('No way.')).toBe(ANNOTATION_TYPES.PHRASE);        // 2 words
    expect(inferType('I see.')).toBe(ANNOTATION_TYPES.PHRASE);         // 2 words
  });

  test('非英文（中文）没有匹配单词 → WORD', () => {
    expect(inferType('你好')).toBe(ANNOTATION_TYPES.WORD);
  });

  test('空字符串或空白 → WORD', () => {
    expect(inferType('')).toBe(ANNOTATION_TYPES.WORD);
    expect(inferType('   ')).toBe(ANNOTATION_TYPES.WORD);
  });
});

// ==================== rangesOverlap ====================

describe('rangesOverlap()', () => {
  test('完全包含 → true', () => {
    expect(rangesOverlap(0, 10, 2, 8)).toBe(true);
    expect(rangesOverlap(2, 8, 0, 10)).toBe(true);
  });

  test('部分重叠 → true', () => {
    expect(rangesOverlap(0, 5, 3, 10)).toBe(true);
    expect(rangesOverlap(3, 10, 0, 5)).toBe(true);
  });

  test('端点触碰 → false（开区间）', () => {
    expect(rangesOverlap(0, 5, 5, 10)).toBe(false);
    expect(rangesOverlap(5, 10, 0, 5)).toBe(false);
  });

  test('不相交 → false', () => {
    expect(rangesOverlap(0, 5, 10, 15)).toBe(false);
    expect(rangesOverlap(10, 15, 0, 5)).toBe(false);
  });
});

// ==================== hasOverlap ====================

describe('hasOverlap()', () => {
  const annotations = [
    { id: 'a1', start: 0, end: 5 },
    { id: 'a2', start: 10, end: 20 },
    { id: 'a3', start: 25, end: 30 },
  ];

  test('检测重叠', () => {
    expect(hasOverlap(annotations, 3, 8)).toBe(true);
    expect(hasOverlap(annotations, 12, 15)).toBe(true);
  });

  test('检测不重叠', () => {
    expect(hasOverlap(annotations, 5, 10)).toBe(false);
    expect(hasOverlap(annotations, 20, 25)).toBe(false);
    expect(hasOverlap(annotations, 50, 60)).toBe(false);
  });

  test('边界触碰不算重叠', () => {
    expect(hasOverlap(annotations, 5, 10)).toBe(false);
    expect(hasOverlap(annotations, 20, 25)).toBe(false);
  });

  test('排除自身 ID', () => {
    const self = { id: 'a1', start: 0, end: 5 };
    expect(hasOverlap([self], 0, 5, 'a1')).toBe(false);
  });

  test('空数组 → false', () => {
    expect(hasOverlap([], 0, 5)).toBe(false);
  });
});

// ==================== dedupeAnnotations ====================

describe('dedupeAnnotations()', () => {
  test('同偏移同类型去重', () => {
    const items = [
      { start: 0, end: 5, type: 'word' },
      { start: 0, end: 5, type: 'word' },
    ];
    expect(dedupeAnnotations(items)).toHaveLength(1);
  });

  test('同偏移不同类型保留', () => {
    const items = [
      { start: 0, end: 5, type: 'word' },
      { start: 0, end: 5, type: 'phrase' },
    ];
    expect(dedupeAnnotations(items)).toHaveLength(2);
  });

  test('按 start 升序排列', () => {
    const items = [
      { start: 10, end: 15, type: 'word' },
      { start: 0, end: 5, type: 'word' },
      { start: 5, end: 10, type: 'word' },
    ];
    const sorted = dedupeAnnotations(items);
    expect(sorted.map((a) => a.start)).toEqual([0, 5, 10]);
  });

  test('空数组 → []', () => {
    expect(dedupeAnnotations([])).toEqual([]);
  });

  test('单个元素保持不变', () => {
    const items = [{ start: 0, end: 5, type: 'word', id: 'x' }];
    expect(dedupeAnnotations(items)).toEqual(items);
  });
});

// ==================== findSentenceContext ====================

describe('findSentenceContext()', () => {
  const text = 'Hello world. This is a test. How are you?';

  test('从标注位置向两侧找到句子边界', () => {
    const ctx = findSentenceContext(text, 13, 17); // "This"
    // 函数向左扩展到句子的起始（包括前导空格），向右包括句号
    expect(ctx.text).toBe('This is a test.');
    expect(ctx.sentenceStart).toBe(12); // 前一个 '.' 后的空格
    expect(ctx.sentenceEnd).toBe(28);
  });

  test('包含末尾标点', () => {
    const ctx = findSentenceContext(text, 0, 5); // "Hello"
    expect(ctx.text).toBe('Hello world.');
    expect(ctx.text).toMatch(/\.$/); // 包含句号
  });

  test('最后一句', () => {
    const ctx = findSentenceContext(text, 29, 32); // "How"
    expect(ctx.text).toBe('How are you?');
  });

  test('跨句标注返回从上一个句号到下一个句号的完整区间', () => {
    // 标注 "a test. How are" 跨越两个句子，函数向两侧扩展到句子边界
    const ctx = findSentenceContext(text, 20, 35);
    expect(ctx.text).toBe('This is a test. How are you?');
    expect(ctx.sentenceStart).toBe(12); // 前一个 '.' 后的空格
    expect(ctx.sentenceEnd).toBe(41);
  });

  test('以换行符分隔的句子', () => {
    const t = 'Line one\nLine two\nLine three';
    const ctx = findSentenceContext(t, 5, 8);
    expect(ctx.text).toBe('Line one');
  });

  test('边界 — start=0', () => {
    const ctx = findSentenceContext(text, 0, 5);
    expect(ctx.text).toBe('Hello world.');
    expect(ctx.sentenceStart).toBe(0);
  });

  test('边界 — end=全文末尾', () => {
    const ctx = findSentenceContext(text, 29, text.length);
    expect(ctx.text).toBe('How are you?');
    expect(ctx.sentenceEnd).toBe(text.length);
  });
});

// ==================== isWordChar ====================

describe('isWordChar()', () => {
  test('英文字母 → true', () => {
    expect(isWordChar('a')).toBe(true);
    expect(isWordChar('Z')).toBe(true);
  });

  test('数字 → true', () => {
    expect(isWordChar('5')).toBe(true);
    expect(isWordChar('0')).toBe(true);
  });

  test('连字符 → true', () => {
    expect(isWordChar('-')).toBe(true);
  });

  test('撇号 → true', () => {
    expect(isWordChar("'")).toBe(true);
  });

  test('空白 → false', () => {
    expect(isWordChar(' ')).toBe(false);
    expect(isWordChar('\n')).toBe(false);
    expect(isWordChar('\t')).toBe(false);
  });

  test('中文 → false', () => {
    expect(isWordChar('中')).toBe(false);
    expect(isWordChar('的')).toBe(false);
  });

  test('逗号句号等标点 → false', () => {
    expect(isWordChar('.')).toBe(false);
    expect(isWordChar(',')).toBe(false);
    expect(isWordChar(';')).toBe(false);
    expect(isWordChar('!')).toBe(false);
    expect(isWordChar('?')).toBe(false);
    expect(isWordChar(':')).toBe(false);
  });

  test('空字符串 → false', () => {
    expect(isWordChar('')).toBe(false);
  });
});

// ==================== isPunctBoundary ====================

describe('isPunctBoundary()', () => {
  test('逗号 → true', () => {
    expect(isPunctBoundary(',')).toBe(true);
  });

  test('句号 → true', () => {
    expect(isPunctBoundary('.')).toBe(true);
  });

  test('分号 → true', () => {
    expect(isPunctBoundary(';')).toBe(true);
  });

  test('冒号 → true', () => {
    expect(isPunctBoundary(':')).toBe(true);
  });

  test('问号感叹号 → true', () => {
    expect(isPunctBoundary('?')).toBe(true);
    expect(isPunctBoundary('!')).toBe(true);
  });

  test('括号 → true', () => {
    expect(isPunctBoundary('(')).toBe(true);
    expect(isPunctBoundary(')')).toBe(true);
    expect(isPunctBoundary('[')).toBe(true);
    expect(isPunctBoundary(']')).toBe(true);
    expect(isPunctBoundary('{')).toBe(true);
    expect(isPunctBoundary('}')).toBe(true);
  });

  test('连字符 → false', () => {
    expect(isPunctBoundary('-')).toBe(false);
  });

  test('撇号 → false', () => {
    expect(isPunctBoundary("'")).toBe(false);
  });

  test('英文字母 → false', () => {
    expect(isPunctBoundary('a')).toBe(false);
  });

  test('空白 → false', () => {
    expect(isPunctBoundary(' ')).toBe(false);
  });

  test('空字符串 → false', () => {
    expect(isPunctBoundary('')).toBe(false);
  });
});

// ==================== countWords ====================

describe('countWords()', () => {
  test('空字符串 → 0', () => {
    expect(countWords('')).toBe(0);
  });

  test('空白字符串 → 0', () => {
    expect(countWords('   ')).toBe(0);
  });

  test('单个单词 → 1', () => {
    expect(countWords('hello')).toBe(1);
    expect(countWords('world')).toBe(1);
  });

  test('复合词 → 1', () => {
    expect(countWords('well-known')).toBe(1);
    expect(countWords("don't")).toBe(1);
  });

  test('两个单词 → 2', () => {
    expect(countWords('hello world')).toBe(2);
  });

  test('多个单词 → N', () => {
    expect(countWords('the quick brown fox')).toBe(4);
    expect(countWords('a b c d e')).toBe(5);
  });

  test('带标点的文本 → 只计单词', () => {
    expect(countWords('hello, world!')).toBe(2);
    expect(countWords('this is a test.')).toBe(4);
  });

  test('非字符串输入 → 0', () => {
    expect(countWords(null)).toBe(0);
    expect(countWords(undefined)).toBe(0);
  });
});

// ==================== expandOffsets ====================

describe('expandOffsets()', () => {
  const text = 'The quick brown fox';

  test('部分单词扩展到完整', () => {
    // "qui" → "quick"
    const result = expandOffsets(text, 4, 7);
    expect(result).toEqual({ start: 4, end: 9 });
  });

  test('已完整单词保持不变', () => {
    // "quick" → "quick"
    const result = expandOffsets(text, 4, 9);
    expect(result).toEqual({ start: 4, end: 9 });
  });

  test('去掉前导空白', () => {
    const result = expandOffsets(text, 3, 7); // " quick" → "quick"
    expect(result).toEqual({ start: 4, end: 9 });
  });

  test('去掉后缀空白', () => {
    const result = expandOffsets(text, 4, 10); // "quick " → "quick"
    expect(result).toEqual({ start: 4, end: 9 });
  });

  test('去掉首尾标点', () => {
    // 假设文本 ". quick." 选 " quick" → "quick"
    const t = '. quick.';
    const result = expandOffsets(t, 1, 7); // " quick" → "quick"
    expect(result).toEqual({ start: 2, end: 7 });
  });

  test('多词选区各自扩展', () => {
    // "uick br" → "quick brown"
    const result = expandOffsets(text, 5, 12);
    expect(result).toEqual({ start: 4, end: 15 });
  });

  test('start=0 不越界', () => {
    const result = expandOffsets(text, 0, 3); // "The" → "The"
    expect(result).toEqual({ start: 0, end: 3 });
  });

  test('end=文本末尾 不越界', () => {
    const result = expandOffsets(text, 16, text.length); // "fox"
    expect(result).toEqual({ start: 16, end: 19 });
  });

  test('空选区返回相同偏移', () => {
    const result = expandOffsets(text, 5, 5);
    expect(result).toEqual({ start: 5, end: 5 });
  });

  test('无效范围返回相同偏移', () => {
    const result = expandOffsets(text, 10, 5);
    expect(result).toEqual({ start: 10, end: 5 });
  });
});

// ==================== clipToNWords ====================

describe('clipToNWords()', () => {
  test('取前 1 个词', () => {
    expect(clipToNWords('hello world foo', 1)).toBe('hello');
  });

  test('取前 3 个词', () => {
    expect(clipToNWords('a b c d e', 3)).toBe('a b c');
  });

  test('遇逗号停止', () => {
    expect(clipToNWords('hello, world foo', 3)).toBe('hello');
  });

  test('遇分号停止', () => {
    expect(clipToNWords('hello; world', 3)).toBe('hello');
  });

  test('n 大于词数返回全部', () => {
    expect(clipToNWords('hello world', 5)).toBe('hello world');
  });

  test('复合词算 1 个', () => {
    expect(clipToNWords('well-known world', 1)).toBe('well-known');
  });

  test('空字符串返回空', () => {
    expect(clipToNWords('', 2)).toBe('');
  });

  test('n < 1 返回空', () => {
    expect(clipToNWords('hello world', 0)).toBe('');
    expect(clipToNWords('hello world', -1)).toBe('');
  });

  test('撇号连接算 1 个', () => {
    expect(clipToNWords("don't stop", 1)).toBe("don't");
  });

  test('遇句号停止', () => {
    expect(clipToNWords('hello.world foo', 3)).toBe('hello');
  });
});

// ==================== findSentenceOffsets ====================

describe('findSentenceOffsets()', () => {
  const text = 'Hello world. This is a test. How are you?';

  test('从句中位置扩展到完整句子', () => {
    const result = findSentenceOffsets(text, 17, 21); // "is a"
    expect(result.start).toBe(13);
    expect(result.end).toBe(28);
    expect(text.slice(result.start, result.end)).toBe('This is a test.');
  });

  test('第一句从 0 开始', () => {
    const result = findSentenceOffsets(text, 0, 5); // "Hello"
    expect(result.start).toBe(0);
    expect(result.end).toBe(12);
    expect(text.slice(result.start, result.end)).toBe('Hello world.');
  });

  test('最后一句到末尾', () => {
    const result = findSentenceOffsets(text, 29, 32); // "How"
    expect(result.start).toBe(29);
    expect(result.end).toBe(41);
    expect(text.slice(result.start, result.end)).toBe('How are you?');
  });

  test('句首前一个非空白字符为标点', () => {
    const result = findSentenceOffsets(text, 17, 21); // "is a" 的前一个非空白字符是 '.'
    const sentence = text.slice(result.start, result.end);
    expect(sentence).toBe('This is a test.');
  });

  test('句末最后一个非空字符为标点', () => {
    const result = findSentenceOffsets(text, 0, 5); // "Hello"
    const sentence = text.slice(result.start, result.end);
    expect(sentence).toMatch(/[.!?]$/);
  });

  test('短文本（无句号）返回全文', () => {
    const t = 'Hello world';
    const result = findSentenceOffsets(t, 0, 5);
    expect(result.start).toBe(0);
    expect(result.end).toBe(11);
  });

  test('空选区返回相同偏移', () => {
    const result = findSentenceOffsets(text, 5, 5);
    expect(result).toEqual({ start: 5, end: 5 });
  });
});
