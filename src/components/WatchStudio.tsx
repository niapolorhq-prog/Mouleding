import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Film,
  Gauge,
  Layers,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { WatchEngine } from '../scene/WatchEngine';
import { CinematicDirectorModal } from './CinematicDirectorModal';
import {
  CAMERA_PRESETS,
  CameraPresetId,
  Language,
  MECHANICAL_PARTS,
  MechanicalPartId,
  PartTelemetry,
  SPEED_PRESETS,
  SubsystemsState,
  WATCH_LAYERS,
} from '../types/watch';

const COPY = {
  ar: {
    concept: 'إبداع ميكانيكي متميز',
    calibre: 'AM-01 · تصميم عبد القادر بحري · توربيون طائر',
    play: 'تشغيل',
    pause: 'إيقاف',
    explorer: 'المستكشف',
    sim: 'المحاكاة',
    explode: 'تفكيك',
    reassemble: 'تجميع',
    wind: 'التاج',
    reset: 'إعادة ضبط',
    resetMech: 'إعادة الآلية',
    hideControls: 'إخفاء التحكم',
    showControls: 'إظهار التحكم',
    layersGuide: 'طبقات الساعة',
    crownHint: 'حرّك المؤشر لتدوير التاج والتروس والعقارب تفاعلياً',
    speedLabel: 'سرعة المحرك الميكانيكي',
    balanceLabel: 'سرعة عجلة التوازن',
    subsystemsLabel: 'المجموعات الميكانيكية',
    explodeDepth: 'نسبة التفكيك',
    orbitHint: 'اسحب للتدوير 360° · اضغط على أي ترس لاستكشافه',
    contextLost: 'تم فقدان سياق العرض ثلاثي الأبعاد مؤقتاً',
    langSwitch: 'EN',
    teeth: 'الأسنان',
    ratio: 'النسبة',
    angle: 'الزاوية',
    connected: 'متصل بـ',
    manualTurn: 'تدوير يدوي للترس',
    subGears: 'التروس والبرميل',
    subTourbillon: 'قفص التوربيون',
    subBalance: 'عجلة التوازن',
    subHands: 'العقارب والوقت',
    subRotor: 'الدوار التلقائي',
    tapHint: 'المس أي ترس أو عجلة التوربيون مباشرة',
    cinema: 'فيلم إعلاني',
  },
  en: {
    concept: 'A Distinctive Mechanical Creation',
    calibre: 'AM-01 · Designed by Abdelkader Bahri · Flying Tourbillon',
    play: 'Play',
    pause: 'Pause',
    explorer: 'Explorer',
    sim: 'Simulation',
    explode: 'Exploded View',
    reassemble: 'Reassemble',
    wind: 'Crown',
    reset: 'Reset',
    resetMech: 'Reset Movement',
    hideControls: 'Hide Controls',
    showControls: 'Show Controls',
    layersGuide: 'Layers',
    crownHint: 'Scrub to rotate the crown, meshing gears, and hands',
    speedLabel: 'Engine Speed',
    balanceLabel: 'Balance Wheel Speed',
    subsystemsLabel: 'Mechanical Subsystems',
    explodeDepth: 'Explosion Factor',
    orbitHint: 'Drag to orbit 360° · Tap any gear to inspect',
    contextLost: 'WebGL rendering context was temporarily lost',
    langSwitch: 'عربي',
    teeth: 'Teeth',
    ratio: 'Ratio',
    angle: 'Angle',
    connected: 'Connected',
    manualTurn: 'Manual Gear Rotation',
    subGears: 'Going Train',
    subTourbillon: 'Tourbillon Cage',
    subBalance: 'Balance Wheel',
    subHands: 'Time Hands',
    subRotor: 'Auto Rotor',
    tapHint: 'Tap any gear or tourbillon directly',
    cinema: 'Cinema Ad',
  },
} as const;

type OpenSubPanel = 'none' | 'sim' | 'explode' | 'wind';

