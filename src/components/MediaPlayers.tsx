import {Download, Pause, Play, Sun, Volume2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

interface SafeAudioPlayerProps {
  src: string;
  label?: string;
  className?: string;
}

export function SafeAudioPlayer({src, label, className = ''}: SafeAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setError('');
  }, [src]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setError('');
    try {
      if (audio.paused) {
        await audio.play();
        setPlaying(true);
      } else {
        audio.pause();
        setPlaying(false);
      }
    } catch {
      setError('Lecture impossible sur ce navigateur. Utilisez le téléchargement.');
    }
  };

  const formatTime = (t: number) => {
    if (!Number.isFinite(t) || t < 0) return '00:00';
    const m = Math.floor(t / 60)
      .toString()
      .padStart(2, '0');
    const s = Math.floor(t % 60)
      .toString()
      .padStart(2, '0');
    return `${m}:${s}`;
  };

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className={`bg-white border border-slate-200 rounded-xl p-3 space-y-2 ${className}`}
    >
      {label && (
        <p className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5 text-[#0B57D0]" />
          {label}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="w-9 h-9 rounded-full bg-[#0B57D0] hover:bg-[#0842A0] text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          title={playing ? 'Mettre en pause' : 'Écouter le vocal'}
        >
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div
            onClick={(e) => {
              const audio = audioRef.current;
              if (!audio || !duration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              audio.currentTime = ratio * duration;
              setCurrentTime(audio.currentTime);
            }}
            className="h-2 bg-slate-200 rounded-full overflow-hidden cursor-pointer"
          >
            <div
              className="h-full bg-[#0B57D0] transition-all duration-100"
              style={{width: `${progress}%`}}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-500">
            <span>{formatTime(currentTime)}</span>
            <span>{duration > 0 ? formatTime(duration) : 'Audio prêt'}</span>
          </div>
        </div>

        <a
          href={src}
          download="message-vocal.wav"
          className="p-2 text-slate-500 hover:text-[#0B57D0] hover:bg-blue-50 rounded-lg transition-colors shrink-0"
          title="Télécharger le vocal"
        >
          <Download className="w-4 h-4" />
        </a>
      </div>

      <audio
        ref={audioRef}
        src={src}
        preload="auto"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onDurationChange={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setPlaying(false);
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onError={() =>
          setError('Format audio non supporté directement. Téléchargez le fichier pour l’écouter.')
        }
        className="hidden"
      />

      {error && <p className="text-[11px] text-red-600 font-medium">{error}</p>}
    </div>
  );
}

/** Blue & White MK Channel Badge Overlay */
export function MkChannelBadge() {
  return (
    <div
      className="pointer-events-none select-none inline-flex items-center gap-1 bg-[#0B57D0] text-white px-2.5 py-1 rounded-lg shadow-md border-2 border-white"
      aria-label="Logo MK"
    >
      <span className="font-display font-extrabold text-xs tracking-wider leading-none">
        MK
      </span>
    </div>
  );
}

interface SafeVideoPlayerProps {
  src: string;
  className?: string;
}

export function SafeVideoPlayer({src, className = 'w-full max-w-lg'}: SafeVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const [brightBoost, setBrightBoost] = useState(false);
  const hasPrimedFrameRef = useRef(false);

  // If the video was already recorded with MK baked into the pixels, skip duplicate overlay
  const hasBakedMkLogo =
    src.includes('mk-video-') || src.includes('#mk-baked');

  useEffect(() => {
    setReady(false);
    hasPrimedFrameRef.current = false;
    const timer = window.setTimeout(() => {
      setReady(true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [src]);

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    setReady(true);
    if (!vid) return;
    if (!hasPrimedFrameRef.current && vid.paused) {
      hasPrimedFrameRef.current = true;
      try {
        if (!Number.isFinite(vid.duration) || vid.duration > 0.3) {
          vid.currentTime = 0.08;
        }
      } catch {
        // Ignore seek errors on streaming sources
      }
    }
  };

  return (
    <div
      className={`rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-sm ${className}`}
    >
      <div className="relative bg-slate-100 aspect-video flex items-center justify-center overflow-hidden">
        {!ready && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100 text-xs font-semibold text-slate-600 pointer-events-none">
            Chargement de la vidéo...
          </div>
        )}

        {/* Automatic MK Blue & White Channel Logo at top-left */}
        {!hasBakedMkLogo && (
          <div className="absolute top-3 left-3 z-20">
            <MkChannelBadge />
          </div>
        )}

        <video
          ref={videoRef}
          src={src}
          controls
          playsInline
          preload="auto"
          onLoadedMetadata={handleLoadedMetadata}
          onLoadedData={() => setReady(true)}
          onCanPlay={() => setReady(true)}
          onPlaying={() => setReady(true)}
          style={{
            filter: brightBoost
              ? 'brightness(1.22) contrast(1.06)'
              : 'brightness(1.04)',
          }}
          className="w-full h-full object-contain bg-slate-950 block"
        />
      </div>

      <div className="flex items-center justify-between px-3.5 py-2 bg-white border-t border-slate-200">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-[#0B57D0] text-white font-display font-extrabold text-[10px] tracking-wider">
            MK
          </span>
          <span className="text-[11px] font-semibold text-slate-600">
            Vidéo médicale HD
          </span>
        </div>
        <button
          type="button"
          onClick={() => setBrightBoost((b) => !b)}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
            brightBoost
              ? 'bg-amber-100 text-amber-900 border border-amber-300'
              : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Sun className="w-3 h-3" />
          {brightBoost ? 'Luminosité + activée' : 'Éclaircir image'}
        </button>
      </div>
    </div>
  );
}
