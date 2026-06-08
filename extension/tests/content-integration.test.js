/**
 * content.js 集成测试
 *
 * @jest-environment jsdom
 */

import fs from 'fs';
import path from 'path';
import { jest } from '@jest/globals';

import {
  expandRangeToSentence,
  clipRangeToFirstWord,
  clipRangeToWordCount,
  clipRangeToPrefix,
  clipToNWords,
  highlightRange,
  isInsideAnnotation,
  countWords,
} from '../lib/content-dom.js';

// ===== Helper =====

/** 在 body 中创建带文本的容器 div */
function createTextEnv(text) {
  const container = document.createElement('div');
  container.textContent = text;
  document.body.appendChild(container);
  return { container, textNode: container.firstChild };
}

function makeRange(textNode, start, end) {
  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, end);
  return range;
}

/** 获取 body 的纯文本（jsdom 不支持 innerText，用 textContent） */
function pageText() {
  return document.body.textContent || '';
}

afterEach(() => {
  document.body.innerHTML = '';
  chrome.runtime._messageListeners = [];
  jest.restoreAllMocks();
});

// ==================== 4.1 doAnnotation — 完整标注流程 ====================

describe('doAnnotation — 完整标注流程', () => {
  /**
   * 模拟 content.js 的 doAnnotation — 使用 content-dom.js 的导出函数
   */
  function simulateDoAnnotation(type, range, text) {
    let finalRange = range.cloneRange();
    let finalText = text;
    let sentenceBackup = null;

    switch (type) {
      case 'word': {
        const wordCount = countWords(finalText);
        if (wordCount > 1) {
          finalRange = clipRangeToFirstWord(finalRange);
          finalText = finalRange.toString().trim();
        }
        break;
      }
      case 'phrase': {
        const wordCount = countWords(finalText);
        if (wordCount > 4) {
          finalRange = clipRangeToWordCount(finalRange, 4);
          finalText = finalRange.toString().trim();
        }
        const clipped = clipToNWords(finalText, 4);
        if (clipped !== finalText) {
          finalRange = clipRangeToPrefix(finalRange, clipped);
          finalText = clipped;
        }
        break;
      }
      case 'sentence': {
        sentenceBackup = finalRange.cloneRange();
        finalRange = expandRangeToSentence(finalRange);
        finalText = finalRange.toString().trim();
        if (!finalText || finalText === text.trim()) {
          finalRange = sentenceBackup;
          finalText = text.trim();
          sentenceBackup = null;
        }
        break;
      }
    }

    const rawText = pageText();
    const idx = rawText ? rawText.indexOf(finalText) : -1;
    const start = idx >= 0 ? idx : 0;
    const end = start + finalText.length;

    const annotation = {
      id: self.crypto.randomUUID(),
      text: finalText,
      normalizedText: finalText.toLowerCase(),
      type,
      note: '',
      start,
      end,
      url: 'http://example.com',
      title: 'Test Page',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const highlightOk = highlightRange(finalRange, annotation.id, type);
    if (!highlightOk && type === 'sentence' && sentenceBackup) {
      highlightRange(sentenceBackup, annotation.id, type);
    }

    chrome.runtime.sendMessage({ action: 'saveAnnotation', annotation }, () => {});

    return annotation;
  }

  beforeEach(() => {
    chrome.storage.local.reset();
    chrome.storage.sync.reset();
    chrome.storage.sync._data.annotationEnabled = true; // 标注模式开启
  });

  test('word 类型：多词裁剪到第一个词 + 高亮 + storage 写入', () => {
    const sendSpy = jest.spyOn(chrome.runtime, 'sendMessage');
    const { textNode, container } = createTextEnv('hello quick world foo');

    const range = makeRange(textNode, 6, 17); // "quick world"
    const annotation = simulateDoAnnotation('word', range, 'quick world');

    expect(annotation.text).toBe('quick');
    expect(annotation.type).toBe('word');

    const span = container.querySelector('.ann-word');
    expect(span).not.toBeNull();
    expect(span.textContent).toBe('quick');
    expect(span.dataset.annId).toBe(annotation.id);

    expect(sendSpy).toHaveBeenCalledWith(
      { action: 'saveAnnotation', annotation },
      expect.any(Function)
    );
  });

  test('word 类型：单个单词保持不变', () => {
    const { textNode, container } = createTextEnv('hello world');
    const range = makeRange(textNode, 0, 5);
    const annotation = simulateDoAnnotation('word', range, 'hello');

    expect(annotation.text).toBe('hello');
    expect(annotation.type).toBe('word');

    const span = container.querySelector('.ann-word');
    expect(span.textContent).toBe('hello');
  });

  test('phrase 类型：最多 4 词 + 高亮', () => {
    const { textNode, container } = createTextEnv('a b c d e f g');
    const range = makeRange(textNode, 0, 13); // 'a b c d e f g' = 13 chars
    const annotation = simulateDoAnnotation('phrase', range, 'a b c d e f g');

    expect(annotation.text).toBe('a b c d');
    expect(annotation.type).toBe('phrase');

    const span = container.querySelector('.ann-phrase');
    expect(span).not.toBeNull();
    expect(span.textContent).toBe('a b c d');
  });

  test('phrase 类型：遇标点停止', () => {
    const { textNode, container } = createTextEnv('a, b c d e');
    const range = makeRange(textNode, 0, 10); // 'a, b c d e' = 10 chars
    const annotation = simulateDoAnnotation('phrase', range, 'a, b c d e');

    expect(annotation.text).toBe('a');
    expect(annotation.type).toBe('phrase');

    const span = container.querySelector('.ann-phrase');
    expect(span.textContent).toBe('a');
  });

  test('sentence 类型：句子扩展 + 高亮', () => {
    const sendSpy = jest.spyOn(chrome.runtime, 'sendMessage');
    const { textNode, container } = createTextEnv('Hello world. This is a test. How are you?');

    const range = makeRange(textNode, 18, 22); // "is a"
    const annotation = simulateDoAnnotation('sentence', range, 'is a');

    expect(annotation.text).toBe('This is a test.');
    expect(annotation.type).toBe('sentence');

    const span = container.querySelector('.ann-sentence');
    expect(span).not.toBeNull();
    expect(span.textContent).toBe('This is a test.');

    expect(sendSpy).toHaveBeenCalled();
    expect(sendSpy.mock.calls[0][0].action).toBe('saveAnnotation');
  });

  test('标注包含所有必填字段', () => {
    const { textNode } = createTextEnv('hello');
    const range = makeRange(textNode, 0, 5);
    const annotation = simulateDoAnnotation('word', range, 'hello');

    expect(annotation).toMatchObject({
      id: expect.any(String),
      text: 'hello',
      normalizedText: 'hello',
      type: 'word',
      note: '',
      start: expect.any(Number),
      end: expect.any(Number),
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });
});

// ==================== 4.2 句子扩展回退机制 ====================

describe('doAnnotation — 句子扩展回退机制', () => {
  test('句子扩展有效时使用扩展后的 range', () => {
    const { textNode } = createTextEnv('Hello world. Nice day.');

    // 选中 "world"（不含句点）→ 扩展到前一个完整句子
    const range = makeRange(textNode, 6, 11); // "world"
    const expandedRange = expandRangeToSentence(range);

    const expandedText = expandedRange.toString().trim();
    expect(expandedText).toBe('Hello world.');
  });

  test('跨节点 range 句子扩展返回原 range', () => {
    const container = document.createElement('div');
    container.appendChild(document.createTextNode('Hello '));
    container.appendChild(document.createTextNode('world.'));
    document.body.appendChild(container);

    const range = document.createRange();
    range.setStart(container.firstChild, 0);
    range.setEnd(container.lastChild, 6);

    const result = expandRangeToSentence(range);
    expect(result.toString()).toBe(range.toString());
  });
});

// ==================== 4.3-4.5 双击事件测试 ====================

describe('双击 dblclick 事件', () => {
  let contentJsSrc;

  beforeAll(() => {
    contentJsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'content.js'),
      'utf-8'
    );
  });

  /**
   * 在 body 中创建一个包含文本的 div 并选中它
   */
  function createSelection(text) {
    const div = document.createElement('div');
    div.textContent = text;
    document.body.appendChild(div);

    const range = document.createRange();
    range.selectNodeContents(div.firstChild);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    return div;
  }

  /**
   * 安全 eval content.js 并返回 cleanup 函数
   */
  function loadContentJs() {
    // 清理之前注册的 chrome.runtime.onMessage 和 document 监听器
    // （在 afterEach 中处理）

    // content.js 的 init() 检查 readyState
    // 在 jsdom 中通常是 'complete'，所以 init() 会立即执行
    // 注册 mouseup 和鼠标事件处理
    eval(contentJsSrc);

    // 返回清理函数
    return () => {
      // 用空函数替换所有消息监听
    };
  }

  afterEach(() => {
    document.body.innerHTML = '';
    chrome.runtime._messageListeners = [];
    jest.restoreAllMocks();
    // 清除 window selection
    window.getSelection().removeAllRanges();
    // 清理 storage
    chrome.storage.local._data = {};
  });

  test('4.3 dblclick 非标注文本 → 不崩溃（jsdom 无真实选区）', () => {
    // 预设标注模式开启（按 URL 独立存储）
    chrome.storage.local._data['_enabled_http://localhost/'] = true;
    // 在 jsdom 环境中，dblclick 事件能触发且不崩溃即可
    createSelection('hello world');
    const sendSpy = jest.spyOn(chrome.runtime, 'sendMessage').mockImplementation(() => {});

    loadContentJs();

    // 在 div 上触发 dblclick（e.target.closest 需要是 Element）
    const div = document.querySelector('div');
    expect(() => {
      div.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }).not.toThrow();

    // 验证没有标注（因为 jsdom 下的 window.getSelection 可能不返回实际字符串）
    // 至少不崩溃
  });

  test('4.4 dblclick 已有标注 → 编辑气泡出现', () => {
    // 预设标注模式开启（按 URL 独立存储）
    chrome.storage.local._data['_enabled_http://localhost/'] = true;
    // 创建标注 span
    const span = document.createElement('span');
    span.className = 'ann-word';
    span.dataset.annId = 'test-ann-1';
    span.textContent = 'annotated';
    document.body.appendChild(span);

    loadContentJs();

    // 在 span 上触发 dblclick
    span.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    // 验证编辑气泡
    const changer = document.getElementById('__elt_type_changer');
    expect(changer).not.toBeNull();
    expect(changer.textContent).toContain('生词');
    expect(changer.textContent).toContain('词组');
    expect(changer.textContent).toContain('长难句');
    expect(changer.textContent).toContain('删除');
  });

  test('4.4 编辑气泡中切换类型按钮可点击', () => {
    // 预设标注模式开启（按 URL 独立存储）
    chrome.storage.local._data['_enabled_http://localhost/'] = true;
    const span = document.createElement('span');
    span.className = 'ann-word';
    span.dataset.annId = 'test-ann-2';
    span.textContent = 'editable';
    document.body.appendChild(span);

    loadContentJs();

    span.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    // 点击 "词组" 按钮
    const phraseBtn = document.querySelector('[data-type="phrase"]');
    expect(phraseBtn).not.toBeNull();
    phraseBtn.click();

    // 气泡关闭
    expect(document.getElementById('__elt_type_changer')).toBeNull();
    // span class 更新
    expect(span.classList.contains('ann-phrase')).toBe(true);
  });

  test('4.4 编辑气泡中删除按钮可点击', () => {
    // 预设标注模式开启（按 URL 独立存储）
    chrome.storage.local._data['_enabled_http://localhost/'] = true;
    const span = document.createElement('span');
    span.className = 'ann-word';
    span.dataset.annId = 'test-ann-3';
    span.textContent = 'deletable';
    document.body.appendChild(span);

    loadContentJs();

    span.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    // 点击删除按钮
    const delBtn = document.querySelector('#__elt_type_changer button:last-child');
    expect(delBtn).not.toBeNull();
    expect(delBtn.textContent).toBe('删除');

    delBtn.click();

    // 气泡关闭
    expect(document.getElementById('__elt_type_changer')).toBeNull();
    // span 从 DOM 中移除（被替换为纯文本节点）
    expect(document.body.contains(span)).toBe(false);
  });
});
