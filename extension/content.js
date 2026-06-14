/**
 * Content Script — 文本选择自动标注
 *
 * 工作流程:
 *   划词/双击 → 词边界扩展 → inferType 自动检测类型 → 静默标注（高亮 + 持久化）
 *   双击已有标注 → 类型选择气泡（可切换类型 / 删除）
 */

// ===== 状态 =====
let enabled = false; // 默认关闭，用户在 popup 中手动开启
let _dblClickFlag = false; // 双击标记，防止 mouseup 重复标注
const _analysisState = new Map(); // annId -> { status: 'analyzing'|'done'|'error', result?, error? }
let _toastTimer = null;
let _annotationWatcher = null; // ankiuser.net/study 翻卡检测 MutationObserver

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

  // 点击 → AI 分析（根据分析状态决定行为）
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!_currentAnnEl) return;
    const annId = _currentAnnEl.dataset.annId;
    const state = annId ? _analysisState.get(annId) : null;
    if (state?.status === 'done' && state.result) {
      // 已有缓存 → 直接展示结果
      closeAiResultModal();
      showCachedResultModal(state.result, _currentAnnEl);
    } else if (state?.status === 'analyzing') {
      // 分析中 → 不做操作
      return;
    } else {
      // 未分析 / 失败 → 开始分析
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
  btn.style.display = 'block';

  // 根据分析状态显示不同文案
  const annId = spanEl.dataset.annId;
  const state = annId ? _analysisState.get(annId) : null;
  if (state?.status === 'analyzing') {
    btn.textContent = '分析中...';
    btn.style.pointerEvents = 'none';
    btn.style.opacity = '0.7';
  } else if (state?.status === 'done') {
    btn.textContent = '✅ 查看结果';
    btn.style.pointerEvents = '';
    btn.style.opacity = '';
  } else if (state?.status === 'error') {
    btn.textContent = '🔄 重新分析';
    btn.style.pointerEvents = '';
    btn.style.opacity = '';
  } else {
    // 无状态 → 检查同句兄弟是否有已完成的缓存
    let siblingDone = false;
    const ctx = collectAnnotationContext(spanEl);
    if (ctx && ctx.annotations.length > 0) {
      const contextEl = findContextElement(spanEl);
      if (contextEl) {
        const allSpans = contextEl.querySelectorAll('[data-ann-id]');
        for (const el of allSpans) {
          const sid = el.dataset.annId;
          if (sid && sid !== annId && ctx.annotations.includes(el.textContent.trim())) {
            const sibState = _analysisState.get(sid);
            if (sibState?.status === 'done') { siblingDone = true; break; }
          }
        }
      }
    }
    if (siblingDone) {
      btn.textContent = '✅ 查看结果';
      btn.style.pointerEvents = '';
      btn.style.opacity = '';
    } else {
      btn.textContent = 'AI 分析';
      btn.style.pointerEvents = '';
      btn.style.opacity = '';
    }
  }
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
 * 保存 AI 分析结果到 storage（按 annotation id 索引）
 * @param {string} annId
 * @param {string} analysis markdown 文本
 */
function saveAiResultToStorage(annId, analysis) {
  const url = window.location.href;
  chrome.storage.local.get(url, (items) => {
    const annotations = items[url] || [];
    const found = annotations.find((a) => a.id === annId);
    if (!found) return;
    found.aiResult = analysis;
    found.updatedAt = new Date().toISOString();
    chrome.storage.local.set({ [url]: annotations });
  });
}

/**
 * AI 分析入口：异步分析 + 状态追踪 + Toast 通知 + 自动弹窗
 * @param {HTMLElement} spanEl 标注 <span> 元素
 */
async function handleAiAnalysis(spanEl) {
  const annId = spanEl.dataset.annId;

  // 检查是否已在分析中
  const state = annId ? _analysisState.get(annId) : null;
  if (state?.status === 'analyzing') return;

  // 标记为分析中
  if (annId) _analysisState.set(annId, { status: 'analyzing' });

  const type = spanEl.className.replace('ann-', '');
  const ctx = collectAnnotationContext(spanEl);

  setAiButtonLoading(true);

  const apiParams = {
    context: ctx.sentenceText,
    toBeExplainedList: ctx.annotations,
    toBeExplainedSentence: type === 'sentence' ? ctx.sentenceText : '',
  };

  try {
    // 显示"分析中"浮窗（工具栏上方）
    showAnalysisStatus(spanEl.textContent.trim());

    let analysis;
    if (type === 'sentence') {
      // 长难句：并发调句子结构分析 + chunk 分析
      const [structureResult, chunkResult] = await Promise.all([
        ELT_API.callSentenceAnalyze(ctx.sentenceText, ctx.contextText),
        ELT_API.callAiAnalyze(apiParams),
      ]);
      analysis = JSON.stringify({ type: 'sentence', structureResult, chunkResult });
      saveAiResultToStorage(annId, analysis);
      if (annId) _analysisState.set(annId, { status: 'done', result: analysis });
      hideAiButton();
      completeAnalysisStatus('AI 分析完成', 'success');
      showSentenceTabModal(structureResult, chunkResult, spanEl);
      setAiButtonLoading(false);
      return;
    } else {
      analysis = await ELT_API.callAiAnalyze(apiParams);
    }
    saveAiResultToStorage(annId, analysis);

    if (annId) _analysisState.set(annId, { status: 'done', result: analysis });

    // 隐藏按钮
    hideAiButton();

    // 更新浮窗为完成状态
    completeAnalysisStatus('AI 分析完成', 'success');

    // 自动弹出分析结果弹窗
    showAiResultModal(analysis, spanEl);
  } catch (err) {
    const msg = err.message || 'AI 分析请求失败';
    if (annId) _analysisState.set(annId, { status: 'error', error: msg });
    showButtonFeedback('✗ ' + msg, 'failed');
    completeAnalysisStatus(msg, 'error');
  } finally {
    setAiButtonLoading(false);
  }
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
 * 构建语境信息 HTML（原文句子 + 文中高亮标注）
 * 在句子文本中内联高亮标注词汇（颜色与网页标注一致）
 * @param {object} ctx collectAnnotationContext 返回的结果
 * @returns {string}
 */
function buildContextHtml(ctx, activeText) {
  if (!ctx || !ctx.sentenceText) return '';

  // 收集各标注文本对应的 DOM 元素 class（确定颜色）
  const wordColors = {};
  document.querySelectorAll('[data-ann-id]').forEach((el) => {
    const text = el.textContent.trim();
    if (ctx.annotations.includes(text) && !wordColors[text]) {
      const cls = el.className;
      if (cls.includes('ann-word')) wordColors[text] = '#fff3a3';
      else if (cls.includes('ann-phrase')) wordColors[text] = '#bfe1ff';
      else if (cls.includes('ann-sentence')) wordColors[text] = '#c7f5c2';
    }
  });

  // 对句子中的标注词汇进行内联高亮（按文本长度降序，避免短词先匹配）
  const sorted = [...ctx.annotations].sort((a, b) => b.length - a.length);
  let html = escapeHtml(ctx.sentenceText);
  sorted.forEach((word) => {
    const bg = wordColors[word] || '#eaf0ff';
    const escaped = escapeHtml(word);
    const isActive = activeText && word === activeText;
    const style = isActive
      ? `background:${bg};border:2px solid #ff6b6b;border-radius:3px;padding:0 2px;font-weight:bold`
      : `background:${bg};border-radius:2px;padding:0 2px`;
    html = html.replace(escaped, `<span style="${style}">${escaped}</span>`);
  });

  return `
    <div class="ai-context-section">
      <div class="ai-context-label">原文语境</div>
      <div class="ai-context-sentence">${html}</div>
    </div>
  `;
}

/**
 * 展示 AI 分析结果弹窗
 * @param {string} analysis AI 返回的 Markdown 文本
 * @param {HTMLElement} spanEl 当前标注元素（用于重试）
 */
function showAiResultModal(analysis, spanEl) {
  closeAiResultModal();
  document.body.style.overflow = 'hidden';

  const overlay = document.createElement('div');
  overlay.id = '__elt_ai_modal_overlay';

  const markdownHtml = renderMarkdownToHtml(analysis);
  const enhancedHtml = enhanceAnkiCodeBlocks(markdownHtml);

  // 收集语境信息
  const ctx = collectAnnotationContext(spanEl);
  const ctxHtml = buildContextHtml(ctx, spanEl.textContent.trim());

  overlay.innerHTML = `
    <div id="__elt_ai_modal">
      <div class="ai-modal-header">
        <h2>AI 分析结果</h2>
        <button class="ai-modal-close-btn" id="__elt_ai_modal_close" title="关闭">✕</button>
      </div>
      <div class="ai-modal-body">
        ${ctxHtml}
        <div class="ai-explanation">${enhancedHtml}</div>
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

  // Anki 复制按钮（支持多个 Anki 区块）
  const ankiCopyBtns = overlay.querySelectorAll('.ai-anki-copy-btn');
  ankiCopyBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const pre = btn.closest('.ai-anki-block').querySelector('pre');
      const text = pre ? pre.textContent : '';
      copyToClipboard(text)
        .then(() => { btn.textContent = '✓ 已复制'; btn.className = 'ai-anki-copy-btn copied'; })
        .catch(() => { btn.textContent = '✗ 复制失败'; btn.className = 'ai-anki-copy-btn failed'; });
      setTimeout(() => { btn.textContent = '复制'; btn.className = 'ai-anki-copy-btn'; }, 2000);
    });
  });

  // 批量导入选中按钮（替换旧导入牌组）
  overlay.querySelectorAll('.anki-import-selected-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var blockEl = btn.closest('.ai-anki-block');
      importSelectedCards(blockEl);
    });
  });
  // 单卡导入按钮
  overlay.querySelectorAll('.anki-card-import-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      importSingleCard(btn.dataset.front, btn.dataset.back, btn);
    });
  });
  // 复选框 → 实时更新计数
  overlay.querySelectorAll('.anki-card-cb').forEach(function (cb) {
    cb.addEventListener('change', function () {
      var blockEl = cb.closest('.ai-anki-block');
      updateSelectedCount(blockEl);
    });
  });
  // 初始化计数
  overlay.querySelectorAll('.ai-anki-block').forEach(function (blockEl) {
    updateSelectedCount(blockEl);
  });

  document.documentElement.appendChild(overlay);
  _aiModalOverlay = overlay;
  setTimeout(() => scrollToAnnotationInModal(overlay, spanEl.textContent.trim()), 100);
}

/**
 * 关闭 AI 分析结果弹窗
 */
function closeAiResultModal() {
  if (_aiModalOverlay && _aiModalOverlay.isConnected) {
    _aiModalOverlay.remove();
  }
  _aiModalOverlay = null;
  document.body.style.overflow = '';
}

/**
 * 在分析结果弹窗中滚动到当前标注对应的解释位置并高亮
 * @param {HTMLElement} overlay - 弹窗 overlay 元素
 * @param {string} activeText - 当前点击的标注文本
 */
function scrollToAnnotationInModal(overlay, activeText) {
  if (!overlay || !activeText) return;
  const modalBody = overlay.querySelector('.ai-modal-body');
  if (!modalBody) return;

  // 尝试 1: 找 <h3> 标题（AI 输出 ### N. 标题）
  let target = null;
  const headings = modalBody.querySelectorAll('h3');
  for (const h of headings) {
    if (h.textContent.includes(activeText)) {
      target = h;
      break;
    }
  }

  // 尝试 2: 找 Anki 卡片行
  if (!target) {
    const cardRows = modalBody.querySelectorAll('.anki-card-row');
    for (const row of cardRows) {
      const front = row.querySelector('.anki-card-front');
      if (front && front.textContent.includes(activeText)) {
        target = row;
        break;
      }
    }
  }

  // 尝试 3: 全文搜索包含 activeText 的任意文本节点
  if (!target) {
    const walker = document.createTreeWalker(modalBody, NodeFilter.SHOW_TEXT, null, false);
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent.includes(activeText) && node.parentElement) {
        target = node.parentElement;
        break;
      }
    }
  }

  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('elt-highlight-flash');
    setTimeout(() => target.classList.remove('elt-highlight-flash'), 1000);
  }
}

/**
 * 展示缓存的 AI 分析结果弹窗（点击标注时触发）
 * @param {string} analysis AI 返回的 Markdown 文本
 * @param {HTMLElement} spanEl 当前标注元素（用于重新分析）
 */
function showCachedResultModal(analysis, spanEl) {
  // 检测是否为长难句 JSON 缓存（含 structureResult 和 chunkResult）
  if (typeof analysis === 'string') {
    try {
      const parsed = JSON.parse(analysis);
      if (parsed && parsed.type === 'sentence' && parsed.structureResult && parsed.chunkResult) {
        showSentenceTabModal(parsed.structureResult, parsed.chunkResult, spanEl, true);
        return;
      }
    } catch (e) { /* 旧缓存格式（纯文本），继续执行 */ }
  }

  closeAiResultModal();
  document.body.style.overflow = 'hidden';

  const overlay = document.createElement('div');
  overlay.id = '__elt_ai_modal_overlay';

  const markdownHtml = renderMarkdownToHtml(analysis);
  const enhancedHtml = enhanceAnkiCodeBlocks(markdownHtml);

  const ctx = collectAnnotationContext(spanEl);
  const ctxHtml = buildContextHtml(ctx, spanEl.textContent.trim());

  overlay.innerHTML = `
    <div id="__elt_ai_modal">
      <div class="ai-modal-header">
        <h2>AI 分析结果 <span class="ai-cached-badge">已缓存</span></h2>
        <button class="ai-modal-close-btn" id="__elt_ai_modal_close" title="关闭">✕</button>
      </div>
      <div class="ai-modal-body">
        ${ctxHtml}
        <div class="ai-explanation">${enhancedHtml}</div>
      </div>
      <div class="ai-modal-footer">
        <button id="__elt_ai_modal_btn_reanalyze" class="ai-btn-reanalyze">重新分析</button>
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

  // 重新分析按钮
  overlay.querySelector('#__elt_ai_modal_btn_reanalyze').addEventListener('click', () => {
    closeAiResultModal();
    handleAiAnalysis(spanEl);
  });

  // Anki 复制按钮
  const ankiCopyBtns = overlay.querySelectorAll('.ai-anki-copy-btn');
  ankiCopyBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const pre = btn.closest('.ai-anki-block').querySelector('pre');
      const text = pre ? pre.textContent : '';
      copyToClipboard(text)
        .then(() => { btn.textContent = '✓ 已复制'; btn.className = 'ai-anki-copy-btn copied'; })
        .catch(() => { btn.textContent = '✗ 复制失败'; btn.className = 'ai-anki-copy-btn failed'; });
      setTimeout(() => { btn.textContent = '复制'; btn.className = 'ai-anki-copy-btn'; }, 2000);
    });
  });

  // 批量导入选中按钮（与 showAiResultModal 对应）
  overlay.querySelectorAll('.anki-import-selected-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var blockEl = btn.closest('.ai-anki-block');
      importSelectedCards(blockEl);
    });
  });
  overlay.querySelectorAll('.anki-card-import-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      importSingleCard(btn.dataset.front, btn.dataset.back, btn);
    });
  });
  overlay.querySelectorAll('.anki-card-cb').forEach(function (cb) {
    cb.addEventListener('change', function () {
      updateSelectedCount(cb.closest('.ai-anki-block'));
    });
  });
  overlay.querySelectorAll('.ai-anki-block').forEach(function (blockEl) {
    updateSelectedCount(blockEl);
  });

  document.documentElement.appendChild(overlay);
  _aiModalOverlay = overlay;
  setTimeout(() => scrollToAnnotationInModal(overlay, spanEl.textContent.trim()), 100);
}

