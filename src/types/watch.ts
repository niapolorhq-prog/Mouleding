export type Language = 'ar' | 'en';

export type CameraPresetId = 'hero' | 'dial' | 'macro' | 'tourbillon' | 'side' | 'back' | 'exploded';

export interface CameraPresetConfig {
  id: CameraPresetId;
  position: [number, number, number];
  target: [number, number, number];
  label: {
    ar: string;
    en: string;
  };
}

export interface WatchLayerInfo {
  id: string;
  index: string;
  name: {
    ar: string;
    en: string;
  };
  material: {
    ar: string;
    en: string;
  };
}

export type MechanicalPartId =
  | 'center'
  | 'barrel'
  | 'winding'
  | 'crownInter'
  | 'third'
  | 'fourth'
  | 'differential'
  | 'auxGold'
  | 'escape'
  | 'balance'
  | 'tourbillon';

export interface MechanicalPartInfo {
  id: MechanicalPartId;
  name: { ar: string; en: string };
  role: { ar: string; en: string };
  material: { ar: string; en: string };
  teeth: number;
  ratio: number; // relative to center wheel (negative = opposite rotation)
  moduleMm: string;
  connectedTo: MechanicalPartId[];
}

export interface SubsystemsState {
  gears: boolean;
  tourbillon: boolean;
  balance: boolean;
  hands: boolean;
  rotor: boolean;
}

export interface PartTelemetry {
  id: MechanicalPartId;
  angleDeg: number;
  info: MechanicalPartInfo;
}

