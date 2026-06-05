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
