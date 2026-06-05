/**
 * 存储封装 — 统一 chrome.storage 访问接口
 *
 * 分层:
 *   storage.sync  — 用户设置（API Key、Anki 配置等），跨设备同步
 *   storage.local — 标注数据、页面状态，大容量本地存储
 */

const Storage = {
  // ===== sync (设置) =====

  getSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get(null, (items) => {
        resolve(items);
      });
    });
  },

  getSetting(key, defaultValue = undefined) {
    return new Promise((resolve) => {
      chrome.storage.sync.get({ [key]: defaultValue }, (items) => {
        resolve(items[key]);
      });
    });
  },

  setSetting(key, value) {
    return new Promise((resolve) => {
      chrome.storage.sync.set({ [key]: value }, resolve);
    });
  },

  // ===== local (标注数据) =====

  /**
   * 获取指定 URL 的页面标注数据
   * @param {string} url
   * @returns {Promise<object[]>}
   */
  getAnnotations(url) {
    return new Promise((resolve) => {
      chrome.storage.local.get(url, (items) => {
        resolve(items[url] || []);
      });
    });
  },

  /**
   * 保存指定 URL 的页面标注数据
   * @param {string} url
   * @param {object[]} annotations
   */
  setAnnotations(url, annotations) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [url]: annotations }, resolve);
    });
  },

  /**
   * 获取所有有标注的页面列表
   * @returns {Promise<{url: string, count: number}[]>}
   */
  getAllAnnotationPages() {
    return new Promise((resolve) => {
      chrome.storage.local.get(null, (items) => {
        const pages = Object.entries(items)
          .filter(([key, val]) => key.startsWith('http') && Array.isArray(val))
          .map(([url, annotations]) => ({
            url,
            count: annotations.length,
          }));
        resolve(pages);
      });
    });
  },

  /**
   * 删除指定 URL 的标注数据
   * @param {string} url
   */
  removeAnnotations(url) {
    return new Promise((resolve) => {
      chrome.storage.local.remove(url, resolve);
    });
  },

  /**
   * 更新指定标注的字段
   * @param {string} url 页面 URL
   * @param {string} annId 标注 ID
   * @param {object} fields 要更新的字段键值对
   * @returns {Promise<object|null>} 更新后的标注对象，未找到返回 null
   */
  updateAnnotation(url, annId, fields) {
    return new Promise((resolve) => {
      chrome.storage.local.get(url, (items) => {
        const annotations = items[url] || [];
        const idx = annotations.findIndex((a) => a.id === annId);
        if (idx === -1) { resolve(null); return; }

        Object.assign(annotations[idx], fields, {
          updatedAt: new Date().toISOString(),
        });

        chrome.storage.local.set({ [url]: annotations }, () => {
          resolve(annotations[idx]);
        });
      });
    });
  },
};

export default Storage;
