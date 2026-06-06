/**
 * Service Worker — 中央消息处理 & 右键菜单
 *
 * 职责:
 *   1. 接收 content script 的标注 CRUD 请求
 *   2. 管理 chrome.storage.local 的读写
 *   3. 右键菜单：标注选中文本
 *   4. 预留: AI 分析 / Anki 同步
 */

import Storage from './lib/storage.js';

// ===== 安装时初始化 =====
chrome.runtime.onInstalled.addListener((details) => {
  // 创建右键菜单
  chrome.contextMenus.create({
    id: 'annotate-word',
    title: '标注为生词',
    contexts: ['selection'],
  });
  chrome.contextMenus.create({
    id: 'annotate-phrase',
    title: '标注为词组',
    contexts: ['selection'],
  });
  chrome.contextMenus.create({
    id: 'annotate-sentence',
    title: '标注为长难句',
    contexts: ['selection'],
  });
  chrome.contextMenus.create({
    id: 'separator-1',
    contexts: ['selection'],
    type: 'separator',
  });
  chrome.contextMenus.create({
    id: 'ai-analyze',
    title: 'AI 分析选中文本',
    contexts: ['selection'],
  });

  // 初次安装 → 打开画像问卷（onboarding）
  if (details.reason === 'install') {
    chrome.storage.sync.get('onboardingComplete', (result) => {
      if (!result.onboardingComplete) {
        chrome.tabs.create({ url: chrome.runtime.getURL('questionnaire/index.html') });
      }
    });
  }
});

// ===== 右键菜单点击 =====
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;

  const typeMap = {
    'annotate-word': 'word',
    'annotate-phrase': 'phrase',
    'annotate-sentence': 'sentence',
  };

  if (typeMap[info.menuItemId]) {
    chrome.tabs.sendMessage(tab.id, {
      action: 'annotateFromMenu',
      type: typeMap[info.menuItemId],
      text: info.selectionText,
    });
  }

  if (info.menuItemId === 'ai-analyze') {
    chrome.tabs.sendMessage(tab.id, {
      action: 'aiAnalyze',
      text: info.selectionText,
    });
  }
});

// ===== 消息处理 =====
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const url = sender?.url || msg.url;

  switch (msg.action) {
    // ----- 标注 CRUD -----
    case 'saveAnnotation': {
      if (!url) { sendResponse({ ok: false }); break; }
      saveAnnotation(url, msg.annotation)
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true; // 异步响应
    }

    case 'getAnnotations': {
      if (!url) { sendResponse([]); break; }
      Storage.getAnnotations(url)
        .then((anns) => sendResponse(anns))
        .catch(() => sendResponse([]));
      return true;
    }

    case 'deleteAnnotation': {
      if (!url || !msg.id) { sendResponse({ ok: false }); break; }
      deleteAnnotation(url, msg.id)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    case 'getAllPages':
      Storage.getAllAnnotationPages()
        .then((pages) => sendResponse(pages))
        .catch(() => sendResponse([]));
      return true;

    // ----- 设置 -----
    case 'getSettings':
      Storage.getSettings()
        .then((settings) => sendResponse(settings))
        .catch(() => sendResponse({}));
      return true;

    case 'saveSettings':
      chrome.storage.sync.set(msg.settings, () => {
        sendResponse({ ok: true });
      });
      return true;

    // ----- Anki 代理（content script 无法直接跨域 localhost:8765）-----
    case 'ankiRequest':
      fetch(msg.ankiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg.body),
      })
        .then((res) => res.json())
        .then((data) => sendResponse(data))
        .catch((err) => sendResponse({ error: err.message }));
      return true; // 异步响应

    // ----- 其他 -----
    case 'ping':
      sendResponse({ ok: true, version: '1.0.0' });
      break;

    default:
      sendResponse({ error: 'unknown action' });
      break;
  }
});

// ===== 内部函数 =====

async function saveAnnotation(url, annotation) {
  const annotations = await Storage.getAnnotations(url);
  // 去重：同 url + 同偏移 + 同类型 → 跳过
  const dup = annotations.some(
    (a) => a.start === annotation.start && a.end === annotation.end && a.type === annotation.type
  );
  if (dup) return;
  annotations.push(annotation);
  await Storage.setAnnotations(url, annotations);
}

async function deleteAnnotation(url, id) {
  const annotations = await Storage.getAnnotations(url);
  const filtered = annotations.filter((a) => a.id !== id);
  await Storage.setAnnotations(url, filtered);
}

export default {};
