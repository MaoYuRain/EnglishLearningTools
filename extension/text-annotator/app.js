/**
 * 手动文本标注 — 主逻辑
 *
 * 用于 PDF / 图片等无法被 content script 选中标注的场景。
 * 用户粘贴英文文本到本页面，在阅读区选中标注并享用扩展的所有 AI / Anki 能力。
 *
 * 依赖：
 *   - lib/annotator.js (ES Module, import)
 *   - lib/api.js (全局 window.ELT_API)
 */

import {
  dedupeAnnotations,
  inferType,
  findSentenceContext,
  countWords,
} from '../lib/annotator.js';

// ===== State =====
const state = {
  sessionId: '',
  headline: '',
  sourceText: '',
  annotations: [],
  aiResults: {},        // { annId: { analysis: string, cachedAt: string } }
  bulkMode: false,
  sidebarCollapsed: false,
  annotationListExpanded: false,
  fontSize: 16,
};

// ===== AI Analysis State (memory cache + debounce) =====
const _analysisState = new Map(); // annId → { status: 'analyzing'|'done'|'error', result?, error? }
let _aiButton = null;
let _aiButtonTimer = null;
let _currentAnnEl = null;

// ===== DOM References =====
const $ = (id) => document.getElementById(id);
const els = {
  sidebarToggleBtn: $('sidebarToggleBtn'),
  sidebarBody: $('sidebarBody'),
  headlineInput: $('headlineInput'),
  sourceInput: $('sourceInput'),
  loadBtn: $('loadBtn'),
  clearBtn: $('clearBtn'),
  bulkMode: $('bulkMode'),
  reader: $('reader'),
  readerStatus: $('readerStatus'),
  statWords: $('statWords'),
  statWordCount: $('statWordCount'),
  statPhraseCount: $('statPhraseCount'),
  statSentenceCount: $('statSentenceCount'),
  statCoverage: $('statCoverage'),
  annotationList: $('annotationList'),
  annotationCountLabel: $('annotationCountLabel'),
  annotationToggleBtn: $('annotationToggleBtn'),
  annotationSectionContent: $('annotationSectionContent'),
  copyTxtBtn: $('copyTxtBtn'),
  downloadTxtBtn: $('downloadTxtBtn'),
  exportJsonBtn: $('exportJsonBtn'),
  copyJsonBtn: $('copyJsonBtn'),
  importJsonBtn: $('importJsonBtn'),
  importJsonInput: $('importJsonInput'),
  saveStatus: $('saveStatus'),
  copyToast: $('copyToast'),

  // Modal
  modalMask: $('modalMask'),
  modalText: $('modalText'),
  modalType: $('modalType'),
  modalNote: $('modalNote'),
  modalSaveBtn: $('modalSaveBtn'),
  modalDeleteBtn: $('modalDeleteBtn'),
  modalBulkDeleteBtn: $('modalBulkDeleteBtn'),
  modalCancelBtn: $('modalCancelBtn'),

  // AI Modal
  aiModalOverlay: $('__elt_ai_modal_overlay'),
  aiModalBody: $('aiModalBody'),

  // Font size
  fontDecreaseBtn: $('fontDecreaseBtn'),
  fontIncreaseBtn: $('fontIncreaseBtn'),
  fontSizeLabel: $('fontSizeLabel'),

  // Batch
  batchAnalyzeBtn: $('batchAnalyzeBtn'),
  batchProgress: $('batchProgress'),
  batchProgressFill: $('batchProgressFill'),
  batchProgressText: $('batchProgressText'),
  batchResults: $('batchResults'),
};

// ===== Helpers =====

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'ann_' + Date.now() + '_' + Math.random().toString(16).slice(2);
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function normalizeText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function getFirstNonEmptyLine(text) {
  return String(text || '').split(/\n+/).map(s => s.trim()).find(Boolean) || '';
}

function sanitizeFilename(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'untitled';
}

function getHeadline() {
  return state.headline || getFirstNonEmptyLine(state.sourceText) || 'untitled';
}

function formatDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildFilename(ext) {
  return `${formatDate()} ${sanitizeFilename(getHeadline())}.${ext}`;
}

function showStatus(text, mode = 'ok') {
  els.saveStatus.textContent = text;
  els.saveStatus.style.color = mode === 'error' ? 'var(--danger)' : 'var(--ok)';
}

function showToast(text) {
  if (!els.copyToast) return;
  els.copyToast.textContent = text;
  els.copyToast.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => els.copyToast.classList.remove('show'), 1400);
}

// ===== Annotation CRUD =====

function getSortedAnnotations() {
  return [...state.annotations].sort((a, b) => a.start - b.start || a.end - b.end);
}

function computeCoverage() {
  if (!state.sourceText) return 0;
  const anns = getSortedAnnotations();
  let total = 0;
  for (const ann of anns) {
    total += (state.sourceText.slice(ann.start, ann.end).match(/\S/g) || []).length;
  }
  const base = (state.sourceText.match(/\S/g) || []).length || 0;
  return base ? total / base : 0;
}

function computeStats() {
  const anns = state.annotations;
  return {
    totalWords: countWords(state.sourceText),
    wordCount: anns.filter(a => a.type === 'word').length,
    phraseCount: anns.filter(a => a.type === 'phrase').length,
    sentenceCount: anns.filter(a => a.type === 'sentence').length,
    coverage: computeCoverage(),
    coverageText: `${(computeCoverage() * 100).toFixed(1)}%`,
  };
}

