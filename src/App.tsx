import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Menu,
  Pause,
  Play,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { analyzeAudioLoudness, LufsAnalysisResult } from './lib/lufsAnalyzer';
import { UnicornFrame } from './components/UnicornFrame';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatDb(val: number, forceSign = false): string {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 0.05 ? 0 : val;
  const sign = forceSign && rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}`;
}

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LufsAnalysisResult | null>(null);

  const [selectedPlatformId, setSelectedPlatformId] = useState<string>('spotify');
  const [previewNormalized, setPreviewNormalized] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceConnectedRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioCtxRef.current?.close().catch(() => {});
    };
  }, [audioUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuOpen) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const activePlatform = useMemo(() => {
    if (!result) return null;
    return result.platforms.find((p) => p.id === selectedPlatformId) ?? result.platforms[0];
  }, [result, selectedPlatformId]);

  // Apply live loudness normalization gain preview cleanly via Web Audio API
  useEffect(() => {
    const g = gainNodeRef.current;
    const ctx = audioCtxRef.current;
    if (!g || !ctx) return;
    const targetDb = previewNormalized && activePlatform ? activePlatform.gainDb : 0;
    const linear = Math.pow(10, targetDb / 20);
    g.gain.setTargetAtTime(Math.min(2.5, Math.max(0.05, linear)), ctx.currentTime, 0.03);
  }, [previewNormalized, activePlatform]);

  const ensureAudioGraph = () => {
    const el = audioRef.current;
    if (!el || sourceConnectedRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaElementSource(el);
      const gain = ctx.createGain();
      const targetDb = previewNormalized && activePlatform ? activePlatform.gainDb : 0;
      gain.gain.value = Math.pow(10, targetDb / 20);
      src.connect(gain);
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      sourceConnectedRef.current = true;
    } catch {
      // Fallback: regular HTMLAudioElement playback without live gain preview
    }
  };

  const handleFile = async (selectedFile: File) => {
    setError(null);
    setResult(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setPreviewNormalized(false);
    setSelectedPlatformId('spotify');

    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const nextUrl = URL.createObjectURL(selectedFile);
    setFile(selectedFile);
    setAudioUrl(nextUrl);
    setAnalyzing(true);

    try {
      const analysis = await analyzeAudioLoudness(selectedFile);
      setResult(analysis);
      setDuration(analysis.durationSec);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `Could not decode audio: ${err.message}`
          : 'Could not decode this audio file. Try MP3, WAV, M4A, or FLAC.'
      );
      setFile(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) void handleFile(dropped);
  };

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    ensureAudioGraph();
    if (audioCtxRef.current?.state === 'suspended') {
      await audioCtxRef.current.resume().catch(() => {});
    }
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const next = Math.max(0, Math.min(1, ratio)) * duration;
    el.currentTime = next;
    setCurrentTime(next);
  };

  const currentBarIdx = useMemo(() => {
    if (!result || !duration) return 0;
    return Math.min(
      result.peaks.length - 1,
      Math.max(0, Math.floor((currentTime / duration) * result.peaks.length))
    );
  }, [result, currentTime, duration]);

  const liveMomentary = result ? result.momentaryCurve[currentBarIdx] ?? result.integratedLufs : -70;

  const handleCopy = () => {
    if (!result || !activePlatform) return;
    const text = `${result.fileName} — ${formatDb(result.integratedLufs)} LUFS | True Peak: ${formatDb(
      result.truePeakDbtp
    )} dBTP | LRA: ${result.loudnessRange.toFixed(1)} LU | Spotify: ${formatDb(
      result.platforms[0].gainDb,
      true
    )} dB`;
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  const showMasterTip =
    result && (result.truePeakDbtp > -0.2 || result.integratedLufs > -7.2);

  return (
    <div className="relative h-[100dvh] w-full flex flex-col overflow-hidden bg-black text-white">
      {/* Untouched Sibling Corner Header: top:16px left:24px (40x40) & top:16px right:24px (40x40) */}
      <a
        href="https://www.devee-music.com/"
        className="absolute top-4 left-6 z-30 w-10 h-10 flex items-center justify-center opacity-90 hover:opacity-100 transition-opacity"
        aria-label="deVee Music Home"
      >
        <img
          src="/devee-sign-sm.webp"
          alt="deVee"
          width={40}
          height={40}
          decoding="async"
          className="h-10 w-auto object-contain"
        />
      </a>

      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        aria-label="Toggle menu"
        className="absolute top-4 right-6 z-50 w-10 h-10 flex items-center justify-center rounded text-white/80 hover:text-white transition-colors cursor-pointer"
      >
        {menuOpen ? <X className="w-7 h-7" /> : <Menu className="w-6 h-6" />}
      </button>

      {menuOpen && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-40"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        className={`fixed top-0 right-0 h-full w-80 bg-black border-l border-white/10 z-50 transform transition-transform duration-300 ease-in-out flex flex-col items-center justify-start space-y-8 pt-24 ${
          menuOpen ? 'translate-x-0 visible' : 'translate-x-full invisible pointer-events-none'
        }`}
      >
        <a
          href="https://www.devee-music.com/"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMenuOpen(false)}
          className="text-2xl font-bold tracking-wider text-white hover:text-[#14b8a6] transition-colors"
        >
          Home
        </a>
        <span className="text-2xl font-bold text-white/30 tracking-wider cursor-default">
          Info
        </span>
      </aside>

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />

      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="auto"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || duration)}
        />
      )}

      {/* LUFS METER — TURQUOISE UNICORN WORKSPACE */}
      <section
        aria-label="LUFS Meter Loudness & True Peak Studio"
        className="h-[100dvh] w-full flex flex-col pt-[72px] px-3 pb-3 sm:px-5 sm:pb-5 bg-black"
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDragging(false);
            }
          }}
          onDrop={onDrop}
          className="relative flex-1 w-full rounded-[6px] bg-[#040407] overflow-hidden flex flex-col"
        >
          <UnicornFrame mode={result ? 'editor' : 'hero'} isDraggingFile={isDragging} />

          {/* STATE 1: UPLOAD HERO */}
          {!analyzing && !result && (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center px-5 sm:px-10">
              <img
                src="/lufs-meter-logo-v2.png"
                alt="LUFS Meter"
                width={48}
                height={48}
                decoding="async"
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-full object-cover mb-4 select-none"
              />

              <h1 className="text-[32px] sm:text-[50px] md:text-[56px] font-medium tracking-[-0.035em] leading-[1.06] text-white">
                LUFS{' '}
                <span className="font-editorial font-normal text-[38px] sm:text-[56px] md:text-[64px] tracking-normal text-teal-50">
                  Meter
                </span>
              </h1>

              <p className="mt-2.5 text-[12px] sm:text-[14px] text-white/45 max-w-[290px] sm:max-w-[390px] leading-snug">
                Loudness, True Peak &amp; streaming penalty.
              </p>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="group mt-6 px-6 py-2.5 rounded-[5px] bg-gradient-to-b from-[#5eead4] to-[#14b8a6] hover:from-[#99f6e4] hover:to-[#2dd4bf] border border-teal-100/45 text-black text-[13px] font-semibold tracking-[-0.01em] shadow-[inset_0_1px_0_rgba(255,255,255,0.48),0_2px_0_rgba(0,0,0,0.55),0_10px_22px_rgba(0,0,0,0.55)] hover:-translate-y-[1px] active:translate-y-[1px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-all duration-150 cursor-pointer flex items-center gap-2"
              >
                <Upload className="w-4 h-4 stroke-[2.2] transition-transform duration-150 group-hover:-translate-y-[1px]" />
                Upload audio
              </button>

              <p className="mt-3.5 font-mono text-[9.5px] sm:text-[10px] tracking-[0.12em] uppercase text-white/30">
                {isDragging ? 'Drop audio to analyze' : 'MP3 · WAV · M4A · FLAC'}
              </p>

              {error && (
                <div className="mt-4 px-3 py-1.5 rounded-[4px] bg-red-500/10 border border-red-500/30 text-[11px] text-red-300">
                  {error}
                </div>
              )}
            </div>
          )}

          {/* STATE 2: ANALYZING */}
          {analyzing && (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center px-6">
              <Loader2 className="w-7 h-7 text-teal-400 animate-spin mb-4" />
              <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-teal-200">
                Measuring ITU-R BS.1770 Loudness…
              </div>
              {file && (
                <p className="mt-2 font-mono text-[10px] text-white/40 truncate max-w-xs">
                  {file.name}
                </p>
              )}
            </div>
          )}

          {/* STATE 3: ACTIVE LOUDNESS WORKSPACE */}
          {!analyzing && result && activePlatform && (
            <div className="relative z-10 flex-1 flex flex-col justify-between overflow-y-auto px-4 sm:px-7 py-5 sm:py-6 gap-4 max-w-[920px] w-full mx-auto">
              {/* Top track bar */}
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/lufs-meter-logo-v2.png"
                    alt=""
                    width={24}
                    height={24}
                    className="w-6 h-6 rounded-full shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-[12.5px] sm:text-[13px] font-medium text-white truncate">
                      {result.fileName}
                    </div>
                    <div className="font-mono text-[9.5px] text-white/38 uppercase tracking-[0.08em]">
                      {(result.sampleRate / 1000).toFixed(1)} kHz · {result.channels === 1 ? 'Mono' : `${result.channels}ch`} · {formatTime(result.durationSec)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-2.5 py-1.5 rounded-[4px] border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-[11px] font-mono text-white/75 flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-teal-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-[4px] border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-[11px] font-mono text-white/75 flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">New</span>
                  </button>
                </div>
              </div>

              {/* Primary Readout Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="col-span-2 sm:col-span-1 rounded-[5px] border border-teal-400/25 bg-teal-500/[0.06] px-4 py-3 flex flex-col justify-between">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-teal-300/80">
                    Integrated
                  </span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="font-mono text-[30px] sm:text-[32px] font-semibold tracking-tight text-white tabular-nums leading-none">
                      {formatDb(result.integratedLufs)}
                    </span>
                    <span className="font-mono text-[11px] text-teal-200/70">LUFS</span>
                  </div>
                </div>

                <div className={`rounded-[5px] border px-3.5 py-3 flex flex-col justify-between ${
                  result.truePeakDbtp > -0.2
                    ? 'border-red-500/35 bg-red-500/[0.07]'
                    : result.truePeakDbtp > -1.0
                    ? 'border-amber-400/30 bg-amber-500/[0.05]'
                    : 'border-white/[0.08] bg-white/[0.025]'
                }`}>
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/45 flex items-center gap-1">
                    True Peak
                    {result.truePeakDbtp > -0.2 && <AlertTriangle className="w-3 h-3 text-red-400" />}
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className={`font-mono text-[22px] sm:text-[24px] font-semibold tabular-nums leading-none ${
                      result.truePeakDbtp > -0.2 ? 'text-red-300' : result.truePeakDbtp > -1.0 ? 'text-amber-200' : 'text-white'
                    }`}>
                      {formatDb(result.truePeakDbtp)}
                    </span>
                    <span className="font-mono text-[10px] text-white/45">dBTP</span>
                  </div>
                </div>

                <div className="rounded-[5px] border border-white/[0.08] bg-white/[0.025] px-3.5 py-3 flex flex-col justify-between">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/45">
                    Short-Term Max
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="font-mono text-[22px] sm:text-[24px] font-semibold text-white tabular-nums leading-none">
                      {formatDb(result.shortTermMax)}
                    </span>
                    <span className="font-mono text-[10px] text-white/45">LUFS</span>
                  </div>
                </div>

                <div className="rounded-[5px] border border-white/[0.08] bg-white/[0.025] px-3.5 py-3 flex flex-col justify-between">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/45">
                    Range (LRA)
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="font-mono text-[22px] sm:text-[24px] font-semibold text-white tabular-nums leading-none">
                      {result.loudnessRange.toFixed(1)}
                    </span>
                    <span className="font-mono text-[10px] text-white/45">LU</span>
                  </div>
                </div>
              </div>

              {/* Interactive Waveform + Live Loudness Preview Toggle */}
              <div className="rounded-[5px] border border-white/[0.08] bg-black/50 px-3.5 sm:px-4 py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void togglePlay()}
                      className="w-8 h-8 rounded-[4px] bg-gradient-to-b from-[#5eead4] to-[#14b8a6] hover:from-[#99f6e4] hover:to-[#2dd4bf] text-black flex items-center justify-center cursor-pointer transition-colors shrink-0"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5 fill-black" /> : <Play className="w-3.5 h-3.5 fill-black ml-0.5" />}
                    </button>
                    <div className="font-mono text-[10.5px] text-white/55 tabular-nums">
                      {formatTime(currentTime)} <span className="text-white/25">/</span> {formatTime(duration)}
                      <span className="mx-2 text-white/20">·</span>
                      <span className="text-teal-300/90">{formatDb(liveMomentary)} LUFS</span>
                    </div>
                  </div>

                  {/* A/B Original vs Platform Normalized */}
                  <div className="flex items-center rounded-[4px] border border-white/10 overflow-hidden text-[10px] font-mono">
                    <button
                      type="button"
                      onClick={() => setPreviewNormalized(false)}
                      className={`px-2.5 py-1 cursor-pointer transition-colors ${
                        !previewNormalized
                          ? 'bg-white text-black font-semibold'
                          : 'bg-transparent text-white/55 hover:text-white'
                      }`}
                    >
                      Original
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewNormalized(true)}
                      className={`px-2.5 py-1 cursor-pointer transition-colors ${
                        previewNormalized
                          ? 'bg-[#14b8a6] text-black font-semibold'
                          : 'bg-transparent text-white/55 hover:text-white'
                      }`}
                    >
                      {activePlatform.name} ({formatDb(activePlatform.gainDb, true)} dB)
                    </button>
                  </div>
                </div>

                {/* Clickable 96-bar waveform */}
                <div
                  role="slider"
                  aria-label="Track playback position"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={Math.round(currentTime)}
                  tabIndex={0}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    seekToRatio((e.clientX - rect.left) / rect.width);
                  }}
                  className="h-14 sm:h-16 flex items-center gap-[2px] cursor-pointer select-none"
                >
                  {result.peaks.map((pk, idx) => {
                    const played = idx <= currentBarIdx && currentTime > 0;
                    const hot = (result.momentaryCurve[idx] ?? -70) > activePlatform.targetLufs + 1.5;
                    return (
                      <div
                        key={idx}
                        className={`flex-1 rounded-[1px] transition-colors ${
                          played
                            ? hot
                              ? 'bg-teal-300'
                              : 'bg-teal-400'
                            : hot
                            ? 'bg-white/25'
                            : 'bg-white/12'
                        }`}
                        style={{ height: `${Math.max(10, Math.round(pk * 100))}%` }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Streaming Platform Normalization Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/38">
                  <span>Platform Normalization Preview</span>
                  <span className="hidden sm:inline">Click to audition volume</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {result.platforms.map((p) => {
                    const selected = p.id === activePlatform.id;
                    const isCut = p.gainDb < -0.05;
                    const isBoost = p.gainDb > 0.05;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedPlatformId(p.id);
                          setPreviewNormalized(true);
                        }}
                        className={`rounded-[5px] border px-3 py-2.5 text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-teal-400/55 bg-teal-500/[0.11]'
                            : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-white truncate">{p.name}</span>
                          <span
                            className={`font-mono text-[11.5px] font-semibold tabular-nums shrink-0 ${
                              isCut ? 'text-amber-300' : isBoost ? 'text-teal-300' : 'text-emerald-300'
                            }`}
                          >
                            {Math.abs(p.gainDb) < 0.05 ? '0.0 dB' : `${formatDb(p.gainDb, true)} dB`}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between font-mono text-[9.5px] text-white/38">
                          <span>Target {p.targetLufs} LUFS</span>
                          {p.peakWarning ? (
                            <span className="text-red-300">Peak &gt; {p.maxTruePeak}</span>
                          ) : p.turnUpLimited ? (
                            <span className="text-amber-300/80">Boost capped</span>
                          ) : (
                            <span className="text-white/35">OK</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Subtle quiet mastering note if clipping or overly crushed */}
              {showMasterTip && (
                <div className="flex items-center justify-between gap-3 pt-1 text-[11px] text-white/45 border-t border-white/[0.06]">
                  <span>
                    {result.truePeakDbtp > -0.2
                      ? 'True peak is close to clipping — streaming encoders may distort.'
                      : 'Master is very loud — streaming platforms will turn it down significantly.'}
                  </span>
                  <a
                    href="https://wa.me/972542021618"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200 whitespace-nowrap font-medium"
                  >
                    Mastering with deVee
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
