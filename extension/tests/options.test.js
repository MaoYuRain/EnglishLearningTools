/**
 * options.js 测试 — 设置页面
 *
 * @jest-environment jsdom
 */

import fs from 'fs';
import path from 'path';
import { jest } from '@jest/globals';

const optionsSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'options/options.js'),
  'utf-8'
);

let domContentLoadedHandlers = [];

beforeEach(() => {
  const origAddEventListener = document.addEventListener.bind(document);
  jest.spyOn(document, 'addEventListener').mockImplementation((event, handler, ...rest) => {
    if (event === 'DOMContentLoaded') {
      domContentLoadedHandlers.push(handler);
    }
    return origAddEventListener(event, handler, ...rest);
  });
});

afterEach(() => {
  for (const handler of domContentLoadedHandlers) {
    document.removeEventListener('DOMContentLoaded', handler);
  }
  domContentLoadedHandlers = [];
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function setupOptionsDOM() {
  document.body.innerHTML = `
    <main class="container">
      <h1 class="page-title">⚙️ English Learning Tools 设置</h1>
      <section class="card">
        <h2 class="card-title">🤖 AI 配置</h2>
        <div class="form-group">
          <label class="label" for="apiKey">DeepSeek API Key</label>
          <input type="password" id="apiKey" class="input">
        </div>
        <div class="form-group">
          <label class="label" for="apiEndpoint">API 端点</label>
          <input type="url" id="apiEndpoint" class="input" value="https://api.deepseek.com/v1/chat/completions">
        </div>
        <div class="form-group">
          <label class="label" for="modelName">模型</label>
          <input type="text" id="modelName" class="input" value="deepseek-chat">
        </div>
      </section>
      <section class="card">
        <h2 class="card-title">🃏 Anki 配置</h2>
        <div class="form-group">
          <label class="label" for="ankiUrl">AnkiConnect 地址</label>
          <input type="url" id="ankiUrl" class="input" value="http://localhost:8765">
        </div>
        <div class="form-group">
          <label class="label" for="defaultDeck">默认牌组</label>
          <input type="text" id="defaultDeck" class="input">
        </div>
        <button class="btn btn-secondary" id="testAnki">测试 Anki 连接</button>
        <span id="ankiStatus" class="status"></span>
      </section>
      <section class="card">
        <h2 class="card-title">📋 通用</h2>
        <div class="form-group">
          <label class="label" for="aiPrompt">AI 分析 Prompt</label>
          <textarea id="aiPrompt" class="textarea" rows="6"></textarea>
        </div>
      </section>
      <div class="actions">
        <button class="btn btn-primary" id="saveBtn">💾 保存设置</button>
        <span id="saveStatus" class="status"></span>
      </div>
    </main>
  `;
}

/** 手动刷新微任务队列（不依赖 setTimeout） */
function flushPromises() {
  return Promise.resolve();
}

/** 等待所有微任务执行完毕 */
function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * 重写 chrome.storage.sync.get 为 Promise 风格
 */
function mockStorageGetWithPromise(data) {
  chrome.storage.sync.get = jest.fn((defaults) => {
    const result = {};
    for (const [key, value] of Object.entries(defaults || {})) {
      result[key] = key in data ? data[key] : value;
    }
    return Promise.resolve(result);
  });
}

// ==================== 设置读写 ====================

describe('options.js — 设置读写', () => {
  beforeEach(() => {
    chrome.storage.local.reset();
    chrome.storage.sync.reset();
    mockStorageGetWithPromise({});
  });

  test('页面加载时从 storage 读取设置并填充表单', async () => {
    mockStorageGetWithPromise({
      apiKey: 'sk-test-123',
      apiEndpoint: 'https://custom.api.com/v1',
      modelName: 'gpt-4',
      ankiUrl: 'http://192.168.1.100:8765',
      defaultDeck: 'English::Custom',
      aiPrompt: 'You are a helpful tutor.',
    });

    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    expect(document.getElementById('apiKey').value).toBe('sk-test-123');
    expect(document.getElementById('apiEndpoint').value).toBe('https://custom.api.com/v1');
    expect(document.getElementById('modelName').value).toBe('gpt-4');
    expect(document.getElementById('ankiUrl').value).toBe('http://192.168.1.100:8765');
    expect(document.getElementById('defaultDeck').value).toBe('English::Custom');
    expect(document.getElementById('aiPrompt').value).toBe('You are a helpful tutor.');
  });

  test('storage 无数据时使用默认值填充', async () => {
    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    expect(document.getElementById('apiKey').value).toBe('');
    expect(document.getElementById('apiEndpoint').value).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(document.getElementById('modelName').value).toBe('deepseek-chat');
    expect(document.getElementById('ankiUrl').value).toBe('http://localhost:8765');
    // defaultDeck 默认值 "English::Reading" → 输入框 value 为 ''（DOM 未设 value 属性）
    // options.js 的 loadSettings 中 el.value = value 会将 'English::Reading' 赋给 input
    // 但 input 的 HTML value 属性未设，所以 JavaScript 中 el.value 设置后会反映
    expect(document.getElementById('defaultDeck').value).toBe('English::Reading');
    expect(document.getElementById('aiPrompt').value).toBe('');
  });

  test('保存按钮将表单数据写入 storage', async () => {
    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('apiKey').value = 'sk-new-key';
    document.getElementById('ankiUrl').value = 'http://anki-custom:8765';

    chrome.storage.sync.set = jest.fn().mockResolvedValue(undefined);

    document.getElementById('saveBtn').click();
    await flushMicrotasks();

    expect(chrome.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: 'sk-new-key',
        ankiUrl: 'http://anki-custom:8765',
      })
    );

    const statusEl = document.getElementById('saveStatus');
    expect(statusEl.textContent).toContain('已保存');
    expect(statusEl.className).toContain('success');
  });

  test('保存后状态 2 秒后自动清除', async () => {
    // 先用 fake timers — 确保 setTimeout 被 mock
    jest.useFakeTimers();

    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    // loadSettings 使用 await chrome.storage.sync.get() → 微任务
    await flushPromises();
    await flushPromises();

    document.getElementById('apiKey').value = 'sk-new';
    chrome.storage.sync.set = jest.fn().mockResolvedValue(undefined);

    document.getElementById('saveBtn').click();
    await flushPromises();

    const statusEl = document.getElementById('saveStatus');
    expect(statusEl.textContent).toContain('已保存');

    // 快进 2000ms
    jest.advanceTimersByTime(2000);

    expect(statusEl.textContent).toBe('');
    expect(statusEl.className).toBe('status');

    jest.useRealTimers();
  });
});

