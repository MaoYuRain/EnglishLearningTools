/**
 * 第二轮：storage.js 测试
 *
 * 覆盖:
 *   getSettings, getSetting, setSetting,
 *   getAnnotations, setAnnotations,
 *   getAllAnnotationPages, removeAnnotations
 */

import Storage from '../lib/storage.js';

/**
 * 每个测试前重置 chrome.storage 模拟数据
 */
function resetStorage() {
  // chrome 是全局 mock，有 reset 方法
  chrome.storage.sync.reset();
  chrome.storage.local.reset();
}

describe('Storage — sync (设置)', () => {
  beforeEach(() => {
    resetStorage();
  });

  describe('getSettings()', () => {
    test('无数据时返回空对象', async () => {
      const settings = await Storage.getSettings();
      expect(settings).toEqual({});
    });

    test('返回全部 sync 存储的数据', async () => {
      chrome.storage.sync._data = {
        apiKey: 'sk-xxx',
        targetLang: 'zh-CN',
        theme: 'dark',
      };
      const settings = await Storage.getSettings();
      expect(settings).toEqual({
        apiKey: 'sk-xxx',
        targetLang: 'zh-CN',
        theme: 'dark',
      });
    });
  });

  describe('getSetting()', () => {
    test('读取已存在的 key', async () => {
      chrome.storage.sync._data = { apiKey: 'sk-xxx' };
      const val = await Storage.getSetting('apiKey');
      expect(val).toBe('sk-xxx');
    });

    test('不存在的 key 返回默认值', async () => {
      const val = await Storage.getSetting('missingKey', 'defaultVal');
      expect(val).toBe('defaultVal');
    });

    test('不存在的 key 且无默认值时返回 undefined', async () => {
      const val = await Storage.getSetting('missingKey');
      expect(val).toBeUndefined();
    });
  });

  describe('setSetting()', () => {
    test('写入并读取', async () => {
      await Storage.setSetting('apiKey', 'sk-new');
      expect(chrome.storage.sync._data.apiKey).toBe('sk-new');
    });

    test('覆盖已有值', async () => {
      chrome.storage.sync._data = { apiKey: 'sk-old' };
      await Storage.setSetting('apiKey', 'sk-new');
      expect(chrome.storage.sync._data.apiKey).toBe('sk-new');
    });

    test('多次写入互不影响', async () => {
      await Storage.setSetting('key1', 'val1');
      await Storage.setSetting('key2', 'val2');
      expect(chrome.storage.sync._data).toEqual({
        key1: 'val1',
        key2: 'val2',
      });
    });
  });
});

describe('Storage — local (标注数据)', () => {
  beforeEach(() => {
    resetStorage();
  });

  describe('getAnnotations()', () => {
    test('无数据时返回空数组', async () => {
      const anns = await Storage.getAnnotations('http://example.com');
      expect(anns).toEqual([]);
    });

    test('返回指定 URL 的标注数据', async () => {
      const data = [{ id: '1', text: 'hello' }];
      chrome.storage.local._data['http://example.com'] = data;
      const anns = await Storage.getAnnotations('http://example.com');
      expect(anns).toEqual(data);
    });
  });

  describe('setAnnotations()', () => {
    test('写入并读取', async () => {
      const data = [{ id: '1', text: 'hello' }];
      await Storage.setAnnotations('http://example.com', data);
      const anns = await Storage.getAnnotations('http://example.com');
      expect(anns).toEqual(data);
    });

    test('覆盖已有数据', async () => {
      chrome.storage.local._data['http://example.com'] = [{ id: 'old' }];
      const data = [{ id: 'new' }];
      await Storage.setAnnotations('http://example.com', data);
      const anns = await Storage.getAnnotations('http://example.com');
      expect(anns).toEqual([{ id: 'new' }]);
    });

    test('不同 URL 存储互不干扰', async () => {
      await Storage.setAnnotations('http://a.com', [{ id: 'a' }]);
      await Storage.setAnnotations('http://b.com', [{ id: 'b' }]);
      const a = await Storage.getAnnotations('http://a.com');
      const b = await Storage.getAnnotations('http://b.com');
      expect(a).toEqual([{ id: 'a' }]);
      expect(b).toEqual([{ id: 'b' }]);
    });
  });

  describe('getAllAnnotationPages()', () => {
    test('空存储返回空数组', async () => {
      const pages = await Storage.getAllAnnotationPages();
      expect(pages).toEqual([]);
    });

    test('仅返回以 http 开头的 key', async () => {
      chrome.storage.local._data = {
        'http://a.com': [{ id: '1' }],
        'https://b.com': [{ id: '2' }],
        'pref_key': ['not', 'a', 'page'],
        'settings': { some: 'data' },
      };
      const pages = await Storage.getAllAnnotationPages();
      expect(pages).toHaveLength(2);
      expect(pages).toEqual(
        expect.arrayContaining([
          { url: 'http://a.com', count: 1 },
          { url: 'https://b.com', count: 1 },
        ])
      );
    });

    test('过滤非数组值', async () => {
      chrome.storage.local._data = {
        'http://a.com': [{ id: '1' }, { id: '2' }],
        'http://b.com': 'not-an-array', // 不应计入
      };
      const pages = await Storage.getAllAnnotationPages();
      expect(pages).toHaveLength(1);
      expect(pages[0]).toEqual({ url: 'http://a.com', count: 2 });
    });
  });

  describe('removeAnnotations()', () => {
    test('删除指定 URL 的标注', async () => {
      chrome.storage.local._data = {
        'http://a.com': [{ id: '1' }],
        'http://b.com': [{ id: '2' }],
      };
      await Storage.removeAnnotations('http://a.com');
      expect(chrome.storage.local._data).not.toHaveProperty(['http://a.com']);
      expect(chrome.storage.local._data).toHaveProperty(['http://b.com']);
    });

    test('不存在的 URL 不报错', async () => {
      await expect(
        Storage.removeAnnotations('http://nonexistent.com')
      ).resolves.toBeUndefined();
    });
  });

  describe('updateAnnotation()', () => {
    test('更新指定标注的字段', async () => {
      const ann = { id: 'ann-1', text: 'hello', type: 'word' };
      chrome.storage.local._data['http://example.com'] = [ann];

      const updated = await Storage.updateAnnotation('http://example.com', 'ann-1', {
        type: 'phrase',
        aiResult: 'analysis text',
      });

      expect(updated).toBeDefined();
      expect(updated.type).toBe('phrase');
      expect(updated.aiResult).toBe('analysis text');
      expect(updated.updatedAt).toBeDefined();
      // 确保 storage 已持久化
      expect(chrome.storage.local._data['http://example.com'][0].type).toBe('phrase');
    });

    test('不存在的 ID 返回 null', async () => {
      chrome.storage.local._data['http://example.com'] = [{ id: 'ann-1' }];
      const result = await Storage.updateAnnotation('http://example.com', 'nonexistent', {
        type: 'word',
      });
      expect(result).toBeNull();
    });

    test('不存在的 URL 返回 null', async () => {
      const result = await Storage.updateAnnotation('http://empty.com', 'ann-1', {
        type: 'word',
      });
      expect(result).toBeNull();
    });

    test('自动设置 updatedAt', async () => {
      const ann = { id: 'ann-1', text: 'hello' };
      chrome.storage.local._data['http://example.com'] = [ann];

      const updated = await Storage.updateAnnotation('http://example.com', 'ann-1', { note: 'new note' });

      expect(updated.updatedAt).toBeDefined();
      const time = new Date(updated.updatedAt).getTime();
      expect(time).toBeGreaterThan(0); // 有效日期
    });
  });
});