// ===== 长难句分析 Tab 弹窗 =====

/**
 * 展示带 Tab 切换的长难句分析结果弹窗
 * @param {string} structureResult - 句子结构分析 markdown
 * @param {string} chunkResult - Chunk 分析 markdown
 * @param {HTMLElement} spanEl - 标注元素
 * @param {boolean} [isCached=false] - 是否来自缓存
 */
function showSentenceTabModal(structureResult, chunkResult, spanEl, isCached) {
  closeAiResultModal();
  document.body.style.overflow = 'hidden';

  const overlay = document.createElement('div');
  overlay.id = '__elt_ai_modal_overlay';

  const structureHtml = enhanceAnkiCodeBlocks(renderMarkdownToHtml(structureResult));
  const chunkHtml = enhanceAnkiCodeBlocks(renderMarkdownToHtml(chunkResult));

  const ctx = collectAnnotationContext(spanEl);
  const ctxHtml = buildContextHtml(ctx);

  overlay.innerHTML = `
    <div id="__elt_ai_modal">
      <div class="ai-modal-header">
        <h2>AI 分析结果${isCached ? ' <span class="ai-cached-badge">已缓存</span>' : ''}</h2>
        <button class="ai-modal-close-btn" id="__elt_ai_modal_close" title="关闭">✕</button>
      </div>
      <div class="ai-tabs">
        <button class="ai-tab active" data-tab="structure">🏗️ 句子结构</button>
        <button class="ai-tab" data-tab="chunk">🧩 Chunk 分析</button>
      </div>
      <div class="ai-modal-body">
        ${ctxHtml}
        <div class="ai-explanation ai-tab-content active" data-tab="structure">${structureHtml}</div>
        <div class="ai-explanation ai-tab-content" data-tab="chunk">${chunkHtml}</div>
      </div>
      <div class="ai-modal-footer">
        <button id="__elt_ai_modal_btn_reanalyze" class="ai-btn-reanalyze">重新分析</button>
        <button id="__elt_ai_modal_btn_close">关闭</button>
      </div>
    </div>
  `;

  // Tab 切换
  overlay.querySelectorAll('.ai-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      overlay.querySelectorAll('.ai-tab').forEach((t) => t.classList.remove('active'));
      overlay.querySelectorAll('.ai-tab-content').forEach((c) => c.classList.remove('active'));
      tab.classList.add('active');
      const target = overlay.querySelector('.ai-tab-content[data-tab="' + tab.dataset.tab + '"]');
      if (target) target.classList.add('active');
    });
  });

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

  // 重新分析按钮
  const reanalyzeBtn = overlay.querySelector('#__elt_ai_modal_btn_reanalyze');
  if (reanalyzeBtn) {
    reanalyzeBtn.addEventListener('click', () => {
      closeAiResultModal();
      handleAiAnalysis(spanEl);
    });
  }

  // Anki 复制按钮
  overlay.querySelectorAll('.ai-anki-copy-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pre = btn.closest('.ai-anki-block').querySelector('pre');
      const text = pre ? pre.textContent : '';
      copyToClipboard(text)
        .then(() => { btn.textContent = '✓ 已复制'; btn.className = 'ai-anki-copy-btn copied'; })
        .catch(() => { btn.textContent = '✗ 复制失败'; btn.className = 'ai-anki-copy-btn failed'; });
      setTimeout(() => { btn.textContent = '复制'; btn.className = 'ai-anki-copy-btn'; }, 2000);
    });
  });

  // 批量导入选中按钮
  overlay.querySelectorAll('.anki-import-selected-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const blockEl = btn.closest('.ai-anki-block');
      importSelectedCards(blockEl);
    });
  });
  overlay.querySelectorAll('.anki-card-import-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      importSingleCard(btn.dataset.front, btn.dataset.back, btn);
    });
  });
  overlay.querySelectorAll('.anki-card-cb').forEach((cb) => {
    cb.addEventListener('change', () => {
      updateSelectedCount(cb.closest('.ai-anki-block'));
    });
  });
  overlay.querySelectorAll('.ai-anki-block').forEach((blockEl) => {
    updateSelectedCount(blockEl);
  });

  document.documentElement.appendChild(overlay);
  _aiModalOverlay = overlay;
}

