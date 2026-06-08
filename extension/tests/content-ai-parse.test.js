/**
 * content.js AI 渲染测试
 *
 * 覆盖：
 * - renderMarkdownToHtml 全部语法（标题、表格、代码块、粗体、行内代码、列表、引用、hr、段落）
 * - enhanceAnkiCodeBlocks Anki 检测 + 复制按钮
 * - 完整 AI 响应端到端渲染
 *
 * @jest-environment jsdom
 */

import fs from 'fs';
import path from 'path';
import { jest } from '@jest/globals';

// 读取 content.js 源码
const contentJsSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'content.js'),
  'utf-8'
);

/**
 * 模拟 chrome 全局对象（content.js 启动时会引用）
 */
function mockChrome() {
  global.chrome = {
    storage: {
      local: {
        get: jest.fn((keys, cb) => cb?.({ annotations: {} })),
        set: jest.fn((items, cb) => cb?.()),
      },
      sync: {
        get: jest.fn((keys, cb) => cb?.({})),
        set: jest.fn((items, cb) => cb?.()),
      },
    },
    runtime: {
      onMessage: {
        addListener: jest.fn(),
      },
      sendMessage: jest.fn((msg, cb) => cb?.()),
    },
  };
}

function loadContentJs() {
  // 导出需要测试的内部函数到 window.__ELT_TEST__
  const exportCode = `
    window.__ELT_TEST__ = {
      escapeHtml,
      renderMarkdownToHtml,
      enhanceAnkiCodeBlocks,
      importAnkiCards,
    };
  `;
  eval(contentJsSrc + exportCode);
}

beforeEach(() => {
  document.body.innerHTML = '';
  mockChrome();
  loadContentJs();
});

afterEach(() => {
  delete global.chrome;
  delete window.__ELT_TEST__;
  jest.restoreAllMocks();
});

// ================================================================
// 测试辅助函数
// ================================================================

/** 去除 HTML 中的空白褶皱，方便字符串匹配 */
function compact(str) {
  return str.replace(/>\s+</g, '><').trim();
}

// ================================================================
// 测试 1: renderMarkdownToHtml
// ================================================================