export function WatchStudio() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WatchEngine | null>(null);

  const [lang, setLang] = useState<Language>('ar');
  const [isPlaying, setIsPlaying] = useState(true);
  const [explorerMode, setExplorerMode] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [balanceSpeed, setBalanceSpeed] = useState(1);
  const [subsystems, setSubsystems] = useState<SubsystemsState>({
    gears: true,
    tourbillon: true,
    balance: true,
    hands: true,
    rotor: true,
  });
  const [explode, setExplode] = useState(0);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('hero');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [subPanel, setSubPanel] = useState<OpenSubPanel>('none');
  const [showLayersList, setShowLayersList] = useState(false);
  const [selectedPart, setSelectedPart] = useState<PartTelemetry | null>(null);
  const [clockText, setClockText] = useState('--:--:--');
  const [contextLost, setContextLost] = useState(false);
  const [crownValue, setCrownValue] = useState(0);
  const [partTurnValue, setPartTurnValue] = useState(0);
  const [showCinemaModal, setShowCinemaModal] = useState(false);

  const lastCrownRef = useRef(0);
  const lastPartTurnRef = useRef(0);
  const showCinemaRef = useRef(false);

  const t = COPY[lang];

  useEffect(() => {
    showCinemaRef.current = showCinemaModal;
  }, [showCinemaModal]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const formatTime = (date: Date) => {
      const hh = String(date.getHours()).padStart(2, '0');
      const mm = String(date.getMinutes()).padStart(2, '0');
      const ss = String(date.getSeconds()).padStart(2, '0');
      return `${hh}:${mm}:${ss}`;
    };

    const engine = new WatchEngine(mount, {
      onTimeUpdate: (d) => setClockText(formatTime(d)),
      onPartSelect: (telemetry) => {
        setSelectedPart((prev) => {
          if (telemetry && prev?.id !== telemetry.id) {
            setPartTurnValue(0);
            lastPartTurnRef.current = 0;
          }
          return telemetry;
        });
      },
      onWebGLContextLost: () => setContextLost(true),
      onWebGLContextRestored: () => setContextLost(false),
    });
    engineRef.current = engine;
    setClockText(formatTime(engine.getVirtualDate()));

    const onKeyDown = (e: KeyboardEvent) => {
      if (showCinemaRef.current) return;
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((prev) => {
          const next = !prev;
          engine.setPlaying(next);
          return next;
        });
      } else if (e.key === 'Escape') {
        engine.selectPart(null);
        setSubPanel('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleTogglePlay = () => {
    const next = !isPlaying;
    setIsPlaying(next);
    engineRef.current?.setPlaying(next);
  };

  const handleToggleExplorer = () => {
    const next = !explorerMode;
    setExplorerMode(next);
    engineRef.current?.setExplorerMode(next);
    if (next) {
      setActivePreset('macro');
      setSubPanel('none');
    }
  };

  const handleSpeedChange = (value: number) => {
    setSpeed(value);
    engineRef.current?.setSpeed(value);
  };

  const handleBalanceSpeedChange = (value: number) => {
    setBalanceSpeed(value);
    engineRef.current?.setBalanceSpeed(value);
  };

  const handleToggleSubsystem = (key: keyof SubsystemsState) => {
    setSubsystems((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      engineRef.current?.setSubsystems({ [key]: next[key] });
      return next;
    });
  };

  const handleExplodeValue = (value: number) => {
    setExplode(value);
    engineRef.current?.setExplode(value);
    if (value === 0) setShowLayersList(false);
  };

  const handleToggleExplode = () => {
    if (explode > 0.05) {
      handleExplodeValue(0);
      setSubPanel('none');
      if (activePreset === 'exploded') {
        setActivePreset('hero');
        engineRef.current?.setCameraPreset('hero');
      }
    } else {
      handleExplodeValue(1);
      setSubPanel('explode');
      setActivePreset('exploded');
      engineRef.current?.setCameraPreset('exploded');
    }
  };

  const handleCameraPreset = (presetId: CameraPresetId) => {
    setActivePreset(presetId);
    engineRef.current?.setCameraPreset(presetId);
    if (presetId === 'exploded') {
      if (explode < 0.2) handleExplodeValue(1);
      setSubPanel('explode');
    }
  };

  const handleCrownScrub = (nextVal: number) => {
    const delta = nextVal - lastCrownRef.current;
    lastCrownRef.current = nextVal;
    setCrownValue(nextVal);
    engineRef.current?.scrubCrown(delta * 0.08);
  };

  const handleManualPartTurn = (nextVal: number) => {
    if (!selectedPart) return;
    const deltaDeg = nextVal - lastPartTurnRef.current;
    lastPartTurnRef.current = nextVal;
    setPartTurnValue(nextVal);
    engineRef.current?.rotatePart(selectedPart.id, (deltaDeg * Math.PI) / 180);
  };

  const handleJumpToPart = (partId: MechanicalPartId) => {
    engineRef.current?.selectPart(partId);
  };

  const handleResetMechanism = () => {
    setIsPlaying(true);
    setSpeed(1);
    setBalanceSpeed(1);
    setSubsystems({
      gears: true,
      tourbillon: true,
      balance: true,
      hands: true,
      rotor: true,
    });
    setPartTurnValue(0);
    lastPartTurnRef.current = 0;
    engineRef.current?.resetMechanism();
  };

  const handleReset = () => {
    setIsPlaying(true);
    setExplorerMode(false);
    setSpeed(1);
    setBalanceSpeed(1);
    setSubsystems({
      gears: true,
      tourbillon: true,
      balance: true,
      hands: true,
      rotor: true,
    });
    setExplode(0);
    setSubPanel('none');
    setShowLayersList(false);
    setSelectedPart(null);
    setActivePreset('hero');
    setCrownValue(0);
    setPartTurnValue(0);
    lastCrownRef.current = 0;
    lastPartTurnRef.current = 0;
    engineRef.current?.reset();
  };

  const toggleSubPanel = (panel: OpenSubPanel) => {
    setSubPanel((prev) => (prev === panel ? 'none' : panel));
  };

  const handleOpenCinema = () => {
    setSubPanel('none');
    setShowLayersList(false);
    setSelectedPart(null);
    engineRef.current?.selectPart(null);
    setShowCinemaModal(true);
  };

  const subsystemItems: { key: keyof SubsystemsState; label: string }[] = [
    { key: 'gears', label: t.subGears },
    { key: 'tourbillon', label: t.subTourbillon },
    { key: 'balance', label: t.subBalance },
    { key: 'hands', label: t.subHands },
    { key: 'rotor', label: t.subRotor },
  ];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0B0B0D] text-[#f1f3f6]">
      {/* Dedicated isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D NIAPOLOR AM-01 watch viewport"
      />

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#07080c]/95 px-6 text-center">
          <div className="max-w-sm border border-white/10 bg-[#11141c] p-6 rounded-xl">
            <p className="font-display text-xl tracking-[0.22em] text-[#dcb87e]">NIAPOLOR</p>
            <p className="mt-3 text-sm text-[#c7cdd8]">{t.contextLost}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-5 py-2.5 text-xs font-medium bg-[#dcb87e] text-[#090b10] rounded-lg hover:bg-[#ead0a0] transition-colors"
            >
              {t.reset}
            </button>
          </div>
        </div>
      )}

      {/* Minimal Top Brand & Live Clock Header */}
      <header className="pointer-events-none absolute top-0 left-0 right-0 z-10 flex items-start justify-between gap-4 px-5 py-4 sm:px-8 sm:py-6">
        <div className="pointer-events-auto">
          <h1 className="font-display text-lg sm:text-2xl font-semibold tracking-[0.24em] text-[#f5f7fa] leading-tight whitespace-nowrap">
            NIAPOLOR
          </h1>
          <p className="mt-1 text-[11px] sm:text-xs text-[#9aa3b2] tracking-wide">
            {t.calibre}
          </p>
        </div>

        <div className="pointer-events-auto flex items-center gap-3 sm:gap-5">
          <div className="text-end">
            <div className="font-mono-num text-base sm:text-xl font-medium tracking-[0.08em] text-[#f1f3f6]">
              {clockText}
            </div>
            <p className="hidden sm:block text-[10px] text-[#8d96a6] tracking-wide mt-0.5">
              {explorerMode ? t.tapHint : t.concept}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            className="h-9 px-3 text-xs font-medium text-[#d5dbe6] bg-[#0e1118]/90 border border-white/12 rounded-lg hover:border-[#e5c690]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
            aria-label="Switch language"
          >
            {t.langSwitch}
          </button>
        </div>
      </header>

      {/* Selected Gear / Component Inspector Card (only visible when user taps a gear!) */}
      {selectedPart && !dockCollapsed && (
        <aside
          className="absolute top-20 sm:top-24 start-4 sm:start-8 z-20 w-[min(290px,calc(100vw-32px))] bg-[#0b0e15]/94 border border-[#e5c690]/35 rounded-xl p-4 text-xs"
          aria-label="Mechanical component inspector"
        >
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
            <div>
              <h2 className="text-sm font-semibold text-[#f3f5f8]">
                {selectedPart.info.name[lang]}
              </h2>
              <p className="text-[11px] text-[#9aa3b2] mt-0.5">
                {selectedPart.info.material[lang]}
              </p>
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.selectPart(null)}
              className="p-1 text-[#8d96a6] hover:text-white cursor-pointer"
              aria-label="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-[#c6cdd8] mt-2.5">
            {selectedPart.info.role[lang]}
          </p>

          <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-white/8 text-[11px]">
            <div>
              <div className="text-[#7f8898]">{t.teeth}</div>
              <div className="font-mono-num text-[#eef1f5] font-medium mt-0.5">
                {selectedPart.info.teeth}
              </div>
            </div>
            <div>
              <div className="text-[#7f8898]">{t.ratio}</div>
              <div className="font-mono-num text-[#e5c690] font-medium mt-0.5">
                {selectedPart.info.ratio === 0
                  ? 'OSC'
                  : `${selectedPart.info.ratio > 0 ? '+' : ''}${selectedPart.info.ratio.toFixed(2)}×`}
              </div>
            </div>
            <div>
              <div className="text-[#7f8898]">{t.angle}</div>
              <div className="font-mono-num text-[#eef1f5] font-medium mt-0.5">
                {selectedPart.angleDeg}°
              </div>
            </div>
          </div>

          {/* Manual Interactive Rotation for selected gear */}
          <div className="mt-3 pt-2.5 border-t border-white/8">
            <div className="flex items-center justify-between text-[11px] text-[#a5aec0] mb-1">
              <span>{t.manualTurn}</span>
              <span className="font-mono-num text-[#e5c690]">{partTurnValue}°</span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={2}
              value={partTurnValue}
              onChange={(e) => handleManualPartTurn(parseFloat(e.target.value))}
              className="horology-slider w-full"
              aria-label={t.manualTurn}
            />
          </div>

          {/* Clickable Connected Meshing Gears */}
          {selectedPart.info.connectedTo.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-white/8">
              <div className="text-[11px] text-[#7f8898] mb-1.5">{t.connected}</div>
              <div className="flex flex-wrap gap-1.5">
                {selectedPart.info.connectedTo.map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => handleJumpToPart(cid)}
                    className="px-2 py-1 rounded-md text-[10px] font-medium bg-white/7 text-[#d1d9e6] border border-white/10 hover:border-[#5298ff]/60 hover:text-white transition-colors cursor-pointer"
                  >
                    {MECHANICAL_PARTS[cid].name[lang]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleResetMechanism}
            className="mt-3 w-full h-8 rounded-lg text-[11px] font-medium bg-white/8 text-[#e5c690] border border-[#e5c690]/25 hover:bg-[#e5c690]/14 transition-colors cursor-pointer"
          >
            {t.resetMech}
          </button>
        </aside>
      )}

      {/* Optional Layers Guide Drawer (shown on demand in Exploded View) */}
      {showLayersList && explode > 0.05 && !dockCollapsed && (
        <aside
          className="absolute top-20 sm:top-24 end-4 sm:end-8 z-20 w-64 max-h-[50vh] overflow-y-auto bg-[#0c0f16]/94 border border-white/12 rounded-xl p-4"
          aria-label={t.layersGuide}
        >
          <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-white/10">
            <span className="text-xs font-semibold text-[#e5c690]">{t.layersGuide}</span>
            <button
              type="button"
              onClick={() => setShowLayersList(false)}
              className="text-xs text-[#8d96a6] hover:text-white px-1 cursor-pointer"
              aria-label="Close"
            >
              ×
            </button>
          </div>
          <ol className="space-y-2">
            {WATCH_LAYERS.map((layer) => (
              <li key={layer.id} className="flex items-start gap-2.5 text-[11px] leading-snug">
                <span className="font-mono-num text-[#e5c690]/85 shrink-0">{layer.index}</span>
                <div className="min-w-0">
                  <div className="text-[#eef1f5] font-medium">{layer.name[lang]}</div>
                  <div className="text-[#8790a0]">{layer.material[lang]}</div>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      <div
        className={`fixed bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 w-[min(1060px,96vw)] flex flex-col items-center gap-2 transition-transform duration-300 ease-out ${
          dockCollapsed ? 'translate-y-[calc(100%-36px)]' : 'translate-y-0'
        }`}
      >
        {/* Expandable Sub-Panel Popover */}
        {!dockCollapsed && subPanel !== 'none' && (
          <div className="w-full max-w-xl bg-[#0b0e15]/95 border border-white/14 rounded-xl px-4 py-3.5 text-xs text-[#d6dce6]">
            {subPanel === 'sim' && (
              <div className="flex flex-col gap-3">
                {/* Engine Speed */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#a5aec0]">{t.speedLabel}</span>
                    <span className="font-mono-num text-[#e5c690] font-medium">
                      {speed.toFixed(speed < 1 ? 2 : 0)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={30}
                    step={0.25}
                    value={speed}
                    onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
                    className="horology-slider w-full"
                    aria-label={t.speedLabel}
                  />
                  <div className="flex items-center justify-between gap-1.5">
                    {SPEED_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleSpeedChange(preset)}
                        className={`flex-1 py-1.5 rounded-md font-mono-num text-[11px] transition-colors cursor-pointer ${
                          Math.abs(speed - preset) < 0.05
                            ? 'bg-[#e5c690] text-[#090b10] font-semibold'
                            : 'bg-white/6 text-[#b9c1cf] hover:bg-white/12 hover:text-white'
                        }`}
                      >
                        {preset}×
                      </button>
                    ))}
                  </div>
                </div>

                {/* Independent Balance Wheel Frequency */}
                <div className="flex flex-col gap-1 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#a5aec0]">{t.balanceLabel}</span>
                    <span className="font-mono-num text-[#e5c690] font-medium">
                      {Math.round(28800 * balanceSpeed).toLocaleString()} vph
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={3}
                    step={0.05}
                    value={balanceSpeed}
                    onChange={(e) => handleBalanceSpeedChange(parseFloat(e.target.value))}
                    className="horology-slider w-full"
                    aria-label={t.balanceLabel}
                  />
                </div>

                {/* Individual Mechanical Subsystems Toggles */}
                <div className="pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[#a5aec0]">{t.subsystemsLabel}</span>
                    <button
                      type="button"
                      onClick={handleResetMechanism}
                      className="text-[11px] text-[#e5c690] hover:underline cursor-pointer"
                    >
                      {t.resetMech}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {subsystemItems.map(({ key, label }) => {
                      const active = subsystems[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleToggleSubsystem(key)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#e5c690]/55 bg-[#e5c690]/14 text-[#f5dfb3]'
                              : 'border-white/10 bg-white/4 text-[#7c8596] line-through'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {subPanel === 'explode' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#a5aec0]">{t.explodeDepth}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num text-[#e5c690] font-medium">
                      {Math.round(explode * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLayersList((prev) => !prev)}
                      className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                        showLayersList
                          ? 'border-[#e5c690]/60 text-[#e5c690] bg-[#e5c690]/10'
                          : 'border-white/12 text-[#c3cad6] hover:text-white'
                      }`}
                    >
                      {t.layersGuide}
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={explode}
                  onChange={(e) => handleExplodeValue(parseFloat(e.target.value))}
                  className="horology-slider w-full"
                  aria-label={t.explodeDepth}
                />
              </div>
            )}

            {subPanel === 'wind' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#a5aec0]">{t.crownHint}</span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={40}
                  step={0.5}
                  value={crownValue}
                  onChange={(e) => handleCrownScrub(parseFloat(e.target.value))}
                  className="horology-slider w-full"
                  aria-label={t.wind}
                />
              </div>
            )}
          </div>
        )}

        {/* Permanent Designer Signature cleanly seated below the watch, above dock controls */}
        {subPanel === 'none' && !dockCollapsed && (
          <div
            className="pointer-events-none select-none flex flex-col items-center text-center leading-tight mb-0.5"
            aria-label="NIAPOLOR AM-01 designed by Abdelkader Bahri"
          >
            <span className="font-display text-[11px] sm:text-xs tracking-[0.28em] text-[#f2f4f8]/90">
              NIAPOLOR <span className="text-[#dcb87e]">AM-01</span>
            </span>
            <span className="text-[9px] sm:text-[10px] tracking-[0.24em] text-[#9aa3b2] mt-0.5 uppercase">
              DESIGNED BY ABDELKADER BAHRI
            </span>
          </div>
        )}

        {/* Quiet Orbit Hint + Collapse / Expand Handle */}
        <div className="flex items-center gap-3">
          {!dockCollapsed && (
            <span className="hidden sm:inline text-[11px] text-[#838d9e]">
              {t.orbitHint}
            </span>
          )}
          <button
            type="button"
            onClick={() => setDockCollapsed((prev) => !prev)}
            className="flex items-center gap-1.5 h-7 px-3 rounded-full bg-[#0d1017]/92 border border-white/12 text-[11px] text-[#bcc4d2] hover:text-white hover:border-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>{t.showControls}</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>{t.hideControls}</span>
              </>
            )}
          </button>
        </div>

        {/* Main Consolidated Dock Bar */}
        <nav
          aria-label="Watch controls"
          className="w-full bg-[#0b0e14]/94 border border-white/12 rounded-2xl px-2.5 py-2 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar"
        >
          {/* Primary Mechanical Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                isPlaying
                  ? 'bg-[#e5c690] text-[#090b10] hover:bg-[#ecd3a5]'
                  : 'bg-white/10 text-[#f1f3f6] hover:bg-white/16'
              }`}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? t.pause : t.play}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleExplorer}
              className={`h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                explorerMode
                  ? 'border-[#e5c690]/65 bg-[#e5c690]/16 text-[#f5dfb3]'
                  : 'border-white/10 bg-white/4 text-[#d1d7e2] hover:bg-white/10'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{t.explorer}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleSubPanel('sim')}
              className={`h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                subPanel === 'sim'
                  ? 'border-[#e5c690]/60 bg-[#e5c690]/14 text-[#e5c690]'
                  : 'border-white/10 bg-white/4 text-[#d1d7e2] hover:bg-white/10'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>{t.sim}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleExplode}
              className={`h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                explode > 0.05
                  ? 'border-[#e5c690]/60 bg-[#e5c690]/14 text-[#e5c690]'
                  : 'border-white/10 bg-white/4 text-[#d1d7e2] hover:bg-white/10'
              }`}
            >
              {explode > 0.05 ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Layers className="w-3.5 h-3.5" />
              )}
              <span>{explode > 0.05 ? t.reassemble : t.explode}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleSubPanel('wind')}
              className={`h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                subPanel === 'wind'
                  ? 'border-[#e5c690]/60 bg-[#e5c690]/14 text-[#e5c690]'
                  : 'border-white/10 bg-white/4 text-[#d1d7e2] hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t.wind}</span>
            </button>
          </div>

          {/* Hairline Divider */}
          <div className="h-5 w-px bg-white/12 shrink-0 hidden sm:block" aria-hidden="true" />

          {/* Camera Angle Segmented Controls */}
          <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Camera angles">
            <Camera className="w-3.5 h-3.5 text-[#7f8898] mx-1 hidden lg:block shrink-0" />
            {CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleCameraPreset(preset.id)}
                className={`h-9 px-2.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                  activePreset === preset.id
                    ? 'bg-white/14 text-white'
                    : 'text-[#9aa3b2] hover:text-white hover:bg-white/6'
                }`}
              >
                {preset.label[lang]}
              </button>
            ))}
          </div>

          {/* Hairline Divider */}
          <div className="h-5 w-px bg-white/12 shrink-0 hidden sm:block" aria-hidden="true" />

          {/* Cinema Commercial Director Button */}
          <button
            type="button"
            onClick={handleOpenCinema}
            className="h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium border border-[#e5c690]/45 bg-[#e5c690]/12 text-[#f5dfb3] hover:bg-[#e5c690]/22 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
            title={t.cinema}
          >
            <Film className="w-3.5 h-3.5" />
            <span>{t.cinema}</span>
          </button>

          {/* Reset Watch Button */}
          <button
            type="button"
            onClick={handleReset}
            className="h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium text-[#c8d0dc] hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
            title={t.reset}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t.reset}</span>
          </button>
        </nav>
      </div>

      {/* Permanent Subtle Signature when control dock is collapsed */}
      {dockCollapsed && (
        <div
          className="pointer-events-none select-none fixed bottom-12 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center text-center leading-tight"
          aria-hidden="true"
        >
          <span className="font-display text-[11px] sm:text-xs tracking-[0.28em] text-[#f2f4f8]/90">
            NIAPOLOR <span className="text-[#dcb87e]">AM-01</span>
          </span>
          <span className="text-[9px] sm:text-[10px] tracking-[0.24em] text-[#9aa3b2] mt-0.5 uppercase">
            DESIGNED BY ABDELKADER BAHRI
          </span>
        </div>
      )}

      {/* Automated Cinematic Presentation & Video Export Studio */}
      {showCinemaModal && (
        <CinematicDirectorModal
          engine={engineRef.current}
          lang={lang}
          onClose={() => setShowCinemaModal(false)}
        />
      )}
    </div>
  );
}
