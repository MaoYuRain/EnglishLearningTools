/**
 * popup.js 测试 — 快速面板
 *
 * @jest-environment jsdom
 */

import fs from 'fs';
import path from 'path';
import { jest } from '@jest/globals';

const popupSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'popup/popup.js'),
  'utf-8'
);

let domContentLoadedHandlers = [];

beforeEach(() => {
  // 拦截 addEventListener，追踪 DOMContentLoaded 监听器以便清理
  const origAddEventListener = document.addEventListener.bind(document);
  jest.spyOn(document, 'addEventListener').mockImplementation((event, handler, ...rest) => {
    if (event === 'DOMContentLoaded') {
      domContentLoadedHandlers.push(handler);
    }
    return origAddEventListener(event, handler, ...rest);
  });
});

afterEach(() => {
  // 清理所有已注册的 DOMContentLoaded 监听器
  for (const handler of domContentLoadedHandlers) {
    document.removeEventListener('DOMContentLoaded', handler);
  }
  domContentLoadedHandlers = [];
  jest.restoreAllMocks();
});

/** 设置 popup.html 的 DOM 结构 */
function setupPopupDOM() {
  document.body.innerHTML = `
    <div class="popup">
      <header class="header">
        <h1 class="title">📖 English Learning Tools</h1>
        <span class="badge" id="pageCount">0</span>
      </header>
      <section class="section">
        <div class="stat-row">
          <span>当前页面标注</span>
          <span class="stat-value" id="annCount">-</span>
        </div>
        <div class="stat-row">
          <span>已标注页面</span>
          <span class="stat-value" id="pageTotal">-</span>
        </div>
      </section>
      <section class="section">
        <label class="toggle-row">
          <span>标注模式</span>
          <input type="checkbox" id="toggleEnabled" checked>
          <span class="toggle-slider"></span>
        </label>
      </section>
      <footer class="footer">
        <button class="btn" id="openOptions">⚙️ 设置</button>
        <button class="btn btn-secondary" id="openReview">📝 标注列表</button>
      </footer>
      <button class="btn btn-danger" id="clearAnnotations">🗑️ 清除所有标注</button>
    </div>
  `;
}

/** 等待所有微任务执行完毕 */
function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

// ==================== 页面加载与统计 ====================

describe('popup.js — 页面加载与统计', () => {
  let sendMessageMock;

  beforeEach(() => {
    chrome.storage.local.reset();
    chrome.storage.sync.reset();
    chrome.tabs.query = jest.fn().mockResolvedValue([{ id: 123, url: 'http://example.com' }]);
    sendMessageMock = jest.fn();
    chrome.runtime.sendMessage = sendMessageMock;
    chrome.runtime.openOptionsPage = jest.fn();
    setupPopupDOM();
  });

  test('页面加载时从 background 加载统计数据', async () => {
    sendMessageMock
      .mockResolvedValueOnce([{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }])
      .mockResolvedValueOnce([
        { url: 'http://a.com', count: 3 },
        { url: 'http://b.com', count: 1 },
        { url: 'http://c.com', count: 2 },
        { url: 'http://d.com', count: 0 },
        { url: 'http://e.com', count: 5 },
      ]);

    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    expect(document.getElementById('annCount').textContent).toBe('3');
    expect(document.getElementById('pageTotal').textContent).toBe('5');
    expect(document.getElementById('pageCount').textContent).toBe('5');
  });

  test('统计加载失败时显示 0', async () => {
    sendMessageMock.mockRejectedValue(new Error('connection failed'));

    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    expect(document.getElementById('annCount').textContent).toBe('0');
    expect(document.getElementById('pageTotal').textContent).toBe('0');
  });

  test('getAnnotations 返回非数组时 annCount 保持原值', async () => {
    sendMessageMock.mockImplementation((msg) => {
      if (msg.action === 'getAnnotations') return Promise.resolve(null);
      if (msg.action === 'getAllPages') return Promise.resolve([
        { url: 'http://a.com', count: 2 },
        { url: 'http://b.com', count: 1 },
      ]);
      return Promise.resolve(undefined);
    });

    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    expect(document.getElementById('annCount').textContent).toBe('-');
    expect(document.getElementById('pageTotal').textContent).toBe('2');
    expect(document.getElementById('pageCount').textContent).toBe('2');
  });
});

// ==================== 开关切换 ====================

describe('popup.js — 开关切换', () => {
  let tabsSendMessageMock;

  beforeEach(() => {
    chrome.storage.local.reset();
    chrome.storage.sync.reset();
    // 预设当前 URL 的开关状态为开启（验证按 URL 独立存储）
    chrome.storage.local._data['_enabled_http://example.com'] = true;
    chrome.tabs.query = jest.fn().mockResolvedValue([{ id: 456, url: 'http://example.com' }]);
    tabsSendMessageMock = jest.fn();
    chrome.tabs.sendMessage = tabsSendMessageMock;
    chrome.runtime.sendMessage = jest.fn().mockResolvedValue([]);
    chrome.runtime.openOptionsPage = jest.fn();
    setupPopupDOM();
  });

  test('开关切换更新 storage 中的 enabled 状态', async () => {
    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    const toggle = document.getElementById('toggleEnabled');
    expect(toggle.checked).toBe(true);

    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));

    expect(tabsSendMessageMock).toHaveBeenCalledWith(456, {
      action: 'toggleEnabled',
      value: false,
    });
  });

  test('开关切换时按 URL 独立写入 storage.local', async () => {
    const localSetMock = jest.fn();
    chrome.storage.local.set = localSetMock;

    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    const toggle = document.getElementById('toggleEnabled');
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));

    // 验证按 URL 键写入 storage.local（不是全局的 sync）
    expect(localSetMock).toHaveBeenCalledWith({ '_enabled_http://example.com': false });
    // 同时也发送了消息到 content script
    expect(tabsSendMessageMock).toHaveBeenCalledWith(456, {
      action: 'toggleEnabled',
      value: false,
    });
  });

  test('开关再次打开发送 value=true', async () => {
    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    const toggle = document.getElementById('toggleEnabled');
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));

    const allCalls = tabsSendMessageMock.mock.calls;
    const lastCallArgs = allCalls[allCalls.length - 1];
    expect(lastCallArgs[1]).toEqual({ action: 'toggleEnabled', value: true });
  });
});

// ==================== 导航按钮 ====================

describe('popup.js — 导航按钮', () => {
  beforeEach(() => {
    setupPopupDOM();
    chrome.tabs.query = jest.fn().mockResolvedValue([{ id: 789 }]);
    chrome.runtime.sendMessage = jest.fn().mockResolvedValue([]);
    chrome.runtime.openOptionsPage = jest.fn();
  });

  test('点击设置按钮跳转到 options 页面', async () => {
    const openOptionsPageMock = jest.fn();
    chrome.runtime.openOptionsPage = openOptionsPageMock;

    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('openOptions').click();
    expect(openOptionsPageMock).toHaveBeenCalled();
  });

  test('点击标注列表按钮发送 getAnnotations 消息', async () => {
    const tabsSendMessageMock = jest.fn();
    chrome.tabs.sendMessage = tabsSendMessageMock;

    eval(popupSrc);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flushMicrotasks();

    document.getElementById('openReview').click();
    expect(tabsSendMessageMock).toHaveBeenCalledWith(
      789,
      { action: 'getAnnotations' },
      expect.any(Function)
    );
  });
});