/**
 * 完整 Markdown → HTML 渲染（逐行状态机）
 * 支持：h1-h3 标题、| 表格 |、``` 代码块、**粗体**、`行内代码`、
 *       ·/- 无序列表、> 引用、--- hr、段落 <p> 自动包裹、<br> 换行
 * @param {string} text
 * @returns {string}
 */
function renderMarkdownToHtml(text) {
  if (!text) return '';
  const lines = text.split('\n');
  const result = [];
  let inCodeBlock = false;
  let codeContent = [];
  let inParagraph = false;
  let inTable = false;

  function closeParagraph() {
    if (inParagraph) {
      result.push('</p>');
      inParagraph = false;
    }
  }

  function closeTable() {
    if (inTable) {
      result.push('</tbody></table>');
      inTable = false;
    }
  }

  /** 行内格式化（粗体、行内代码）— 调用前已 HTML 转义 */
  function renderInline(text) {
    if (!text) return '';
    let html = escapeHtml(text);
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    return html;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // === 围栏代码块 ===
    if (trimmed.startsWith('```')) {
      if (!inCodeBlock) {
        closeParagraph();
        closeTable();
        inCodeBlock = true;
        codeContent = [];
        continue;
      } else {
        inCodeBlock = false;
        result.push('<pre><code>' + escapeHtml(codeContent.join('\n')) + '</code></pre>');
        continue;
      }
    }
    if (inCodeBlock) {
      codeContent.push(line);
      continue;
    }

    // === 空行 ===
    if (trimmed === '') {
      closeParagraph();
      closeTable();
      continue;
    }

    // === 标题 # ## ### ===
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      closeParagraph();
      closeTable();
      const level = headingMatch[1].length;
      result.push('<h' + level + '>' + renderInline(headingMatch[2].trim()) + '</h' + level + '>');
      continue;
    }

    // === 水平分隔线 ===
    if (/^[-*_]{3,}$/.test(trimmed)) {
      closeParagraph();
      closeTable();
      result.push('<hr>');
      continue;
    }

    // === 引用 ===
    if (/^>\s/.test(trimmed)) {
      closeParagraph();
      closeTable();
      result.push('<blockquote>' + renderInline(trimmed.slice(1).trim()) + '</blockquote>');
      continue;
    }

    // === 表格行 ===
    if (trimmed.startsWith('|')) {
      const cells = trimmed.split('|').filter(function (c) { return c.trim(); });
      // 跳过分隔行（|---|---|）
      if (cells.length > 0 && cells[0].trim().match(/^[-:]+\s*$/)) continue;
      if (cells.length >= 2) {
        if (!inTable) {
          closeParagraph();
          inTable = true;
          result.push('<table class="ai-chunk-table"><thead><tr>');
          for (let ci = 0; ci < cells.length; ci++) {
            result.push('<th>' + renderInline(cells[ci].trim()) + '</th>');
          }
          result.push('</tr></thead><tbody>');
        } else {
          result.push('<tr>');
          for (let ci = 0; ci < cells.length; ci++) {
            result.push('<td>' + renderInline(cells[ci].trim()) + '</td>');
          }
          result.push('</tr>');
        }
      }
      continue;
    }
    // 非表格行 → 关闭表格（如果有）
    if (inTable) closeTable();

    // === 无序列表项 ===
    const listMatch = line.match(/^[*-]\s+(.+)$/);
    if (listMatch) {
      closeParagraph();
      result.push('<li>' + renderInline(listMatch[1]) + '</li>');
      continue;
    }

    // === 普通段落文本 ===
    if (!inParagraph) {
      result.push('<p>');
      inParagraph = true;
    } else {
      result.push('<br>');
    }
    result.push(renderInline(line));
  }

  closeParagraph();
  closeTable();
  if (inCodeBlock) {
    result.push('<pre><code>' + escapeHtml(codeContent.join('\n')) + '</code></pre>');
  }

  // 后处理：将连续的 <li> 包裹在 <ul> 中
  var html = result.join('\n');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
  return html;
}