function typeClass(type) {
  return type === 'word' ? 'ann-word' : type === 'phrase' ? 'ann-phrase' : 'ann-sentence';
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function hasOverlapAny(start, end, excludeId) {
  return state.annotations.some(a => a.id !== excludeId && rangesOverlap(a.start, a.end, start, end));
}

function addAnnotation(start, end, type, note) {
  if (!state.sourceText || end <= start) return false;
  if (hasOverlapAny(start, end)) return false;
  const ann = {
    id: uid(),
    text: state.sourceText.slice(start, end).trim(),
    normalizedText: normalizeText(state.sourceText.slice(start, end)),
    type,
    note: note || '',
    start,
    end,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.annotations = dedupeAnnotations([...state.annotations, ann]);
  return true;
}

function removeAnnotationById(id) {
  state.annotations = state.annotations.filter(a => a.id !== id);
  delete state.aiResults[id];
}

function removeAnnotationsBySameText(id) {
  const target = state.annotations.find(a => a.id === id);
  if (!target) return;
  const key = normalizeText(target.text);
  state.annotations = state.annotations.filter(a => normalizeText(a.text) !== key);
  // Also remove ai results for deleted annotations
  for (const ann of state.annotations) {
    if (normalizeText(ann.text) !== key) {
      // Keep unrelated results
    }
  }
  // Clean up aiResults for deleted ones
  const remainingIds = new Set(state.annotations.map(a => a.id));
  for (const aid of Object.keys(state.aiResults)) {
    if (!remainingIds.has(aid)) delete state.aiResults[aid];
  }
}

function getAnnotationById(id) {
  return state.annotations.find(a => a.id === id) || null;
}

// ===== Selection Handling =====

function expandToTokenBoundaries(start, end) {
  const text = state.sourceText || '';
  while (start > 0 && /[A-Za-z0-9'’\-]/.test(text[start - 1])) start--;
  while (end < text.length && /[A-Za-z0-9'’\-]/.test(text[end])) end++;
  return { start, end };
}

function trimRangeEdges(start, end) {
  const text = state.sourceText || '';
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  while (start < end && /[.,!?;:()\[\]{}"“”‘’'`]/.test(text[start])) start++;
  while (end > start && /[.,!?;:()\[\]{}"“”‘’'`]/.test(text[end - 1])) end--;
  return { start, end };
}

function getSelectionOffsets() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!els.reader.contains(range.commonAncestorContainer)) return null;

  // Find start and end .reader-line elements
  const startLine = range.startContainer.nodeType === Node.ELEMENT_NODE
    ? range.startContainer.closest('.reader-line')
    : range.startContainer.parentElement?.closest('.reader-line');
  const endLine = range.endContainer.nodeType === Node.ELEMENT_NODE
    ? range.endContainer.closest('.reader-line')
    : range.endContainer.parentElement?.closest('.reader-line');
  if (!startLine || !endLine) return null;

  // Calculate absolute offsets
  function getAbsoluteOffset(lineEl, container, offset) {
    const base = Number(lineEl.dataset.lineStart || 0);
    const r = document.createRange();
    r.selectNodeContents(lineEl);
    r.setEnd(container, offset);
    return base + r.toString().length;
  }

  const start = getAbsoluteOffset(startLine, range.startContainer, range.startOffset);
  const end = getAbsoluteOffset(endLine, range.endContainer, range.endOffset);
  if (end <= start) return null;

  return { start, end, text: state.sourceText.slice(start, end) };
}

function resolveSelection(picked) {
  const raw = picked.text || '';
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const leftTrim = raw.indexOf(trimmed);
  const rightTrim = raw.length - leftTrim - trimmed.length;
  let start = picked.start + leftTrim;
  let end = picked.end - rightTrim;
  if (end <= start) return null;

  const cleaned = trimRangeEdges(start, end);
  start = cleaned.start;
  end = cleaned.end;
  if (end <= start) return null;

  const probeText = state.sourceText.slice(start, end).trim();
  let type = inferType(probeText);

  if (type === 'word' || type === 'phrase') {
    const expanded = expandToTokenBoundaries(start, end);
    const cleaned2 = trimRangeEdges(expanded.start, expanded.end);
    start = cleaned2.start;
    end = cleaned2.end;
    type = inferType(state.sourceText.slice(start, end).trim());
    if (type === 'sentence') type = 'phrase';
  } else {
    const cleaned2 = trimRangeEdges(start, end);
    start = cleaned2.start;
    end = cleaned2.end;
  }

  const text = state.sourceText.slice(start, end);
  if (!text.trim()) return null;
  return { start, end, text, type };
}

function handleSelection() {
  const picked = getSelectionOffsets();
  if (!picked) return;
  const resolved = resolveSelection(picked);
  if (!resolved) {
    window.getSelection()?.removeAllRanges();
    return;
  }
  const { start, end, text, type } = resolved;
  if (hasOverlapAny(start, end)) {
    window.getSelection()?.removeAllRanges();
    return;
  }
  let added = 0;
  if (state.bulkMode) {
    added = addBulkAnnotations(text, type);
  } else {
    added = addAnnotation(start, end, type) ? 1 : 0;
  }
  window.getSelection()?.removeAllRanges();
  if (added) {
    renderAll();
    scheduleSave();
  }
}

// ===== Bulk Mode =====

function isSingleWord(text) {
  return /^[A-Za-z]+(?:[''\-][A-Za-z]+)?$/.test(String(text || '').trim());
}

function generateWordForms(word) {
  const w = word.trim().toLowerCase();
  const set = new Set();
  if (!w) return [];
  set.add(w);
  if (w.endsWith('y') && w.length > 1 && !/[aeiou]y$/.test(w)) {
    set.add(w.slice(0, -1) + 'ies');
  } else {
    set.add(w + 's');
    set.add(w + 'es');
  }
  if (w.endsWith('e')) {
    set.add(w + 'd');
    set.add(w.slice(0, -1) + 'ing');
  } else {
    set.add(w + 'ed');
    set.add(w + 'ing');
  }
  if (w.endsWith('s')) set.add(w.slice(0, -1));
  return [...set].filter(Boolean);
}

function findAllOccurrences(text, needle, wholeWord) {
  const results = [];
  if (!needle) return results;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = wholeWord
    ? new RegExp(`\\b${escaped}\\b`, 'gi')
    : new RegExp(escaped, 'g');
  let match;
  while ((match = regex.exec(text)) !== null) {
    results.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
    if (regex.lastIndex === match.index) regex.lastIndex++;
  }
  return results;
}

function addBulkAnnotations(text, type) {
  let added = 0;
  if (type === 'word' && isSingleWord(text)) {
    const forms = generateWordForms(text);
    for (const form of forms) {
      const matches = findAllOccurrences(state.sourceText, form, true);
      for (const m of matches) {
        if (hasOverlapAny(m.start, m.end)) continue;
        state.annotations.push({
          id: uid(),
          text: state.sourceText.slice(m.start, m.end).trim(),
          normalizedText: normalizeText(state.sourceText.slice(m.start, m.end)),
          type,
          note: '',
          start: m.start,
          end: m.end,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        added++;
      }
    }
  } else {
    const matches = findAllOccurrences(state.sourceText, text, false);
    for (const m of matches) {
      if (hasOverlapAny(m.start, m.end)) continue;
      state.annotations.push({
        id: uid(),
        text: state.sourceText.slice(m.start, m.end).trim(),
        normalizedText: normalizeText(state.sourceText.slice(m.start, m.end)),
        type,
        note: '',
        start: m.start,
        end: m.end,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      added++;
    }
  }
  state.annotations = dedupeAnnotations(state.annotations);
  return added;
}

// ===== Rendering =====

function renderStats() {
  const stats = computeStats();
  els.statWords.textContent = stats.totalWords;
  els.statWordCount.textContent = stats.wordCount;
  els.statPhraseCount.textContent = stats.phraseCount;
  els.statSentenceCount.textContent = stats.sentenceCount;
  els.statCoverage.textContent = stats.coverageText;
}

function makeSegmentSpan(text, ann) {
  if (!ann) return escapeHtml(text);
  return `<span class="ann ${typeClass(ann.type)}" data-ann-id="${ann.id}">${escapeHtml(text)}</span>`;
}

function renderReader() {
  const text = state.sourceText;
  els.reader.classList.toggle('empty', !text);
  if (!text) {
    els.reader.innerHTML = '<div>粘贴文本到左侧，点击「加载文本」后显示在这里。</div>';
    els.readerStatus.textContent = '未加载文本';
    return;
  }
  const lines = text.split('\n');
  const anns = getSortedAnnotations();
  let html = '';
  let offset = 0;
  for (const lineText of lines) {
    const lineStart = offset;
    const lineEnd = offset + lineText.length;
    const points = [lineStart, lineEnd];
    const lineAnns = anns.filter(a => a.start < lineEnd && a.end > lineStart);
    for (const ann of lineAnns) {
      points.push(Math.max(lineStart, ann.start));
      points.push(Math.min(lineEnd, ann.end));
    }
    const uniq = [...new Set(points)].sort((a, b) => a - b);
    let inner = '';
    for (let i = 0; i < uniq.length - 1; i++) {
      const s = uniq[i];
      const e = uniq[i + 1];
      if (e <= s) continue;
      const segText = text.slice(s, e);
      const ann = lineAnns.find(a => a.start <= s && a.end >= e) || null;
      inner += makeSegmentSpan(segText, ann);
    }
    if (!inner) inner = '&nbsp;';
    html += `<div class="reader-line" data-line-start="${lineStart}" data-line-end="${lineEnd}">${inner}</div>`;
    offset = lineEnd + 1;
  }
  els.reader.innerHTML = html;
  els.readerStatus.textContent = `${countWords(text)} 词，${state.annotations.length} 条标注`;
}

function renderAnnotationList() {
  const list = getSortedAnnotations();
  els.annotationCountLabel.textContent = `${list.length} 条`;
  if (!list.length) {
    els.annotationList.innerHTML = '<div class="empty-note">暂无标注。选中文本后会自动出现。</div>';
    return;
  }

  // Group by sentence
  const groups = [];
  const sentenceMap = new Map();
  for (const ann of list) {
    if (ann.type === 'sentence') {
      const sentenceText = state.sourceText.slice(ann.start, ann.end).trim();
      if (sentenceText) groups.push({ order: ann.start, text: sentenceText, isSentenceOnly: true });
      continue;
    }
    const ctx = findSentenceContext(state.sourceText, ann.start, ann.end);
    if (!ctx.text) continue;
    const key = `${ctx.sentenceStart}-${ctx.sentenceEnd}`;
    let group = sentenceMap.get(key);
    if (!group) {
      group = { order: ctx.sentenceStart, sentence: ctx.text, items: [], isSentenceOnly: false };
      sentenceMap.set(key, group);
      groups.push(group);
    }
    if (!group.items.some(item => normalizeText(item) === normalizeText(ann.text))) {
      group.items.push(ann.text.trim());
    }
  }

  groups.sort((a, b) => a.order - b.order);
  const lines = groups.map(g =>
    g.isSentenceOnly ? g.text : `${g.sentence}（${g.items.join(', ')}）`
  );
  const summaryHtml = escapeHtml(lines.join('\n\n'));
  els.annotationList.innerHTML = `
    <div class="annotation-item">
      <div class="annotation-note">以下内容与复制 / TXT 导出的标注部分格式一致。</div>
      <div class="annotation-main" style="white-space:pre-wrap;margin-top:10px;">${summaryHtml}</div>
    </div>`;
}

function renderAll() {
  renderStats();
  renderReader();
  renderAnnotationList();
}

// ===== Font Size Control =====

const FONT_SIZE_MIN = 14;
const FONT_SIZE_MAX = 28;
const FONT_SIZE_STEP = 2;

function applyFontSize() {
  if (els.reader) {
    els.reader.style.fontSize = state.fontSize + 'px';
  }
  if (els.fontSizeLabel) {
    els.fontSizeLabel.textContent = String(state.fontSize);
  }
}

function changeFontSize(delta) {
  const newSize = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, state.fontSize + delta));
  if (newSize === state.fontSize) return;
  state.fontSize = newSize;
  applyFontSize();
  scheduleSave();
}

// ===== Analysis Status Toast =====

let _toastTimer = null;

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

function completeAnalysisStatus(message, type) {
  clearTimeout(_toastTimer);
  const el = document.getElementById('__elt_analysis_status');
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

function hideAnalysisStatus() {
  clearTimeout(_toastTimer);
  const el = document.getElementById('__elt_analysis_status');
  if (el) {
    el.classList.remove('show');
    el.style.display = 'none';
  }
}

// ===== Floating AI Button =====

function createAiButton() {
  if (_aiButton) return _aiButton;
  _aiButton = document.createElement('button');
  _aiButton.id = '__elt_ai_btn';
  _aiButton.textContent = '🤖 AI 分析';
  _aiButton.addEventListener('mouseenter', () => {
    clearTimeout(_aiButtonTimer);
  });
  _aiButton.addEventListener('mouseleave', () => {
    scheduleHideAiButton();
  });
  _aiButton.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!_currentAnnEl) return;
    const annId = _currentAnnEl.dataset.annId;
    const st = annId ? _analysisState.get(annId) : null;
    if (st?.status === 'done' && st.result) {
      showCachedResultModal(st.result, _currentAnnEl);
    } else if (st?.status === 'analyzing') {
      return; // debounce
    } else if (annId && state.aiResults[annId]) {
      // 批量分析的结果：_analysisState 未记录但 state.aiResults 有缓存
      showCachedResultModal(state.aiResults[annId].analysis, _currentAnnEl);
    } else {
      handleAiAnalysis(_currentAnnEl);
    }
  });
  document.documentElement.appendChild(_aiButton);
  return _aiButton;
}

function showAiButton(annEl) {
  const btn = createAiButton();
  const annId = annEl.dataset.annId;
  const st = annId ? _analysisState.get(annId) : null;

  // Button text based on state
  if (st?.status === 'analyzing') {
    btn.textContent = '分析中...';
    btn.classList.add('loading');
  } else if (st?.status === 'done' && st.result) {
    btn.textContent = '✅ 查看结果';
    btn.classList.remove('loading');
  } else if (st?.status === 'error') {
    btn.textContent = '🔄 重新分析';
    btn.classList.remove('loading');
  } else {
    // 批量分析的结果：_analysisState 无条目但 state.aiResults 有缓存
    if (annId && state.aiResults[annId]) {
      btn.textContent = '✅ 查看结果';
      btn.classList.remove('loading');
    } else {
      btn.textContent = '🤖 AI 分析';
      btn.classList.remove('loading');
    }
  }

  // Position below the annotation
  const rect = annEl.getBoundingClientRect();
  btn.style.left = Math.max(0, rect.left + rect.width / 2 - 50) + 'px';
  btn.style.top = (rect.bottom + 4) + 'px';
  btn.style.display = 'block';

  _currentAnnEl = annEl;
  clearTimeout(_aiButtonTimer);
}

function scheduleHideAiButton() {
  clearTimeout(_aiButtonTimer);
  _aiButtonTimer = setTimeout(() => {
    hideAiButton();
  }, 200);
}

function hideAiButton() {
  if (_aiButton) _aiButton.style.display = 'none';
  _currentAnnEl = null;
}

async function handleAiAnalysis(annEl) {
  const annId = annEl.dataset.annId;
  if (!annId) return;
  const ann = getAnnotationById(annId);
  if (!ann) return;

  // Mark as analyzing
  _analysisState.set(annId, { status: 'analyzing' });
  const btn = createAiButton();
  btn.textContent = '分析中...';
  btn.classList.add('loading');

  try {
    showAnalysisStatus(ann.text.trim());
    const type = ann.type;
    const ctx = findSentenceContext(state.sourceText, ann.start, ann.end);

    // Collect sibling annotations in the same sentence
    const siblingAnns = state.annotations.filter(a => {
      if (a.id === annId) return true;
      const aCtx = findSentenceContext(state.sourceText, a.start, a.end);
      return aCtx.sentenceStart === ctx.sentenceStart && aCtx.sentenceEnd === ctx.sentenceEnd;
    });

    const apiParams = {
      context: ctx.text,
      toBeExplainedList: siblingAnns.map(a => a.text.trim()).filter(Boolean),
      toBeExplainedSentence: type === 'sentence' ? ctx.text : '',
    };

    let analysis;
    if (type === 'sentence') {
      const [structureResult, chunkResult] = await Promise.all([
        window.ELT_API.callSentenceAnalyze(ctx.text, ctx.text),
        window.ELT_API.callAiAnalyze(apiParams),
      ]);
      analysis = JSON.stringify({ type: 'sentence', structureResult, chunkResult });
    } else {
      analysis = await window.ELT_API.callAiAnalyze(apiParams);
    }

    // Cache
    state.aiResults[annId] = { analysis, cachedAt: new Date().toISOString() };
    // Also share with siblings
    for (const sa of siblingAnns) {
      if (sa.id !== annId) {
        state.aiResults[sa.id] = { analysis, cachedAt: new Date().toISOString() };
      }
    }
    _analysisState.set(annId, { status: 'done', result: analysis });
    scheduleSave();
    completeAnalysisStatus('AI 分析完成', 'success');

    hideAiButton();
    renderAiResult(analysis, type === 'sentence', false, annId);
  } catch (err) {
    const msg = err.message || 'AI 分析请求失败';
    _analysisState.set(annId, { status: 'error', error: msg });
    completeAnalysisStatus(msg, 'error');
    btn.textContent = '🔄 重新分析';
    btn.classList.remove('loading');
    showAiModal(`<div class="ai-result-error">${escapeHtml(msg)}</div>`);
  }
}

function showCachedResultModal(analysis, annEl) {
  const annId = annEl?.dataset?.annId;
  renderAiResult(analysis, annEl?.classList?.contains?.('ann-sentence'), true, annId);
}

// ===== Storage =====

const STORAGE_KEY_PREFIX = '_manual_text_';

function storageKey() {
  return STORAGE_KEY_PREFIX + state.sessionId;
}

function buildExportData() {
  return {
    sessionId: state.sessionId,
    savedAt: new Date().toISOString(),
    headline: state.headline,
    sourceText: state.sourceText,
    settings: {
      bulkMode: state.bulkMode,
      fontSize: state.fontSize,
    },
    annotations: state.annotations.map(a => ({ ...a })),
    aiResults: state.aiResults,
  };
}

function applyImportedData(data) {
  if (!data || typeof data !== 'object') throw new Error('数据无效');
  state.sessionId = data.sessionId || uid();
  state.headline = String(data.headline || '');
  state.sourceText = String(data.sourceText || '');
  els.sourceInput.value = state.sourceText;
  state.bulkMode = !!(data.settings && data.settings.bulkMode);
  state.fontSize = (data.settings && typeof data.settings.fontSize === 'number')
    ? Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, data.settings.fontSize))
    : 16;
  state.annotations = (Array.isArray(data.annotations) ? data.annotations : [])
    .map(a => ({
      ...a,
      id: a.id || uid(),
      normalizedText: normalizeText(a.text),
    }))
    .filter(a => a.end > a.start);
  state.aiResults = (data.aiResults && typeof data.aiResults === 'object') ? data.aiResults : {};
  state.annotations = dedupeAnnotations(state.annotations);
  syncInputs();
  applyFontSize();
  renderAll();
}

function syncInputs() {
  els.headlineInput.value = state.headline;
  els.bulkMode.checked = state.bulkMode;
  document.body.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  if (els.sidebarToggleBtn) {
    els.sidebarToggleBtn.textContent = state.sidebarCollapsed ? '☰' : '✕';
  }
  if (els.annotationSectionContent) {
    els.annotationSectionContent.classList.toggle('hidden', !state.annotationListExpanded);
  }
  if (els.annotationToggleBtn) {
    els.annotationToggleBtn.textContent = state.annotationListExpanded ? '收起' : '展开';
  }
}

let saveTimer = null;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveToStorage, 500);
}

async function saveToStorage() {
  try {
    await chrome.storage.local.set({ [storageKey()]: buildExportData() });
  } catch (err) {
    console.warn('[TextAnnotator] save error:', err);
  }
}

async function loadFromStorage() {
  try {
    const items = await chrome.storage.local.get(storageKey());
    const data = items[storageKey()];
    if (data && data.sourceText) {
      applyImportedData(data);
      showStatus('已自动恢复上次草稿。');
      return true;
    }
  } catch (err) {
    console.warn('[TextAnnotator] load error:', err);
  }
  return false;
}

// ===== Export =====

function buildSentenceContextRange(start, end) {
  const text = state.sourceText || '';
  let left = start;
  let right = end;
  while (left > 0) {
    const ch = text[left - 1];
    if (/[\n\r]/.test(ch) || /[.!?。！？]/.test(ch)) break;
    left--;
  }
  while (left < text.length && /\s/.test(text[left])) left++;
  while (right < text.length) {
    const ch = text[right];
    if (/[\n\r]/.test(ch)) break;
    right++;
    if (/[.!?。！？]/.test(ch)) break;
  }
  while (right < text.length && /[\)\]"'”’]/.test(text[right])) right++;
  return { start: left, end: right, text: text.slice(left, right).trim() };
}

function buildAnnotationSummaryLines() {
  const annotations = getSortedAnnotations();
  if (!annotations.length) return [];
  const groups = [];
  const sentenceMap = new Map();

  for (const ann of annotations) {
    if (ann.type === 'sentence') {
      const sentenceText = state.sourceText.slice(ann.start, ann.end).trim();
      if (sentenceText) groups.push({ order: ann.start, text: sentenceText, isSentenceOnly: true });
      continue;
    }
    const ctx = buildSentenceContextRange(ann.start, ann.end);
    if (!ctx.text) continue;
    const key = `${ctx.start}-${ctx.end}`;
    let group = sentenceMap.get(key);
    if (!group) {
      group = { order: ctx.start, sentence: ctx.text, items: [], isSentenceOnly: false };
      sentenceMap.set(key, group);
      groups.push(group);
    }
    if (!group.items.some(item => normalizeText(item) === normalizeText(ann.text))) {
      group.items.push(ann.text.trim());
    }
  }

  return groups
    .sort((a, b) => a.order - b.order)
    .map(group => group.isSentenceOnly ? group.text : `${group.sentence}（${group.items.join(', ')}）`);
}

function createTextFileContent() {
  const summaryLines = buildAnnotationSummaryLines();
  return [
    'Source Text:',
    state.sourceText || '',
    '',
    'Annotations (grouped by sentence):',
    summaryLines.length ? summaryLines.join('\n\n') : '(empty)',
    '',
    `Total: ${state.annotations.length} annotations`,
    `Words: ${countWords(state.sourceText)}`,
  ].join('\n');
}

async function copyText(text, successText, toastText) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    copied = document.execCommand('copy');
    ta.remove();
  }
  if (copied) {
    showStatus(successText || '已复制到剪贴板。');
    if (toastText) showToast(toastText);
  } else {
    showStatus('复制失败，请手动重试。', 'error');
  }
  return copied;
}

function downloadBlob(content, type, filename) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 800);
}

