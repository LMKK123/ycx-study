import { browserStorage } from '../../src/lib/browserStorage.js';
import type { Book, BookSummary, LibraryIndex, Progress } from './types';
import { resolveAssetUrl, validateAssetBase } from './assetUrl.js';
import { publishReaderProgress } from '../../src/lib/readerProgressBridge.js';
import { applyReaderContent } from './content.js';

const remoteBase = validateAssetBase(import.meta.env.VITE_READER_ASSET_BASE_URL || '');

export function assetUrl(path: string): string {
  return resolveAssetUrl(path, remoteBase || new URL(import.meta.env.BASE_URL, document.baseURI).href);
}
async function readJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(assetUrl(path), { signal });
  if (!response.ok) throw new Error(`资料加载失败（${response.status}），请检查书库是否完整上传。`);
  return response.json();
}
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object'; }
export async function loadIndex(signal?: AbortSignal): Promise<LibraryIndex> {
  const value = await readJson('library/index.json', signal);
  if (!object(value) || value.schemaVersion !== 1 || !Array.isArray(value.books) || !value.books.every(b => object(b) && typeof b.id === 'string' && typeof b.title === 'string' && typeof b.detail === 'string' && typeof b.pageCount === 'number')) throw new Error('书库索引格式不正确，请重新生成书库。');
  return value as unknown as LibraryIndex;
}
const cache = new Map<string, Book>();
export async function loadBook(summary: BookSummary, signal?: AbortSignal): Promise<Book> {
  const key = `${summary.id}:${summary.revision}`;
  if (cache.has(key)) return cache.get(key)!;
  const value = await readJson(summary.detail, signal);
  if (!object(value) || value.schemaVersion !== 1 || value.id !== summary.id || !Array.isArray(value.pages) || !value.pages.length) throw new Error('绘本数据不完整，请重新转换这本书。');
  for (const p of value.pages) {
    if (!object(p) || typeof p.image !== 'string' || !Array.isArray(p.hotspots) || !Array.isArray(p.unsupportedMedia)) throw new Error('页面数据格式不正确。');
    assetUrl(p.image);
    for (const h of p.hotspots) {
      if (!object(h) || typeof h.audio !== 'string' || !object(h.rect)) throw new Error('点读数据格式不正确。');
      const r = h.rect;
      if (![r.x,r.y,r.w,r.h].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1) || (r.x as number)+(r.w as number)>1.00001 || (r.y as number)+(r.h as number)>1.00001) throw new Error('点读区域超出了页面。');
      assetUrl(h.audio);
      if (h.start !== undefined && (typeof h.start !== 'number' || !Number.isFinite(h.start) || h.start < 0 || typeof h.end !== 'number' || !Number.isFinite(h.end) || h.end <= h.start)) throw new Error('点读音频时间范围不正确。');
    }
  }
  let book = value as unknown as Book;
  // Text ships with the application, independently of the immutable media host.
  const response = await fetch(new URL('content/index.json', document.baseURI), { signal });
  if (!response.ok) throw new Error('绘本文本目录未能加载，请重试。');
  const contentIndex = await response.json();
  if (contentIndex.books?.includes(book.id)) {
    const contentResponse = await fetch(new URL(`content/${book.id}.json`, document.baseURI), { signal });
    if (!contentResponse.ok) throw new Error('绘本文本未能加载，请重试。');
    book = applyReaderContent(book, await contentResponse.json());
  }
  cache.set(key, book);
  return book;
}
const profile = new URLSearchParams(location.search).get('profile');
const STORAGE_KEY = `raz-react-progress-v2${profile ? `:${profile}` : ''}`;
export function readProgress(): Progress {
  try {
    const value = JSON.parse(browserStorage.getItem(STORAGE_KEY) || 'null');
    if (!object(value) || !object(value.pages)) return { pages: {}, speed: 1 };
    const pages = Object.fromEntries(Object.entries(value.pages).filter(([,n]) => Number.isInteger(n) && (n as number)>=0));
    return { pages: pages as Record<string, number>, lastBook: typeof value.lastBook === 'string' ? value.lastBook : undefined, speed: [0.6,0.8,1,1.2,1.5].includes(value.speed as number) ? value.speed as number : 1 };
  } catch { return { pages: {}, speed: 1 }; }
}
export async function writeProgress(progress: Progress): Promise<boolean> {
  try {
    const value = JSON.stringify({ ...progress, updatedAt: Date.now() });
    await browserStorage.setItem(STORAGE_KEY, value);
    publishReaderProgress(value);
    return true;
  } catch { return false; }
}
