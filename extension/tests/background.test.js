/**
 * 第三轮：background.js 消息路由测试
 *
 * 覆盖:
 *   右键菜单创建、消息处理（saveAnnotation, deleteAnnotation, getAnnotations, getAllPages）
 *   内部 saveAnnotation / deleteAnnotation 函数（通过消息路由间接测试）
 *
 * 注意：ESM 模式下需要从 @jest/globals 导入 jest
 */

import { jest } from '@jest/globals';
import '../background.js';

// Mock missing chrome APIs (jest-chrome may not include all in some versions)
if (!chrome.runtime.getURL) {
  chrome.runtime.getURL = (path) => 'chrome-extension://test/' + path;
}
if (!chrome.tabs) {
  chrome.tabs = {};
}
if (!chrome.tabs.create) {
  chrome.tabs.create = jest.fn();
}

/**
 * 模拟 sendResponse 函数
 */
function mockSendResponse() {
  let calledWith = undefined;
  const fn = (arg) => {
    calledWith = arg;
  };
  fn._calledWith = () => calledWith;
  fn._wasCalled = () => calledWith !== undefined;
  return fn;
}

// 获取已注册的 onMessage listener（模块导入时注册）
function getMessageListener() {
  return chrome.runtime._messageListeners[0];
}

function getInstalledListener() {
  return chrome.runtime._installedListeners[0];
}

function getClickListener() {
  return chrome.contextMenus._clickListeners[0];
}

describe('background — 初始化', () => {
  beforeEach(() => {
    // 只清空菜单创建记录，不清除 listener
    chrome.contextMenus._created = [];
    jest.clearAllMocks();
  });

  test('onInstalled 时创建 5 个右键菜单项', () => {
    const listener = getInstalledListener();
    expect(listener).toBeDefined();

    listener({ reason: 'install' });
    expect(chrome.contextMenus._created).toHaveLength(5);
    const ids = chrome.contextMenus._created.map((item) => item.id);
    expect(ids).toEqual([
      'annotate-word',
      'annotate-phrase',
      'annotate-sentence',
      'separator-1',
      'ai-analyze',
    ]);
  });

  test('初次安装时打开画像问卷', (done) => {
    const spy = jest.spyOn(chrome.tabs, 'create');
    // 确保 storage 中 onboardingComplete 未设置或为 false
    chrome.storage.sync._data = chrome.storage.sync._data || {};
    chrome.storage.sync._data.onboardingComplete = false;

    const listener = getInstalledListener();
    listener({ reason: 'install' });
    // storage.get is async (callback), wait for next tick
    setTimeout(() => {
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ url: expect.stringContaining('questionnaire') })
      );
      spy.mockRestore();
      delete chrome.storage.sync._data.onboardingComplete;
      done();
    }, 0);
  });

  test('更新时不打开画像问卷', (done) => {
    const spy = jest.spyOn(chrome.tabs, 'create');
    const listener = getInstalledListener();
    listener({ reason: 'update' });
    setTimeout(() => {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
      done();
    }, 0);
  });
});

