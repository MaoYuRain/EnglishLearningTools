/**
 * Options — 设置页面
 */

const DEFAULTS = {
  apiKey: '',
  apiEndpoint: 'https://api.deepseek.com/v1/chat/completions',
  modelName: 'deepseek-v4-flash',
  ankiUrl: 'http://localhost:8765',
  defaultDeck: 'English::Reading',
  userProfile: '- 身份：Java 后端开发（2年经验），英国 Durham 大学研究生\n- 目标：进入伦敦金融 / Payment / Fintech 行业\n- 偏好：macOS (M4 Air), 技术学习, 高效率系统化学习',
};

document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();

  document.getElementById('saveBtn').addEventListener('click', saveSettings);
  document.getElementById('testAnki').addEventListener('click', testAnki);
});

async function loadSettings() {
  const items = await chrome.storage.sync.get(DEFAULTS);
  for (const [key, value] of Object.entries(items)) {
    const el = document.getElementById(key);
    if (el) el.value = value;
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
      status.textContent = `❌ AnkiConnect 错误: ${data.error}`;
      status.className = 'status error';
    } else {
      status.textContent = `✅ 连接成功! AnkiConnect v${data.result}`;
      status.className = 'status success';
    }
  } catch (err) {
    status.textContent = `❌ 连接失败: ${err.message}`;
    status.className = 'status error';
  }
}
