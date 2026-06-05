/**
 * Content Script — 注入标注 UI，处理文本选择交互
 *
 * 工作流程:
 *   选中文本 → 浮动工具栏出现 → 点击标注类型 → 创建标注 → 发送到 background
 */

// ===== 状态 =====
let toolbar = null;
let lastRange = null;
let lastText = '';
let enabled = true;

// ===== 初始化 =====
function init() {
  injectToolbar();
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('mousedown', onMouseDown);
}

// ===== 注入浮动工具栏 =====
function injectToolbar() {
  toolbar = document.createElement('div');
  toolbar.id = '__elt_toolbar';
  toolbar.innerHTML = `
    <button class="btn btn-word" data-type="word">生词</button>
    <button class="btn btn-phrase" data-type="phrase">词组</button>
    <button class="btn btn-sentence" data-type="sentence">长难句</button>
    <div class="toolbar-divider"></div>
    <button class="btn-close" data-action="close">✕</button>
  `;

  toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-type]');
    if (btn) {
      e.stopPropagation();
      annotateSelection(btn.dataset.type);
      hideToolbar();
      return;
    }
    if (e.target.closest('[data-action="close"]')) {
      hideToolbar();
    }
  });

  document.documentElement.appendChild(toolbar);
}

// ===== 显示/隐藏工具栏 =====
function showToolbar(x, y) {
  if (!enabled) return;
  toolbar.style.left = `${x}px`;
  toolbar.style.top = `${y}px`;
  toolbar.classList.add('show');
}

function hideToolbar() {
  toolbar.classList.remove('show');
  lastRange = null;
  lastText = '';
}

// ===== 鼠标事件 =====
function onMouseUp(e) {
  // 点击工具栏内部不处理
  if (toolbar.contains(e.target)) return;

  // 延迟处理，让选区稳定
  setTimeout(() => {
    const selection = window.getSelection();
    const text = selection.toString().trim();

    if (!text || text.length === 0) {
      hideToolbar();
      return;
    }

    // 获取选区范围
    const range = selection.getRangeAt(0);
    if (!range) {
      hideToolbar();
      return;
    }

    lastRange = range;
    lastText = text;

    // 计算工具栏位置（在选区上方居中）
    const rect = range.getBoundingClientRect();
    const toolbarX = rect.left + rect.width / 2 - 80;
    const toolbarY = rect.top - 44;

    showToolbar(
      Math.max(4, toolbarX),
      Math.max(4, toolbarY)
    );
  }, 10);
}

function onMouseDown(e) {
  if (toolbar.contains(e.target)) return;
  // 点击其他区域隐藏工具栏
  setTimeout(() => {
    const sel = window.getSelection();
    if (!sel.toString().trim()) {
      hideToolbar();
    }
  }, 10);
}

// ===== 创建标注 =====
function annotateSelection(type) {
  if (!lastRange || !lastText) return;

  // 获取全文偏移（近似）
  const text = document.body.innerText;
  const fullText = text;
  const idx = fullText.indexOf(lastText);
  const start = idx >= 0 ? idx : 0;
  const end = start + lastText.length;

  const annotation = {
    id: crypto.randomUUID(),
    text: lastText.trim(),
    normalizedText: lastText.trim().toLowerCase(),
    type,
    note: '',
    start,
    end,
    url: window.location.href,
    title: document.title,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // 高亮选区
  highlightRange(lastRange, annotation.id, type);

  // 发送到 background 持久化
  chrome.runtime.sendMessage(
    { action: 'saveAnnotation', annotation },
    (response) => {
      if (chrome.runtime.lastError) {
        console.warn('[ELT] save error:', chrome.runtime.lastError);
      }
    }
  );
}

// ===== 高亮渲染 =====
function highlightRange(range, id, type) {
  try {
    const span = document.createElement('span');
    span.className = `ann-${type}`;
    span.dataset.annId = id;
    span.title = `[${type}] ${range.toString().trim()}`;

    range.surroundContents(span);
  } catch (e) {
    // surroundContents 在跨行时可能失败，简单忽略
    console.warn('[ELT] highlight error:', e.message);
  }
}

// ===== 接收 background 消息 =====
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.action) {
    case 'getSelection':
      sendResponse({ text: window.getSelection()?.toString() || '' });
      break;
    case 'toggleEnabled':
      enabled = msg.value;
      if (!enabled) hideToolbar();
      sendResponse({ enabled });
      break;
    case 'getAnnotations':
      // 返回页面中所有高亮的标注
      const anns = document.querySelectorAll('[data-ann-id]');
      const ids = Array.from(anns).map((el) => el.dataset.annId);
      sendResponse({ ids });
      break;
  }
  return true;
});

// ===== 启动 =====
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
