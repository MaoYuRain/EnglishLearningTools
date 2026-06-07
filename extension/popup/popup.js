/**
 * Popup — 快速面板
 */

document.addEventListener('DOMContentLoaded', async () => {
  // 获取当前 tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // ----- 加载数据 -----
  await loadStats(tab);

  // ----- 标注模式开关 -----
  const toggle = document.getElementById('toggleEnabled');
  // 从 storage 恢复开关状态（默认关闭）
  chrome.storage.sync.get('annotationEnabled', (result) => {
    toggle.checked = result.annotationEnabled === true;
  });
  toggle.addEventListener('change', () => {
    chrome.tabs.sendMessage(tab.id, {
      action: 'toggleEnabled',
      value: toggle.checked,
    });
  });

  // ----- 打开设置页 -----
  document.getElementById('openOptions').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // ----- 打开标注列表 -----
  document.getElementById('openReview').addEventListener('click', () => {
    // TODO: 打开标注列表页
    chrome.tabs.sendMessage(tab.id, { action: 'getAnnotations' }, (res) => {
      if (res?.ids) {
        alert(`当前页面有 ${res.ids.length} 个标注`);
      }
    });
  });

  // ----- 清除所有标注 -----
  document.getElementById('clearAnnotations').addEventListener('click', () => {
    chrome.tabs.sendMessage(tab.id, { action: 'getAnnotations' }, (res) => {
      const count = res?.ids?.length || 0;
      if (count === 0) {
        alert('当前页面没有标注');
        return;
      }
      if (confirm(`确定要清除当前页面的 ${count} 个标注吗？\n此操作不可撤销。`)) {
        chrome.tabs.sendMessage(tab.id, { action: 'clearAnnotations' }, (res) => {
          if (res?.ok) {
            loadStats(tab);
          }
        });
      }
    });
  });
});

async function loadStats(tab) {
  // 当前页面标注数
  try {
    const annotations = await chrome.runtime.sendMessage({
      action: 'getAnnotations',
      url: tab.url,
    });
    if (Array.isArray(annotations)) {
      document.getElementById('annCount').textContent = annotations.length;
    }
  } catch {
    document.getElementById('annCount').textContent = '0';
  }

  // 已标注页面总数
  try {
    const pages = await chrome.runtime.sendMessage({ action: 'getAllPages' });
    document.getElementById('pageTotal').textContent = pages.length || '0';
    document.getElementById('pageCount').textContent = pages.length || '0';
  } catch {
    document.getElementById('pageTotal').textContent = '0';
  }
}
