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
  return /[A-Za-z0-9À-ɏͰ-Ͽ'\-–]/.test(char);
}

function isPunctBoundary(char) {
  if (typeof char !== 'string' || char.length === 0) return false;
  return /[,.;:?!()\[\]{}<>"「」『』【】《》‘’“”—–]/.test(char);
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

// ===== AI 分析 — 上下文提取工具 =====

/**
 * 从标注元素向上查找到最近的块级容器（段落、div 等）
 * @param {HTMLElement} spanEl 标注 <span> 元素
 * @returns {HTMLElement|null}
 */
function findContextElement(spanEl) {
  const blockTags = ['P', 'DIV', 'ARTICLE', 'SECTION', 'LI', 'BLOCKQUOTE', 'TD', 'TH',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6'];
  let el = spanEl.parentElement;
  while (el && el !== document.body) {
    if (blockTags.includes(el.tagName)) return el;
    el = el.parentElement;
  }
  return null;
}

/**
 * 通过 DOM TreeWalker 精确定位标注在段落中的位置，扩展到所在句子
 * @param {HTMLElement} spanEl
 * @returns {string} 包含标注的完整句子
 */
function getContainingSentence(spanEl) {
  const contextEl = findContextElement(spanEl);
  if (!contextEl) return spanEl.textContent.trim();

  // 用 TreeWalker 遍历 contextEl 内的所有文本节点，构建全文并定位标注位置
  let fullText = '';
  let annStart = -1;
  let annEnd = -1;

  const walker = document.createTreeWalker(contextEl, NodeFilter.SHOW_TEXT, null, false);
  let node;
  while ((node = walker.nextNode())) {
    const text = node.textContent;
    const startPos = fullText.length;
    fullText += text;

    // 该文本节点是否在标注 span 内
    if (spanEl.contains(node.parentNode)) {
      if (annStart === -1) annStart = startPos;
      annEnd = startPos + text.length;
    }
  }

  // 未找到标注位置 → 回退
  if (annStart < 0) return spanEl.textContent.trim();

  // 向前扩展到句子开头
  const sEnd = /[.!?]/;
  let s = annStart;
  while (s > 0 && !sEnd.test(fullText[s - 1])) s--;
  // 跳过标点后的空白
  while (s < fullText.length && /\s/.test(fullText[s])) s++;

  // 向后扩展到句子结尾
  let e = annEnd;
  while (e < fullText.length && !sEnd.test(fullText[e])) e++;
  if (e < fullText.length) e++; // 包含标点

  const sentence = fullText.slice(s, e).trim();
  return sentence || spanEl.textContent.trim();
}

/**
 * 获取标注所在的段落上下文（含截断）
 * @param {HTMLElement} spanEl
 * @param {number} [maxLen=400] 最大字符数
 * @returns {string}
 */
function getContextParagraph(spanEl, maxLen = 400) {
  const contextEl = findContextElement(spanEl);
  if (!contextEl) return spanEl.textContent.trim();

  const fullText = contextEl.textContent.trim();
  const myText = spanEl.textContent.trim();

  if (fullText.length <= maxLen) return fullText;

  // 超长 → 以标注为中心截断
  const idx = fullText.indexOf(myText);
  if (idx < 0) return fullText.slice(0, maxLen) + '...';

  const half = Math.floor((maxLen - 3) / 2);
  let s = Math.max(0, idx - half);
  let e = Math.min(fullText.length, idx + myText.length + half);

  let result = fullText.slice(s, e).trim();
  if (s > 0) result = '...' + result;
  if (e < fullText.length) result += '...';

  return result;
}

/**
 * 收集标注所在句子内的完整上下文（单次 TreeWalker 遍历）
 * 返回句子文本、段落上下文、句子内所有标注文本（从左到右）
 * @param {HTMLElement} spanEl
 * @returns {{ sentenceText: string, contextText: string|null, annotations: string[] }}
 */
function collectAnnotationContext(spanEl) {
  const contextEl = findContextElement(spanEl);
  if (!contextEl) {
    return {
      sentenceText: spanEl.textContent.trim(),
      contextText: null,
      annotations: [spanEl.textContent.trim()],
    };
  }

  const type = spanEl.className.replace('ann-', '');
  const thisAnnId = spanEl.dataset.annId;

  // 一次遍历：构建全文 + 记录所有标注的字符偏移
  let fullText = '';
  const annEntries = [];
  let thisAnnStart = -1, thisAnnEnd = -1;

  const walker = document.createTreeWalker(contextEl, NodeFilter.SHOW_TEXT, null, false);
  let node;
  while ((node = walker.nextNode())) {
    const text = node.textContent;
    const startPos = fullText.length;
    fullText += text;

    // 检查该文本节点是否在某个标注 span 内
    let annParent = node.parentNode;
    while (annParent && annParent !== contextEl) {
      if (annParent.nodeType === 1 && annParent.hasAttribute('data-ann-id')) {
        const annId = annParent.dataset.annId;
        const annText = annParent.textContent.trim();
        const existing = annEntries.find(e => e.id === annId);
        if (existing) {
          existing.end = startPos + text.length;
        } else {
          annEntries.push({ id: annId, text: annText, start: startPos, end: startPos + text.length });
        }
        if (annId === thisAnnId) {
          if (thisAnnStart === -1) thisAnnStart = startPos;
          thisAnnEnd = startPos + text.length;
        }
        break;
      }
      annParent = annParent.parentNode;
    }
  }

  // 找不到当前标注 → 回退
  if (thisAnnStart < 0) {
    return {
      sentenceText: spanEl.textContent.trim(),
      contextText: fullText.trim(),
      annotations: [spanEl.textContent.trim()],
    };
  }

  // 检测 <br> 分隔：若 contextEl 内有多行，将范围缩窄到标注所在行
  const brs = contextEl.querySelectorAll('br');
  if (brs.length > 0 && thisAnnStart > 0) {
    // 用 SHOW_ALL TreeWalker 定位所有 <br> 在 fullText 中的位置
    const brPositions = [0];
    let walkPos = 0;
    const allWalker = document.createTreeWalker(contextEl, NodeFilter.SHOW_ALL, {
      acceptNode(n) {
        if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        if (n.nodeType === Node.ELEMENT_NODE && n.tagName === 'BR') return NodeFilter.FILTER_ACCEPT;
        return NodeFilter.FILTER_SKIP;
      },
    }, false);
    let n;
    while ((n = allWalker.nextNode())) {
      if (n.nodeType === Node.TEXT_NODE) {
        walkPos += n.textContent.length;
      } else if (n.tagName === 'BR') {
        brPositions.push(walkPos);
      }
    }
    brPositions.push(fullText.length);

    // 找到标注所在的行区间
    for (let i = 0; i < brPositions.length - 1; i++) {
      if (thisAnnStart >= brPositions[i] && thisAnnStart < brPositions[i + 1]) {
        const offset = brPositions[i];
        const sectionText = fullText.slice(offset, brPositions[i + 1]);
        // 仅当本行有实质内容时才缩窄范围
        if (sectionText.trim().length > 0) {
          fullText = sectionText;
          thisAnnStart -= offset;
          thisAnnEnd -= offset;
          annEntries.forEach(e => { e.start -= offset; e.end -= offset; });
        }
        break;
      }
    }
  }

  // 确定句子边界
  let sentenceStart, sentenceEnd;

  // 智能句尾检测：`. ! ?` 但 `.` 后跟小写/数字不算（如 "1.x", "e.g."）
  function isSentenceEndChar(text, pos) {
    const ch = text[pos];
    if (ch === '!' || ch === '?') return true;
    if (ch !== '.') return false;
    let next = pos + 1;
    while (next < text.length && /\s/.test(text[next])) next++;
    if (next >= text.length) return true;
    // 句点后跟小写字母或数字 → 缩写/版本号；其余（大写、emoji、符号等）→ 真句尾
    return !/[a-z0-9]/.test(text[next]);
  }

  if (type === 'sentence') {
    // 长难句：标注本身就是一个句子
    sentenceStart = thisAnnStart;
    sentenceEnd = thisAnnEnd;
  } else {
    // 单词/词组：扩展到所在句子边界
    sentenceStart = thisAnnStart;
    while (sentenceStart > 0 && !isSentenceEndChar(fullText, sentenceStart - 1)) sentenceStart--;
    while (sentenceStart < fullText.length && /\s/.test(fullText[sentenceStart])) sentenceStart++;

    sentenceEnd = thisAnnEnd;
    while (sentenceEnd < fullText.length && !isSentenceEndChar(fullText, sentenceEnd)) sentenceEnd++;
    if (sentenceEnd < fullText.length) sentenceEnd++;
  }

  const sentenceText = fullText.slice(sentenceStart, sentenceEnd).trim();

  // 收集句子内的所有标注文本（去重 + 按左到右排序）
  const annotations = annEntries
    .filter(ann => ann.start >= sentenceStart && ann.end <= sentenceEnd)
    .sort((a, b) => a.start - b.start)
    .map(ann => ann.text)
    .filter((text, idx, arr) => arr.indexOf(text) === idx);

  // 段落全文（当段落即句子时设为 null，避免输出无聊的 context:）
  const paraText = fullText.trim();
  const contextText = (paraText !== sentenceText) ? paraText : null;

  return {
    sentenceText,
    contextText,
    annotations: annotations.length > 0 ? annotations : [spanEl.textContent.trim()],
  };
}

// ===== AI 分析 — 悬浮按钮组件 =====

let _aiButton = null;          // 按钮 DOM 元素
let _aiButtonTimer = null;     // mouseleave 延迟隐藏计时器
let _currentAnnEl = null;      // 当前悬停的标注元素

/**
 * 创建 AI 分析悬浮按钮（单例）
 * @returns {HTMLElement}
 */
function createAiButton() {
  if (_aiButton && _aiButton.isConnected) return _aiButton;

  const btn = document.createElement('div');
  btn.id = '__elt_ai_btn';
  btn.className = 'ai-btn';
  btn.textContent = 'AI 分析';

  // 鼠标进入按钮 → 取消隐藏计时器
  btn.addEventListener('mouseenter', () => {
    clearTimeout(_aiButtonTimer);
  });

  // 鼠标离开按钮 → 延迟隐藏
  btn.addEventListener('mouseleave', () => {
    scheduleHideAiButton();
  });

  // 点击 → AI 分析（实际逻辑在 handleAiAnalysis 中）
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (_currentAnnEl) {
      handleAiAnalysis(_currentAnnEl);
    }
  });

  document.documentElement.appendChild(btn);
  _aiButton = btn;
  return btn;
}

/**
 * 在标注元素附近显示 AI 按钮
 * @param {HTMLElement} spanEl
 */
function showAiButton(spanEl) {
  clearTimeout(_aiButtonTimer);
  _currentAnnEl = spanEl;

  const btn = createAiButton();
  const rect = spanEl.getBoundingClientRect();

  // 定位：标注下方居中
  btn.style.left = `${Math.max(0, rect.left + rect.width / 2 - 32)}px`;
  btn.style.top = `${rect.bottom + 4}px`;
  btn.className = 'ai-btn';
  btn.textContent = 'AI 分析';
  btn.style.display = 'block';
}

/**
 * 计划延迟隐藏 AI 按钮（鼠标从标注/按钮上移开时）
 */
function scheduleHideAiButton() {
  clearTimeout(_aiButtonTimer);
  _aiButtonTimer = setTimeout(() => {
    if (_aiButton) {
      _aiButton.style.display = 'none';
    }
    _currentAnnEl = null;
  }, 200);
}

/**
 * 清除 AI 按钮的引用（DOM 元素由使用者移除）
 */
function disposeAiButton() {
  clearTimeout(_aiButtonTimer);
  if (_aiButton && _aiButton.isConnected) {
    _aiButton.remove();
  }
  _aiButton = null;
  _currentAnnEl = null;
}

// ===== AI 分析核心逻辑 =====

/**
 * 处理 AI 分析：收集上下文 → 调用后端 API → 渲染结果弹窗
 * @param {HTMLElement} spanEl 标注 <span> 元素
 */
function handleAiAnalysis(spanEl) {
  const type = spanEl.className.replace('ann-', '');
  const ctx = collectAnnotationContext(spanEl);

  // 1. 按钮进入 loading 状态
  setAiButtonLoading(true);

  // 2. 组装 API 请求参数
  const apiParams = {
    context: ctx.sentenceText,
    toBeExplainedList: ctx.annotations,
    toBeExplainedSentence: type === 'sentence' ? ctx.sentenceText : '',
  };

  // 3. 调用后端 API
  ELT_API.callAiAnalyze(apiParams)
    .then((analysis) => {
      // 成功 → 隐藏按钮，渲染弹窗
      hideAiButton();
      showAiResultModal(analysis, spanEl);
    })
    .catch((err) => {
      // 失败 → 显示错误提示
      const msg = err.message || 'AI 分析请求失败';
      showButtonFeedback('✗ ' + msg, 'failed');
    })
    .finally(() => {
      setAiButtonLoading(false);
    });
}

/**
 * 设置 AI 按钮 loading 状态
 * @param {boolean} loading
 */
function setAiButtonLoading(loading) {
  if (!_aiButton) return;
  if (loading) {
    _aiButton.textContent = '分析中...';
    _aiButton.style.pointerEvents = 'none';
    _aiButton.style.opacity = '0.7';
  } else {
    _aiButton.textContent = 'AI 分析';
    _aiButton.style.pointerEvents = '';
    _aiButton.style.opacity = '';
  }
}

/**
 * 隐藏 AI 按钮
 */
function hideAiButton() {
  if (_aiButton) {
    _aiButton.style.display = 'none';
  }
  _currentAnnEl = null;
}

// ===== AI 分析结果弹窗 =====

/** 当前弹窗 overlay 元素 */
let _aiModalOverlay = null;

/**
 * 展示 AI 分析结果弹窗
 * @param {string} analysis AI 返回的 Markdown 文本
 * @param {HTMLElement} spanEl 当前标注元素（用于重试）
 */
function showAiResultModal(analysis, spanEl) {
  closeAiResultModal(); // 关闭已有的

  const overlay = document.createElement('div');
  overlay.id = '__elt_ai_modal_overlay';

  const sections = parseAiAnalysis(analysis);

  overlay.innerHTML = `
    <div id="__elt_ai_modal">
      <div class="ai-modal-header">
        <h2>AI 分析结果</h2>
        <button class="ai-modal-close-btn" id="__elt_ai_modal_close" title="关闭">✕</button>
      </div>
      <div class="ai-modal-body">
        ${renderAiSections(sections)}
      </div>
      <div class="ai-modal-footer">
        <button id="__elt_ai_modal_btn_close">关闭</button>
      </div>
    </div>
  `;

  // 关闭事件
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeAiResultModal();
  });
  overlay.querySelector('#__elt_ai_modal_close').addEventListener('click', closeAiResultModal);
  overlay.querySelector('#__elt_ai_modal_btn_close').addEventListener('click', closeAiResultModal);

  // ESC 键关闭
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { closeAiResultModal(); document.removeEventListener('keydown', onKeyDown); }
  };
  document.addEventListener('keydown', onKeyDown);

  // Anki 复制按钮
  const ankiCopyBtn = overlay.querySelector('.ai-anki-copy-btn');
  if (ankiCopyBtn) {
    ankiCopyBtn.addEventListener('click', () => {
      const pre = ankiCopyBtn.closest('.ai-anki-block').querySelector('pre');
      const text = pre ? pre.textContent : '';
      copyToClipboard(text)
        .then(() => { ankiCopyBtn.textContent = '✓ 已复制'; ankiCopyBtn.className = 'ai-anki-copy-btn copied'; })
        .catch(() => { ankiCopyBtn.textContent = '✗ 复制失败'; ankiCopyBtn.className = 'ai-anki-copy-btn failed'; });
      setTimeout(() => { ankiCopyBtn.textContent = '复制'; ankiCopyBtn.className = 'ai-anki-copy-btn'; }, 2000);
    });
  }

  document.documentElement.appendChild(overlay);
  _aiModalOverlay = overlay;
}

