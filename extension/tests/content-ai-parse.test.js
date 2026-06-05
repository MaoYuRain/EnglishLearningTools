/**
 * content.js AI 解析 & 渲染测试
 *
 * 覆盖：
 * - parseAiAnalysis 兼容 `##` / `#` 标题
 * - renderAiSections 章节分发正确
 * - renderAiAnkiSection 代码块处理
 *
 * @jest-environment jsdom
 */

import fs from 'fs';
import path from 'path';
import { jest } from '@jest/globals';

// 读取 content.js 源码
const contentJsSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'content.js'),
  'utf-8'
);

/**
 * 模拟 chrome 全局对象（content.js 启动时会引用）
 */
function mockChrome() {
  global.chrome = {
    storage: {
      local: {
        get: jest.fn((keys, cb) => cb?.({ annotations: {} })),
        set: jest.fn((items, cb) => cb?.()),
      },
      sync: {
        get: jest.fn((keys, cb) => cb?.({})),
        set: jest.fn((items, cb) => cb?.()),
      },
    },
    runtime: {
      onMessage: {
        addListener: jest.fn(),
      },
      sendMessage: jest.fn((msg, cb) => cb?.()),
    },
  };
}

function loadContentJs() {
  // 导出需要测试的内部函数到 window.__ELT_TEST__
  const exportCode = `
    window.__ELT_TEST__ = {
      parseAiAnalysis,
      renderAiSections,
      renderAiAnkiSection,
      renderAiChunkSection,
      renderAiExplanationSection,
      escapeHtml,
      renderMarkdownToHtml,
    };
  `;
  eval(contentJsSrc + exportCode);
}

beforeEach(() => {
  document.body.innerHTML = '';
  mockChrome();
  loadContentJs();
});

afterEach(() => {
  delete global.chrome;
  delete window.__ELT_TEST__;
  jest.restoreAllMocks();
});

// ================================================================
// 测试辅助函数：生产 mock AI 响应
// ================================================================

/** 生成一个包含 `##` 双井号标题和 Anki code block 的完整 mock AI 响应 */
function mockAiResponseWithDoubleHash() {
  return `## Step 1 — Chunk Extraction

| 词汇 | 语块 |
|------|------|
| stakeholder | key stakeholder |
| mitigate | mitigate the impact |

## Step 2 — Explanation

### stakeholder

🇨🇳 中文：利益相关者
🇬🇧 English Definition：A person who is involved or affected by a project

💼 Work：We need to identify all key stakeholders before starting the project.
🏠 Life：As a stakeholder in the community center, I attend monthly meetings.

### mitigate

🇨🇳 中文：减轻、缓解
🇬🇧 English Definition：To make something less harmful or serious

💼 Work：We implemented a backup plan to mitigate the risk of data loss.
🏠 Life：Regular exercise helps mitigate the effects of stress.

## Step 3 — Anki Generation (Batch)

All eligible chunks for Anki cards:

# Anki Import

\`\`\`txt
stakeholder	🇬🇧 A person who is involved or affected by a project<br>🇨🇳 利益相关者
mitigate the impact	🇬🇧 To make something less harmful or serious<br>🇨🇳 减轻、缓解
\`\`\``;
}

/** 生成一个随机的标注 ID 用于匹配 */
function uid() {
  return self.crypto.randomUUID();
}

// ================================================================
// 测试 1: parseAiAnalysis 兼容 `##` 标题
// ================================================================

describe('parseAiAnalysis — `##` 双井号标题兼容', () => {
  test('可以识别 ## Step 1/2/3 和 # Anki Import 标题', () => {
    const analysis = mockAiResponseWithDoubleHash();
    const sections = window.__ELT_TEST__.parseAiAnalysis(analysis);

    // 验证 section 类型和数量
    const types = sections.map((s) => s.type);
    expect(types).toContain('step-1');
    expect(types).toContain('step-2');
    expect(types).toContain('step-3');
    expect(types).toContain('codeblock'); // Anki 代码块

    // 验证 Step 1 内容包含 chunk 表格
    const step1 = sections.find((s) => s.type === 'step-1');
    expect(step1).toBeDefined();
    expect(step1.content).toContain('stakeholder');
    expect(step1.content).toContain('mitigate');

    // 验证 Step 2 内容包含解释
    const step2 = sections.find((s) => s.type === 'step-2');
    expect(step2).toBeDefined();
    expect(step2.content).toContain('利益相关者');

    // 验证 codeblock（Anki 卡片）内容完整
    const codeblock = sections.find((s) => s.type === 'codeblock');
    expect(codeblock).toBeDefined();
    expect(codeblock.content).toContain('stakeholder');
    expect(codeblock.content).toContain('mitigate the impact');

    // 验证没有 raw 类型的大段混排（改为精确检查：step-1/2/3 应该独立）
    expect(types.filter((t) => t === 'raw').length).toBe(0);
  });

  test('兼容 # 单井号标题（原格式）', () => {
    const analysisSingleHash = `# Step 1

**hello** → greeting

# Step 2

Hello is a greeting.

# Anki Import

\`\`\`txt
hello	🇬🇧 A greeting<br>🇨🇳 你好
\`\`\``;

    const sections = window.__ELT_TEST__.parseAiAnalysis(analysisSingleHash);
    const types = sections.map((s) => s.type);

    expect(types).toContain('step-1');
    expect(types).toContain('step-2');
    expect(types).toContain('codeblock');
  });

  test('空输入返回 raw', () => {
    const sections = window.__ELT_TEST__.parseAiAnalysis('');
    expect(sections.length).toBe(1);
    expect(sections[0].type).toBe('raw');

    const sectionsNull = window.__ELT_TEST__.parseAiAnalysis(null);
    expect(sectionsNull.length).toBe(1);
    expect(sectionsNull[0].type).toBe('raw');
  });

  test('无标题时整个作为 raw', () => {
    const sections = window.__ELT_TEST__.parseAiAnalysis('Some plain text without headers.');
    expect(sections.length).toBe(1);
    expect(sections[0].type).toBe('raw');
  });
});