/**
 * 增强渲染后 HTML：为 Anki 代码块添加复制按钮
 * @param {string} html — renderMarkdownToHtml 产出的 HTML
 * @returns {string}
 */
function enhanceAnkiCodeBlocks(html) {
  if (!html) return '';
  var container = document.createElement('div');
  container.innerHTML = html;

  var codeBlocks = container.querySelectorAll('pre > code');
  for (var ci = 0; ci < codeBlocks.length; ci++) {
    var codeEl = codeBlocks[ci];
    var text = codeEl.textContent || '';
    // 启发式：含 tab 字符的内容视为 Anki 卡片
    if (text.indexOf('\t') !== -1) {
      var pre = codeEl.parentElement;
      var ankiBlock = document.createElement('div');
      ankiBlock.className = 'ai-anki-block';

      var header = document.createElement('div');
      header.className = 'ai-anki-header';
      header.innerHTML = '<span>anki.txt</span>' +
        '<div class="ai-anki-actions">' +
          '<button class="ai-anki-copy-btn">复制</button>' +
          '<button class="anki-import-selected-btn">导入选中</button>' +
        '</div>';

      ankiBlock.appendChild(header);
      // 先替换原 <pre> 为 anki-block，再将 <pre> 移入
      pre.parentNode.replaceChild(ankiBlock, pre);
      pre.style.display = 'none';
      ankiBlock.appendChild(pre);

      // 解析 TSV 并逐行渲染为可选卡片列表
      var lines = text.split('\n').filter(function (l) { return l.indexOf('\t') !== -1; });
      if (lines.length > 0) {
        var list = document.createElement('div');
        list.className = 'anki-card-list';
        for (var li = 0; li < lines.length; li++) {
          var line = lines[li];
          var tabIdx = line.indexOf('\t');
          var front = line.substring(0, tabIdx);
          var back = line.substring(tabIdx + 1);
          var frontEsc = escapeHtml(front);
          var backEsc = escapeHtml(back);

          var row = document.createElement('div');
          row.className = 'anki-card-row';
          row.innerHTML =
            '<label class="anki-card-row-inner">' +
              '<input type="checkbox" class="anki-card-cb" checked data-front="' + frontEsc.replace(/"/g, '&quot;') + '" data-back="' + backEsc.replace(/"/g, '&quot;') + '">' +
              '<span class="anki-card-front">' + frontEsc + '</span>' +
              '<span class="anki-card-sep">—</span>' +
              '<span class="anki-card-back">' + backEsc + '</span>' +
            '</label>' +
            '<button class="anki-card-import-btn" data-front="' + frontEsc.replace(/"/g, '&quot;') + '" data-back="' + backEsc.replace(/"/g, '&quot;') + '">导入</button>';

          list.appendChild(row);
        }
        ankiBlock.appendChild(list);
      }
    }
  }

  return container.innerHTML;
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
 * 从 storage 读取 Anki 配置（ankiUrl + defaultDeck），未配置时弹窗提示用户输入
 * @returns {Promise<{ankiUrl: string, deckName: string}|null>}
 */
async function readAnkiConfig() {
  var items = await chrome.storage.sync.get({
    ankiUrl: 'http://localhost:8765',
    defaultDeck: '',
  });
  if (!items.defaultDeck) {
    items.defaultDeck = prompt('请输入目标 Anki 牌组名称:', 'English::Reading');
    if (!items.defaultDeck) return null;
  }
  return { ankiUrl: items.ankiUrl, deckName: items.defaultDeck };
}

/**
 * 更新 .anki-import-selected-btn 按钮文字为 "导入选中 (N/M)"
 * @param {HTMLElement} blockEl .ai-anki-block 元素
 */
function updateSelectedCount(blockEl) {
  var cbs = blockEl.querySelectorAll('.anki-card-cb');
  var checked = blockEl.querySelectorAll('.anki-card-cb:checked').length;
  var btn = blockEl.querySelector('.anki-import-selected-btn');
  if (btn) {
    btn.textContent = '导入选中 (' + checked + '/' + cbs.length + ')';
    btn.disabled = checked === 0;
  }
}

/**
 * 将 Anki 代码块中的卡片导入到指定牌组（通过 AnkiConnect）
 * @param {HTMLElement} btn 导入按钮元素
 * @param {HTMLElement} blockEl .ai-anki-block 元素
 */
async function importAnkiCards(btn, blockEl) {
  var pre = blockEl.querySelector('pre');
  if (!pre) return;
  var text = pre.textContent.trim();
  if (!text) return;

  // 1. 读取 Anki 配置
  var config = await readAnkiConfig();
  if (!config) return;
  var ankiUrl = config.ankiUrl;
  var deckName = config.deckName;

  // 2. 解析 TSV → Anki notes（每行一个卡片，Tab 分隔 Front/Back）
  var lines = text.split('\n').filter(function (line) { return line.indexOf('\t') !== -1; });
  var notes = lines.map(function (line) {
    var tabIdx = line.indexOf('\t');
    return {
      deckName: deckName,
      modelName: 'Basic',
      fields: {
        Front: line.substring(0, tabIdx),
        Back: line.substring(tabIdx + 1),
      },
      tags: ['english-learning-tools'],
    };
  });

  if (notes.length === 0) return;

  // 4. 按钮加载状态
  var originalText = btn.textContent;
  btn.textContent = '导入中...';
  btn.disabled = true;

  try {
    var data = await chrome.runtime.sendMessage({
      action: 'ankiRequest',
      ankiUrl: ankiUrl,
      body: {
        action: 'addNotes',
        version: 6,
        params: { notes: notes },
      },
    });
    if (data.error) {
      btn.textContent = '✗ ' + data.error;
      btn.className = 'ai-anki-import-btn failed';
    } else {
      var imported = Array.isArray(data.result)
        ? data.result.filter(function (id) { return id !== null; }).length
        : 0;
      btn.textContent = '✓ 已导入 ' + imported + '/' + notes.length;
      btn.className = 'ai-anki-import-btn success';
    }
  } catch (err) {
    btn.textContent = '✗ 连接失败';
    btn.className = 'ai-anki-import-btn failed';
  }

  // 5. 3 秒后恢复按钮状态
  setTimeout(function () {
    btn.textContent = originalText;
    btn.className = 'ai-anki-import-btn';
    btn.disabled = false;
  }, 3000);
}

/**
 * 导入选中的卡片（勾选的卡片）— 替换旧的 "导入牌组" 功能
 * @param {HTMLElement} blockEl .ai-anki-block 元素
 */
async function importSelectedCards(blockEl) {
  var checkboxes = blockEl.querySelectorAll('.anki-card-cb:checked');
  if (checkboxes.length === 0) return;

  var config = await readAnkiConfig();
  if (!config) return;
  var ankiUrl = config.ankiUrl;
  var deckName = config.deckName;

  var notes = Array.from(checkboxes).map(function (cb) {
    return {
      deckName: deckName,
      modelName: 'Basic',
      fields: {
        Front: cb.dataset.front,
        Back: cb.dataset.back,
      },
      tags: ['english-learning-tools'],
    };
  });

  var btn = blockEl.querySelector('.anki-import-selected-btn');
  var originalText = btn.textContent;
  btn.textContent = '导入中...';
  btn.disabled = true;

  try {
    var data = await chrome.runtime.sendMessage({
      action: 'ankiRequest',
      ankiUrl: ankiUrl,
      body: {
        action: 'addNotes',
        version: 6,
        params: { notes: notes },
      },
    });
    if (data.error) {
      btn.textContent = '✗ ' + data.error;
      btn.className = 'anki-import-selected-btn failed';
    } else {
      var imported = Array.isArray(data.result)
        ? data.result.filter(function (id) { return id !== null; }).length
        : 0;
      btn.textContent = '✓ 已导入 ' + imported + '/' + notes.length;
      btn.className = 'anki-import-selected-btn success';
    }
  } catch (err) {
    btn.textContent = '✗ 连接失败';
    btn.className = 'anki-import-selected-btn failed';
  }

  setTimeout(function () {
    btn.textContent = originalText;
    btn.className = 'anki-import-selected-btn';
    btn.disabled = false;
  }, 3000);
}

/**
 * 导入单张卡片（点击卡片行后面的 "导入" 按钮）
 * @param {string} front 卡片正面
 * @param {string} back 卡片背面
 * @param {HTMLElement} importBtn 卡片行上的导入按钮
 */
async function importSingleCard(front, back, importBtn) {
  var config = await readAnkiConfig();
  if (!config) return;
  var ankiUrl = config.ankiUrl;
  var deckName = config.deckName;

  var notes = [{
    deckName: deckName,
    modelName: 'Basic',
    fields: { Front: front, Back: back },
    tags: ['english-learning-tools'],
  }];

  var originalText = importBtn.textContent;
  importBtn.textContent = '导入中...';
  importBtn.disabled = true;

  try {
    var data = await chrome.runtime.sendMessage({
      action: 'ankiRequest',
      ankiUrl: ankiUrl,
      body: {
        action: 'addNotes',
        version: 6,
        params: { notes: notes },
      },
    });
    if (data.error) {
      importBtn.textContent = '✗ 失败';
      importBtn.className = 'anki-card-import-btn failed';
    } else {
      importBtn.textContent = '✓ 已导入';
      importBtn.className = 'anki-card-import-btn success';
    }
  } catch (err) {
    importBtn.textContent = '✗ 失败';
    importBtn.className = 'anki-card-import-btn failed';
  }

  setTimeout(function () {
    importBtn.textContent = originalText;
    importBtn.className = 'anki-card-import-btn';
    importBtn.disabled = false;
  }, 2000);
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

// ===== 分析状态浮窗（工具栏上方） =====

/**
 * 显示分析中状态浮窗
 * @param {string} label 标注文本（如 "word1"）
 */
function showAnalysisStatus(label) {
  let el = document.getElementById('__elt_analysis_status');
  if (!el) {
    el = document.createElement('div');
    el.id = '__elt_analysis_status';
    document.documentElement.appendChild(el);
  }

  el.style.background = '#5b6abf';
  el.innerHTML = '<span class="status-label">🔍 ' + escapeHtml(label) + ' 分析中</span><span class="status-spinner"></span>';

  el.style.display = 'flex';
  void el.offsetWidth;
  el.classList.add('show');
}

/**
 * 更新状态浮窗为完成/失败，然后自动消失
 * @param {string} message 完成消息
 * @param {'success'|'error'} type
 */
function completeAnalysisStatus(message, type) {
  clearTimeout(_toastTimer);
  let el = document.getElementById('__elt_analysis_status');
  if (!el) return;

  const icon = type === 'success' ? '✅' : '❌';
  const bgColor = type === 'success' ? '#27ae60' : '#e74c3c';

  el.style.background = bgColor;
  el.innerHTML = '<span class="status-label">' + icon + ' ' + escapeHtml(message) + '</span>';

  _toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => { el.style.display = 'none'; }, 250);
  }, 3000);
}

