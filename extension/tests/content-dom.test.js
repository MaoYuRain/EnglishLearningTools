/**
 * content-dom.js DOM 工具函数测试
 *
 * @jest-environment jsdom
 */

import {
  expandRangeToWords,
  expandRangeToSentence,
  clipRangeToFirstWord,
  clipRangeToWordCount,
  clipRangeToPrefix,
  isInsideAnnotation,
  highlightRange,
  inferType,
} from '../lib/content-dom.js';

// ==================== 测试环境辅助函数 ====================

/**
 * 在 document.body 中创建一个包含文本的容器 <div>，返回 textNode
 * @param {string} text
 * @returns {{ container: HTMLElement, textNode: Text }}
 */
function createTextEnv(text) {
  const container = document.createElement('div');
  container.textContent = text;
  document.body.appendChild(container);
  return { container, textNode: container.firstChild };
}

/**
 * 创建一个选中给定文本的 Range
 * @param {Text} textNode
 * @param {number} start
 * @param {number} end
 * @returns {Range}
 */
function makeRange(textNode, start, end) {
  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, end);
  return range;
}

afterEach(() => {
  document.body.innerHTML = '';
});

// ==================== 1.1-1.3 expandRangeToWords ====================

describe('expandRangeToWords()', () => {
  test('单个单词选中扩展到完整词边界', () => {
    // "The quick brown fox" 中选中 "qui" → 应扩展为 "quick"
    const { textNode } = createTextEnv('The quick brown fox');
    const range = makeRange(textNode, 4, 7);

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('选中单字符仍扩展到完整单词', () => {
    const { textNode } = createTextEnv('The quick brown fox');
    const range = makeRange(textNode, 4, 5); // 'q'

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('多词选中各自扩展到词边界', () => {
    // "The quick brown fox" 中选中 "uick br" → 应扩展为 "quick brown"
    const { textNode } = createTextEnv('The quick brown fox');
    const range = makeRange(textNode, 5, 12);

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick brown');
  });

  test('选区带前导空白时跳过', () => {
    // 选中 " quick" (包含前导空格) → 应扩展为 "quick"
    const { textNode } = createTextEnv('The quick brown fox');
    const range = makeRange(textNode, 3, 9); // " quick" → "quick"

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('选区带后缀空白时跳过', () => {
    const { textNode } = createTextEnv('The quick brown fox');
    const range = makeRange(textNode, 4, 10); // "quick " → "quick"

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('选区前导非单词字符（标点）时跳过', () => {
    // 构造文本 "test .quick test" 选中 ".quick" → 应跳过 '.' 得到 "quick"
    const { textNode } = createTextEnv('test . quick test');
    const range = makeRange(textNode, 6, 13); // ". quick" 跳过.和空格 → "quick"

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('选区后缀非单词字符（标点）时跳过', () => {
    // "test quick, test"
    const { textNode } = createTextEnv('test quick, test');
    const range = makeRange(textNode, 5, 11); // "quick," → "quick"

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('选区覆盖完整单词保持不变', () => {
    const { textNode } = createTextEnv('The quick brown fox');
    const range = makeRange(textNode, 4, 9); // "quick"

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('quick');
  });

  test('跨单词选区从头扩展', () => {
    // "hello-world test" 中选中 "-world" → 应扩展为 "hello-world"（复合词）
    const { textNode } = createTextEnv('hello-world test');
    const range = makeRange(textNode, 5, 10); // "-worl"

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('hello-world');
  });

  test('全文选中不越界', () => {
    const { textNode } = createTextEnv('Hello');
    const range = makeRange(textNode, 0, 5);

    const result = expandRangeToWords(range);
    expect(result.toString()).toBe('Hello');
  });
});

// ==================== 1.4-1.6 expandRangeToSentence ====================

describe('expandRangeToSentence()', () => {
  test('同 TextNode 内扩展到完整句子（含句号）', () => {
    // "Hello world. This is a test. How are you?"
    // 选中 "is a" → 应扩展为 "This is a test."
    const { textNode } = createTextEnv('Hello world. This is a test. How are you?');
    const range = makeRange(textNode, 18, 22); // "is a"

    const result = expandRangeToSentence(range);
    const text = result.toString();
    expect(text).toBe('This is a test.');
    expect(text).toMatch(/\.$/);
  });

  test('无句首标点时回退到文本开头', () => {
    // 选中第一句的部分内容，向前找不到句首标点 → 从 0 开始
    const { textNode } = createTextEnv('Hello world. This is a test.');
    const range = makeRange(textNode, 0, 5); // "Hello"

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe('Hello world.');
  });

  test('最后一句扩展到末尾', () => {
    const { textNode } = createTextEnv('Hello world. How are you?');
    const range = makeRange(textNode, 18, 21); // "you"

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe('How are you?');
  });

  test('句子包含感叹号', () => {
    const { textNode } = createTextEnv('Wait! I am coming.');
    const range = makeRange(textNode, 7, 9); // "am"

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe('I am coming.');
  });

  test('句子包含问号', () => {
    const { textNode } = createTextEnv('Hi there. What is your name? Nice to meet you.');
    const range = makeRange(textNode, 15, 19); // "What"

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe('What is your name?');
  });

  test('start/end 不同 TextNode 时返回原 Range', () => {
    // 构造两个相邻 textNode，range 跨节点时不应扩展
    const container = document.createElement('div');
    container.appendChild(document.createTextNode('Hello world. '));
    container.appendChild(document.createTextNode('This is a test.'));
    document.body.appendChild(container);

    const range = document.createRange();
    range.setStart(container.firstChild, 5);   // "world. " 中间的某个位置
    range.setEnd(container.lastChild, 4);      // "This"

    const result = expandRangeToSentence(range);
    // 跨节点时不做句子扩展，直接返回 clone
    expect(result.toString()).toBe(range.toString());
  });

  test('startContainer 非 TEXT_NODE 时返回原 Range', () => {
    // 选中元素节点（非文本节点）时不应扩展
    const container = document.createElement('div');
    container.textContent = 'Hello world';
    document.body.appendChild(container);

    // 选整个元素内容
    const range = document.createRange();
    range.selectNodeContents(container);

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe('Hello world');
  });

  test('句子扩展后去掉末尾空白', () => {
    const { textNode } = createTextEnv('Hello world.   ');
    const range = makeRange(textNode, 0, 5);

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe('Hello world.');
  });
});

// ==================== 1.7 clipRangeToFirstWord ====================

describe('clipRangeToFirstWord()', () => {
  test('多词选区裁剪到第一个单词', () => {
    const { textNode } = createTextEnv('hello world foo');
    const range = makeRange(textNode, 0, 15); // "hello world foo"

    const result = clipRangeToFirstWord(range);
    expect(result.toString()).toBe('hello');
  });

  test('已为单个单词保持不变', () => {
    const { textNode } = createTextEnv('hello');
    const range = makeRange(textNode, 0, 5);

    const result = clipRangeToFirstWord(range);
    expect(result.toString()).toBe('hello');
  });

  test('复合词作为整体保留', () => {
    const { textNode } = createTextEnv('well-known test');
    const range = makeRange(textNode, 0, 14);

    const result = clipRangeToFirstWord(range);
    expect(result.toString()).toBe('well-known');
  });

  test('多词选区选到词中位置仍裁剪到第一个完整词', () => {
    const { textNode } = createTextEnv('hello world');
    // 选中 "hello worl"（第二个词不完整）
    const range = makeRange(textNode, 0, 10);

    const result = clipRangeToFirstWord(range);
    expect(result.toString()).toBe('hello');
  });
});

// ==================== 1.8 clipRangeToWordCount ====================

describe('clipRangeToWordCount()', () => {
  test('裁剪到 N 个单词', () => {
    const { textNode } = createTextEnv('a b c d e');
    const range = makeRange(textNode, 0, 9); // "a b c d e"

    const result = clipRangeToWordCount(range, 3);
    expect(result.toString()).toBe('a b c');
  });

  test('遇逗号停止', () => {
    const { textNode } = createTextEnv('hello, world foo');
    const range = makeRange(textNode, 0, 16); // "hello, world foo" = 16 chars

    const result = clipRangeToWordCount(range, 3);
    expect(result.toString()).toBe('hello');
  });

  test('遇句号停止', () => {
    const { textNode } = createTextEnv('hello.world foo');
    const range = makeRange(textNode, 0, 15); // "hello.world foo" = 15 chars

    const result = clipRangeToWordCount(range, 3);
    expect(result.toString()).toBe('hello');
  });

  test('n 大于实际词数时返回全部', () => {
    const { textNode } = createTextEnv('hello world');
    const range = makeRange(textNode, 0, 11);

    const result = clipRangeToWordCount(range, 10);
    expect(result.toString()).toBe('hello world');
  });

  test('复合词算 1 个', () => {
    const { textNode } = createTextEnv('well-known world foo');
    const range = makeRange(textNode, 0, 20); // "well-known world foo" = 20 chars

    const result = clipRangeToWordCount(range, 1);
    expect(result.toString()).toBe('well-known');
  });
});

// ==================== 1.9 clipRangeToPrefix ====================

describe('clipRangeToPrefix()', () => {
  test('按文本前缀裁剪', () => {
    const { textNode } = createTextEnv('hello world');
    const range = makeRange(textNode, 0, 11); // "hello world"

    const result = clipRangeToPrefix(range, 'hello');
    expect(result.toString()).toBe('hello');
  });

  test('前缀与原文相同时保持不变', () => {
    const { textNode } = createTextEnv('hello');
    const range = makeRange(textNode, 0, 5);

    const result = clipRangeToPrefix(range, 'hello');
    expect(result.toString()).toBe('hello');
  });

  test('空 prefix 返回原 range', () => {
    const { textNode } = createTextEnv('hello world');
    const range = makeRange(textNode, 0, 5);

    const result = clipRangeToPrefix(range, '');
    expect(result.toString()).toBe('hello');
  });

  test('前缀跨越兄弟 textNode', () => {
    const container = document.createElement('div');
    container.appendChild(document.createTextNode('Hello '));
    container.appendChild(document.createTextNode('World'));
    document.body.appendChild(container);

    const range = document.createRange();
    range.setStart(container.firstChild, 0);
    range.setEnd(container.lastChild, 5);

    const result = clipRangeToPrefix(range, 'Hello World');
    expect(result.toString()).toBe('Hello World');
  });
});

// ==================== 1.10-1.11 isInsideAnnotation ====================

describe('isInsideAnnotation()', () => {
  function makeAnnotationSpan(text, type, id) {
    const span = document.createElement('span');
    span.className = `ann-${type}`;
    span.dataset.annId = id;
    span.textContent = text;
    return span;
  }

  test('选区在已有标注内返回 true', () => {
    const bodyText = document.createTextNode('This is a normal text. ');
    const annSpan = makeAnnotationSpan('annotated', 'word', 'ann-1');
    document.body.appendChild(bodyText);
    document.body.appendChild(annSpan);

    // 在标注 span 内部创建选区
    const range = document.createRange();
    range.setStart(annSpan.firstChild, 0);
    range.setEnd(annSpan.firstChild, 4);

    expect(isInsideAnnotation(range)).toBe(true);
  });

  test('选区不在标注内返回 false', () => {
    const bodyText = document.createTextNode('This is a normal text.');
    document.body.appendChild(bodyText);

    const range = document.createRange();
    range.setStart(bodyText, 0);
    range.setEnd(bodyText, 4);

    expect(isInsideAnnotation(range)).toBe(false);
  });

  test('选区范围 start 在标注内、end 在标注外 → true', () => {
    const annSpan = makeAnnotationSpan('hi', 'word', 'ann-1');
    const normalText = document.createTextNode(' there');
    document.body.appendChild(annSpan);
    document.body.appendChild(normalText);

    const range = document.createRange();
    range.setStart(annSpan.firstChild, 0);
    range.setEnd(normalText, 3);

    expect(isInsideAnnotation(range)).toBe(true);
  });

  test('选区在 body 层级无标注 → false', () => {
    const p = document.createElement('p');
    p.textContent = 'paragraph text';
    document.body.appendChild(p);

    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, 5);

    expect(isInsideAnnotation(range)).toBe(false);
  });
});

// ==================== 1.12-1.13 highlightRange ====================

describe('highlightRange()', () => {
  test('成功时返回 true，DOM 正确包裹', () => {
    const { textNode, container } = createTextEnv('hello world');

    const range = makeRange(textNode, 0, 5);
    const result = highlightRange(range, 'ann-1', 'word');

    expect(result).toBe(true);
    // DOM 中应出现 span 元素包裹 "hello"
    const annSpan = container.querySelector('.ann-word');
    expect(annSpan).not.toBeNull();
    expect(annSpan.dataset.annId).toBe('ann-1');
    expect(annSpan.textContent).toBe('hello');
    expect(annSpan.title).toBe('[word] hello');
  });

  test('phrase 类型正确设置 class', () => {
    const { textNode, container } = createTextEnv('hello world');
    const range = makeRange(textNode, 0, 11);

    highlightRange(range, 'ann-2', 'phrase');
    const annSpan = container.querySelector('.ann-phrase');
    expect(annSpan).not.toBeNull();
    expect(annSpan.dataset.annId).toBe('ann-2');
  });

  test('sentence 类型正确设置 class', () => {
    const { textNode, container } = createTextEnv('Hello world.');
    const range = makeRange(textNode, 0, 12);

    highlightRange(range, 'ann-3', 'sentence');
    const annSpan = container.querySelector('.ann-sentence');
    expect(annSpan).not.toBeNull();
    expect(annSpan.textContent).toBe('Hello world.');
  });

  test('跨多 TextNode 选区成功包裹（extractContents 兼容）', () => {
    const container = document.createElement('div');
    const span1 = document.createElement('span');
    span1.textContent = 'Hello ';
    const span2 = document.createElement('span');
    span2.textContent = 'World';
    container.appendChild(span1);
    container.appendChild(span2);
    document.body.appendChild(container);

    const range = document.createRange();
    range.setStart(span1.firstChild, 0);
    range.setEnd(span2.firstChild, 5);

    const result = highlightRange(range, 'ann-1', 'word');
    expect(result).toBe(true);

    // 内容被包裹到 span 中
    const annSpan = container.querySelector('.ann-word');
    expect(annSpan).not.toBeNull();
    expect(annSpan.textContent).toBe('Hello World');
  });
});

// ==================== 1.14 inferType 一致性验证 ====================

describe('inferType() — content.js 版本逻辑', () => {
  test('单个英文单词 → word', () => {
    expect(inferType('hello')).toBe('word');
    expect(inferType('apple')).toBe('word');
    expect(inferType('I')).toBe('word');
  });

  test('带连字符复合词 → word', () => {
    expect(inferType('well-known')).toBe('word');
    expect(inferType("don't")).toBe('word');
  });

  test('多个单词无句号 → phrase', () => {
    expect(inferType('hello world')).toBe('phrase');
    expect(inferType('how are you')).toBe('phrase');
  });

  test('6+ 词 → sentence（即使无句末标点）', () => {
    expect(inferType('a b c d e f')).toBe('sentence');
    expect(inferType('the quick brown fox jumps over')).toBe('sentence');
  });

  test('3-5 词且末尾标点 → sentence', () => {
    expect(inferType('I love you.')).toBe('sentence');       // 3 words + .
    expect(inferType('This is a test.')).toBe('sentence');    // 4 words + .
    expect(inferType('How are you?')).toBe('sentence');       // 3 words + ?
    expect(inferType('Nice to meet you!')).toBe('sentence');  // 4 words + !
    expect(inferType('Hello world!')).toBe('phrase');         // 2 words → < 3 词，判 phrase
  });

  test('3-5 词无句末标点 → phrase', () => {
    expect(inferType('I love you')).toBe('phrase');
    expect(inferType('This is a test')).toBe('phrase');
  });

  test('2 词 + 句号 → phrase（content.js 版本，需 >=3 词才判 sentence）', () => {
    expect(inferType('Hello there.')).toBe('phrase');
    expect(inferType('Yes sir.')).toBe('phrase');
  });

  test('非英文（中文）没有匹配单词 → word', () => {
    expect(inferType('你好')).toBe('word');
  });

  test('空字符串或空白 → word', () => {
    expect(inferType('')).toBe('word');
    expect(inferType('   ')).toBe('word');
  });
});