function exportJson() {
  const content = JSON.stringify(buildExportData(), null, 2);
  downloadBlob(content, 'application/json;charset=utf-8', buildFilename('json'));
  showStatus('JSON 已导出。');
}

function importJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      applyImportedData(data);
      scheduleSave();
      showStatus('JSON 已导入。');
    } catch {
      showStatus('JSON 导入失败：文件格式不正确。', 'error');
    }
  };
  reader.readAsText(file, 'utf-8');
}

// ===== AI Analysis =====

async function analyzeAnnotations(annIds) {
  if (!annIds || annIds.length === 0) return;
  if (!window.ELT_API) {
    showStatus('AI API 未加载，请刷新页面重试。', 'error');
    return;
  }
  const annotations = annIds.map(id => getAnnotationById(id)).filter(Boolean);
  if (annotations.length === 0) return;

  showAiModal('<div class="ai-result-loading">分析中…</div>');

  try {
    // Find sentence context for the annotation group
    const firstAnn = annotations[0];
    const ctx = findSentenceContext(state.sourceText, firstAnn.start, firstAnn.end);
    const groupedAnnotations = state.annotations.filter(a => {
      if (annIds.includes(a.id)) return true;
      const aCtx = findSentenceContext(state.sourceText, a.start, a.end);
      return aCtx.sentenceStart === ctx.sentenceStart && aCtx.sentenceEnd === ctx.sentenceEnd;
    });

    const apiParams = {
      context: ctx.text,
      toBeExplainedList: groupedAnnotations.map(a => a.text.trim()).filter(Boolean),
      toBeExplainedSentence: firstAnn.type === 'sentence' ? ctx.text : '',
    };

    let analysis;
    if (firstAnn.type === 'sentence') {
      const [structureResult, chunkResult] = await Promise.all([
        window.ELT_API.callSentenceAnalyze(ctx.text, ctx.text),
        window.ELT_API.callAiAnalyze(apiParams),
      ]);
      analysis = JSON.stringify({ type: 'sentence', structureResult, chunkResult });
    } else {
      analysis = await window.ELT_API.callAiAnalyze(apiParams);
    }

    // Cache results
    for (const ann of groupedAnnotations) {
      state.aiResults[ann.id] = { analysis, cachedAt: new Date().toISOString() };
    }
    scheduleSave();

    // Render AI result
    renderAiResult(analysis, firstAnn.type === 'sentence');
  } catch (err) {
    const msg = err.message || 'AI 分析请求失败';
    showAiModal(`<div class="ai-result-error">${escapeHtml(msg)}</div>`);
  }
}