/**
 * 关闭 AI 分析结果弹窗
 */
function closeAiResultModal() {
  if (_aiModalOverlay && _aiModalOverlay.isConnected) {
    _aiModalOverlay.remove();
  }
  _aiModalOverlay = null;
}

/**
 * 解析 AI Markdown 输出，分割为结构化 sections
 * @param {string} analysis
 * @returns {Array<{type: string, title: string, content: string}>}
 */
function parseAiAnalysis(analysis) {
  if (!analysis || typeof analysis !== 'string') {
    return [{ type: 'raw', title: '分析结果', content: analysis || '' }];
  }

  const sections = [];
  const lines = analysis.split('\n');
  let currentType = 'raw';
  let currentTitle = '';
  let currentLines = [];
  let inCodeBlock = false;

  // 尝试按 # Step / # Anki 分割
  function flushSection() {
    const content = currentLines.join('\n').trim();
    if (content) {
      sections.push({ type: currentType, title: currentTitle, content });
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // 处理代码块标记
    if (line.trimStart().startsWith('```')) {
      if (!inCodeBlock) {
        // 开始代码块 → 将之前的内容 flush 为当前 section 的尾部
        // 我们让代码块独立成为一个 section
        flushSection();
        currentType = 'codeblock';
        currentTitle = '';
        currentLines = [];
        inCodeBlock = true;
        continue;
      } else {
        // 结束代码块
        flushSection();
        currentType = 'raw';
        currentTitle = '';
        currentLines = [];
        inCodeBlock = false;
        continue;
      }
    }

    // 检测新的 Step/Anki 标题行（仅在非代码块内）
    if (!inCodeBlock) {
      const stepMatch = line.match(/^#\s+(Step\s+\d|Anki)/i);
      if (stepMatch) {
        flushSection();
        currentType = stepMatch[1].toLowerCase().replace(/\s+/g, '-');
        currentTitle = line.replace(/^#\s+/, '').trim();
        currentLines = [];
        continue;
      }
    }

    currentLines.push(line);
  }

  flushSection();

  // 如果代码块未闭合（无结束 ```），把它作为普通文本
  if (inCodeBlock) {
    sections.push({ type: 'raw', title: '', content: currentLines.join('\n').trim() });
  }

  // 如果没有识别出任何结构化 section，整个作为 raw
  if (sections.length === 0) {
    sections.push({ type: 'raw', title: '分析结果', content: analysis });
  }

  return sections;
}

/**
 * 渲染 AI sections 为 HTML
 * @param {Array} sections
 * @returns {string}
 */
function renderAiSections(sections) {
  if (!sections || sections.length === 0) {
    return '<div class="ai-modal-loading"><div class="ai-spinner"></div><div>解析中...</div></div>';
  }

  return sections.map((section) => {
    switch (section.type) {
      case 'step-1':
      case 'step-1-—':
        return renderAiChunkSection(section.content, section.title);
      case 'step-2':
      case 'step-2-—':
        return renderAiExplanationSection(section.content, section.title);
      case 'step-3':
      case 'step-3-—':
      case 'anki':
      case 'anki-import':
        return renderAiAnkiSection(section.content, section.title);
      case 'codeblock':
        // 代码块通常属于 Anki 部分，放在 Anki 之后展示
        return renderAiAnkiSection(section.content, 'Anki 卡片');
      default:
        // 尝试智能归类
        const lowerContent = section.content.toLowerCase();
        if (section.content && (lowerContent.includes('chunk') || section.content.includes('━'))) {
          return renderAiChunkSection(section.content, section.title || '词汇语块');
        }
        if (lowerContent.includes('anki') || section.content.includes('```')) {
          return renderAiAnkiSection(section.content, section.title || 'Anki 卡片');
        }
        return renderAiExplanationSection(section.content, section.title || '详细解释');
    }
  }).join('');
}

/**
 * 渲染 Chunk Extraction 部分为表格
 * @param {string} content
 * @param {string} title
 * @returns {string}
 */
function renderAiChunkSection(content, title) {
  if (!content) return '';

  // 尝试解析为表格行（如 "| word | chunk |" 或 "**word** → chunk"）
  let tableRows = '';
  const lines = content.split('\n').filter(l => l.trim());

  // 尝试匹配 Markdown 表格
  const tableLines = lines.filter(l => l.trimStart().startsWith('|'));
  if (tableLines.length >= 2) {
    // 有表格格式
    const rows = [];
    for (let i = 0; i < tableLines.length; i++) {
      const cells = tableLines[i].split('|').filter(c => c.trim());
      // 跳过分隔行（|---|---|）
      if (cells.length > 0 && cells[0].trim().match(/^[-:]+$/)) continue;
      if (cells.length >= 2) {
        rows.push(`<tr><td class="ai-chunk-word">${cells[0].trim()}</td><td class="ai-chunk-phrase">${cells[1].trim()}</td></tr>`);
      }
    }
    if (rows.length > 0) {
      tableRows = `
        <table class="ai-chunk-table">
          <thead><tr><th>词汇</th><th>语块</th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>`;
    }
  } else {
    // 尝试匹配 **word** → chunk 或 word → chunk 模式
    for (const line of lines) {
      const arrowMatch = line.match(/\*\*(.+?)\*\*\s*(?:→|->|—)\s*(.+)/);
      const arrowMatch2 = line.match(/^(.+?)\s*(?:→|->|—)\s*(.+)/);
      if (arrowMatch) {
        tableRows += `<tr><td class="ai-chunk-word">${escapeHtml(arrowMatch[1])}</td><td class="ai-chunk-phrase">${escapeHtml(arrowMatch[2])}</td></tr>`;
      } else if (arrowMatch2 && !line.startsWith('#')) {
        tableRows += `<tr><td class="ai-chunk-word">${escapeHtml(arrowMatch2[1])}</td><td class="ai-chunk-phrase">${escapeHtml(arrowMatch2[2])}</td></tr>`;
      }
    }
  }

  const titleHtml = title ? `<h3 class="ai-modal-section-title">${escapeHtml(title)}</h3>` : '';
  const bodyHtml = tableRows
    ? `<table class="ai-chunk-table"><thead><tr><th>词汇</th><th>语块</th></tr></thead><tbody>${tableRows}</tbody></table>`
    : `<div class="ai-explanation">${renderMarkdownToHtml(content)}</div>`;

  return `<div class="ai-modal-section">${titleHtml}${bodyHtml}</div>`;
}

/**
 * 渲染 Explanation 部分
 * @param {string} content
 * @param {string} title
 * @returns {string}
 */
function renderAiExplanationSection(content, title) {
  if (!content) return '';
  const titleHtml = title ? `<h3 class="ai-modal-section-title">${escapeHtml(title)}</h3>` : '';
  return `<div class="ai-modal-section">${titleHtml}<div class="ai-explanation">${renderMarkdownToHtml(content)}</div></div>`;
}

/**
 * 渲染 Anki 部分
 * @param {string} content
 * @param {string} title
 * @returns {string}
 */
function renderAiAnkiSection(content, title) {
  if (!content) return '';

  // 去掉可能包裹的 ``` 标记
  let cleanContent = content.replace(/^```\w*\n?/gm, '').trim();

  // 如果有 title 且不是 Anki Import 标题，显示
  const titleHtml = (title && !title.toLowerCase().includes('anki'))
    ? `<h3 class="ai-modal-section-title">${escapeHtml(title)}</h3>` : '';

  return `
    <div class="ai-modal-section">
      ${titleHtml}
      <h3 class="ai-modal-section-title">📦 Anki 卡片</h3>
      <div class="ai-anki-block">
        <div class="ai-anki-header">
          <span>anki.txt</span>
          <button class="ai-anki-copy-btn">复制</button>
        </div>
        <pre><code>${escapeHtml(cleanContent)}</code></pre>
      </div>
    </div>`;
}

/**
 * 基础 Markdown → HTML 渲染
 * 支持：**粗体**、行内代码、链接、列表、hr、引用
 * @param {string} text
 * @returns {string}
 */
function renderMarkdownToHtml(text) {
  if (!text) return '';
  let html = escapeHtml(text);

  // 代码块（已由 parseAiAnalysis 分割，但 fallback raw 可能包含）
  html = html.replace(/```[\s\S]*?```/g, (match) => {
    const code = match.replace(/```\w*/g, '').trim();
    return `<pre><code>${escapeHtml(code)}</code></pre>`;
  });

  // 行内代码
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // 水平分隔线
  html = html.replace(/^---+$/gm, '<hr>');

  // 引用
  html = html.replace(/^>\s+(.+)$/gm, '<blockquote>$1</blockquote>');

  // 无序列表
  html = html.replace(/^[*-]\s+(.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');

  // 粗体
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // 换行
  html = html.replace(/\n/g, '<br>');

  return html;
}

/**
 * HTML 转义
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

/**
 * 复制文本到系统剪贴板（优先 Clipboard API，降级到 execCommand）
 * @param {string} text
 * @returns {Promise<void>}
 */
function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  // Fallback: 使用 textarea + execCommand
  return new Promise((resolve, reject) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * 显示按钮反馈状态（成功/失败）
 * @param {string} label 临时文本
 * @param {'copied'|'failed'} state CSS 类名
 */
function showButtonFeedback(label, state) {
  if (!_aiButton) return;
  const oldClass = _aiButton.className;
  _aiButton.className = `ai-btn ${state}`;
  _aiButton.textContent = label;
  _aiButton.style.display = 'block';

  // 1.5 秒后恢复
  setTimeout(() => {
    if (_aiButton) {
      _aiButton.className = 'ai-btn';
      _aiButton.textContent = 'AI 分析';
      // 如果鼠标已离开，延迟后隐藏
      scheduleHideAiButton();
    }
  }, 1500);
}

// ===== 标注 Hover 事件处理 =====

/**
 * 鼠标进入标注元素 → 显示 AI 分析按钮
 * 使用捕获阶段事件代理（mouseenter 不冒泡，需捕获）
 */
function onAnnotationEnter(e) {
  if (!enabled) return;
  const spanEl = e.target.closest('[data-ann-id]');
  if (!spanEl) return;
  showAiButton(spanEl);
}

/**
 * 鼠标离开标注元素 → 延迟隐藏 AI 按钮
 */
function onAnnotationLeave(e) {
  if (!enabled) return;
  const spanEl = e.target.closest('[data-ann-id]');
  if (!spanEl) return;
  scheduleHideAiButton();
}

// ===== 初始化 =====
function init() {
  document.addEventListener('mouseup', onMouseUp);

  // 标注悬停 → AI 分析按钮（事件代理）
  document.addEventListener('mouseenter', onAnnotationEnter, true);
  document.addEventListener('mouseleave', onAnnotationLeave, true);

  // 滚动时隐藏 AI 按钮
  window.addEventListener('scroll', () => {
    if (_aiButton && _aiButton.style.display !== 'none') {
      scheduleHideAiButton();
    }
  }, true);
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
    const text = range.toString().trim();
    if (!text) return false;

    const span = document.createElement('span');
    span.className = `ann-${type}`;
    span.dataset.annId = id;
    span.title = `[${type}] ${text}`;

    // 用 extractContents + insertNode 替代 surroundContents，
    // 解决跨多 TextNode 选区的兼容问题
    const fragment = range.extractContents();
    span.appendChild(fragment);
    range.insertNode(span);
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