export const MECHANICAL_PARTS: Record<MechanicalPartId, MechanicalPartInfo> = {
  center: {
    id: 'center',
    name: { ar: 'ترس المركز', en: 'Center Wheel' },
    role: { ar: 'المحور الرئيسي الناقل للعزم بين البرميل والعقارب وبقية التروس', en: 'Primary central wheel transferring torque from the barrel to the hands and train' },
    material: { ar: 'روديوم مصقول بخمسة أذرع', en: 'Brushed Rhodium · 5-Spoke' },
    teeth: 32,
    ratio: 1,
    moduleMm: '0.22 mm',
    connectedTo: ['barrel', 'third', 'differential'],
  },
  barrel: {
    id: 'barrel',
    name: { ar: 'برميل النابض الرئيسي', en: 'Mainspring Barrel' },
    role: { ar: 'يخزن الطاقة الميكانيكية داخل نابض فولاذي مزرق ملفوف', en: 'Houses the coiled flame-blued mainspring storing mechanical power reserve' },
    material: { ar: 'ذهب شامبانيا وتيتانيوم داكن', en: 'Champagne Gold & DLC Drum' },
    teeth: 42,
    ratio: -(32 / 42),
    moduleMm: '0.22 mm',
    connectedTo: ['center', 'winding'],
  },
  winding: {
    id: 'winding',
    name: { ar: 'ترس الشحن السقاطي', en: 'Winding Ratchet Wheel' },
    role: { ar: 'ينقل حركة التاج إلى برميل النابض الرئيسي لشحن الطاقة', en: 'Transfers crown winding torque directly into the mainspring barrel' },
    material: { ar: 'فولاذ روديوم مصقول', en: 'Satin Rhodium Steel' },
    teeth: 26,
    ratio: (32 / 42) * (42 / 26),
    moduleMm: '0.22 mm',
    connectedTo: ['barrel', 'crownInter'],
  },
  crownInter: {
    id: 'crownInter',
    name: { ar: 'ترس التاج الوسيط', en: 'Crown Intermediate Wheel' },
    role: { ar: 'يتشابك عمودياً مع ترس القابض المتصل مباشرة بالتاج عند الساعة 3', en: 'Meshes perpendicularly with the 3 o’clock crown stem clutch pinion' },
    material: { ar: 'فولاذ مصقول بالمرآة', en: 'Mirror-Polished Steel' },
    teeth: 18,
    ratio: -((32 / 42) * (42 / 26)) * (26 / 18),
    moduleMm: '0.22 mm',
    connectedTo: ['winding'],
  },
  third: {
    id: 'third',
    name: { ar: 'الترس الثالث', en: 'Third Wheel' },
    role: { ar: 'يضاعف سرعة الدوران من المركز ويغذي الترس الرابع', en: 'Steps up rotational velocity from center wheel to drive the fourth wheel' },
    material: { ar: 'روديوم مصقول بخمسة أذرع', en: 'Brushed Rhodium · 5-Spoke' },
    teeth: 28,
    ratio: -(32 / 28),
    moduleMm: '0.22 mm',
    connectedTo: ['center', 'fourth'],
  },
  fourth: {
    id: 'fourth',
    name: { ar: 'الترس الرابع (الثواني)', en: 'Fourth Wheel' },
    role: { ar: 'يدفع الطاقة نحو عجلة الإفلات والقفص الميكانيكي', en: 'Transmits regulated rotation toward the escapement and tourbillon stage' },
    material: { ar: 'ذهب شامبانيا مصقول', en: 'Satin Champagne Gold' },
    teeth: 24,
    ratio: (32 / 28) * (28 / 24),
    moduleMm: '0.22 mm',
    connectedTo: ['third', 'escape'],
  },
  differential: {
    id: 'differential',
    name: { ar: 'ترس التوازن التفاضلي', en: 'Differential Wheel' },
    role: { ar: 'يحافظ على توازن العزم الميكانيكي والشكل الهندسي للميناء الأيمن', en: 'Distributes counter-side load and drives the auxiliary gold pinion' },
    material: { ar: 'روديوم مصقول بأربعة أذرع', en: 'Brushed Rhodium · 4-Spoke' },
    teeth: 22,
    ratio: -(32 / 22),
    moduleMm: '0.22 mm',
    connectedTo: ['center', 'auxGold'],
  },
  auxGold: {
    id: 'auxGold',
    name: { ar: 'الترس الذهبي المساعد', en: 'Auxiliary Pinion Wheel' },
    role: { ar: 'ينقل حركة الترس التفاضلي لدعم دقة التزامن الداخلي', en: 'Auxiliary counter-gear synchronized with the right-flank differential wheel' },
    material: { ar: 'ذهب شامبانيا 18 قيراط', en: '18K Champagne Gold' },
    teeth: 18,
    ratio: (32 / 22) * (22 / 18),
    moduleMm: '0.22 mm',
    connectedTo: ['differential'],
  },
  escape: {
    id: 'escape',
    name: { ar: 'عجلة الإفلات السويسرية', en: 'Swiss Escape Wheel' },
    role: { ar: 'تحول الطاقة المستمرة إلى نبضات دقيقة بتشابكها مع خطاف الياقوت', en: 'Converts continuous train torque into crisp beat impulses via ruby pallets' },
    material: { ar: 'ذهب مصقول ذو أسنان منحنية', en: 'Polished Gold · Club-Tooth' },
    teeth: 15,
    ratio: -2.4,
    moduleMm: '0.18 mm',
    connectedTo: ['fourth', 'balance', 'tourbillon'],
  },
  balance: {
    id: 'balance',
    name: { ar: 'عجلة التوازن والنابض الشعري', en: 'Balance Wheel & Hairspring' },
    role: { ar: 'قلب الساعة النابض؛ تتأرجح ذهاباً وإياباً لتنظيم الوقت بدقة 28,800 نبضة/ساعة', en: 'Heart of timekeeping oscillating smoothly at a regulated 28,800 vph architecture' },
    material: { ar: 'ذهب مصقول وفولاذ مزرق', en: 'Gold Rim & Blued Hairspring' },
    teeth: 12,
    ratio: 0,
    moduleMm: 'Free-Sprung',
    connectedTo: ['escape', 'tourbillon'],
  },
  tourbillon: {
    id: 'tourbillon',
    name: { ar: 'قفص التوربيون الطائر', en: 'Flying Tourbillon Cage' },
    role: { ar: 'يدور باستمرار حاملاً عجلة التوازن والميزان لتعويض أخطاء الجاذبية الأرضية', en: 'Continuously rotating carriage housing the balance and escapement to average gravity' },
    material: { ar: 'روديوم وذهب وأعمدة فولاذية', en: 'Rhodium, Gold & Steel Pillars' },
    teeth: 36,
    ratio: 0.35,
    moduleMm: '60s Carriage',
    connectedTo: ['balance', 'escape'],
  },
};

export const CAMERA_PRESETS: CameraPresetConfig[] = [
  {
    id: 'hero',
    position: [0, 0.5, 8.2],
    target: [0, 0, 0],
    label: { ar: 'رئيسي', en: 'Hero' },
  },
  {
    id: 'dial',
    position: [0, 0.0, 6.8],
    target: [0, 0, 0],
    label: { ar: 'الواجهة', en: 'Dial' },
  },
  {
    id: 'tourbillon',
    position: [0.18, -0.92, 2.35],
    target: [0, -0.85, 0.14],
    label: { ar: 'توربيون', en: 'Tourbillon' },
  },
  {
    id: 'macro',
    position: [-0.45, 0.25, 2.85],
    target: [-0.1, 0.0, 0.14],
    label: { ar: 'الآلية', en: 'Macro' },
  },
  {
    id: 'side',
    position: [-7.2, 0.25, 1.8],
    target: [-0.4, 0, 0],
    label: { ar: 'الجانب', en: 'Flank' },
  },
  {
    id: 'back',
    position: [0.0, 0.4, -7.8],
    target: [0, 0, 0],
    label: { ar: 'الخلف', en: 'Caseback' },
  },
  {
    id: 'exploded',
    position: [7.6, 2.8, 7.2],
    target: [0, 0, 0.6],
    label: { ar: 'تفكيك', en: 'Exploded' },
  },
];

