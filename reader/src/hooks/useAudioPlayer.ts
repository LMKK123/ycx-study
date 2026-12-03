import { useCallback, useEffect, useRef, useState } from 'react';
import { assetUrl } from '../library';
export interface AudioTrack { id: string; audio: string; pageIndex: number; label: string; start?: number; end?: number }
export interface Playback { activeId: string | null; playing: boolean; mode: string; label: string; error: string | null }
const idle: Playback = { activeId: null, playing: false, mode: '', label: '点图片文字，听原音', error: null };

export function useAudioPlayer(speed: number) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const generation = useRef(0);
  const rate = useRef(speed);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [state, setState] = useState<Playback>(idle);
  rate.current = speed;
  const resetAudio = useCallback(() => {
    const audio = audioRef.current;
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    if (audio) {
      audio.onended = audio.onerror = null;
      audio.onloadedmetadata = audio.ontimeupdate = null;
      audio.pause(); audio.removeAttribute('src'); audio.load();
    }
  }, []);
  const stop = useCallback(() => {
    generation.current++; resetAudio(); setState(idle);
  }, [resetAudio]);
  const unlock = useCallback(() => {
    // Reuse this media element after the asynchronous book fetch. Mobile
    // browsers can authorize it only while the book-opening gesture is active.
    const audio = audioRef.current ?? (audioRef.current = new Audio());
    const bytes = new Uint8Array(124), view = new DataView(bytes.buffer);
    const write = (at: number, text: string) => [...text].forEach((c,i) => bytes[at+i] = c.charCodeAt(0));
    write(0, 'RIFF'); view.setUint32(4, 116, true); write(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
    write(36, 'data'); view.setUint32(40, 80, true); bytes.fill(128, 44);
    audio.src = `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
    void audio.play().catch(() => {});
  }, []);
  const play = useCallback((tracks: AudioTrack[], mode: string, onPage?: (index: number) => void, repeat = false) => {
    generation.current++;
    const token = generation.current;
    resetAudio();
    if (!tracks.length) { setState({ ...idle, label: '这一页没有原音点读区域' }); return; }
    const audio = audioRef.current ?? (audioRef.current = new Audio());
    audio.preload = 'metadata';
    let index = 0;
    const fail = (message: string) => {
      if (token !== generation.current) return;
      resetAudio(); setState({ ...idle, error: message });
    };
    const next = () => {
      if (token !== generation.current) return;
      if (index >= tracks.length && repeat) index = 0;
      if (index >= tracks.length) { resetAudio(); setState({ ...idle, label: '播放完成' }); return; }
      const track = tracks[index++];
      if (timer.current) { clearInterval(timer.current); timer.current = null; }
      audio.onloadedmetadata = audio.ontimeupdate = null;
      audio.pause();
      let finished = false;
      const finish = () => {
        if (finished || token !== generation.current) return;
        finished = true;
        audio.pause();
        next();
      };
      onPage?.(track.pageIndex);
      setState({ activeId: track.id, playing: true, mode, label: track.label, error: null });
      try { audio.src = assetUrl(track.audio); } catch { fail('录音路径不正确'); return; }
      audio.playbackRate = rate.current;
      audio.onended = finish;
      if (track.start !== undefined) {
        audio.onloadedmetadata = () => {
          if (token === generation.current && !finished) audio.currentTime = track.start!;
        };
      }
      if (track.end !== undefined) {
        const checkEnd = () => { if (audio.currentTime >= track.end!) finish(); };
        audio.ontimeupdate = checkEnd;
        timer.current = setInterval(checkEnd, 30);
      }
      audio.onerror = () => fail('录音无法加载，请检查文件或网络，再点一次。');
      // First play() runs synchronously in the user's click handler.
      audio.play().catch(error => {
        if (token !== generation.current || error.name === 'AbortError') return;
        fail(error.name === 'NotAllowedError' ? '浏览器暂停了自动播放，点图片文字即可听原音。' : '录音播放失败，请点图片文字重试。');
      });
    };
    next();
  }, [resetAudio]);
  useEffect(() => { if (audioRef.current) audioRef.current.playbackRate = speed; }, [speed]);
  useEffect(() => () => { generation.current++; resetAudio(); }, [resetAudio]);
  return { ...state, play, stop, unlock };
}