/**
 * 隐藏状态浮窗（立即）
 */
function hideAnalysisStatus() {
  clearTimeout(_toastTimer);
  const el = document.getElementById('__elt_analysis_status');
  if (el) {
    el.classList.remove('show');
    el.style.display = 'none';
  }
}

// ===== 标注 Hover 事件处理 =====

/**
 * 鼠标进入标注元素 → 显示 AI 分析按钮（根据分析状态显示不同文案）
 * 使用捕获阶段事件代理（mouseenter 不冒泡，需捕获）
 */
function onAnnotationEnter(e) {
  if (!enabled) return;
  var spanEl = e.target?.closest?.('[data-ann-id]');
  if (!spanEl) return;
  showAiButton(spanEl);
}

/**
 * 鼠标离开标注元素 → 延迟隐藏 AI 按钮
 */
function onAnnotationLeave(e) {
  if (!enabled) return;
  var spanEl = e.target?.closest?.('[data-ann-id]');
  if (!spanEl) return;
  scheduleHideAiButton();
}

/**
 * 单击已有标注 → 查看缓存的 AI 分析结果
 */
function onAnnotationClick(e) {
  if (!enabled) return;
  // 点击 AI 按钮或类型编辑气泡时不触发
  if (e.target.closest('#__elt_ai_btn') || e.target.closest('#__elt_type_changer')) return;

  const spanEl = e.target.closest('[data-ann-id]');
  if (!spanEl) return;

  const annId = spanEl.dataset.annId;
  const url = window.location.href;

  chrome.storage.local.get(url, (items) => {
    const annotations = items[url] || [];
    const annotation = annotations.find((a) => a.id === annId);
    if (annotation && annotation.aiResult) {
      showCachedResultModal(annotation.aiResult, spanEl);
      return;
    }
    // 无缓存 → 尝试从同句其他标注借缓存
    const ctx = collectAnnotationContext(spanEl);
    if (ctx && ctx.annotations.length > 0) {
      const contextEl = findContextElement(spanEl);
      if (contextEl) {
        const allSpans = contextEl.querySelectorAll('[data-ann-id]');
        for (const el of allSpans) {
          const sid = el.dataset.annId;
          if (sid && sid !== annId && ctx.annotations.includes(el.textContent.trim())) {
            const sibling = annotations.find((a) => a.id === sid);
            if (sibling && sibling.aiResult) {
              showCachedResultModal(sibling.aiResult, spanEl);
              return;
            }
          }
        }
      }
    }
  });
}

