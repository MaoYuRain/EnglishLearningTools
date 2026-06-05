/**
 * api.js 测试
 *
 * 覆盖 callAiAnalyze 全部分支：成功、网络错误、超时、HTTP 异常、业务错误码
 *
 * @jest-environment jsdom
 */

import { jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// 加载 api.js（非 ESM，使用 IIFE 设置 window.ELT_API）
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiJsCode = fs.readFileSync(path.resolve(__dirname, '../lib/api.js'), 'utf-8');

beforeAll(() => {
  // 模拟 chrome.storage.sync（api.js 内部使用）
  global.chrome = {
    storage: {
      sync: {
        _data: {},
        get(keys, cb) {
          if (keys === null) {
            cb({ ...this._data });
          } else if (typeof keys === 'string') {
            cb({ [keys]: this._data[keys] });
          } else {
            cb({});
          }
        },
        set(items, cb) {
          Object.assign(this._data, items);
          if (cb) cb();
        },
      },
    },
  };

  // jsdom 环境没有 fetch，手动设置
  global.fetch = undefined;

  // 执行 api.js 代码（设置 window.ELT_API）
  const code = apiJsCode.replace('"use strict";', '"use strict";');
  eval(code);
});

beforeEach(() => {
  if (chrome?.storage?.sync?._data) {
    chrome.storage.sync._data = {};
  }
  if (global.fetch) {
    jest.restoreAllMocks();
  }
  global.fetch = undefined;
});

describe('ELT_API.callAiAnalyze', () => {
  const validResponse = {
    code: 200,
    message: 'success',
    data: {
      analysis: '# Step 1 — Chunk Extraction\n\n**hello** → greeting\n\n# Step 2 — Explanation\n\nHello is a greeting.',
    },
  };

  test('成功调用并返回 analysis 文本', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(validResponse),
    });

    const result = await window.ELT_API.callAiAnalyze({
      context: 'Hello world.',
      toBeExplainedList: ['hello'],
      toBeExplainedSentence: '',
    });

    expect(result).toBe(validResponse.data.analysis);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe('http://localhost:8080/api/ai/analyze');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(opts.body)).toEqual({
      context: 'Hello world.',
      toBeExplainedList: ['hello'],
      toBeExplainedSentence: '',
    });
  });

  test('使用 chrome.storage.sync 中的自定义 backendUrl', async () => {
    chrome.storage.sync._data.backendUrl = 'http://192.168.1.100:8080';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(validResponse),
    });

    await window.ELT_API.callAiAnalyze({ context: 'test' });
    const [url] = global.fetch.mock.calls[0];
    expect(url).toBe('http://192.168.1.100:8080/api/ai/analyze');
  });

  test('网络错误时抛出 ApiError(type=network)', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('network');
      expect(err.message).toContain('无法连接到后端服务');
      expect(err.httpStatus).toBe(0);
    }
  });

  test('请求超时时抛出 ApiError(type=timeout)', async () => {
    global.fetch = jest.fn().mockRejectedValue(
      Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
    );

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('timeout');
      expect(err.message).toContain('请求超时');
    }
  });

  test('HTTP 500 时抛出 ApiError(type=biz)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ code: 500, message: 'Internal server error', data: null }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('biz');
      expect(err.httpStatus).toBe(500);
      expect(err.message).toContain('Internal server error');
    }
  });

  test('业务错误码 400 时抛出 ApiError', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ code: 400, message: '参数错误', data: null }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('biz');
      expect(err.bizCode).toBe(400);
      expect(err.message).toBe('参数错误');
    }
  });

  test('非 JSON 响应时抛出 ApiError', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.reject(new Error('Unexpected token')),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('http');
      expect(err.httpStatus).toBe(502);
      expect(err.message).toContain('非 JSON 响应');
    }
  });

  test('缺少 data.analysis 时抛出 ApiError', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ code: 200, message: 'success', data: {} }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.message).toContain('异常数据格式');
    }
  });

  test('不传参数时使用默认空值', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(validResponse),
    });

    await window.ELT_API.callAiAnalyze();
    const [, opts] = global.fetch.mock.calls[0];
    expect(JSON.parse(opts.body)).toEqual({
      context: '',
      toBeExplainedList: [],
      toBeExplainedSentence: '',
    });
  });

  test('末尾带斜杠的 URL 正确处理', async () => {
    chrome.storage.sync._data.backendUrl = 'http://localhost:8080/';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(validResponse),
    });

    await window.ELT_API.callAiAnalyze({ context: 'test' });
    const [url] = global.fetch.mock.calls[0];
    expect(url).toBe('http://localhost:8080/api/ai/analyze');
  });

  test('ApiError 正确继承 Error', () => {
    const err = new window.ELT_API.ApiError('test', 0, null, 'network');
    expect(err).toBeInstanceOf(Error);
    expect(err.stack).toBeDefined();
  });
});
