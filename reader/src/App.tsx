import { useCallback, useEffect, useRef, useState } from 'react';
import { assetUrl, loadBook, loadIndex, readProgress, writeProgress } from './library';
import { useAudioPlayer, type AudioTrack } from './hooks/useAudioPlayer';
import type { Book, BookSummary, Hotspot, LibraryIndex } from './types';
import { notifyParent, parentOrigin } from './bridge';
import { playYoudaoSegment } from '../../src/lib/youdaoAudio.js';

const wordPattern = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;
const cleanWord = (word: string) => word.toLowerCase().replace(/[^a-z’'-]/g, '');
type ScoreWord = { text: string; score: number | null };
function tapRect(h: Hotspot) {
  if (h.rect.w >= .12 || h.rect.h >= .08) return h.rect;
  // Legacy PDF buttons cover only a speaker. Offer the entire text band until
  // precise text rectangles are supplied through the content JSON.
  const y = Math.max(0, h.rect.y - .11);
  return { x: .05, y, w: .9, h: Math.min(.16, 1 - y) };
}

function Icon({ name, size = 20 }: { name: 'book' | 'speaker' | 'play' | 'stop' | 'left' | 'right' | 'search' | 'shelf'; size?: number }) {
  const paths = {
    book: <><path d="M12 6C9 3 4 4 3 4v15c4-1 6 0 9 2 3-2 5-3 9-2V4c-4-1-6 0-9 2Z"/><path d="M12 6v15"/></>,
    speaker: <><path d="m11 4-6 5H2v6h3l6 5V4Z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></>,
    play: <path d="m8 4 12 8-12 8V4Z"/>, stop: <rect x="6" y="6" width="12" height="12" rx="1"/>,
    left: <path d="m15 5-7 7 7 7"/>, right: <path d="m9 5 7 7-7 7"/>,
    search: <><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></>,
    shelf: <><rect x="3" y="3" width="7" height="8" rx="1"/><rect x="14" y="3" width="7" height="8" rx="1"/><rect x="3" y="15" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function readRoute() {
  const params = new URLSearchParams(location.hash.slice(1));
  const page = Number(params.get('page'));
  return { id: params.get('book'), page: Number.isInteger(page) && page > 0 ? page - 1 : undefined };
}
function updateRoute(id: string | null, page = 0) {
  const params = new URLSearchParams();
  if (id) { params.set('book', id); params.set('page', String(page + 1)); }
  history.replaceState(null, '', `${location.pathname}${location.search}${id ? `#${params}` : ''}`);
}
function tracksFor(book: Book, pageIndex: number): AudioTrack[] {
  return [...book.pages[pageIndex].hotspots].sort((a,b) => a.order-b.order).map(h => ({ id: h.id, audio: h.audio, start: h.start, end: h.end, pageIndex, label: `正在播放第 ${pageIndex + 1} 页原音` }));
}

export default function App() {
  const embedded = new URLSearchParams(location.search).get('embedded') === '1';
  const progress = useRef(readProgress());
  const route = useRef(readRoute());
  const requestedPage = useRef<number | undefined>(route.current.page);
  const [library, setLibrary] = useState<LibraryIndex | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(route.current.id);
  const [book, setBook] = useState<Book | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('');
  const speed = 1;
  const [suspended, setSuspended] = useState(false);
  const [scores, setScores] = useState<ScoreWord[]>([]);
  const [wordError, setWordError] = useState('');
  const wordRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [loadingBook, setLoadingBook] = useState(false);
  const [saveWarning, setSaveWarning] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [help, setHelp] = useState(false);
  const player = useAudioPlayer(speed);
  const { stop } = player;

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    loadIndex(controller.signal).then(setLibrary).catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (!selectedId || !library) { setBook(null); return; }
    const summary = library.books.find(b => b.id === selectedId);
    if (!summary) { setError('这本绘本不在当前书库里，请返回书架选择。'); setBook(null); return; }
    const controller = new AbortController();
    setLoadingBook(true); setError(null); setBook(null);
    loadBook(summary, controller.signal).then(loaded => {
      if (controller.signal.aborted) return;
      const saved = requestedPage.current ?? progress.current.pages[loaded.id] ?? 0;
      requestedPage.current = undefined;
      setPageIndex(Math.min(Math.max(saved, 0), loaded.pages.length - 1));
      setBook(loaded); setLoadingBook(false);
    }).catch(e => { if (e.name !== 'AbortError') { setError(e.message); setLoadingBook(false); } });
    return () => controller.abort();
  }, [selectedId, library, retry]);

  useEffect(() => {
    if (!book) return;
    progress.current = { ...progress.current, lastBook: book.id, pages: { ...progress.current.pages, [book.id]: pageIndex }, speed };
    let current = true;
    void writeProgress(progress.current).then(saved => { if (current) setSaveWarning(!saved); });
    updateRoute(book.id, pageIndex);
    return () => { current = false; };
  }, [book, pageIndex, speed]);

  useEffect(() => { setImageError(false); }, [book, pageIndex]);
  useEffect(() => {
    if (!book) return;
    const next = book.pages[pageIndex + 1];
    if (next) { const image = new Image(); image.src = assetUrl(next.image); }
  }, [book, pageIndex]);

  const chooseBook = useCallback((id: string, resume = false) => {
    stop(); player.unlock(); setError(null); setSelectedId(id); requestedPage.current = resume ? progress.current.pages[id] ?? 0 : 0;
    updateRoute(id, requestedPage.current);
  }, [stop, player.unlock]);
  const shelf = useCallback(() => {
    stop(); wordRequest.current?.abort(); setSelectedId(null); setBook(null); setError(null); setLoadingBook(false); updateRoute(null);
    notifyParent('study-reader-page', { page: null });
  }, [stop]);
  const turnPage = useCallback((index: number) => {
    if (!book || index < 0 || index >= book.pages.length) return;
    stop(); wordRequest.current?.abort(); setPageIndex(index);
  }, [book, stop]);
  const playPage = useCallback(() => {
    if (!book) return;
    if (player.playing && player.mode === 'page') stop();
    else { notifyParent('study-reader-audio-start'); player.play(tracksFor(book, pageIndex), 'page'); }
  }, [book, pageIndex, player.play, player.playing, player.mode, stop]);

  useEffect(() => {
    if (!book) return;
    const page = book.pages[pageIndex];
    setScores([]); setWordError(''); setSuspended(false); wordRequest.current?.abort();
    const ready = page.hotspots.length > 0 && page.hotspots.every(h => h.text?.trim());
    notifyParent('study-reader-page', { page: { key: `${book.id}:${page.id}`, bookId: book.id, title: book.title, text: ready ? [...page.hotspots].sort((a,b) => a.order-b.order).map(h => h.text).join(' ').trim() : '' } });
    notifyParent('study-reader-audio-start');
    player.play(tracksFor(book, pageIndex), 'page');
    return () => { stop(); wordRequest.current?.abort(); };
  }, [book, pageIndex, player.play, stop]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== parentOrigin()) return;
      if (event.data?.type === 'study-reader-stop') { stop(); wordRequest.current?.abort(); }
      if (event.data?.type === 'study-reader-shelf') shelf();
      if (event.data?.type === 'study-reader-recording') setSuspended(event.data.active === true);
      if (event.data?.type === 'study-reader-score' && book && event.data.key === `${book.id}:${book.pages[pageIndex].id}` && Array.isArray(event.data.record?.words)) setScores(event.data.record.words);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [book, pageIndex, shelf, stop]);
  const playHotspot = (h: Hotspot) => {
    if (suspended) return;
    wordRequest.current?.abort(); notifyParent('study-reader-audio-start');
    player.play([{ id: h.id, audio: h.audio, start: h.start, end: h.end, pageIndex, label: `正在播放第 ${pageIndex + 1} 页原音` }], 'hotspot');
  };
  const playSingleWord = async (word: string) => {
    if (suspended || !book) return;
    stop(); setWordError('');
    if (parentOrigin()) { notifyParent('study-reader-word', { key: `${book.id}:${book.pages[pageIndex].id}`, word }); return; }
    wordRequest.current?.abort();
    const controller = new AbortController(); wordRequest.current = controller;
    try { await playYoudaoSegment({ text: word }, controller.signal); }
    catch { if (!controller.signal.aborted) setWordError('单词读音暂时无法播放，请重试'); }
  };

  useEffect(() => {
    const navigate = () => {
      const destination = readRoute(); stop(); requestedPage.current = destination.page;
      if (destination.id === selectedId && book && destination.page !== undefined) {
        setPageIndex(Math.min(destination.page, book.pages.length - 1)); requestedPage.current = undefined;
      } else setSelectedId(destination.id);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, [book, selectedId, stop]);
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (help || !book || suspended || (e.target instanceof HTMLElement && (e.target.matches('input,select,textarea,button,a') || e.target.isContentEditable))) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); turnPage(pageIndex - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); turnPage(pageIndex + 1); }
      if (e.code === 'Space') { e.preventDefault(); if (player.playing) stop(); else playPage(); }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [book, help, pageIndex, playPage, player.playing, stop, turnPage, suspended]);

  const books = library?.books ?? [];
  const levels = [...new Set(books.map(b => b.level))];
  const filtered = books.filter(b => (!level || b.level === level) && b.title.toLowerCase().includes(query.trim().toLowerCase()));
  const page = book?.pages[pageIndex];
  const last = books.find(b => b.id === progress.current.lastBook);
  const filters = <div className="filters"><label className="search"><Icon name="search" size={18}/><input aria-label="搜索绘本" placeholder="找一本绘本…" value={query} onChange={e => setQuery(e.target.value)}/>{query && <button className="clear-search" onClick={() => setQuery('')} aria-label="清除搜索">×</button>}</label><select aria-label="筛选级别" value={level} onChange={e => setLevel(e.target.value)}><option value="">全部级别</option>{levels.map(l => <option key={l} value={l}>{l} 级</option>)}</select></div>;
  const summaryCard = (summary: BookSummary, compact = false) => <button key={summary.id} className={`${compact ? 'shelf-item' : 'book-card'} ${selectedId === summary.id ? 'selected' : ''}`} onClick={() => chooseBook(summary.id)} aria-label={`阅读 ${summary.title}`}><div className="cover-wrap"><img loading="lazy" src={assetUrl(summary.cover)} alt=""/><span className="level-tag">{summary.level}</span></div><div className="book-label"><strong>{summary.title}</strong><span>{summary.pageCount} 页 · 原音点读</span></div>{compact && <Icon name="right" size={15}/>}</button>;

  let scoreCursor = 0;
  const renderWords = (text: string, color: number) => text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/).map((part, i) => {
    if (!/^[A-Za-z]/.test(part)) return <span key={i}>{part}</span>;
    let score: number | null | undefined;
    if (scores.length) {
      const match = scores.findIndex((word, index) => index >= scoreCursor && cleanWord(word.text) === cleanWord(part));
      if (match >= 0) { score = scores[match].score; scoreCursor = match + 1; }
    }
    const tone = score == null ? '' : score >= 80 ? ' score-good' : score >= 60 ? ' score-fair' : ' score-poor';
    return <button key={i} className={`reader-word color-${color}${tone}`} disabled={suspended} onClick={() => playSingleWord(part)} aria-label={`朗读单词 ${part}`} title={score == null ? `听 ${part} 的读音` : `${part}：${score} 分`}>{part}</button>;
  });
  return <div className={`app ${selectedId ? 'reading' : 'browsing'} ${embedded ? 'embedded' : ''}`}>
    <aside className="sidebar">
      <button className="brand" onClick={shelf}><span className="brand-mark"><Icon name="book" size={27}/></span><span>小小书房<small>RAZ READING ROOM</small></span></button>
      <div className="sidebar-heading"><span>我的绘本</span><span className="count">{books.length}</span></div>
      {filters}
      <div className="sidebar-list">{filtered.map(b => summaryCard(b, true))}{library && !filtered.length && <p className="muted small">没有找到匹配的绘本</p>}</div>
      <div className="sidebar-footer"><span className="tiny-label">ONE PAGE AT A TIME</span><p>听一遍，再自己读一遍。</p>{!embedded && <a href={new URL('legacy/index.html', document.baseURI).href}>打开原版工具</a>}<button className="text-button" onClick={() => { stop(); setHelp(true); }}>使用说明</button></div>
    </aside>
    <main>
      <header className="topbar"><button className="breadcrumb" onClick={shelf}><Icon name="left" size={17}/> 返回书架</button><span className="topbar-note">{book ? book.title : '点一点，让绘本开口说话'}</span>{!selectedId && <button className="text-button" onClick={() => { stop(); setHelp(true); }}>帮助</button>}</header>
      {error && <div className="error-banner" role="alert"><p>{error}</p><button onClick={() => { setError(null); setRetry(v => v + 1); }}>重试</button>{selectedId && <button onClick={shelf}>返回书架</button>}</div>}
      {!library && !error && <div className="loading" role="status">正在打开书房…</div>}
      {loadingBook && <div className="loading" role="status">正在打开绘本…</div>}
      {library && !selectedId && <section className="library-view">
        <div className="shelf-hero"><div><span className="eyebrow">A LITTLE READING, EVERY DAY</span><h1>今天，读哪一本？</h1><p>{library.totalBooks} 本原声绘本，{library.totalPages} 页小小世界。<br/>选一本喜欢的，开始听和读。</p></div><div className="hero-stamp"><Icon name="book" size={42}/><span>READ<br/>LISTEN<br/>GROW</span></div></div>
        {last && <button className="continue-card" onClick={() => chooseBook(last.id, true)}><img src={assetUrl(last.cover)} alt=""/><div><span className="tiny-label">继续上次的阅读</span><strong>{last.title}</strong><span>第 {(progress.current.pages[last.id] ?? 0) + 1} 页 / {last.pageCount} 页</span></div><Icon name="right"/></button>}
        <div className="shelf-section-title"><h2>绘本书架</h2><span>{filtered.length} 本</span></div><div className="mobile-filters">{filters}</div>
        <div className="book-grid">{filtered.map(b => summaryCard(b))}</div>{!filtered.length && <div className="empty-state"><Icon name="search" size={32}/><h2>没有找到这本书</h2><p>试试别的书名，或切换级别。</p></div>}
      </section>}
      {book && page && <section className="reader-view">
        <section className="book-stage" aria-label="绘本页面">
          <div className="page-frame"><div className="page-paper" style={{ aspectRatio: `${page.width}/${page.height}`, '--page-ratio': page.width / page.height } as React.CSSProperties}>
            <img key={page.image} className="page-image" src={assetUrl(page.image)} alt={`${book.title} 第 ${pageIndex + 1} 页`} width={page.width} height={page.height} onError={() => setImageError(true)}/>
            {imageError && <div className="image-error" role="alert">图片未能加载，请检查网络后重试。</div>}
            {page.hotspots.map(h => { const rect = tapRect(h); return <button key={h.id} className={`hotspot outlined ${player.activeId === h.id ? 'active' : ''}`} style={{ left: `${(rect.x + rect.w/2)*100}%`, top: `${(rect.y + rect.h/2)*100}%`, width: `${rect.w*100}%`, height: `${rect.h*100}%` }} title={h.text || h.label} aria-label={h.text ? `播放原音 ${h.text}` : h.label} disabled={suspended} onClick={() => playHotspot(h)}/>; })}
          </div></div>
          <div className="page-navigation"><button className="icon-button" aria-label="上一页" onClick={() => turnPage(pageIndex - 1)} disabled={pageIndex === 0}><Icon name="left"/></button><label className="page-picker"><select aria-label="选择页码" value={pageIndex} onChange={e => turnPage(Number(e.target.value))}>{book.pages.map((p,i) => <option key={p.id} value={i}>{i + 1} / {book.pages.length}</option>)}</select></label><button className="icon-button" aria-label="下一页" onClick={() => turnPage(pageIndex + 1)} disabled={pageIndex === book.pages.length - 1}><Icon name="right"/></button></div>
        </section>
        <section className="reader-text-panel" aria-label="本页双语文本" data-density={(page.hotspots.map(h => h.text || '').join(' ').match(wordPattern) || []).length > 40 ? 'dense' : 'normal'}>
          {[...page.hotspots].sort((a,b) => a.order-b.order).map(h => <div key={h.id} className={`reader-text-row ${player.activeId === h.id ? 'active' : ''}`}>
            {h.text ? <>
              <div className="reader-english" lang="en">{h.chunks?.length ? h.chunks.map((chunk,i) => <span className={`color-${i % 6}`} key={i}>{renderWords(chunk.english, i % 6)} </span>) : renderWords(h.text, 0)}</div>
              {h.chinese && <div className="reader-chinese" lang="zh-CN">{h.chunks?.length ? h.chunks.map((chunk,i) => <span className={`color-${i % 6}`} key={i}>{chunk.chinese}</span>) : h.chinese}</div>}
            </> : <button className="pending-text" disabled={suspended} onClick={() => playHotspot(h)}>本页文本待补充 · 点此听原音</button>}
          </div>)}
          {!page.hotspots.length && <p className="pending-text">本页没有配套原音，可继续翻页阅读</p>}
          <small className={`reader-status ${player.error || wordError || saveWarning ? 'failed' : ''}`} role="status">{player.error || wordError || (saveWarning ? '阅读进度未能保存，请稍后重试' : suspended ? '读出上方英文，松开录音键评分' : scores.length ? '绿色 ≥80 · 橙色 60–79 · 红色 <60；点单词听发音' : '图片文字听原音 · 英文单词听发音')}</small>
        </section>
      </section>}
    </main>
    {help && <div className="modal-backdrop" onClick={() => setHelp(false)}><section className="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={e => e.stopPropagation()}><button className="modal-close" aria-label="关闭帮助" onClick={() => setHelp(false)}>×</button><h2 id="help-title">听绘本，自己读</h2><ol><li><strong>打开就听</strong><p>点开绘本从第一页播放，翻页自动播放新一页。可从“继续上次的阅读”接着读。</p></li><li><strong>点文字听读音</strong><p>图片上的点读区域默认显示，点区域重听原音；下方英文单词可以逐词发音。</p></li><li><strong>按住录音，松开评分</strong><p>在学习首页进入绘本，读出英文后松开录音键。评分与练习相同，并保存到学习记录。</p></li></ol><button className="primary" onClick={() => setHelp(false)}>开始阅读</button></section></div>}
  </div>;
}