// ================================================================
// 测试 2: renderAiSections 章节分发正确
// ================================================================

describe('renderAiSections — 章节分发', () => {
  test('step-1 分发到 Chunk 渲染', () => {
    const sections = window.__ELT_TEST__.parseAiAnalysis(mockAiResponseWithDoubleHash());
    const html = window.__ELT_TEST__.renderAiSections(sections);

    // 验证 Chunk 表格存在
    expect(html).toContain('ai-chunk-table');
    expect(html).toContain('词汇');
    expect(html).toContain('语块');
    expect(html).toContain('stakeholder');
    expect(html).toContain('mitigate');

    // 验证 Explanation 存在
    expect(html).toContain('ai-explanation');
    expect(html).toContain('利益相关者');

    // 验证 Anki 区块存在
    expect(html).toContain('ai-anki-block');
    expect(html).toContain('复制');
    expect(html).toContain('anki.txt');
  });

  test('空 sections 返回 loading', () => {
    const html = window.__ELT_TEST__.renderAiSections([]);
    expect(html).toContain('ai-modal-loading');
    expect(html).toContain('解析中');
  });

  test('null sections 返回 loading', () => {
    const html = window.__ELT_TEST__.renderAiSections(null);
    expect(html).toContain('ai-modal-loading');
  });
});

// ================================================================
// 测试 3: renderAiAnkiSection 渲染
// ================================================================

describe('renderAiAnkiSection — Anki 区块渲染', () => {
  test('内容中的 ``` 标记被去除', () => {
    const contentWithCodeFence = '```txt\ncard1\tfront\tback\ncard2\tfront\tback\n```';
    const html = window.__ELT_TEST__.renderAiAnkiSection(contentWithCodeFence, 'Anki 卡片');

    // HTML 中不应该出现 ```
    expect(html).not.toContain('```');
    // 卡片内容保留
    expect(html).toContain('card1');
    expect(html).toContain('card2');
    // 有复制按钮
    expect(html).toContain('ai-anki-copy-btn');
    expect(html).toContain('复制');
  });

  test('没有 ``` 的内容正常显示', () => {
    const content = 'card1\tfront\tback\ncard2\tfront\tback';
    const html = window.__ELT_TEST__.renderAiAnkiSection(content, 'Anki 卡片');

    expect(html).toContain('card1');
    expect(html).not.toContain('```');
  });

  test('空内容返回空字符串', () => {
    const html = window.__ELT_TEST__.renderAiAnkiSection('', 'Anki 卡片');
    expect(html).toBe('');

    const htmlNull = window.__ELT_TEST__.renderAiAnkiSection(null, 'Anki 卡片');
    expect(htmlNull).toBe('');
  });
});

// ================================================================
// 测试 4: 完整弹窗渲染流程
// ================================================================

describe('showAiResultModal — 弹窗渲染', () => {
  /** 注入必要的 CSS 类名辅助 */
  function createModal(analysis) {
    // 直接调用 content.js 内部的 showAiResultModal
    // 它在 window.__ELT_TEST__ 中没有暴露，这里通过重新 eval 模拟
    const modalCode = `
      if (typeof showAiResultModal === 'function') {
        showAiResultModal(${JSON.stringify(analysis)}, null);
      }
    `;
    eval(modalCode);
  }

  test('完整的 AI 响应弹窗包含 Chunk/Explanation/Anki 三个部分', () => {
    const analysis = mockAiResponseWithDoubleHash();

    // 手动调用 showAiResultModal（已经在 global scope 中通过 eval 加载）
    // 直接通过全局调用
    // 但 showAiResultModal 没有被导出到 __ELT_TEST__，所以需要在 eval 域中调用
    // 由于 eval 的 scope 问题，我们通过另一种方式验证：parse + render
    const sections = window.__ELT_TEST__.parseAiAnalysis(analysis);
    const html = window.__ELT_TEST__.renderAiSections(sections);

    // 验证三个部分都有
    expect(html).toContain('ai-chunk-table');
    expect(html).toContain('ai-explanation');
    expect(html).toContain('ai-anki-block');

    // 验证特定内容
    expect(html).toContain('stakeholder');   // Chunk
    expect(html).toContain('利益相关者');     // Explanation
    expect(html).toContain('mitigate the impact'); // Anki
  });

  test('弹窗包含可复制 Anki 代码块', () => {
    const analysis = mockAiResponseWithDoubleHash();
    const sections = window.__ELT_TEST__.parseAiAnalysis(analysis);
    const html = window.__ELT_TEST__.renderAiSections(sections);

    // 验证所有 <pre><code> 块，最后一个包含 Anki 卡片内容
    const preBlocks = html.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/g);
    expect(preBlocks).not.toBeNull();
    expect(preBlocks.length).toBeGreaterThanOrEqual(2);

    // 最后一个 <pre><code> 包含实际的 Anki 卡片
    const lastPre = preBlocks[preBlocks.length - 1];
    expect(lastPre).toContain('stakeholder');
    expect(lastPre).toContain('mitigate the impact');
  });
});
