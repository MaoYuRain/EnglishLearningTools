/**
 * Content Script — 注入标注 UI，处理文本选择交互
 *
 * 工作流程:
 *   选中文本 → 词边界扩展 → 浮动工具栏出现 → 点击标注类型 → 类型感知裁剪/扩展 → 高亮 + 持久化
 */

// ===== 状态 =====
let toolbar = null;
let lastRange = null;
let lastText = '';
let enabled = true;

// ===== 字符分类工具（与 annotator.js 保持一致，供 DOM 操作使用）=====

function isWordChar(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[A-Za-z0-9À-ɏͰ-Ͽ'\-—]/.test(char);
}

function isPunctBoundary(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[,.;:?!()\[\]{}<>"「」『』【】《》‘’“”]/.test(char);
}

function countWords(text) {
  if (!text || typeof text !== 'string') return 0;
  const matches = text.match(/[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/g);
  return matches ? matches.length : 0;
}

function clipToNWords(text, n) {
  const trimmed = text.trim();
  if (!trimmed || n < 1) return '';

  const wordPattern = /[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/g;
  const words = [];
  let match;
  while ((match = wordPattern.exec(trimmed)) !== null) {
    words.push({ word: match[0], index: match.index });
    if (words.length >= n) break;
  }

  if (words.length === 0) return '';

  let endIndex = words[0].index + words[0].word.length;
  for (let i = 1; i < words.length; i++) {
    const between = trimmed.slice(
      words[i - 1].index + words[i - 1].word.length,
      words[i].index
    );
    if (isPunctBoundary(between.trim())) break;
    endIndex = words[i].index + words[i].word.length;
  }

  return trimmed.slice(0, endIndex);
}

function findSentenceOffsets(fullText, start, end) {
  const len = fullText.length;
  start = Math.max(0, start);
  end = Math.min(len, end);
  if (start >= end) return { start, end };

  const sentenceEndChars = /[.!?]/;

  let s = start;
  while (s > 0 && !sentenceEndChars.test(fullText[s - 1])) s--;
  while (s < len && /\s/.test(fullText[s])) s++;

  let e = end;
  while (e < len && !sentenceEndChars.test(fullText[e])) e++;
  if (e < len) e++;

  while (e > s && /\s/.test(fullText[e - 1])) e--;

  return { start: s, end: e };
}

// ===== DOM Range 工具 =====

/**
 * 将 DOM Range 扩展到完整词边界
 * 步骤：① 跳过首尾空白 ② 跳过首尾非单词字符 ③ 扩展至单词边界
 * @param {Range} range 原始选区 Range
 * @returns {Range} 扩展后的 Range（若扩展失败则返回原始 range 的 clone）
 */
function expandRangeToWords(range) {
  const expanded = range.cloneRange();

  try {
    // --- 扩展起始位置 ---
    if (expanded.startContainer.nodeType === Node.TEXT_NODE) {
      const text = expanded.startContainer.textContent;
      let off = expanded.startOffset;

      // ① 跳过前导空白
      while (off < text.length && /\s/.test(text[off])) off++;
      // ② 跳过前导非单词字符
      while (off < text.length && !isWordChar(text[off])) off++;
      // ③ 向后扩展到词首
      while (off > 0 && isWordChar(text[off - 1])) off--;

      expanded.setStart(expanded.startContainer, off);
    }

    // --- 扩展结束位置 ---
    if (expanded.endContainer.nodeType === Node.TEXT_NODE) {
      const text = expanded.endContainer.textContent;
      let off = expanded.endOffset;

      // ① 跳过后缀空白
      while (off > 0 && /\s/.test(text[off - 1])) off--;
      // ② 跳过后缀非单词字符
      while (off > 0 && !isWordChar(text[off - 1])) off--;
      // ③ 向前扩展到词尾
      while (off < text.length && isWordChar(text[off])) off++;

      expanded.setEnd(expanded.endContainer, off);
    }
  } catch (e) {
    console.warn('[ELT] expandRangeToWords error:', e.message);
    return range.cloneRange();
  }

  return expanded;
}

/**
 * 将 Range 裁剪到第一个单词
 * 如果选区已覆盖多个词，保留第一个完整单词
 * @param {Range} range
 * @returns {Range}
 */
function clipRangeToFirstWord(range) {
  const text = range.toString();
  const trimmed = text.trim();
  const match = trimmed.match(/^[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/);
  if (!match || match[0] === trimmed) return range;

  const firstWord = match[0];
  return clipRangeToPrefix(range, firstWord);
}

/**
 * 将 Range 裁剪到最多 N 个单词（遇标点边界停止）
 * @param {Range} range
 * @param {number} n
 * @returns {Range}
 */
function clipRangeToWordCount(range, n) {
  const text = range.toString();
  const clipped = clipToNWords(text, n);
  if (clipped === text.trim()) return range;
  return clipRangeToPrefix(range, clipped);
}

/**
 * 将 Range 裁剪到前若干个字符匹配的前缀
 * 在 range 的文本节点中步行，找到前缀对应的 DOM 位置
 * @param {Range} range
 * @param {string} prefix
 * @returns {Range}
 */
function clipRangeToPrefix(range, prefix) {
  if (!prefix) return range;

  const newRange = range.cloneRange();
  const startContainer = range.startContainer;
  const startOffset = range.startOffset;

  // 从 startContainer 的 startOffset 开始，向前步行 prefix.length 个字符
  let remaining = prefix.length;

  if (startContainer.nodeType === Node.TEXT_NODE) {
    const textLen = startContainer.textContent.length - startOffset;
    if (remaining <= textLen) {
      newRange.setEnd(startContainer, startOffset + remaining);
      return newRange;
    }
    remaining -= textLen;

    // 遍历后续兄弟文本节点
    let node = startContainer.nextSibling;
    while (node && remaining > 0) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent;
        if (remaining <= text.length) {
          newRange.setEnd(node, remaining);
          return newRange;
        }
        remaining -= text.length;
      }
      node = node.nextSibling;
    }
  }

  // 如果步行失败（跨元素等复杂情况），回退到文本匹配
  return range;
}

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
  if (toolbar.contains(e.target)) return;

  setTimeout(() => {
    const selection = window.getSelection();
    const text = selection.toString().trim();

    if (!text || text.length === 0) {
      hideToolbar();
      return;
    }

    const range = selection.getRangeAt(0);
    if (!range) {
      hideToolbar();
      return;
    }

    // 扩展到词边界
    const expandedRange = expandRangeToWords(range);
    const expandedText = expandedRange.toString().trim();

    if (!expandedText) {
      hideToolbar();
      return;
    }

    lastRange = expandedRange;
    lastText = expandedText;

    // 计算工具栏位置
    const rect = expandedRange.getBoundingClientRect();
    const toolbarX = rect.left + rect.width / 2 - 80;
    const toolbarY = rect.top - 44;

    showToolbar(
      Math.max(4, toolbarX),
      Math.max(4, toolbarY)
    );
  }, 10);
}

function onMouseDown(e) {
  if (toolbar && toolbar.contains(e.target)) return;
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

  let finalRange = lastRange.cloneRange();
  let finalText = lastText;

  // 按类型进行裁剪/扩展
  switch (type) {
    case 'word': {
      // 保证正好 1 个完整单词
      const wordCount = countWords(finalText);
      if (wordCount > 1) {
        finalRange = clipRangeToFirstWord(finalRange);
        finalText = finalRange.toString().trim();
      }
      break;
    }
    case 'phrase': {
      // 最多 4 个单词，遇标点边界停止
      const wordCount = countWords(finalText);
      if (wordCount > 4) {
        finalRange = clipRangeToWordCount(finalRange, 4);
        finalText = finalRange.toString().trim();
      }
      // 即使 <= 4 词，也需确保没有跨越标点
      const clipped = clipToNWords(finalText, 4);
      if (clipped !== finalText) {
        finalRange = clipRangeToPrefix(finalRange, clipped);
        finalText = clipped;
      }
      break;
    }
    case 'sentence': {
      // 扩展到句子边界
      const fullText = document.body.innerText;
      // 计算 finalRange 对应的全文偏移
      const rawText = document.body.innerText;
      const idx = rawText.indexOf(finalText);
      if (idx >= 0) {
        const offsets = findSentenceOffsets(rawText, idx, idx + finalText.length);
        finalText = rawText.slice(offsets.start, offsets.end);
        // 句子文本可能跨多个元素，surroundContents 可能失败（让异常捕获处理）
      }
      break;
    }
  }

  // 计算全文偏移
  const rawText = document.body.innerText;
  const idx = rawText.indexOf(finalText);
  const start = idx >= 0 ? idx : 0;
  const end = start + finalText.length;

  const annotation = {
    id: crypto.randomUUID(),
    text: finalText,
    normalizedText: finalText.toLowerCase(),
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
  highlightRange(finalRange, annotation.id, type);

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
    console.warn('[ELT] highlight error:', e.message);
  }
}

// ===== 双击修改标注类型 =====

/**
 * 显示标注类型选择气泡
 * @param {HTMLElement} spanEl 被双击的高亮 span 元素
 */
function showTypeChanger(spanEl) {
  const annId = spanEl.dataset.annId;
  const currentType = spanEl.className.replace('ann-', '');
  const rect = spanEl.getBoundingClientRect();

  // 移除已有的选择器
  const existing = document.getElementById('__elt_type_changer');
  if (existing) existing.remove();

  const changer = document.createElement('div');
  changer.id = '__elt_type_changer';
  changer.style.cssText = `
    position: fixed; z-index: 2147483647;
    left: ${rect.left}px; top: ${rect.top - 48}px;
    background: #333; border-radius: 6px;
    padding: 6px 8px; display: flex; gap: 4px;
    box-shadow: 0 2px 10px rgba(0,0,0,0.3);
    font-family: sans-serif;
  `;

  const types = [
    { type: 'word', label: '生词' },
    { type: 'phrase', label: '词组' },
    { type: 'sentence', label: '长难句' },
  ];

  types.forEach(({ type, label }) => {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.dataset.type = type;
    btn.style.cssText = `
      border: none; border-radius: 4px; padding: 4px 10px;
      cursor: pointer; font-size: 13px; color: #fff;
      background: ${type === currentType ? '#666' : '#555'};
    `;
    btn.addEventListener('mouseenter', () => { btn.style.background = '#777'; });
    btn.addEventListener('mouseleave', () => { btn.style.background = type === currentType ? '#666' : '#555'; });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      changeAnnotationType(annId, spanEl, type);
      changer.remove();
    });
    changer.appendChild(btn);
  });

  // 删除按钮
  const delBtn = document.createElement('button');
  delBtn.textContent = '删除';
  delBtn.style.cssText = `
    border: none; border-radius: 4px; padding: 4px 10px;
    cursor: pointer; font-size: 13px; color: #fff;
    background: #c0392b; margin-left: 4px;
  `;
  delBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteAnnotation(annId, spanEl);
    changer.remove();
  });
  changer.appendChild(delBtn);

  document.documentElement.appendChild(changer);

  // 点击其他地方关闭
  setTimeout(() => {
    document.addEventListener('click', closeTypeChanger, { once: true });
  }, 0);

  function closeTypeChanger(e) {
    if (changer && !changer.contains(e.target)) {
      changer.remove();
    }
  }
}

