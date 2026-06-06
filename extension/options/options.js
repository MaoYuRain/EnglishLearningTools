/**
 * Options — 设置页面
 */

const SCENE_DEFAULTS = {
  base: {
    user_identity: '英语学习者',
    user_goal: '提高日常英语能力',
    user_preferences: '从日常场景入手，简单高效',
  },
  student: {
    user_identity: '学生',
    user_goal: '提高英语水平，应对学业需求',
    user_preferences: '系统化学习，结合课堂内容',
  },
  professional: {
    user_identity: '职场人士',
    user_goal: '提升职场英语能力',
    user_preferences: '实用导向，高效学习',
  },
  combined: {
    user_identity: '学生兼职场人士',
    user_goal: '提升英语能力，兼顾学业与职场',
    user_preferences: '结合学习和工作场景，高效实用',
  },
};

const DEFAULTS = {
  apiKey: '',
  apiEndpoint: 'https://api.deepseek.com/v1/chat/completions',
  modelName: 'deepseek-v4-flash',
  ankiUrl: 'http://localhost:8765',
  defaultDeck: 'English::Reading',
  userScene: 'base',
  userProfile: '',
};

function formatProfileText(scene) {
  const s = SCENE_DEFAULTS[scene] || SCENE_DEFAULTS.base;
  return [
    '- 身份：' + s.user_identity,
    '- 目标：' + s.user_goal,
    '- 偏好：' + s.user_preferences,
  ].join('\n');
}

document.addEventListener('DOMContentLoaded', async () => {
  // 场景切换时自动填充默认 profile 文本
  document.getElementById('userScene').addEventListener('change', function () {
    const textarea = document.getElementById('userProfile');
    const current = textarea.value.trim();
    // 仅在用户未自定义内容时自动填充
    if (!current || current === formatProfileText(this.value) || current === formatProfileText(
        'base') || current === formatProfileText('student') || current === formatProfileText(
        'professional') || current === formatProfileText('combined')) {
      textarea.value = formatProfileText(this.value);
    }
  });

  await loadSettings();
  document.getElementById('saveBtn').addEventListener('click', saveSettings);
  document.getElementById('testAnki').addEventListener('click', testAnki);
  document.getElementById('openQuestionnaire').addEventListener('click', openQuestionnaire);
});

async function loadSettings() {
  const items = await chrome.storage.sync.get(DEFAULTS);

  // 加载普通字段
  for (const [key, value] of Object.entries(items)) {
    const el = document.getElementById(key);
    if (el) el.value = value;
  }

  // 如果 userProfile 为空，根据 userScene 填充默认值
  if (!items.userProfile || !items.userProfile.trim()) {
    document.getElementById('userProfile').value = formatProfileText(items.userScene);
  }
}

async function saveSettings() {
  const settings = {};
  for (const key of Object.keys(DEFAULTS)) {
    const el = document.getElementById(key);
    if (el) settings[key] = el.value;
  }

  await chrome.storage.sync.set(settings);

  const status = document.getElementById('saveStatus');
  status.textContent = '✅ 已保存';
  status.className = 'status success';
  setTimeout(() => {
    status.textContent = '';
    status.className = 'status';
  }, 2000);
}

async function testAnki() {
  const ankiUrl = document.getElementById('ankiUrl').value.trim();
  const status = document.getElementById('ankiStatus');
  status.textContent = '⏳ 测试中...';
  status.className = 'status';

  try {
    const res = await fetch(ankiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'version',
        version: 6,
      }),
    });
    const data = await res.json();
    if (data.error) {
      status.textContent = '❌ AnkiConnect 错误: ' + data.error;
      status.className = 'status error';
    } else {
      status.textContent = '✅ 连接成功! AnkiConnect v' + data.result;
      status.className = 'status success';
    }
  } catch (err) {
    status.textContent = '❌ 连接失败: ' + err.message;
    status.className = 'status error';
  }
}

function openQuestionnaire() {
  const url = chrome.runtime.getURL('questionnaire/index.html');
  chrome.tabs.create({ url });
}

