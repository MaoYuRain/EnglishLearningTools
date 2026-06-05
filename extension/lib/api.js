/**
 * API 客户端模块 — 封装后端 API 调用
 *
 * 加载方式：作为普通 <script> 在 content.js 之前注入，
 * 通过全局 window.ELT_API 命名空间暴露 API。
 *
 * API 地址优先从 chrome.storage.sync 读取 'backendUrl'，
 * 默认值：http://localhost:8080
 */

(function () {
  'use strict';

  const DEFAULT_BASE_URL = 'http://localhost:8080';
  const REQUEST_TIMEOUT_MS = 30000;

  /**
   * API 错误类 — 统一结构化错误
   *
   * @param {string} message 人类可读错误描述
   * @param {number} [httpStatus] HTTP 状态码（网络错误时为 0）
   * @param {number} [bizCode] 业务错误码（来自后端统一返回格式）
   * @param {string} [type] 错误类型标识：'network' | 'http' | 'biz' | 'timeout'
   */
  function ApiError(message, httpStatus, bizCode, type) {
    this.name = 'ApiError';
    this.message = message;
    this.httpStatus = httpStatus || 0;
    this.bizCode = bizCode || null;
    this.type = type || 'unknown';
    this.stack = new Error().stack;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  /**
   * 从 chrome.storage.sync 读取后端地址
   * @returns {Promise<string>}
   */
  function getBaseUrl() {
    return new Promise((resolve) => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get('backendUrl', (result) => {
          resolve(result.backendUrl || DEFAULT_BASE_URL);
        });
      } else {
        // 非 Chrome 环境（如单元测试）直接返回默认值
        resolve(DEFAULT_BASE_URL);
      }
    });
  }

  /**
   * 调用后端 AI 分析接口
   *
   * @param {Object} params
   * @param {string} params.context 上下文 / 原文句子
   * @param {string[]} [params.toBeExplainedList] 需要解释的词汇列表
   * @param {string} [params.toBeExplainedSentence] 需要分析的长难句
   * @returns {Promise<string>} AI 分析结果的 Markdown 文本
   * @throws {ApiError} 网络错误、HTTP 错误、业务错误
   *
   * @example
   * const analysis = await ELT_API.callAiAnalyze({
   *   context: 'The quick brown fox jumps over the lazy dog.',
   *   toBeExplainedList: ['quick', 'lazy'],
   *   toBeExplainedSentence: '',
   * });
   */
  async function callAiAnalyze({ context, toBeExplainedList, toBeExplainedSentence } = {}) {
    const baseUrl = await getBaseUrl();
    const url = `${baseUrl.replace(/\/+$/, '')}/api/ai/analyze`;

    // 用 AbortController 实现超时
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: context || '',
          toBeExplainedList: toBeExplainedList || [],
          toBeExplainedSentence: toBeExplainedSentence || '',
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new ApiError('请求超时，请检查后端服务是否正常运行', 0, null, 'timeout');
      }
      // fetch 抛出的 TypeError 通常是网络问题（连接被拒绝、DNS 等）
      if (err instanceof TypeError) {
        throw new ApiError(
          `无法连接到后端服务（${baseUrl}），请确认后端已启动`,
          0, null, 'network'
        );
      }
      throw new ApiError(err.message, 0, null, 'network');
    } finally {
      clearTimeout(timeoutId);
    }

    // 解析 JSON 响应
    let body;
    try {
      body = await response.json();
    } catch (err) {
      throw new ApiError(
        `后端返回了非 JSON 响应（HTTP ${response.status}）`,
        response.status, null, 'http'
      );
    }

    // 检查统一返回格式 { code, message, data }
    if (!response.ok || body.code !== 200) {
      const bizCode = body.code || response.status;
      const bizMessage = body.message || `HTTP ${response.status}`;
      throw new ApiError(bizMessage, response.status, bizCode, 'biz');
    }

    // 校验 data.analysis 存在
    if (!body.data || typeof body.data.analysis !== 'string') {
      throw new ApiError(
        '后端返回了异常数据格式', response.status, body.code, 'biz'
      );
    }

    return body.data.analysis;
  }

  // ===== 导出到全局 =====
  window.ELT_API = {
    callAiAnalyze,
    ApiError,
  };
})();