// ===== 浮动工具栏 =====

let _toolbar = null;
let _toolbarStats = null;
let _toolbarBtn = null;

function getToolbar() {
  if (_toolbar) return _toolbar;
  _toolbar = document.createElement('div');
  _toolbar.id = '__elt_toolbar';
  _toolbar.classList.add('collapsed');
  _toolbar.addEventListener('click', (e) => {
    // 收起态时，点击工具栏自身（图标区域）展开
    if (e.target === _toolbar && _toolbar.classList.contains('collapsed')) {
      expandToolbar();
    }
  });
  _toolbarStats = document.createElement('span');
  _toolbarStats.style.cssText = 'color:#666;font-size:12px;';
  _toolbarBtn = document.createElement('button');
  _toolbarBtn.className = 'btn';
  _toolbarBtn.textContent = '🔍 一键分析全部';
  _toolbarBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    batchAnalyzeAll();
  });
  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn-close';
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    collapseToolbar();
  });
  _toolbar.appendChild(_toolbarStats);
  _toolbar.appendChild(createDivider());
  _toolbar.appendChild(_toolbarBtn);
  _toolbar.appendChild(createDivider());
  _toolbar.appendChild(closeBtn);
  document.documentElement.appendChild(_toolbar);
  return _toolbar;
}

function createDivider() {
  const d = document.createElement('span');
  d.className = 'toolbar-divider';
  return d;
}

/** 展开工具栏为完整状态 */
function expandToolbar() {
  _toolbar.classList.remove('collapsed');
  // 展开后监听外部点击，自动收起
  document.addEventListener('click', collapseToolbarOnOutsideClick);
}

/** 收起工具栏为小图标 */
function collapseToolbar() {
  _toolbar.classList.add('collapsed');
  document.removeEventListener('click', collapseToolbarOnOutsideClick);
}

/** 点击工具栏外部时收起 */
function collapseToolbarOnOutsideClick(e) {
  if (!_toolbar || !_toolbar.classList.contains('show')) return;
  if (_toolbar.classList.contains('collapsed')) {
    document.removeEventListener('click', collapseToolbarOnOutsideClick);
    return;
  }
  if (!_toolbar.contains(e.target)) {
    collapseToolbar();
  }
}

function updateToolbarStats() {
  if (!enabled) {
    // 关闭时隐藏工具栏
    if (_toolbar) {
      _toolbar.classList.remove('show');
    }
    return;
  }
  const count = document.querySelectorAll('[data-ann-id]').length;
  const toolbar = getToolbar();
  _toolbarStats.textContent = `本页 ${count} 个标注`;
  _toolbarBtn.disabled = count === 0;
  toolbar.classList.add('show');
}

/**
 * 收集全页标注，按句子分组（同句多个标注合并为一批）
 */
function collectBatchGroups() {
  const spanEls = document.querySelectorAll('[data-ann-id]');
  const processedIds = new Set();
  const groups = [];
  for (const spanEl of spanEls) {
    const id = spanEl.dataset.annId;
    if (processedIds.has(id)) continue;
    const type = spanEl.className.replace('ann-', '');
    const ctx = collectAnnotationContext(spanEl);
    const sentenceAnnIds = [];
    for (const other of spanEls) {
      if (sentenceAnnIds.length >= ctx.annotations.length) break;
      if (ctx.annotations.includes(other.textContent.trim())) {
        sentenceAnnIds.push(other.dataset.annId);
      }
    }
    sentenceAnnIds.forEach((aid) => processedIds.add(aid));
    groups.push({
      sentenceText: ctx.sentenceText,
      contextText: ctx.contextText,
      toBeExplainedList: ctx.annotations,
      toBeExplainedSentence: type === 'sentence' ? ctx.sentenceText : '',
      annotationIds: sentenceAnnIds,
    });
  }
  return groups;
}

// ===== 批量分析 =====

let _batchRunning = false;

async function batchAnalyzeAll() {
  if (_batchRunning) return;
  // 若工具栏处于收起态，先展开让用户看到进度
  if (_toolbar && _toolbar.classList.contains('collapsed')) {
    expandToolbar();
  }
  _batchRunning = true;
  const url = window.location.href;
  const groups = collectBatchGroups();
  if (groups.length === 0) {
    showBatchToast('请先在页面上标注文本', 'warn');
    _batchRunning = false;
    return;
  }

  // 读取 storage，过滤已缓存的组（全组均已 aiResult 则跳过）
  const items = await new Promise((resolve) => chrome.storage.local.get(url, resolve));
  const annotations = items[url] || [];
  let filteredGroups = groups.filter((g) =>
    !g.annotationIds.every((id) => {
      const ann = annotations.find((a) => a.id === id);
      return ann && ann.aiResult;
    })
  );
  const skippedCount = groups.length - filteredGroups.length;

  if (filteredGroups.length === 0) {
    showBatchToast('所有标注已完成分析', 'success');
    _batchRunning = false;
    return;
  }

  // 内存暂存分析结果，最后一次性写入 storage，避免并发写竞态
  const resultsMap = new Map();

  _toolbarBtn.disabled = true;
  _toolbarBtn.textContent = '分析中...';
  showBatchProgress(filteredGroups);
  const CONCURRENCY = 5;
  const queue = filteredGroups.map((g, i) => ({ group: g, index: i }));
  const inFlight = new Set();
  let completed = 0;
  const errors = [];
  while (queue.length > 0 || inFlight.size > 0) {
    while (inFlight.size < CONCURRENCY && queue.length > 0) {
      const { group, index } = queue.shift();
      updateBatchItemStatus(index, 'analyzing');
      const apiParams = {
        context: group.sentenceText,
        toBeExplainedList: group.toBeExplainedList,
        toBeExplainedSentence: group.toBeExplainedSentence,
      };
      const callWithRetry = (retries = 1) => {
        const analyzePromise = group.toBeExplainedSentence
          ? Promise.all([
              ELT_API.callSentenceAnalyze(group.sentenceText, group.contextText),
              ELT_API.callAiAnalyze(apiParams),
            ]).then(([structureResult, chunkResult]) =>
              JSON.stringify({ type: 'sentence', structureResult, chunkResult })
            )
          : ELT_API.callAiAnalyze(apiParams);
        return analyzePromise
          .then((analysis) => {
            group.annotationIds.forEach((annId) => resultsMap.set(annId, analysis));
            updateBatchItemStatus(index, 'done');
          })
          .catch((err) => {
            if (retries > 0) return callWithRetry(0);
            updateBatchItemStatus(index, 'error');
            errors.push({ sentence: group.sentenceText.slice(0, 50), error: err.message || '分析失败' });
          });
      };
      const promise = callWithRetry().finally(() => {
        inFlight.delete(promise);
        completed++;
        const counter = document.getElementById('__elt_batch_counter');
        if (counter) counter.textContent = `${completed}/${filteredGroups.length}`;
        _toolbarBtn.textContent = `分析中 ${completed}/${filteredGroups.length}`;
      });
      inFlight.add(promise);
    }
    if (inFlight.size > 0) await Promise.race(inFlight);
  }
  removeBatchProgress();

  // 批量写入所有分析结果（避免并发写 storage 的竞态）
  if (resultsMap.size > 0) {
    chrome.storage.local.get(url, (items) => {
      const allAnnotations = items[url] || [];
      let updated = false;
      for (const [annId, analysis] of resultsMap) {
        const found = allAnnotations.find((a) => a.id === annId);
        if (found) {
          found.aiResult = analysis;
          found.updatedAt = new Date().toISOString();
          updated = true;
        }
      }
      if (updated) {
        chrome.storage.local.set({ [url]: allAnnotations });
      }
    });
  }

  _toolbarBtn.disabled = false;
  _toolbarBtn.textContent = '🔍 一键分析全部';
  _batchRunning = false;
  const analyzedCount = filteredGroups.length;
  if (errors.length === 0) {
    const msg = skippedCount > 0
      ? `批量分析完成！共分析 ${analyzedCount} 个句子，${skippedCount} 组已缓存跳过`
      : `批量分析完成！共分析 ${analyzedCount} 个句子`;
    completeAnalysisStatus(msg, 'success');
  } else {
    showBatchErrorModal(analyzedCount - errors.length, analyzedCount, errors);
  }
}

