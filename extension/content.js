/**
 * Content Script — 文本选择自动标注
 *
 * 工作流程:
 *   划词/双击 → 词边界扩展 → inferType 自动检测类型 → 静默标注（高亮 + 持久化）
 *   双击已有标注 → 类型选择气泡（可切换类型 / 删除）
 */

// ===== 状态 =====
let enabled = true;
let _dblClickFlag = false; // 双击标记，防止 mouseup 重复标注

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

/**
 * 根据选中文本推断标注类型
 * 规则：1词→生词，6+词→长难句，3-5词+句末标点→长难句，其余→词组
 * @param {string} text
 * @returns {'word'|'phrase'|'sentence'}
 */
function inferType(text) {
  const trimmed = text.trim();
  const wordPattern = /[A-Za-z]+(?:[''-][A-Za-z]+)*/g;
  const words = trimmed.match(wordPattern);
  if (!words || words.length <= 1) return 'word';
  // 6+ 词 → 长难句（足够长，大概率是句子）
  if (words.length >= 6) return 'sentence';
  // 3-5 词且以句末标点结尾 → 短句（如 "I love you."）
  if (words.length >= 3 && /[.?!;:。！？；）」』】》"'）]$/.test(trimmed)) return 'sentence';
  return 'phrase';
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
 * 将 DOM Range 扩展到完整句子边界
 *
 * 策略：以选区所在 TextNode 为范围，向前找第一个 `.!?`（或到文本开头），
 * 向后找第一个 `.!?`（或到文本末尾），然后直接 setStart/setEnd。
 * 不依赖 TreeWalker 跨节点行走，只操作同一个 TextNode。
 * @param {Range} range
 * @returns {Range}
 */
function expandRangeToSentence(range) {
  const expanded = range.cloneRange();
  const sEnd = /[.!?]/;

  // start/end 必须在同一个 TextNode 内才能扩展
  if (expanded.startContainer !== expanded.endContainer ||
      expanded.startContainer.nodeType !== Node.TEXT_NODE) {
    return expanded;
  }

  const text = expanded.startContainer.textContent;

  // —— 向前扩展 start 到上一个句首标点之后（或文本开头）——
  let s = expanded.startOffset;
  while (s > 0 && !sEnd.test(text[s - 1])) s--;
  if (s > 0) {
    // 停在标点上，跳过标点和后面的空白
    let after = s; // s 指向标点位置
    while (after < text.length && /\s/.test(text[after])) after++;
    s = after;
  }
  expanded.setStart(expanded.startContainer, s);

  // —— 向后扩展 end 到下一个句尾标点之后（或文本末尾）——
  let e = expanded.endOffset;
  while (e < text.length && !sEnd.test(text[e])) e++;
  if (e < text.length) {
    e++; // 包含标点
  }
  expanded.setEnd(expanded.endContainer, e);

  // 去掉末尾空白
  const trimmedText = expanded.toString();
  const trimmed = trimmedText.trimEnd();
  if (trimmed.length < trimmedText.length) {
    expanded.setEnd(expanded.endContainer, expanded.startOffset + trimmed.length);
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
  document.addEventListener('mouseup', onMouseUp);
}

// ===== 鼠标事件 — 划词自动静默标注 =====
function onMouseUp(e) {
  if (!enabled) return;
  // 双击触发的 mouseup 不重复标注
  if (_dblClickFlag) return;

  setTimeout(() => {
    const selection = window.getSelection();
    const text = selection.toString().trim();
    if (!text) return;

    try {
      const range = selection.getRangeAt(0);
      if (!range) return;

      // 选区已包含现有标注 → 跳过（防重复）
      if (isInsideAnnotation(range)) return;

      const expandedRange = expandRangeToWords(range);
      const expandedText = expandedRange.toString().trim();
      if (!expandedText) return;

      const type = inferType(expandedText);
      doAnnotation(type, expandedRange, expandedText);
    } catch (err) {
      console.warn('[ELT] mouseup annotate error:', err.message);
    }
  }, 10);
}

// ===== 创建标注（核心逻辑，供工具栏和双击共用）=====
function doAnnotation(type, range, text) {
  if (!range || !text) return null;

  let finalRange = range.cloneRange();
  let finalText = text;
  let sentenceBackup = null; // 句子回退用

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
      // 备份原始选中范围，句子扩展高亮失败时回退
      sentenceBackup = finalRange.cloneRange();
      // 扩展到句子边界（DOM 级别 TreeWalker）
      finalRange = expandRangeToSentence(finalRange);
      finalText = finalRange.toString().trim();
      // 如果扩展后为空或和原文本一样，说明没找到句子边界，回退
      if (!finalText || finalText === text.trim()) {
        finalRange = sentenceBackup;
        finalText = text.trim();
        sentenceBackup = null;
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

  // 高亮选区（句子扩展高亮失败时回退到原始选区）
  const highlightOk = highlightRange(finalRange, annotation.id, type);
  if (!highlightOk && type === 'sentence' && sentenceBackup) {
    highlightRange(sentenceBackup, annotation.id, type);
  }

  // 发送到 background 持久化
  chrome.runtime.sendMessage(
    { action: 'saveAnnotation', annotation },
    (response) => {
      if (chrome.runtime.lastError) {
        console.warn('[ELT] save error:', chrome.runtime.lastError);
      }
    }
  );

  return annotation;
}

// ===== 高亮渲染（成功返回 true，失败返回 false）=====
function highlightRange(range, id, type) {
  try {
    const span = document.createElement('span');
    span.className = `ann-${type}`;
    span.dataset.annId = id;
    span.title = `[${type}] ${range.toString().trim()}`;

    range.surroundContents(span);
    return true;
  } catch (e) {
    console.warn('[ELT] highlight error:', e.message);
    return false;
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

// ===== 检测选区是否落入已有标注范围 =====
function isInsideAnnotation(range) {
  const check = (node) => {
    while (node && node !== document.body) {
      if (node.nodeType === 1 && node.hasAttribute('data-ann-id')) return true;
      node = node.parentNode;
    }
    return false;
  };
  return check(range.startContainer) || check(range.endContainer);
}

// ===== 双击自动标注（已有标注→编辑气泡，非标注→静默标注）=====
document.addEventListener('dblclick', (e) => {
  _dblClickFlag = true;
  setTimeout(() => { _dblClickFlag = false; }, 300);

  if (!enabled) return;

  // 双击已有标注 → 类型选择气泡
  const spanEl = e.target.closest('[data-ann-id]');
  if (spanEl) {
    showTypeChanger(spanEl);
    return;
  }

  // 双击非标注文本 → 自动标注
  const selection = window.getSelection();
  const text = selection.toString().trim();
  if (!text) return;

  try {
    const range = selection.getRangeAt(0);
    if (!range) return;

    // 选区与现有标注重叠 → 跳过
    if (isInsideAnnotation(range)) return;

    const expandedRange = expandRangeToWords(range);
    const expandedText = expandedRange.toString().trim();
    if (!expandedText) return;

    const type = inferType(expandedText);
    doAnnotation(type, expandedRange, expandedText);
  } catch (err) {
    console.warn('[ELT] dblclick annotate error:', err.message);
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
