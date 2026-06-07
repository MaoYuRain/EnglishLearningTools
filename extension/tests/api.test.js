/**
 * api.js 测试 — 直连 DeepSeek API 模式
 *
 * @jest-environment jsdom
 */

import { jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiJsCode = fs.readFileSync(path.resolve(__dirname, '../lib/api.js'), 'utf-8');

beforeAll(() => {
  global.chrome = {
    storage: {
      sync: {
        _data: {
          apiKey: 'sk-test-key',
          apiEndpoint: 'https://api.deepseek.com/v1/chat/completions',
          modelName: 'deepseek-chat',
          userProfile: '- 身份：测试用户\n- 目标：测试\n- 偏好：测试',
        },
        get(keys, cb) {
          if (keys === null) {
            cb({ ...this._data });
          } else if (typeof keys === 'string') {
            cb({ [keys]: this._data[keys] });
          } else if (Array.isArray(keys)) {
            const result = {};
            for (const k of keys) {
              if (k in this._data) result[k] = this._data[k];
            }
            cb(result);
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

  global.fetch = undefined;
  eval(apiJsCode);
});

beforeEach(() => {
  if (chrome?.storage?.sync?._data) {
    chrome.storage.sync._data.apiKey = 'sk-test-key';
    chrome.storage.sync._data.apiEndpoint = 'https://api.deepseek.com/v1/chat/completions';
    chrome.storage.sync._data.modelName = 'deepseek-chat';
    chrome.storage.sync._data.userProfile = '- 身份：测试用户\n- 目标：测试\n- 偏好：测试';
  }
  if (global.fetch) {
    jest.restoreAllMocks();
  }
  global.fetch = undefined;
});

describe('ELT_API.callAiAnalyze', () => {
  const deepseekResponse = {
    id: 'chatcmpl-xxx',
    object: 'chat.completion',
    created: 1700000000,
    model: 'deepseek-chat',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: '# Step 1 — Chunk Extraction\n\n**hello** → greeting\n\n# Step 2 — Explanation\n\nHello is a greeting.',
        },
        finish_reason: 'stop',
      },
    ],
  };

  test('成功调用并返回 choices[0].message.content', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(deepseekResponse),
    });

    const result = await window.ELT_API.callAiAnalyze({
      context: 'Hello world.',
      toBeExplainedList: ['hello'],
      toBeExplainedSentence: '',
    });

    expect(result).toBe(deepseekResponse.choices[0].message.content);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(opts.headers['Authorization']).toBe('Bearer sk-test-key');

    const body = JSON.parse(opts.body);
    expect(body.model).toBe('deepseek-chat');
    expect(body.temperature).toBe(0.3);
    expect(body.max_tokens).toBe(8192);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('Private English Coach (V12)');
    expect(body.messages[1]).toEqual({
      role: 'user',
      content: 'Hello world.\n\n需要解释的词汇：hello',
    });
  });

  test('未配置 API Key 时抛出 ApiError(type=auth)', async () => {
    chrome.storage.sync._data.apiKey = '';

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('auth');
      expect(err.message).toContain('请先');
    }
  });

  test('网络错误时抛出 ApiError(type=network)', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('network');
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

  test('HTTP 401 时抛出 ApiError(type=auth)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: { message: 'Invalid API Key', code: 'invalid_key' } }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('auth');
      expect(err.httpStatus).toBe(401);
      expect(err.message).toContain('API Key 无效');
    }
  });

  test('HTTP 429 时抛出 ApiError(type=api)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: { message: 'Rate limit exceeded', code: 'rate_limit' } }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('api');
      expect(err.httpStatus).toBe(429);
      expect(err.message).toContain('请求过于频繁');
    }
  });

  test('DeepSeek API 返回 error 字段时抛出 ApiError', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: { message: 'Bad request', code: 'invalid_request' } }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('api');
      expect(err.httpStatus).toBe(400);
      expect(err.message).toContain('DeepSeek API 错误');
    }
  });

  test('缺少 choices 字段时抛出 ApiError', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'xxx', choices: [] }),
    });

    try {
      await window.ELT_API.callAiAnalyze({ context: 'test' });
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('api');
      expect(err.message).toContain('缺少 choices');
    }
  });

  test('非 JSON 响应时抛出 ApiError(type=http)', async () => {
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

  test('不传参数时使用默认空值', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(deepseekResponse),
    });

    await window.ELT_API.callAiAnalyze();
    const [, opts] = global.fetch.mock.calls[0];
    const body = JSON.parse(opts.body);
    expect(body.messages[1].content).toBe('');
  });

  test('含长难句时 user message 正确组装', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(deepseekResponse),
    });

    await window.ELT_API.callAiAnalyze({
      context: 'The quick brown fox jumps over the lazy dog.',
      toBeExplainedList: ['quick', 'lazy'],
      toBeExplainedSentence: 'The quick brown fox jumps over the lazy dog.',
    });
    const [, opts] = global.fetch.mock.calls[0];
    const body = JSON.parse(opts.body);
    expect(body.messages[1].content).toBe(
      'The quick brown fox jumps over the lazy dog.\n\n需要解释的词汇：quick, lazy\n\n长难句：The quick brown fox jumps over the lazy dog.'
    );
  });

  test('ApiError 正确继承 Error', () => {
    const err = new window.ELT_API.ApiError('test', 0, 'network');
    expect(err).toBeInstanceOf(Error);
    expect(err.stack).toBeDefined();
  });
});