function showBatchProgress(groups) {
  let el = document.getElementById('__elt_batch_overlay');
  if (el) el.remove();
  el = document.createElement('div');
  el.id = '__elt_batch_overlay';

  const listHtml = groups.map((g, i) =>
    `<div class="batch-item" id="__elt_batch_item_${i}">
      <span class="batch-item-status batch-item-pending"></span>
      <span class="batch-item-text">${escapeHtml(g.sentenceText.slice(0, 60))}</span>
    </div>`
  ).join('');

  el.innerHTML = `<div class="batch-progress-panel">
    <div class="batch-progress-header">
      <span style="font-weight:600;font-size:15px;">📊 批量分析</span>
      <span id="__elt_batch_counter" style="font-size:13px;color:#888;">0/${groups.length}</span>
    </div>
    <div class="batch-progress-list">${listHtml}</div>
  </div>`;

  el.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.25);z-index:2147483647;display:flex;align-items:center;justify-content:center;';
  document.documentElement.appendChild(el);
}

function updateBatchItemStatus(index, status) {
  const item = document.getElementById('__elt_batch_item_' + index);
  if (!item) return;
  const dot = item.querySelector('.batch-item-status');
  if (!dot) return;
  dot.className = 'batch-item-status batch-item-' + status;
}

function removeBatchProgress() {
  const el = document.getElementById('__elt_batch_overlay');
  if (el) el.remove();
}

function showBatchToast(msg, type) {
  const t = document.createElement('div');
  const bg = type === 'success' ? '#27ae60' : type === 'warn' ? '#e67e22' : '#c0392b';
  t.innerHTML = `<div style="background:${bg};color:#fff;border-radius:8px;padding:12px 20px;position:fixed;bottom:24px;right:24px;z-index:2147483647;font-family:sans-serif;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,0.15);max-width:360px;"><span>${msg}</span><button onclick="this.parentElement.remove()" style="margin-left:12px;padding:2px 8px;border:1px solid rgba(255,255,255,0.4);border-radius:4px;cursor:pointer;font-size:12px;background:transparent;color:#fff;">关闭</button></div>`;
  document.documentElement.appendChild(t);
  setTimeout(() => { if (t.isConnected) t.remove(); }, 8000);
}

function showBatchErrorModal(ok, total, errors) {
  const o = document.createElement('div');
  o.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.4);z-index:2147483647;display:flex;align-items:center;justify-content:center;';
  const list = errors.map((e, i) => `<div style="margin:4px 0;font-size:12px;color:#c0392b;"><strong>#${i+1}</strong> ${e.sentence} — ${e.error}</div>`).join('');
  o.innerHTML = `<div style="background:#fff;border-radius:12px;padding:24px 28px;max-width:480px;box-shadow:0 8px 32px rgba(0,0,0,0.18);font-family:sans-serif;"><h3 style="margin:0 0 8px;font-size:16px;color:#e67e22;">⚠️ 部分分析失败</h3><p style="margin:0 0 12px;font-size:13px;color:#666;">成功 ${ok} / ${total} 组，${errors.length} 组失败</p><div style="max-height:200px;overflow-y:auto;margin-bottom:16px;">${list}</div><div style="display:flex;gap:8px;justify-content:flex-end;"><button id="__elt_batch_retry" style="padding:6px 16px;border:none;border-radius:6px;background:#5b6abf;color:#fff;cursor:pointer;font-size:13px;">重试失败项</button><button id="__elt_batch_close" style="padding:6px 16px;border:1px solid #d0d0d0;border-radius:6px;background:#f8f8f8;cursor:pointer;font-size:13px;">关闭</button></div></div>`;
  o.querySelector('#__elt_batch_retry').addEventListener('click', () => { o.remove(); batchAnalyzeAll(); });
  o.querySelector('#__elt_batch_close').addEventListener('click', () => { o.remove(); });
  document.documentElement.appendChild(o);
}

/**
 * 从 storage 恢复页面的标注（页面刷新后重新高亮）
 */
function restoreAnnotationsFromStorage() {
  const url = window.location.href;
  chrome.storage.local.get(url, (items) => {
    const annotations = items[url] || [];
    if (annotations.length === 0) return;

    // 收集 body 下所有 TextNode
    const textNodes = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      null,
      false
    );
    let node;
    while ((node = walker.nextNode())) {
      textNodes.push(node);
    }

    annotations.forEach((ann) => {
      if (!ann.text) return;

      // 在 TextNode 中查找标注文本
      for (const textNode of textNodes) {
        const content = textNode.textContent;
        const idx = content.indexOf(ann.text);
        if (idx === -1) continue;

        try {
          const range = document.createRange();
          range.setStart(textNode, idx);
          range.setEnd(textNode, idx + ann.text.length);
          highlightRange(range, ann.id, ann.type);
        } catch (e) {
          console.warn('[ELT] restore annotation failed:', ann.id, e.message);
        }
        break;
      }
    });
    // 恢复完成后更新工具栏
    updateToolbarStats();
  });
}

// ===== SPA 翻页标注清除检测（ankiuser.net/study） =====

/**
 * AnkiWeb 翻卡场景精准处理
 *
 * Show Answer → 同卡，SvelteKit 重绘会销毁标注 span，需重新注入
 * Again/Hard/Good/Easy → 翻新卡，清空所有（DOM + 内存 + storage）
 */

