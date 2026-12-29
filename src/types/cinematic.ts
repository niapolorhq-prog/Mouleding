export type CinematicSceneId =
  | 'intro'
  | 'silhouette'
  | 'orbit'
  | 'engravings'
  | 'heart'
  | 'exploded'
  | 'explanation'
  | 'reassembly'
  | 'caseback'
  | 'signature';

export type ExportResolution = '1080p' | '4k';
export type ExportAspect = '16:9' | '9:16';
export type ExportFps = 30 | 60;
export type SubtitleMode = 'ar' | 'en' | 'off';

export interface CinematicSceneSpec {
  id: CinematicSceneId;
  index: string;
  startSec: number;
  endSec: number;
  title: {
    en: string;
    ar: string;
  };
  subtitle: {
    en: string;
    ar: string;
  };
}

export interface EngineeringCallout {
  anchorKey:
    | 'sapphire'
    | 'barrel'
    | 'center'
    | 'tourbillon'
    | 'balance'
    | 'escape'
    | 'rotor'
    | 'case'
    | 'engravingTop'
    | 'engravingBottom'
    | 'sideSignature'
    | 'casebackEngraving';
  label: {
    en: string;
    ar: string;
  };
  detail: {
    en: string;
    ar: string;
  };
  side: 'left' | 'right';
  slotY: number; // Normalized screen Y (0..1)
}

export interface CinematicExportOptions {
  resolution: ExportResolution;
  aspect: ExportAspect;
  fps: ExportFps;
  includeMusic: boolean;
  includeVoiceover: boolean;
  subtitles: SubtitleMode;
}

export type DirectorAnchorKey = EngineeringCallout['anchorKey'];

export interface CinematicEngineAdapter {
  getCanvas(): HTMLCanvasElement;
  enterDirectorMode(): void;
  exitDirectorMode(): void;
  setExportViewport(width: number, height: number): void;
  setExportRenderMode(enabled: boolean): void;
  resetDirectorSimulation(): void;
  applyDirectorFrame(
    state: {
      cameraPos: [number, number, number];
      cameraTarget: [number, number, number];
      watchRotY: number;
      watchRotX: number;
      explode: number;
      exposure: number;
      gearSpeed: number;
      balanceSpeed: number;
    },
    dt: number
  ): void;
  getPartScreenAnchor(
    key: DirectorAnchorKey,
    width: number,
    height: number
  ): { x: number; y: number } | null;
}

export const TOTAL_AD_DURATION_SEC = 56.0;

export const CINEMATIC_SCENES: CinematicSceneSpec[] = [
  {
    id: 'intro',
    index: '01',
    startSec: 0.0,
    endSec: 11.4,
    title: {
      en: 'NIAPOLOR PRESENTATION',
      ar: 'عرض الساعة الكامل',
    },
    subtitle: {
      en: 'A refined one-take presentation — sculpted DLC titanium, emerald flanks, and living tourbillon.',
      ar: 'عرض سينمائي متصل للساعة الكاملة — تيتانيوم DLC منحوت، أجنحة زمردية، وتوربيون حي.',
    },
  },
  {
    id: 'silhouette',
    index: '02',
    startSec: 11.4,
    endSec: 15.0,
    title: {
      en: 'HELICAL FASTENERS & UNBUCKLE',
      ar: 'فك المسامير الحلزونية وفتح السوار',
    },
    subtitle: {
      en: 'ISO 60° helical screws spin counter-clockwise from tapped bores as the tang pin lifts and strap unthreads.',
      ar: 'تدور المسامير الحلزونية (ISO 60°) عكس عقارب الساعة للخروج من ثقوبها بينما يرتفع لسان الإبزيم وينسحب السوار.',
    },
  },
  {
    id: 'exploded',
    index: '03',
    startSec: 15.0,
    endSec: 19.6,
    title: {
      en: 'SOLIDWORKS ANATOMY',
      ar: 'التفكيك الهندسي الكامل',
    },
    subtitle: {
      en: 'Every cover, Viton gasket, bridge, and hand separates along legal insertion axes with zero interference.',
      ar: 'تنفصل كل طبقة وحشوة وجسر وعقرب وفق مسار تجميعها الهندسي الحقيقي دون أي تداخل.',
    },
  },
  {
    id: 'explanation',
    index: '04',
    startSec: 19.6,
    endSec: 36.8,
    title: {
      en: 'HOW THE CALIBER WORKS',
      ar: 'كيف تعمل الآلية الداخلية',
    },
    subtitle: {
      en: 'Mainspring torque flows through exact-module gears to drive the 4 Hz balance wheel and flying tourbillon.',
      ar: 'ينتقل عزم النابض عبر تروس متشابكة بدقة لتشغيل عجلة التوازن 4 هرتز والتوربيون الطائر.',
    },
  },
  {
    id: 'caseback',
    index: '05',
    startSec: 36.8,
    endSec: 44.8,
    title: {
      en: 'AUTOMATIC WINDING & BARREL',
      ar: 'التعبئة الأوتوماتيكية والبرميل',
    },
    subtitle: {
      en: 'The gravity rotor winds the 34-tooth barrel inside the TUNISIA MADE exhibition chassis.',
      ar: 'يشحن الدوّار الأوتوماتيكي برميل النابض داخل الهيكل الخلفي الشفاف المحفور بعبارة TUNISIA MADE.',
    },
  },
  {
    id: 'reassembly',
    index: '06',
    startSec: 44.8,
    endSec: 51.5,
    title: {
      en: 'PRECISION REASSEMBLY',
      ar: 'إعادة التجميع وإغلاق القفل',
    },
    subtitle: {
      en: 'The strap threads cleanly through the buckle and keepers as every helical screw torques clockwise home.',
      ar: 'يدخل طرف السوار عبر القفل وحلقتَي التثبيت وتعود المسامير الحلزونية بالدوران لتُحكم الإغلاق.',
    },
  },
  {
    id: 'signature',
    index: '07',
    startSec: 51.5,
    endSec: 56.0,
    title: {
      en: 'TUNISIA MADE',
      ar: 'صناعة تونسية',
    },
    subtitle: {
      en: 'NIAPOLOR — Engineered & Designed by Abdelkader Bahri.',
      ar: 'NIAPOLOR — تصميم وهندسة عبد القادر بحري.',
    },
  },
];