describe('ELT_API.callSentenceAnalyze', () => {
  const sentenceResponse = {
    id: 'chatcmpl-xxx',
    object: 'chat.completion',
    created: 1700000000,
    model: 'deepseek-chat',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: '## 句子结构总览\n\n[主句]\n├── 主语: The concept\n├── 谓语: has been\n└── 表语: a recurring theme',
        },
        finish_reason: 'stop',
      },
    ],
  };

  test('函数已暴露在 ELT_API 上', () => {
    expect(window.ELT_API.callSentenceAnalyze).toBeDefined();
    expect(typeof window.ELT_API.callSentenceAnalyze).toBe('function');
  });

  test('成功调用并返回句子结构分析结果', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(sentenceResponse),
    });

    const result = await window.ELT_API.callSentenceAnalyze(
      'The concept has been a recurring theme in science fiction.',
      'Context paragraph here.'
    );

    expect(result).toBe(sentenceResponse.choices[0].message.content);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(opts.method).toBe('POST');

    const body = JSON.parse(opts.body);
    expect(body.model).toBe('deepseek-chat');
    expect(body.temperature).toBe(0.3);
    expect(body.max_tokens).toBe(4096);
    // 验证使用的是句子结构分析 prompt 而非 chunk prompt
    expect(body.messages[0].content).toContain('English Sentence Structure Analyst');
    expect(body.messages[0].content).not.toContain('程序员的私人英语教练');
    expect(body.messages[0].content).not.toContain('Chunk Extraction');
    // 验证 user message 不含"需要解释的词汇"
    expect(body.messages[1].content).toContain('The concept has been');
    expect(body.messages[1].content).not.toContain('需要解释的词汇');
  });

  test('不传 context 时 user message 只包含句子', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(sentenceResponse),
    });

    await window.ELT_API.callSentenceAnalyze('A simple sentence.');
    const [, opts] = global.fetch.mock.calls[0];
    const body = JSON.parse(opts.body);
    expect(body.messages[1].content).toBe('待分析长难句：\nA simple sentence.');
  });

  test('传入 context 时 user message 包含 context + sentence', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: () => Promise.resolve(sentenceResponse),
    });

    await window.ELT_API.callSentenceAnalyze('The target sentence.', 'The surrounding context.');
    const [, opts] = global.fetch.mock.calls[0];
    const body = JSON.parse(opts.body);
    expect(body.messages[1].content).toBe('句子上下文：\nThe surrounding context.\n\n待分析长难句：\nThe target sentence.');
  });

  test('未配置 API Key 时抛出 ApiError(type=auth)', async () => {
    chrome.storage.sync._data.apiKey = '';

    try {
      await window.ELT_API.callSentenceAnalyze('test sentence');
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('auth');
      expect(err.message).toContain('请先');
    }
  });

  test('网络错误时抛出 ApiError(type=network)', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    try {
      await window.ELT_API.callSentenceAnalyze('test sentence');
      expect('不应该到达这里').toBe('');
    } catch (err) {
      expect(err.name).toBe('ApiError');
      expect(err.type).toBe('network');
    }
  });
});
