import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  CINEMATIC_SCENES,
  CinematicEngineAdapter,
  ExportAspect,
  ExportFps,
  ExportResolution,
  getExportDimensions,
  SubtitleMode,
  TOTAL_AD_DURATION_SEC,
} from '../types/cinematic';
import { renderCinematicScoreOffline } from './CinematicAudio';
import { drawCompositedFrame, evaluateCinematicFrame } from './CinematicCompositor';

export interface ExportProgressInfo {
  frameIndex: number;
  totalFrames: number;
  percent: number;
  sceneId: string;
  phase: 'encoding' | 'muxing';
  engineLabel: string;
}

export interface ExportResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  formatLabel: string;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
}

export interface ExportParams {
  engine: CinematicEngineAdapter;
  resolution: ExportResolution;
  aspect: ExportAspect;
  fps: ExportFps;
  includeMusic: boolean;
  subtitleMode: SubtitleMode;
  signal: AbortSignal;
  onProgress: (info: ExportProgressInfo) => void;
  onPreviewFrame?: (canvas: HTMLCanvasElement) => void;
}

function nextYield(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

async function pickSupportedH264Config(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null;

  const is4k = Math.max(width, height) > 2000;
  // Ordered High -> Main -> Baseline profiles for broad hardware + Android/Safari support
  const codecs = is4k
    ? ['avc1.640033', 'avc1.640034', 'avc1.4d0033', 'avc1.420033']
    : ['avc1.640028', 'avc1.4d002a', 'avc1.64001f', 'avc1.42001f'];

  for (const codec of codecs) {
    for (const accel of ['prefer-hardware', 'no-preference'] as const) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: accel,
        latencyMode: 'quality',
        avc: { format: 'avc' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(config);
        if (res.supported) return res.config ?? config;
      } catch {
        // try next codec candidate
      }
    }
  }
  return null;
}

async function pickSupportedAacConfig(
  sampleRate: number,
  numberOfChannels: number
): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const candidates: AudioEncoderConfig[] = [
    { codec: 'mp4a.40.2', sampleRate, numberOfChannels, bitrate: 128_000 },
    { codec: 'mp4a.40.5', sampleRate, numberOfChannels, bitrate: 96_000 },
  ];
  for (const config of candidates) {
    try {
      const res = await AudioEncoder.isConfigSupported(config);
      if (res.supported) return res.config ?? config;
    } catch {
      // try next
    }
  }
  return null;
}

/**
 * Checks whether the current browser can perform offline frame-exact MP4 (H.264) encoding.
 * Offline encoding guarantees a locked 30/60 FPS video with zero stutter or dropped frames,
 * regardless of how fast the user's device renders each 3D frame.
 */