export const ENGINEERING_CALLOUTS: EngineeringCallout[] = [
  {
    anchorKey: 'sapphire',
    label: { en: 'AR Sapphire Crystal', ar: 'زجاج الياقوت المعماري' },
    detail: { en: 'Low-glare optical protection', ar: 'حماية شفافة مضادة للانعكاس' },
    side: 'right',
    slotY: 0.2,
  },
  {
    anchorKey: 'barrel',
    label: { en: 'Mainspring Barrel', ar: 'برميل النابض الرئيسي' },
    detail: { en: '42 teeth · Blued mainspring', ar: '42 سناً · نابض فولاذي مزرق' },
    side: 'left',
    slotY: 0.22,
  },
  {
    anchorKey: 'center',
    label: { en: 'Center Wheel', ar: 'ترس المركز' },
    detail: { en: '32 teeth · Primary torque link', ar: '32 سناً · محور نقل العزم' },
    side: 'left',
    slotY: 0.44,
  },
  {
    anchorKey: 'tourbillon',
    label: { en: 'Flying Tourbillon Cage', ar: 'قفص التوربيون الطائر' },
    detail: { en: 'Rotating rhodium & gold carriage', ar: 'قفص دوّار من الروديوم والذهب' },
    side: 'right',
    slotY: 0.45,
  },
  {
    anchorKey: 'balance',
    label: { en: 'Balance Wheel & Hairspring', ar: 'عجلة التوازن والنابض الشعري' },
    detail: { en: 'Free-sprung oscillating regulator', ar: 'منظم متأرجح دقيق للوقت' },
    side: 'left',
    slotY: 0.68,
  },
  {
    anchorKey: 'rotor',
    label: { en: 'Automatic Winding Rotor', ar: 'الدوار الأوتوماتيكي' },
    detail: { en: 'Openworked silver & orange N emblem', ar: 'دوار فضي مفرغ بشعار N البرتقالي' },
    side: 'right',
    slotY: 0.7,
  },
];

export function getSceneAtTime(t: number): CinematicSceneSpec {
  const clamped = Math.max(0, Math.min(TOTAL_AD_DURATION_SEC - 0.001, t));
  for (let i = 0; i < CINEMATIC_SCENES.length; i++) {
    const s = CINEMATIC_SCENES[i];
    if (clamped >= s.startSec && clamped < s.endSec) return s;
  }
  return CINEMATIC_SCENES[CINEMATIC_SCENES.length - 1];
}

export function getExportDimensions(res: ExportResolution, aspect: ExportAspect): { width: number; height: number } {
  if (aspect === '9:16') {
    return res === '4k' ? { width: 2160, height: 3840 } : { width: 1080, height: 1920 };
  }
  return res === '4k' ? { width: 3840, height: 2160 } : { width: 1920, height: 1080 };
}