let _cachedQaClone = null; // Show Answer 时的 #qa DOM 克隆（含标注 span）
let _cachedCardText = null; // 用于对比的卡片纯文本（无 HTML 标签）
let _pendingShowAnswer = false; // Observer 跳过标志

function setupAnnotationWatcher() {
  if (_annotationWatcher) return;

  // 1. MutationObserver：检测标注被 SvelteKit 清除后清理内存（仅非 Show Answer 场景）
  let restoreTimer = null;
  _annotationWatcher = new MutationObserver(() => {
    if (_pendingShowAnswer) return; // Show Answer 过渡期跳过
    if (restoreTimer) clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => {
      if (_analysisState.size > 0 && document.querySelectorAll('[data-ann-id]').length === 0) {
        _analysisState.clear();
        updateToolbarStats();
      }
    }, 100);
  });
  _annotationWatcher.observe(document.body, { childList: true, subtree: true });

  // 2. 按钮拦截（捕获阶段，在 SvelteKit 之前执行）
  document.addEventListener('click', (e) => {
    const ansarea = document.getElementById('ansarea');
    if (!ansarea || !ansarea.contains(e.target)) return;
    const btn = e.target.closest('button');
    if (!btn) return;
    const text = btn.textContent.trim();

    if (text === 'Show Answer') {
      // 同卡翻答案面：预存标注快照，稍后恢复
      _pendingShowAnswer = true;
      captureAnnotations();
      updateToolbarStats();
      scheduleRestore();
      return;
    }

    // Again / Hard / Good / Easy → 翻新卡，清空一切
    if (['Again', 'Hard', 'Good', 'Easy'].includes(text)) {
      _pendingShowAnswer = false;
      _cachedQaClone = null;
      _cachedCardText = null;
      clearForCardTransition();
    }
  }, true);
}

/** 缓存 #qa DOM 克隆 + 纯文本快照 */
function captureAnnotations() {
  const qa = document.getElementById('qa');
  if (!qa) return [];
  _cachedQaClone = qa.cloneNode(true);
  _cachedCardText = qa.textContent.trim();
  return Array.from(qa.querySelectorAll('[data-ann-id]')).map((span) => ({
    id: span.dataset.annId,
    type: span.className.replace('ann-', ''),
    text: span.textContent,
  }));
}

/** 等待 SvelteKit 渲染完成后，用克隆恢复标注 */
function scheduleRestore() {
  setTimeout(() => {
    if (!_cachedQaClone) return;
    restoreAnnotationsFromCache();
  }, 300);
  setTimeout(() => {
    _pendingShowAnswer = false;
    _cachedQaClone = null;
    _cachedCardText = null;
  }, 2000);
}

/** 对比卡片纯文本 → 同卡则用克隆替换恢复标注 */
function restoreAnnotationsFromCache() {
  const qa = document.getElementById('qa');
  if (!qa || !_cachedQaClone) return;

  const currentHtml = qa.innerHTML;
  const answerPos = currentHtml.indexOf('<hr id="answer">');

  // 取卡片部分的纯文本（去掉 HTML 标签），与缓存的纯文本对比
  const cardHtml = answerPos !== -1 ? currentHtml.substring(0, answerPos) : currentHtml;
  const currentText = cardHtml.replace(/<[^>]*>/g, '').trim();

  // 纯文本不同 → 换卡了
  if (currentText !== _cachedCardText) return;

  // 同卡 → 用克隆替换（含有标注 span）+ 追加答案
  const answerHtml = answerPos !== -1 ? currentHtml.substring(answerPos) : '';
  qa.innerHTML = _cachedQaClone.innerHTML + answerHtml;
  updateToolbarStats();
}

/** 翻新卡前清空所有标注数据 */
function clearForCardTransition() {
  // 清除 DOM 标注
  document.querySelectorAll('[data-ann-id]').forEach((span) => {
    const parent = span.parentNode;
    if (parent) {
      const textNode = document.createTextNode(span.textContent);
      parent.replaceChild(textNode, span);
      parent.normalize();
    }
  });
  // 清除内存
  _analysisState.clear();
  // 清除 storage（当前 URL 下的所有标注数据）
  chrome.storage.local.remove(window.location.href, () => {
    updateToolbarStats();
  });
}

// ===== 初始化 =====
function init() {
  // 从 storage 恢复当前页面的标注模式状态（按 URL 独立存储）
  chrome.storage.local.get('_enabled_' + window.location.href, (result) => {
    enabled = result['_enabled_' + window.location.href] === true;
    // enabled 确定后才更新工具栏（关闭时不显示）
    updateToolbarStats();
  });

  document.addEventListener('mouseup', onMouseUp);

  // 页面加载 → 恢复标注
  restoreAnnotationsFromStorage();

  // 标注悬停 → AI 分析按钮（事件代理）
  document.addEventListener('mouseenter', onAnnotationEnter, true);
  document.addEventListener('mouseleave', onAnnotationLeave, true);

  // 单击标注 → 查看缓存分析结果
  document.addEventListener('click', onAnnotationClick);

  // 滚动时隐藏 AI 按钮
  window.addEventListener('scroll', () => {
    if (_aiButton && _aiButton.style.display !== 'none') {
      scheduleHideAiButton();
    }
  }, true);

  // ankiuser.net/study 页面：监听 DOM 变化检测翻卡导致的标注清除
  if (window.location.hostname === 'ankiuser.net' && window.location.pathname.startsWith('/study')) {
    setupAnnotationWatcher();
  }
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

  updateToolbarStats();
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

  // 更新 storage（清除缓存的分析结果）
  const url = window.location.href;
  chrome.storage.local.get(url, (result) => {
    const annotations = result[url] || [];
    const found = annotations.find((a) => a.id === annId);
    if (found) {
      found.type = newType;
      found.aiResult = undefined; // 类型变更，缓存失效
      found.updatedAt = new Date().toISOString();
    }
    chrome.storage.local.set({ [url]: annotations });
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
    parent.normalize();
  }

  // 从 storage 删除
  const url = window.location.href;
  chrome.storage.local.get(url, (result) => {
    const annotations = result[url] || [];
    const filtered = annotations.filter((a) => a.id !== annId);
    chrome.storage.local.set({ [url]: filtered });
  });

  updateToolbarStats();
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
      // 按 URL 独立存储，每个页面有自己的开关状态
      chrome.storage.local.set({ ['_enabled_' + window.location.href]: enabled });
      updateToolbarStats(); // 立即显示/隐藏工具栏
      sendResponse({ enabled });
      break;
    case 'getAnnotations':
      const anns = document.querySelectorAll('[data-ann-id]');
      const ids = Array.from(anns).map((el) => el.dataset.annId);
      sendResponse({ ids });
      break;

    case 'clearAnnotations':
      // 从 DOM 移除所有标注高亮
      const spans = document.querySelectorAll('[data-ann-id]');
      spans.forEach((span) => {
        const parent = span.parentNode;
        if (parent) {
          const textNode = document.createTextNode(span.textContent);
          parent.replaceChild(textNode, span);
          parent.normalize();
        }
      });
      // 清除分析状态缓存
      _analysisState.clear();
      // 从 storage 清除当前页面的标注数据
      chrome.storage.local.remove(window.location.href, () => {
        updateToolbarStats();
        sendResponse({ ok: true, count: spans.length });
      });
      return true; // 异步响应
  }
  return true;
});

// ===== 启动 =====
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