export function supportsOfflineMp4Export(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

export async function exportCinematicVideo(params: ExportParams): Promise<ExportResult> {
  const {
    engine,
    resolution,
    aspect,
    fps,
    includeMusic,
    subtitleMode,
    signal,
    onProgress,
    onPreviewFrame,
  } = params;

  const { width, height } = getExportDimensions(resolution, aspect);
  // Ensure even dimensions (strict requirement for H.264 YUV420)
  const encW = width - (width % 2);
  const encH = height - (height % 2);
  const bitrate = resolution === '4k' ? 20_000_000 : 10_000_000;

  const videoConfig = await pickSupportedH264Config(encW, encH, fps, bitrate);

  if (videoConfig) {
    return runWebCodecsMp4Export({
      engine,
      width: encW,
      height: encH,
      fps,
      includeMusic,
      subtitleMode,
      signal,
      videoConfig,
      onProgress,
      onPreviewFrame,
    });
  }

  // Graceful fallback for older browsers without WebCodecs: manual frame-by-frame capture
  return runFallbackMediaRecorderExport({
    engine,
    width: encW,
    height: encH,
    fps,
    bitrate,
    includeMusic,
    subtitleMode,
    signal,
    onProgress,
    onPreviewFrame,
  });
}

async function runWebCodecsMp4Export(opts: {
  engine: CinematicEngineAdapter;
  width: number;
  height: number;
  fps: ExportFps;
  includeMusic: boolean;
  subtitleMode: SubtitleMode;
  signal: AbortSignal;
  videoConfig: VideoEncoderConfig;
  onProgress: (info: ExportProgressInfo) => void;
  onPreviewFrame?: (canvas: HTMLCanvasElement) => void;
}): Promise<ExportResult> {
  const {
    engine,
    width,
    height,
    fps,
    includeMusic,
    subtitleMode,
    signal,
    videoConfig,
    onProgress,
    onPreviewFrame,
  } = opts;

  const totalFrames = Math.ceil(TOTAL_AD_DURATION_SEC * fps);
  const frameDurationUs = Math.round(1_000_000 / fps);

  // Pre-render procedural audio score offline (< 0.5s) if requested & AAC is supported
  const sampleRate = 48000;
  let audioBuffer: AudioBuffer | null = null;
  let audioConfig: AudioEncoderConfig | null = null;
  if (includeMusic) {
    audioConfig = await pickSupportedAacConfig(sampleRate, 2);
    if (audioConfig) {
      audioBuffer = await renderCinematicScoreOffline(
        TOTAL_AD_DURATION_SEC,
        CINEMATIC_SCENES.map((s) => ({ id: s.id, startSec: s.startSec })),
        sampleRate
      );
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(audioBuffer && audioConfig
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: audioBuffer.numberOfChannels,
            sampleRate: audioBuffer.sampleRate,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoConfig);

  let audioEncoder: AudioEncoder | null = null;
  if (audioBuffer && audioConfig) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(audioConfig);
  }

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const eCtx = exportCanvas.getContext('2d', { alpha: false });
  if (!eCtx) {
    videoEncoder.close();
    audioEncoder?.close();
    throw new Error('Failed to initialize 2D export canvas.');
  }

  // Enable clean fast optical glass & deterministic export viewport (no double transmission pass)
  engine.setExportRenderMode(true);
  engine.setExportViewport(width, height);
  engine.resetDirectorSimulation();

  try {
    // 1. Encode EVERY single frame offline at exact deterministic timestamp t = i / fps
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encodeError) throw encodeError;

      const tSec = Math.min(TOTAL_AD_DURATION_SEC, i / fps);
      const dt = 1 / fps;
      const frameState = evaluateCinematicFrame(tSec);

      engine.applyDirectorFrame(frameState, dt);
      drawCompositedFrame(eCtx, width, height, engine, tSec, subtitleMode);

      const videoFrame = new VideoFrame(exportCanvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });

      const keyFrame = i === 0 || i % (fps * 2) === 0;
      videoEncoder.encode(videoFrame, { keyFrame });
      videoFrame.close();

      // Throttle queue gently so GPU memory stays flat on mobile devices
      while (videoEncoder.encodeQueueSize > 6) {
        if (signal.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (encodeError) throw encodeError;
        await nextYield();
      }

      // Update live preview every 2 frames so user sees silky progress without slowing export
      if (onPreviewFrame && (i % 2 === 0 || i === totalFrames - 1)) {
        onPreviewFrame(exportCanvas);
      }

      if (i % 2 === 0 || i === totalFrames - 1) {
        onProgress({
          frameIndex: i + 1,
          totalFrames,
          percent: Math.min(96, Math.round(((i + 1) / totalFrames) * 94)),
          sceneId: frameState.sceneId,
          phase: 'encoding',
          engineLabel: 'H.264 Frame-Exact',
        });
        await nextYield();
      }
    }

    onProgress({
      frameIndex: totalFrames,
      totalFrames,
      percent: 97,
      sceneId: 'signature',
      phase: 'muxing',
      engineLabel: 'H.264 Frame-Exact',
    });

    // 2. Encode offline-rendered stereo audio in crisp 1024-sample AAC frames
    if (audioEncoder && audioBuffer && typeof AudioData !== 'undefined') {
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
      const chunkLen = 1024;
      const totalSamples = audioBuffer.length;
      const sr = audioBuffer.sampleRate;

      for (let offset = 0; offset < totalSamples; offset += chunkLen) {
        if (signal.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        const frames = Math.min(chunkLen, totalSamples - offset);
        const planar = new Float32Array(frames * 2);
        planar.set(ch0.subarray(offset, offset + frames), 0);
        planar.set(ch1.subarray(offset, offset + frames), frames);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: sr,
          numberOfFrames: frames,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sr) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 16) {
          await nextYield();
        }
      }
      await audioEncoder.flush();
    }

    await videoEncoder.flush();
    if (encodeError) throw encodeError;

    muxer.finalize();
    const buffer = target.buffer;
    const blob = new Blob([buffer], { type: 'video/mp4' });
    if (blob.size < 20_000) {
      throw new Error('Generated MP4 file appears empty or incomplete.');
    }

    return {
      blob,
      mimeType: 'video/mp4',
      extension: 'mp4',
      formatLabel: audioBuffer ? 'MP4 (H.264 + AAC)' : 'MP4 (H.264)',
      width,
      height,
      fps,
      frameCount: totalFrames,
    };
  } finally {
    engine.setExportRenderMode(false);
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // ignore
    }
  }
}

