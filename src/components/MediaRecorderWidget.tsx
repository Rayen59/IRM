import {Mic, Square, Trash2, Upload, Video} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {uploadMediaFile} from '../lib/api';
import {MkChannelBadge, SafeAudioPlayer, SafeVideoPlayer} from './MediaPlayers';

interface MediaRecorderWidgetProps {
  mode: 'audio' | 'video';
  label: string;
  currentUrl: string | null;
  onChangeUrl: (url: string | null) => void;
}

function encodeWavFromFloat32(samples: Float32Array, sampleRate: number): Blob {
  const targetRate = sampleRate > 24000 ? 22050 : sampleRate;
  let outputSamples = samples;
  if (targetRate !== sampleRate) {
    const ratio = sampleRate / targetRate;
    const newLen = Math.max(1, Math.floor(samples.length / ratio));
    const resampled = new Float32Array(newLen);
    for (let i = 0; i < newLen; i++) {
      const idx = Math.min(samples.length - 1, Math.floor(i * ratio));
      resampled[i] = samples[idx];
    }
    outputSamples = resampled;
  }

  const numSamples = outputSamples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, outputSamples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], {type: 'audio/wav'});
}

function pickSupportedMimeType(candidates: string[]): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function extensionFromMime(mimeType: string, fallback: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('webm')) return 'webm';
  return fallback;
}

/** Draw the crisp blue-and-white MK channel logo in the top-left of a canvas */
function drawMkWatermark(ctx: CanvasRenderingContext2D, width: number) {
  const pad = Math.max(12, Math.round(width * 0.02));
  const boxW = Math.max(44, Math.round(width * 0.07));
  const boxH = Math.max(24, Math.round(boxW * 0.56));
  const radius = Math.max(5, Math.round(boxH * 0.24));

  ctx.save();
  // Rounded blue box with white border
  ctx.beginPath();
  ctx.roundRect(pad, pad, boxW, boxH, radius);
  ctx.fillStyle = '#0B57D0';
  ctx.fill();
  ctx.lineWidth = Math.max(2, Math.round(boxH * 0.09));
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // White bold "MK" letters
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${Math.round(boxH * 0.54)}px "Plus Jakarta Sans", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MK', pad + boxW / 2, pad + boxH / 2 + 1);
  ctx.restore();
}

async function getCameraAudioStream(): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    {
      video: {facingMode: 'user', width: {ideal: 1280}, height: {ideal: 720}},
      audio: {echoCancellation: true, noiseSuppression: true},
    },
    {video: true, audio: true},
    {video: true},
  ];
  let lastErr: unknown = null;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Camera unavailable');
}