async function batchAnalyzeAll() {
  if (!window.ELT_API) {
    showStatus('AI API 未加载，请刷新页面重试。', 'error');
    return;
  }
  const anns = getSortedAnnotations();
  if (anns.length === 0) {
    showStatus('请先在文本上标注内容。', 'error');
    return;
  }

  // Group by sentence
  const groups = [];
  const processed = new Set();
  for (const ann of anns) {
    if (processed.has(ann.id)) continue;
    const ctx = findSentenceContext(state.sourceText, ann.start, ann.end);
    const groupAnns = anns.filter(a => {
      if (processed.has(a.id)) return false;
      const aCtx = findSentenceContext(state.sourceText, a.start, a.end);
      return aCtx.sentenceStart === ctx.sentenceStart && aCtx.sentenceEnd === ctx.sentenceEnd;
    });
    groupAnns.forEach(a => processed.add(a.id));
    // 跳过整组都已缓存的分析
    if (groupAnns.every(a => state.aiResults[a.id])) continue;
    const hasSentence = groupAnns.some(a => a.type === 'sentence');
    groups.push({
      sentenceText: ctx.text,
      toBeExplainedList: groupAnns.map(a => a.text.trim()).filter(Boolean),
      toBeExplainedSentence: hasSentence ? ctx.text : '',
      annotationIds: groupAnns.map(a => a.id),
    });
  }

  if (groups.length === 0) return;

  showAnalysisStatus('批量分析 ' + groups.length + ' 组');
  // Show progress panel
  showBatchProgressUI(groups);

  const CONCURRENCY = 5;
  const queue = groups.map((g, i) => ({ group: g, index: i }));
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

      const runOne = () => {
        const analyzePromise = group.toBeExplainedSentence
          ? Promise.all([
              window.ELT_API.callSentenceAnalyze(group.sentenceText, group.sentenceText),
              window.ELT_API.callAiAnalyze(apiParams),
            ]).then(([structureResult, chunkResult]) =>
              JSON.stringify({ type: 'sentence', structureResult, chunkResult })
            )
          : window.ELT_API.callAiAnalyze(apiParams);
        return analyzePromise
          .then(analysis => {
            group.annotationIds.forEach(annId => {
              state.aiResults[annId] = { analysis, cachedAt: new Date().toISOString() };
            });
            updateBatchItemStatus(index, 'done');
          })
          .catch(err => {
            updateBatchItemStatus(index, 'error');
            errors.push({ sentence: group.sentenceText.slice(0, 50), error: err.message || '分析失败' });
          });
      };

      const promise = runOne().finally(() => {
        inFlight.delete(promise);
        completed++;
        updateBatchProgress(completed, groups.length);
      });
      inFlight.add(promise);
    }
    if (inFlight.size > 0) await Promise.race(inFlight);
  }

  scheduleSave();
  hideBatchProgressUI();
  showBatchComplete(completed, groups.length, errors);
}

