import { Component, ErrorInfo, lazy, ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { mountPureWatchApp } from './pureWatchApp';
import { mountPureWatchAm03 } from './pureWatchAm03';
import { mountPureMoldCm01 } from './pureMoldCm01';
import { CinematicEngineAdapter } from './types/cinematic';
import { Language } from './types/watch';

const CinematicDirectorModal = lazy(() =>
  import('./components/CinematicDirectorModal').then((m) => ({ default: m.CinematicDirectorModal }))
);

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class WatchErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { errorMessage: `${error.name}: ${error.message}` };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[NIAPOLOR] UI error boundary caught:', error, info);
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div
          dir="rtl"
          className="flex h-full w-full items-center justify-center bg-[#0A0A0C] p-5 text-center text-[#f1f3f6]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#FF8C42]/40 bg-[#121318] p-5 shadow-2xl">
            <h2 className="mb-2 text-base font-bold text-[#FF9233]">حدث خطأ أثناء تحميل الصفحة</h2>
            <p className="mb-3 text-xs leading-relaxed text-[#cbd1dc]">
              أغلق التبويبات الإضافية ثم أعد تحميل الصفحة.
            </p>
            <pre
              dir="ltr"
              className="mb-4 whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-[#09090c] p-2.5 text-left text-[11px] text-[#9aa3b2]"
            >
              {this.state.errorMessage}
            </pre>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="cursor-pointer rounded-lg bg-[#FF8000] px-4 py-2 text-xs font-bold text-[#0a0a0c]"
              >
                إعادة التحميل
              </button>
              <a
                href="/niapolor-am01.html"
                className="rounded-lg border border-white/20 bg-[#1a1c22] px-4 py-2 text-xs font-semibold text-[#f1f3f6]"
              >
                فتح النسخة المستقلة
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const directorRef = useRef<CinematicEngineAdapter | null>(null);
  const [activeModel, setActiveModel] = useState<'am01' | 'am03' | 'cm01'>('cm01');
  const [sharedLang, setSharedLang] = useState<Language>('ar');
  const [showCinemaModal, setShowCinemaModal] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    directorRef.current = null;
    if (activeModel === 'cm01') {
      return mountPureMoldCm01(el, {
        initialLang: sharedLang,
        onSwitchModel: (model, lang) => {
          setSharedLang(lang);
          setShowCinemaModal(false);
          setActiveModel(model);
        },
      });
    }
    if (activeModel === 'am03') {
      return mountPureWatchAm03(el, {
        initialLang: sharedLang,
        onSwitchModel: (model, lang) => {
          setSharedLang(lang);
          setShowCinemaModal(false);
          setActiveModel(model);
        },
        onDirectorReady: (adapter) => {
          directorRef.current = adapter;
        },
        onOpenCinema: (lang) => {
          setSharedLang(lang);
          setShowCinemaModal(true);
        },
      });
    }
    return mountPureWatchApp(el, {
      initialLang: sharedLang,
      onSwitchModel: (model, lang) => {
        setSharedLang(lang);
        setShowCinemaModal(false);
        setActiveModel(model);
      },
      onDirectorReady: (adapter) => {
        directorRef.current = adapter;
      },
      onOpenCinema: (lang) => {
        setSharedLang(lang);
        setShowCinemaModal(true);
      },
    });
  }, [activeModel]);

  return (
    <WatchErrorBoundary>
      <div className="relative h-full w-full overflow-hidden bg-[#0A0A0C]">
        <div ref={mountRef} className="h-full w-full" />
        {showCinemaModal && (
          <Suspense
            fallback={
              <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/60 text-sm text-[#10d06c]">
                {sharedLang === 'ar' ? 'جاري تحميل استوديو الفيديو...' : 'Loading Cinema Studio...'}
              </div>
            }
          >
            <CinematicDirectorModal
              engine={directorRef.current}
              lang={sharedLang}
              onClose={() => setShowCinemaModal(false)}
            />
          </Suspense>
        )}
      </div>
    </WatchErrorBoundary>
  );
}