describe('background — 右键菜单点击', () => {
  const tab = { id: 123 };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('点击 "标注为生词" 发送 annotateFromMenu 消息', () => {
    const spy = jest.spyOn(chrome.tabs, 'sendMessage');
    const clickListener = getClickListener();
    clickListener({ menuItemId: 'annotate-word', selectionText: 'hello' }, tab);
    expect(spy).toHaveBeenCalledWith(123, {
      action: 'annotateFromMenu',
      type: 'word',
      text: 'hello',
    });
    spy.mockRestore();
  });

  test('点击 "标注为词组" 发送 type=phrase', () => {
    const spy = jest.spyOn(chrome.tabs, 'sendMessage');
    const clickListener = getClickListener();
    clickListener({ menuItemId: 'annotate-phrase', selectionText: 'hello world' }, tab);
    expect(spy).toHaveBeenCalledWith(123, {
      action: 'annotateFromMenu',
      type: 'phrase',
      text: 'hello world',
    });
    spy.mockRestore();
  });

  test('点击 "标注为长难句" 发送 type=sentence', () => {
    const spy = jest.spyOn(chrome.tabs, 'sendMessage');
    const clickListener = getClickListener();
    clickListener({ menuItemId: 'annotate-sentence', selectionText: 'This is a test.' }, tab);
    expect(spy).toHaveBeenCalledWith(123, {
      action: 'annotateFromMenu',
      type: 'sentence',
      text: 'This is a test.',
    });
    spy.mockRestore();
  });

  test('点击 "AI 分析选中文本" 发送 aiAnalyze 消息', () => {
    const spy = jest.spyOn(chrome.tabs, 'sendMessage');
    const clickListener = getClickListener();
    clickListener({ menuItemId: 'ai-analyze', selectionText: 'analyze this' }, tab);
    expect(spy).toHaveBeenCalledWith(123, {
      action: 'aiAnalyze',
      text: 'analyze this',
    });
    spy.mockRestore();
  });

  test('无 tab.id 时不发送消息', () => {
    const spy = jest.spyOn(chrome.tabs, 'sendMessage');
    const clickListener = getClickListener();
    clickListener({ menuItemId: 'annotate-word', selectionText: 'hello' }, {});
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('background — CRUD 消息处理', () => {
  beforeEach(() => {
    chrome.storage.local.reset();
    chrome.storage.sync.reset();
    jest.clearAllMocks();
  });

  describe('saveAnnotation', () => {
    const sampleAnnotation = {
      id: 'ann-1',
      text: 'hello',
      type: 'word',
      start: 0,
      end: 5,
    };

    test('正常保存标注', async () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      const result = listener(
        { action: 'saveAnnotation', annotation: sampleAnnotation, url: 'http://example.com' },
        { url: 'http://example.com' },
        sr
      );
      expect(result).toBe(true); // 异步响应

      // 等待异步操作完成
      await new Promise(process.nextTick);

      const anns = await getLocalData('http://example.com');
      expect(anns).toHaveLength(1);
      expect(anns[0]).toMatchObject({ text: 'hello', type: 'word' });
      expect(sr._wasCalled()).toBe(true);
      expect(sr._calledWith()).toEqual({ ok: true });
    });

    test('同偏移同类型去重', async () => {
      const sr1 = mockSendResponse();
      const sr2 = mockSendResponse();
      const listener = getMessageListener();

      listener(
        { action: 'saveAnnotation', annotation: sampleAnnotation, url: 'http://example.com' },
        { url: 'http://example.com' },
        sr1
      );
      await new Promise(process.nextTick);

      listener(
        { action: 'saveAnnotation', annotation: sampleAnnotation, url: 'http://example.com' },
        { url: 'http://example.com' },
        sr2
      );
      await new Promise(process.nextTick);

      const anns = await getLocalData('http://example.com');
      expect(anns).toHaveLength(1); // 去重
    });

    test('无 url 时返回 ok: false', async () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'saveAnnotation', annotation: sampleAnnotation },
        { url: '' },
        sr
      );
      // 无 url 时同步返回（不 return true）
      expect(sr._calledWith()).toEqual({ ok: false });
    });
  });

  describe('deleteAnnotation', () => {
    const annotations = [
      { id: 'ann-1', text: 'hello', type: 'word', start: 0, end: 5 },
      { id: 'ann-2', text: 'world', type: 'word', start: 10, end: 15 },
    ];

    beforeEach(async () => {
      chrome.storage.local._data['http://example.com'] = annotations;
    });

    test('删除指定 ID 的标注', async () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'deleteAnnotation', id: 'ann-1', url: 'http://example.com' },
        { url: 'http://example.com' },
        sr
      );
      await new Promise(process.nextTick);

      const anns = await getLocalData('http://example.com');
      expect(anns).toHaveLength(1);
      expect(anns[0].id).toBe('ann-2');
      expect(sr._calledWith()).toEqual({ ok: true });
    });

    test('不存在的 ID 返回 ok: true（静默通过）', async () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'deleteAnnotation', id: 'nonexistent', url: 'http://example.com' },
        { url: 'http://example.com' },
        sr
      );
      await new Promise(process.nextTick);

      const anns = await getLocalData('http://example.com');
      expect(anns).toHaveLength(2);
      expect(sr._calledWith()).toEqual({ ok: true });
    });

    test('无 url 时返回 ok: false', () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'deleteAnnotation', id: 'ann-1' },
        { url: '' },
        sr
      );
      expect(sr._calledWith()).toEqual({ ok: false });
    });

    test('无 id 时返回 ok: false', () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'deleteAnnotation', url: 'http://example.com' },
        { url: 'http://example.com' },
        sr
      );
      expect(sr._calledWith()).toEqual({ ok: false });
    });
  });

  describe('getAnnotations', () => {
    beforeEach(() => {
      chrome.storage.local._data['http://example.com'] = [
        { id: 'ann-1', text: 'hello' },
      ];
    });

    test('返回指定 URL 的标注', async () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'getAnnotations', url: 'http://example.com' },
        { url: 'http://example.com' },
        sr
      );
      await new Promise(process.nextTick);
      expect(sr._calledWith()).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'ann-1' })])
      );
    });

    test('无 url 时返回空数组', () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'getAnnotations' },
        { url: '' },
        sr
      );
      expect(sr._calledWith()).toEqual([]);
    });
  });

  describe('getAllPages', () => {
    test('返回所有标注页面列表', async () => {
      chrome.storage.local._data = {
        'http://a.com': [{ id: '1' }, { id: '2' }],
        'http://b.com': [{ id: '3' }],
      };
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener({ action: 'getAllPages' }, {}, sr);
      await new Promise(process.nextTick);
      expect(sr._calledWith()).toEqual(
        expect.arrayContaining([
          { url: 'http://a.com', count: 2 },
          { url: 'http://b.com', count: 1 },
        ])
      );
    });
  });

  describe('getSettings', () => {
    test('返回设置', async () => {
      chrome.storage.sync._data = { apiKey: 'sk-test' };
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener({ action: 'getSettings' }, {}, sr);
      await new Promise(process.nextTick);
      expect(sr._calledWith()).toEqual({ apiKey: 'sk-test' });
    });
  });

  describe('saveSettings', () => {
    test('保存设置', () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener(
        { action: 'saveSettings', settings: { apiKey: 'sk-new' } },
        {},
        sr
      );
      expect(sr._calledWith()).toEqual({ ok: true });
      expect(chrome.storage.sync._data.apiKey).toBe('sk-new');
    });
  });

  describe('ping', () => {
    test('返回版本号', () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener({ action: 'ping' }, {}, sr);
      expect(sr._calledWith()).toEqual({
        ok: true,
        version: '1.0.0',
      });
    });
  });

  describe('unknown action', () => {
    test('返回 error', () => {
      const sr = mockSendResponse();
      const listener = getMessageListener();
      listener({ action: 'unknown_action' }, {}, sr);
      expect(sr._calledWith()).toEqual({
        error: 'unknown action',
      });
    });
  });
});

// ===== Helper =====

async function getLocalData(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get(url, (items) => resolve(items[url]));
  });
}