function showBatchProgressUI(groups) {
  els.batchProgress.classList.remove('hidden');
  els.batchProgressFill.style.width = '0%';
  els.batchProgressText.textContent = `0 / ${groups.length}`;

  const listHtml = groups.map((g, i) =>
    `<div class="batch-item" id="batch_item_${i}">
      <span class="batch-item-status batch-item-pending"></span>
      <span class="batch-item-text">${escapeHtml(g.sentenceText.slice(0, 60))}</span>
    </div>`
  ).join('');

  els.batchResults.classList.remove('hidden');
  els.batchResults.innerHTML = `<div class="batch-progress-list">${listHtml}</div>`;
  els.batchAnalyzeBtn.disabled = true;
  els.batchAnalyzeBtn.textContent = '分析中…';
}

function updateBatchItemStatus(index, status) {
  const item = document.getElementById('batch_item_' + index);
  if (!item) return;
  const dot = item.querySelector('.batch-item-status');
  if (!dot) return;
  dot.className = 'batch-item-status batch-item-' + status;
}

function updateBatchProgress(completed, total) {
  const pct = Math.round((completed / total) * 100);
  els.batchProgressFill.style.width = pct + '%';
  els.batchProgressText.textContent = `${completed} / ${total}`;
}

function hideBatchProgressUI() {
  els.batchResults.classList.add('hidden');
  els.batchProgress.classList.add('hidden');
  els.batchAnalyzeBtn.disabled = false;
  els.batchAnalyzeBtn.textContent = '🤖 批量分析';
}

function showBatchComplete(ok, total, errors) {
  if (errors.length === 0) {
    completeAnalysisStatus('批量分析完成！共分析 ' + total + ' 组句子', 'success');
    showStatus(`✅ 批量分析完成！共分析 ${total} 组句子。请悬停标注并点击 "✅ 查看结果" 查看。`);
  } else {
    completeAnalysisStatus('分析完成 ' + ok + '/' + total + '，' + errors.length + ' 组失败', 'error');
    showStatus(`⚠️ 分析完成：成功 ${ok}/${total}，${errors.length} 组失败。`, 'error');
    showBatchErrorModal(ok, total, errors);
  }
}

function showBatchErrorModal(ok, total, errors) {
  const list = errors.map((e, i) =>
    `<div style="margin:4px 0;font-size:12px;color:var(--danger);">
      <strong>#${i + 1}</strong> ${escapeHtml(e.sentence)} — ${escapeHtml(e.error)}
    </div>`
  ).join('');
  showAiModal(`
    <div style="text-align:center;padding:20px;">
      <h3 style="margin:0 0 8px;color:#e67e22;">⚠️ 部分分析失败</h3>
      <p style="font-size:13px;color:#666;">成功 ${ok} / ${total} 组</p>
      <div style="max-height:200px;overflow-y:auto;margin:12px 0;">${list}</div>
      <button id="batchRetryBtn" class="success" style="margin-top:8px;">🔄 重试失败项</button>
    </div>
  `);
  document.getElementById('batchRetryBtn')?.addEventListener('click', () => {
    hideAiModal();
    batchAnalyzeAll();
  });
}

function showAllAiResults() {
  const anns = getSortedAnnotations();
  if (anns.length === 0 || Object.keys(state.aiResults).length === 0) {
    showStatus('暂无 AI 分析结果。');
    return;
  }
  const html = anns.map(ann => {
    const result = state.aiResults[ann.id];
    const cachedBadge = result ? '<span class="ai-cached-badge">已缓存</span>' : '';
    const resultHtml = result ? enhanceAnkiCodeBlocks(renderMarkdownToHtml(result.analysis)) : '<span class="muted">未分析</span>';
    return `<div style="margin-bottom:20px;padding-bottom:16px;border-bottom:1px solid var(--line);">
      <div style="font-weight:600;font-size:14px;margin-bottom:8px;">
        ${escapeHtml(ann.text)} ${cachedBadge}
      </div>
      <div class="ai-explanation">${resultHtml}</div>
    </div>`;
  }).join('');
  showAiModal(`<div class="ai-explanation">${html}</div>`);
}

// ===== AI Result Modal =====

let _aiModalCached = false;
let _aiModalAnnId = null;