/**
 * 修改标注类型
 * @param {string} annId
 * @param {HTMLElement} spanEl
 * @param {string} newType
 */
function changeAnnotationType(annId, spanEl, newType) {
  // 更新 DOM
  ['ann-word', 'ann-phrase', 'ann-sentence'].forEach((cls) => {
    spanEl.classList.remove(cls);
  });
  spanEl.classList.add(`ann-${newType}`);
  spanEl.title = `[${newType}] ${spanEl.textContent.trim()}`;

  // 更新 storage
  chrome.storage.local.get('annotations', (result) => {
    const all = result.annotations || {};
    for (const url of Object.keys(all)) {
      const anns = all[url];
      const found = anns.find((a) => a.id === annId);
      if (found) {
        found.type = newType;
        found.updatedAt = new Date().toISOString();
        break;
      }
    }
    chrome.storage.local.set({ annotations: all });
  });
}

/**
 * 删除标注
 * @param {string} annId
 * @param {HTMLElement} spanEl
 */
function deleteAnnotation(annId, spanEl) {
  // 从 DOM 移除高亮
  const parent = spanEl.parentNode;
  if (parent) {
    const textNode = document.createTextNode(spanEl.textContent);
    parent.replaceChild(textNode, spanEl);
    parent.normalize(); // 合并相邻文本节点
  }

  // 从 storage 删除
  chrome.storage.local.get('annotations', (result) => {
    const all = result.annotations || {};
    for (const url of Object.keys(all)) {
      all[url] = all[url].filter((a) => a.id !== annId);
      if (all[url].length === 0) delete all[url];
    }
    chrome.storage.local.set({ annotations: all });
  });
}

// ===== 注册双击事件（委托监听）=====
document.addEventListener('dblclick', (e) => {
  const spanEl = e.target.closest('[data-ann-id]');
  if (spanEl && enabled) {
    showTypeChanger(spanEl);
  }
});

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
