/**
 * Jest 全局 Mock — Chrome Extension API
 *
 * chrome.storage.sync / chrome.storage.local 内存模拟
 * 注意：setupFiles 在 Jest 全局安装前运行，所以不能使用 jest.fn()
 * 事件监听器和 contextMenus 使用 _ 前缀属性存储状态供测试访问
 */

function createStorageArea() {
  return {
    _data: {},
    get(keys, cb) {
      if (keys === null) {
        cb({ ...this._data });
      } else if (typeof keys === 'string') {
        cb({ [keys]: this._data[keys] });
      } else if (typeof keys === 'object') {
        const result = {};
        for (const [k, v] of Object.entries(keys)) {
          result[k] = k in this._data ? this._data[k] : v;
        }
        cb(result);
      } else {
        cb({});
      }
    },
    set(items, cb) {
      Object.assign(this._data, items);
      if (cb) cb();
    },
    remove(key, cb) {
      if (Array.isArray(key)) {
        key.forEach((k) => delete this._data[k]);
      } else {
        delete this._data[key];
      }
      if (cb) cb();
    },
    clear(cb) {
      this._data = {};
      if (cb) cb();
    },
    reset() {
      this._data = {};
    },
  };
}

global.chrome = {
  storage: {
    sync: createStorageArea(),
    local: createStorageArea(),
  },
  runtime: {
    _messageListeners: [],
    _installedListeners: [],
    onInstalled: {
      addListener(cb) {
        chrome.runtime._installedListeners.push(cb);
      },
    },
    onMessage: {
      addListener(cb) {
        chrome.runtime._messageListeners.push(cb);
      },
    },
    openOptionsPage: () => {},
    sendMessage: () => {},
    lastError: undefined,
  },
  contextMenus: {
    _created: [],
    _clickListeners: [],
    create(props) {
      chrome.contextMenus._created.push(props);
    },
    onClicked: {
      addListener(cb) {
        chrome.contextMenus._clickListeners.push(cb);
      },
    },
  },
  tabs: {
    sendMessage: () => {},
  },
};