export const WATCH_LAYERS: WatchLayerInfo[] = [
  {
    id: 'sapphire',
    index: '01',
    name: { ar: 'زجاج الياقوت المقبب', en: 'Domed Sapphire Crystal' },
    material: { ar: 'ياقوت مضاد للانعكاس فائق النقاء', en: 'Low-Glare AR Domed Sapphire' },
  },
  {
    id: 'bezel',
    index: '02',
    name: { ar: 'الإطار الدائري والكربون المطروق', en: 'Titanium & Forged Carbon Bezel' },
    material: { ar: 'تيتانيوم فضي و 6 مسامير سداسية', en: 'Silver Titanium, Forged Carbon & 6 Hex Bolts' },
  },
  {
    id: 'dial',
    index: '03',
    name: { ar: 'حلقة الميناء وصفائح النقش المقوسة', en: 'Chapter Ring & Engraved Plaques' },
    material: { ar: 'مؤشرات نحاس ذهبي ونقش NIAPOLOR', en: 'Copper-Gold Batons & Engraved Titanium' },
  },
  {
    id: 'hands',
    index: '04',
    name: { ar: 'العقارب الهيكلية الفضية', en: 'Openworked Skeleton Hands' },
    material: { ar: 'روديوم مصقول وحشوات نحاسية مضيئة', en: 'Rhodium & Copper-Rose Lume' },
  },
  {
    id: 'tourbillon',
    index: '05',
    name: { ar: 'قفص التوربيون وعجلة التوازن', en: 'Flying Tourbillon & Balance' },
    material: { ar: 'روديوم، ذهب، ونابض شعري مزرق', en: 'Rhodium Cage & Blued Spring' },
  },
  {
    id: 'geartrain',
    index: '06',
    name: { ar: 'مجموعة التروس والبرميل', en: 'Going Train & Barrel' },
    material: { ar: '11 ترساً فضياً وذهبياً متشابكاً', en: '11 Silver & Gold Meshed Gears' },
  },
  {
    id: 'bridges',
    index: '07',
    name: { ar: 'الجسور المعمارية والياقوت', en: 'Architectural Bridges & Chatons' },
    material: { ar: 'Côtes de Genève وبراغٍ مزرقة', en: 'Geneva Stripes & Blued Screws' },
  },
  {
    id: 'mainplate',
    index: '08',
    name: { ar: 'الحامل الداخلي للمحرك', en: 'Openworked Mainplate' },
    material: { ar: 'تيتانيوم فضي مصقول دائرياً', en: 'Perlage Silver Titanium' },
  },
  {
    id: 'case',
    index: '09',
    name: { ar: 'الهيكل الفضي والتاج البرتقالي', en: 'Silver Case & Turbine Crown' },
    material: { ar: 'عروات مفرغة وتاج بتوربين برتقالي', en: 'Pierced Lugs & Burnt-Orange Crown' },
  },
  {
    id: 'strap',
    index: '10',
    name: { ar: 'السوار الأسود المنسوج بالكربون', en: 'Carbon-Weave Rubber Strap' },
    material: { ar: 'مطاط FKM فاخر وكربون منسوج وإبزيم فضي', en: 'FKM Rubber, Woven Carbon & Buckle' },
  },
  {
    id: 'rotor',
    index: '11',
    name: { ar: 'الدوار الأوتوماتيكي بشعار N', en: 'Oscillating Rotor & Orange N' },
    material: { ar: 'تنجستن فضي وشعار N برتقالي بارز', en: 'Silver Tungsten & 3D Orange N' },
  },
  {
    id: 'caseback',
    index: '12',
    name: { ar: 'الغطاء الخلفي الشفاف المحفور', en: 'Engraved Exhibition Caseback' },
    material: { ar: 'تيتانيوم فضي و6 مسامير وياقوت دائري', en: 'Engraved Silver Titanium & Sapphire' },
  },
];

export const SPEED_PRESETS = [0.25, 1, 4, 12, 30] as const;
