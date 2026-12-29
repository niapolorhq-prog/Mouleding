import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CinematicAudio } from '../scene/CinematicAudio';
import { drawCompositedFrame, evaluateCinematicFrame } from '../scene/CinematicCompositor';
import { exportCinematicVideo, supportsOfflineMp4Export } from '../scene/CinematicExporter';
import {
  CINEMATIC_SCENES,
  CinematicEngineAdapter,
  ExportAspect,
  ExportFps,
  ExportResolution,
  getExportDimensions,
  getSceneAtTime,
  SubtitleMode,
  TOTAL_AD_DURATION_SEC,
} from '../types/cinematic';
import { Language } from '../types/watch';

interface CinematicDirectorModalProps {
  engine: CinematicEngineAdapter | null;
  lang: Language;
  onClose: () => void;
}

interface SupportedMimeInfo {
  mimeType: string;
  extension: 'mp4' | 'webm';
  label: string;
}

function detectSupportedVideoMime(): SupportedMimeInfo {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', extension: 'webm', label: 'WebM' };
  }
  const candidates: SupportedMimeInfo[] = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4', label: 'MP4 (H.264)' },
    { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4', label: 'MP4 (H.264)' },
    { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm', label: 'WebM (VP9)' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WebM (VP8)' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WebM' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // ignore unsupported query error
    }
  }
  return { mimeType: '', extension: 'webm', label: 'WebM' };
}

function formatClockSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function CinematicDirectorModal({ engine, lang, onClose }: CinematicDirectorModalProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<CinematicAudio | null>(null);
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const lastSpokenSceneRef = useRef('');
  const exportAbortRef = useRef<AbortController | null>(null);
  const exportingRef = useRef(false);
  const subtitleModeRef = useRef<SubtitleMode>(lang);
  const includeVoiceRef = useRef(false);
  const aspectRef = useRef<ExportAspect>('16:9');

  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [includeMusic, setIncludeMusic] = useState(true);
  const [includeVoice, setIncludeVoice] = useState(false);
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>(lang);

  // Export configuration
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [aspect, setAspect] = useState<ExportAspect>('16:9');
  const [fps, setFps] = useState<ExportFps>(30);
  const [exportStatus, setExportStatus] = useState<'idle' | 'recording' | 'validating' | 'ready' | 'error'>('idle');
  const [exportProgress, setExportProgress] = useState(0);
  const [exportFrameText, setExportFrameText] = useState('');
  const [exportError, setExportError] = useState('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadExt, setDownloadExt] = useState<'mp4' | 'webm'>('mp4');
  const [downloadSizeMb, setDownloadSizeMb] = useState('0.0');
  const [detectedFormatLabel, setDetectedFormatLabel] = useState<string>(() =>
    supportsOfflineMp4Export() ? 'MP4 (H.264)' : detectSupportedVideoMime().label
  );

  const activeScene = getSceneAtTime(currentTime);

  // Speak optional scene narration live during preview (browser SpeechSynthesis)
  const speakScene = useCallback((sceneId: string) => {
    if (!includeVoiceRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (lastSpokenSceneRef.current === sceneId) return;
    lastSpokenSceneRef.current = sceneId;
    const spec = CINEMATIC_SCENES.find((s) => s.id === sceneId);
    if (!spec) return;
    try {
      const mode = subtitleModeRef.current === 'en' ? 'en' : 'ar';
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(mode === 'ar' ? spec.subtitle.ar : spec.subtitle.en);
      utter.lang = mode === 'ar' ? 'ar-SA' : 'en-US';
      utter.rate = 0.94;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech API errors gracefully
    }
  }, []);

  // Keep refs synced with latest UI state
  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    subtitleModeRef.current = subtitleMode;
  }, [subtitleMode]);

  useEffect(() => {
    includeVoiceRef.current = includeVoice;
    if (!includeVoice) {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    }
  }, [includeVoice]);

  useEffect(() => {
    aspectRef.current = aspect;
  }, [aspect]);

  useEffect(() => {
    exportingRef.current = exportStatus === 'recording' || exportStatus === 'validating';
  }, [exportStatus]);

  useEffect(() => {
    audioRef.current?.setMuted(!includeMusic);
  }, [includeMusic]);

  // Clear previously rendered download if export parameters change
  useEffect(() => {
    if (exportStatus === 'ready') {
      setExportStatus('idle');
      setExportProgress(0);
      setDownloadUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolution, aspect, fps, includeMusic, subtitleMode]);

  // Enter Director mode on mount, restore cleanly on unmount
  useEffect(() => {
    if (!engine) return;
    engine.enterDirectorMode();
    if (typeof document !== 'undefined' && document.fonts?.load) {
      void Promise.all([
        document.fonts.load('400 64px "Great Vibes"'),
        document.fonts.load('600 64px "Cinzel"'),
      ]).catch(() => {});
    }

    const audio = new CinematicAudio();
    audioRef.current = audio;
    if (includeMusic) {
      audio.start(true);
    }

    const preview = previewCanvasRef.current;
    const resizePreview = () => {
      if (!preview) return;
      const dims = getExportDimensions('1080p', aspect);
      const scale = Math.min(1, 1280 / Math.max(dims.width, dims.height));
      preview.width = Math.round(dims.width * scale);
      preview.height = Math.round(dims.height * scale);
      engine.setExportViewport(preview.width, preview.height);
    };
    resizePreview();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportingRef.current) {
        onClose();
      } else if (e.key === ' ' && !exportingRef.current && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    lastFrameRef.current = performance.now();
    const loop = (now: number) => {
      if (exportingRef.current) {
        rafRef.current = requestAnimationFrame(loop);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      if (playingRef.current) {
        timeRef.current = Math.min(TOTAL_AD_DURATION_SEC, timeRef.current + dt);
        if (timeRef.current >= TOTAL_AD_DURATION_SEC) {
          playingRef.current = false;
          setIsPlaying(false);
        }
      }

      const frameState = evaluateCinematicFrame(timeRef.current);
      engine.applyDirectorFrame(frameState, playingRef.current ? dt : 0.001);

      if (playingRef.current) {
        audioRef.current?.onSceneTransition(frameState.sceneId);
        speakScene(frameState.sceneId);
      }

      const pCanvas = previewCanvasRef.current;
      if (pCanvas) {
        const ctx = pCanvas.getContext('2d');
        if (ctx) {
          drawCompositedFrame(
            ctx,
            pCanvas.width,
            pCanvas.height,
            engine,
            timeRef.current,
            subtitleModeRef.current
          );
        }
      }

      setCurrentTime(timeRef.current);
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafRef.current);
      exportAbortRef.current?.abort();
      exportAbortRef.current = null;
      window.removeEventListener('keydown', onKeyDown);
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
      audioRef.current?.stop();
      audioRef.current = null;
      engine.exitDirectorMode();
    };
    // Intentionally run lifecycle once per modal open; aspect changes handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  // Adjust preview canvas aspect smoothly when switching 16:9 / 9:16
  useEffect(() => {
    if (!engine || exportStatus === 'recording') return;
    const preview = previewCanvasRef.current;
    if (!preview) return;
    const dims = getExportDimensions('1080p', aspect);
    const scale = Math.min(1, 1280 / Math.max(dims.width, dims.height));
    preview.width = Math.round(dims.width * scale);
    preview.height = Math.round(dims.height * scale);
    engine.setExportViewport(preview.width, preview.height);
  }, [aspect, engine, exportStatus]);

  // Cleanup generated Blob URL on unmount/replace
  useEffect(() => {
    return () => {
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [downloadUrl]);

  const handlePlayToggle = () => {
    if (includeMusic && audioRef.current) {
      audioRef.current.start(true);
    }
    if (timeRef.current >= TOTAL_AD_DURATION_SEC - 0.05) {
      timeRef.current = 0;
      lastSpokenSceneRef.current = '';
      setCurrentTime(0);
    }
    setIsPlaying((prev) => !prev);
  };

  const handleRestart = () => {
    timeRef.current = 0;
    lastSpokenSceneRef.current = '';
    setCurrentTime(0);
    setIsPlaying(true);
    if (includeMusic && audioRef.current) audioRef.current.start(true);
  };

  const handleJumpScene = (startSec: number) => {
    timeRef.current = startSec;
    lastSpokenSceneRef.current = '';
    setCurrentTime(startSec);
    setIsPlaying(true);
    if (includeMusic && audioRef.current) audioRef.current.start(true);
  };

  const handleScrub = (val: number) => {
    timeRef.current = val;
    lastSpokenSceneRef.current = '';
    setCurrentTime(val);
  };

  const handleStartExport = async () => {
    if (!engine || exportingRef.current) return;

    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;

    setExportError('');
    setExportProgress(0);
    setExportFrameText('');
    exportingRef.current = true;
    setExportStatus('recording');
    setIsPlaying(false);
    playingRef.current = false;
    audioRef.current?.setMuted(true);

    try {
      const result = await exportCinematicVideo({
        engine,
        resolution,
        aspect,
        fps,
        includeMusic,
        subtitleMode: subtitleModeRef.current,
        signal: controller.signal,
        onProgress: (info) => {
          setExportProgress(info.percent);
          setExportFrameText(`${info.frameIndex} / ${info.totalFrames}`);
          if (info.phase === 'muxing') {
            setExportStatus('validating');
          }
          const tSec = Math.min(TOTAL_AD_DURATION_SEC, info.frameIndex / fps);
          timeRef.current = tSec;
          setCurrentTime(tSec);
        },
        onPreviewFrame: (canvas) => {
          const pCanvas = previewCanvasRef.current;
          if (!pCanvas) return;
          const pCtx = pCanvas.getContext('2d');
          if (pCtx) {
            pCtx.drawImage(canvas, 0, 0, pCanvas.width, pCanvas.height);
          }
        },
      });

      const url = URL.createObjectURL(result.blob);
      setDownloadUrl(url);
      setDownloadExt(result.extension);
      setDetectedFormatLabel(result.formatLabel);
      setDownloadSizeMb((result.blob.size / (1024 * 1024)).toFixed(1));
      setExportProgress(100);
      setExportStatus('ready');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportStatus('idle');
        setExportProgress(0);
        setExportFrameText('');
      } else {
        setExportStatus('error');
        setExportError(err instanceof Error ? err.message : 'Export failed.');
      }
    } finally {
      exportAbortRef.current = null;
      exportingRef.current = false;
      audioRef.current?.setMuted(!includeMusic);
      // Restore preview viewport resolution cleanly
      const preview = previewCanvasRef.current;
      if (preview) {
        const dims = getExportDimensions('1080p', aspectRef.current);
        const scale = Math.min(1, 1280 / Math.max(dims.width, dims.height));
        preview.width = Math.round(dims.width * scale);
        preview.height = Math.round(dims.height * scale);
        engine.setExportViewport(preview.width, preview.height);
      }
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const t = {
    title: lang === 'ar' ? 'مخرج الإعلان السينمائي' : 'CINEMATIC DIRECTOR',
    back: lang === 'ar' ? 'عودة للساعة' : 'Back to Watch',
    playFull: lang === 'ar' ? 'تشغيل الإعلان' : 'Play Ad',
    pause: lang === 'ar' ? 'إيقاف' : 'Pause',
    restart: lang === 'ar' ? 'إعادة' : 'Restart',
    music: lang === 'ar' ? 'الموسيقى والنبض' : 'Score & Ticks',
    voice: lang === 'ar' ? 'تعليق صوتي مباشر' : 'Live Voice',
    subs: lang === 'ar' ? 'الترجمة' : 'Subtitles',
    exportBtn: lang === 'ar' ? 'تصدير الفيديو' : 'Export Video',
    startExport: lang === 'ar' ? 'إنشاء فيديو سلس' : 'Render Smooth Video',
    cancelExport: lang === 'ar' ? 'إلغاء المعالجة' : 'Cancel',
    download: lang === 'ar' ? 'حفظ الفيديو' : 'Download Video',
    validating: lang === 'ar' ? 'جارٍ دمج الصوت وتثبيت MP4…' : 'Muxing audio & finalizing MP4…',
    recording: lang === 'ar' ? 'معالجة الإطارات بدقة ثابتة' : 'Rendering exact frames',
    ready: lang === 'ar' ? 'فيديو سلس جاهز وتم التحقق منه' : 'Smooth video verified & ready',
    exportNote:
      lang === 'ar'
        ? 'معالجة إطار بإطار بدون تقطيع لضمان فيديو سلس 100% مع الصوت والشرح الهندسي.'
        : 'Offline frame-by-frame encoding guarantees smooth playback with zero dropped frames.',
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#050609] text-[#f1f3f6] flex flex-col justify-between overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="NIAPOLOR AM-01 Automated Cinematic Director"
    >
      {/* Top Bar */}
      <header className="relative z-20 flex items-center justify-between gap-4 px-4 sm:px-6 py-3 bg-[#090b10] border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <Film className="w-4 h-4 text-[#dcb87e] shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base tracking-[0.2em] text-[#f5f7fa] truncate">
              NIAPOLOR
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#9aa3b2] truncate">
              {t.title} · {activeScene.index} / {String(CINEMATIC_SCENES.length).padStart(2, '0')} · {activeScene.title[lang]}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono-num text-xs text-[#e5c690] hidden sm:inline">
            {formatClockSec(currentTime)} / {formatClockSec(TOTAL_AD_DURATION_SEC)}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3 rounded-lg bg-white/8 border border-white/12 text-xs text-[#d6dce6] hover:text-white hover:bg-white/14 flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.back}</span>
          </button>
        </div>
      </header>

      {/* Center Composited Cinema Preview Viewport */}
      <main className="relative flex-1 min-h-0 flex items-center justify-center bg-[#040507] p-2 sm:p-4">
        <canvas
          ref={previewCanvasRef}
          className={`max-w-full max-h-full rounded-lg border border-white/10 bg-[#06080b] ${
            aspect === '9:16' ? 'h-full w-auto' : 'w-full h-auto'
          }`}
        />

        {/* Recording Progress Overlay */}
        {(exportStatus === 'recording' || exportStatus === 'validating') && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[min(420px,90vw)] bg-[#0b0e15]/95 border border-[#e5c690]/40 rounded-xl px-5 py-3.5">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="flex items-center gap-2 text-[#f1f3f6]">
                <Loader2 className="w-3.5 h-3.5 text-[#e5c690] animate-spin" />
                {exportStatus === 'validating'
                  ? t.validating
                  : `${t.recording} (${activeScene.index}/${String(CINEMATIC_SCENES.length).padStart(2, '0')})`}
              </span>
              <span className="font-mono-num text-[#e5c690]">
                {exportFrameText ? `${exportFrameText} · ` : ''}
                {exportProgress}%
              </span>
            </div>
            <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#e5c690] transition-all duration-150"
                style={{ width: `${exportProgress}%` }}
              />
            </div>
            {exportStatus === 'recording' && (
              <button
                type="button"
                onClick={handleCancelExport}
                className="mt-2.5 text-[11px] text-[#9aa3b2] hover:text-white cursor-pointer"
              >
                {t.cancelExport}
              </button>
            )}
          </div>
        )}
      </main>

      {/* Bottom Timeline, Scene Previews & Export Bar */}
      <footer className="relative z-20 bg-[#090b10] border-t border-white/10 px-4 sm:px-6 py-3 flex flex-col gap-2.5">
        {/* Export Settings Drawer */}
        {showExportPanel && (
          <div className="bg-[#0e1119] border border-white/12 rounded-xl p-3.5 flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Resolution */}
                <div className="flex items-center bg-white/6 rounded-lg p-0.5">
                  {(['1080p', '4k'] as ExportResolution[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setResolution(r)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        resolution === r ? 'bg-[#e5c690] text-[#090b10]' : 'text-[#b5bdd0] hover:text-white'
                      }`}
                    >
                      {r === '4k' ? '4K UHD' : '1080p HD'}
                    </button>
                  ))}
                </div>

                {/* Aspect Ratio */}
                <div className="flex items-center bg-white/6 rounded-lg p-0.5">
                  {(['16:9', '9:16'] as ExportAspect[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setAspect(a)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        aspect === a ? 'bg-white/18 text-white' : 'text-[#b5bdd0] hover:text-white'
                      }`}
                    >
                      {a === '16:9' ? '16:9 YouTube' : '9:16 Reels'}
                    </button>
                  ))}
                </div>

                {/* FPS */}
                <div className="flex items-center bg-white/6 rounded-lg p-0.5">
                  {([30, 60] as ExportFps[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFps(f)}
                      className={`px-2.5 py-1 rounded-md font-mono-num text-[11px] cursor-pointer ${
                        fps === f ? 'bg-white/18 text-white' : 'text-[#b5bdd0] hover:text-white'
                      }`}
                    >
                      {f} FPS
                    </button>
                  ))}
                </div>
              </div>

              {/* Real detected output format + Start / Verified Download */}
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-mono-num text-[#9aa3b2]">
                  {detectedFormatLabel}
                </span>

                {exportStatus === 'ready' && downloadUrl ? (
                  <a
                    href={downloadUrl}
                    download={`NIAPOLOR-AM01-${resolution}-${aspect.replace(':', 'x')}-${fps}fps.${downloadExt}`}
                    className="h-9 px-4 rounded-lg bg-[#e5c690] text-[#090b10] font-semibold flex items-center gap-1.5 hover:bg-[#edd4a6] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {t.download} ({downloadSizeMb} MB)
                    </span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={exportStatus === 'recording' || exportStatus === 'validating'}
                    onClick={handleStartExport}
                    className="h-9 px-4 rounded-lg bg-[#e5c690] text-[#090b10] font-semibold hover:bg-[#edd4a6] disabled:opacity-50 cursor-pointer"
                  >
                    {t.startExport}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8d96a6]">
              <span>{t.exportNote}</span>
              {exportStatus === 'ready' && (
                <span className="flex items-center gap-1 text-[#e5c690]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t.ready}
                </span>
              )}
              {exportStatus === 'error' && (
                <span className="text-red-400">{exportError}</span>
              )}
            </div>
          </div>
        )}

        {/* 10-Scene Timeline Scrubber */}
        <div className="flex flex-col gap-1.5">
          <input
            type="range"
            min={0}
            max={TOTAL_AD_DURATION_SEC}
            step={0.1}
            value={currentTime}
            disabled={exportStatus === 'recording'}
            onChange={(e) => handleScrub(parseFloat(e.target.value))}
            className="horology-slider w-full"
            aria-label="Advertisement timeline scrubber"
          />
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {CINEMATIC_SCENES.map((s) => {
              const isCurrent = s.id === activeScene.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={exportStatus === 'recording'}
                  onClick={() => handleJumpScene(s.startSec)}
                  className={`px-2.5 py-1 rounded-md text-[10px] sm:text-[11px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#e5c690]/18 text-[#f5dfb3] border border-[#e5c690]/50'
                      : 'bg-white/4 text-[#9aa3b2] border border-transparent hover:text-white hover:bg-white/8'
                  }`}
                >
                  <span className="font-mono-num me-1">{s.index}</span>
                  {s.title[lang]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Transport & Options Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={exportStatus === 'recording'}
              onClick={handlePlayToggle}
              className="h-9 px-3.5 rounded-xl bg-[#e5c690] text-[#090b10] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#edd4a6] disabled:opacity-50 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? t.pause : t.playFull}</span>
            </button>

            <button
              type="button"
              disabled={exportStatus === 'recording'}
              onClick={handleRestart}
              className="h-9 px-3 rounded-xl bg-white/6 border border-white/10 text-xs text-[#d6dce6] hover:bg-white/12 flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.restart}</span>
            </button>

            <button
              type="button"
              onClick={() => setIncludeMusic((prev) => !prev)}
              className={`h-9 px-3 rounded-xl border text-xs flex items-center gap-1.5 cursor-pointer ${
                includeMusic
                  ? 'border-[#e5c690]/45 bg-[#e5c690]/10 text-[#f5dfb3]'
                  : 'border-white/10 bg-white/4 text-[#8d96a6]'
              }`}
              title={t.music}
            >
              {includeMusic ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{t.music}</span>
            </button>

            <button
              type="button"
              onClick={() => setIncludeVoice((prev) => !prev)}
              className={`h-9 px-2.5 rounded-xl border text-[11px] cursor-pointer ${
                includeVoice
                  ? 'border-[#e5c690]/45 bg-[#e5c690]/10 text-[#f5dfb3]'
                  : 'border-white/10 bg-white/4 text-[#9aa3b2]'
              }`}
            >
              {t.voice}
            </button>

            <button
              type="button"
              onClick={() =>
                setSubtitleMode((prev) => (prev === 'ar' ? 'en' : prev === 'en' ? 'off' : 'ar'))
              }
              className="h-9 px-2.5 rounded-xl border border-white/10 bg-white/4 text-[11px] text-[#d6dce6] hover:bg-white/10 cursor-pointer"
            >
              {t.subs}: {subtitleMode.toUpperCase()}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowExportPanel((prev) => !prev)}
            className={`h-9 px-4 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              showExportPanel || exportStatus === 'ready'
                ? 'border-[#e5c690] bg-[#e5c690]/18 text-[#f5dfb3]'
                : 'border-white/15 bg-white/8 text-white hover:bg-white/14'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportBtn}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