function showAiModal(html, opts = {}) {
  els.aiModalBody.innerHTML = html;
  _aiModalCached = !!opts.isCached;
  _aiModalAnnId = opts.annId || null;

  // Update header badge
  const headerEl = els.aiModalOverlay.querySelector('.ai-modal-header h2');
  if (headerEl) {
    let title = '🤖 AI 分析结果';
    if (_aiModalCached) title += ' <span class="ai-cached-badge">已缓存</span>';
    headerEl.innerHTML = title;
  }

  // Update footer: reanalyze button before close
  const footer = els.aiModalOverlay.querySelector('.ai-modal-footer');
  if (footer) {
    // Remove existing reanalyze button if any
    const oldBtn = footer.querySelector('.ai-btn-reanalyze');
    if (oldBtn) oldBtn.remove();
    // Add reanalyze button if annId is known
    if (_aiModalAnnId) {
      const reBtn = document.createElement('button');
      reBtn.className = 'ai-btn-reanalyze';
      reBtn.textContent = '🔄 重新分析';
      footer.insertBefore(reBtn, footer.firstChild);
    }
  }

  els.aiModalOverlay.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function hideAiModal() {
  _aiModalCached = false;
  _aiModalAnnId = null;
  els.aiModalOverlay.style.display = 'none';
  document.body.style.overflow = '';
}

function renderAiResult(analysis, isSentence, isCached = false, annId = null) {
  if (!analysis) {
    showAiModal('<div class="ai-result-error">分析结果为空。</div>', { isCached, annId });
    return;
  }

  // Context: build from current annotation
  let ctxHtml = '';
  let activeText = '';
  if (annId) {
    const ann = getAnnotationById(annId);
    if (ann) {
      activeText = ann.text;
      const ctx = findSentenceContext(state.sourceText, ann.start, ann.end);
      const siblingTexts = state.annotations
        .filter(a => {
          if (a.id === annId) return true;
          const aCtx = findSentenceContext(state.sourceText, a.start, a.end);
          return aCtx.sentenceStart === ctx.sentenceStart && aCtx.sentenceEnd === ctx.sentenceEnd;
        })
        .map(a => a.text.trim());
      ctxHtml = buildContextHtml(ctx.text, [...new Set(siblingTexts)], activeText);
    }
  }

  try {
    if (isSentence) {
      const parsed = JSON.parse(analysis);
      if (parsed.type === 'sentence') {
        const structureHtml = enhanceAnkiCodeBlocks(renderMarkdownToHtml(parsed.structureResult || ''));
        const chunkHtml = enhanceAnkiCodeBlocks(renderMarkdownToHtml(parsed.chunkResult || ''));
        showAiModal(`
          ${ctxHtml}
          <div class="ai-tabs">
            <button class="ai-tab active" data-tab="structure">🏗️ 句子结构</button>
            <button class="ai-tab" data-tab="chunk">🧩 Chunk 分析</button>
          </div>
          <div class="ai-explanation ai-tab-content active" data-tab="structure">${structureHtml}</div>
          <div class="ai-explanation ai-tab-content" data-tab="chunk">${chunkHtml}</div>
        `, { isCached, annId });
        // Tab switching
        setTimeout(() => {
          const tabs = els.aiModalBody.querySelectorAll('.ai-tab');
          tabs.forEach(tab => {
            tab.addEventListener('click', () => {
              tabs.forEach(t => t.classList.remove('active'));
              tab.classList.add('active');
              const panes = els.aiModalBody.querySelectorAll('.ai-tab-content');
              panes.forEach(p => p.classList.remove('active'));
              const target = els.aiModalBody.querySelector(`.ai-tab-content[data-tab="${tab.dataset.tab}"]`);
              if (target) target.classList.add('active');
            });
          });
        }, 0);
        return;
      }
    }
    const mdHtml = enhanceAnkiCodeBlocks(renderMarkdownToHtml(analysis));
    showAiModal(`${ctxHtml}<div class="ai-explanation">${mdHtml}</div>`, { isCached, annId });
  } catch {
    const mdHtml = enhanceAnkiCodeBlocks(renderMarkdownToHtml(analysis));
    showAiModal(`${ctxHtml}<div class="ai-explanation">${mdHtml}</div>`, { isCached, annId });
  }
}

// ===== Markdown Renderer (state machine, 对齐 content.js) =====

function renderMarkdownToHtml(text) {
  if (!text) return '';
  const lines = text.split('\n');
  const result = [];
  let inCodeBlock = false;
  let codeContent = [];
  let inParagraph = false;
  let inTable = false;

  function closeParagraph() {
    if (inParagraph) { result.push('</p>'); inParagraph = false; }
  }

  function closeTable() {
    if (inTable) { result.push('</tbody></table>'); inTable = false; }
  }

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

    // Fenced code blocks
    if (trimmed.startsWith('```')) {
      if (!inCodeBlock) {
        closeParagraph(); closeTable();
        inCodeBlock = true; codeContent = [];
        continue;
      } else {
        inCodeBlock = false;
        result.push('<pre><code>' + escapeHtml(codeContent.join('\n')) + '</code></pre>');
        continue;
      }
    }
    if (inCodeBlock) { codeContent.push(line); continue; }

    // Empty line
    if (trimmed === '') { closeParagraph(); closeTable(); continue; }

    // Headings # ## ###
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      closeParagraph(); closeTable();
      const level = headingMatch[1].length;
      result.push('<h' + level + '>' + renderInline(headingMatch[2].trim()) + '</h' + level + '>');
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) { closeParagraph(); closeTable(); result.push('<hr>'); continue; }

    // Blockquote
    if (/^>\s/.test(trimmed)) { closeParagraph(); closeTable(); result.push('<blockquote>' + renderInline(trimmed.slice(1).trim()) + '</blockquote>'); continue; }

    // Table row
    if (trimmed.startsWith('|')) {
      const cells = trimmed.split('|').filter(function (c) { return c.trim(); });
      if (cells.length > 0 && cells[0].trim().match(/^[-:]+\s*$/)) continue;
      if (cells.length >= 2) {
        if (!inTable) {
          closeParagraph(); inTable = true;
          result.push('<table class="ai-chunk-table"><thead><tr>');
          for (let ci = 0; ci < cells.length; ci++) result.push('<th>' + renderInline(cells[ci].trim()) + '</th>');
          result.push('</tr></thead><tbody>');
        } else {
          result.push('<tr>');
          for (let ci = 0; ci < cells.length; ci++) result.push('<td>' + renderInline(cells[ci].trim()) + '</td>');
          result.push('</tr>');
        }
      }
      continue;
    }
    if (inTable) closeTable();

    // List item
    const listMatch = line.match(/^[*-]\s+(.+)$/);
    if (listMatch) { closeParagraph(); result.push('<li>' + renderInline(listMatch[1]) + '</li>'); continue; }

    // Paragraph
    if (!inParagraph) { result.push('<p>'); inParagraph = true; }
    else { result.push('<br>'); }
    result.push(renderInline(line));
  }

  closeParagraph(); closeTable();
  if (inCodeBlock) result.push('<pre><code>' + escapeHtml(codeContent.join('\n')) + '</code></pre>');

  // Post-process: wrap consecutive <li> in <ul>
  var html = result.join('\n');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
  return html;
}

// ===== Context Section Builder（原文语境） =====

function buildContextHtml(sentenceText, annotations, activeText) {
  if (!sentenceText) return '';
  // Sort annotations by length desc so longer matches take precedence
  const sorted = [...annotations].sort((a, b) => b.length - a.length);
  let html = escapeHtml(sentenceText);
  sorted.forEach((word) => {
    const escaped = escapeHtml(word);
    const isActive = activeText && word === activeText;
    const style = isActive
      ? 'background:#eaf0ff;border:2px solid #ff6b6b;border-radius:3px;padding:0 2px;font-weight:bold'
      : 'background:#eaf0ff;border-radius:2px;padding:0 2px';
    html = html.replace(escaped, `<span style="${style}">${escaped}</span>`);
  });
  return `
    <div class="ai-context-section">
      <div class="ai-context-label">原文语境</div>
      <div class="ai-context-sentence">${html}</div>
    </div>
  `;
}

// ===== Anki Code Block Enhancement =====