export function MediaRecorderWidget({
  mode,
  label,
  currentUrl,
  onChangeUrl,
}: MediaRecorderWidgetProps) {
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [videoLiveReady, setVideoLiveReady] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasLoopRef = useRef<number | null>(null);
  const compositeStreamRef = useRef<MediaStream | null>(null);
  const bakedLogoRef = useRef(false);

  // Web Audio WAV capture refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const usingWavRef = useRef(false);

  const cleanupTracksAndTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (canvasLoopRef.current) {
      clearInterval(canvasLoopRef.current);
      canvasLoopRef.current = null;
    }
    if (compositeStreamRef.current) {
      compositeStreamRef.current.getTracks().forEach((t) => t.stop());
      compositeStreamRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceNodeRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setVideoLiveReady(false);
  }, []);

  useEffect(() => {
    return () => {
      cleanupTracksAndTimers();
    };
  }, [cleanupTracksAndTimers]);

  // Attach MediaStream cleanly whenever liveVideoRef mounts while recording
  const attachVideoRef = useCallback((el: HTMLVideoElement | null) => {
    liveVideoRef.current = el;
    if (el && streamRef.current) {
      el.muted = true;
      el.defaultMuted = true;
      el.playsInline = true;
      el.autoplay = true;
      if (el.srcObject !== streamRef.current) {
        el.srcObject = streamRef.current;
      }
      el.play().catch(() => {});
    }
  }, []);

  const uploadRecordedBlob = async (
    blob: Blob,
    ext: string,
    mimeType: string,
    isMkBaked: boolean,
  ) => {
    if (blob.size < 100) {
      setError('Enregistrement vide. Vérifiez votre microphone ou caméra et réessayez.');
      return;
    }
    const prefix = mode === 'video' && isMkBaked ? 'mk-video' : `enregistrement-${mode}`;
    const file = new File([blob], `${prefix}-${Date.now()}.${ext}`, {
      type: mimeType,
    });
    setUploading(true);
    try {
      const uploaded = await uploadMediaFile(file);
      const finalUrl =
        mode === 'video' && isMkBaked && uploaded.url.startsWith('data:')
          ? `${uploaded.url}#mk-baked`
          : uploaded.url;
      onChangeUrl(finalUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de téléverser l’enregistrement.',
      );
    } finally {
      setUploading(false);
    }
  };

  const startRecording = async () => {
    setError('');
    usingWavRef.current = false;
    bakedLogoRef.current = false;

    try {
      const stream =
        mode === 'video'
          ? await getCameraAudioStream()
          : await navigator.mediaDevices.getUserMedia({
              audio: {echoCancellation: true, noiseSuppression: true},
            });
      streamRef.current = stream;

      if (mode === 'audio') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext?: typeof AudioContext})
            .webkitAudioContext;
        if (AudioCtx) {
          try {
            const ctx = new AudioCtx();
            if (ctx.state === 'suspended') {
              await ctx.resume();
            }
            const source = ctx.createMediaStreamSource(stream);
            const processor = ctx.createScriptProcessor(4096, 1, 1);
            pcmChunksRef.current = [];
            processor.onaudioprocess = (e) => {
              const input = e.inputBuffer.getChannelData(0);
              pcmChunksRef.current.push(new Float32Array(input));
            };
            source.connect(processor);
            const silentGain = ctx.createGain();
            silentGain.gain.value = 0;
            processor.connect(silentGain);
            silentGain.connect(ctx.destination);

            audioCtxRef.current = ctx;
            sourceNodeRef.current = source;
            processorRef.current = processor;
            usingWavRef.current = true;

            setSeconds(0);
            setRecording(true);
            timerRef.current = window.setInterval(() => {
              setSeconds((s) => s + 1);
            }, 1000);
            return;
          } catch {
            // Fall through to MediaRecorder fallback
          }
        }
      }

      // Mount the live video preview immediately so the user sees camera frames right away
      setSeconds(0);
      setVideoLiveReady(false);
      setRecording(true);

      if (mode === 'video') {
        // Wait for live <video> element to attach and decode real camera frames
        await new Promise<void>((resolve) => {
          let tries = 0;
          const check = () => {
            tries += 1;
            const vid = liveVideoRef.current;
            if (vid && vid.srcObject !== stream) {
              vid.muted = true;
              vid.defaultMuted = true;
              vid.playsInline = true;
              vid.autoplay = true;
              vid.srcObject = stream;
              vid.play().catch(() => {});
            }
            if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
              setVideoLiveReady(true);
              resolve();
              return;
            }
            if (tries >= 25) {
              resolve();
              return;
            }
            setTimeout(check, 80);
          };
          check();
        });
        // Brief pause for camera auto-exposure brightness to settle
        await new Promise((r) => setTimeout(r, 260));
      }

      // Build recording stream: if video frames are live & captureStream is supported,
      // composite the live camera + blue-and-white MK logo directly into the recorded video!
      let recordStream: MediaStream = stream;
      const vid = liveVideoRef.current;
      if (
        mode === 'video' &&
        vid &&
        vid.videoWidth > 0 &&
        vid.videoHeight > 0 &&
        typeof HTMLCanvasElement !== 'undefined' &&
        typeof HTMLCanvasElement.prototype.captureStream === 'function'
      ) {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 960 / Math.max(vid.videoWidth, vid.videoHeight));
        canvas.width = Math.max(320, Math.round(vid.videoWidth * scale));
        canvas.height = Math.max(240, Math.round(vid.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const drawFrame = () => {
            if (vid.readyState >= 2 && vid.videoWidth > 0) {
              ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
              drawMkWatermark(ctx, canvas.width);
            }
          };
          drawFrame();
          canvasLoopRef.current = window.setInterval(drawFrame, 33);
          const canvasStream = canvas.captureStream(30);
          const merged = new MediaStream([
            ...canvasStream.getVideoTracks(),
            ...stream.getAudioTracks(),
          ]);
          compositeStreamRef.current = merged;
          recordStream = merged;
          bakedLogoRef.current = true;
        }
      }

      const preferredMime =
        mode === 'video'
          ? pickSupportedMimeType([
              'video/webm;codecs=vp8,opus',
              'video/webm;codecs=vp9,opus',
              'video/webm',
              'video/mp4',
            ])
          : pickSupportedMimeType([
              'audio/webm;codecs=opus',
              'audio/webm',
              'audio/mp4',
              'audio/ogg;codecs=opus',
            ]);

      const recorder = preferredMime
        ? new MediaRecorder(recordStream, {mimeType: preferredMime})
        : new MediaRecorder(recordStream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const actualMime =
          recorder.mimeType ||
          chunksRef.current[0]?.type ||
          preferredMime ||
          (mode === 'video' ? 'video/webm' : 'audio/webm');
        const ext = extensionFromMime(actualMime, 'webm');
        const blob = new Blob(chunksRef.current, {type: actualMime});
        const isBaked = bakedLogoRef.current;
        cleanupTracksAndTimers();
        await uploadRecordedBlob(blob, ext, actualMime, isBaked);
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setRecording(false);
      cleanupTracksAndTimers();
      setError(
        mode === 'video'
          ? 'Caméra ou microphone indisponible. Vous pouvez importer un fichier vidéo ci-dessous.'
          : 'Microphone indisponible. Vous pouvez importer un fichier audio ci-dessous.',
      );
    }
  };

  const stopRecording = async () => {
    if (!recording) return;
    setRecording(false);

    if (usingWavRef.current && audioCtxRef.current) {
      const sampleRate = audioCtxRef.current.sampleRate || 44100;
      const chunks = pcmChunksRef.current;
      const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLength);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      cleanupTracksAndTimers();
      const wavBlob = encodeWavFromFloat32(merged, sampleRate);
      await uploadRecordedBlob(wavBlob, 'wav', 'audio/wav', false);
      return;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupTracksAndTimers();
    }
  };

  const handleFileUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError('');
    setUploading(true);
    try {
      const uploaded = await uploadMediaFile(fileList[0]);
      onChangeUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’envoi du fichier.');
    } finally {
      setUploading(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
          {mode === 'video' ? (
            <Video className="w-4 h-4 text-[#0B57D0]" />
          ) : (
            <Mic className="w-4 h-4 text-[#0B57D0]" />
          )}
          {label}
        </span>

        <div className="flex items-center gap-2">
          {!recording ? (
            <button
              type="button"
              onClick={startRecording}
              disabled={uploading}
              className="px-3 py-1.5 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {mode === 'video' ? <Video className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              Enregistrer
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              Arrêter ({formatTimer(seconds)})
            </button>
          )}

          <label className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Importer
            <input
              type="file"
              accept={mode === 'video' ? 'video/*' : 'audio/*'}
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files)}
            />
          </label>
        </div>
      </div>

      {recording && mode === 'audio' && (
        <div className="flex items-center gap-2.5 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs font-semibold text-red-700">
          <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
          Enregistrement vocal en cours... ({formatTimer(seconds)})
        </div>
      )}

      {recording && mode === 'video' && (
        <div className="relative rounded-xl overflow-hidden bg-slate-200 border border-slate-300 aspect-video">
          <video
            ref={attachVideoRef}
            autoPlay
            muted
            playsInline
            onLoadedData={() => setVideoLiveReady(true)}
            onPlaying={() => setVideoLiveReady(true)}
            className="w-full h-full object-cover block"
          />

          {/* Live Blue & White MK Logo in Top-Left */}
          <div className="absolute top-3 left-3 z-20">
            <MkChannelBadge />
          </div>

          <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 bg-red-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-full shadow">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            REC {formatTimer(seconds)}
          </div>

          {!videoLiveReady && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/90 text-xs font-semibold text-slate-700">
              Activation de la caméra en cours...
            </div>
          )}
        </div>
      )}

      {uploading && (
        <p className="text-xs text-[#0B57D0] font-medium">
          Envoi du fichier en cours...
        </p>
      )}

      {error && <p className="text-xs text-red-600 font-medium">{error}</p>}

      {currentUrl && !recording && (
        <div className="flex flex-col gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
          {mode === 'video' ? (
            <SafeVideoPlayer src={currentUrl} className="w-full" />
          ) : (
            <SafeAudioPlayer src={currentUrl} />
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onChangeUrl(null)}
              className="text-xs text-red-600 hover:text-red-700 font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Retirer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
