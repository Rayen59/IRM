import {Mic, Square, Trash2, Upload, Video} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {uploadMediaFile} from '../lib/api';
import {SafeAudioPlayer, SafeVideoPlayer} from './MediaPlayers';

interface MediaRecorderWidgetProps {
  mode: 'audio' | 'video';
  label: string;
  currentUrl: string | null;
  onChangeUrl: (url: string | null) => void;
}

function encodeWavFromFloat32(samples: Float32Array, sampleRate: number): Blob {
  // Downsample to 22050 Hz if higher to keep voice messages crisp & compact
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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); // 16-bit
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

async function waitForBrightCameraFrame(video: HTMLVideoElement): Promise<void> {
  if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      video.addEventListener('loadeddata', done, {once: true});
      setTimeout(done, 1200);
    });
  }

  // Wait for camera auto-exposure to settle so first recorded frame isn't dark
  const probe = document.createElement('canvas');
  probe.width = 32;
  probe.height = 24;
  const ctx = probe.getContext('2d');
  const start = Date.now();

  while (Date.now() - start < 750) {
    await new Promise((r) => setTimeout(r, 120));
    if (ctx && video.videoWidth > 0) {
      try {
        ctx.drawImage(video, 0, 0, 32, 24);
        const data = ctx.getImageData(0, 0, 32, 24).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        const avgLum = sum / (32 * 24);
        if (avgLum >= 28 && Date.now() - start >= 280) {
          break;
        }
      } catch {
        break;
      }
    }
  }
}

export function MediaRecorderWidget({
  mode,
  label,
  currentUrl,
  onChangeUrl,
}: MediaRecorderWidgetProps) {
  const [recording, setRecording] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);

  // Web Audio WAV capture refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const usingWavRef = useRef(false);

  const cleanupTracksAndTimers = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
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
  };

  useEffect(() => {
    return () => {
      cleanupTracksAndTimers();
    };
  }, []);

  // Ensure live video preview attaches immediately once the <video> element renders
  useEffect(() => {
    if ((recording || preparing) && mode === 'video' && liveVideoRef.current && streamRef.current) {
      if (liveVideoRef.current.srcObject !== streamRef.current) {
        liveVideoRef.current.srcObject = streamRef.current;
        liveVideoRef.current.play().catch(() => {});
      }
    }
  }, [recording, preparing, mode]);

  const uploadRecordedBlob = async (blob: Blob, ext: string, mimeType: string) => {
    if (blob.size < 100) {
      setError('Enregistrement vide. Vérifiez votre microphone ou caméra et réessayez.');
      return;
    }
    const file = new File([blob], `enregistrement-${mode}-${Date.now()}.${ext}`, {
      type: mimeType,
    });
    setUploading(true);
    try {
      const uploaded = await uploadMediaFile(file);
      onChangeUrl(uploaded.url);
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

    try {
      const constraints: MediaStreamConstraints =
        mode === 'video'
          ? {
              video: {width: {ideal: 1280}, height: {ideal: 720}, facingMode: 'user'},
              audio: {echoCancellation: true, noiseSuppression: true},
            }
          : {audio: {echoCancellation: true, noiseSuppression: true}};

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      if (mode === 'audio') {
        // Prefer universal PCM WAV capture so doctor voice messages play on every browser & device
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
            // Connect through zero-gain node so ScriptProcessor runs without echo feedback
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

      if (mode === 'video') {
        setPreparing(true);
        // Let React mount liveVideoRef & wait for auto-exposure brightness to stabilize
        await new Promise((r) => setTimeout(r, 60));
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          await liveVideoRef.current.play().catch(() => {});
          await waitForBrightCameraFrame(liveVideoRef.current);
        }
        setPreparing(false);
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
        ? new MediaRecorder(stream, {mimeType: preferredMime})
        : new MediaRecorder(stream);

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
        const ext = extensionFromMime(
          actualMime,
          mode === 'video' ? 'webm' : 'webm',
        );
        const blob = new Blob(chunksRef.current, {type: actualMime});
        cleanupTracksAndTimers();
        await uploadRecordedBlob(blob, ext, actualMime);
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setPreparing(false);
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
      await uploadRecordedBlob(wavBlob, 'wav', 'audio/wav');
      return;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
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
              disabled={uploading || preparing}
              className="px-3 py-1.5 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {mode === 'video' ? <Video className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {preparing ? 'Mise au point...' : 'Enregistrer'}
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

      {(recording || preparing) && mode === 'video' && (
        <div className="relative rounded-lg overflow-hidden bg-slate-900">
          <video
            ref={liveVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full max-h-52 object-cover"
          />
          {preparing && (
            <div className="absolute bottom-2 left-2 bg-slate-900/80 text-white text-[11px] font-semibold px-2.5 py-1 rounded-md">
              Réglage luminosité caméra...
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

      {currentUrl && !recording && !preparing && (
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