async function runFallbackMediaRecorderExport(opts: {
  engine: CinematicEngineAdapter;
  width: number;
  height: number;
  fps: ExportFps;
  bitrate: number;
  includeMusic: boolean;
  subtitleMode: SubtitleMode;
  signal: AbortSignal;
  onProgress: (info: ExportProgressInfo) => void;
  onPreviewFrame?: (canvas: HTMLCanvasElement) => void;
}): Promise<ExportResult> {
  const {
    engine,
    width,
    height,
    fps,
    bitrate,
    subtitleMode,
    signal,
    onProgress,
    onPreviewFrame,
  } = opts;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support video encoding.');
  }

  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' as const, label: 'MP4 (H.264)' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' as const, label: 'WebM (VP9)' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' as const, label: 'WebM (VP8)' },
    { mimeType: 'video/webm', extension: 'webm' as const, label: 'WebM' },
  ];
  let chosen = candidates[candidates.length - 1];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        chosen = c;
        break;
      }
    } catch {
      // continue
    }
  }

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const eCtx = exportCanvas.getContext('2d', { alpha: false });
  if (!eCtx) throw new Error('Failed to initialize 2D export canvas.');

  engine.setExportRenderMode(true);
  engine.setExportViewport(width, height);
  engine.resetDirectorSimulation();

  // Manual frame-request stream prevents wall-clock skipping when a frame renders slowly
  const stream = exportCanvas.captureStream(0);
  const videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: chosen.mimeType,
      videoBitsPerSecond: bitrate,
    });
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('MediaRecorder encountered an encoding error.'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: chosen.mimeType }));
  });

  const totalFrames = Math.ceil(TOTAL_AD_DURATION_SEC * fps);
  const frameIntervalMs = 1000 / fps;
  recorder.start(250);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const frameStart = performance.now();
      const tSec = Math.min(TOTAL_AD_DURATION_SEC, i / fps);
      const state = evaluateCinematicFrame(tSec);

      engine.applyDirectorFrame(state, 1 / fps);
      drawCompositedFrame(eCtx, width, height, engine, tSec, subtitleMode);
      videoTrack.requestFrame?.();

      if (onPreviewFrame && i % 2 === 0) onPreviewFrame(exportCanvas);
      onProgress({
        frameIndex: i + 1,
        totalFrames,
        percent: Math.min(98, Math.round(((i + 1) / totalFrames) * 97)),
        sceneId: state.sceneId,
        phase: 'encoding',
        engineLabel: chosen.label,
      });

      const spent = performance.now() - frameStart;
      const wait = Math.max(0, frameIntervalMs - spent);
      if (wait > 0) {
        await new Promise((r) => window.setTimeout(r, wait));
      } else {
        await nextYield();
      }
    }

    if (recorder.state !== 'inactive') recorder.stop();
    const blob = await stopped;
    if (blob.size < 20_000) {
      throw new Error('Generated video file appears empty or incomplete.');
    }

    return {
      blob,
      mimeType: chosen.mimeType,
      extension: chosen.extension,
      formatLabel: chosen.label,
      width,
      height,
      fps,
      frameCount: totalFrames,
    };
  } finally {
    engine.setExportRenderMode(false);
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    stream.getTracks().forEach((tr) => tr.stop());
  }
}
