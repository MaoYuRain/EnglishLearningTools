/**
 * 第四轮：集成测试
 *
 * 模拟完整 CRUD 流程：
 *   annotator（创建标注）+ storage（持久化）+ annotator（去重/排序）
 *
 * 覆盖:
 *   1. annotator + storage 联合流程
 *   2. 去重逻辑在完整 CRUD 中的表现
 *   3. 1000+ 条大批量标注
 */

import { createAnnotation, dedupeAnnotations, inferType } from '../lib/annotator.js';
import Storage from '../lib/storage.js';

const TEST_URL = 'http://example.com/article';

beforeEach(() => {
  chrome.storage.local.reset();
  chrome.storage.sync.reset();
});

// ==================== 联合流程 ====================

describe('annotator + storage 联合流程', () => {
  test('创建标注 → 持久化 → 读取验证', async () => {
    // 1. 创建标注
    const ann1 = createAnnotation('hello', 'word', 0, 5);
    const ann2 = createAnnotation('world', 'word', 10, 15);

    // 2. 持久化
    await Storage.setAnnotations(TEST_URL, [ann1, ann2]);

    // 3. 读取验证
    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({ text: 'hello', normalizedText: 'hello' });
    expect(saved[1]).toMatchObject({ text: 'world', normalizedText: 'world' });

    // 4. 验证字段完整性
    expect(saved[0]).toHaveProperty('id');
    expect(saved[0]).toHaveProperty('createdAt');
    expect(saved[0]).toHaveProperty('updatedAt');
  });

  test('多次写入后通过 getAllAnnotationPages 统计', async () => {
    await Storage.setAnnotations('http://a.com', [createAnnotation('a', 'word', 0, 1)]);
    await Storage.setAnnotations('http://b.com', [createAnnotation('b', 'word', 0, 1), createAnnotation('c', 'word', 2, 3)]);
    await Storage.setAnnotations('http://c.com', []);

    const pages = await Storage.getAllAnnotationPages();
    expect(pages).toHaveLength(3); // 包括 c.com（空数组也是 Array.isArray）
    expect(pages.find((p) => p.url === 'http://a.com')?.count).toBe(1);
    expect(pages.find((p) => p.url === 'http://b.com')?.count).toBe(2);
    expect(pages.find((p) => p.url === 'http://c.com')?.count).toBe(0);
  });

  test('删除后标注不复存在', async () => {
    const ann = createAnnotation('delete-me', 'word', 0, 8);
    await Storage.setAnnotations(TEST_URL, [ann]);

    // 验证存在
    let saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(1);

    // 删除
    await Storage.removeAnnotations(TEST_URL);
    saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toEqual([]);
  });

  test('不同类型标注共存', async () => {
    const word = createAnnotation('hello', 'word', 0, 5);
    const phrase = createAnnotation('hello world', 'phrase', 0, 11);
    // 同偏移但不同类型，应共存
    await Storage.setAnnotations(TEST_URL, [word, phrase]);
    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(2);
  });
});

// ==================== 去重逻辑 ====================

describe('去重逻辑在完整 CRUD 中的表现', () => {
  test('保存前通过 dedupeAnnotations 去重后再持久化', async () => {
    const ann1 = createAnnotation('hello', 'word', 0, 5);
    const ann2 = createAnnotation('hello', 'word', 0, 5); // 同偏移同类型
    const ann3 = createAnnotation('world', 'word', 10, 15);

    const deduped = dedupeAnnotations([ann1, ann2, ann3]);
    await Storage.setAnnotations(TEST_URL, deduped);

    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(2);
    expect(saved.map((a) => a.text)).toEqual(['hello', 'world']);
  });

  test('多次保存同偏移同类型，去重后只保留一个', async () => {
    const ann = createAnnotation('hello', 'word', 0, 5);

    // 手动模拟 background.js 的 saveAnnotation 逻辑
    let annotations = [];
    for (let i = 0; i < 3; i++) {
      const dup = annotations.some(
        (a) => a.start === ann.start && a.end === ann.end && a.type === ann.type
      );
      if (!dup) {
        annotations.push(ann);
      }
      await Storage.setAnnotations(TEST_URL, annotations);
    }

    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(1);
  });

  test('去重后按 start 排序', async () => {
    const items = [
      createAnnotation('c', 'word', 20, 21),
      createAnnotation('a', 'word', 0, 1),
      createAnnotation('b', 'word', 10, 11),
    ];

    const deduped = dedupeAnnotations(items);
    await Storage.setAnnotations(TEST_URL, deduped);

    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved.map((a) => a.text)).toEqual(['a', 'b', 'c']);
  });
});

// ==================== 大批量标注 ====================

describe('1000+ 条大批量标注', () => {
  test('批量写入 1000 条标注', async () => {
    const annotations = [];
    for (let i = 0; i < 1000; i++) {
      annotations.push(createAnnotation(`word-${i}`, 'word', i * 10, i * 10 + 5));
    }

    await Storage.setAnnotations(TEST_URL, annotations);
    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(1000);
    expect(saved[0].text).toBe('word-0');
    expect(saved[999].text).toBe('word-999');
  });

  test('1000 条中恰有 500 条重复，去重后保留 500 条', async () => {
    const annotations = [];
    for (let i = 0; i < 500; i++) {
      annotations.push(createAnnotation(`word-${i}`, 'word', i * 10, i * 10 + 5));
      annotations.push(createAnnotation(`word-${i}`, 'word', i * 10, i * 10 + 5)); // exact dup
    }

    const deduped = dedupeAnnotations(annotations);
    await Storage.setAnnotations(TEST_URL, deduped);

    const saved = await Storage.getAnnotations(TEST_URL);
    expect(saved).toHaveLength(500);
  });

  test('1000 条读取性能（单次读操作在合理时间内）', async () => {
    const annotations = [];
    for (let i = 0; i < 1000; i++) {
      annotations.push(createAnnotation(`word-${i}`, 'word', i * 10, i * 10 + 5));
    }
    await Storage.setAnnotations(TEST_URL, annotations);

    const start = performance.now();
    const saved = await Storage.getAnnotations(TEST_URL);
    const duration = performance.now() - start;

    expect(saved).toHaveLength(1000);
    // 内存操作应该 < 50ms
    expect(duration).toBeLessThan(50);
  });

  test('多个 URL 各有大量标注时 getAllAnnotationPages 统计正确', async () => {
    for (let u = 0; u < 5; u++) {
      const annotations = [];
      for (let i = 0; i < 200; i++) {
        annotations.push(createAnnotation(`w-${i}`, 'word', i * 10, i * 10 + 5));
      }
      await Storage.setAnnotations(`http://page-${u}.com`, annotations);
    }

    const pages = await Storage.getAllAnnotationPages();
    expect(pages).toHaveLength(5);
    pages.forEach((p) => expect(p.count).toBe(200));
  });
});