// ==================== Anki 连接测试 ====================

describe('options.js — Anki 连接测试', () => {
  beforeEach(() => {
    chrome.storage.local.reset();
    chrome.storage.sync.reset();
    mockStorageGetWithPromise({ ankiUrl: 'http://localhost:8765' });
  });

  test('连接成功时显示成功信息', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      json: () => Promise.resolve({ result: '6.0.1', error: null }),
    });

    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('testAnki').click();
    await flushMicrotasks();

    const statusEl = document.getElementById('ankiStatus');
    expect(statusEl.textContent).toContain('连接成功');
    expect(statusEl.textContent).toContain('6.0.1');
    expect(statusEl.className).toContain('success');
  });

  test('连接失败时显示错误信息', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Connection refused'));

    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('testAnki').click();
    await flushMicrotasks();

    const statusEl = document.getElementById('ankiStatus');
    expect(statusEl.textContent).toContain('连接失败');
    expect(statusEl.textContent).toContain('Connection refused');
    expect(statusEl.className).toContain('error');
  });

  test('AnkiConnect 返回错误时显示', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      json: () => Promise.resolve({ result: null, error: 'AnkiConnect not found' }),
    });

    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('testAnki').click();
    await flushMicrotasks();

    const statusEl = document.getElementById('ankiStatus');
    expect(statusEl.textContent).toContain('AnkiConnect 错误');
    expect(statusEl.textContent).toContain('AnkiConnect not found');
    expect(statusEl.className).toContain('error');
  });

  test('测试按钮点击时显示 loading 状态', async () => {
    let resolveFetch;
    global.fetch = jest.fn().mockReturnValue(new Promise((resolve) => {
      resolveFetch = resolve;
    }));

    setupOptionsDOM();
    eval(optionsSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('testAnki').click();
    // click 同步调用 testAnki，设置 "测试中" 后 await fetch 挂起
    expect(document.getElementById('ankiStatus').textContent).toContain('测试中');

    resolveFetch({ json: () => Promise.resolve({ result: '6.0', error: null }) });
    await flushMicrotasks();

    expect(document.getElementById('ankiStatus').textContent).toContain('连接成功');
  });
});