describe('renderMarkdownToHtml — 完整 markdown 渲染', () => {
  test('空输入返回空字符串', () => {
    expect(window.__ELT_TEST__.renderMarkdownToHtml('')).toBe('');
    expect(window.__ELT_TEST__.renderMarkdownToHtml(null)).toBe('');
  });

  test('标题 # ## ### 渲染为 h1 h2 h3', () => {
    const input = '# Title 1\n\n## Title 2\n\n### Title 3';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<h1>Title 1</h1>');
    expect(html).toContain('<h2>Title 2</h2>');
    expect(html).toContain('<h3>Title 3</h3>');
  });

  test('表格 | ... | 渲染为 table.ai-chunk-table', () => {
    const input = '| 词汇 | 语块 |\n|---|---|\n| hello | hello world |';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<table class="ai-chunk-table">');
    expect(html).toContain('<th>词汇</th>');
    expect(html).toContain('<th>语块</th>');
    expect(html).toContain('<td>hello</td>');
    expect(html).toContain('<td>hello world</td>');
  });

  test('代码块 ``` 渲染为 pre > code', () => {
    const input = '```\nhello\nworld\n```';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<pre><code>');
    expect(html).toContain('hello\nworld');
  });

  test('未闭合代码块仍然渲染', () => {
    const input = '```\nunclosed content';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<pre><code>');
    expect(html).toContain('unclosed content');
  });

  test('粗体 ** 渲染为 strong', () => {
    const input = '这是一个 **重要** 的词汇。';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<strong>重要</strong>');
  });

  test('行内代码 ` 渲染为 code', () => {
    const input = '使用 `console.log()` 调试。';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<code>console.log()</code>');
  });

  test('无序列表 */- 渲染为 ul > li', () => {
    const input = '* item 1\n* item 2\n- item 3';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>item 1</li>');
    expect(html).toContain('<li>item 2</li>');
    expect(html).toContain('<li>item 3</li>');
  });

  test('引用 > 渲染为 blockquote', () => {
    const input = '> This is a quote';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<blockquote>This is a quote</blockquote>');
  });

  test('水平分隔线 --- 渲染为 hr', () => {
    const input = 'before\n\n---\n\nafter';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<hr>');
  });

  test('段落自动用 <p> 包裹，换行用 <br>', () => {
    const input = '第一行\n第二行\n\n新段落。';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<p>');
    expect(html).toContain('<br>');
    expect(html).toContain('新段落');
  });

  test('HTML 特殊字符被转义', () => {
    const input = '<script>alert("xss")</script>';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('Step 风格标题（兼容旧格式 # 和 ##）', () => {
    const input = '# Step 1\n\n## Step 2\n\nText here\n\n## Step 3 — Anki\n\n```\ncard\tdata\n```';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(input);
    expect(html).toContain('<h1>Step 1</h1>');
    expect(html).toContain('<h2>Step 2</h2>');
    expect(html).toContain('<h2>Step 3 — Anki</h2>');
    expect(html).toContain('<pre><code>');
    expect(html).toContain('card\tdata');
  });
});

// ================================================================
// 测试 2: enhanceAnkiCodeBlocks
// ================================================================

describe('enhanceAnkiCodeBlocks — Anki 代码块增强', () => {
  test('含 tab 的代码块被包裹为 ai-anki-block 并添加复制和导入按钮', () => {
    const input = '<pre><code>hello\tworld\nfoo\tbar</code></pre>';
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(input);
    expect(html).toContain('ai-anki-block');
    expect(html).toContain('ai-anki-copy-btn');
    expect(html).toContain('anki-import-selected-btn');
    expect(html).toContain('ai-anki-actions');
    expect(html).toContain('anki.txt');
    expect(html).toContain('复制');
    expect(html).toContain('导入选中');
    // 内容保留
    expect(html).toContain('hello\tworld');
  });

  test('不含 tab 的代码块保持原样', () => {
    const input = '<pre><code>console.log("hello");</code></pre>';
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(input);
    // 不应被包裹为 ai-anki-block
    expect(html).not.toContain('ai-anki-block');
    // 正常的 pre code 结构保留
    expect(html).toContain('<pre><code>');
  });

  test('混合内容：仅含 tab 的代码块被增强', () => {
    const input = '<p>some text</p><pre><code>anki\tdata</code></pre><pre><code>plain code</code></pre>';
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(input);
    expect(html).toContain('ai-anki-block');
    // 第二个 pre 不应受影响（是 <pre> 被移入 anki-block，所以这里看结构不同）
    expect(html.match(/ai-anki-block/g).length).toBe(1);
  });

  test('空输入返回空字符串', () => {
    expect(window.__ELT_TEST__.enhanceAnkiCodeBlocks('')).toBe('');
    expect(window.__ELT_TEST__.enhanceAnkiCodeBlocks(null)).toBe('');
  });

  test('无代码块时返回原始 HTML', () => {
    const input = '<p>just text</p>';
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(input);
    expect(html).toBe(input);
  });
});

// ================================================================
// 测试 3: 完整 AI 响应端到端渲染
// ================================================================

describe('完整 AI 响应渲染', () => {
  /** 生成完整的 mock AI 响应 */
  function mockAiResponse() {
    return '## Step 1 — Chunk Extraction\n'
      + '\n'
      + '| 词汇 | 语块 |\n'
      + '|------|------|\n'
      + '| stakeholder | key stakeholder |\n'
      + '| mitigate | mitigate the impact |\n'
      + '\n'
      + '## Step 2 — Explanation\n'
      + '\n'
      + '### stakeholder\n'
      + '\n'
      + '🇨🇳 中文：利益相关者\n'
      + '\n'
      + '### mitigate\n'
      + '\n'
      + '🇨🇳 中文：减轻、缓解\n'
      + '\n'
      + '## Step 3 — Anki Generation (Batch)\n'
      + '\n'
      + 'All eligible chunks for Anki cards:\n'
      + '\n'
      + '# Anki Import\n'
      + '\n'
      + '```\n'
      + 'stakeholder\t🇬🇧 A person who is involved or affected by a project\n'
      + 'mitigate the impact\t🇬🇧 To make something less harmful or serious\n'
      + '```';
  }

  test('完整流程产生标题、表格、解释和 Anki 区块', () => {
    const analysis = mockAiResponse();
    const markdownHtml = window.__ELT_TEST__.renderMarkdownToHtml(analysis);
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(markdownHtml);

    // 标题
    expect(html).toContain('<h2>Step 1 — Chunk Extraction</h2>');
    expect(html).toContain('<h3>stakeholder</h3>');
    expect(html).toContain('<h1>Anki Import</h1>');

    // 表格
    expect(html).toContain('<table class="ai-chunk-table">');
    expect(html).toContain('<th>词汇</th>');
    expect(html).toContain('<td>stakeholder</td>');

    // 解释内容
    expect(html).toContain('利益相关者');

    // Anki 区块被增强
    expect(html).toContain('ai-anki-block');
    expect(html).toContain('anki.txt');
    expect(html).toContain('ai-anki-copy-btn');
    expect(html).toContain('anki-import-selected-btn');
    expect(html).toContain('导入选中');
    // 代码内容保留
    expect(html).toContain('stakeholder\t');
    expect(html).toContain('mitigate the impact');

    // 确保不带原始 ``` 标记
    expect(html).not.toContain('```');
  });

  test('兼容 # 单井号格式', () => {
    const analysis = '# Step 1\n\n**hello** → greeting\n\n# Step 2\n\nHello is a greeting.\n\n# Anki Import\n\n```\nhello\tdefinition\n```';
    const markdownHtml = window.__ELT_TEST__.renderMarkdownToHtml(analysis);
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(markdownHtml);

    expect(html).toContain('<h1>Step 1</h1>');
    expect(html).toContain('<h1>Step 2</h1>');
    expect(html).toContain('<strong>hello</strong>');
    expect(html).toContain('ai-anki-block');
  });

  test('无 Anki 内容时不生成 anki-block', () => {
    const analysis = '# Only Explanation\n\nJust some text with **bold**.';
    const markdownHtml = window.__ELT_TEST__.renderMarkdownToHtml(analysis);
    const html = window.__ELT_TEST__.enhanceAnkiCodeBlocks(markdownHtml);

    expect(html).not.toContain('ai-anki-block');
    expect(html).toContain('<h1>Only Explanation</h1>');
    expect(html).toContain('<strong>bold</strong>');
  });

  test('纯文本输入生成段落', () => {
    const analysis = 'Plain text without any markdown.';
    const html = window.__ELT_TEST__.renderMarkdownToHtml(analysis);
    expect(html).toContain('<p>');
    expect(html).toContain('Plain text without any markdown.');
  });
});

// ================================================================
// 测试 4: importAnkiCards
// ================================================================

describe('importAnkiCards — Anki 导入功能', () => {
  /** 创建 mock .ai-anki-block DOM 结构 */
  function createMockAnkiBlock(tsvContent) {
    const block = document.createElement('div');
    block.className = 'ai-anki-block';
    const pre = document.createElement('pre');
    pre.textContent = tsvContent;
    block.appendChild(pre);
    return block;
  }

  /** 创建 mock 按钮 */
  function createMockBtn() {
    const btn = document.createElement('button');
    btn.className = 'ai-anki-import-btn';
    btn.textContent = '导入牌组';
    return btn;
  }

  /** mock chrome.runtime.sendMessage 返回指定结果 */
  function mockSendMessage(result) {
    global.chrome.runtime.sendMessage = jest.fn(() => Promise.resolve(result));
  }

  beforeEach(() => {
    // 默认 mock chrome.storage 返回 Anki 配置
    global.chrome.storage.sync.get = jest.fn((keys, cb) => {
      const items = { ankiUrl: 'http://localhost:8765', defaultDeck: 'English::Reading' };
      if (typeof keys === 'function') {
        cb = keys;
        cb(items);
      } else if (cb) {
        cb(items);
      } else {
        return Promise.resolve(items);
      }
    });
    // 默认 mock sendMessage 返回空结果
    global.chrome.runtime.sendMessage = jest.fn(() => Promise.resolve({}));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('成功导入：TSV 数据被正确解析并调用 addNotes', async () => {
    mockSendMessage({ result: [1234567890, 1234567891], error: null });
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld\nfoo\tbar');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    // 验证 chrome.runtime.sendMessage 被调用
    expect(global.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    const callArg = global.chrome.runtime.sendMessage.mock.calls[0][0];
    expect(callArg.action).toBe('ankiRequest');
    expect(callArg.ankiUrl).toBe('http://localhost:8765');

    // 验证 request body
    expect(callArg.body.action).toBe('addNotes');
    expect(callArg.body.version).toBe(6);
    expect(callArg.body.params.notes).toHaveLength(2);
    expect(callArg.body.params.notes[0]).toEqual({
      deckName: 'English::Reading',
      modelName: 'Basic',
      fields: { Front: 'hello', Back: 'world' },
      tags: ['english-learning-tools'],
    });
    expect(callArg.body.params.notes[1]).toEqual({
      deckName: 'English::Reading',
      modelName: 'Basic',
      fields: { Front: 'foo', Back: 'bar' },
      tags: ['english-learning-tools'],
    });

    // 验证按钮状态
    expect(btn.textContent).toContain('✓ 已导入 2/2');
    expect(btn.className).toContain('success');
  });

  test('部分成功：AnkiConnect 返回 null 的项不计入', async () => {
    mockSendMessage({ result: [1234567890, null], error: null });
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld\nfoo\tbar');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(btn.textContent).toContain('✓ 已导入 1/2');
    expect(btn.className).toContain('success');
  });

  test('AnkiConnect 返回 error 时显示错误', async () => {
    mockSendMessage({ result: null, error: 'deck not found' });
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(btn.textContent).toContain('deck not found');
    expect(btn.className).toContain('failed');
  });

  test('background 转发失败时显示连接失败', async () => {
    global.chrome.runtime.sendMessage = jest.fn(() =>
      Promise.reject(new Error('Could not establish connection'))
    );
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(btn.textContent).toContain('连接失败');
    expect(btn.className).toContain('failed');
  });

  test('AnkiConnect 返回 error 消息时显示具体错误', async () => {
    mockSendMessage({ error: 'deck not found' });
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(btn.textContent).toContain('deck not found');
    expect(btn.className).toContain('failed');
  });

  test('空 TSV 内容不发起请求', async () => {
    const btn = createMockBtn();
    const block = createMockAnkiBlock('');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });

  test('不包含 tab 的行被跳过', async () => {
    mockSendMessage({ result: [], error: null });
    const btn = createMockBtn();
    const block = createMockAnkiBlock('notsv\nhello\tworld');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(global.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    const callArg = global.chrome.runtime.sendMessage.mock.calls[0][0];
    expect(callArg.body.params.notes).toHaveLength(1);
    expect(callArg.body.params.notes[0].fields.Front).toBe('hello');
  });

  test('无 defaultDeck 时弹 prompt 要求输入', async () => {
    global.chrome.storage.sync.get = jest.fn((keys, cb) => {
      const items = { ankiUrl: 'http://localhost:8765', defaultDeck: '' };
      if (typeof keys === 'function') {
        cb = keys;
        cb(items);
      } else if (cb) {
        cb(items);
      } else {
        return Promise.resolve(items);
      }
    });
    mockSendMessage({ result: [1234567890], error: null });

    global.prompt = jest.fn(() => 'MyCustomDeck');
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(global.prompt).toHaveBeenCalled();
    const callArg = global.chrome.runtime.sendMessage.mock.calls[0][0];
    expect(callArg.body.params.notes[0].deckName).toBe('MyCustomDeck');

    delete global.prompt;
  });

  test('prompt 被取消时不发起请求', async () => {
    global.chrome.storage.sync.get = jest.fn((keys, cb) => {
      const items = { ankiUrl: 'http://localhost:8765', defaultDeck: '' };
      if (typeof keys === 'function') {
        cb = keys;
        cb(items);
      } else if (cb) {
        cb(items);
      } else {
        return Promise.resolve(items);
      }
    });
    global.prompt = jest.fn(() => null);
    const btn = createMockBtn();
    const block = createMockAnkiBlock('hello\tworld');

    await window.__ELT_TEST__.importAnkiCards(btn, block);

    expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    delete global.prompt;
  });
});