function enhanceAnkiCodeBlocks(html) {
  if (!html) return '';
  const container = document.createElement('div');
  container.innerHTML = html;

  const codeBlocks = container.querySelectorAll('pre > code');
  for (let ci = 0; ci < codeBlocks.length; ci++) {
    const codeEl = codeBlocks[ci];
    const text = codeEl.textContent || '';
    if (text.indexOf('\t') !== -1) {
      const pre = codeEl.parentElement;
      const ankiBlock = document.createElement('div');
      ankiBlock.className = 'ai-anki-block';

      const header = document.createElement('div');
      header.className = 'ai-anki-header';
      header.innerHTML =
        '<span>anki.txt</span>' +
        '<div class="ai-anki-actions">' +
          '<button class="ai-anki-copy-btn">复制</button>' +
          '<button class="anki-import-selected-btn">导入选中</button>' +
        '</div>';

      ankiBlock.appendChild(header);
      pre.parentNode.replaceChild(ankiBlock, pre);
      pre.style.display = 'none';
      ankiBlock.appendChild(pre);

      const lines = text.split('\n').filter(function (l) { return l.indexOf('\t') !== -1; });
      if (lines.length > 0) {
        const list = document.createElement('div');
        list.className = 'anki-card-list';
        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          const tabIdx = line.indexOf('\t');
          const front = line.substring(0, tabIdx);
          const back = line.substring(tabIdx + 1);
          const frontEsc = escapeHtml(front);
          const backEsc = escapeHtml(back);

          const row = document.createElement('div');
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

// ===== Anki Import =====

async function readAnkiConfig() {
  const items = await chrome.storage.sync.get({
    ankiUrl: 'http://localhost:8765',
    defaultDeck: '',
  });
  if (!items.defaultDeck) {
    items.defaultDeck = prompt('请输入目标 Anki 牌组名称:', 'English::Reading');
    if (!items.defaultDeck) return null;
  }
  return { ankiUrl: items.ankiUrl, deckName: items.defaultDeck };
}

async function importAnkiCards(btn, blockEl) {
  const pre = blockEl.querySelector('pre');
  if (!pre) return;
  const text = pre.textContent.trim();
  if (!text) return;

  const config = await readAnkiConfig();
  if (!config) return;
  const { ankiUrl, deckName } = config;

  const lines = text.split('\n').filter(line => line.indexOf('\t') !== -1);
  const notes = lines.map(line => {
    const tabIdx = line.indexOf('\t');
    return {
      deckName,
      modelName: 'Basic',
      fields: {
        Front: line.substring(0, tabIdx),
        Back: line.substring(tabIdx + 1),
      },
      tags: ['english-learning-tools'],
    };
  });
  if (notes.length === 0) return;

  const originalText = btn.textContent;
  btn.textContent = '导入中...';
  btn.disabled = true;

  try {
    const data = await chrome.runtime.sendMessage({
      action: 'ankiRequest',
      ankiUrl,
      body: {
        action: 'addNotes',
        version: 6,
        params: { notes },
      },
    });
    if (data.error) {
      btn.textContent = '✗ ' + data.error;
      btn.style.background = 'var(--danger)';
    } else {
      const imported = Array.isArray(data.result)
        ? data.result.filter(id => id !== null).length
        : 0;
      btn.textContent = '✓ 已导入 ' + imported + '/' + notes.length;
      btn.style.background = 'var(--ok)';
    }
  } catch {
    btn.textContent = '✗ 连接失败';
    btn.style.background = 'var(--danger)';
  }

  setTimeout(() => {
    btn.textContent = originalText;
    btn.style.background = '';
    btn.disabled = false;
  }, 3000);
}

async function importSelectedCards(blockEl) {
  const checkboxes = blockEl.querySelectorAll('.anki-card-cb:checked');
  if (checkboxes.length === 0) return;

  const config = await readAnkiConfig();
  if (!config) return;
  const { ankiUrl, deckName } = config;

  const notes = Array.from(checkboxes).map(cb => ({
    deckName,
    modelName: 'Basic',
    fields: {
      Front: cb.dataset.front,
      Back: cb.dataset.back,
    },
    tags: ['english-learning-tools'],
  }));

  const btn = blockEl.querySelector('.anki-import-selected-btn');
  const originalText = btn.textContent;
  btn.textContent = '导入中...';
  btn.disabled = true;

  try {
    const data = await chrome.runtime.sendMessage({
      action: 'ankiRequest',
      ankiUrl,
      body: {
        action: 'addNotes',
        version: 6,
        params: { notes },
      },
    });
    if (data.error) {
      btn.textContent = '✗ ' + data.error;
      btn.style.background = 'var(--danger)';
    } else {
      const imported = Array.isArray(data.result)
        ? data.result.filter(id => id !== null).length
        : 0;
      btn.textContent = '✓ 已导入 ' + imported + '/' + notes.length;
      btn.style.background = 'var(--ok)';
    }
  } catch {
    btn.textContent = '✗ 连接失败';
    btn.style.background = 'var(--danger)';
  }

  setTimeout(() => {
    btn.textContent = originalText;
    btn.style.background = '';
    btn.disabled = false;
  }, 3000);
}

async function importSingleCard(front, back, importBtn) {
  const config = await readAnkiConfig();
  if (!config) return;
  const { ankiUrl, deckName } = config;

  const notes = [{
    deckName,
    modelName: 'Basic',
    fields: { Front: front, Back: back },
    tags: ['english-learning-tools'],
  }];

  const originalText = importBtn.textContent;
  importBtn.textContent = '导入中...';
  importBtn.disabled = true;

  try {
    const data = await chrome.runtime.sendMessage({
      action: 'ankiRequest',
      ankiUrl,
      body: {
        action: 'addNotes',
        version: 6,
        params: { notes },
      },
    });
    if (data.error) {
      importBtn.textContent = '✗ ' + data.error;
      importBtn.style.background = 'var(--danger)';
    } else {
      importBtn.textContent = '✓ 已导入';
      importBtn.style.background = 'var(--ok)';
    }
  } catch {
    importBtn.textContent = '✗ 连接失败';
    importBtn.style.background = 'var(--danger)';
  }

  setTimeout(() => {
    importBtn.textContent = originalText;
    importBtn.style.background = '';
    importBtn.disabled = false;
  }, 3000);
}

// ===== Modal (Edit Annotation) =====

let editingAnnotationId = null;

function openEditModal(id) {
  const ann = getAnnotationById(id);
  if (!ann) return;
  editingAnnotationId = id;
  els.modalText.textContent = ann.text;
  els.modalType.value = ann.type;
  els.modalNote.value = ann.note || '';
  els.modalMask.classList.add('show');
}

function closeEditModal() {
  editingAnnotationId = null;
  els.modalMask.classList.remove('show');
}

function saveEditModal() {
  const id = editingAnnotationId;
  if (!id) return;
  state.annotations = state.annotations.map(a =>
    a.id === id
      ? { ...a, type: els.modalType.value, note: els.modalNote.value.trim(), updatedAt: new Date().toISOString() }
      : a
  );
  closeEditModal();
  renderAll();
  scheduleSave();
  showStatus('标注已更新。');
}

function deleteEditModal() {
  if (editingAnnotationId) {
    removeAnnotationById(editingAnnotationId);
    closeEditModal();
    renderAll();
    scheduleSave();
    showStatus('已删除该标注。');
  }
}

function bulkDeleteEditModal() {
  if (editingAnnotationId) {
    const target = getAnnotationById(editingAnnotationId);
    if (!target) return;
    const key = normalizeText(target.text);
    const before = state.annotations.length;
    removeAnnotationsBySameText(editingAnnotationId);
    closeEditModal();
    renderAll();
    scheduleSave();
    showStatus(`已批量删除 ${before - state.annotations.length} 条同名标注。`);
  }
}

// ===== Text Loading =====

function loadText() {
  const text = els.sourceInput.value.replace(/\r\n/g, '\n');
  const headline = els.headlineInput.value.trim();
  if (!text.trim()) {
    showStatus('请先粘贴文本。', 'error');
    return;
  }
  const sameText = state.sourceText === text;
  if (!sameText && state.sourceText && state.annotations.length) {
    if (!confirm('加载新文本会清空当前标注，是否继续？')) return;
  }
  state.sourceText = text;
  state.headline = headline || getFirstNonEmptyLine(text).slice(0, 80);
  if (!sameText) {
    state.annotations = [];
    state.aiResults = {};
  }
  renderAll();
  scheduleSave();
  if (!sameText) showStatus('文本已加载。');
  else showStatus('文本已重新加载。');
}

async function clearAll() {
  const hasAny = state.sourceText || state.annotations.length;
  if (hasAny && !confirm('确定要清空当前文本、标注和草稿吗？')) return;
  state.headline = '';
  state.sourceText = '';
  els.sourceInput.value = '';
  state.annotations = [];
  state.aiResults = {};
  state.bulkMode = false;
  state.annotationListExpanded = false;
  syncInputs();
  renderAll();
  closeEditModal();
  try {
    await chrome.storage.local.remove(storageKey());
  } catch {}
  showStatus('已清空所有内容。');
}

// ===== Event Binding =====

function bindEvents() {
  // Sidebar toggle
  els.sidebarToggleBtn.addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    syncInputs();
    scheduleSave();
  });

  // Annotation list toggle
  els.annotationToggleBtn.addEventListener('click', () => {
    state.annotationListExpanded = !state.annotationListExpanded;
    syncInputs();
    scheduleSave();
  });

  // Headline input
  els.headlineInput.addEventListener('input', () => {
    state.headline = els.headlineInput.value.trim();
    scheduleSave();
  });

  // Bulk mode
  els.bulkMode.addEventListener('change', () => {
    state.bulkMode = els.bulkMode.checked;
    scheduleSave();
  });

  // Load / Clear
  els.loadBtn.addEventListener('click', loadText);
  els.clearBtn.addEventListener('click', clearAll);

  // Selection annotation
  els.reader.addEventListener('mouseup', () => setTimeout(handleSelection, 0));
  els.reader.addEventListener('touchend', () => setTimeout(handleSelection, 0));

  // Reader single-click → 有缓存结果时直接弹窗显示
  els.reader.addEventListener('click', (event) => {
    if (event.target.closest('#__elt_ai_btn')) return;
    const annEl = event.target.closest('[data-ann-id]');
    if (!annEl) return;
    const annId = annEl.dataset.annId;
    if (annId && state.aiResults[annId]) {
      showCachedResultModal(state.aiResults[annId].analysis, annEl);
    }
  });

  // Reader double-click → edit annotation
  els.reader.addEventListener('dblclick', (event) => {
    const annEl = event.target.closest('.ann');
    if (!annEl) return;
    openEditModal(annEl.dataset.annId);
  });

  // Export buttons
  els.copyTxtBtn.addEventListener('click', () => copyText(createTextFileContent(), 'TXT 内容已复制。'));
  els.downloadTxtBtn.addEventListener('click', () => {
    downloadBlob(createTextFileContent(), 'text/plain;charset=utf-8', buildFilename('txt'));
    showStatus('TXT 已下载。');
  });
  els.exportJsonBtn.addEventListener('click', exportJson);
  els.copyJsonBtn.addEventListener('click', () => copyText(JSON.stringify(buildExportData(), null, 2), 'JSON 已复制。'));
  els.importJsonBtn.addEventListener('click', () => els.importJsonInput.click());
  els.importJsonInput.addEventListener('change', e => {
    importJsonFile(e.target.files && e.target.files[0]);
    e.target.value = '';
  });

  // AI analysis
  els.batchAnalyzeBtn.addEventListener('click', batchAnalyzeAll);

  // Font size controls
  els.fontDecreaseBtn.addEventListener('click', () => changeFontSize(-FONT_SIZE_STEP));
  els.fontIncreaseBtn.addEventListener('click', () => changeFontSize(FONT_SIZE_STEP));

  // Hover AI button (capture phase — mouseenter/mouseleave don't bubble)
  document.addEventListener('mouseenter', (event) => {
    const annEl = event.target.closest('[data-ann-id]');
    if (annEl && els.reader.contains(annEl)) {
      showAiButton(annEl);
    }
  }, true);
  document.addEventListener('mouseleave', (event) => {
    const annEl = event.target.closest('[data-ann-id]');
    if (annEl && els.reader.contains(annEl)) {
      scheduleHideAiButton();
    }
  }, true);

  // Edit modal
  els.modalSaveBtn.addEventListener('click', saveEditModal);
  els.modalDeleteBtn.addEventListener('click', deleteEditModal);
  els.modalBulkDeleteBtn.addEventListener('click', bulkDeleteEditModal);
  els.modalCancelBtn.addEventListener('click', closeEditModal);
  els.modalMask.addEventListener('click', e => {
    if (e.target === els.modalMask) closeEditModal();
  });

  // AI modal
  els.aiModalOverlay.querySelector('#__elt_ai_modal_close').addEventListener('click', hideAiModal);
  els.aiModalOverlay.querySelector('#__elt_ai_modal_btn_close').addEventListener('click', hideAiModal);
  els.aiModalOverlay.addEventListener('click', e => {
    if (e.target === els.aiModalOverlay) hideAiModal();
  });
  // Reanalyze button (delegated)
  els.aiModalOverlay.addEventListener('click', (e) => {
    const reBtn = e.target.closest('.ai-btn-reanalyze');
    if (reBtn && _aiModalAnnId) {
      const annEl = document.querySelector(`[data-ann-id="${_aiModalAnnId}"]`);
      if (annEl) {
        hideAiModal();
        delete state.aiResults[_aiModalAnnId];
        handleAiAnalysis(annEl);
      }
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (els.modalMask.classList.contains('show')) closeEditModal();
      else if (els.aiModalOverlay.style.display === 'flex') hideAiModal();
    }
  });

  // Anki buttons (delegated via overlay — body content is dynamic)
  els.aiModalOverlay.addEventListener('click', async (event) => {
    const copyBtn = event.target.closest('.ai-anki-copy-btn');
    if (copyBtn) {
      const blockEl = copyBtn.closest('.ai-anki-block');
      const pre = blockEl?.querySelector('pre');
      if (pre) await copyText(pre.textContent, 'Anki 卡片已复制。');
      return;
    }

    const importSelectedBtn = event.target.closest('.anki-import-selected-btn');
    if (importSelectedBtn) {
      const blockEl = importSelectedBtn.closest('.ai-anki-block');
      if (blockEl) await importSelectedCards(blockEl);
      return;
    }

    const importBtn = event.target.closest('.anki-card-import-btn');
    if (importBtn) {
      await importSingleCard(importBtn.dataset.front, importBtn.dataset.back, importBtn);
      return;
    }
  });

  // Anki checkbox update count
  els.aiModalBody.addEventListener('change', (event) => {
    const cb = event.target.closest('.anki-card-cb');
    if (!cb) return;
    const blockEl = cb.closest('.ai-anki-block');
    if (!blockEl) return;
    const cbs = blockEl.querySelectorAll('.anki-card-cb');
    const checked = blockEl.querySelectorAll('.anki-card-cb:checked').length;
    const btn = blockEl.querySelector('.anki-import-selected-btn');
    if (btn) {
      btn.textContent = '导入选中 (' + checked + '/' + cbs.length + ')';
      btn.disabled = checked === 0;
    }
  });
}

// ===== Init =====

async function init() {
  state.sessionId = 'default';
  syncInputs();
  applyFontSize();
  renderAll();

  // Try to restore from storage (which also calls applyFontSize)
  const restored = await loadFromStorage();
  if (!restored) {
    showStatus('欢迎使用手动标注工具。粘贴文本后点击「加载文本」开始。');
  }

  bindEvents();
}

init();
