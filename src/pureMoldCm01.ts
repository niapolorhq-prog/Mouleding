import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Language } from './types/watch';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { CinematicAudio, renderCinematicScoreOffline } from './scene/CinematicAudio';
import { ExportAspect, ExportFps } from './types/cinematic';

/**
 * CM-01 — Industrial 2-Plate Plastic Injection Mold (SolidWorks Digital Twin)
 * Matched 100% to the reference factory video across ALL 6 stages:
 *   1. Workbench Inspection & Mirror Polish (A-Side Cavity & Sliders)
 *   2. Manual Mold Closing & Alignment (5-Plate Steel Stack + Blue IN/OUT Cooling Plugs)
 *   3. Press Machine Mounting (Horizontal Platens, 4x Chrome Tie Bars, Orange Crane Hook, 4x Blue Hydraulic Clamps)
 *   4. Molten Clear PC/TPU Injection & Water-Channel Cooling (Sprue -> Runner -> Fan-Gate -> Cavity + Green Core Baffles)
 *   5. Automatic Mold Opening, Slider Retraction & Ejector Pin Part Release
 *   6. Optical QC Inspection of Crystal-Clear Smartphone Case (Wide Camera Island, Dual Cutouts & Side T-Runner)
 *
 * Every steel plate, slider, riser, ejector plate, locating ring & molded case carries
 * crisp permanent CNC engraving: "ABDELKADER BAHRI • CM-01 • TUNISIA MADE".
 */

const MM = 0.02; // 1 mm = 0.02 scene units (270 mm mold height = 5.4 units)

type MoldModelId = 'am01' | 'am03' | 'cm01';
type PresetId = 'hero' | 'cavity' | 'core' | 'sliders' | 'press' | 'case' | 'exploded';
type StageId = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = manual/idle, 1..6 = exact video factory stages!

export interface PureMoldCm01Options {
  initialLang?: Language;
  onSwitchModel?: (model: MoldModelId, lang: Language) => void;
}

const STAGE_META: Record<StageId, { duration: number; ar: string; en: string; shortAr: string; shortEn: string }> = {
  0: { duration: 0, ar: 'جاهز — اختر مرحلة أو شغّل المحاكاة الكاملة', en: 'Ready — Select a stage or run full simulation', shortAr: 'إيقاف', shortEn: 'Stop' },
  1: { duration: 3.4, ar: '1/6 فحص التجويف المصقول (SPI A-1) ونصفي القالب المفتوحين', en: '1/6 Open Mold Inspection — Mirror Cavity & Sliders', shortAr: '1. الفحص', shortEn: '1. Inspect' },
  2: { duration: 3.0, ar: '2/6 إغلاق ومحاذاة نصفي القالب عبر الأعمدة الكرومية', en: '2/6 Closing & Aligning Mold Halves on Pillars', shortAr: '2. الإغلاق', shortEn: '2. Close' },
  3: { duration: 3.6, ar: '3/6 الرفع بالخطّاف والتثبيت داخل المكبس بالملاقط الزرقاء', en: '3/6 Crane Loading & Blue Hydraulic Clamp Lock', shortAr: '3. المكبس', shortEn: '3. Mount' },
  4: { duration: 10.5, ar: '4/6 عرض شفاف X-Ray — تتبّع حقن البلاستيك وتبريد القالب', en: '4/6 X-Ray Cutaway — Plastic Flow Injection & Cooling', shortAr: '4. الحقن', shortEn: '4. Inject' },
  5: { duration: 3.6, ar: '5/6 فتح القالب، سحب المنزلقات، ودفع الغلاف بالإبر', en: '5/6 Mold Open, Slider Retract & Pin Ejection', shortAr: '5. الدفع', shortEn: '5. Eject' },
  6: { duration: 4.0, ar: '6/6 فحص الغلاف الشفاف مع جزيرة الكاميرا ومجرى التغذية', en: '6/6 Clear Phone Case Optical QC & Runner Tab', shortAr: '6. الغلاف', shortEn: '6. Case QC' },
};

const CAMERA_PRESETS: {
  id: PresetId;
  pos: [number, number, number];
  target: [number, number, number];
  label: { ar: string; en: string };
}[] = [
  { id: 'hero', pos: [7.6, 3.2, 6.8], target: [0.0, 0.0, -0.7], label: { ar: 'منظور رئيسي', en: 'Hero 3/4' } },
  { id: 'cavity', pos: [2.0, 0.55, -5.2], target: [0.0, 0.05, 0.3], label: { ar: 'التجويف (A)', en: 'Cavity (A)' } },
  { id: 'core', pos: [-2.8, 0.9, 6.2], target: [0.0, 0.05, -2.0], label: { ar: 'القلب (B)', en: 'Core (B)' } },
  { id: 'sliders', pos: [6.4, 2.2, 1.4], target: [0.0, 0.4, 0.2], label: { ar: 'المنزلقات والتبريد', en: 'Sliders & Cool' } },
  { id: 'press', pos: [9.8, 3.6, 7.6], target: [0.0, 0.2, -1.0], label: { ar: 'المكبس الصناعي', en: 'Press Machine' } },
  { id: 'case', pos: [1.9, 0.45, 5.0], target: [0.0, 0.0, 0.0], label: { ar: 'الغلاف الشفاف', en: 'Clear Case' } },
  { id: 'exploded', pos: [10.4, 4.8, 9.2], target: [0.0, 0.0, -1.1], label: { ar: 'تفكيك هندسي', en: 'Exploded' } },
];

function createRoundedRectShape(hw: number, hh: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

function createRoundedRectPath(cx: number, cy: number, hw: number, hh: number, r: number): THREE.Path {
  const p = new THREE.Path();
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  // Clockwise hole winding for THREE.Shape.holes
  p.moveTo(cx - hw + cr, cy - hh);
  p.quadraticCurveTo(cx - hw, cy - hh, cx - hw, cy - hh + cr);
  p.lineTo(cx - hw, cy + hh - cr);
  p.quadraticCurveTo(cx - hw, cy + hh, cx - hw + cr, cy + hh);
  p.lineTo(cx + hw - cr, cy + hh);
  p.quadraticCurveTo(cx + hw, cy + hh, cx + hw, cy + hh - cr);
  p.lineTo(cx + hw, cy - hh + cr);
  p.quadraticCurveTo(cx + hw, cy - hh, cx + hw - cr, cy - hh);
  p.closePath();
  return p;
}

function createCirclePath(cx: number, cy: number, r: number, segs = 28): THREE.Path {
  const p = new THREE.Path();
  for (let i = 0; i <= segs; i++) {
    const a = -(i / segs) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function makeBrushedSteelTexture(baseHex: string, streakAlpha = 0.09): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const v = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${(Math.random() * streakAlpha).toFixed(3)})`;
    ctx.fillRect(0, y, 512, 1 + Math.random());
  }
  // Subtle CNC face-mill cross-hatch marks
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 1.2;
  for (let r = 60; r < 680; r += 44) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates a recessed, permanent CNC-milled steel engraving texture bearing ABDELKADER BAHRI */
function makeCncEngravingTexture(
  partCode: string,
  subtitle = 'CM-01  •  MADE IN TUNISIA',
  w = 512,
  h = 128,
  bgHex = 'rgba(22, 26, 33, 0.0)',
  transparent = true
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(w, h);
  if (!transparent) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#6f7c8e';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  }
  // Subtle engraved pocket border
  ctx.strokeStyle = 'rgba(220, 232, 248, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  const drawCut = (text: string, x: number, y: number, font: string, color: string) => {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Highlight lower milled lip (gives authentic CNC depth!)
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillText(text, x, y + 1.8);
    // Dark recessed pocket groove
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };

  drawCut('ABDELKADER BAHRI', w * 0.5, h * 0.34, `700 ${Math.round(h * 0.27)}px "JetBrains Mono", monospace`, '#0b0e14');
  drawCut(`${partCode}  •  ${subtitle}`, w * 0.5, h * 0.72, `600 ${Math.round(h * 0.17)}px "JetBrains Mono", monospace`, '#162336');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Bold industrial blue CNC-engraved side-riser nameplate (ABDELKADER BAHRI + MADE IN TUNISIA) */
function makeBoldRiserNameTexture(sideLabel: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(768, 192);
  ctx.clearRect(0, 0, 768, 192);
  ctx.font = '800 66px "Plus Jakarta Sans", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText('ABDELKADER BAHRI', 384, 80);
  ctx.fillStyle = '#0e7ae6';
  ctx.fillText('ABDELKADER BAHRI', 384, 76);
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(14, 122, 230, 0.92)';
  ctx.fillText(`CM-01  •  ${sideLabel}  •  MADE IN TUNISIA`, 384, 146);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Anodized black brushed-metal industrial mold identification nameplate */
function makeMoldNameplateTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = '#141921';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 500, 148);
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, 488, 136);
  // Corner rivet circles
  for (const [rx, ry] of [[24, 24], [488, 24], [24, 136], [488, 136]]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fb923c';
  ctx.font = '800 30px "Plus Jakarta Sans", "Arial Black", sans-serif';
  ctx.fillText('NIAPOLOR  AM-01', 256, 44);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText('1 CAV  •  P20 / SKD61  •  42 KG', 256, 86);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 17px "JetBrains Mono", monospace';
  ctx.fillText('S/N TN-2026-01  •  MADE IN TUNISIA', 256, 120);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makePortMarkTexture(label: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(160, 64);
  ctx.clearRect(0, 0, 160, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '700 36px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 80, 34);
  ctx.fillStyle = '#0c1118';
  ctx.fillText(label, 80, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeDateStampTexture(year = '26', activeMonth = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#c8cfd8';
  ctx.fillRect(0, 0, 256, 256);
  // Outer machined dial rim
  ctx.strokeStyle = '#333b45';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();
  // Inner rotary ring
  ctx.fillStyle = '#dfe4ea';
  ctx.beginPath();
  ctx.arc(128, 128, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#262d36';
  ctx.lineWidth = 4;
  ctx.stroke();
  // 12 Month numbers & ticks
  ctx.fillStyle = '#11161c';
  ctx.font = '800 21px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let m = 1; m <= 12; m++) {
    const a = ((m - 1) / 12) * Math.PI * 2 - Math.PI / 2;
    const tx = 128 + Math.cos(a) * 92;
    const ty = 128 + Math.sin(a) * 92;
    ctx.fillText(String(m), tx, ty);
  }
  // Pointer arrow to activeMonth
  const pa = ((activeMonth - 1) / 12) * Math.PI * 2 - Math.PI / 2;
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(pa + Math.PI / 2);
  ctx.fillStyle = '#b91c1c';
  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.lineTo(-9, -46);
  ctx.lineTo(9, -46);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Center year stamp + slot
  ctx.fillStyle = '#11161c';
  ctx.font = '900 44px "JetBrains Mono", monospace';
  ctx.fillText(year, 128, 138);
  ctx.fillStyle = '#475569';
  ctx.fillRect(98, 102, 60, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeShotCounterTexture(count = '004821'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#141920';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);
  // Header strip
  ctx.fillStyle = '#ea6c12';
  ctx.fillRect(10, 10, 236, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SHOT COUNTER  •  CYCLES', 128, 22);
  // Individual mechanical drum digit windows
  for (let i = 0; i < 6; i++) {
    const x = 18 + i * 37;
    ctx.fillStyle = i === 5 ? '#1f2937' : '#090c10';
    ctx.fillRect(x, 46, 33, 62);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 46, 33, 62);
    ctx.fillStyle = i === 5 ? '#f59e0b' : '#f8fafc';
    ctx.font = '900 38px "JetBrains Mono", monospace';
    ctx.fillText(count[i] ?? '0', x + 16.5, 79);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeStrokeScaleTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 92);
  ctx.fillStyle = '#111827';
  ctx.font = '800 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('STROKE  mm', 128, 6);
  for (let i = 0; i <= 25; i++) {
    const x = 18 + (i / 25) * 220;
    const major = i % 5 === 0;
    ctx.strokeStyle = major ? '#0f172a' : '#475569';
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 92);
    ctx.lineTo(x, major ? 54 : 68);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = i === 25 ? '#b91c1c' : '#0f172a';
      ctx.font = '800 17px "JetBrains Mono", monospace';
      ctx.fillText(String(i), x, 31);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeFlowArrowTexture(isInlet: boolean): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(160, 56);
  ctx.clearRect(0, 0, 160, 56);
  ctx.fillStyle = isInlet ? '#1d4ed8' : '#dc2626';
  ctx.fillRect(2, 4, 156, 48);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 6, 152, 44);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isInlet ? 'IN  →' : '← OUT', 80, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeMaintenanceQrTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(160, 184);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 184);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 154, 178);
  // Deterministic industrial QR matrix (13×13 modules)
  const mod = 9.5;
  const ox = 18;
  const oy = 16;
  const drawFinder = (fx: number, fy: number) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(ox + fx * mod, oy + fy * mod, 3 * mod, 3 * mod);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(ox + (fx + 0.5) * mod, oy + (fy + 0.5) * mod, 2 * mod, 2 * mod);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(ox + (fx + 1) * mod, oy + (fy + 1) * mod, mod, mod);
  };
  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < 13; r++) {
    for (let col = 0; col < 13; col++) {
      const inFinder = (r < 4 && col < 4) || (r < 4 && col > 8) || (r > 8 && col < 4);
      if (!inFinder && ((r * 7 + col * 11 + r * col * 3) % 5 < 2)) {
        ctx.fillRect(ox + col * mod, oy + r * mod, mod - 0.5, mod - 0.5);
      }
    }
  }
  drawFinder(0, 0);
  drawFinder(10, 0);
  drawFinder(0, 10);
  ctx.fillStyle = '#ea6c12';
  ctx.fillRect(10, 148, 140, 26);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 15px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AM-01  •  LOG', 80, 161);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeHazardBadgeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(220, 88);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 220, 88);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 214, 82);
  // ISO caution triangle
  ctx.beginPath();
  ctx.moveTo(42, 16);
  ctx.lineTo(14, 70);
  ctx.lineTo(70, 70);
  ctx.closePath();
  ctx.fillStyle = '#111827';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(42, 26);
  ctx.lineTo(22, 64);
  ctx.lineTo(62, 64);
  ctx.closePath();
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.font = '900 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 42, 50);
  ctx.textAlign = 'left';
  ctx.font = '900 20px "JetBrains Mono", monospace';
  ctx.fillText('HOT / PINCH', 80, 32);
  ctx.font = '800 17px "JetBrains Mono", monospace';
  ctx.fillText('MAX 42 KG', 80, 58);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeSafetyDecalTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#7e848d';
  ctx.fillRect(0, 0, 256, 128);
  // Two classic industrial yellow caution stickers matching ref frame 00:05
  ctx.fillStyle = '#f5c400';
  ctx.fillRect(16, 20, 96, 88);
  ctx.fillRect(140, 20, 96, 88);
  ctx.strokeStyle = '#1d1f23';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 22, 92, 84);
  ctx.strokeRect(142, 22, 92, 84);
  ctx.fillStyle = '#1d1f23';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CAUTION', 64, 54);
  ctx.fillText('180 T', 64, 82);
  ctx.fillText('HOT', 188, 54);
  ctx.fillText('235°C', 188, 82);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function mountPureMoldCm01(container: HTMLElement, options?: PureMoldCm01Options): () => void {
  let lang: Language = options?.initialLang ?? 'ar';
  let destroyed = false;

  // --- Scoped UI Styles ---
  const styleEl = document.createElement('style');
  styleEl.textContent = `
    .cm01-root{position:relative;width:100%;height:100%;overflow:hidden;background:#131b26;font-family:"Cairo","Plus Jakarta Sans",system-ui,sans-serif;color:#eef2f7;user-select:none}
    .cm01-canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
    .cm01-header{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 14px;background:rgba(11,16,24,.92);border-bottom:1px solid rgba(56,209,200,.36);backdrop-filter:blur(10px);z-index:22}
    .cm01-hdr-left{display:flex;flex-direction:column;gap:1px;min-width:0}
    .cm01-hdr-title{font-size:12px;font-weight:700;color:#e8f2ff;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .cm01-hdr-sub{font-size:10px;color:#38d1c8;font-family:"JetBrains Mono",monospace;letter-spacing:.05em}
    .cm01-hdr-sig{font-family:"Cinzel",Georgia,serif;font-weight:700;font-size:14px;letter-spacing:.14em;color:#f8fafc;white-space:nowrap;border-inline-start:1px solid rgba(255,255,255,.22);padding-inline-start:12px}
    .cm01-top{position:absolute;top:48px;left:14px;right:14px;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;pointer-events:none;z-index:20}
    .cm01-brand{pointer-events:auto;display:flex;flex-direction:column;gap:2px}
    .cm01-title{font-family:"Cinzel",Georgia,serif;font-weight:700;font-size:16px;letter-spacing:.14em;color:#f4f7fb;line-height:1.1}
    .cm01-sub{font-size:10.5px;color:#7fb7ff;letter-spacing:.03em}
    .cm01-right{pointer-events:auto;display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:flex-end}
    .cm01-btn{cursor:pointer;border:1px solid rgba(255,255,255,.18);background:rgba(15,20,28,.86);color:#e9eef5;border-radius:8px;padding:4px 9px;font-size:10.5px;font-weight:600;transition:all .15s ease;backdrop-filter:blur(8px);white-space:nowrap}
    .cm01-btn:hover{border-color:rgba(77,163,255,.68);color:#fff}
    .cm01-btn.active{background:rgba(30,112,222,.34);border-color:#4da3ff;color:#99ceff}
    .cm01-bottom{position:absolute;left:12px;right:12px;bottom:22px;display:flex;flex-direction:column;gap:5px;pointer-events:none;z-index:20}
    .cm01-footer{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-between;padding:2px 14px;background:rgba(9,13,20,.90);border-top:1px solid rgba(255,255,255,.10);font-family:"JetBrains Mono",monospace;font-size:9.5px;color:#94a3b8;letter-spacing:.06em;z-index:21}
    .cm01-row{display:flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;pointer-events:auto}
    .cm01-dock{display:flex;align-items:center;gap:7px;padding:6px 10px;border-radius:10px;background:rgba(11,15,22,.90);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(10px);flex-wrap:wrap;justify-content:center;pointer-events:auto}
    .cm01-slider{accent-color:#4da3ff;cursor:pointer;width:105px;height:4px}
    .cm01-badge{font-family:"JetBrains Mono",monospace;font-size:10px;color:#cbd5e1;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1)}
    .cm01-stagebar{display:flex;align-items:center;gap:8px;padding:4px 11px;border-radius:8px;background:rgba(12,18,28,.88);border:1px solid rgba(56,209,200,.36);color:#b7f0ff;font-size:11px;font-weight:600;pointer-events:auto;max-width:96%}
    .cm01-prog{width:84px;height:4px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden;flex-shrink:0}
    .cm01-prog>div{height:100%;background:linear-gradient(90deg,#38d1c8,#4da3ff);width:0%}
    .cm01-btn-yt{background:linear-gradient(135deg,rgba(220,38,38,.36),rgba(185,28,28,.26));border-color:#ef4444;color:#fee2e2;font-weight:700}
    .cm01-btn-yt:hover{border-color:#f87171;background:linear-gradient(135deg,rgba(220,38,38,.56),rgba(185,28,28,.40));color:#fff}
    .cm01-btn-yt.active{background:linear-gradient(135deg,rgba(220,38,38,.72),rgba(185,28,28,.55));border-color:#fca5a5;color:#fff}
    .cm01-btn-reel{background:linear-gradient(135deg,rgba(236,72,153,.32),rgba(245,158,11,.24));border-color:#f472b6;color:#fce7f3;font-weight:700}
    .cm01-btn-reel:hover{border-color:#f9a8d4;background:linear-gradient(135deg,rgba(236,72,153,.52),rgba(245,158,11,.38));color:#fff}
    .cm01-btn-reel.active{background:linear-gradient(135deg,rgba(236,72,153,.72),rgba(245,158,11,.50));border-color:#fbcfe8;color:#fff}
    @keyframes cm01Pulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.55)}50%{box-shadow:0 0 0 6px rgba(239,68,68,0)}}
    .cm01-cinema{position:absolute;inset:0;background:#05070c;pointer-events:auto;z-index:45;display:none;overflow:hidden}
    .cm01-cinema.open{display:block}
    .cm01-cine-viewport{position:absolute;inset:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#05080d;padding:0;margin:0;overflow:hidden}
    .cm01-cine-preview{display:block;border:none;border-radius:0;outline:none;background:#05080d}
    .cm01-cine-bar{position:absolute;left:0;right:0;width:100%;display:flex;align-items:center;justify-content:space-between;padding:12px 18px;box-sizing:border-box;gap:10px;z-index:6;opacity:0;pointer-events:none;transition:opacity .28s ease}
    .cm01-cinema.chrome-on .cm01-cine-bar{opacity:1;pointer-events:auto}
    .cm01-cine-top{top:0;background:linear-gradient(180deg,rgba(4,7,12,.72) 0%,rgba(4,7,12,0) 100%)}
    .cm01-cine-bot{bottom:0;background:linear-gradient(0deg,rgba(4,7,12,.84) 0%,rgba(4,7,12,0) 100%);flex-direction:column;align-items:stretch;gap:8px;padding:18px 18px 14px}
    .cm01-cine-badge{font-family:"JetBrains Mono",monospace;font-size:10px;letter-spacing:.12em;color:#e5c690;text-transform:uppercase;display:flex;align-items:center;gap:8px;min-width:0}
    .cm01-cine-lens{font-family:"JetBrains Mono",monospace;font-size:10px;letter-spacing:.08em;color:#cbd5e1;white-space:nowrap}
    .cm01-rec-dot{width:8px;height:8px;border-radius:50%;background:#ef4444;display:none;flex-shrink:0}
    .cm01-rec-dot.on{display:inline-block;animation:cm01Pulse 1s infinite}
    .cm01-cine-progress-card{position:absolute;bottom:24px;left:50%;transform:translateX(-50%);width:min(430px,90vw);background:rgba(10,14,22,.94);border:1px solid rgba(229,198,144,.38);border-radius:10px;padding:12px 16px;z-index:8;display:none;flex-direction:column;gap:8px}
    .cm01-cine-progress-card.open{display:flex}
    .cm01-cine-prog-track{height:5px;width:100%;background:rgba(255,255,255,.14);border-radius:99px;overflow:hidden}
    .cm01-cine-prog-fill{height:100%;background:linear-gradient(90deg,#e5c690,#38d1c8);width:0%;transition:width .12s linear}
    .cm01-cine-drawer{background:#0e121b;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px 12px;display:none;flex-direction:column;gap:8px;font-size:11px}
    .cm01-cine-drawer.open{display:flex}
    .cm01-cine-seg{display:inline-flex;align-items:center;background:rgba(255,255,255,.06);border-radius:8px;padding:2px;gap:2px}
    .cm01-cine-seg button{border:0;background:transparent;color:#b5bdd0;padding:4px 9px;border-radius:6px;font-size:10.5px;font-weight:600;cursor:pointer;font-family:inherit;white-space:nowrap}
    .cm01-cine-seg button:hover{color:#fff}
    .cm01-cine-seg button.active{background:#e5c690;color:#090c13}
    .cm01-cine-seg.cyan button.active{background:#38d1c8;color:#061217}
    .cm01-cine-chapters{display:flex;align-items:center;gap:4px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none}
    .cm01-cine-chapters::-webkit-scrollbar{display:none}
    .cm01-cine-chap{border:1px solid transparent;background:rgba(255,255,255,.04);color:#9aa3b2;padding:4px 9px;border-radius:6px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;font-family:inherit}
    .cm01-cine-chap:hover{color:#fff;background:rgba(255,255,255,.09)}
    .cm01-cine-chap.active{border-color:rgba(229,198,144,.55);background:rgba(229,198,144,.16);color:#f5dfb3}
    .cm01-cine-scrubber{width:100%;height:5px;background:rgba(255,255,255,.16);border-radius:99px;overflow:hidden;cursor:pointer;position:relative}
    .cm01-cine-scrubber>div{height:100%;background:linear-gradient(90deg,#f59e0b,#38d1c8);width:0%}
    .cm01-cine-controls{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .cm01-cine-grp{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
    .cm01-cine-time{font-family:"JetBrains Mono",monospace;font-size:10.5px;color:#e5c690;white-space:nowrap}
    .cm01-cine-export-btn{cursor:pointer;border:1px solid #e5c690;background:#e5c690;color:#090c13;border-radius:8px;padding:6px 13px;font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:6px;text-decoration:none;white-space:nowrap}
    .cm01-cine-export-btn:hover{background:#f2d8a8}
    .cm01-cine-export-btn:disabled{opacity:.5;cursor:not-allowed}
    .cm01-root.cinema-mode .cm01-header,.cm01-root.cinema-mode .cm01-top,.cm01-root.cinema-mode .cm01-bottom,.cm01-root.cinema-mode .cm01-footer{opacity:0;pointer-events:none;transition:opacity .25s ease}
  `;
  document.head.appendChild(styleEl);

  const root = document.createElement('div');
  root.className = 'cm01-root';
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const viewport = document.createElement('div');
  viewport.className = 'cm01-canvas';
  root.appendChild(viewport);
  container.appendChild(root);

  // --- Scene, Camera, Renderer, Bright Industrial Factory Lighting ---
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#181f2a');

  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(1, viewport.clientWidth || window.innerWidth) / Math.max(1, viewport.clientHeight || window.innerHeight),
    0.05,
    140
  );
  camera.position.set(7.6, 3.2, 6.8);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(viewport.clientWidth || window.innerWidth, viewport.clientHeight || window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  viewport.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  scene.add(new THREE.HemisphereLight('#f2f6ff', '#2c3440', 0.95));
  const keyLight = new THREE.DirectionalLight('#fffaf0', 2.45);
  keyLight.position.set(9, 12, 10);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  const scSize = 8;
  keyLight.shadow.camera.left = -scSize;
  keyLight.shadow.camera.right = scSize;
  keyLight.shadow.camera.top = scSize;
  keyLight.shadow.camera.bottom = -scSize;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#8ac4ff', 1.35);
  rimLight.position.set(-10, 7, -8);
  scene.add(rimLight);
  const fillLight = new THREE.DirectionalLight('#e3ecf7', 1.0);
  fillLight.position.set(-6, -3, 9);
  scene.add(fillLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0, 0, -0.7);
  controls.minDistance = 1.8;
  controls.maxDistance = 30;
  controls.maxPolarAngle = Math.PI * 0.93;

  // Subtle CAD reference grid (CAD Edges mode)
  const cadGrid = new THREE.GridHelper(22, 44, '#38bdf8', '#22364d');
  cadGrid.position.set(0, -2.78, -0.8);
  cadGrid.visible = false;
  scene.add(cadGrid);

  // --- Shared Industrial Tool-Steel, Press & Polymer Materials ---
  const steelTex = makeBrushedSteelTexture('#9aa4b2', 0.10);
  const plateTex = makeBrushedSteelTexture('#828c9c', 0.12);

  const matSteelPlate = new THREE.MeshPhysicalMaterial({ map: plateTex, color: '#a5b0bf', metalness: 0.92, roughness: 0.28, envMapIntensity: 1.32 });
  const matAPlate = new THREE.MeshPhysicalMaterial({ map: plateTex, color: '#a5b0bf', metalness: 0.92, roughness: 0.28, envMapIntensity: 1.32, transparent: true, opacity: 1.0 });
  const matBPlate = new THREE.MeshPhysicalMaterial({ map: plateTex, color: '#a5b0bf', metalness: 0.92, roughness: 0.28, envMapIntensity: 1.32, transparent: true, opacity: 1.0 });
  const matEjectPlate = new THREE.MeshPhysicalMaterial({ color: '#788290', metalness: 0.88, roughness: 0.30, envMapIntensity: 1.25, transparent: true, opacity: 1.0 });
  const matClampPlate = new THREE.MeshPhysicalMaterial({ map: steelTex, color: '#8d98a8', metalness: 0.90, roughness: 0.34, envMapIntensity: 1.2 });
  const orangeClampTex = makeBrushedSteelTexture('#f28738', 0.10);
  const matOuterClampOrange = new THREE.MeshPhysicalMaterial({ map: orangeClampTex, color: '#ea6c12', metalness: 0.44, roughness: 0.30, clearcoat: 0.36, clearcoatRoughness: 0.24, envMapIntensity: 1.25, transparent: true, opacity: 1.0 });
  const matMirrorCavity = new THREE.MeshPhysicalMaterial({ color: '#f2f6fb', metalness: 0.99, roughness: 0.04, clearcoat: 0.9, clearcoatRoughness: 0.03, envMapIntensity: 1.85 });
  const matChromePin = new THREE.MeshPhysicalMaterial({ color: '#f5f8fc', metalness: 0.99, roughness: 0.06, envMapIntensity: 1.7 });
  const matGuideShaft = new THREE.MeshPhysicalMaterial({ color: '#f5f8fc', metalness: 0.98, roughness: 0.08, envMapIntensity: 1.65 });
  const matSliderSteel = new THREE.MeshPhysicalMaterial({ color: '#788290', metalness: 0.90, roughness: 0.26, envMapIntensity: 1.32 });
  const matBushingDark = new THREE.MeshPhysicalMaterial({ color: '#2b323d', metalness: 0.90, roughness: 0.25, envMapIntensity: 1.35 });
  const matBoltCap = new THREE.MeshPhysicalMaterial({ color: '#2b323d', metalness: 0.82, roughness: 0.28, envMapIntensity: 1.3 });
  const matLocRing = new THREE.MeshPhysicalMaterial({ color: '#2b323d', metalness: 0.82, roughness: 0.26, envMapIntensity: 1.35 });
  const matBronze = new THREE.MeshPhysicalMaterial({ color: '#cf984e', metalness: 0.92, roughness: 0.26, envMapIntensity: 1.35 });
  const matGoldWedge = new THREE.MeshPhysicalMaterial({ color: '#f59e0b', metalness: 0.65, roughness: 0.26, clearcoat: 0.45, envMapIntensity: 1.35 });
  const matBluePlug = new THREE.MeshPhysicalMaterial({ color: '#1765d4', metalness: 0.62, roughness: 0.30, envMapIntensity: 1.25 });
  const matBlueCoilSpring = new THREE.MeshPhysicalMaterial({ color: '#1646dc', metalness: 0.42, roughness: 0.28, clearcoat: 0.55, envMapIntensity: 1.25 });
  const matGreenBaffle = new THREE.MeshPhysicalMaterial({ color: '#16a34a', metalness: 0.45, roughness: 0.34, envMapIntensity: 1.15 });
  const matGreenSleeve = new THREE.MeshPhysicalMaterial({ color: '#22c55e', metalness: 0.32, roughness: 0.30, clearcoat: 0.4 });
  const matAmberSpring = new THREE.MeshPhysicalMaterial({ color: '#f5d000', metalness: 0.14, roughness: 0.30, clearcoat: 0.45 });
  const matCraneOrange = new THREE.MeshPhysicalMaterial({ color: '#ea6c12', metalness: 0.55, roughness: 0.34, clearcoat: 0.35 });
  const matPressGray = new THREE.MeshPhysicalMaterial({ color: '#747c86', metalness: 0.42, roughness: 0.48 });
  const matPressBedGreen = new THREE.MeshPhysicalMaterial({ color: '#2b7054', metalness: 0.25, roughness: 0.52 });
  const matBenchSteel = new THREE.MeshPhysicalMaterial({ map: steelTex, color: '#9ca4ae', metalness: 0.72, roughness: 0.42 });
  const matCavityDark = new THREE.MeshStandardMaterial({ color: '#090c10', roughness: 0.92, metalness: 0.15 });
  const matThreadSteel = new THREE.MeshPhysicalMaterial({ color: '#eef3fb', vertexColors: true, metalness: 0.96, roughness: 0.20, envMapIntensity: 1.65 });
  const matPipeThreadBrass = new THREE.MeshPhysicalMaterial({ color: '#e6b86a', vertexColors: true, metalness: 0.92, roughness: 0.24, envMapIntensity: 1.5 });
  const matCopperSiphon = new THREE.MeshPhysicalMaterial({ color: '#d97a46', metalness: 0.94, roughness: 0.22, envMapIntensity: 1.45 });
  const matSteelChamfer = new THREE.MeshPhysicalMaterial({ color: '#dce4ef', metalness: 0.96, roughness: 0.16, envMapIntensity: 1.6, side: THREE.DoubleSide });
  const matTappedBore = new THREE.MeshStandardMaterial({ color: '#c4d0df', vertexColors: true, metalness: 0.72, roughness: 0.34, side: THREE.BackSide });
  const matCoolingGlow = new THREE.MeshStandardMaterial({ color: '#38a3ff', emissive: '#1d8fff', emissiveIntensity: 0.24, roughness: 0.24, transparent: true, opacity: 0.78 });
  const matClearCase = new THREE.MeshPhysicalMaterial({
    color: '#edf5ff',
    metalness: 0.0,
    roughness: 0.035,
    transmission: 0.95,
    ior: 1.51,
    thickness: 0.45,
    transparent: true,
    opacity: 0.97,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    attenuationColor: new THREE.Color('#c8e2ff'),
    attenuationDistance: 2.0,
    side: THREE.DoubleSide,
  });
  const matCadCaseGreen = new THREE.MeshPhysicalMaterial({
    color: '#19d62e',
    metalness: 0.08,
    roughness: 0.22,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
    side: THREE.DoubleSide,
  });
  const caseMeshes: THREE.Mesh[] = [];
  const matMoltenResin = new THREE.MeshStandardMaterial({
    color: '#ff9038',
    emissive: '#ff5200',
    emissiveIntensity: 1.65,
    roughness: 0.16,
    metalness: 0.05,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
  });
  const matMoltenFlow = new THREE.MeshStandardMaterial({
    color: '#ffbe66',
    emissive: '#ff5e00',
    emissiveIntensity: 2.0,
    roughness: 0.12,
    transparent: true,
    opacity: 0.95,
  });
  const matHeaterBand = new THREE.MeshPhysicalMaterial({
    color: '#d97706',
    emissive: '#b45309',
    emissiveIntensity: 0.45,
    metalness: 0.72,
    roughness: 0.30,
  });
  const matSafetyDecal = new THREE.MeshStandardMaterial({ map: makeSafetyDecalTexture(), roughness: 0.45, metalness: 0.2 });

  const makePortMat = (lbl: string) => new THREE.MeshBasicMaterial({ map: makePortMarkTexture(lbl), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const matPortIn = makePortMat('IN1');
  const matPortOut = makePortMat('OUT1');
  const matPortIn2 = makePortMat('IN2');
  const matPortOut2 = makePortMat('OUT2');
  const matMarkM10 = makePortMat('M10');
  const matMarkM12 = makePortMat('M12');
  const matMarkCav = makePortMat('CAV 01');
  const matMarkPC = makePortMat('>PC<');
  const matDateStamp = new THREE.MeshStandardMaterial({ map: makeDateStampTexture('26', 4), metalness: 0.72, roughness: 0.28 });
  const matShotCounterFace = new THREE.MeshStandardMaterial({ map: makeShotCounterTexture('004821'), metalness: 0.25, roughness: 0.35 });
  const matSwitchBlue = new THREE.MeshPhysicalMaterial({ color: '#1d4ed8', metalness: 0.35, roughness: 0.38, clearcoat: 0.35 });
  const matUrethaneAmber = new THREE.MeshStandardMaterial({ color: '#d9480f', metalness: 0.06, roughness: 0.50 });
  const matVitonRed = new THREE.MeshStandardMaterial({ color: '#dc2626', metalness: 0.05, roughness: 0.55 });
  const matVitonGreen = new THREE.MeshStandardMaterial({ color: '#16a34a', metalness: 0.05, roughness: 0.55 });
  const matLedOk = new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#16a34a', emissiveIntensity: 1.5, roughness: 0.15, metalness: 0.1 });
  const matLedTrip = new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#ea580c', emissiveIntensity: 1.8, roughness: 0.15, metalness: 0.1 });
  const matConduitDark = new THREE.MeshStandardMaterial({ color: '#1f2937', metalness: 0.28, roughness: 0.62 });
  const matStrokeScale = new THREE.MeshStandardMaterial({ map: makeStrokeScaleTexture(), metalness: 0.55, roughness: 0.34 });
  const matArrowIn = new THREE.MeshBasicMaterial({ map: makeFlowArrowTexture(true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const matArrowOut = new THREE.MeshBasicMaterial({ map: makeFlowArrowTexture(false), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const matQrBadge = new THREE.MeshStandardMaterial({ map: makeMaintenanceQrTexture(), metalness: 0.2, roughness: 0.35 });
  const matHazardBadge = new THREE.MeshStandardMaterial({ map: makeHazardBadgeTexture(), metalness: 0.15, roughness: 0.42 });

  /** Places a crisp CNC-engraved "ABDELKADER BAHRI" steel marking decal flush on any component face */
  const addCncMark = (
    parent: THREE.Object3D,
    partCode: string,
    wMM: number,
    hMM: number,
    posMM: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    subtitle = 'CM-01  •  TUNISIA MADE',
    solidPlate = false
  ) => {
    const tex = makeCncEngravingTexture(partCode, subtitle, 512, Math.max(96, Math.round(512 * (hMM / wMM))), '#232b36', !solidPlate);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: !solidPlate,
      metalness: solidPlate ? 0.72 : 0.35,
      roughness: 0.38,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wMM * MM, hMM * MM), mat);
    mesh.position.set(posMM[0] * MM, posMM[1] * MM, posMM[2] * MM);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.userData.isDecal = true;
    mesh.raycast = () => {};
    parent.add(mesh);
    return mesh;
  };

  /** Genuine continuous 3D right-hand ISO 60° helical V-thread bolt (filetage extérieur) */
  const buildHelicalBolt = (headRMM: number, headHMM: number, shankRMM: number, shankLenMM: number, pitchMM: number): THREE.Group => {
    const g = new THREE.Group();
    const head = new THREE.Mesh(new THREE.CylinderGeometry(headRMM * MM, headRMM * 0.95 * MM, headHMM * MM, 28), matBoltCap);
    head.rotation.x = Math.PI / 2;
    head.position.z = headHMM * 0.5 * MM;
    head.castShadow = true;
    g.add(head);
    const topChamfer = new THREE.Mesh(new THREE.RingGeometry(headRMM * 0.50 * MM, headRMM * 0.92 * MM, 28), matSteelChamfer);
    topChamfer.position.z = (headHMM + 0.04) * MM;
    g.add(topChamfer);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(headRMM * 0.46 * MM, headRMM * 0.44 * MM, headHMM * 0.58 * MM, 6), matCavityDark);
    socket.rotation.x = Math.PI / 2;
    socket.position.z = headHMM * 0.76 * MM;
    g.add(socket);

    const radialSegs = 28;
    const zSteps = Math.max(20, Math.round((shankLenMM / pitchMM) * 10));
    const majorR = shankRMM * MM;
    const minorR = majorR * 0.78;
    const neckMM = Math.min(1.6, shankLenMM * 0.12);
    const tipMM = Math.min(pitchMM * 1.05, shankLenMM * 0.14);
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const isoTooth = (ph: number) => {
      const p = ph - Math.floor(ph);
      if (p < 0.12) return 0;
      if (p < 0.44) return (p - 0.12) / 0.32;
      if (p < 0.56) return 1;
      if (p < 0.88) return 1 - (p - 0.56) / 0.32;
      return 0;
    };
    for (let iz = 0; iz <= zSteps; iz++) {
      const d = (iz / zSteps) * shankLenMM;
      const z = -d * MM;
      const nFade = THREE.MathUtils.clamp((d - neckMM) / (pitchMM * 0.45), 0, 1);
      const tFade = shankLenMM - d < tipMM ? THREE.MathUtils.clamp((shankLenMM - d) / tipMM, 0, 1) : 1;
      const rScale = THREE.MathUtils.lerp(0.74, 1.0, tFade);
      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const th = u * Math.PI * 2;
        const tooth = isoTooth((d - neckMM) / pitchMM - u) * nFade * (0.25 + 0.75 * tFade);
        const r = THREE.MathUtils.lerp(minorR, majorR, tooth) * rScale;
        pos.push(Math.cos(th) * r, Math.sin(th) * r, z);
        const sh = THREE.MathUtils.lerp(0.11, 1.0, tooth);
        col.push(sh, sh * 1.01, sh * 1.05);
      }
    }
    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, matThreadSteel));
    // Solid machined end-face cap closing the bottom tip of every helical bolt shank
    const tipCap = new THREE.Mesh(
      new THREE.CircleGeometry(minorR * 0.74, 24),
      matCavityDark
    );
    tipCap.rotation.y = Math.PI;
    tipCap.position.z = -shankLenMM * MM;
    g.add(tipCap);
    return g;
  };

  /** Genuine continuous 3D tapered external BSP/G1/4" male pipe thread shank (filetage extérieur gaz) */
  const buildHelicalPipeThread = (
    majorStartRMM: number,
    majorEndRMM: number,
    lenMM: number,
    pitchMM: number,
    mat: THREE.Material
  ): THREE.Mesh => {
    const radialSegs = 28;
    const zSteps = Math.max(24, Math.round((lenMM / pitchMM) * 10));
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const bspTooth = (ph: number) => {
      const p = ph - Math.floor(ph);
      if (p < 0.12) return 0;
      if (p < 0.46) return (p - 0.12) / 0.34;
      if (p < 0.54) return 1;
      if (p < 0.88) return 1 - (p - 0.54) / 0.34;
      return 0;
    };
    for (let iz = 0; iz <= zSteps; iz++) {
      const t = iz / zSteps;
      const d = t * lenMM;
      const z = -d * MM; // extends into hole along local -Z
      const majorR = THREE.MathUtils.lerp(majorStartRMM, majorEndRMM, t) * MM;
      const minorR = majorR * 0.78;
      const nFade = THREE.MathUtils.clamp(d / (pitchMM * 0.35), 0, 1);
      const tFade = lenMM - d < pitchMM ? THREE.MathUtils.clamp((lenMM - d) / pitchMM, 0, 1) : 1;
      const rScale = THREE.MathUtils.lerp(0.84, 1.0, tFade);
      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const th = u * Math.PI * 2;
        const tooth = bspTooth(d / pitchMM - u) * nFade * (0.25 + 0.75 * tFade);
        const r = THREE.MathUtils.lerp(minorR, majorR, tooth) * rScale;
        pos.push(Math.cos(th) * r, Math.sin(th) * r, z);
        const sh = THREE.MathUtils.lerp(0.14, 1.0, tooth);
        col.push(sh, sh * 0.99, sh * 0.96);
      }
    }
    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  };

  /** Machined counterbore pocket liner (inner cylindrical wall + bottom bearing shoulder) */
  const addCounterboreLiner = (
    parent: THREE.Object3D,
    cbRMM: number,
    clearRMM: number,
    seatZMM: number,
    outerZMM: number,
    xMM: number,
    yMM: number
  ) => {
    const depthMM = Math.abs(outerZMM - seatZMM);
    const zMidMM = (seatZMM + outerZMM) * 0.5;
    const faceDir = outerZMM >= seatZMM ? 1 : -1;
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry((cbRMM - 0.04) * MM, (cbRMM - 0.04) * MM, depthMM * MM, 26, 1, true),
      new THREE.MeshStandardMaterial({ color: '#1b222c', metalness: 0.72, roughness: 0.42, side: THREE.DoubleSide })
    );
    wall.rotation.x = Math.PI / 2;
    wall.position.set(xMM * MM, yMM * MM, zMidMM * MM);
    const shoulder = new THREE.Mesh(
      new THREE.RingGeometry(clearRMM * MM, (cbRMM - 0.02) * MM, 26),
      new THREE.MeshStandardMaterial({ color: '#2b3442', metalness: 0.80, roughness: 0.34, side: THREE.DoubleSide })
    );
    shoulder.position.set(xMM * MM, yMM * MM, (seatZMM + faceDir * 0.04) * MM);
    parent.add(wall, shoulder);
  };

  /** Internal female helical tapped bore sleeve (filetage intérieur / taraudage) along Z or ±X */
  const addTappedHoleSleeve = (
    parent: THREE.Object3D,
    boreRMM: number,
    lenMM: number,
    xMM: number,
    yMM: number,
    zCenterMM: number,
    pitchMM: number,
    opts?: { axis?: 'z' | '+x' | '-x' | 'y'; chamferMouth?: boolean; mouthSide?: -1 | 1 }
  ) => {
    const radialSegs = 28;
    const zSteps = Math.max(14, Math.round((lenMM / pitchMM) * 10));
    const majorR = boreRMM * MM;
    const minorR = majorR * 0.83;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let iz = 0; iz <= zSteps; iz++) {
      const d = (iz / zSteps) * lenMM;
      const z = (lenMM * 0.5 - d) * MM;
      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const th = u * Math.PI * 2;
        const ph = ((d / pitchMM - u) % 1 + 1) % 1;
        let gr = 0;
        if (ph < 0.12) gr = 0;
        else if (ph < 0.45) gr = (ph - 0.12) / 0.33;
        else if (ph < 0.55) gr = 1;
        else if (ph < 0.88) gr = 1 - (ph - 0.55) / 0.33;
        const r = THREE.MathUtils.lerp(minorR, majorR, gr);
        pos.push(Math.cos(th) * r, Math.sin(th) * r, z);
        const lum = THREE.MathUtils.lerp(0.10, 0.84, 1 - gr);
        col.push(lum, lum * 1.03, lum * 1.1);
      }
    }
    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const holder = new THREE.Group();
    // Automatic opaque dark bore backing behind every female helical thread so every tapped hole reads crisp even in translucent CAD mode!
    const backing = new THREE.Mesh(
      new THREE.CylinderGeometry(majorR * 1.015, majorR * 1.015, lenMM * MM, radialSegs, 1, true),
      new THREE.MeshBasicMaterial({ color: '#0c1118', side: THREE.BackSide })
    );
    backing.rotation.x = Math.PI / 2;
    holder.add(backing);
    const m = new THREE.Mesh(geo, matTappedBore);
    holder.add(m);
    if (opts?.chamferMouth) {
      const side = opts.mouthSide ?? 1;
      const mouthRing = new THREE.Mesh(
        new THREE.RingGeometry(minorR * 0.99, majorR * 1.18, 28),
        matSteelChamfer
      );
      mouthRing.position.z = side * (lenMM * 0.5 + 0.06) * MM;
      if (side < 0) mouthRing.rotation.y = Math.PI;
      holder.add(mouthRing);
      const mouthLip = new THREE.Mesh(
        new THREE.CylinderGeometry(majorR * 1.14, majorR * 1.01, 0.8 * MM, 28, 1, true),
        matSteelChamfer
      );
      mouthLip.rotation.x = Math.PI / 2;
      mouthLip.position.z = side * (lenMM * 0.5 - 0.35) * MM;
      holder.add(mouthLip);
    }
    holder.position.set(xMM * MM, yMM * MM, zCenterMM * MM);
    const axis = opts?.axis ?? 'z';
    if (axis === '+x') holder.rotation.y = Math.PI / 2;
    else if (axis === '-x') holder.rotation.y = -Math.PI / 2;
    else if (axis === 'y') holder.rotation.x = -Math.PI / 2;
    parent.add(holder);
  };

  const matBoreDark = new THREE.MeshBasicMaterial({ color: '#0d131c', side: THREE.BackSide });
  const matPocketSeat = new THREE.MeshStandardMaterial({ color: '#1b222d', metalness: 0.75, roughness: 0.44, side: THREE.DoubleSide });

  /** Crisp opaque dark cylindrical bore liner + optional bright chamfer rings along Z or custom direction vector */
  const addBoreLiner = (
    parent: THREE.Object3D,
    rMM: number,
    lenMM: number,
    xMM: number,
    yMM: number,
    zMM: number,
    opts?: { dir?: THREE.Vector3; chamferFront?: boolean; chamferRear?: boolean; segs?: number }
  ) => {
    const segs = opts?.segs ?? 22;
    const g = new THREE.Group();
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(rMM * MM, rMM * MM, lenMM * MM, segs, 1, true),
      matBoreDark
    );
    if (!opts?.dir) cyl.rotation.x = Math.PI / 2;
    g.add(cyl);
    const addChamfer = (sign: 1 | -1) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(rMM * 0.99 * MM, (rMM + 0.85) * MM, segs), matSteelChamfer);
      if (opts?.dir) {
        ring.rotation.x = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
        ring.position.y = sign * (lenMM * 0.5 + 0.05) * MM;
      } else {
        ring.position.z = sign * (lenMM * 0.5 + 0.05) * MM;
        if (sign < 0) ring.rotation.y = Math.PI;
      }
      g.add(ring);
    };
    if (opts?.chamferFront) addChamfer(1);
    if (opts?.chamferRear) addChamfer(-1);
    g.position.set(xMM * MM, yMM * MM, zMM * MM);
    if (opts?.dir) g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), opts.dir.clone().normalize());
    parent.add(g);
  };

  /** Machined circular seating recess / counter-pocket impression (spring seats, pin-head pockets, stop-button seats) */
  const addSeatPocket = (
    parent: THREE.Object3D,
    innerRMM: number,
    outerRMM: number,
    xMM: number,
    yMM: number,
    zMM: number,
    faceDir: 1 | -1 = 1
  ) => {
    const seat = new THREE.Mesh(
      new THREE.RingGeometry(innerRMM * MM, outerRMM * MM, 26),
      matPocketSeat
    );
    seat.position.set(xMM * MM, yMM * MM, (zMM + faceDir * 0.04) * MM);
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(outerRMM * MM, (outerRMM + 0.65) * MM, 26),
      matSteelChamfer
    );
    rim.position.set(xMM * MM, yMM * MM, (zMM + faceDir * 0.06) * MM);
    if (faceDir < 0) {
      seat.rotation.y = Math.PI;
      rim.rotation.y = Math.PI;
    }
    parent.add(seat, rim);
  };

  /** True 3D machined siphon/baffle cooling hole (trou sipon) with internal thread, brass divider vane & copper return tube */
  const addSiphonBaffleHole = (
    parent: THREE.Object3D,
    boreRMM: number,
    depthMM: number,
    xMM: number,
    yMM: number,
    mouthZMM: number,
    dirZ: 1 | -1,
    withGreenSeal = true
  ) => {
    const g = new THREE.Group();
    // Internal female helical pipe thread sleeve lining the real drilled pocket
    const threadLen = Math.max(4.5, depthMM * 0.82);
    addTappedHoleSleeve(g, boreRMM - 0.06, threadLen, 0, 0, -threadLen * 0.5, 1.337, {
      chamferMouth: false,
    });
    // Machined steel chamfer collar flush with mouth
    const chamfer = new THREE.Mesh(
      new THREE.RingGeometry(boreRMM * 0.84 * MM, (boreRMM + 0.85) * MM, 28),
      matSteelChamfer
    );
    chamfer.position.z = 0.06 * MM;
    g.add(chamfer);
    // Optional green elastomer thermal gasket ring seated inside lip (real O-ring, never a flat disc)
    if (withGreenSeal) {
      const seal = new THREE.Mesh(
        new THREE.TorusGeometry((boreRMM + 0.12) * MM, 0.42 * MM, 10, 28),
        matGreenBaffle
      );
      seal.position.z = -0.35 * MM;
      g.add(seal);
    }
    // Deep recessed coolant chamber backing at the bottom of the drilled hole
    const floor = new THREE.Mesh(new THREE.CircleGeometry(boreRMM * 0.92 * MM, 24), matCavityDark);
    floor.position.z = -(depthMM - 0.15) * MM;
    g.add(floor);
    const coolantPool = new THREE.Mesh(new THREE.CircleGeometry(boreRMM * 0.78 * MM, 24), matCoolingGlow);
    coolantPool.position.z = -(depthMM - 0.45) * MM;
    g.add(coolantPool);
    // Central vertical brass/bronze siphon divider vane (chicane) splitting supply & return channels
    const vaneH = Math.max(3.5, depthMM - 1.1);
    const vane = new THREE.Mesh(
      new THREE.BoxGeometry((boreRMM * 1.56) * MM, 0.92 * MM, vaneH * MM),
      matBronze
    );
    vane.position.z = -(depthMM - vaneH * 0.5 - 0.25) * MM;
    g.add(vane);
    // Concentric copper siphon return tube rising up the center of the divider vane
    const tubeH = Math.max(3.6, depthMM - 0.9);
    const tubeOuter = new THREE.Mesh(
      new THREE.CylinderGeometry((boreRMM * 0.34) * MM, (boreRMM * 0.34) * MM, tubeH * MM, 20, 1, true),
      matCopperSiphon
    );
    tubeOuter.rotation.x = Math.PI / 2;
    tubeOuter.position.z = -(depthMM - tubeH * 0.5 - 0.22) * MM;
    const tubeRim = new THREE.Mesh(
      new THREE.RingGeometry((boreRMM * 0.21) * MM, (boreRMM * 0.34) * MM, 20),
      matCopperSiphon
    );
    tubeRim.position.z = -0.95 * MM;
    const tubeInner = new THREE.Mesh(
      new THREE.CircleGeometry((boreRMM * 0.21) * MM, 18),
      matCavityDark
    );
    tubeInner.position.z = -0.97 * MM;
    g.add(tubeOuter, tubeRim, tubeInner);

    g.position.set(xMM * MM, yMM * MM, mouthZMM * MM);
    if (dirZ < 0) g.rotation.y = Math.PI;
    parent.add(g);
  };

  /** Build a flat rectangular plate shape with zero corner bevel for seamless flank joins */
  const createSharpRectShape = (hw: number, hh: number) => {
    const s = new THREE.Shape();
    s.moveTo(-hw, -hh);
    s.lineTo(hw, -hh);
    s.lineTo(hw, hh);
    s.lineTo(-hw, hh);
    s.closePath();
    return s;
  };

  // --- Shared Mold Dimensions (mm) ---
  const PLATE_W = 220;
  const PLATE_H = 270;
  const CLAMP_W = 264;
  const PILLAR_X = 84;
  const PILLAR_Y = 108;
  const BOLT_X = 62;
  const BOLT_Y = 114;
  const CASE_HW = 39.0;
  const CASE_HH = 81.0;
  const CASE_R = 12.5;
  const CASE_WALL = 1.8;
  const CASE_DEPTH = 11.2;

  // --- Scene Hierarchy ---
  const moldRoot = new THREE.Group();
  moldRoot.name = 'cm01Root';
  scene.add(moldRoot);

  const frontBoltsGroup = new THREE.Group();
  const frontBoltOnlyGroup = new THREE.Group();
  const frontWashersGroup = new THREE.Group();
  frontBoltsGroup.add(frontBoltOnlyGroup, frontWashersGroup);

  const topClampGroup = new THREE.Group();
  const locatingRingGroup = new THREE.Group();
  const locRingBoltsGroup = new THREE.Group();
  const locRingBodyGroup = new THREE.Group();
  const sprueBushingGroup = new THREE.Group();
  locatingRingGroup.add(locRingBoltsGroup, locRingBodyGroup, sprueBushingGroup);

  const cavityPlateGroup = new THREE.Group();
  const eyeBoltGroup = new THREE.Group();
  const hornPinsGroup = new THREE.Group();
  cavityPlateGroup.add(eyeBoltGroup, hornPinsGroup);

  const safetyStrapGroup = new THREE.Group();
  const safetyStrapBolts: THREE.Object3D[] = [];
  const eyeBoltBGroup = new THREE.Group();
  const connectorBoxGroup = new THREE.Group();
  cavityPlateGroup.add(connectorBoxGroup);
  const topLatchGroup = new THREE.Group();
  const topLatchArmPivot = new THREE.Group();
  const ejGuidePinsGroup = new THREE.Group();
  const ejGuideBushingsGroup = new THREE.Group();
  const liftersGroup = new THREE.Group();
  const lifterUnits: { group: THREE.Group; sx: -1 | 1 }[] = [];
  const LIFTER_ANGLE = THREE.MathUtils.degToRad(8.0);
  const LIFTER_TAN = Math.tan(LIFTER_ANGLE);

  const guideBushingsGroup = new THREE.Group();
  const sliderTopGroup = new THREE.Group();
  const topSliderBodyGroup = new THREE.Group();
  const topSliderGibGroup = new THREE.Group();
  const topSliderWedgeGroup = new THREE.Group();
  const topSliderBoltsGroup = new THREE.Group();
  sliderTopGroup.add(topSliderBodyGroup, topSliderGibGroup, topSliderWedgeGroup, topSliderBoltsGroup);

  const sliderRightGroup = new THREE.Group();
  const sliderLeftGroup = new THREE.Group();
  const coolingFittingsGroup = new THREE.Group(); // A-side plugs/nipples (stay aligned with CAV-A)
  const coolingFittingsB = new THREE.Group();     // B-side plugs/nipples (parented to bSideMaster / CORE-B!)
  const moldedCaseGroup = new THREE.Group();
  const aSideMaster = new THREE.Group();
  const bSideMaster = new THREE.Group();
  const corePlateGroup = new THREE.Group();
  corePlateGroup.add(eyeBoltBGroup);
  const guidePillarsGroup = new THREE.Group();
  const wearPadsGroup = new THREE.Group();        // Yellow parting-face return pads on CORE-B
  const yellowSpringsGroup = new THREE.Group();   // Blue helical return coil springs (strictly between SUPP-P & EJECT-RET)
  const supportPlateGroup = new THREE.Group();
  const supportPillarGroup = new THREE.Group();
  supportPlateGroup.add(supportPillarGroup);

  const risersGroup = new THREE.Group();
  const riserRightGroup = new THREE.Group();
  const riserLeftGroup = new THREE.Group();
  const shotCounterGroup = new THREE.Group();
  const limitSwitchGroup = new THREE.Group();
  riserRightGroup.add(shotCounterGroup);
  riserLeftGroup.add(limitSwitchGroup);
  risersGroup.add(riserRightGroup, riserLeftGroup);

  const dateStampGroup = new THREE.Group();
  corePlateGroup.add(dateStampGroup);

  const ejectorBoxGroup = new THREE.Group();
  const ejPlateGroup = new THREE.Group();
  const ejRetainerGroup = new THREE.Group();
  ejRetainerGroup.add(ejGuideBushingsGroup);
  const ejRetainerBoltsGroup = new THREE.Group();
  const ejStopButtonsGroup = new THREE.Group();
  const ejectorPinsGroup = new THREE.Group();
  const ejPinsOnlyGroup = new THREE.Group();
  const returnPinsGroup = new THREE.Group();
  ejectorPinsGroup.add(ejPinsOnlyGroup, returnPinsGroup);
  ejectorBoxGroup.add(ejPlateGroup, ejRetainerGroup, ejRetainerBoltsGroup, ejStopButtonsGroup, ejectorPinsGroup, liftersGroup);

  const rearClampGroup = new THREE.Group();
  const rearBoltsGroup = new THREE.Group();
  const rearBoltOnlyGroup = new THREE.Group();
  const rearWashersGroup = new THREE.Group();
  rearBoltsGroup.add(rearBoltOnlyGroup, rearWashersGroup);

  aSideMaster.add(
    frontBoltsGroup, topClampGroup, locatingRingGroup, cavityPlateGroup,
    guideBushingsGroup, sliderTopGroup, sliderRightGroup, sliderLeftGroup,
    coolingFittingsGroup, safetyStrapGroup, topLatchGroup
  );
  moldRoot.add(aSideMaster, moldedCaseGroup, bSideMaster);
  bSideMaster.add(
    corePlateGroup, coolingFittingsB, guidePillarsGroup, wearPadsGroup,
    yellowSpringsGroup, supportPlateGroup, risersGroup, ejGuidePinsGroup,
    ejectorBoxGroup, rearClampGroup, rearBoltsGroup
  );

  const frontBoltMeshes: THREE.Object3D[] = [];
  const rearBoltMeshes: THREE.Object3D[] = [];
  const locRingBoltMeshes: THREE.Object3D[] = [];
  const topSliderBoltMeshes: THREE.Object3D[] = [];
  const ejRetBoltMeshes: THREE.Object3D[] = [];
  const hornPinUnits: { group: THREE.Group; dir: THREE.Vector3 }[] = [];

  // =========================================================================
  // 1. INDUSTRIAL HORIZONTAL INJECTION MOLDING PRESS (Ref frames 00:05–00:09!)
  // =========================================================================
  const pressGroup = new THREE.Group();
  pressGroup.visible = false;
  // Fixed platen (A-side inner face flush with CLAMP-A Z=70.8 mm -> 1.416!) & Moving platen (inner face flush with CLAMP-B Z=-153.2 mm -> -3.064!)
  const fixedPlaten = new THREE.Mesh(new THREE.BoxGeometry(8.8, 7.6, 0.9), matPressGray);
  fixedPlaten.position.set(0, 0, 1.87);
  const movingPlaten = new THREE.Mesh(new THREE.BoxGeometry(8.8, 7.6, 0.9), matPressGray);
  movingPlaten.position.set(0, 0, -3.514);
  // Safety yellow warning decals on fixed platen flank (ref 00:05!)
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), matSafetyDecal);
  decal.rotation.y = Math.PI / 2;
  decal.position.set(4.42, 0.9, 1.88);
  // 4 huge polished chrome tie bars spanning both platens
  const tieCoords: [number, number][] = [[-3.7, -3.0], [3.7, -3.0], [-3.7, 3.0], [3.7, 3.0]];
  tieCoords.forEach(([tx, ty]) => {
    const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 12.2, 20), matChromePin);
    tb.rotation.x = Math.PI / 2;
    tb.position.set(tx, ty, -1.6);
    pressGroup.add(tb);
  });
  // Industrial green lower machine bed & cyan cooling hoses underneath (ref 00:06, 00:08!)
  const pressBed = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.7, 11.4), matPressBedGreen);
  pressBed.position.set(0, -3.55, -1.5);
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.4, -2.1, -0.4),
    new THREE.Vector3(2.65, -2.75, -0.9),
    new THREE.Vector3(2.35, -3.15, -1.8),
  ]);
  const coolHose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 18, 0.085, 10, false), matCoolingGlow);
  const hoseCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.4, -2.1, -0.4),
    new THREE.Vector3(-2.65, -2.75, -0.9),
    new THREE.Vector3(-2.35, -3.15, -1.8),
  ]);
  const coolHoseL = new THREE.Mesh(new THREE.TubeGeometry(hoseCurveL, 18, 0.085, 10, false), matCoolingGlow);
  // Hydraulic Press KO Ejector Rod (Ø25.4 chrome shaft + M20 threaded nose tip aligned coaxially with CLAMP-B KO Ø30 bore!)
  const koRodGroup = new THREE.Group();
  const koShaft = new THREE.Mesh(new THREE.CylinderGeometry(12.7 * MM, 12.7 * MM, 98 * MM, 26), matChromePin);
  koShaft.rotation.x = Math.PI / 2;
  koShaft.position.set(0, 24 * MM, -202.2 * MM); // ends flush at movingPlaten inner face (-153.2 mm) at rest
  const koNose = buildHelicalPipeThread(9.8, 9.6, 18.0, 2.0, matThreadSteel);
  koNose.position.set(0, 24 * MM, -153.2 * MM); // protrudes forward into M20 EJECT-PLT socket on stroke
  const koTipCap = new THREE.Mesh(new THREE.CircleGeometry(7.2 * MM, 20), matCavityDark);
  koTipCap.position.set(0, 24 * MM, -135.2 * MM);
  koRodGroup.add(koShaft, koNose, koTipCap);
  pressGroup.add(fixedPlaten, movingPlaten, decal, pressBed, coolHose, coolHoseL, koRodGroup);

  // 8 vivid blue hydraulic mold clamp straps locking BOTH sides of BOTH clamping plates onto platens (ref 00:05!)
  const blueClamps: THREE.Group[] = [];
  const clampSpecs: { x: number; y: number; z: number; side: -1 | 1; sideZ: -1 | 1 }[] = [
    { x: 2.75, y: 1.45, z: 1.15, side: 1, sideZ: 1 },
    { x: 2.75, y: -1.45, z: 1.15, side: 1, sideZ: 1 },
    { x: -2.75, y: 1.45, z: 1.15, side: -1, sideZ: 1 },
    { x: -2.75, y: -1.45, z: 1.15, side: -1, sideZ: 1 },
    { x: 2.75, y: 1.45, z: -2.85, side: 1, sideZ: -1 },
    { x: 2.75, y: -1.45, z: -2.85, side: 1, sideZ: -1 },
    { x: -2.75, y: 1.45, z: -2.85, side: -1, sideZ: -1 },
    { x: -2.75, y: -1.45, z: -2.85, side: -1, sideZ: -1 },
  ];
  clampSpecs.forEach((cs) => {
    const cg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.92), matBluePlug);
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.15, 12), matChromePin);
    stud.rotation.x = Math.PI / 2;
    stud.position.set(cs.side * 0.12, 0, cs.sideZ * 0.08);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.18, 6), matBushingDark);
    nut.rotation.x = Math.PI / 2;
    nut.position.set(cs.side * 0.12, 0, cs.sideZ * -0.52); // Seated flush on exposed outer face of clamp strap!
    cg.add(body, stud, nut);
    cg.position.set(cs.x, cs.y, cs.z);
    pressGroup.add(cg);
    blueClamps.push(cg);
  });

  // Overhead forged DIN crane hook & sheave pulley block — oriented in YZ plane to engage flush INSIDE the M10 eye-bolt ring (Z = 22.7 mm = 0.454)!
  const craneHookGroup = new THREE.Group();
  const hookZ = 22.7 * MM; // Exact mold CoG & eye-bolt center Z = 0.454

  // Rounded chamfered orange pulley block cheek plates
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-0.24, -0.34);
  cheekShape.quadraticCurveTo(-0.28, -0.34, -0.28, -0.22);
  cheekShape.lineTo(-0.24, 0.32);
  cheekShape.quadraticCurveTo(-0.20, 0.48, 0.0, 0.48);
  cheekShape.quadraticCurveTo(0.20, 0.48, 0.24, 0.32);
  cheekShape.lineTo(0.28, -0.22);
  cheekShape.quadraticCurveTo(0.28, -0.34, 0.24, -0.34);
  cheekShape.closePath();
  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  for (const sx of [-1, 1] as const) {
    const cheek = new THREE.Mesh(cheekGeo, matCraneOrange);
    cheek.rotation.y = Math.PI / 2;
    cheek.position.set(sx > 0 ? 0.125 : -0.20, 4.46, hookZ);
    cheek.castShadow = true;
    craneHookGroup.add(cheek);
  }

  // Dark steel grooved sheave pulley wheel + center axle pin + bottom swivel crosshead
  const sheaveWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 28), matBushingDark);
  sheaveWheel.rotation.z = Math.PI / 2;
  sheaveWheel.position.set(0, 4.62, hookZ);
  const sheavePin = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.48, 18), matChromePin);
  sheavePin.rotation.z = Math.PI / 2;
  sheavePin.position.set(0, 4.62, hookZ);
  const bottomCross = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.26), matBushingDark);
  bottomCross.position.set(0, 4.18, hookZ);
  const swivelNut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.16, 20), matSliderSteel);
  swivelNut.position.set(0, 4.02, hookZ);
  const swivelNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.092, 0.18, 20), matBushingDark);
  swivelNeck.position.set(0, 3.88, hookZ);
  craneHookGroup.add(sheaveWheel, sheavePin, bottomCross, swivelNut, swivelNeck);

  // Dual vertical steel hoist wire ropes rising from pulley grooves
  for (const sz of [-0.19, 0.19]) {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 3.8, 10), matBushingDark);
    cable.position.set(0, 6.52, hookZ + sz);
    craneHookGroup.add(cable);
  }

  // Variable-section forged DIN 15401 steel hook spine in YZ plane (wraps cleanly around eye-bolt top bar at Y=3.480, r=0.096, Z=hookZ!)
  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 3.96, hookZ),          // Top shank inside swivel neck
    new THREE.Vector3(0, 3.84, hookZ - 0.02),   // Swivel shoulder transition
    new THREE.Vector3(0, 3.71, hookZ - 0.14),   // Upper neck curving cleanly behind eye-bolt
    new THREE.Vector3(0, 3.50, hookZ - 0.225),  // Heavy forged back spine (clears ring back Z=hookZ-0.096)
    new THREE.Vector3(0, 3.33, hookZ - 0.15),   // Lower back bend rounding underneath eye-bolt
    new THREE.Vector3(0, 3.305, hookZ),         // Saddle seated beneath inner top arch (Y=3.384)
    new THREE.Vector3(0, 3.33, hookZ + 0.15),   // Exiting cleanly out the front of the eye-bolt opening
    new THREE.Vector3(0, 3.50, hookZ + 0.25),   // Upward front bowl wrapping outside ring front
    new THREE.Vector3(0, 3.69, hookZ + 0.22),   // Tapered rounded forged tip angled inward to latch
  ]);
  const hSegs = 48;
  const hRad = 20;
  const hFrames = hookCurve.computeFrenetFrames(hSegs, false);
  const hPos: number[] = [];
  const hIdx: number[] = [];
  const _hPt = new THREE.Vector3();
  const _hTmp = new THREE.Vector3();
  for (let i = 0; i <= hSegs; i++) {
    const u = i / hSegs;
    hookCurve.getPointAt(u, _hPt);
    // Heavy forged belly around the saddle (u = 0.35..0.68), tapering smoothly to a rounded forged dome tip
    let baseR: number;
    if (u < 0.72) {
      baseR = THREE.MathUtils.lerp(0.068, 0.080, Math.sin((u / 0.72) * Math.PI));
    } else if (u < 0.94) {
      baseR = THREE.MathUtils.lerp(0.068, 0.032, (u - 0.72) / 0.22);
    } else {
      const tipT = (u - 0.94) / 0.06;
      baseR = 0.032 * Math.sqrt(Math.max(0, 1 - tipT * tipT));
    }
    for (let j = 0; j <= hRad; j++) {
      const th = (j / hRad) * Math.PI * 2;
      const cx = Math.cos(th);
      const cy = Math.sin(th);
      _hTmp.copy(_hPt)
        .addScaledVector(hFrames.normals[i], cx * baseR)
        .addScaledVector(hFrames.binormals[i], cy * baseR * 1.12); // Slightly elliptical forged cross-section
      hPos.push(_hTmp.x, _hTmp.y, _hTmp.z);
    }
  }
  const hRow = hRad + 1;
  for (let i = 0; i < hSegs; i++) {
    for (let j = 0; j < hRad; j++) {
      const a = i * hRow + j;
      // Outward-facing CCW winding: (dP/dth) x T points radially outward (+R)
      hIdx.push(a, a + 1, a + hRow, a + 1, a + hRow + 1, a + hRow);
    }
  }
  const forgedHookGeo = new THREE.BufferGeometry();
  forgedHookGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
  forgedHookGeo.setIndex(hIdx);
  forgedHookGeo.computeVertexNormals();
  const forgedHookMesh = new THREE.Mesh(forgedHookGeo, matBushingDark);
  forgedHookMesh.castShadow = true;
  craneHookGroup.add(forgedHookMesh);

  // Spring-loaded stainless steel safety latch closing the hook mouth
  const latchStart = new THREE.Vector3(0, 3.80, hookZ - 0.065);
  const latchEnd = new THREE.Vector3(0, 3.66, hookZ + 0.20);
  const latchLen = latchStart.distanceTo(latchEnd);
  const latchBar = new THREE.Mesh(new THREE.BoxGeometry(0.052, latchLen, 0.018), matChromePin);
  latchBar.position.copy(latchStart).add(latchEnd).multiplyScalar(0.5);
  latchBar.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    latchEnd.clone().sub(latchStart).normalize()
  );
  const latchPin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.11, 10), matBronze);
  latchPin.rotation.z = Math.PI / 2;
  latchPin.position.copy(latchStart);
  craneHookGroup.add(latchBar, latchPin);

  pressGroup.add(craneHookGroup);
  scene.add(pressGroup);

  // =========================================================================
  // 3. A-SIDE: CAVITY PLATE (True LKM/HASCO Bores, Tapped Holes, Heel Blocks & Cooling)
  // =========================================================================
  // CAV-A core body (|X| <= 98 mm) with real top U-notch for the M10×1.5 eye-bolt tapped cap block + X-extruded flank cooling blocks!
  const CAV_SPLIT_X = 98.0;
  const EYE_NOTCH_HX = 14.0;
  const EYE_NOTCH_BOT_Y = 117.2;
  const cavShape = new THREE.Shape();
  cavShape.moveTo(-CAV_SPLIT_X * MM, -PLATE_H * 0.5 * MM);
  cavShape.lineTo( CAV_SPLIT_X * MM, -PLATE_H * 0.5 * MM);
  cavShape.lineTo( CAV_SPLIT_X * MM,  PLATE_H * 0.5 * MM);
  cavShape.lineTo( EYE_NOTCH_HX * MM,  PLATE_H * 0.5 * MM);
  cavShape.lineTo( EYE_NOTCH_HX * MM,  EYE_NOTCH_BOT_Y * MM);
  cavShape.lineTo(-EYE_NOTCH_HX * MM,  EYE_NOTCH_BOT_Y * MM);
  cavShape.lineTo(-EYE_NOTCH_HX * MM,  PLATE_H * 0.5 * MM);
  cavShape.lineTo(-CAV_SPLIT_X * MM,  PLATE_H * 0.5 * MM);
  cavShape.closePath();
  cavShape.holes.push(createRoundedRectPath(0, 0, CASE_HW * MM, CASE_HH * MM, CASE_R * MM));
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      cavShape.holes.push(createCirclePath(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 12.6 * MM)); // Guide bushing bores
      cavShape.holes.push(createCirclePath(sx * BOLT_X * MM, sy * BOLT_Y * MM, 6.4 * MM));     // M12 tapped holes
    }
  }
  for (const sy of [-1, 1]) {
    cavShape.holes.push(createCirclePath(-72 * MM, sy * 92 * MM, 4.6 * MM, 24));              // Real drilled siphon riser holes
  }
  const cavGeo = new THREE.ExtrudeGeometry(cavShape, { depth: 45.4 * MM, bevelEnabled: false });
  const cavMesh = new THREE.Mesh(cavGeo, matAPlate);
  cavMesh.castShadow = true;
  cavMesh.receiveShadow = true;
  cavityPlateGroup.add(cavMesh);

  // Seamless Y-extruded top center cap block carrying a REAL OPEN M10×1.5 internally threaded eye-bolt bore (filetage intérieur / taraudage)!
  const eyeCapShape = new THREE.Shape();
  eyeCapShape.moveTo(-EYE_NOTCH_HX * MM, -45.4 * MM);
  eyeCapShape.lineTo( EYE_NOTCH_HX * MM, -45.4 * MM);
  eyeCapShape.lineTo( EYE_NOTCH_HX * MM,  0);
  eyeCapShape.lineTo(-EYE_NOTCH_HX * MM,  0);
  eyeCapShape.closePath();
  eyeCapShape.holes.push(createCirclePath(0, -22.7 * MM, 5.18 * MM, 32)); // Real open Ø10.36 mm drilled hole!
  const eyeCapDepthMM = PLATE_H * 0.5 - EYE_NOTCH_BOT_Y; // 20.0 mm deep
  const eyeCapMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(eyeCapShape, { depth: eyeCapDepthMM * MM, bevelEnabled: false }),
    matAPlate
  );
  eyeCapMesh.rotation.x = -Math.PI / 2;
  eyeCapMesh.position.set(0, EYE_NOTCH_BOT_Y * MM, 0);
  eyeCapMesh.castShadow = true;
  eyeCapMesh.receiveShadow = true;
  cavityPlateGroup.add(eyeCapMesh);

  // Internal female helical M10×1.5 tapped bore sleeve (filetage intérieur) + bright chamfered mouth collar!
  const eyeHoleMouthRing = new THREE.Mesh(
    new THREE.RingGeometry(5.16 * MM, 7.2 * MM, 32),
    matSteelChamfer
  );
  eyeHoleMouthRing.rotation.x = -Math.PI / 2;
  eyeHoleMouthRing.position.set(0, (PLATE_H * 0.5 + 0.08) * MM, 22.7 * MM);
  cavityPlateGroup.add(eyeHoleMouthRing);

  const eyeHoleSpotface = new THREE.Mesh(
    new THREE.RingGeometry(7.2 * MM, 12.6 * MM, 32),
    new THREE.MeshStandardMaterial({ color: '#2b3340', metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide })
  );
  eyeHoleSpotface.rotation.x = -Math.PI / 2;
  eyeHoleSpotface.position.set(0, (PLATE_H * 0.5 + 0.05) * MM, 22.7 * MM);
  cavityPlateGroup.add(eyeHoleSpotface);

  addTappedHoleSleeve(cavityPlateGroup, 5.16, 16.0, 0, PLATE_H * 0.5 - 8.0, 22.7, 1.5, {
    axis: 'y',
    chamferMouth: true,
    mouthSide: 1,
  });
  const eyeHoleBottom = new THREE.Mesh(new THREE.CircleGeometry(5.20 * MM, 28), matCavityDark);
  eyeHoleBottom.rotation.x = -Math.PI / 2;
  eyeHoleBottom.position.set(0, 118.6 * MM, 22.7 * MM);
  cavityPlateGroup.add(eyeHoleBottom);

  // Seamless X-extruded flank blocks (12 mm deep) carrying REAL open drilled circular cooling ports at (y=±92, z=28)
  const cavFlankThick = PLATE_W * 0.5 - CAV_SPLIT_X;
  const cavFlankShape = createSharpRectShape(22.7 * MM, PLATE_H * 0.5 * MM);
  for (const sy of [-1, 1]) {
    cavFlankShape.holes.push(createCirclePath(-(28.0 - 22.7) * MM, sy * 92 * MM, 6.35 * MM, 28));
  }
  const cavFlankGeo = new THREE.ExtrudeGeometry(cavFlankShape, { depth: cavFlankThick * MM, bevelEnabled: false });
  for (const side of [-1, 1] as const) {
    const flank = new THREE.Mesh(cavFlankGeo, matAPlate);
    flank.rotation.y = Math.PI / 2;
    flank.position.set((side === 1 ? CAV_SPLIT_X : -PLATE_W * 0.5) * MM, 0, 22.7 * MM);
    flank.castShadow = true;
    flank.receiveShadow = true;
    cavityPlateGroup.add(flank);
  }

  // Hardened steel heel/locking blocks + machined side guide gib rails for all 3 cam sliders
  const addHeelBlock = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const hb = new THREE.Mesh(new THREE.BoxGeometry(w * MM, h * MM, d * MM), matBushingDark);
    hb.position.set(x * MM, y * MM, z * MM);
    hb.castShadow = true;
    cavityPlateGroup.add(hb);
  };
  addHeelBlock(66, 10, 14, 0, 129, 8);     // Top slider S-1 heel block (7 mm radial stroke clearance inside PLATE_H/2=135!)
  addHeelBlock(8, 38, 24, -36, 100, 13);   // Top slider left guide rail (gib)
  addHeelBlock(8, 38, 24, 36, 100, 13);    // Top slider right guide rail (gib)
  addHeelBlock(10, 100, 22, 79, -4, 12);   // Right slider heel block (8 mm radial stroke clearance inside PLATE_W/2=96!)
  addHeelBlock(24, 8, 20, 56, 48, 11);     // Right slider upper guide rail
  addHeelBlock(24, 8, 20, 56, -56, 11);    // Right slider lower guide rail
  addHeelBlock(10, 80, 22, -75, 12, 12);   // Left slider heel block (8 mm radial stroke clearance inside -PLATE_W/2=-96!)
  addHeelBlock(20, 8, 20, -54, 54, 11);    // Left slider upper guide rail
  addHeelBlock(20, 8, 20, -54, -30, 11);   // Left slider lower guide rail

  // Real 20° angled chrome guide (horn) pins oriented by true unit direction vectors + coaxial base retaining collars!
  const addHornPin = (x: number, y: number, z: number, dir: [number, number, number]) => {
    const vDir = new THREE.Vector3(...dir).normalize();
    const hpGroup = new THREE.Group();
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(4.8 * MM, 4.8 * MM, 42 * MM, 18), matChromePin);
    pin.position.set(x * MM, y * MM, z * MM);
    pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vDir);
    hpGroup.add(pin);
    // Coaxial bronze retaining collar anchored right at the pin base inside CAV-A (never tilted off-axis!)
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(7.2 * MM, 7.2 * MM, 4.2 * MM, 18), matBronze);
    const basePos = new THREE.Vector3(x * MM, y * MM, z * MM).addScaledVector(vDir, -19 * MM);
    collar.position.copy(basePos);
    collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vDir);
    hpGroup.add(collar);
    hornPinsGroup.add(hpGroup);
    hornPinUnits.push({ group: hpGroup, dir: vDir });
  };
  const S20 = Math.sin(THREE.MathUtils.degToRad(20));
  const C20 = Math.cos(THREE.MathUtils.degToRad(20));
  addHornPin(0, 102, 16, [0, S20, -C20]);       // Top S-1 true +20° outward in +Y toward parting plane
  addHornPin(54, -4, 16, [S20, 0, -C20]);       // Right slider true +20° outward in +X
  addHornPin(-52, 14, 16, [-S20, 0, -C20]);     // Left slider true -20° outward in -X

  // Real 20° angled mounting bores & bronze-collar counterbore seats inside CAV-A for all 3 horn pins!
  for (const [px, py, pz, d] of [
    [0, 102, 16, [0, S20, -C20]],
    [54, -4, 16, [S20, 0, -C20]],
    [-52, 14, 16, [-S20, 0, -C20]],
  ] as [number, number, number, [number, number, number]][]) {
    const vD = new THREE.Vector3(...d).normalize();
    const mountCenter = new THREE.Vector3(px, py, pz).addScaledVector(vD, -14);
    addBoreLiner(cavityPlateGroup, 5.05, 22.0, mountCenter.x, mountCenter.y, mountCenter.z, { dir: vD, chamferFront: true, chamferRear: true, segs: 20 });
    const collarSeat = new THREE.Mesh(new THREE.RingGeometry(5.05 * MM, 7.6 * MM, 20), matSteelChamfer);
    const seatPos = new THREE.Vector3(px, py, pz).addScaledVector(vD, -21.1);
    collarSeat.position.set(seatPos.x * MM, seatPos.y * MM, seatPos.z * MM);
    collarSeat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), vD.clone().negate());
    cavityPlateGroup.add(collarSeat);
  }

  // Precision-machined Hardened NAK80 Cavity Insert Block ("Bloc Empreinte") frame with 4× flush M5 bolts at parting line
  const cavInsertShape = createRoundedRectShape((CASE_HW + 7.5) * MM, (CASE_HH + 7.5) * MM, (CASE_R + 3.0) * MM);
  cavInsertShape.holes.push(createRoundedRectPath(0, 0, CASE_HW * MM, CASE_HH * MM, CASE_R * MM));
  const cavInsertFrame = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cavInsertShape, { depth: 0.45 * MM, bevelEnabled: true, bevelThickness: 0.12 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  cavInsertFrame.position.z = -0.18 * MM; // Crisp shut-off land flush around the parting line (Z = 0.0..+0.39 mm)
  cavInsertFrame.castShadow = true;
  cavInsertFrame.receiveShadow = true;
  cavityPlateGroup.add(cavInsertFrame);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const insBolt = buildHelicalBolt(3.4, 2.2, 1.8, 10, 0.8);
    insBolt.position.set(sx * (CASE_HW + 4.2) * MM, sy * (CASE_HH + 3.6) * MM, -0.05 * MM);
    cavityPlateGroup.add(insBolt);
  }

  // Real 1.5° Drafted Mirror-Polished Cavity Side-Wall Liner + 1.0 mm Bottom Corner Fillet (lofted inward normals!)
  {
    const sampleRoundedRect = (hw: number, hh: number, r: number, segPerCorner = 12): [number, number][] => {
      const pts: [number, number][] = [];
      const corners: [number, number, number][] = [
        [ hw - r,  hh - r, 0],
        [-hw + r,  hh - r, Math.PI * 0.5],
        [-hw + r, -hh + r, Math.PI],
        [ hw - r, -hh + r, Math.PI * 1.5],
      ];
      for (const [cx, cy, a0] of corners) {
        for (let i = 0; i <= segPerCorner; i++) {
          const a = a0 + (i / segPerCorner) * Math.PI * 0.5;
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
      }
      return pts;
    };
    const draftTan = Math.tan(THREE.MathUtils.degToRad(1.5));
    const rings: { z: number; inset: number }[] = [
      { z: 0.0,  inset: 0.0 },
      { z: 10.0, inset: 10.0 * draftTan },
      { z: 10.5, inset: 10.0 * draftTan + 0.14 },
      { z: 10.9, inset: 10.0 * draftTan + 0.44 },
      { z: 11.2, inset: 10.0 * draftTan + 0.92 },
    ];
    const perRing = 4 * 13;
    const wPos: number[] = [];
    const wIdx: number[] = [];
    for (const ring of rings) {
      const pts = sampleRoundedRect(CASE_HW - ring.inset, CASE_HH - ring.inset, Math.max(2.0, CASE_R - ring.inset));
      for (const [px, py] of pts) {
        wPos.push(px * MM, py * MM, ring.z * MM);
      }
    }
    for (let r = 0; r < rings.length - 1; r++) {
      for (let i = 0; i < perRing; i++) {
        const iNext = (i + 1) % perRing;
        const a = r * perRing + i;
        const b = r * perRing + iNext;
        const c = (r + 1) * perRing + i;
        const d = (r + 1) * perRing + iNext;
        // Inward-facing winding so cavity inner walls catch specular studio reflections
        wIdx.push(a, c, b, b, c, d);
      }
    }
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    wallGeo.setIndex(wIdx);
    wallGeo.computeVertexNormals();
    const cavWallLiner = new THREE.Mesh(wallGeo, matMirrorCavity);
    cavityPlateGroup.add(cavWallLiner);
  }

  // Authentic Upper-Left Pro Smartphone Camera Island (consistent across CAV-A pocket, CORE-B boss & clear case!)
  const CAM_X = -14.5;
  const CAM_Y = 53.0;
  const CAM_HW = 19.6;
  const CAM_HH = 20.4;
  const CAM_R = 7.8;
  const CAM_IN_HW = CAM_HW - 2.2;
  const CAM_IN_HH = CAM_HH - 2.2;
  const CAM_IN_R = CAM_R - 2.0;
  const LENS_CORES: [number, number, number][] = [
    [-23.2, 62.0, 5.5],
    [-23.2, 44.0, 5.5],
    [ -6.8, 53.0, 5.5],
  ];
  const FLASH_POS: [number, number, number] = [-6.8, 65.5, 2.7];
  const LIDAR_POS: [number, number, number] = [-6.8, 40.5, 2.5];

  const cavFloorFrontShape = createRoundedRectShape((CASE_HW + 2) * MM, (CASE_HH + 2) * MM, CASE_R * MM);
  cavFloorFrontShape.holes.push(createRoundedRectPath(CAM_X * MM, CAM_Y * MM, CAM_HW * MM, CAM_HH * MM, CAM_R * MM));
  const cavFloorFront = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cavFloorFrontShape, { depth: 2.0 * MM, bevelEnabled: false }),
    matMirrorCavity
  );
  cavFloorFront.position.z = CASE_DEPTH * MM; // Z = 11.2..13.2 mm
  const cavFloor = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape((CASE_HW + 2) * MM, (CASE_HH + 2) * MM, CASE_R * MM), { depth: 30.8 * MM, bevelEnabled: false }),
    matMirrorCavity
  );
  cavFloor.position.z = (CASE_DEPTH + 2.0) * MM; // Z = 13.2..44.0 mm
  // Hardened dark-steel Camera Island Sub-Insert Pocket Plate inside Z = 13.15 mm + 5 optical kiss-off rings!
  const camPocketPlate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape((CAM_HW - 0.1) * MM, (CAM_HH - 0.1) * MM, (CAM_R - 0.1) * MM), { depth: 0.45 * MM, bevelEnabled: false }),
    matBushingDark
  );
  camPocketPlate.position.set(CAM_X * MM, CAM_Y * MM, (CASE_DEPTH + 1.65) * MM);
  cavityPlateGroup.add(cavFloorFront, cavFloor, camPocketPlate);
  for (const [lx, ly, lr] of [...LENS_CORES, FLASH_POS, LIDAR_POS]) {
    const kissRing = new THREE.Mesh(new THREE.RingGeometry((lr - 0.55) * MM, (lr + 1.2) * MM, 28), matSteelChamfer);
    kissRing.rotation.y = Math.PI;
    kissRing.position.set(lx * MM, ly * MM, (CASE_DEPTH + 1.60) * MM);
    const kissPad = new THREE.Mesh(new THREE.CircleGeometry((lr - 0.55) * MM, 24), matMirrorCavity);
    kissPad.rotation.y = Math.PI;
    kissPad.position.set(lx * MM, ly * MM, (CASE_DEPTH + 1.58) * MM);
    cavityPlateGroup.add(kissRing, kissPad);
  }
  addBoreLiner(cavityPlateGroup, 3.2, 30.8, 0, 0, CASE_DEPTH + 17.4, { chamferFront: true, chamferRear: true, segs: 20 });
  addSeatPocket(cavityPlateGroup, 5.2, 15.6, 0, 0, CASE_DEPTH + 32.8, 1);

  // 4× Tactile Side-Button Molding Pockets + Bottom USB-C & Dual Speaker Recesses inside CAV-A walls!
  for (const [bx, by, bh] of [[-CASE_HW + 0.12, 36, 10], [-CASE_HW + 0.12, 18, 12], [-CASE_HW + 0.12, 2, 12], [CASE_HW - 0.12, 18, 18]]) {
    const sideSign = bx < 0 ? -1 : 1;
    const btnPocket = new THREE.Mesh(new THREE.BoxGeometry(1.5 * MM, bh * MM, 3.4 * MM), matCavityDark);
    btnPocket.position.set((bx + sideSign * 0.65) * MM, by * MM, 5.0 * MM);
    const btnRim = new THREE.Mesh(new THREE.BoxGeometry(0.25 * MM, (bh + 1.4) * MM, 4.6 * MM), matSteelChamfer);
    btnRim.position.set((bx - sideSign * 0.06) * MM, by * MM, 5.0 * MM);
    cavityPlateGroup.add(btnPocket, btnRim);
  }
  // Bottom charging port (USB-C) & dual speaker shut-off pockets
  for (const [ux, uw] of [[0, 10.6], [-18, 9.0], [18, 9.0]] as [number, number][]) {
    const portPocket = new THREE.Mesh(new THREE.BoxGeometry(uw * MM, 1.8 * MM, 3.6 * MM), matCavityDark);
    portPocket.position.set(ux * MM, -(CASE_HH + 0.45) * MM, 5.0 * MM);
    cavityPlateGroup.add(portPocket);
  }
  // Trapezoidal fan-gate channel & side cold-slug riser pocket strictly on solid CAV-A parting land (NO floating pipes inside open cavity!)
  const cavFanGateShape = new THREE.Shape();
  cavFanGateShape.moveTo(-49.2 * MM, -46.2 * MM);
  cavFanGateShape.lineTo(-39.0 * MM, -48.6 * MM);
  cavFanGateShape.lineTo(-39.0 * MM, -39.4 * MM);
  cavFanGateShape.lineTo(-49.2 * MM, -41.8 * MM);
  cavFanGateShape.closePath();
  const cavFanGate = new THREE.Mesh(new THREE.ExtrudeGeometry(cavFanGateShape, { depth: 0.9 * MM, bevelEnabled: false }), matCavityDark);
  cavFanGate.position.z = -0.05 * MM;
  const cavSideSlug = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 1.2 * MM, 18), matCavityDark);
  cavSideSlug.rotation.x = Math.PI / 2;
  cavSideSlug.position.set(-49.2 * MM, -44 * MM, 0.5 * MM);
  // End-of-fill precision micro Air-Vent Channels tightly positioned around the upper-left Camera Island pocket
  const matCamVent = new THREE.MeshStandardMaterial({ color: '#1a202c', metalness: 0.72, roughness: 0.45 });
  for (const [vx, vy, vw, vh] of [
    [CAM_X - 9, CAM_Y + CAM_HH + 2.8, 2.0, 5.2],
    [CAM_X + 9, CAM_Y + CAM_HH + 2.8, 2.0, 5.2],
    [CAM_X - CAM_HW - 2.2, CAM_Y + 4, 4.0, 2.0],
    [CAM_X + CAM_HW + 2.8, CAM_Y + 4, 5.2, 2.0],
  ] as [number, number, number, number][]) {
    const cv = new THREE.Mesh(new THREE.BoxGeometry(vw * MM, vh * MM, 0.14 * MM), matCamVent);
    cv.position.set(vx * MM, vy * MM, (CASE_DEPTH + 0.08) * MM);
    cavityPlateGroup.add(cv);
  }
  cavityPlateGroup.add(cavFanGate, cavSideSlug);

  // 2 small green locating/dowel rings + 2× REAL drilled & threaded parting-face SIPHON (sipon) cooling holes
  for (const [gx, gy] of [[-78, 86], [78, -86]]) {
    const gRing = new THREE.Mesh(new THREE.TorusGeometry(4.2 * MM, 1.3 * MM, 10, 20), matGreenBaffle);
    gRing.position.set(gx * MM, gy * MM, 0.1 * MM);
    cavityPlateGroup.add(gRing);
  }
  for (const sy of [-1, 1]) {
    addSiphonBaffleHole(cavityPlateGroup, 4.6, 26, -72, sy * 92, 0.02, -1, true);
  }

  // 8× Precision Micro Air-Vent Channels (0.03 mm parting-line relief grooves starting strictly outside the 7.5 mm shut-off land)
  const matAirVent = new THREE.MeshStandardMaterial({ color: '#1a202c', metalness: 0.72, roughness: 0.45 });
  for (const [vx, vy, vw, vh] of [
    [-(CASE_HW + 10.2),  46, 5.2, 2.6], [-(CASE_HW + 10.2), -14, 5.2, 2.6],
    [ (CASE_HW + 10.2),  46, 5.2, 2.6], [ (CASE_HW + 10.2), -14, 5.2, 2.6],
    [-18,  (CASE_HH + 10.2), 2.6, 5.2], [18,  (CASE_HH + 10.2), 2.6, 5.2],
    [-18, -(CASE_HH + 10.2), 2.6, 5.2], [18, -(CASE_HH + 10.2), 2.6, 5.2],
  ] as [number, number, number, number][]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(vw * MM, vh * MM, 0.14 * MM), matAirVent);
    vent.position.set(vx * MM, vy * MM, 0.05 * MM);
    cavityPlateGroup.add(vent);
  }

  // 2× Precision DIN 6325 Chrome Dowel Pins (Ø8×20 mm) on CAV-A rear face mating into CLAMP-A!
  for (const sx of [-1, 1]) {
    const dowelPin = new THREE.Mesh(new THREE.CylinderGeometry(3.98 * MM, 3.98 * MM, 20 * MM, 20), matChromePin);
    dowelPin.rotation.x = Math.PI / 2;
    dowelPin.position.set(sx * 88 * MM, 22 * MM, 45.4 * MM);
    cavityPlateGroup.add(dowelPin);
    addBoreLiner(cavityPlateGroup, 4.1, 10.2, sx * 88, 22, 40.3, { chamferRear: true, segs: 20 });
  }

  // 2× Hardened Tapered Side Interlocks — FEMALE V-pocket blocks on CAV-A flanks (±110..122 mm, Y = +18 mm)
  for (const sx of [-1, 1]) {
    const ilBlock = new THREE.Mesh(new THREE.BoxGeometry(12 * MM, 28 * MM, 26 * MM), matBushingDark);
    ilBlock.position.set(sx * 116 * MM, 18 * MM, 13 * MM);
    ilBlock.castShadow = true;
    const ilSlot = new THREE.Mesh(new THREE.BoxGeometry(6.4 * MM, 14.4 * MM, 13 * MM), matCavityDark);
    ilSlot.position.set(sx * 116 * MM, 18 * MM, 6.2 * MM);
    const ilRim = new THREE.Mesh(new THREE.BoxGeometry(12.2 * MM, 15.2 * MM, 0.4 * MM), matSteelChamfer);
    ilRim.position.set(sx * 116 * MM, 18 * MM, 0.1 * MM);
    cavityPlateGroup.add(ilBlock, ilSlot, ilRim);
    // Machined Pry Bar Slots on CAV-A vertical corners at the parting line (Y = ±122 mm)
    for (const sy of [-1, 1]) {
      const pryCut = new THREE.Mesh(new THREE.BoxGeometry(2.6 * MM, 18 * MM, 3.6 * MM), matCavityDark);
      pryCut.position.set(sx * (PLATE_W * 0.5 - 0.6) * MM, sy * 122 * MM, 1.8 * MM);
      const pryLip = new THREE.Mesh(new THREE.BoxGeometry(0.45 * MM, 19.6 * MM, 4.2 * MM), matSteelChamfer);
      pryLip.position.set(sx * (PLATE_W * 0.5 + 0.08) * MM, sy * 122 * MM, 2.0 * MM);
      cavityPlateGroup.add(pryCut, pryLip);
    }
    // Real M8 tapped mounting bore on CAV-A flank for transport safety strap (Y = +52 mm, Z = +11 mm)
    addTappedHoleSleeve(cavityPlateGroup, 4.05, 10.0, sx * (PLATE_W * 0.5 - 5.0), 52, 11, 1.25, {
      axis: sx === 1 ? '+x' : '-x',
      chamferMouth: true,
      mouthSide: 1,
    });
  }

  // Symmetric painted-steel Mold Transport Safety Straps locking CAV-A ↔ CORE-B at Y = +52 mm!
  const matSafetyStrapRed = new THREE.MeshPhysicalMaterial({ color: '#dc2626', metalness: 0.35, roughness: 0.34, clearcoat: 0.42 });
  for (const sx of [-1, 1] as const) {
    const strapUnit = new THREE.Group();
    strapUnit.userData.side = sx;
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(5.6 * MM, 15.6 * MM, 36.0 * MM),
      matSafetyStrapRed
    );
    bar.position.set(sx * (PLATE_W * 0.5 + 3.0) * MM, 52 * MM, 0);
    bar.castShadow = true;
    const barChamfer = new THREE.Mesh(
      new THREE.BoxGeometry(0.5 * MM, 16.4 * MM, 36.8 * MM),
      matSteelChamfer
    );
    barChamfer.position.set(sx * (PLATE_W * 0.5 + 0.25) * MM, 52 * MM, 0);
    const hazardStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.35 * MM, 3.0 * MM, 11.0 * MM),
      matAmberSpring
    );
    hazardStripe.position.set(sx * (PLATE_W * 0.5 + 5.9) * MM, 52 * MM, 0);
    strapUnit.add(bar, barChamfer, hazardStripe);
    for (const sz of [-11, 11]) {
      const sBolt = buildHelicalBolt(5.8, 6.2, 3.6, 15, 1.25);
      sBolt.rotation.y = sx === 1 ? Math.PI / 2 : -Math.PI / 2;
      sBolt.position.set(sx * (PLATE_W * 0.5 + 5.6) * MM, 52 * MM, sz * MM);
      strapUnit.add(sBolt);
      safetyStrapBolts.push(sBolt);
    }
    safetyStrapGroup.add(strapUnit);
  }

  // Heavy-Duty Industrial Hot-Runner / Sensor Electrical Connector Box (Harting/HAN style) on CAV-A top-left!
  const matConnectorRed = new THREE.MeshPhysicalMaterial({ color: '#c81e1e', metalness: 0.38, roughness: 0.34, clearcoat: 0.42 });
  const matConnectorGray = new THREE.MeshPhysicalMaterial({ color: '#6b7280', metalness: 0.72, roughness: 0.36 });
  connectorBoxGroup.position.set(-66 * MM, PLATE_H * 0.5 * MM, 22.7 * MM);
  const cbBase = new THREE.Mesh(new THREE.BoxGeometry(58 * MM, 6 * MM, 32 * MM), matConnectorGray);
  cbBase.position.y = 3 * MM;
  cbBase.castShadow = true;
  const cbBody = new THREE.Mesh(new THREE.BoxGeometry(52 * MM, 22 * MM, 26 * MM), matConnectorRed);
  cbBody.position.y = 17 * MM;
  cbBody.castShadow = true;
  const cbTopLid = new THREE.Mesh(new THREE.BoxGeometry(54 * MM, 5 * MM, 28 * MM), matConnectorGray);
  cbTopLid.position.y = 30.5 * MM;
  const cbGland = new THREE.Mesh(new THREE.CylinderGeometry(6.5 * MM, 7.2 * MM, 11 * MM, 18), matBushingDark);
  cbGland.rotation.z = Math.PI / 2;
  cbGland.position.set(-31.5 * MM, 17 * MM, 0);
  const cbGlandNut = new THREE.Mesh(new THREE.CylinderGeometry(8.2 * MM, 8.2 * MM, 3.6 * MM, 6), matChromePin);
  cbGlandNut.rotation.z = Math.PI / 2;
  cbGlandNut.position.set(-28.0 * MM, 17 * MM, 0);
  // Dual stainless locking latch bails flanking the connector hood
  for (const sz of [-14.2, 14.2]) {
    const bail = new THREE.Mesh(new THREE.BoxGeometry(36 * MM, 2.2 * MM, 1.8 * MM), matChromePin);
    bail.position.set(0, 27.5 * MM, sz * MM);
    connectorBoxGroup.add(bail);
  }
  for (const bx of [-24, 24]) for (const bz of [-11, 11]) {
    const cbScrew = buildHelicalBolt(3.4, 3.4, 1.8, 10, 0.8);
    cbScrew.rotation.x = Math.PI / 2;
    cbScrew.position.set(bx * MM, 6.0 * MM, bz * MM);
    connectorBoxGroup.add(cbScrew);
  }
  // Armored corrugated cable conduit sweeping from Harting gland into CAV-A top-shoulder grommet bore
  const conduitCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-36.5 * MM, 17 * MM, 0),
    new THREE.Vector3(-42.5 * MM, 14 * MM, 0),
    new THREE.Vector3(-42.0 * MM, 5.5 * MM, 0),
    new THREE.Vector3(-38.0 * MM, 0.4 * MM, 0),
  ]);
  const conduitMesh = new THREE.Mesh(new THREE.TubeGeometry(conduitCurve, 18, 3.3 * MM, 12, false), matConduitDark);
  const grommetCollar = new THREE.Mesh(new THREE.CylinderGeometry(5.2 * MM, 5.8 * MM, 2.8 * MM, 18), matBronze);
  grommetCollar.position.set(-38.0 * MM, 1.4 * MM, 0);
  const grommetBoot = new THREE.Mesh(new THREE.CylinderGeometry(4.4 * MM, 5.0 * MM, 3.6 * MM, 16), matCavityDark);
  grommetBoot.position.set(-38.0 * MM, 3.8 * MM, 0);
  connectorBoxGroup.add(cbBase, cbBody, cbTopLid, cbGland, cbGlandNut, conduitMesh, grommetCollar, grommetBoot);

  // Iconic Articulated Brass Top Mold Latch Arm (Spark-mould style) spanning CAV-A (+22.7) ↔ CORE-B (-22.7) at X = +62 mm!
  topLatchGroup.position.set(62 * MM, PLATE_H * 0.5 * MM, 22.7 * MM);
  const latchPivotBoss = new THREE.Mesh(new THREE.CylinderGeometry(6.2 * MM, 6.8 * MM, 8.0 * MM, 22), matChromePin);
  latchPivotBoss.position.set(0, 4.0 * MM, 0);
  const latchPivotCap = new THREE.Mesh(new THREE.CylinderGeometry(4.2 * MM, 4.2 * MM, 11.2 * MM, 6), matBushingDark);
  latchPivotCap.position.set(0, 5.6 * MM, 0);
  // Catch pin seated on top of CORE-B at Z = -22.7 (local z = -45.4 mm)
  const latchCatchPin = new THREE.Mesh(new THREE.CylinderGeometry(5.2 * MM, 5.8 * MM, 9.6 * MM, 20), matGreenBaffle);
  latchCatchPin.position.set(0, 4.8 * MM, -45.4 * MM);
  const latchCatchHead = new THREE.Mesh(new THREE.CylinderGeometry(7.0 * MM, 7.0 * MM, 2.2 * MM, 22), matChromePin);
  latchCatchHead.position.set(0, 10.6 * MM, -45.4 * MM);
  topLatchGroup.add(latchPivotBoss, latchPivotCap, latchCatchPin, latchCatchHead, topLatchArmPivot);
  topLatchArmPivot.position.set(0, 6.2 * MM, 0);
  const latchShape = createRoundedRectShape(7.2 * MM, 31.0 * MM, 6.8 * MM);
  latchShape.holes.push(createCirclePath(0, -22.7 * MM, 4.8 * MM, 20)); // Pivot bore
  latchShape.holes.push(createCirclePath(0, 22.7 * MM, 5.4 * MM, 20));  // Catch slot bore
  const topLatchBar = new THREE.Mesh(
    new THREE.ExtrudeGeometry(latchShape, { depth: 4.8 * MM, bevelEnabled: true, bevelThickness: 0.35 * MM, bevelSize: 0.35 * MM, bevelSegments: 2 }),
    matBronze
  );
  topLatchBar.rotation.x = -Math.PI / 2;
  topLatchBar.position.set(0, 0, -22.7 * MM);
  topLatchBar.castShadow = true;
  topLatchArmPivot.add(topLatchBar);

  // CNC-Engraved ABDELKADER BAHRI + MADE IN TUNISIA markings on A-Plate (front face & BOTH flanks!)
  addCncMark(cavityPlateGroup, 'CAV-A', 76, 18, [0, -104, 0.05], [0, Math.PI, 0], 'MADE IN TUNISIA', false);
  addCncMark(cavityPlateGroup, 'CAV-A', 72, 18, [PLATE_W * 0.5 + 0.85, -48, 22], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  addCncMark(cavityPlateGroup, 'CAV-A', 72, 18, [-(PLATE_W * 0.5 + 0.85), -48, 22], [0, -Math.PI / 2, 0], 'MADE IN TUNISIA', true);

  // Numbered IN1 / OUT1 laser-etched port labels + M10 top lifting stamp on CAV-A
  for (const [side, py, tex] of [[1, 92, matPortIn], [1, -92, matPortOut], [-1, 92, matPortIn], [-1, -92, matPortOut]] as const) {
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(22 * MM, 9 * MM), tex);
    lbl.rotation.y = side * Math.PI * 0.5;
    lbl.position.set(side * (PLATE_W * 0.5 + 0.88) * MM, (py - 12) * MM, 28 * MM);
    lbl.userData.isDecal = true;
    cavityPlateGroup.add(lbl);
  }
  const m10StampA = new THREE.Mesh(new THREE.PlaneGeometry(18 * MM, 7.5 * MM), matMarkM10);
  m10StampA.rotation.x = -Math.PI / 2;
  m10StampA.position.set(22 * MM, (PLATE_H * 0.5 + 0.14) * MM, 22.7 * MM);
  m10StampA.userData.isDecal = true;
  cavityPlateGroup.add(m10StampA);

  // Internal female M12 tapped bores (filetage intérieur / taraudage) + real flank G1/4" tapped cooling ports
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      addTappedHoleSleeve(cavityPlateGroup, 6.3, 28.8, sx * BOLT_X, sy * BOLT_Y, 31, 1.75, { chamferMouth: true, mouthSide: 1 });
    }
  }
  for (const sy of [-1, 1]) {
    const chTube = new THREE.Mesh(new THREE.CylinderGeometry(3.4 * MM, 3.4 * MM, (CAV_SPLIT_X * 2 + 2) * MM, 16), matCoolingGlow);
    chTube.rotation.z = Math.PI / 2;
    chTube.position.set(0, sy * 92 * MM, 28 * MM);
    cavityPlateGroup.add(chTube);
    const riserCool = new THREE.Mesh(new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 28 * MM, 12), matCoolingGlow);
    riserCool.rotation.x = Math.PI / 2;
    riserCool.position.set(-72 * MM, sy * 92 * MM, 14 * MM);
    cavityPlateGroup.add(riserCool);
    for (const side of [-1, 1] as const) {
      addTappedHoleSleeve(cavityPlateGroup, 6.32, cavFlankThick, side * (CAV_SPLIT_X + cavFlankThick * 0.5), sy * 92, 28, 1.337, {
        axis: side === 1 ? '+x' : '-x',
        chamferMouth: true,
        mouthSide: 1,
      });
    }
  }

  // 4× Flanged Hardened Guide Bushings
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const bShape = new THREE.Shape();
      bShape.absarc(0, 0, 15.2 * MM, 0, Math.PI * 2, false);
      bShape.holes.push(createCirclePath(0, 0, 10.02 * MM, 32));
      const bMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(bShape, { depth: 24 * MM, bevelEnabled: true, bevelThickness: 0.5 * MM, bevelSize: 0.4 * MM, bevelSegments: 2 }),
        matBushingDark
      );
      bMesh.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 0.2 * MM);
      guideBushingsGroup.add(bMesh);
      const flange = new THREE.Mesh(new THREE.TorusGeometry(13.6 * MM, 1.4 * MM, 10, 28), matBronze);
      flange.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 0.35 * MM);
      guideBushingsGroup.add(flange);
    }
  }

  // =========================================================================
  // 4. CAM-ACTION SLIDERS WITH CNC NAME ENGRAVINGS (Ref 00:00–00:02!)
  // =========================================================================
  const buildSlider = (wMM: number, hMM: number, dMM: number, pins: [number, number, number][]) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(wMM * 0.5 * MM, hMM * 0.5 * MM, 2.2 * MM), { depth: dMM * MM, bevelEnabled: true, bevelThickness: 0.6 * MM, bevelSize: 0.5 * MM, bevelSegments: 2 }),
      matSliderSteel
    );
    body.geometry.translate(0, 0, -dMM * 0.5 * MM);
    body.castShadow = true;
    g.add(body);
    const gib = new THREE.Mesh(new THREE.BoxGeometry((wMM + 1.5) * MM, hMM * 0.35 * MM, dMM * 0.85 * MM), matBronze);
    gib.position.set(0, hMM * 0.2 * MM, dMM * 0.1 * MM);
    g.add(gib);
    for (const [px, py, pz] of pins) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(2.4 * MM, 2.4 * MM, 12 * MM, 16), matChromePin);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(px * MM, py * MM, pz * MM);
      g.add(pin);
    }
    return g;
  };
  // Top slider S-1 built with true counterbored rear bolt pockets (Z = -1.6 .. 27.6 mm)
  const topSlFrontShape = createRoundedRectShape(31 * MM, 17 * MM, 2.2 * MM);
  for (const bx of [-21, 21]) topSlFrontShape.holes.push(createCirclePath(bx * MM, 0, 3.1 * MM, 16));
  const topSlFront = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topSlFrontShape, { depth: 23.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  topSlFront.position.set(0, 100 * MM, -1.4 * MM); // spans -1.6 .. 21.8 mm
  topSlFront.castShadow = true;
  const topSlRearShape = createRoundedRectShape(31 * MM, 17 * MM, 2.2 * MM);
  for (const bx of [-21, 21]) topSlRearShape.holes.push(createCirclePath(bx * MM, 0, 5.6 * MM, 20));
  const topSlRear = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topSlRearShape, { depth: 5.4 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  topSlRear.position.set(0, 100 * MM, 22.0 * MM); // spans 21.8 .. 27.6 mm
  topSlRear.castShadow = true;
  const topSlGib = new THREE.Mesh(new THREE.BoxGeometry(61.6 * MM, 9.6 * MM, 20.0 * MM), matBronze);
  topSlGib.position.set(0, 111.8 * MM, 11.6 * MM); // Cleanly inset inside S-1 pocket (zero Z-fighting!)
  topSliderBodyGroup.add(topSlFront, topSlRear);
  topSliderGibGroup.add(topSlGib);
  for (const [px, py, pz] of [[-12, -18, -2], [0, -18, -2], [12, -18, -2]]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(2.4 * MM, 2.4 * MM, 12 * MM, 16), matChromePin);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(px * MM, (100 + py) * MM, (13 + pz) * MM);
    topSliderBodyGroup.add(pin);
  }
  // Signature S-1 amber/gold tapered locking wedge block + dual counterbored M6 wedge bolts (0.4 mm sub-flush!)
  const topWedge = new THREE.Mesh(new THREE.BoxGeometry(26 * MM, 22 * MM, 23.6 * MM), matGoldWedge);
  topWedge.position.set(0, 100 * MM, 15.6 * MM); // spans Z = 3.8..27.4 mm cleanly inside topSl (zero Z-fighting!)
  const topLockHole = new THREE.Mesh(new THREE.CylinderGeometry(5.8 * MM, 5.8 * MM, 1.4 * MM, 22), matCavityDark);
  topLockHole.rotation.x = Math.PI / 2;
  topLockHole.position.set(0, 100 * MM, 26.95 * MM); // recessed flush inside topWedge back face
  for (const bx of [-21, 21]) {
    addCounterboreLiner(topSliderBodyGroup, 5.6, 3.1, 21.8, 27.6, bx, 100);
    addTappedHoleSleeve(topSliderBodyGroup, 3.05, 15, bx, 100, 14.3, 1.0); // Female M6 tapped sleeves inside S-1 slider!
    const sb = buildHelicalBolt(4.8, 5.4, 2.9, 14, 1.0);
    sb.position.set(bx * MM, 100 * MM, 21.8 * MM); // head spans 21.8..27.2 mm (0.4 mm sub-flush inside topSl!)
    topSliderBoltsGroup.add(sb);
    topSliderBoltMeshes.push(sb);
  }
  topSliderWedgeGroup.add(topWedge, topLockHole);
  // Real 20° angled cam horn-pin through-bore inside S-1 slider!
  addBoreLiner(topSliderBodyGroup, 5.2, 32.0, 0, 102, 13, { dir: new THREE.Vector3(0, S20, -C20), chamferFront: true, chamferRear: true, segs: 20 });
  // Helper for machined brass Zerk grease nipple (M6 hex base + waisted neck + ball-check tip)
  const buildGreaseNipple = () => {
    const gn = new THREE.Group();
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 2.6 * MM, 6), matBronze);
    hex.position.y = 1.3 * MM;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.7 * MM, 2.4 * MM, 2.4 * MM, 14), matBronze);
    neck.position.y = 3.8 * MM;
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.1 * MM, 14, 12), matPipeThreadBrass);
    head.position.y = 5.4 * MM;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * MM, 1.1 * MM, 0.8 * MM, 10), matChromePin);
    tip.position.y = 7.3 * MM;
    gn.add(hex, neck, head, tip);
    return gn;
  };
  const gnTop = buildGreaseNipple();
  gnTop.position.set(18 * MM, 118.0 * MM, 12.5 * MM);
  // Hardened chrome slider core-tip finger reaching toward cavity top edge (microphone/acoustic port shut-off)
  const topCoreTip = new THREE.Mesh(new THREE.BoxGeometry(10.0 * MM, 4.2 * MM, 3.6 * MM), matChromePin);
  topCoreTip.position.set(0, 81.4 * MM, 5.0 * MM);
  topSliderBodyGroup.add(gnTop, topCoreTip);
  addCncMark(topSliderBodyGroup, 'S-1', 46, 12, [0, 91, -1.7], [0, Math.PI, 0], 'SKD61', false);

  const rightSl = buildSlider(24, 96, 22, []);
  rightSl.position.set(54 * MM, -4 * MM, 11 * MM);
  for (const ry of [-28, 28]) {
    addCounterboreLiner(sliderRightGroup, 5.4, 3.05, 18.8, 22.0, 54, ry);
    addTappedHoleSleeve(sliderRightGroup, 3.05, 16, 54, ry, 10.8, 1.0, { chamferMouth: true, mouthSide: 1 });
    const rBolt = buildHelicalBolt(4.8, 5.2, 2.9, 16, 1.0);
    rBolt.position.set(54 * MM, ry * MM, 18.8 * MM); // 0.3 mm sub-flush inside SLD-R!
    sliderRightGroup.add(rBolt);
  }
  // Bronze ball-detent / spring retainer plug flush at outer edge of SLD-R
  const rDetent = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 4.0 * MM, 16), matBronze);
  rDetent.rotation.z = Math.PI / 2;
  rDetent.position.set(65.8 * MM, 18 * MM, 11 * MM);
  const gnRight = buildGreaseNipple();
  gnRight.rotation.x = Math.PI / 2;
  gnRight.position.set(54 * MM, 14 * MM, 22.0 * MM);
  // Hardened power-button slider core-tip finger reaching right cavity wall pocket (X=39..42 mm)
  const rCoreTip = new THREE.Mesh(new THREE.BoxGeometry(4.2 * MM, 18.0 * MM, 3.6 * MM), matChromePin);
  rCoreTip.position.set(41.2 * MM, 18 * MM, 5.0 * MM);
  // Real 20° angled cam horn-pin through-bore inside SLD-R!
  addBoreLiner(sliderRightGroup, 5.2, 27.0, 54, -4, 11, { dir: new THREE.Vector3(S20, 0, -C20), chamferFront: true, chamferRear: true, segs: 20 });
  sliderRightGroup.add(rightSl, rDetent, gnRight, rCoreTip);
  addCncMark(sliderRightGroup, 'SLD-R', 52, 12, [66.8, -4, 11], [0, Math.PI / 2, Math.PI / 2], 'SKD61', false);

  const leftSl = buildSlider(20, 72, 22, []);
  leftSl.position.set(-52 * MM, 14 * MM, 11 * MM); // Y = -22..+50 mm -> 22 mm clear of runner at Y = -44 mm!
  for (const ly of [-8, 36]) {
    addCounterboreLiner(sliderLeftGroup, 5.4, 3.05, 18.8, 22.0, -52, ly);
    addTappedHoleSleeve(sliderLeftGroup, 3.05, 16, -52, ly, 10.8, 1.0, { chamferMouth: true, mouthSide: 1 });
    const lBolt = buildHelicalBolt(4.8, 5.2, 2.9, 16, 1.0);
    lBolt.position.set(-52 * MM, ly * MM, 18.8 * MM); // 0.3 mm sub-flush inside SLD-L!
    sliderLeftGroup.add(lBolt);
  }
  const lDetent = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 4.0 * MM, 16), matBronze);
  lDetent.rotation.z = Math.PI / 2;
  lDetent.position.set(-61.8 * MM, -10 * MM, 11 * MM);
  const gnLeft = buildGreaseNipple();
  gnLeft.rotation.x = Math.PI / 2;
  gnLeft.position.set(-52 * MM, 26 * MM, 22.0 * MM);
  // 3× Hardened volume/action-button slider core-tip fingers reaching left cavity wall pockets!
  for (const [by, bh] of [[36, 10.0], [18, 12.0], [2, 12.0]] as [number, number][]) {
    const lCoreTip = new THREE.Mesh(new THREE.BoxGeometry(4.2 * MM, bh * MM, 3.6 * MM), matChromePin);
    lCoreTip.position.set(-41.2 * MM, by * MM, 5.0 * MM);
    sliderLeftGroup.add(lCoreTip);
  }
  // Real 20° angled cam horn-pin through-bore inside SLD-L!
  addBoreLiner(sliderLeftGroup, 5.2, 26.0, -52, 14, 11, { dir: new THREE.Vector3(-S20, 0, -C20), chamferFront: true, chamferRear: true, segs: 20 });
  sliderLeftGroup.add(leftSl, lDetent, gnLeft);
  addCncMark(sliderLeftGroup, 'SLD-L', 48, 11, [-62.8, 14, 11], [0, -Math.PI / 2, Math.PI / 2], 'SKD61', false);

  // Blue anodized cooling plugs with REAL 3D tapered external G1/4" helical pipe threads (filetage extérieur)
  const buildCoolingPlug = (xMM: number, yMM: number, zMM: number, side: -1 | 1) => {
    const g = new THREE.Group();
    const localHead = new THREE.Group();
    // Flange washer seated flush against plate flank (local z = -2.5 mm)
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(7.6 * MM, 7.6 * MM, 1.2 * MM, 24), matBluePlug);
    flange.rotation.x = Math.PI / 2;
    flange.position.z = -1.9 * MM;
    // NBR elastomer seal O-ring tucked under flange
    const oSeal = new THREE.Mesh(new THREE.TorusGeometry(6.2 * MM, 0.65 * MM, 10, 24), matCavityDark);
    oSeal.position.z = -2.5 * MM;
    // Chamfered hex head + deep recessed hex Allen socket
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(6.5 * MM, 6.6 * MM, 5.8 * MM, 6), matBluePlug);
    hex.rotation.x = Math.PI / 2;
    hex.position.z = 1.4 * MM;
    const sockRim = new THREE.Mesh(new THREE.RingGeometry(3.3 * MM, 4.4 * MM, 6), matSteelChamfer);
    sockRim.position.z = 4.34 * MM;
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(3.3 * MM, 3.1 * MM, 4.4 * MM, 6), matCavityDark);
    inner.rotation.x = Math.PI / 2;
    inner.position.z = 2.35 * MM;
    // Genuine tapered helical external BSP/G1/4" male pipe thread extending 13.5 mm into the plate bore
    const pipeThread = buildHelicalPipeThread(6.22, 5.55, 13.5, 1.337, matPipeThreadBrass);
    pipeThread.position.z = -2.5 * MM;
    // Brass inner chamfer tip
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(4.4 * MM, 3.5 * MM, 1.4 * MM, 20), matBronze);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = -16.4 * MM;

    localHead.add(flange, oSeal, hex, sockRim, inner, pipeThread, tip);
    localHead.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    g.add(localHead);
    g.position.set((xMM + side * 2.5) * MM, yMM * MM, zMM * MM);
    g.userData.side = side;
    return g;
  };
  /** Machined brass DME/Hasco quick-connect cooling nipple with color-coded IN/OUT collar & open bore */
  const buildQuickConnectNipple = (xMM: number, yMM: number, zMM: number, side: -1 | 1, isInlet: boolean) => {
    const g = new THREE.Group();
    const localHead = new THREE.Group();
    const matBand = isInlet ? matBluePlug : matSafetyStrapRed;
    // Flange washer + NBR O-ring seated flush against plate flank
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(7.6 * MM, 7.6 * MM, 1.4 * MM, 24), matBronze);
    flange.rotation.x = Math.PI / 2;
    flange.position.z = -1.8 * MM;
    // Color-coded Viton elastomer seal O-ring tucked under brass nipple flange (green=IN, red=OUT)
    const oSeal = new THREE.Mesh(new THREE.TorusGeometry(6.65 * MM, 0.85 * MM, 12, 26), isInlet ? matVitonGreen : matVitonRed);
    oSeal.position.z = -2.45 * MM;
    // Hex wrench body
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(6.6 * MM, 6.6 * MM, 6.0 * MM, 6), matBronze);
    hex.rotation.x = Math.PI / 2;
    hex.position.z = 1.9 * MM;
    // Color-coded anodized IN (blue) / OUT (red) circuit identification ring
    const idRing = new THREE.Mesh(new THREE.CylinderGeometry(5.6 * MM, 5.6 * MM, 2.4 * MM, 24), matBand);
    idRing.rotation.x = Math.PI / 2;
    idRing.position.z = 6.1 * MM;
    // Quick-disconnect stepped locking barb nose
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(4.4 * MM, 4.4 * MM, 5.2 * MM, 24), matBronze);
    neck.rotation.x = Math.PI / 2;
    neck.position.z = 9.8 * MM;
    const barb = new THREE.Mesh(new THREE.CylinderGeometry(5.2 * MM, 5.4 * MM, 3.6 * MM, 24), matBronze);
    barb.rotation.x = Math.PI / 2;
    barb.position.z = 14.0 * MM;
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(4.3 * MM, 5.1 * MM, 2.2 * MM, 24), matBronze);
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 16.9 * MM;
    // Real hollow bore + bright chamfered mouth ring
    const boreRing = new THREE.Mesh(new THREE.RingGeometry(2.8 * MM, 4.2 * MM, 24), matSteelChamfer);
    boreRing.position.z = 18.04 * MM;
    const boreHole = new THREE.Mesh(new THREE.CircleGeometry(2.8 * MM, 20), matCavityDark);
    boreHole.position.z = 18.06 * MM;
    // Tapered helical external G1/4" male brass pipe thread extending into plate bore
    const pipeThread = buildHelicalPipeThread(6.22, 5.55, 13.5, 1.337, matPipeThreadBrass);
    pipeThread.position.z = -2.5 * MM;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(4.4 * MM, 3.5 * MM, 1.4 * MM, 20), matBronze);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = -16.4 * MM;

    localHead.add(flange, oSeal, hex, idRing, neck, barb, nose, boreRing, boreHole, pipeThread, tip);
    localHead.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    g.add(localHead);
    g.position.set((xMM + side * 2.5) * MM, yMM * MM, zMM * MM);
    g.userData.side = side;
    return g;
  };
  for (const sy of [-1, 1]) {
    // Active +X ports get brass quick-connect nipples (IN=blue, OUT=red); dead-end -X ports stay sealed with blue hex plugs!
    coolingFittingsGroup.add(
      buildQuickConnectNipple(PLATE_W * 0.5, sy * 92, 28, 1, sy === 1),
      buildCoolingPlug(-PLATE_W * 0.5, sy * 92, 28, -1)
    );
    // Color-coded flow direction arrow plates beside IN1/OUT1 (CAV-A) and IN2/OUT2 (CORE-B) on +X flank!
    const arrowA = new THREE.Mesh(new THREE.PlaneGeometry(24 * MM, 8.4 * MM), sy === 1 ? matArrowIn : matArrowOut);
    arrowA.rotation.y = Math.PI * 0.5;
    arrowA.position.set((PLATE_W * 0.5 + 0.90) * MM, (sy * 92 + 12) * MM, 28 * MM);
    arrowA.userData.isDecal = true;
    cavityPlateGroup.add(arrowA);
    // B-side plugs & nipples live strictly inside coolingFittingsB (child of bSideMaster!) so they NEVER float away from CORE-B!
    coolingFittingsB.add(
      buildQuickConnectNipple(PLATE_W * 0.5, sy * 72, -26, 1, sy === 1),
      buildCoolingPlug(-PLATE_W * 0.5, sy * 72, -26, -1)
    );
    const arrowB = new THREE.Mesh(new THREE.PlaneGeometry(24 * MM, 8.4 * MM), sy === 1 ? matArrowIn : matArrowOut);
    arrowB.rotation.y = Math.PI * 0.5;
    arrowB.position.set((PLATE_W * 0.5 + 0.90) * MM, (sy * 72 + 12) * MM, -26 * MM);
    arrowB.userData.isDecal = true;
    corePlateGroup.add(arrowB);
  }
  // Live example Female Quick-Disconnect Coupler snapped onto active IN1 brass nipple (+X, Y=+92, Z=+28)
  const fCoupler = new THREE.Group();
  const fcSleeve = new THREE.Mesh(new THREE.CylinderGeometry(8.8 * MM, 8.8 * MM, 18 * MM, 20), matBluePlug);
  fcSleeve.rotation.z = Math.PI / 2;
  const fcKnurl = new THREE.Mesh(new THREE.CylinderGeometry(9.4 * MM, 9.4 * MM, 8.0 * MM, 18), matChromePin);
  fcKnurl.rotation.z = Math.PI / 2;
  fcKnurl.position.x = 1.5 * MM;
  const fcTail = new THREE.Mesh(new THREE.CylinderGeometry(5.8 * MM, 6.2 * MM, 12 * MM, 18), matBronze);
  fcTail.rotation.z = Math.PI / 2;
  fcTail.position.x = 14.5 * MM;
  fCoupler.add(fcSleeve, fcKnurl, fcTail);
  fCoupler.position.set((PLATE_W * 0.5 + 24.5) * MM, 92 * MM, 28 * MM);
  fCoupler.userData.side = 1;
  fCoupler.userData.offsetX = 22.0;
  coolingFittingsGroup.add(fCoupler);

  // =========================================================================
  // 5. TOP CLAMPING PLATE, LOCATING RING, SPRUE, LIFTING EYE & M12 BOLTS
  // =========================================================================
  // CLAMP-A seated 0.00 mm flush against CAV-A (Z = 45.4 .. 70.8 mm) with TRUE Ø21×13.0 mm counterbore pockets!
  const topClampInnerShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  topClampInnerShape.holes.push(createCirclePath(0, 0, 16.0 * MM)); // Cleared for tapered sprue bushing Ø31!
  topClampInnerShape.holes.push(createCirclePath(-34 * MM, 0, 4.1 * MM, 16)); // M8 tapped hole for Locating Ring
  topClampInnerShape.holes.push(createCirclePath(34 * MM, 0, 4.1 * MM, 16));  // M8 tapped hole for Locating Ring
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) topClampInnerShape.holes.push(createCirclePath(sx * BOLT_X * MM, sy * BOLT_Y * MM, 6.6 * MM));
  const topClampInnerMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topClampInnerShape, { depth: 12.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matOuterClampOrange
  );
  topClampInnerMesh.position.z = 45.6 * MM; // spans 45.4..57.8 mm flush on CAV-A (0.0..45.4)!
  topClampInnerMesh.castShadow = true;
  const topClampOuterShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  topClampOuterShape.holes.push(createCirclePath(0, 0, 16.0 * MM));
  topClampOuterShape.holes.push(createCirclePath(-34 * MM, 0, 4.1 * MM, 16));
  topClampOuterShape.holes.push(createCirclePath(34 * MM, 0, 4.1 * MM, 16));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) topClampOuterShape.holes.push(createCirclePath(sx * BOLT_X * MM, sy * BOLT_Y * MM, 10.5 * MM, 26)); // Ø21 mm M12 CBORE!
  const topClampOuterMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topClampOuterShape, { depth: 12.6 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matOuterClampOrange
  );
  topClampOuterMesh.position.z = 58.0 * MM; // spans 57.8..70.8 mm flush with fixedPlaten (70.8 mm)!
  topClampOuterMesh.castShadow = true;
  topClampGroup.add(topClampInnerMesh, topClampOuterMesh);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    addCounterboreLiner(topClampGroup, 10.5, 6.6, 57.8, 70.8, sx * BOLT_X, sy * BOLT_Y);
    addBoreLiner(topClampGroup, 6.6, 12.4, sx * BOLT_X, sy * BOLT_Y, 51.6, { chamferRear: true });
  }
  addBoreLiner(topClampGroup, 16.0, 25.4, 0, 0, 58.1, { chamferFront: true, chamferRear: true, segs: 32 });
  for (const bx of [-34, 34]) {
    addTappedHoleSleeve(topClampGroup, 4.0, 17, bx, 0, 62.5, 1.25, { chamferMouth: true, mouthSide: 1 }); // Female M8 tapped sleeves wrapping 55.0..70.8 mm!
  }
  for (const sx of [-1, 1]) {
    addBoreLiner(topClampGroup, 4.1, 10.4, sx * 88, 22, 50.6, { chamferRear: true, segs: 20 }); // Mating DIN 6325 dowel bores for CAV-A!
  }
  addCncMark(topClampGroup, 'CLAMP-A', 102, 22, [0, -82, 71.1], [0, 0, 0], 'MADE IN TUNISIA', false);
  addCncMark(topClampGroup, 'CLAMP-A', 64, 15, [CLAMP_W * 0.5 + 0.85, 0, 58.1], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  // Crisp M12 laser-etched bolt size stamps beside CLAMP-A front counterbores
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const m12A = new THREE.Mesh(new THREE.PlaneGeometry(15 * MM, 6.2 * MM), matMarkM12);
    m12A.position.set(sx * (BOLT_X + 19.5) * MM, sy * BOLT_Y * MM, 70.96 * MM);
    m12A.userData.isDecal = true;
    topClampGroup.add(m12A);
  }

  // Riveted Anodized Aluminum Mold Identification Nameplate on CLAMP-A upper front face (clear of locating ring & M12 bolts)
  const nameplateMat = new THREE.MeshStandardMaterial({
    map: makeMoldNameplateTexture(),
    metalness: 0.62,
    roughness: 0.34,
  });
  const nameplateMesh = new THREE.Mesh(new THREE.BoxGeometry(78 * MM, 24 * MM, 1.2 * MM), nameplateMat);
  nameplateMesh.position.set(0, 88 * MM, 71.4 * MM);
  topClampGroup.add(nameplateMesh);
  for (const [rx, ry] of [[-35.4, 96.4], [35.4, 96.4], [-35.4, 79.6], [35.4, 79.6]]) {
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(1.3 * MM, 1.3 * MM, 0.8 * MM, 12), matChromePin);
    rivet.rotation.x = Math.PI / 2;
    rivet.position.set(rx * MM, ry * MM, 72.1 * MM);
    topClampGroup.add(rivet);
  }
  // Maintenance QR Log Plate beside nameplate (brushed steel bezel + crisp front QR face + 4 corner rivets)
  const qrBezel = new THREE.Mesh(new THREE.BoxGeometry(23.6 * MM, 26.6 * MM, 1.0 * MM), matSliderSteel);
  qrBezel.position.set(74 * MM, 84 * MM, 71.3 * MM);
  const qrFace = new THREE.Mesh(new THREE.PlaneGeometry(21.4 * MM, 24.4 * MM), matQrBadge);
  qrFace.position.set(74 * MM, 84 * MM, 71.85 * MM);
  qrFace.userData.isDecal = true;
  topClampGroup.add(qrBezel, qrFace);
  for (const [rx, ry] of [[63.8, 95.6], [84.2, 95.6], [63.8, 72.4], [84.2, 72.4]]) {
    const qRiv = new THREE.Mesh(new THREE.CylinderGeometry(0.75 * MM, 0.75 * MM, 0.55 * MM, 10), matChromePin);
    qRiv.rotation.x = Math.PI / 2;
    qRiv.position.set(rx * MM, ry * MM, 71.95 * MM);
    topClampGroup.add(qRiv);
  }
  const hazA = new THREE.Mesh(new THREE.PlaneGeometry(24 * MM, 10 * MM), matHazardBadge);
  hazA.rotation.y = Math.PI * 0.5;
  hazA.position.set((CLAMP_W * 0.5 + 0.88) * MM, 88 * MM, 58.1 * MM);
  hazA.userData.isDecal = true;
  topClampGroup.add(hazA);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const uSlot = new THREE.Mesh(new THREE.BoxGeometry(4.2 * MM, 18 * MM, 12.6 * MM), matCavityDark);
    uSlot.position.set(sx * (CLAMP_W * 0.5 - 1.4) * MM, sy * 58 * MM, 58.1 * MM);
    const uRim = new THREE.Mesh(new THREE.BoxGeometry(0.45 * MM, 19.6 * MM, 13.6 * MM), matSteelChamfer);
    uRim.position.set(sx * (CLAMP_W * 0.5 + 0.12) * MM, sy * 58 * MM, 58.1 * MM);
    topClampGroup.add(uSlot, uRim);
  }

  // Forged DIN 580 M10 lifting eye-bolt with REAL 3D external helical V-thread (filetage extérieur) pivoted at CAV-A top face (0, +135 mm, +22.7 mm)!
  eyeBoltGroup.position.set(0, PLATE_H * 0.5 * MM, 22.7 * MM);

  // Genuine external M10×1.5 helical threaded shank extending 14.8 mm down into the tapped CAV-A bore (2.3 mm clear above S-1!)
  const eyeThread = buildHelicalPipeThread(5.0, 4.92, 14.8, 1.5, matThreadSteel);
  eyeThread.rotation.x = -Math.PI / 2; // local -Z -> world -Y (pointing straight down into tapped bore!)
  eyeThread.position.set(0, -0.9 * MM, 0);
  eyeBoltGroup.add(eyeThread);

  // Solid machined bottom face cap closing the end of the M10 threaded shank
  const eyeThreadTipCap = new THREE.Mesh(
    new THREE.CircleGeometry(4.92 * 0.84 * 0.78 * MM, 24),
    matCavityDark
  );
  eyeThreadTipCap.rotation.x = Math.PI / 2;
  eyeThreadTipCap.position.set(0, -15.7 * MM, 0);
  eyeBoltGroup.add(eyeThreadTipCap);

  // Undercut thread-relief groove just beneath forged bearing shoulder
  const eyeRelief = new THREE.Mesh(new THREE.CylinderGeometry(4.0 * MM, 4.0 * MM, 2.0 * MM, 24), matCavityDark);
  eyeRelief.position.set(0, -0.5 * MM, 0);
  eyeBoltGroup.add(eyeRelief);

  // Forged wide bearing collar/flange sitting flush on top of CAV-A (Y = 0..10 mm local)
  const collarPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(12.2 * MM, 0),
    new THREE.Vector2(12.6 * MM, 1.2 * MM),
    new THREE.Vector2(12.4 * MM, 3.6 * MM),
    new THREE.Vector2(9.6 * MM, 7.6 * MM),
    new THREE.Vector2(8.0 * MM, 10.6 * MM),
    new THREE.Vector2(0, 10.6 * MM),
  ];
  const eyeCollar = new THREE.Mesh(new THREE.LatheGeometry(collarPts, 32), matChromePin);
  eyeCollar.castShadow = true;
  eyeBoltGroup.add(eyeCollar);

  // Forged circular lifting eye ring (XY plane, hole faces ±Z for crane hook in YZ plane!)
  const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(14.5 * MM, 4.8 * MM, 20, 40), matChromePin);
  eyeRing.position.set(0, 24.5 * MM, 0);
  eyeRing.castShadow = true;
  eyeBoltGroup.add(eyeRing);

  // Subtle chamfered rim around collar bottom seating edge
  const eyeSeatRing = new THREE.Mesh(new THREE.RingGeometry(4.8 * MM, 12.6 * MM, 32), matSteelChamfer);
  eyeSeatRing.rotation.x = Math.PI / 2;
  eyeSeatRing.position.set(0, 0.04 * MM, 0);
  eyeBoltGroup.add(eyeSeatRing);

  // LOC-RING with TRUE Ø14.4×8.4 mm counterbore pockets (Z = 70.8 .. 83.4 mm)
  const locInnerShape = new THREE.Shape();
  locInnerShape.absarc(0, 0, 48 * MM, 0, Math.PI * 2, false);
  locInnerShape.holes.push(createCirclePath(0, 0, 16 * MM, 32));
  locInnerShape.holes.push(createCirclePath(-34 * MM, 0, 4.4 * MM, 16));
  locInnerShape.holes.push(createCirclePath(34 * MM, 0, 4.4 * MM, 16));
  const locInner = new THREE.Mesh(
    new THREE.ExtrudeGeometry(locInnerShape, { depth: 3.8 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matLocRing
  );
  locInner.position.z = 71.0 * MM; // spans 70.8..75.0 mm flush on CLAMP-A!
  const locOuterShape = new THREE.Shape();
  locOuterShape.absarc(0, 0, 48 * MM, 0, Math.PI * 2, false);
  locOuterShape.holes.push(createCirclePath(0, 0, 16 * MM, 32));
  locOuterShape.holes.push(createCirclePath(-34 * MM, 0, 7.2 * MM, 22)); // Ø14.4 mm M8 CBORE!
  locOuterShape.holes.push(createCirclePath(34 * MM, 0, 7.2 * MM, 22));
  const locOuter = new THREE.Mesh(
    new THREE.ExtrudeGeometry(locOuterShape, { depth: 8.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matLocRing
  );
  locOuter.position.z = 75.2 * MM; // spans 75.0..83.4 mm!
  locRingBodyGroup.add(locInner, locOuter);
  // 2× M8×20 mm SHCS recessed inside counterbore pockets (head 75.0..82.8 mm = 0.6 mm sub-flush!)
  for (const bx of [-34, 34]) {
    addCounterboreLiner(locRingBodyGroup, 7.2, 4.4, 75.0, 83.4, bx, 0);
    const lrBolt = buildHelicalBolt(6.2, 7.8, 3.8, 20, 1.25);
    lrBolt.position.set(bx * MM, 0, 75.0 * MM);
    locRingBoltsGroup.add(lrBolt);
    locRingBoltMeshes.push(lrBolt);
  }
  addCncMark(locRingBodyGroup, 'LOC-RING', 58, 13, [0, 32, 83.6], [0, 0, 0], 'H13 • Ø96', false);
  // Continuous tapered Sprue Bushing reaching strictly from parting plane (Z=0.0) to nozzle seat (Z=76.0 mm)!
  const sprue = new THREE.Mesh(new THREE.CylinderGeometry(15.5 * MM, 11.8 * MM, 76 * MM, 28), matLocRing);
  sprue.rotation.x = Math.PI / 2;
  sprue.position.z = 38 * MM;
  // Real injection molding taper: narrow at nozzle (Ø6.4 mm, Z=76) -> wider at cold-slug well (Ø10.4 mm, Z=0)!
  const sprueOrifice = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 5.2 * MM, 76.08 * MM, 16), matCavityDark);
  sprueOrifice.rotation.x = Math.PI / 2;
  sprueOrifice.position.z = 38 * MM;
  sprueBushingGroup.add(sprue, sprueOrifice);

  /** True 3D machined DIN 125 flat washer with real hollow center bore & chamfered edges */
  const buildFlatWasher = (outerRMM: number, innerRMM: number, thickMM: number, mat: THREE.Material): THREE.Mesh => {
    const bevel = 0.15;
    const coreThick = Math.max(0.2, thickMM - bevel * 2);
    const s = new THREE.Shape();
    s.absarc(0, 0, (outerRMM - bevel) * MM, 0, Math.PI * 2, false);
    s.holes.push(createCirclePath(0, 0, (innerRMM + bevel) * MM, 32));
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: coreThick * MM,
      bevelEnabled: true,
      bevelThickness: bevel * MM,
      bevelSize: bevel * MM,
      bevelSegments: 2,
      curveSegments: 32,
    });
    geo.translate(0, 0, -coreThick * 0.5 * MM); // centered exactly at local Z = 0
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      // Hollow DIN 125 M12 hardened steel washer (Ø13.0 bore × Ø19.8 OD × 1.5 mm) flush at CBORE bottom (Z = 57.8..59.3 mm)
      const washer = buildFlatWasher(9.9, 6.5, 1.5, matChromePin);
      washer.position.set(sx * BOLT_X * MM, sy * BOLT_Y * MM, 58.55 * MM);
      frontWashersGroup.add(washer);
      // M12×35 mm SHCS recessed inside CLAMP-A (head 59.3..70.3 mm = 0.5 mm SUB-FLUSH! Tip 24.3 mm = 1.76×D in CAV-A!)
      const bolt = buildHelicalBolt(9.0, 11.0, 5.8, 35, 1.75);
      bolt.position.set(sx * BOLT_X * MM, sy * BOLT_Y * MM, 59.3 * MM);
      frontBoltOnlyGroup.add(bolt);
      frontBoltMeshes.push(bolt);
    }
  }

  // Exact shared coordinates for EVERY ejector pin, return pin, and riser M12 tie-bolt
  const ejCoords: [number, number][] = [[-26, -64], [26, -64], [-26, -18], [26, -18], [-26, 22], [26, 22], [-26, 62], [26, 62]];
  const REAR_BOLT_X = 88; // DEAD-CENTER inside spacer risers (|X| = 66..110 mm)!
  const REAR_BOLT_Y = 114;

  // =========================================================================
  // 6. B-SIDE: TRUE DRILLED CORE PLATE, SUPPORT PLATE, RISERS, EJECTOR BOX & TIE-BOLTS
  // =========================================================================
  // CORE-B core body (|X| <= 99.5 mm) + true X-extruded flank blocks (|X| = 99.5..110 mm) with REAL open G1/4" cooling port bores!
  const CORE_SPLIT_X = 99.5;
  const coreShape = createSharpRectShape(CORE_SPLIT_X * MM, PLATE_H * 0.5 * MM);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      coreShape.holes.push(createCirclePath(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 10.2 * MM));      // Guide pillars
      coreShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM));                    // Return pins Ø11.4
      coreShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 6.4 * MM));  // B-side M12 tapped
    }
  }
  ejCoords.forEach(([ex, ey]) => coreShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM))); // Ejector pins Ø4.7
  coreShape.holes.push(createCirclePath(0, 0, 3.2 * MM, 18)); // Sprue puller Z-pin bore Ø6.4!
  const corePlateMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(coreShape, { depth: 45.4 * MM, bevelEnabled: false }),
    matBPlate
  );
  corePlateMesh.position.z = -45.4 * MM;
  corePlateMesh.castShadow = true;
  corePlateMesh.receiveShadow = true;
  corePlateGroup.add(corePlateMesh);

  // Seamless X-extruded flank blocks (10.5 mm deep) carrying REAL open drilled circular cooling ports at (y=±72, z=-26)
  const coreFlankThick = PLATE_W * 0.5 - CORE_SPLIT_X;
  const coreFlankShape = createSharpRectShape(22.7 * MM, PLATE_H * 0.5 * MM);
  for (const sy of [-1, 1]) {
    coreFlankShape.holes.push(createCirclePath(-(-26.0 - -22.7) * MM, sy * 72 * MM, 6.35 * MM, 28));
  }
  const coreFlankGeo = new THREE.ExtrudeGeometry(coreFlankShape, { depth: coreFlankThick * MM, bevelEnabled: false });
  for (const side of [-1, 1] as const) {
    const flankB = new THREE.Mesh(coreFlankGeo, matBPlate);
    flankB.rotation.y = Math.PI / 2;
    flankB.position.set((side === 1 ? CORE_SPLIT_X : -PLATE_W * 0.5) * MM, 0, -22.7 * MM);
    flankB.castShadow = true;
    flankB.receiveShadow = true;
    corePlateGroup.add(flankB);
  }

  // Female tapped M12 threads + crisp dark bore liners for guide pillars, return pins, ejector pins & wear-pad pockets inside CORE-B!
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      addTappedHoleSleeve(corePlateGroup, 6.3, 29.8, sx * REAR_BOLT_X, sy * REAR_BOLT_Y, -30.5, 1.75, { chamferMouth: true, mouthSide: -1 });
      addBoreLiner(corePlateGroup, 10.2, 45.2, sx * PILLAR_X, sy * PILLAR_Y, -22.7, { chamferFront: true, chamferRear: true, segs: 26 });
      addBoreLiner(corePlateGroup, 5.7, 45.2, sx * 46, sy * 92, -22.7, { chamferFront: true, chamferRear: true, segs: 20 });
      addSeatPocket(corePlateGroup, 0.2, 9.2, sx * 72, sy * 58, -0.02, 1); // Recessed seat for yellow wear pads
    }
  }
  ejCoords.forEach(([ex, ey]) => {
    addBoreLiner(corePlateGroup, 2.35, 45.2, ex, ey, -22.7, { chamferFront: true, chamferRear: true, segs: 14 });
  });
  addBoreLiner(corePlateGroup, 3.2, 45.2, 0, 0, -22.7, { chamferRear: true, segs: 18 }); // Sprue puller pin bore inside CORE-B

  // 2× Hardened Tapered Side Interlocks — MALE wedge blocks on CORE-B flanks mating straight into CAV-A V-slots!
  for (const sx of [-1, 1]) {
    const ilBase = new THREE.Mesh(new THREE.BoxGeometry(12 * MM, 28 * MM, 26 * MM), matBushingDark);
    ilBase.position.set(sx * 116 * MM, 18 * MM, -13 * MM);
    ilBase.castShadow = true;
    const ilTongue = new THREE.Mesh(new THREE.BoxGeometry(6.0 * MM, 13.6 * MM, 11.5 * MM), matGoldWedge);
    ilTongue.position.set(sx * 116 * MM, 18 * MM, 5.6 * MM);
    ilTongue.castShadow = true;
    corePlateGroup.add(ilBase, ilTongue);
    // Machined Pry Bar Slots on CORE-B vertical corners at the parting line (Y = ±122 mm)
    for (const sy of [-1, 1]) {
      const pryCutB = new THREE.Mesh(new THREE.BoxGeometry(2.6 * MM, 18 * MM, 3.6 * MM), matCavityDark);
      pryCutB.position.set(sx * (PLATE_W * 0.5 - 0.6) * MM, sy * 122 * MM, -1.8 * MM);
      const pryLipB = new THREE.Mesh(new THREE.BoxGeometry(0.45 * MM, 19.6 * MM, 4.2 * MM), matSteelChamfer);
      pryLipB.position.set(sx * (PLATE_W * 0.5 + 0.08) * MM, sy * 122 * MM, -2.0 * MM);
      corePlateGroup.add(pryCutB, pryLipB);
    }
    // Real M8 tapped mounting bore on CORE-B flank for transport safety strap (Y = +52 mm, Z = -11 mm)
    addTappedHoleSleeve(corePlateGroup, 4.05, 9.5, sx * (PLATE_W * 0.5 - 4.75), 52, -11, 1.25, {
      axis: sx === 1 ? '+x' : '-x',
      chamferMouth: true,
      mouthSide: 1,
    });
  }

  // B-Side M10×1.5 tapped lifting hole & removable forged DIN 580 eye-bolt on top face of CORE-B (0, +135, -22.7 mm)!
  const eyeBMouthRing = new THREE.Mesh(new THREE.RingGeometry(5.16 * MM, 7.2 * MM, 32), matSteelChamfer);
  eyeBMouthRing.rotation.x = -Math.PI / 2;
  eyeBMouthRing.position.set(0, (PLATE_H * 0.5 + 0.08) * MM, -22.7 * MM);
  const eyeBSpotface = new THREE.Mesh(
    new THREE.RingGeometry(7.2 * MM, 12.6 * MM, 32),
    new THREE.MeshStandardMaterial({ color: '#2b3340', metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide })
  );
  eyeBSpotface.rotation.x = -Math.PI / 2;
  eyeBSpotface.position.set(0, (PLATE_H * 0.5 + 0.05) * MM, -22.7 * MM);
  addTappedHoleSleeve(corePlateGroup, 5.16, 16.0, 0, PLATE_H * 0.5 - 8.0, -22.7, 1.5, {
    axis: 'y',
    chamferMouth: true,
    mouthSide: 1,
  });
  const eyeBBottom = new THREE.Mesh(new THREE.CircleGeometry(5.20 * MM, 28), matCavityDark);
  eyeBBottom.rotation.x = -Math.PI / 2;
  eyeBBottom.position.set(0, (PLATE_H * 0.5 - 16.2) * MM, -22.7 * MM);
  corePlateGroup.add(eyeBMouthRing, eyeBSpotface, eyeBBottom);

  eyeBoltBGroup.position.set(0, PLATE_H * 0.5 * MM, -22.7 * MM);
  const eyeBThread = buildHelicalPipeThread(5.0, 4.92, 14.8, 1.5, matThreadSteel);
  eyeBThread.rotation.x = -Math.PI / 2;
  eyeBThread.position.set(0, -0.9 * MM, 0);
  const eyeBTipCap = new THREE.Mesh(new THREE.CircleGeometry(4.92 * 0.84 * 0.78 * MM, 24), matCavityDark);
  eyeBTipCap.rotation.x = Math.PI / 2;
  eyeBTipCap.position.set(0, -15.7 * MM, 0);
  const eyeBRelief = new THREE.Mesh(new THREE.CylinderGeometry(4.0 * MM, 4.0 * MM, 2.0 * MM, 24), matCavityDark);
  eyeBRelief.position.set(0, -0.5 * MM, 0);
  const eyeBCollarPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(11.6 * MM, 0),
    new THREE.Vector2(12.0 * MM, 1.2 * MM),
    new THREE.Vector2(11.8 * MM, 3.4 * MM),
    new THREE.Vector2(9.2 * MM, 7.2 * MM),
    new THREE.Vector2(7.6 * MM, 10.0 * MM),
    new THREE.Vector2(0, 10.0 * MM),
  ];
  const eyeBCollar = new THREE.Mesh(new THREE.LatheGeometry(eyeBCollarPts, 32), matChromePin);
  eyeBCollar.castShadow = true;
  const eyeBRing = new THREE.Mesh(new THREE.TorusGeometry(13.5 * MM, 4.4 * MM, 20, 40), matChromePin);
  eyeBRing.position.set(0, 23.0 * MM, 0);
  eyeBRing.castShadow = true;
  const eyeBSeatRing = new THREE.Mesh(new THREE.RingGeometry(4.8 * MM, 12.0 * MM, 32), matSteelChamfer);
  eyeBSeatRing.rotation.x = Math.PI / 2;
  eyeBSeatRing.position.set(0, 0.04 * MM, 0);
  eyeBoltBGroup.add(eyeBThread, eyeBTipCap, eyeBRelief, eyeBCollar, eyeBRing, eyeBSeatRing);

  // Numbered IN2 / OUT2 laser-etched port labels + M10 top lifting stamp + 4× bolted corner wear plates on CORE-B!
  for (const [side, py, tex] of [[1, 72, matPortIn2], [1, -72, matPortOut2], [-1, 72, matPortIn2], [-1, -72, matPortOut2]] as const) {
    const lblB = new THREE.Mesh(new THREE.PlaneGeometry(22 * MM, 9 * MM), tex);
    lblB.rotation.y = side * Math.PI * 0.5;
    lblB.position.set(side * (PLATE_W * 0.5 + 0.88) * MM, (py - 12) * MM, -26 * MM);
    lblB.userData.isDecal = true;
    corePlateGroup.add(lblB);
  }
  const m10StampB = new THREE.Mesh(new THREE.PlaneGeometry(18 * MM, 7.5 * MM), matMarkM10);
  m10StampB.rotation.x = -Math.PI / 2;
  m10StampB.position.set(22 * MM, (PLATE_H * 0.5 + 0.14) * MM, -22.7 * MM);
  m10StampB.userData.isDecal = true;
  corePlateGroup.add(m10StampB);
  // 4× Bolted Hardened Steel Corner Wear Plates flanking the core parting face (clear of interlocks & yellow pads!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const wp = new THREE.Mesh(new THREE.BoxGeometry(16 * MM, 26 * MM, 1.8 * MM), matBushingDark);
      wp.position.set(sx * 84 * MM, sy * 24 * MM, -0.7 * MM);
      const wpRim = new THREE.Mesh(new THREE.BoxGeometry(17.2 * MM, 27.2 * MM, 0.35 * MM), matSteelChamfer);
      wpRim.position.set(sx * 84 * MM, sy * 24 * MM, -0.05 * MM);
      corePlateGroup.add(wp, wpRim);
      for (const wy of [-8, 8]) {
        const wScrew = buildHelicalBolt(3.2, 2.2, 1.6, 8, 0.8);
        wScrew.position.set(sx * 84 * MM, (sy * 24 + wy) * MM, -0.15 * MM);
        corePlateGroup.add(wScrew);
      }
    }
  }

  // 4× vivid green corner guide-sleeve rings recessed cleanly inside B-plate (zero Z-fight at parting line!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const gSleeve = new THREE.Mesh(new THREE.CylinderGeometry(15.4 * MM, 15.4 * MM, 14 * MM, 24, 1, true), matGreenSleeve);
      gSleeve.rotation.x = Math.PI / 2;
      gSleeve.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, -7.2 * MM);
      const gFace = new THREE.Mesh(new THREE.RingGeometry(10.2 * MM, 15.4 * MM, 24), matGreenSleeve);
      gFace.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, -0.35 * MM);
      corePlateGroup.add(gSleeve, gFace);
    }
  }

  // Cross-drilled B-side internal cooling channels + real flank G1/4" tapped bores + vertical siphon risers!
  for (const sy of [-1, 1]) {
    const chB = new THREE.Mesh(new THREE.CylinderGeometry(3.4 * MM, 3.4 * MM, (CORE_SPLIT_X * 2 + 2) * MM, 16), matCoolingGlow);
    chB.rotation.z = Math.PI / 2;
    chB.position.set(0, sy * 72 * MM, -26 * MM);
    corePlateGroup.add(chB);
    for (const side of [-1, 1] as const) {
      addTappedHoleSleeve(corePlateGroup, 6.32, coreFlankThick, side * (CORE_SPLIT_X + coreFlankThick * 0.5), sy * 72, -26, 1.337, {
        axis: side === 1 ? '+x' : '-x',
        chamferMouth: true,
        mouthSide: 1,
      });
    }
  }

  // True Sub-Runner Manifold concealed inside solid CORE-B steel (Z = -12 mm, visible in X-ray!) + Side Cold-Slug Riser feeding the solid parting-land Fan Gate!
  const coldSlug = new THREE.Mesh(new THREE.CylinderGeometry(5.5 * MM, 4.8 * MM, 12.5 * MM, 18), matCavityDark);
  coldSlug.rotation.x = Math.PI / 2;
  coldSlug.position.set(0, 0, -6.2 * MM);
  const runnerStem = new THREE.Mesh(new THREE.CylinderGeometry(2.8 * MM, 2.8 * MM, 44 * MM, 14), matMirrorCavity);
  runnerStem.position.set(0, -22 * MM, -12.0 * MM);
  const runnerGroove = new THREE.Mesh(new THREE.CylinderGeometry(2.8 * MM, 2.8 * MM, 49.2 * MM, 14), matMirrorCavity);
  runnerGroove.rotation.z = Math.PI / 2;
  runnerGroove.position.set(-24.6 * MM, -44 * MM, -12.0 * MM);
  const sideSlugRiser = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 12.4 * MM, 16), matCavityDark);
  sideSlugRiser.rotation.x = Math.PI / 2;
  sideSlugRiser.position.set(-49.2 * MM, -44 * MM, -6.0 * MM);
  const fanGatePocketShape = new THREE.Shape();
  fanGatePocketShape.moveTo(-49.2 * MM, -46.2 * MM);
  fanGatePocketShape.lineTo(-37.2 * MM, -48.6 * MM);
  fanGatePocketShape.lineTo(-37.2 * MM, -39.4 * MM);
  fanGatePocketShape.lineTo(-49.2 * MM, -41.8 * MM);
  fanGatePocketShape.closePath();
  const fanGatePocket = new THREE.Mesh(new THREE.ExtrudeGeometry(fanGatePocketShape, { depth: 1.4 * MM, bevelEnabled: false }), matCavityDark);
  fanGatePocket.position.z = -1.2 * MM;
  corePlateGroup.add(coldSlug, runnerStem, runnerGroove, sideSlugRiser, fanGatePocket);

  addCncMark(corePlateGroup, 'CORE-B', 76, 18, [0, -104, 0.15], [0, 0, 0], 'MADE IN TUNISIA', false);
  addCncMark(corePlateGroup, 'CORE-B', 72, 18, [PLATE_W * 0.5 + 0.85, -36, -22], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  addCncMark(corePlateGroup, 'CORE-B', 72, 18, [-(PLATE_W * 0.5 + 0.85), -36, -22], [0, -Math.PI / 2, 0], 'MADE IN TUNISIA', true);

  // Mirror-polished raised MALE phone-case core: exact height Z = 0.00..9.40 mm (bevel included -> ZERO clash with caseBack Z=9.40..11.20!)
  const maleCoreW = CASE_HW - CASE_WALL;
  const maleCoreH = CASE_HH - CASE_WALL;
  const maleCoreDepth = CASE_DEPTH - CASE_WALL; // 9.40 mm exact top face
  const SIPHON_CORES: [number, number][] = [[-12, 18], [12, 18], [-12, -22], [12, -22]];
  const maleCoreShape = createRoundedRectShape(maleCoreW * MM, maleCoreH * MM, (CASE_R - 1.5) * MM);
  for (const [sx, sy] of SIPHON_CORES) {
    maleCoreShape.holes.push(createCirclePath(sx * MM, sy * MM, 5.8 * MM, 28)); // 5.2 mm finished opening after bevel
  }
  const maleCore = new THREE.Mesh(
    new THREE.ExtrudeGeometry(maleCoreShape, { depth: (maleCoreDepth - 0.60) * MM, bevelEnabled: true, bevelThickness: 0.60 * MM, bevelSize: 0.55 * MM, bevelSegments: 3 }),
    matMirrorCavity
  );
  maleCore.castShadow = true;
  // Matched Hardened NAK80 Core Insert Block Frame ("Bloc Noyau") with 4× flush M5 bolts mirroring CAV-A's Bloc Empreinte!
  const coreInsertShape = createRoundedRectShape((CASE_HW + 7.5) * MM, (CASE_HH + 7.5) * MM, (CASE_R + 3.0) * MM);
  coreInsertShape.holes.push(createRoundedRectPath(0, 0, maleCoreW * MM, maleCoreH * MM, (CASE_R - 1.5) * MM));
  const coreInsertFrame = new THREE.Mesh(
    new THREE.ExtrudeGeometry(coreInsertShape, { depth: 0.45 * MM, bevelEnabled: true, bevelThickness: 0.12 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  coreInsertFrame.position.z = -0.35 * MM;
  coreInsertFrame.castShadow = true;
  coreInsertFrame.receiveShadow = true;
  corePlateGroup.add(maleCore, coreInsertFrame);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const coreInsBolt = buildHelicalBolt(3.4, 2.2, 1.8, 10, 0.8);
    coreInsBolt.position.set(sx * (CASE_HW + 4.2) * MM, sy * (CASE_HH + 3.6) * MM, -0.05 * MM);
    corePlateGroup.add(coreInsBolt);
  }
  // Matched 1.5° Drafted Outer Skirt around maleCore walls (tapers from 37.2×79.2 at Z=0 to 36.96×78.96 at Z=8.8 mm!)
  {
    const sampleCoreRect = (hw: number, hh: number, r: number, segPerCorner = 10): [number, number][] => {
      const pts: [number, number][] = [];
      const cs: [number, number, number][] = [
        [ hw - r,  hh - r, 0],
        [-hw + r,  hh - r, Math.PI * 0.5],
        [-hw + r, -hh + r, Math.PI],
        [ hw - r, -hh + r, Math.PI * 1.5],
      ];
      for (const [cx, cy, a0] of cs) {
        for (let i = 0; i <= segPerCorner; i++) {
          const a = a0 + (i / segPerCorner) * Math.PI * 0.5;
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
      }
      return pts;
    };
    const dTan = Math.tan(THREE.MathUtils.degToRad(1.5));
    const p0 = sampleCoreRect(maleCoreW, maleCoreH, CASE_R - 1.5);
    const p1 = sampleCoreRect(maleCoreW - 8.8 * dTan, maleCoreH - 8.8 * dTan, CASE_R - 1.5 - 8.8 * dTan);
    const cPos: number[] = [];
    const cIdx: number[] = [];
    const n = p0.length;
    for (const [px, py] of p0) cPos.push(px * MM, py * MM, 0.0);
    for (const [px, py] of p1) cPos.push(px * MM, py * MM, 8.8 * MM);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      cIdx.push(i, j, n + i, j, n + j, n + i);
    }
    const coreSkirtGeo = new THREE.BufferGeometry();
    coreSkirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    coreSkirtGeo.setIndex(cIdx);
    coreSkirtGeo.computeVertexNormals();
    corePlateGroup.add(new THREE.Mesh(coreSkirtGeo, matMirrorCavity));
  }

  // 4 genuine 3D machined siphon/baffle cooling holes seated flush inside maleCore top (Z = 9.40 mm exact!)
  for (const [sx, sy] of SIPHON_CORES) {
    addSiphonBaffleHole(corePlateGroup, 5.2, maleCoreDepth, sx, sy, maleCoreDepth + 0.02, 1, true);
    // Internal hydraulic riser feeding each siphon bore down into CORE-B's Z=-26 mm cooling manifold (visible in X-ray!)
    const sRiser = new THREE.Mesh(new THREE.CylinderGeometry(2.8 * MM, 2.8 * MM, 26 * MM, 12), matCoolingGlow);
    sRiser.rotation.x = Math.PI / 2;
    sRiser.position.set(sx * MM, sy * MM, -13 * MM);
    corePlateGroup.add(sRiser);
    const targetY = sy >= 0 ? 72 : -72;
    const bridgeLen = Math.abs(targetY - sy);
    const sBridge = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * MM, 2.6 * MM, bridgeLen * MM, 12), matCoolingGlow);
    sBridge.position.set(sx * MM, ((sy + targetY) * 0.5) * MM, -26 * MM);
    corePlateGroup.add(sBridge);
  }

  // Exact-matched Upper-Left Camera Island Shut-off Core Boss (Z = 9.40..11.20 mm) + 5 stepped Chrome Optical Kiss-off Pins!
  const camBoss = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape((CAM_IN_HW - 0.15) * MM, (CAM_IN_HH - 0.15) * MM, (CAM_IN_R - 0.15) * MM), { depth: 1.20 * MM, bevelEnabled: true, bevelThickness: 0.30 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  camBoss.position.set(CAM_X * MM, CAM_Y * MM, (maleCoreDepth + 0.30) * MM); // spans exact Z = 9.40..11.20 mm!
  // Bright 10° lead-in Shut-off Taper collar encircling camBoss base for galling-free mold closing
  const camTaperShape = createRoundedRectShape((CAM_IN_HW + 0.45) * MM, (CAM_IN_HH + 0.45) * MM, (CAM_IN_R + 0.25) * MM);
  camTaperShape.holes.push(createRoundedRectPath(0, 0, (CAM_IN_HW - 0.55) * MM, (CAM_IN_HH - 0.55) * MM, (CAM_IN_R - 0.35) * MM));
  const camTaperCollar = new THREE.Mesh(
    new THREE.ExtrudeGeometry(camTaperShape, { depth: 0.65 * MM, bevelEnabled: true, bevelThickness: 0.14 * MM, bevelSize: 0.14 * MM, bevelSegments: 1 }),
    matSteelChamfer
  );
  camTaperCollar.position.set(CAM_X * MM, CAM_Y * MM, (maleCoreDepth + 0.14) * MM);
  corePlateGroup.add(camBoss, camTaperCollar);
  for (const [lx, ly, lr] of [...LENS_CORES, FLASH_POS, LIDAR_POS]) {
    const lb = new THREE.Mesh(new THREE.CylinderGeometry((lr - 0.45) * MM, lr * MM, 1.9 * MM, 24), matChromePin);
    lb.rotation.x = Math.PI / 2;
    lb.position.set(lx * MM, ly * MM, (CASE_DEPTH + 0.65) * MM); // kisses cleanly inside CAV-A camPocketPlate (12.85 mm)!
    corePlateGroup.add(lb);
  }
  // Precision Rotary Date Stamp (Month/Year 26) + Cavity ID (CAV 01) + Recycling (>PC<) inserts flush on maleCore top (Z = 9.44 mm)
  const dsCollar = new THREE.Mesh(new THREE.TorusGeometry(5.6 * MM, 0.45 * MM, 10, 28), matChromePin);
  dsCollar.position.set(0, -42 * MM, (maleCoreDepth + 0.04) * MM);
  const dsFace = new THREE.Mesh(new THREE.CircleGeometry(5.4 * MM, 28), matDateStamp);
  dsFace.position.set(0, -42 * MM, (maleCoreDepth + 0.06) * MM);
  dsFace.userData.isDecal = true;
  const cavIdDecal = new THREE.Mesh(new THREE.PlaneGeometry(16 * MM, 6.8 * MM), matMarkCav);
  cavIdDecal.position.set(-19 * MM, -42 * MM, (maleCoreDepth + 0.06) * MM);
  cavIdDecal.userData.isDecal = true;
  const pcMarkDecal = new THREE.Mesh(new THREE.PlaneGeometry(16 * MM, 6.8 * MM), matMarkPC);
  pcMarkDecal.position.set(19 * MM, -42 * MM, (maleCoreDepth + 0.06) * MM);
  pcMarkDecal.userData.isDecal = true;
  dateStampGroup.add(dsCollar, dsFace, cavIdDecal, pcMarkDecal);

  // Brass Air Poppet Valve centered cleanly on maleCore top (0, 0, Z = 9.40 mm) to break vacuum during ejection start!
  const apSeat = new THREE.Mesh(new THREE.RingGeometry(2.6 * MM, 4.6 * MM, 22), matBronze);
  apSeat.position.set(0, 0, (maleCoreDepth + 0.05) * MM);
  const apGap = new THREE.Mesh(new THREE.RingGeometry(2.1 * MM, 2.6 * MM, 20), matCavityDark);
  apGap.position.set(0, 0, (maleCoreDepth + 0.04) * MM);
  const apHead = new THREE.Mesh(new THREE.CylinderGeometry(2.05 * MM, 2.25 * MM, 0.65 * MM, 20), matChromePin);
  apHead.rotation.x = Math.PI / 2;
  apHead.position.set(0, 0, (maleCoreDepth - 0.25) * MM);
  corePlateGroup.add(apSeat, apGap, apHead);

  // 4× Guide Pillars (SUJ2 Hard Chrome, seated flush inside SUPP-P shoulder counterbore at Z = -45.4..-49.0 mm!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const pLen = 84;
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(9.98 * MM, 9.98 * MM, pLen * MM, 28), matGuideShaft);
      pil.rotation.x = Math.PI / 2;
      pil.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, (-45.4 + pLen * 0.5) * MM);
      pil.castShadow = true;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(7.2 * MM, 9.98 * MM, 4 * MM, 28), matChromePin);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, (-45.4 + pLen + 2) * MM);
      const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(13.8 * MM, 13.8 * MM, 3.6 * MM, 24), matBronze);
      baseCollar.rotation.x = Math.PI / 2;
      baseCollar.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, -47.2 * MM);
      guidePillarsGroup.add(pil, tip, baseCollar);
      // 3× Machined Circumferential Lubrication Oil Grooves along each guide pillar
      for (const gz of [-22, -2, 18]) {
        const oilGroove = new THREE.Mesh(new THREE.TorusGeometry(9.94 * MM, 0.36 * MM, 8, 28), matCavityDark);
        oilGroove.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, gz * MM);
        guidePillarsGroup.add(oilGroove);
      }
    }
  }

  // Real 3D helical coil spring builder (free length 28.5 mm seated 0.00 mm flush between EJECT-RET -95.6 & SUPP-P -67.1!)
  const SPRING_FREE_LEN = 28.5;
  const buildHelicalCoilSpring = (radiusMM: number, lenMM: number, turns: number, wireRMM: number, mat: THREE.Material) => {
    const pts: THREE.Vector3[] = [];
    const steps = turns * 18;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = t * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radiusMM * MM, Math.sin(a) * radiusMM * MM, (t - 0.5) * lenMM * MM));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, steps, wireRMM * MM, 8, false), mat);
  };

  // 4× Bright Yellow Return-Pin Wear Pads on CORE-B parting face + 4× Blue Coil Springs strictly between SUPP-P & EJECT-RET!
  const blueCoilSprings: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const yPad = new THREE.Mesh(new THREE.CylinderGeometry(9.0 * MM, 9.0 * MM, 2.8 * MM, 22), matAmberSpring);
      yPad.rotation.x = Math.PI / 2;
      yPad.position.set(sx * 72 * MM, sy * 58 * MM, -1.4 * MM); // Flush inside CORE-B parting face (-2.8..0.0 mm)!
      wearPadsGroup.add(yPad);
      // Strictly between EJECT-RET (-95.6) and SUPP-P (-67.1) -> center -81.35 mm, free length 28.5 mm!
      const coil = buildHelicalCoilSpring(10.5, SPRING_FREE_LEN, 5.5, 2.15, matBlueCoilSpring);
      coil.position.set(sx * 46 * MM, sy * 92 * MM, -81.35 * MM);
      blueCoilSprings.push(coil);
      yellowSpringsGroup.add(coil);
    }
  }

  // Support Plate (-67.1..-45.4 mm FLUSH against CORE-B!) with ALL real holes including Ø14.2 guide-pillar counterbores!
  const suppShape = createRoundedRectShape(PLATE_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      suppShape.holes.push(createCirclePath(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 14.2 * MM));  // Guide pillar shoulder bore!
      suppShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM));                    // Return pins Ø11.4
      suppShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 6.6 * MM));  // M12 tie-bolts
    }
  }
  ejCoords.forEach(([ex, ey]) => suppShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM))); // Ejector pins Ø4.7
  suppShape.holes.push(createCirclePath(0, 0, 3.2 * MM, 18)); // Sprue puller Z-pin bore Ø6.4!
  const suppMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(suppShape, { depth: 20.5 * MM, bevelEnabled: true, bevelThickness: 0.6 * MM, bevelSize: 0.6 * MM, bevelSegments: 2 }),
    matClampPlate
  );
  suppMesh.position.z = -66.5 * MM; // spans -67.1..-45.4 mm 0.00 mm flush against CORE-B!
  supportPlateGroup.add(suppMesh);
  // Crisp bore liners, spring seat pockets & central bronze support-pillar socket on SUPP-P
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      addBoreLiner(supportPlateGroup, 14.2, 21.6, sx * PILLAR_X, sy * PILLAR_Y, -56.25, { chamferFront: true, chamferRear: true, segs: 26 });
      addBoreLiner(supportPlateGroup, 5.7, 21.6, sx * 46, sy * 92, -56.25, { chamferFront: true, chamferRear: true, segs: 20 });
      addBoreLiner(supportPlateGroup, 6.6, 21.6, sx * REAR_BOLT_X, sy * REAR_BOLT_Y, -56.25, { chamferFront: true, chamferRear: true, segs: 20 });
      addSeatPocket(supportPlateGroup, 5.7, 13.0, sx * 46, sy * 92, -67.12, -1); // Coil spring seat recess
    }
    for (const sy of [-1, 1]) {
      addBoreLiner(supportPlateGroup, 4.1, 10.2, sx * 88, sy * 68, -62.0, { chamferRear: true, segs: 18 }); // Dowel bores from RISERs
    }
  }
  ejCoords.forEach(([ex, ey]) => {
    addBoreLiner(supportPlateGroup, 2.35, 21.6, ex, ey, -56.25, { chamferFront: true, chamferRear: true, segs: 14 });
  });
  addBoreLiner(supportPlateGroup, 3.2, 21.6, 0, 0, -56.25, { chamferFront: true, chamferRear: true, segs: 18 }); // Sprue puller bore
  addSeatPocket(supportPlateGroup, 0.2, 11.8, 0, -18, -67.12, -1); // Central bronze support-pillar seat socket!

  // Central bronze/gold support pillar spanning 0.00 mm FLUSH between SUPP-P (-67.1) & CLAMP-B (-127.8)
  const suppPillar = new THREE.Mesh(new THREE.CylinderGeometry(11.5 * MM, 11.5 * MM, 60.7 * MM, 24), matBronze);
  suppPillar.rotation.x = Math.PI / 2;
  suppPillar.position.set(0, -18 * MM, -97.45 * MM);
  supportPillarGroup.add(suppPillar);
  addCncMark(supportPlateGroup, 'SUPP-P', 60, 14, [PLATE_W * 0.5 + 0.85, 0, -56.2], [0, Math.PI / 2, 0], 'P20 STEEL', true);
  addCncMark(supportPlateGroup, 'SUPP-P', 60, 14, [-(PLATE_W * 0.5 + 0.85), 0, -56.2], [0, -Math.PI / 2, 0], 'P20 STEEL', true);

  // Spacer Risers (-127.8..-67.1 mm FLUSH between CLAMP-B & SUPP-P!) with real M12 tie-bolt clearance holes
  for (const sx of [-1, 1]) {
    const targetRiserGroup = sx === 1 ? riserRightGroup : riserLeftGroup;
    const rShape = createRoundedRectShape(22 * MM, PLATE_H * 0.5 * MM, 2 * MM);
    for (const sy of [-1, 1]) rShape.holes.push(createCirclePath(0, sy * REAR_BOLT_Y * MM, 6.6 * MM));
    const riser = new THREE.Mesh(
      new THREE.ExtrudeGeometry(rShape, { depth: 59.7 * MM, bevelEnabled: true, bevelThickness: 0.5 * MM, bevelSize: 0.5 * MM, bevelSegments: 2 }),
      matSteelPlate
    );
    riser.position.set(sx * 88 * MM, 0, -127.3 * MM); // spans -127.8..-67.1 mm!
    riser.castShadow = true;
    targetRiserGroup.add(riser);
    for (const sy of [-1, 1]) {
      addBoreLiner(targetRiserGroup, 6.6, 60.6, sx * REAR_BOLT_X, sy * REAR_BOLT_Y, -97.45, { chamferFront: true, chamferRear: true, segs: 20 });
      // DIN 6325 Chrome Dowel Pins (Ø8 mm) protruding from both ends of RISER into SUPP-P and CLAMP-B!
      const dFront = new THREE.Mesh(new THREE.CylinderGeometry(3.98 * MM, 3.98 * MM, 16 * MM, 18), matChromePin);
      dFront.rotation.x = Math.PI / 2;
      dFront.position.set(sx * 88 * MM, sy * 68 * MM, -67.1 * MM);
      const dRear = new THREE.Mesh(new THREE.CylinderGeometry(3.98 * MM, 3.98 * MM, 16 * MM, 18), matChromePin);
      dRear.rotation.x = Math.PI / 2;
      dRear.position.set(sx * 88 * MM, sy * 68 * MM, -127.8 * MM);
      targetRiserGroup.add(dFront, dRear);
    }
    const rTex = makeBoldRiserNameTexture(sx === 1 ? 'RISER-R' : 'RISER-L');
    const rMat = new THREE.MeshBasicMaterial({ map: rTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const rPlane = new THREE.Mesh(new THREE.PlaneGeometry(168 * MM, 42 * MM), rMat);
    rPlane.position.set(sx * (PLATE_W * 0.5 + 0.75) * MM, 0, -97.45 * MM);
    rPlane.rotation.set(0, sx * Math.PI * 0.5, Math.PI * 0.5);
    rPlane.userData.isDecal = true;
    rPlane.raycast = () => {};
    targetRiserGroup.add(rPlane);
  }

  // Mechanical Shot / Cycle Counter bolted on RISER-R lower +X flank (clear of RISER-R blue text!)
  shotCounterGroup.position.set((PLATE_W * 0.5 + 0.6) * MM, -106 * MM, -97.45 * MM);
  const scHousing = new THREE.Mesh(new THREE.BoxGeometry(9.2 * MM, 20 * MM, 34 * MM), matBushingDark);
  scHousing.position.x = 4.6 * MM;
  scHousing.castShadow = true;
  const scBezel = new THREE.Mesh(new THREE.BoxGeometry(1.4 * MM, 16 * MM, 26 * MM), matConnectorGray);
  scBezel.position.x = 9.2 * MM;
  const scFace = new THREE.Mesh(new THREE.PlaneGeometry(24 * MM, 13 * MM), matShotCounterFace);
  scFace.rotation.y = Math.PI / 2;
  scFace.position.x = 10.02 * MM;
  scFace.userData.isDecal = true;
  for (const sz of [-14.2, 14.2]) {
    const scBolt = buildHelicalBolt(2.6, 2.8, 1.4, 8, 0.7);
    scBolt.rotation.y = Math.PI / 2;
    scBolt.position.set(9.2 * MM, 0, sz * MM);
    shotCounterGroup.add(scBolt);
  }
  shotCounterGroup.add(scHousing, scBezel, scFace);

  // Industrial Ejector Return Limit Switch (RISER-L lower -X flank)
  limitSwitchGroup.position.set(-(PLATE_W * 0.5 + 0.6) * MM, -106 * MM, -97.45 * MM);
  const lsBody = new THREE.Mesh(new THREE.BoxGeometry(10.5 * MM, 22 * MM, 26 * MM), matSwitchBlue);
  lsBody.position.x = -5.25 * MM;
  lsBody.castShadow = true;
  const lsHead = new THREE.Mesh(new THREE.BoxGeometry(9.6 * MM, 8.5 * MM, 18 * MM), matBushingDark);
  lsHead.position.set(-5.25 * MM, 15.2 * MM, 0);
  const lsPlunger = new THREE.Mesh(new THREE.CylinderGeometry(2.4 * MM, 2.4 * MM, 8.0 * MM, 14), matChromePin);
  lsPlunger.position.set(-5.25 * MM, 23.2 * MM, 0);
  const lsRoller = new THREE.Mesh(new THREE.CylinderGeometry(3.6 * MM, 3.6 * MM, 3.2 * MM, 16), matBronze);
  lsRoller.rotation.z = Math.PI / 2;
  lsRoller.position.set(-5.25 * MM, 27.6 * MM, 0);
  const lsGland = new THREE.Mesh(new THREE.CylinderGeometry(4.0 * MM, 4.4 * MM, 7.5 * MM, 12), matConduitDark);
  lsGland.position.set(-5.25 * MM, -14.8 * MM, 0);
  const lsLed = new THREE.Mesh(new THREE.SphereGeometry(2.1 * MM, 12, 10), matLedOk);
  lsLed.position.set(-10.8 * MM, 5.5 * MM, 7.5 * MM);
  limitSwitchGroup.add(lsBody, lsHead, lsPlunger, lsRoller, lsGland, lsLed);

  // Top M12 Inductive Proximity Sensor on steel L-bracket bolted to RISER-R top face (moves with RISER-R!)
  const proxGroup = new THREE.Group();
  proxGroup.position.set(88 * MM, (PLATE_H * 0.5) * MM, -97.45 * MM);
  const proxBracket = new THREE.Mesh(new THREE.BoxGeometry(24 * MM, 3.2 * MM, 16 * MM), matSliderSteel);
  proxBracket.position.set(0, 1.6 * MM, 0);
  const proxVertical = new THREE.Mesh(new THREE.BoxGeometry(3.2 * MM, 18 * MM, 16 * MM), matSliderSteel);
  proxVertical.position.set(-10.4 * MM, 10.6 * MM, 0);
  const proxBody = new THREE.Mesh(new THREE.CylinderGeometry(5.6 * MM, 5.6 * MM, 22 * MM, 18), matChromePin);
  proxBody.rotation.z = Math.PI / 2;
  proxBody.position.set(-12 * MM, 13.5 * MM, 0);
  const proxTip = new THREE.Mesh(new THREE.CylinderGeometry(4.8 * MM, 4.8 * MM, 2.2 * MM, 18), matSwitchBlue);
  proxTip.rotation.z = Math.PI / 2;
  proxTip.position.set(-24 * MM, 13.5 * MM, 0);
  const proxLed = new THREE.Mesh(new THREE.SphereGeometry(2.2 * MM, 12, 10), matLedOk);
  proxLed.position.set(-1.2 * MM, 16.5 * MM, 5.2 * MM);
  for (const pz of [-4.5, 4.5]) {
    const pBolt = buildHelicalBolt(2.6, 2.8, 1.4, 8, 0.7);
    pBolt.rotation.x = Math.PI / 2;
    pBolt.position.set(4 * MM, 3.2 * MM, pz * MM);
    proxGroup.add(pBolt);
  }
  proxGroup.add(proxBracket, proxVertical, proxBody, proxTip, proxLed);
  riserRightGroup.add(proxGroup);

  // Laser-Etched Ejector Stroke Scale (0–25 mm) on RISER-L top face: 0 mm EXACTLY under ptrTip at rest (-95.6 mm), 25 mm at full stroke (-70.6 mm)!
  const strokeScalePlate = new THREE.Mesh(new THREE.BoxGeometry(14.2 * MM, 1.4 * MM, 31.6 * MM), matSliderSteel);
  strokeScalePlate.position.set(-88 * MM, (PLATE_H * 0.5 + 0.7) * MM, -83.1 * MM);
  const strokeScaleFace = new THREE.Mesh(new THREE.PlaneGeometry(29.1 * MM, 12.5 * MM), matStrokeScale);
  strokeScaleFace.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
  strokeScaleFace.position.set(-88 * MM, (PLATE_H * 0.5 + 1.46) * MM, -83.1 * MM);
  strokeScaleFace.userData.isDecal = true;
  riserLeftGroup.add(strokeScalePlate, strokeScaleFace);
  const ptrStem = new THREE.Mesh(new THREE.BoxGeometry(2.6 * MM, 20 * MM, 3.2 * MM), matSliderSteel);
  ptrStem.position.set(-57 * MM, 127.0 * MM, -95.6 * MM);
  const ptrArm = new THREE.Mesh(new THREE.BoxGeometry(26 * MM, 2.2 * MM, 2.4 * MM), matSafetyStrapRed);
  ptrArm.position.set(-70 * MM, (PLATE_H * 0.5 + 2.6) * MM, -95.6 * MM);
  const ptrTip = new THREE.Mesh(new THREE.ConeGeometry(2.4 * MM, 5.2 * MM, 4), matSafetyStrapRed);
  ptrTip.rotation.x = Math.PI;
  ptrTip.position.set(-81.5 * MM, (PLATE_H * 0.5 + 2.2) * MM, -95.6 * MM);
  ejRetainerGroup.add(ptrStem, ptrArm, ptrTip);

  // Ejector Plate (-126.4..-109.6) & Ejector Retainer (-110.4..-95.6) with REAL Ø26 mm pillar bore, return/ejector bores, Ø18 mm ejector guide-bushing bores & M8 bolt holes!
  const ejPlateShape = createRoundedRectShape(59 * MM, 118 * MM, 3 * MM);
  ejPlateShape.holes.push(createCirclePath(0, -18 * MM, 13.0 * MM, 24)); // Central bronze support pillar clearance!
  for (const sy of [-1, 1]) ejPlateShape.holes.push(createCirclePath(0, sy * 82 * MM, 9.0 * MM, 24)); // Ejector guide-bushing bores
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) ejPlateShape.holes.push(createCirclePath(sx * 46 * MM, sy * 48 * MM, 4.1 * MM, 16));
  const ejPlate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(ejPlateShape, { depth: 16 * MM, bevelEnabled: true, bevelThickness: 0.4 * MM, bevelSize: 0.4 * MM, bevelSegments: 2 }),
    matEjectPlate
  );
  ejPlate.position.z = -126.0 * MM;

  // EJECT-RET with TRUE Ø13.2×6.6 mm front counterbore pockets so ejBolt heads sit sub-flush (Z = -110.4 .. -95.6 mm)!
  const ejRetRearShape = createRoundedRectShape(59 * MM, 118 * MM, 3 * MM);
  ejRetRearShape.holes.push(createCirclePath(0, -18 * MM, 13.0 * MM, 24)); // Central bronze support pillar clearance!
  for (const sy of [-1, 1]) ejRetRearShape.holes.push(createCirclePath(0, sy * 82 * MM, 9.0 * MM, 24)); // Ejector guide-bushing bores
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ejRetRearShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM, 20)); // Return pins
      ejRetRearShape.holes.push(createCirclePath(sx * 46 * MM, sy * 48 * MM, 4.4 * MM, 16)); // M8 SHCS clearance!
    }
  }
  ejCoords.forEach(([ex, ey]) => ejRetRearShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM, 14))); // Ejector pins
  ejRetRearShape.holes.push(createCirclePath(0, 0, 3.2 * MM, 18)); // Sprue puller Z-pin bore
  const ejRetRear = new THREE.Mesh(
    new THREE.ExtrudeGeometry(ejRetRearShape, { depth: 7.8 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matEjectPlate
  );
  ejRetRear.position.z = -110.2 * MM; // spans -110.4 .. -102.2 mm
  const ejRetFrontShape = createRoundedRectShape(59 * MM, 118 * MM, 3 * MM);
  ejRetFrontShape.holes.push(createCirclePath(0, -18 * MM, 13.0 * MM, 24));
  for (const sy of [-1, 1]) ejRetFrontShape.holes.push(createCirclePath(0, sy * 82 * MM, 9.0 * MM, 24)); // Ejector guide-bushing bores
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ejRetFrontShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM, 20));
      ejRetFrontShape.holes.push(createCirclePath(sx * 46 * MM, sy * 48 * MM, 6.6 * MM, 20)); // Ø13.2 mm M8 CBORE!
    }
  }
  ejCoords.forEach(([ex, ey]) => ejRetFrontShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM, 14)));
  ejRetFrontShape.holes.push(createCirclePath(0, 0, 3.2 * MM, 18)); // Sprue puller Z-pin bore
  const ejRetFront = new THREE.Mesh(
    new THREE.ExtrudeGeometry(ejRetFrontShape, { depth: 6.2 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matEjectPlate
  );
  ejRetFront.position.z = -102.0 * MM; // spans -102.2 .. -95.6 mm
  ejPlateGroup.add(ejPlate);
  ejRetainerGroup.add(ejRetRear, ejRetFront);

  // 2× Hard-Chrome Ejector Guide Pins (Ø12 mm, spanning CLAMP-B -127.8 .. SUPP-P -67.1) + Flanged Bronze Self-Lubricating Guide Bushings!
  for (const sy of [-1, 1]) {
    const egPin = new THREE.Mesh(new THREE.CylinderGeometry(5.98 * MM, 5.98 * MM, 60.7 * MM, 24), matGuideShaft);
    egPin.rotation.x = Math.PI / 2;
    egPin.position.set(0, sy * 82 * MM, -97.45 * MM);
    egPin.castShadow = true;
    const egPinTip = new THREE.Mesh(new THREE.CylinderGeometry(4.5 * MM, 5.98 * MM, 2.4 * MM, 20), matChromePin);
    egPinTip.rotation.x = Math.PI / 2;
    egPinTip.position.set(0, sy * 82 * MM, -65.9 * MM);
    ejGuidePinsGroup.add(egPin, egPinTip);

    // Locating bore liners on SUPP-P and CLAMP-B
    addBoreLiner(supportPlateGroup, 6.2, 8.0, 0, sy * 82, -63.1, { chamferRear: true, segs: 20 });
    addBoreLiner(rearClampGroup, 6.2, 10.0, 0, sy * 82, -132.8, { chamferFront: true, segs: 20 });
    addBoreLiner(ejRetainerGroup, 9.0, 14.8, 0, sy * 82, -103.0, { chamferFront: true, chamferRear: true, segs: 22 });
    addBoreLiner(ejPlateGroup, 9.0, 16.8, 0, sy * 82, -118.0, { chamferFront: true, chamferRear: true, segs: 22 });

    // Flanged self-lubricating bronze guide bushing seated cleanly inside EJECT-RET & EJECT-PLT
    const egBushBody = new THREE.Mesh(new THREE.CylinderGeometry(8.9 * MM, 8.9 * MM, 30.8 * MM, 24, 1, true), matBronze);
    egBushBody.rotation.x = Math.PI / 2;
    egBushBody.position.set(0, sy * 82 * MM, -111.0 * MM);
    const egBushInner = new THREE.Mesh(new THREE.CylinderGeometry(6.15 * MM, 6.15 * MM, 31.0 * MM, 24, 1, true), matBronze);
    egBushInner.rotation.x = Math.PI / 2;
    egBushInner.material = matBronze.clone();
    (egBushInner.material as THREE.MeshPhysicalMaterial).side = THREE.BackSide;
    egBushInner.position.set(0, sy * 82 * MM, -111.0 * MM);
    const egBushFlange = new THREE.Mesh(new THREE.RingGeometry(6.15 * MM, 11.4 * MM, 26), matBronze);
    egBushFlange.position.set(0, sy * 82 * MM, -95.4 * MM);
    const egBushLip = new THREE.Mesh(new THREE.CylinderGeometry(11.4 * MM, 11.4 * MM, 2.2 * MM, 26, 1, true), matBronze);
    egBushLip.rotation.x = Math.PI / 2;
    egBushLip.position.set(0, sy * 82 * MM, -94.5 * MM);
    const egBushFrontRing = new THREE.Mesh(new THREE.RingGeometry(6.15 * MM, 11.4 * MM, 26), matBronze);
    egBushFrontRing.position.set(0, sy * 82 * MM, -93.4 * MM);
    ejGuideBushingsGroup.add(egBushBody, egBushInner, egBushFlange, egBushLip, egBushFrontRing);
  }
  // 4× Ejector stop buttons (Z=-127.8..-126.4) + 4× counterbored M8 bolts (head -102.2..-96.0 = 0.4 mm sub-flush!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const stopBtn = new THREE.Mesh(new THREE.CylinderGeometry(8 * MM, 8 * MM, 1.4 * MM, 18), matBronze);
      stopBtn.rotation.x = Math.PI / 2;
      stopBtn.position.set(sx * 46 * MM, sy * 68 * MM, -127.1 * MM);
      // Urethane bumper / shock-absorbing stop disc collar encircling each bronze stop button
      const uShape = new THREE.Shape();
      uShape.absarc(0, 0, 11.4 * MM, 0, Math.PI * 2, false);
      uShape.holes.push(createCirclePath(0, 0, 8.1 * MM, 20));
      const urethaneDisc = new THREE.Mesh(
        new THREE.ExtrudeGeometry(uShape, { depth: 1.4 * MM, bevelEnabled: false }),
        matUrethaneAmber
      );
      urethaneDisc.position.set(sx * 46 * MM, sy * 68 * MM, -127.8 * MM);
      ejStopButtonsGroup.add(stopBtn, urethaneDisc);
      addCounterboreLiner(ejRetainerGroup, 6.6, 4.4, -102.2, -95.6, sx * 46, sy * 48);
      addBoreLiner(ejRetainerGroup, 4.4, 8.2, sx * 46, sy * 48, -106.3, { chamferRear: true });
      addBoreLiner(ejRetainerGroup, 5.7, 14.8, sx * 46, sy * 92, -103.0, { chamferFront: true, segs: 20 });
      addSeatPocket(ejRetainerGroup, 5.7, 13.0, sx * 46, sy * 92, -95.58, 1);   // Front coil-spring locating seat!
      addSeatPocket(ejRetainerGroup, 5.7, 8.2, sx * 46, sy * 92, -110.42, -1);  // Return-pin head pocket!
      addSeatPocket(ejPlateGroup, 0.2, 8.2, sx * 46, sy * 92, -109.58, 1);      // Return-pin head seat on EJECT-PLT
      addSeatPocket(ejPlateGroup, 0.2, 8.2, sx * 46, sy * 68, -126.42, -1);     // Stop-button mounting seat on EJECT-PLT
      addTappedHoleSleeve(ejPlateGroup, 4.05, 16, sx * 46, sy * 48, -118.0, 1.25, { chamferMouth: true, mouthSide: 1 }); // Female M8 tapped sleeves inside EJECT-PLT!
      const ejBolt = buildHelicalBolt(5.8, 6.2, 3.6, 20, 1.25);
      ejBolt.position.set(sx * 46 * MM, sy * 48 * MM, -102.2 * MM); // 11.8 mm engaged in EJECT-PLT, 6.9 mm clear of SUPP-P at full stroke!
      ejRetainerBoltsGroup.add(ejBolt);
      ejRetBoltMeshes.push(ejBolt);
    }
  }
  // Central support-pillar clearance bores, ejector-pin bores/head pockets & press KO ejector-rod threaded socket!
  addBoreLiner(ejRetainerGroup, 13.0, 14.8, 0, -18, -103.0, { chamferFront: true, chamferRear: true, segs: 26 });
  addBoreLiner(ejPlateGroup, 13.0, 16.8, 0, -18, -118.0, { chamferFront: true, chamferRear: true, segs: 26 });
  ejCoords.forEach(([ex, ey]) => {
    addBoreLiner(ejRetainerGroup, 2.35, 14.8, ex, ey, -103.0, { chamferFront: true, segs: 14 });
    addSeatPocket(ejRetainerGroup, 2.35, 4.2, ex, ey, -110.42, -1); // Ejector-pin Ø8 head recess!
    addSeatPocket(ejPlateGroup, 0.2, 4.2, ex, ey, -109.58, 1);       // Ejector-pin head backing seat!
  });
  addTappedHoleSleeve(ejPlateGroup, 10.2, 12.0, 0, 24, -120.4, 2.0, { chamferMouth: true, mouthSide: -1 }); // Press KO ejector rod M20 socket!
  addCncMark(ejRetainerGroup, 'EJECT-RET', 78, 18, [0, 38, -95.4], [0, 0, 0], 'S50C STEEL', false);
  addCncMark(ejPlateGroup, 'EJECT-PLT', 78, 18, [0, 38, -126.6], [0, Math.PI, 0], 'S50C STEEL', false);

  // 8× REAL Stepped Ejector Pins (Ø8×4 mm retainer head seated at Z = -110, shaft L=119.4 mm flush with maleCore interior Z = +9.4 mm!)
  ejCoords.forEach(([ex, ey]) => {
    const ep = new THREE.Mesh(new THREE.CylinderGeometry(2.1 * MM, 2.1 * MM, 119.4 * MM, 12), matChromePin);
    ep.rotation.x = Math.PI / 2;
    ep.position.set(ex * MM, ey * MM, -50.3 * MM);
    const epHead = new THREE.Mesh(new THREE.CylinderGeometry(4.0 * MM, 4.0 * MM, 4.0 * MM, 14), matChromePin);
    epHead.rotation.x = Math.PI / 2;
    epHead.position.set(ex * MM, ey * MM, -112.0 * MM);
    ejPinsOnlyGroup.add(ep, epHead);
  });
  // Central Sprue Puller Z-Pin (Ø6.0 mm shaft entering CORE-B cold-slug well at (0, 0, -4 mm) with undercut hook tip!)
  const spPin = new THREE.Mesh(new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 108.8 * MM, 16), matChromePin);
  spPin.rotation.x = Math.PI / 2;
  spPin.position.set(0, 0, -55.6 * MM);
  const spHead = new THREE.Mesh(new THREE.CylinderGeometry(5.2 * MM, 5.2 * MM, 4.0 * MM, 18), matChromePin);
  spHead.rotation.x = Math.PI / 2;
  spHead.position.set(0, 0, -112.0 * MM);
  const spHook = new THREE.Mesh(new THREE.BoxGeometry(4.2 * MM, 1.4 * MM, 3.0 * MM), matBushingDark);
  spHook.rotation.z = 0.42;
  spHook.position.set(0, 1.4 * MM, -2.0 * MM); // Undercut Z-hook gripping cooled cold-slug sprue!
  ejPinsOnlyGroup.add(spPin, spHead, spHook);
  addBoreLiner(ejRetainerGroup, 3.2, 14.8, 0, 0, -103.0, { chamferFront: true, segs: 18 });
  addSeatPocket(ejRetainerGroup, 3.2, 5.4, 0, 0, -110.42, -1);
  addSeatPocket(ejPlateGroup, 0.2, 5.4, 0, 0, -109.58, 1);

  // 2× Real 8° Angled Internal Lifters (Spark-mould style: yellow angled rod + cyan/magenta undercut head + bronze guide bushings + bronze T-slot base shoe!)
  const matLifterCyan = new THREE.MeshPhysicalMaterial({ color: '#06b6d4', metalness: 0.45, roughness: 0.28, clearcoat: 0.45 });
  const matLifterMagenta = new THREE.MeshPhysicalMaterial({ color: '#db2777', metalness: 0.45, roughness: 0.28, clearcoat: 0.45 });
  for (const sx of [-1, 1] as const) {
    const lUnit = new THREE.Group();
    const headX = sx * 35.4; // Right inside smartphone case inner side-wall undercut (clear of X=±37.2 mm!)
    const baseZ = -95.6;
    const topZ = 6.9; // Strictly inside cavity height (Z = 4.6..9.2 mm, 0.2 mm clear BELOW caseBack Z = 9.40 mm!)
    const runZ = topZ - baseZ; // 102.5 mm
    const baseX = headX - sx * runZ * LIFTER_TAN; // Slopes inward cleanly to EJECT-RET!
    const rodStart = new THREE.Vector3(baseX * MM, 2.0 * MM, baseZ * MM);
    const rodEnd = new THREE.Vector3(headX * MM, 2.0 * MM, topZ * MM);
    const rodVec = new THREE.Vector3().subVectors(rodEnd, rodStart);
    const rodLen = rodVec.length();
    const rodDir = rodVec.clone().normalize();
    const rodMid = new THREE.Vector3().addVectors(rodStart, rodEnd).multiplyScalar(0.5);

    // Yellow hardened angled lifter rod
    const lRod = new THREE.Mesh(new THREE.CylinderGeometry(2.3 * MM, 2.3 * MM, rodLen, 16), matAmberSpring);
    lRod.position.copy(rodMid);
    lRod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rodDir);
    lRod.castShadow = true;

    // Color-coded internal undercut lifter head (cyan on R, magenta on L — strictly inside Z = 4.6..9.2 mm!)
    const lHeadMat = sx === 1 ? matLifterCyan : matLifterMagenta;
    const lHead = new THREE.Mesh(new THREE.BoxGeometry(3.4 * MM, 12.8 * MM, 4.6 * MM), lHeadMat);
    lHead.position.set(headX * MM, 2.0 * MM, topZ * MM);
    lHead.castShadow = true;
    const lLip = new THREE.Mesh(new THREE.BoxGeometry(2.0 * MM, 9.6 * MM, 1.8 * MM), lHeadMat);
    lLip.position.set((headX + sx * 1.45) * MM, 2.0 * MM, 5.5 * MM); // Engages inner rim snap-undercut cleanly!

    // Bronze T-slot sliding base shoe seated flush on EJECT-RET front face (Z = -95.6 mm)
    const lShoe = new THREE.Mesh(new THREE.BoxGeometry(10.8 * MM, 11.6 * MM, 7.6 * MM), matBronze);
    lShoe.position.set(baseX * MM, 2.0 * MM, (baseZ + 3.8) * MM);
    lShoe.castShadow = true;
    const lShoePin = new THREE.Mesh(new THREE.CylinderGeometry(2.0 * MM, 2.0 * MM, 12.2 * MM, 12), matChromePin);
    lShoePin.rotation.x = Math.PI / 2;
    lShoePin.position.set(baseX * MM, 2.0 * MM, (baseZ + 3.8) * MM);

    lUnit.add(lRod, lHead, lLip, lShoe, lShoePin);
    liftersGroup.add(lUnit);
    lifterUnits.push({ group: lUnit, sx });

    // Stationary diagonal bronze guide bushings + dark machined bore liners inside CORE-B and SUPP-P aligned along exact 8° rod axis!
    const addLifterGuide = (parent: THREE.Object3D, zMM: number, bushLenMM: number, boreLenMM: number) => {
      const t = (zMM - baseZ) / runZ;
      const gx = baseX + (headX - baseX) * t;
      const bush = new THREE.Mesh(new THREE.CylinderGeometry(4.2 * MM, 4.2 * MM, bushLenMM * MM, 16, 1, true), matBronze);
      bush.position.set(gx * MM, 2.0 * MM, zMM * MM);
      bush.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rodDir);
      parent.add(bush);
      addBoreLiner(parent, 3.1, boreLenMM, gx, 2.0, zMM, { dir: rodDir, chamferFront: true, chamferRear: true, segs: 16 });
    };
    addLifterGuide(corePlateGroup, -22.7, 14.0, 44.8);
    addLifterGuide(supportPlateGroup, -56.25, 16.0, 21.4);

    // Bolted T-slot guide rail gibs on EJECT-RET front face cradling the bronze sliding shoe!
    for (const ry of [-8.2, 8.2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(19.6 * MM, 4.4 * MM, 6.2 * MM), matBushingDark);
      rail.position.set((baseX - sx * 1.4) * MM, (2.0 + ry) * MM, (baseZ + 3.1) * MM);
      const railChamfer = new THREE.Mesh(new THREE.BoxGeometry(20.0 * MM, 4.8 * MM, 0.4 * MM), matSteelChamfer);
      railChamfer.position.set((baseX - sx * 1.4) * MM, (2.0 + ry) * MM, (baseZ + 6.25) * MM);
      ejRetainerGroup.add(rail, railChamfer);
      for (const rx of [-6.4, 6.4]) {
        const gScrew = buildHelicalBolt(2.6, 1.8, 1.4, 8, 0.7);
        gScrew.position.set((baseX - sx * 1.4 + rx) * MM, (2.0 + ry) * MM, (baseZ + 5.8) * MM);
        ejRetainerGroup.add(gScrew);
      }
    }
  }

  /** Drives true 8° diagonal lifter kinematics & updates return-confirmation limit-switch LEDs */
  const setLifterStroke = (ejMM: number) => {
    const radialRelease = ejMM * LIFTER_TAN * MM;
    for (const lu of lifterUnits) {
      lu.group.position.x = -lu.sx * radialRelease;
    }
    const isHome = Math.abs(ejMM) < 1.5;
    lsLed.material = isHome ? matLedOk : matLedTrip;
    proxLed.material = isHome ? matLedOk : matLedTrip;
  };

  // 4× REAL Stepped Return Pins (Ø16×5 mm retainer head seated at Z = -110 mm, shaft runs 110 mm -> Z = 0!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rp = new THREE.Mesh(new THREE.CylinderGeometry(5.5 * MM, 5.5 * MM, 110 * MM, 16), matChromePin);
      rp.rotation.x = Math.PI / 2;
      rp.position.set(sx * 46 * MM, sy * 92 * MM, -55 * MM);
      const rpHead = new THREE.Mesh(new THREE.CylinderGeometry(8.0 * MM, 8.0 * MM, 5.0 * MM, 18), matChromePin);
      rpHead.rotation.x = Math.PI / 2;
      rpHead.position.set(sx * 46 * MM, sy * 92 * MM, -112.5 * MM);
      returnPinsGroup.add(rp, rpHead);
    }
  }

  // Rear Clamping Plate (Z = -153.2 .. -127.8 mm) with KO Ø30 bore & TRUE Ø21×13.0 mm M12 counterbore pockets!
  const rearClampInnerShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  rearClampInnerShape.holes.push(createCirclePath(0, 24 * MM, 15.0 * MM, 28)); // KO press ejector rod bore!
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) rearClampInnerShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 6.6 * MM));
  const rearClampInnerMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(rearClampInnerShape, { depth: 12.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matOuterClampOrange
  );
  rearClampInnerMesh.position.z = -140.0 * MM; // spans -140.2 .. -127.8 mm
  const rearClampOuterShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  rearClampOuterShape.holes.push(createCirclePath(0, 24 * MM, 15.0 * MM, 28));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) rearClampOuterShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 10.5 * MM, 26)); // Ø21 mm M12 CBORE!
  const rearClampOuterMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(rearClampOuterShape, { depth: 12.6 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matOuterClampOrange
  );
  rearClampOuterMesh.position.z = -153.0 * MM; // spans -153.2 .. -140.2 mm flush with movingPlaten (-153.2 mm)!
  rearClampGroup.add(rearClampInnerMesh, rearClampOuterMesh);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    addCounterboreLiner(rearClampGroup, 10.5, 6.6, -140.2, -153.2, sx * REAR_BOLT_X, sy * REAR_BOLT_Y);
    addBoreLiner(rearClampGroup, 6.6, 12.4, sx * REAR_BOLT_X, sy * REAR_BOLT_Y, -134.0, { chamferFront: true });
    addBoreLiner(rearClampGroup, 4.1, 10.2, sx * 88, sy * 68, -132.9, { chamferFront: true, segs: 18 }); // Dowel bores from RISERs
    addSeatPocket(rearClampGroup, 0.2, 8.4, sx * 46, sy * 68, -127.78, 1); // Stop-button landing pad on CLAMP-B
  }
  addBoreLiner(rearClampGroup, 15.0, 25.4, 0, 24, -140.5, { chamferFront: true, chamferRear: true, segs: 28 }); // KO Ø30 bore liner!
  addSeatPocket(rearClampGroup, 0.2, 11.8, 0, -18, -127.78, 1); // Central bronze support-pillar locating pocket!
  addCncMark(rearClampGroup, 'CLAMP-B', 102, 22, [0, -82, -153.5], [0, Math.PI, 0], 'MADE IN TUNISIA • KO Ø30', false);
  addCncMark(rearClampGroup, 'CLAMP-B', 64, 15, [CLAMP_W * 0.5 + 0.85, 0, -140.5], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  // Crisp M12 laser-etched bolt size stamps beside CLAMP-B rear counterbores
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const m12B = new THREE.Mesh(new THREE.PlaneGeometry(15 * MM, 6.2 * MM), matMarkM12);
    m12B.rotation.y = Math.PI;
    m12B.position.set(sx * (REAR_BOLT_X - 19.5) * MM, sy * REAR_BOLT_Y * MM, -153.36 * MM);
    m12B.userData.isDecal = true;
    rearClampGroup.add(m12B);
  }
  // ISO Heat/Pinch/42 KG warning label + Hydraulic Clamping U-Slots on CLAMP-B!
  const hazB = new THREE.Mesh(new THREE.PlaneGeometry(24 * MM, 10 * MM), matHazardBadge);
  hazB.rotation.y = Math.PI * 0.5;
  hazB.position.set((CLAMP_W * 0.5 + 0.88) * MM, 88 * MM, -140.5 * MM);
  hazB.userData.isDecal = true;
  rearClampGroup.add(hazB);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const uSlotB = new THREE.Mesh(new THREE.BoxGeometry(4.2 * MM, 18 * MM, 12.6 * MM), matCavityDark);
    uSlotB.position.set(sx * (CLAMP_W * 0.5 - 1.4) * MM, sy * 58 * MM, -140.5 * MM);
    const uRimB = new THREE.Mesh(new THREE.BoxGeometry(0.45 * MM, 19.6 * MM, 13.6 * MM), matSteelChamfer);
    uRimB.position.set(sx * (CLAMP_W * 0.5 + 0.12) * MM, sy * 58 * MM, -140.5 * MM);
    rearClampGroup.add(uSlotB, uRimB);
  }
  // 4× REAL 118 mm Long M12 SHCS Tie-Bolts recessed inside CLAMP-B Ø21×13 mm CBORE (head 0.5 mm SUB-FLUSH!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const washer = buildFlatWasher(9.9, 6.5, 1.5, matChromePin);
      washer.position.set(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, -140.95 * MM); // spans -141.7..-140.2 inside CBORE!
      rearWashersGroup.add(washer);
      const bolt = buildHelicalBolt(9.0, 11.0, 5.8, 118, 1.75);
      bolt.rotation.y = Math.PI;
      bolt.position.set(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, -141.7 * MM); // head -152.7..-141.7 (0.5 mm sub-flush!), tip -23.7 (1.81×D in CORE-B!)
      rearBoltOnlyGroup.add(bolt);
      rearBoltMeshes.push(bolt);
    }
  }

  // =========================================================================
  // 7. CRYSTAL-CLEAR MOLDED PHONE CASE (Ref frames 00:07–00:12!)
  // =========================================================================
  // Unified 1.5° Drafted outer rim sized INCLUDING bevels (exact 39.0×81.0 at Z=0 -> 38.74×80.74 at Z=10.0 mm, ZERO overhang!)
  const draftRimInset = 10.0 * Math.tan(THREE.MathUtils.degToRad(1.5));
  const rimBevel = 0.40;
  const caseOuter = createRoundedRectShape((CASE_HW - rimBevel - draftRimInset * 0.5) * MM, (CASE_HH - rimBevel - draftRimInset * 0.5) * MM, (CASE_R - rimBevel - draftRimInset * 0.5) * MM);
  caseOuter.holes.push(createRoundedRectPath(0, 0, (CASE_HW - CASE_WALL + rimBevel - draftRimInset * 0.5) * MM, (CASE_HH - CASE_WALL + rimBevel - draftRimInset * 0.5) * MM, (CASE_R - 1.5 + rimBevel - draftRimInset * 0.5) * MM));
  const caseRim = new THREE.Mesh(
    new THREE.ExtrudeGeometry(caseOuter, { depth: (CASE_DEPTH - 2.2) * MM, bevelEnabled: true, bevelThickness: 0.50 * MM, bevelSize: rimBevel * MM, bevelSegments: 3 }),
    matClearCase
  );
  caseRim.position.z = 0.50 * MM; // spans exact Z = 0.00..10.00 mm!
  moldedCaseGroup.add(caseRim);
  caseMeshes.push(caseRim);

  // Clear rear plate matching 1.5° drafted cavity floor (Z = 9.40..11.20 mm exact!) with exact upper-left camera aperture
  const caseBackShape = createRoundedRectShape((CASE_HW - draftRimInset - 0.25) * MM, (CASE_HH - draftRimInset - 0.25) * MM, (CASE_R - draftRimInset - 0.25) * MM);
  caseBackShape.holes.push(createRoundedRectPath(CAM_X * MM, CAM_Y * MM, (CAM_IN_HW + 0.25) * MM, (CAM_IN_HH + 0.25) * MM, (CAM_IN_R + 0.25) * MM));
  const caseBack = new THREE.Mesh(
    new THREE.ExtrudeGeometry(caseBackShape, { depth: 1.20 * MM, bevelEnabled: true, bevelThickness: 0.30 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matClearCase
  );
  caseBack.position.z = 9.70 * MM; // exact Z = 9.40 .. 11.20 mm!
  moldedCaseGroup.add(caseBack);
  caseMeshes.push(caseBack);

  // Molded optical camera bridge plate seated cleanly inside the hole (ZERO Z-fighting!) + crisp triple-lens bezel rings
  const caseCamBridgeShape = createRoundedRectShape((CAM_IN_HW - 0.04) * MM, (CAM_IN_HH - 0.04) * MM, (CAM_IN_R - 0.04) * MM);
  for (const [lx, ly, lr] of [...LENS_CORES, FLASH_POS, LIDAR_POS]) {
    caseCamBridgeShape.holes.push(createCirclePath((lx - CAM_X) * MM, (ly - CAM_Y) * MM, lr * MM, 28));
  }
  const caseCamBridge = new THREE.Mesh(
    new THREE.ExtrudeGeometry(caseCamBridgeShape, { depth: 1.60 * MM, bevelEnabled: false }),
    matClearCase
  );
  caseCamBridge.position.set(CAM_X * MM, CAM_Y * MM, 9.55 * MM);
  moldedCaseGroup.add(caseCamBridge);
  caseMeshes.push(caseCamBridge);
  for (const [lx, ly, lr] of LENS_CORES) {
    const lensLipShape = new THREE.Shape();
    lensLipShape.absarc(0, 0, (lr + 1.05) * MM, 0, Math.PI * 2, false);
    lensLipShape.holes.push(createCirclePath(0, 0, lr * MM, 28));
    const lensLip = new THREE.Mesh(
      new THREE.ExtrudeGeometry(lensLipShape, { depth: 0.55 * MM, bevelEnabled: true, bevelThickness: 0.14 * MM, bevelSize: 0.14 * MM, bevelSegments: 2 }),
      matClearCase
    );
    lensLip.position.set(lx * MM, ly * MM, 11.15 * MM);
    moldedCaseGroup.add(lensLip);
    caseMeshes.push(lensLip);
  }

  // Raised protective rounded-square camera island bezel nested cleanly inside CAV-A camera pocket (Z = 11.04..12.96 mm)
  const camLipShape = createRoundedRectShape((CAM_HW - 0.18) * MM, (CAM_HH - 0.18) * MM, (CAM_R - 0.18) * MM);
  camLipShape.holes.push(createRoundedRectPath(0, 0, (CAM_IN_HW + 0.18) * MM, (CAM_IN_HH + 0.18) * MM, (CAM_IN_R + 0.18) * MM));
  const camLip = new THREE.Mesh(
    new THREE.ExtrudeGeometry(camLipShape, { depth: 1.60 * MM, bevelEnabled: true, bevelThickness: 0.16 * MM, bevelSize: 0.18 * MM, bevelSegments: 2 }),
    matClearCase
  );
  camLip.position.set(CAM_X * MM, CAM_Y * MM, 11.20 * MM);
  moldedCaseGroup.add(camLip);
  caseMeshes.push(camLip);

  // Tactile side button bumps (left volume/action, right power) fused cleanly into 1.5° drafted caseRim wall at Z=5.0 mm
  for (const [bx, by, bh] of [[-CASE_HW - 0.25, 36, 10], [-CASE_HW - 0.25, 18, 12], [-CASE_HW - 0.25, 2, 12], [CASE_HW + 0.25, 18, 18]]) {
    const btn = new THREE.Mesh(new THREE.BoxGeometry(1.2 * MM, bh * MM, 3.0 * MM), matClearCase);
    btn.position.set(bx * MM, by * MM, 5.0 * MM);
    moldedCaseGroup.add(btn);
    caseMeshes.push(btn);
  }
  // Bottom USB-C pill & dual speaker chamfered cutout frames (replaces opaque black boxes with clean molded rims!)
  const matPortRim = new THREE.MeshPhysicalMaterial({ color: '#94a3b8', transparent: true, opacity: 0.34, metalness: 0.2, roughness: 0.22 });
  for (const [ux, uw] of [[0, 10.6], [-18, 8.8], [18, 8.8]] as [number, number][]) {
    const portPillShape = createRoundedRectShape((uw * 0.5 + 0.7) * MM, 2.2 * MM, 1.3 * MM);
    portPillShape.holes.push(createRoundedRectPath(0, 0, (uw * 0.5) * MM, 1.45 * MM, 0.9 * MM));
    const portFrame = new THREE.Mesh(new THREE.ExtrudeGeometry(portPillShape, { depth: 2.0 * MM, bevelEnabled: false }), matPortRim);
    portFrame.rotation.x = Math.PI / 2;
    portFrame.position.set(ux * MM, -(CASE_HH - 1.9) * MM, 4.0 * MM);
    moldedCaseGroup.add(portFrame);
    caseMeshes.push(portFrame);
  }
  // Connected trapezoidal fan-gate tab & cold-runner stub flush at the parting line (Z = 0.0..1.4 mm -> ZERO vertical gap!)
  const gateShape = new THREE.Shape();
  gateShape.moveTo(-49.2 * MM, -46.1 * MM);
  gateShape.lineTo(-38.9 * MM, -48.4 * MM);
  gateShape.lineTo(-38.9 * MM, -39.6 * MM);
  gateShape.lineTo(-49.2 * MM, -41.9 * MM);
  gateShape.closePath();
  const gateTab = new THREE.Mesh(new THREE.ExtrudeGeometry(gateShape, { depth: 1.4 * MM, bevelEnabled: false }), matClearCase);
  gateTab.position.z = -0.35 * MM;
  const runnerStub = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * MM, 2.6 * MM, 12.6 * MM, 12), matClearCase);
  runnerStub.rotation.x = Math.PI / 2;
  runnerStub.position.set(-49.2 * MM, -44 * MM, -5.8 * MM);
  moldedCaseGroup.add(gateTab, runnerStub);
  caseMeshes.push(gateTab, runnerStub);
  // Crisp CNC-embossed MADE IN TUNISIA + ABDELKADER BAHRI mark on BOTH rear outer face & inner edge of phone case
  addCncMark(moldedCaseGroup, 'CASE-PC', 54, 11, [0, 0, CASE_DEPTH + 0.25], [0, 0, 0], 'MADE IN TUNISIA', false);
  addCncMark(moldedCaseGroup, 'CASE-PC', 48, 9, [0, -68, 9.35], [0, Math.PI, 0], 'MADE IN TUNISIA', false);

  // Keep reference for raycast exclusion compatibility
  const moltenOverlay = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape((CASE_HW - 0.5) * MM, (CASE_HH - 0.5) * MM, CASE_R * MM), { depth: CASE_DEPTH * MM, bevelEnabled: false }),
    matMoltenResin
  );
  moltenOverlay.visible = false;
  moltenOverlay.raycast = () => {};
  moldedCaseGroup.add(moltenOverlay);

  // =========================================================================
  // 8. HEATED INJECTION UNIT (NOZZLE + BARREL + HEATER BANDS) & X-RAY MELT FLOW
  // =========================================================================
  const nozzleUnitGroup = new THREE.Group();
  nozzleUnitGroup.visible = false;
  // Narrow Ø6.4 mm nozzle tip (-Z) seats flush into sprue orifice at Z = +76 mm; wide Ø22.4 mm base (+Z) joins barrel at Z = +110 mm!
  const injNozzleTip = new THREE.Mesh(new THREE.CylinderGeometry(11.2 * MM, 3.2 * MM, 34 * MM, 28), matChromePin);
  injNozzleTip.rotation.x = Math.PI / 2;
  injNozzleTip.position.z = 93 * MM;
  const injBarrel = new THREE.Mesh(new THREE.CylinderGeometry(20 * MM, 20 * MM, 138 * MM, 32), matPressGray);
  injBarrel.rotation.x = Math.PI / 2;
  injBarrel.position.z = 179 * MM;
  nozzleUnitGroup.add(injNozzleTip, injBarrel);
  for (const bz of [128, 164, 200]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(21.8 * MM, 21.8 * MM, 19 * MM, 32), matHeaterBand);
    band.rotation.x = Math.PI / 2;
    band.position.z = bz * MM;
    const bandTerm = new THREE.Mesh(new THREE.BoxGeometry(10 * MM, 10 * MM, 10 * MM), matBushingDark);
    bandTerm.position.set(0, 24 * MM, bz * MM);
    nozzleUnitGroup.add(band, bandTerm);
  }
  const hopperNeck = new THREE.Mesh(new THREE.CylinderGeometry(12 * MM, 10 * MM, 26 * MM, 20), matSliderSteel);
  hopperNeck.position.set(0, 30 * MM, 226 * MM);
  const hopperCone = new THREE.Mesh(new THREE.CylinderGeometry(32 * MM, 12 * MM, 38 * MM, 24), matBenchSteel);
  hopperCone.position.set(0, 62 * MM, 226 * MM);
  const hopperGlow = new THREE.Mesh(new THREE.CylinderGeometry(25 * MM, 14 * MM, 8 * MM, 20), matMoltenFlow);
  hopperGlow.position.set(0, 74 * MM, 226 * MM);
  nozzleUnitGroup.add(hopperNeck, hopperCone, hopperGlow);
  moldRoot.add(nozzleUnitGroup);

  // --- Exact-Geometry Progressive Molten Plastic Cavity Fill Shader ---
  // Uses the real hollow phone case meshes (rim, rear wall, camera lip, buttons, fan gate & runner stub)
  // so molten PC/TPU visibly flows around the camera island and fills the true 1.8 mm wall geometry!
  const matCavityMeltShader = new THREE.ShaderMaterial({
    uniforms: {
      uFill: { value: 0.0 },
      uCool: { value: 0.0 },
      uTime: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uGatePos: { value: new THREE.Vector3(-(CASE_HW + 0.5) * MM, -44.0 * MM, 0.5 * MM) },
      uMaxDist: { value: 2.98 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uFill;
      uniform float uCool;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uGatePos;
      uniform float uMaxDist;
      varying vec3 vLocalPos;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        if (uOpacity <= 0.005 || uFill <= 0.002) discard;
        // Organic anisotropic melt-front distance from fan gate (-39, -44, 4.5 mm)
        vec3 rel = vLocalPos - uGatePos;
        float dist = length(vec3(rel.x * 1.02, rel.y * 0.90, rel.z * 0.45));
        float wave = sin(rel.y * 10.5 - uTime * 3.8) * 0.032 + cos(rel.x * 12.0 + uTime * 2.4) * 0.022;
        float flowCoord = (dist + wave) / max(0.01, uMaxDist);
        float front = uFill * 1.14;
        if (flowCoord > front) discard;

        float edgeDist = front - flowCoord;
        float frontGlow = (1.0 - smoothstep(0.0, 0.11, edgeDist)) * (1.0 - smoothstep(0.95, 1.12, uFill));
        float shear = 0.5 + 0.5 * sin(dist * 18.0 - uTime * 7.5);
        float flowStreak = shear * 0.16 * (1.0 - uCool * 0.85);

        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.2);

        // Thermal cooling ramp: 280°C incandescent orange -> warm amber -> cool optical PC/TPU cyan-white
        vec3 hotCore = vec3(1.00, 0.36, 0.05);
        vec3 hotTip  = vec3(1.00, 0.89, 0.58);
        vec3 warmCol = vec3(0.98, 0.58, 0.12);
        vec3 coolCol = vec3(0.28, 0.78, 0.96);

        vec3 col;
        if (uCool < 0.48) {
          float k = uCool / 0.48;
          col = mix(hotCore, warmCol, k * 0.72);
        } else {
          float k = (uCool - 0.48) / 0.52;
          col = mix(mix(hotCore, warmCol, 0.72), coolCol, k);
        }
        // Brighter hot zone closest to gate & white-hot leading melt front
        float gateHeat = (1.0 - clamp(flowCoord, 0.0, 1.0)) * 0.24 * (1.0 - uCool);
        col += vec3(1.0, 0.55, 0.18) * (flowStreak + gateHeat);
        col = mix(col, hotTip, frontGlow * 0.88);
        // Subtle PBR-like specular contour so walls & camera bezel read sharply in 3D
        float spec = pow(max(0.0, dot(reflect(-normalize(vec3(0.55, 0.75, 0.85)), n), v)), 22.0);
        col += vec3(1.0, 0.96, 0.90) * spec * 0.35;
        col += mix(vec3(1.0, 0.76, 0.38), vec3(0.68, 0.93, 1.0), uCool) * fres * 0.42;

        float softEdge = smoothstep(0.0, 0.025, edgeDist);
        float alpha = clamp(uOpacity * softEdge * (0.94 + fres * 0.06), 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  // Solidifying translucent handoff material so the exact finished phone case fades cleanly in as the melt cools
  const matSolidifyingCase = new THREE.MeshPhysicalMaterial({
    color: '#d8eeff',
    metalness: 0.0,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const cavityFillGroup = new THREE.Group();
  cavityFillGroup.visible = false;
  cavityFillGroup.renderOrder = 6;
  caseMeshes.forEach((srcMesh) => {
    const unifiedGeo = srcMesh.geometry.clone();
    unifiedGeo.translate(srcMesh.position.x, srcMesh.position.y, srcMesh.position.z);
    const clone = new THREE.Mesh(unifiedGeo, matCavityMeltShader);
    clone.rotation.copy(srcMesh.rotation);
    clone.scale.copy(srcMesh.scale);
    clone.renderOrder = 6;
    clone.raycast = () => {};
    cavityFillGroup.add(clone);
  });
  moldedCaseGroup.add(cavityFillGroup);

  // --- Volumetric Molten Flow Stream Shader (Sprue -> Cold-Slug -> Stem -> L-Runner -> Fan Gate) ---
  const matFlowStreamShader = new THREE.ShaderMaterial({
    uniforms: {
      uCool: { value: 0.0 },
      uTime: { value: 0.0 },
      uOpacity: { value: 0.96 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uCool;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        if (uOpacity <= 0.01) discard;
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float core = pow(clamp(abs(dot(n, v)), 0.0, 1.0), 0.7);
        float pulse = 0.5 + 0.5 * sin(vUv.y * 22.0 + uTime * 9.5);
        vec3 hotOuter = vec3(1.00, 0.30, 0.03);
        vec3 hotCore  = vec3(1.00, 0.88, 0.45);
        vec3 coolOuter = vec3(0.14, 0.62, 0.90);
        vec3 coolCore  = vec3(0.75, 0.95, 1.00);
        vec3 outerC = mix(hotOuter, coolOuter, uCool);
        vec3 innerC = mix(hotCore, coolCore, uCool);
        vec3 col = mix(outerC, innerC, clamp(core * 0.82 + pulse * (0.28 * (1.0 - uCool)), 0.0, 1.0));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: true,
  });

  // Live glowing polymer flow strictly aligned along Sprue (Z=76->0 widening taper!) -> Cold-Slug -> Stem -> L-Runner -> Fan Gate!
  const injectionFlowGroup = new THREE.Group();
  injectionFlowGroup.visible = false;
  injectionFlowGroup.renderOrder = 6;
  const sprueFlowGeo = new THREE.CylinderGeometry(3.1 * MM, 4.9 * MM, 88 * MM, 20);
  sprueFlowGeo.rotateX(Math.PI / 2);
  const sprueFlow = new THREE.Mesh(sprueFlowGeo, matFlowStreamShader);
  sprueFlow.position.set(0, 0, 32 * MM);
  sprueFlow.renderOrder = 6;

  const slugFlow = new THREE.Mesh(new THREE.SphereGeometry(4.4 * MM, 18, 14), matFlowStreamShader);
  slugFlow.position.set(0, 0, -12.0 * MM);
  slugFlow.renderOrder = 6;

  const stemFlowGeo = new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 44 * MM, 18);
  const stemFlow = new THREE.Mesh(stemFlowGeo, matFlowStreamShader);
  stemFlow.position.set(0, -22 * MM, -12.0 * MM);
  stemFlow.renderOrder = 6;

  const latFlowGeo = new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 49.2 * MM, 18);
  latFlowGeo.rotateZ(Math.PI / 2);
  const latFlow = new THREE.Mesh(latFlowGeo, matFlowStreamShader);
  latFlow.position.set(-24.6 * MM, -44 * MM, -12.0 * MM);
  latFlow.renderOrder = 6;

  const riserFlowGeo = new THREE.CylinderGeometry(2.6 * MM, 2.6 * MM, 12.4 * MM, 16);
  riserFlowGeo.rotateX(Math.PI / 2);
  const riserFlow = new THREE.Mesh(riserFlowGeo, matFlowStreamShader);
  riserFlow.position.set(-49.2 * MM, -44 * MM, -5.8 * MM);
  riserFlow.renderOrder = 6;

  const gateFlow = new THREE.Mesh(new THREE.BoxGeometry(10.4 * MM, 6.2 * MM, 1.6 * MM), matFlowStreamShader);
  gateFlow.position.set(-44.0 * MM, -44 * MM, 0.3 * MM);
  gateFlow.renderOrder = 6;

  // Glowing white-gold leading melt-front tips riding each stage head
  const tipMat = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.95 });
  const tipGeo = new THREE.SphereGeometry(4.5 * MM, 14, 12);
  const flowTip = new THREE.Mesh(tipGeo, tipMat);
  flowTip.visible = false;
  flowTip.renderOrder = 7;
  flowTip.raycast = () => {};

  // Glowing melt tracer beads racing continuously along the exact concealed sub-runner -> side fan-gate curve!
  const meltCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 74 * MM),
    new THREE.Vector3(0, 0, 26 * MM),
    new THREE.Vector3(0, 0, -12.0 * MM),
    new THREE.Vector3(0, -24 * MM, -12.0 * MM),
    new THREE.Vector3(0, -44 * MM, -12.0 * MM),
    new THREE.Vector3(-28 * MM, -44 * MM, -12.0 * MM),
    new THREE.Vector3(-49.2 * MM, -44 * MM, -11.5 * MM),
    new THREE.Vector3(-49.2 * MM, -44 * MM, -0.2 * MM),
    new THREE.Vector3(-39.0 * MM, -44 * MM, 0.6 * MM),
  ]);
  const meltTracers: THREE.Mesh[] = [];
  const tracerMat = new THREE.MeshBasicMaterial({ color: '#fff7d6', transparent: true, opacity: 0.92 });
  const tracerGeo = new THREE.SphereGeometry(2.6 * MM, 10, 10);
  for (let i = 0; i < 16; i++) {
    const tr = new THREE.Mesh(tracerGeo, tracerMat);
    tr.renderOrder = 7;
    tr.raycast = () => {};
    injectionFlowGroup.add(tr);
    meltTracers.push(tr);
  }
  injectionFlowGroup.add(sprueFlow, slugFlow, stemFlow, latFlow, riserFlow, gateFlow, flowTip);
  moldRoot.add(injectionFlowGroup);

  // =========================================================================
  // 8b. NON-DESTRUCTIVE GRADUAL X-RAY CUTAWAY SYSTEM (Real Outlines + Restoration)
  // =========================================================================
  type XrayRole = 'plate' | 'insert' | 'hardware' | 'press' | 'decal';
  interface XrayEntry {
    mesh: THREE.Mesh;
    origMat: THREE.Material;
    xrayMat: THREE.Material;
    origRenderOrder: number;
    role: XrayRole;
    baseColor: THREE.Color;
    baseEmissive: THREE.Color;
    baseOpacity: number;
    baseMetalness: number;
    baseRoughness: number;
    baseTransparent: boolean;
    baseDepthWrite: boolean;
  }
  const xrayEdgeMat = new THREE.LineBasicMaterial({
    color: '#b8e0ff',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const xrayTintPlate = new THREE.Color('#8bb8da');
  const xrayTintInsert = new THREE.Color('#a4cde8');
  const xrayTintHw = new THREE.Color('#8eaec9');
  const xrayRimGlow = new THREE.Color('#3d85b8');
  const xrayBgDark = new THREE.Color('#060f1a');
  const xrayOrigBg = new THREE.Color('#0c1724');
  const xrayScratchBg = new THREE.Color();

  let xrayEntries: XrayEntry[] | null = null;
  let xrayEdgeLines: THREE.LineSegments[] = [];
  let xrayMatCache = new Map<string, THREE.Material>();
  let xrayApplied = false;
  let caseCoolingSwapped = false;

  const isDescendantOf = (obj: THREE.Object3D, ancestor: THREE.Object3D): boolean => {
    let p: THREE.Object3D | null = obj;
    while (p) {
      if (p === ancestor) return true;
      p = p.parent;
    }
    return false;
  };

  const getXrayRole = (mesh: THREE.Mesh): XrayRole | null => {
    if (mesh.userData.isDecal) return 'decal';
    if (isDescendantOf(mesh, moldedCaseGroup) || isDescendantOf(mesh, injectionFlowGroup) || isDescendantOf(mesh, nozzleUnitGroup)) {
      return null;
    }
    const mat = Array.isArray(mesh.material) ? null : mesh.material;
    if (!mat || mat === matCoolingGlow || mat === matPortIn || mat === matPortOut || mat === matPortIn2 || mat === matPortOut2 || mat === matMarkM10 || mat === matMarkM12 || mat === matMarkCav || mat === matMarkPC || mat === matDateStamp || mat === matShotCounterFace || mat === matStrokeScale || mat === matArrowIn || mat === matArrowOut || mat === matQrBadge || mat === matHazardBadge || mat === matLedOk || mat === matLedTrip || mat === matMoltenResin || mat === matFlowStreamShader || mat === matCavityMeltShader || mat === tracerMat || mat === tipMat) {
      return null;
    }
    if (isDescendantOf(mesh, pressGroup)) return 'press';
    if (mesh === maleCore || mesh === camBoss) return 'insert';
    if (
      isDescendantOf(mesh, topClampGroup) ||
      isDescendantOf(mesh, cavityPlateGroup) ||
      isDescendantOf(mesh, corePlateGroup) ||
      isDescendantOf(mesh, supportPlateGroup) ||
      isDescendantOf(mesh, risersGroup) ||
      isDescendantOf(mesh, ejectorBoxGroup) ||
      isDescendantOf(mesh, rearClampGroup) ||
      isDescendantOf(mesh, locatingRingGroup)
    ) {
      // Keep tiny tapped/thread sleeves & inner baffles as hardware; structural plates as ultra-clean glass plates
      if (mat === matAPlate || mat === matBPlate || mat === matSteelPlate || mat === matClampPlate || mat === matOuterClampOrange || mat === matEjectPlate || mat === matLocRing || mat === matMirrorCavity) {
        return 'plate';
      }
      return 'hardware';
    }
    return 'hardware';
  };

  const shouldAddXrayEdge = (mesh: THREE.Mesh, role: XrayRole): boolean => {
    if (role === 'decal' || role === 'press') return false;
    if (role === 'plate' || role === 'insert') return true;
    // Also outline sliders, guide pillars, and bushings for crisp mechanical clarity (skip tiny bolt threads!)
    if (isDescendantOf(mesh, frontBoltsGroup) || isDescendantOf(mesh, rearBoltsGroup)) return false;
    const mat = Array.isArray(mesh.material) ? null : mesh.material;
    if (mat === matThreadSteel || mat === matPipeThreadBrass || mat === matTappedBore) return false;
    return isDescendantOf(mesh, sliderTopGroup) || isDescendantOf(mesh, sliderRightGroup) || isDescendantOf(mesh, sliderLeftGroup) || isDescendantOf(mesh, guidePillarsGroup) || isDescendantOf(mesh, guideBushingsGroup);
  };

  const ensureXraySystem = () => {
    if (xrayEntries) return;
    xrayEntries = [];
    xrayEdgeLines = [];
    xrayMatCache = new Map();
    const visitRoot = (rootObj: THREE.Object3D) => {
      rootObj.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const role = getXrayRole(obj);
        if (!role) return;
        const origMat = obj.material as THREE.Material;
        const std = origMat as THREE.MeshStandardMaterial;
        const cacheKey = `${origMat.uuid}_${role}`;
        let xMat = xrayMatCache.get(cacheKey);
        if (!xMat) {
          xMat = origMat.clone();
          xMat.transparent = true;
          xMat.depthWrite = false;
          if (xMat instanceof THREE.MeshStandardMaterial) {
            xMat.side = THREE.FrontSide;
          }
          xrayMatCache.set(cacheKey, xMat);
        }
        xrayEntries!.push({
          mesh: obj,
          origMat,
          xrayMat: xMat,
          origRenderOrder: obj.renderOrder,
          role,
          baseColor: std.color ? std.color.clone() : new THREE.Color('#9aa4b2'),
          baseEmissive: std.emissive ? std.emissive.clone() : new THREE.Color('#000000'),
          baseOpacity: origMat.opacity ?? 1.0,
          baseMetalness: std.metalness ?? 0.5,
          baseRoughness: std.roughness ?? 0.35,
          baseTransparent: origMat.transparent,
          baseDepthWrite: origMat.depthWrite,
        });
        if (shouldAddXrayEdge(obj, role)) {
          const edge = new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry, 24), xrayEdgeMat);
          edge.renderOrder = 4;
          edge.visible = false;
          edge.raycast = () => {};
          obj.add(edge);
          xrayEdgeLines.push(edge);
        }
      });
    };
    visitRoot(moldRoot);
    visitRoot(pressGroup);
  };

  const refreshXraySnapshots = () => {
    if (!xrayEntries) return;
    xrayOrigBg.copy(scene.background instanceof THREE.Color ? scene.background : new THREE.Color(cadMode ? '#0c1724' : '#181f2a'));
    for (let i = 0; i < xrayEntries.length; i++) {
      const e = xrayEntries[i];
      const std = e.origMat as THREE.MeshStandardMaterial;
      if (std.color) e.baseColor.copy(std.color);
      if (std.emissive) e.baseEmissive.copy(std.emissive);
      e.baseOpacity = e.origMat.opacity ?? 1.0;
      e.baseMetalness = std.metalness ?? 0.5;
      e.baseRoughness = std.roughness ?? 0.35;
      e.baseTransparent = e.origMat.transparent;
      e.baseDepthWrite = e.origMat.depthWrite;
    }
  };

  const restoreCaseMaterials = () => {
    if (!caseCoolingSwapped) return;
    caseCoolingSwapped = false;
    const targetMat = cadColorMode ? matCadCaseGreen : matClearCase;
    caseMeshes.forEach((m) => {
      m.material = targetMat;
      m.visible = true;
    });
  };

  const resetMoldXray = () => {
    if (xrayApplied && xrayEntries) {
      xrayApplied = false;
      for (let i = 0; i < xrayEntries.length; i++) {
        const e = xrayEntries[i];
        e.mesh.material = e.origMat;
        e.mesh.renderOrder = e.origRenderOrder;
      }
      for (let i = 0; i < xrayEdgeLines.length; i++) {
        xrayEdgeLines[i].visible = false;
      }
      xrayEdgeMat.opacity = 0.0;
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(xrayOrigBg);
      }
    }
    restoreCaseMaterials();
  };

  /** Smoothly transitions the entire mold from solid metal (0) to architectural X-ray cutaway glass (1) and back */
  const setMoldXray = (amount: number) => {
    const a = THREE.MathUtils.clamp(amount, 0, 1);
    if (a <= 0.002) {
      resetMoldXray();
      return;
    }
    ensureXraySystem();
    if (!xrayEntries) return;
    if (!xrayApplied) {
      xrayApplied = true;
      refreshXraySnapshots();
      for (let i = 0; i < xrayEntries.length; i++) {
        const e = xrayEntries[i];
        e.mesh.material = e.xrayMat;
        e.mesh.renderOrder = e.role === 'press' ? 0 : e.role === 'plate' ? 1 : 2;
      }
      for (let i = 0; i < xrayEdgeLines.length; i++) {
        xrayEdgeLines[i].visible = true;
      }
    }
    const smooth = a * a * (3 - 2 * a);
    xrayEdgeMat.opacity = smooth * 0.36;

    // Update each unique cached X-ray material smoothly
    const updated = new Set<THREE.Material>();
    for (let i = 0; i < xrayEntries.length; i++) {
      const e = xrayEntries[i];
      if (updated.has(e.xrayMat)) continue;
      updated.add(e.xrayMat);

      const targetOp =
        e.role === 'press' ? 0.05 :
        e.role === 'plate' ? 0.11 :
        e.role === 'insert' ? 0.17 :
        e.role === 'decal' ? 0.10 :
        0.22;
      const tint =
        e.role === 'insert' ? xrayTintInsert :
        e.role === 'hardware' ? xrayTintHw :
        xrayTintPlate;

      const xStd = e.xrayMat as THREE.MeshStandardMaterial;
      xStd.opacity = THREE.MathUtils.lerp(e.baseOpacity, targetOp, smooth);
      xStd.depthWrite = false;
      xStd.transparent = true;
      if (xStd.color) {
        xStd.color.copy(e.baseColor).lerp(tint, smooth * (e.role === 'decal' ? 0.25 : 0.62));
      }
      if (xStd.emissive && e.role !== 'decal') {
        xStd.emissive.copy(e.baseEmissive).lerp(xrayRimGlow, smooth * (e.role === 'insert' ? 0.26 : 0.16));
        xStd.emissiveIntensity = THREE.MathUtils.lerp(0.0, e.role === 'insert' ? 0.55 : 0.38, smooth);
      }
      if (typeof xStd.metalness === 'number') {
        xStd.metalness = THREE.MathUtils.lerp(e.baseMetalness, 0.22, smooth * 0.85);
      }
      if (typeof xStd.roughness === 'number') {
        xStd.roughness = THREE.MathUtils.lerp(e.baseRoughness, 0.26, smooth * 0.65);
      }
    }

    // Subtly deepen studio backdrop during X-ray so glowing plastic and crisp outlines stand out cleanly
    if (scene.background instanceof THREE.Color) {
      xrayScratchBg.copy(xrayOrigBg).lerp(xrayBgDark, smooth * 0.85);
      scene.background.copy(xrayScratchBg);
    }
  };

  const resetInjectionVisuals = () => {
    nozzleUnitGroup.visible = false;
    nozzleUnitGroup.position.set(0, 0, 0);
    injectionFlowGroup.visible = false;
    cavityFillGroup.visible = false;
    moltenOverlay.visible = false;
    flowTip.visible = false;
    matMoltenResin.opacity = 0;
    matMoltenResin.clippingPlanes = [];
    matCavityMeltShader.uniforms.uFill.value = 0;
    matCavityMeltShader.uniforms.uCool.value = 0;
    matCavityMeltShader.uniforms.uOpacity.value = 0;
    matFlowStreamShader.uniforms.uCool.value = 0;
    matFlowStreamShader.uniforms.uOpacity.value = 0.96;
    matHeaterBand.emissiveIntensity = 0.45;
    resetMoldXray();
  };

  /** Drives physical X-ray injection: gradual X-ray fade-in → sprue → stem → L-runner → fan gate → hollow cavity fill → cooling → smooth metallic restore */
  const applyInjectionPhase = (u: number, showNozzle = true, elapsedSec = 0): { labelAr: string; labelEn: string; tempC: number; pressMPa: number } => {
    const p = THREE.MathUtils.clamp(u, 0, 1);
    injectionFlowGroup.visible = p > 0.08 && p < 0.98;
    nozzleUnitGroup.visible = showNozzle;

    // Smooth gradual nozzle seating & pullback
    const seat = stageEase(p, 0.0, 0.13);
    const pull = stageEase(p, 0.88, 1.0);
    nozzleUnitGroup.position.z = ((1 - seat) * 44 + pull * 58) * MM;
    matHeaterBand.emissiveIntensity = 0.55 + 0.45 * Math.sin(elapsedSec * 8.0) + 0.25;

    // Gradual X-ray transparency fade-in (0.02..0.18) -> peak crystal X-ray -> smooth metallic restore (0.84..0.985)
    const xrayIn = stageEase(p, 0.02, 0.18);
    const xrayOut = 1.0 - stageEase(p, 0.84, 0.985);
    const xrayAmount = xrayIn * xrayOut;
    setMoldXray(xrayAmount);

    // Physical multi-stage polymer flow timings (unhurried, crystal-clear inside the transparent mold!)
    const sprueP = stageEase(p, 0.12, 0.26);
    const stemP = stageEase(p, 0.24, 0.34);
    const latP = stageEase(p, 0.32, 0.41);
    const riserP = stageEase(p, 0.40, 0.46);
    const gateP = stageEase(p, 0.45, 0.50);
    const fillP = stageEase(p, 0.48, 0.74);
    const coolP = stageEase(p, 0.70, 0.96);

    // Progressive sprue fill from nozzle seat Z=76 mm continuously down to cold-slug well Z=-12 mm
    sprueFlow.visible = sprueP > 0.01;
    sprueFlow.scale.set(1, 1, Math.max(0.01, sprueP));
    sprueFlow.position.z = (76 - 44 * sprueP) * MM;

    // Cold-slug well & vertical stem from Y=0 to Y=-44 mm
    slugFlow.visible = sprueP > 0.88;
    stemFlow.visible = stemP > 0.01;
    stemFlow.scale.set(1, Math.max(0.01, stemP), 1);
    stemFlow.position.y = (-22 * stemP) * MM;

    // Horizontal lateral L-runner from X=0 to X=-49.2 mm
    latFlow.visible = latP > 0.01;
    latFlow.scale.set(Math.max(0.01, latP), 1, 1);
    latFlow.position.x = (-24.6 * latP) * MM;

    // Vertical sub-runner riser from Z=-12.0 mm up to parting-line fan gate Z=+0.3 mm
    riserFlow.visible = riserP > 0.01;
    riserFlow.scale.set(1, 1, Math.max(0.01, riserP));
    riserFlow.position.z = (-12.0 + 6.2 * riserP) * MM;

    // Fan gate burst into the phone case rim cavity
    gateFlow.visible = gateP > 0.01;
    gateFlow.scale.set(Math.max(0.01, gateP), 1, 1);

    // Single crisp leading melt-front tip moving along the active feed channel
    if (p >= 0.12 && p < 0.50) {
      flowTip.visible = true;
      if (p < 0.26) flowTip.position.set(0, 0, (76 - 88 * sprueP) * MM);
      else if (p < 0.34) flowTip.position.set(0, -44 * stemP * MM, -12.0 * MM);
      else if (p < 0.41) flowTip.position.set(-49.2 * latP * MM, -44 * MM, -12.0 * MM);
      else if (p < 0.46) flowTip.position.set(-49.2 * MM, -44 * MM, (-12.0 + 12.3 * riserP) * MM);
      else flowTip.position.set((-49.2 + 10.2 * gateP) * MM, -44 * MM, (0.3) * MM);
      const pulse = 0.92 + 0.22 * Math.sin(elapsedSec * 14.0);
      flowTip.scale.setScalar(pulse);
    } else {
      flowTip.visible = false;
    }

    // Update exact-geometry progressive hollow phone case melt-front shader
    cavityFillGroup.visible = fillP > 0.005;
    matCavityMeltShader.uniforms.uFill.value = fillP;
    matCavityMeltShader.uniforms.uCool.value = coolP;
    matCavityMeltShader.uniforms.uTime.value = elapsedSec;
    matCavityMeltShader.uniforms.uOpacity.value = fillP > 0.005 ? Math.min(0.98, fillP * 2.2) * (1.0 - stageEase(coolP, 0.38, 0.92)) : 0.0;

    // Smooth cross-fade into the real solidified molded phone case (no sudden pop!)
    const solidReveal = stageEase(coolP, 0.24, 0.82);
    if (p > 0.02 && p < 0.99) {
      if (!caseCoolingSwapped) {
        caseCoolingSwapped = true;
        caseMeshes.forEach((m) => { m.material = matSolidifyingCase; });
      }
      matSolidifyingCase.opacity = solidReveal * (cadColorMode ? 0.92 : 0.86);
      matSolidifyingCase.color.set(cadColorMode ? '#22d645' : '#e6f2ff');
      caseMeshes.forEach((m) => { m.visible = solidReveal > 0.02; });
    } else {
      restoreCaseMaterials();
    }

    // Update volumetric feed stream shader uniforms
    matFlowStreamShader.uniforms.uCool.value = coolP;
    matFlowStreamShader.uniforms.uTime.value = elapsedSec;
    matFlowStreamShader.uniforms.uOpacity.value = (1.0 - stageEase(p, 0.86, 0.98)) * (1.0 - coolP * 0.35);

    // Racing white-gold melt tracers during active flow & packing
    const maxTracerU = Math.max(sprueP * 0.35, stemP * 0.58, latP * 0.85, gateP * 1.0);
    meltTracers.forEach((tr, i) => {
      const phase = ((elapsedSec * 0.68 + i / meltTracers.length) % 1) * Math.max(0.01, maxTracerU);
      const showTr = p > 0.12 && coolP < 0.72 && maxTracerU > 0.04;
      tr.visible = showTr;
      if (showTr) {
        meltCurve.getPointAt(THREE.MathUtils.clamp(phase, 0, 1), tr.position);
      }
    });

    // Subtle pulsing cooling water channels as heat extracts
    matCoolingGlow.emissiveIntensity = 0.30 + xrayAmount * 0.55 + coolP * (0.85 + Math.abs(Math.sin(elapsedSec * 8.0)) * 1.9);

    const tempC = Math.round(280 - coolP * 225);
    const pressMPa = p < 0.46 ? 140 : p < 0.74 ? 128 : Math.round(105 * (1 - (p - 0.74) / 0.26));
    if (p < 0.46) {
      return {
        labelAr: `حقن البلاستيك (${tempC}°C · ${pressMPa} MPa) — الفوهة → المجرى → البوابة`,
        labelEn: `Molten Injection (${tempC}°C · ${pressMPa} MPa) — Sprue → Runner → Gate`,
        tempC,
        pressMPa,
      };
    }
    if (p < 0.74) {
      return {
        labelAr: `ملء التجويف (${tempC}°C · ${pressMPa} MPa) — تشكيل الغلاف تدريجيًا`,
        labelEn: `Cavity Fill (${tempC}°C · ${pressMPa} MPa) — Progressive Part Formation`,
        tempC,
        pressMPa,
      };
    }
    return {
      labelAr: `التبريد والتصلّب (${tempC}°C · ${pressMPa} MPa) — استعادة المظهر المعدني`,
      labelEn: `Cooling & Solidification (${tempC}°C · ${pressMPa} MPa) — Restoring Steel View`,
      tempC,
      pressMPa,
    };
  };

  // --- Shared SolidWorks Section Cut Plane & CAD Edges ---
  type SectionAxis = 'off' | 'x' | 'y' | 'z';
  let sectionAxis: SectionAxis = 'off';
  let sectionOffset = 0;
  const sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  const solidMaterials: THREE.Material[] = [];
  moldRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const m = obj.material;
      if (Array.isArray(m)) m.forEach((mm) => { if (!solidMaterials.includes(mm)) solidMaterials.push(mm); });
      else if (m && !solidMaterials.includes(m)) solidMaterials.push(m);
    }
  });
  if (!solidMaterials.includes(matCadCaseGreen)) solidMaterials.push(matCadCaseGreen);
  const cadEdgesMat = new THREE.LineBasicMaterial({ color: '#6fd3ff', transparent: true, opacity: 0.72 });
  const cadEdgeLines: THREE.LineSegments[] = [];
  const buildCadEdges = () => {
    if (cadEdgeLines.length > 0) return;
    moldRoot.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        obj.geometry &&
        !obj.userData.isDecal &&
        obj.material !== matMoltenResin &&
        obj.material !== matPortIn &&
        obj.material !== matPortOut &&
        obj.material !== matPortIn2 &&
        obj.material !== matPortOut2 &&
        obj.material !== matMarkM10 &&
        obj.material !== matMarkM12 &&
        obj.material !== matMarkCav &&
        obj.material !== matMarkPC &&
        obj.material !== matDateStamp &&
        obj.material !== matShotCounterFace &&
        obj.material !== matStrokeScale &&
        obj.material !== matArrowIn &&
        obj.material !== matArrowOut &&
        obj.material !== matQrBadge &&
        obj.material !== matHazardBadge
      ) {
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry, 26), cadEdgesMat);
        edge.raycast = () => {};
        obj.add(edge);
        cadEdgeLines.push(edge);
      }
    });
  };
  let cadMode = false;
  const applySectionPlane = () => {
    if (sectionAxis === 'off') {
      solidMaterials.forEach((m) => {
        m.clippingPlanes = [];
        m.needsUpdate = true;
      });
      cadEdgesMat.clippingPlanes = [];
      cadEdgesMat.needsUpdate = true;
      return;
    }
    if (sectionAxis === 'x') sectionPlane.set(new THREE.Vector3(-1, 0, 0), sectionOffset * 3.0);
    else if (sectionAxis === 'y') sectionPlane.set(new THREE.Vector3(0, -1, 0), sectionOffset * 3.0);
    else sectionPlane.set(new THREE.Vector3(0, 0, -1), sectionOffset * 3.6 - 0.6);
    solidMaterials.forEach((m) => {
      m.clippingPlanes = [sectionPlane];
      m.needsUpdate = true;
    });
    cadEdgesMat.clippingPlanes = [sectionPlane];
    cadEdgesMat.needsUpdate = true;
  };
  let promoCutawayActive = false;
  const setPromoCutawayProgress = (amount: number) => {
    const a = THREE.MathUtils.clamp(amount, 0, 1);
    if (a <= 0.002) {
      if (promoCutawayActive) {
        promoCutawayActive = false;
        applySectionPlane();
      }
      return;
    }
    const cutConst = THREE.MathUtils.lerp(2.6, 0.72, a); // Smoothly glides from clear (+2.6) into X=+0.72 exposing the 8° lifter!
    sectionPlane.set(new THREE.Vector3(-1, 0, 0), cutConst);
    if (!promoCutawayActive) {
      promoCutawayActive = true;
      solidMaterials.forEach((m) => { m.clippingPlanes = [sectionPlane]; m.needsUpdate = true; });
      cadEdgesMat.clippingPlanes = [sectionPlane];
      cadEdgesMat.needsUpdate = true;
    }
  };
  const setPromoCutaway = (active: boolean) => setPromoCutawayProgress(active ? 1 : 0);
  const setCadMode = (enabled: boolean) => {
    cadMode = enabled;
    if (enabled) buildCadEdges();
    cadEdgeLines.forEach((l) => { l.visible = enabled; });
    cadGrid.visible = enabled;
    scene.background = enabled ? new THREE.Color('#0c1724') : new THREE.Color('#181f2a');
  };

  // --- BOM Part Spec Map (True ISO/LKM Tolerances, Hardness, Fit Class & CNC: ABDELKADER BAHRI) ---
  const PART_SPECS: { group: THREE.Object3D; ar: string; en: string; mat: string; spec: string }[] = [
    { group: frontBoltsGroup, ar: 'مسامير اللوح الأمامي الغاطسة (CBORE)', en: 'A-Side Recessed M12 SHCS', mat: 'SCM435 Grade 12.9', spec: '4× M12×35 · Ø21×13 CBORE · 0.5 mm Sub-Flush · 1.76×D' },
    { group: locatingRingGroup, ar: 'حلقة التمركز وفوهة الحقن الكاملة', en: 'Locating Ring & Sprue Bushing', mat: 'H13 (HRC 48–52)', spec: 'Ø96×11 + 2×M8×20 Recessed (CBORE) · Z=76→0' },
    { group: topClampGroup, ar: 'لوح التثبيت الأمامي (CLAMP-A)', en: 'Top Clamping Plate', mat: 'S50C / P20 (HB 280)', spec: '264×270×25.4 · 4×Ø21 CBORE + 2×M8 · ABDELKADER BAHRI' },
    { group: guideBushingsGroup, ar: 'جلب التوجيه الأربعة', en: 'Flanged Guide Bushings', mat: 'SUJ2 (HRC 58–62) + Bronze', spec: '4× Ø20.04 H7 · 0.08 mm Slide Fit' },
    { group: sliderTopGroup, ar: 'المنزلق العلوي والإسفين الذهبي (S-1)', en: 'Top Cam Slider (S-1 Wedge)', mat: 'SKD61 (HRC 50–52)', spec: '20° Horn Pin · 2×M6 Recessed · S-1 · ABDELKADER BAHRI' },
    { group: sliderRightGroup, ar: 'المنزلق الجانبي الأيمن', en: 'Right Side Slider', mat: 'SKD61 + Bronze Gib', spec: '20° Cam Pin · Heel Block · SLD-R · ABDELKADER BAHRI' },
    { group: sliderLeftGroup, ar: 'المنزلق الجانبي الأيسر', en: 'Left Side Slider', mat: 'SKD61 + Bronze Gib', spec: '20° Cam Pin · Heel Block · SLD-L · ABDELKADER BAHRI' },
    { group: coolingFittingsGroup, ar: 'وصلات تبريد التجويف (A)', en: 'A-Side Cooling Plugs', mat: 'Anodized Brass + NBR', spec: '4× Hex NPT · Cross-Drilled Circuit' },
    { group: coolingFittingsB, ar: 'وصلات تبريد القلب (B)', en: 'B-Side Cooling Plugs', mat: 'Anodized Brass + NBR', spec: '4× Hex NPT · Cross-Drilled Circuit' },
    { group: cavityPlateGroup, ar: 'لوح التجويف المصقول (A)', en: 'A-Side Cavity Plate', mat: 'NAK80 (HRC 40) / SPI A-1', spec: 'CAV-A · Heel Blocks · Horn Pins · ABDELKADER BAHRI' },
    { group: moldedCaseGroup, ar: 'غلاف الهاتف المصبوب', en: 'Molded Phone Case', mat: 'Optical PC + TPU', spec: '78×162×11.2 · 1.8 mm ±0.05 Wall · MADE IN TUNISIA' },
    { group: guidePillarsGroup, ar: 'أعمدة التوجيه الأربعة', en: 'Guide Pillars', mat: 'SUJ2 (HRC 58–62)', spec: '4× Ø19.96 g6 × 84 mm · H7/g6 Fit' },
    { group: wearPadsGroup, ar: 'وسادات الإرجاع الصفراء', en: 'Corner Return Wear Pads', mat: 'Hardened Tool Steel', spec: '4× Ø18×2.8 mm · Flush on CORE-B' },
    { group: yellowSpringsGroup, ar: 'النوابض الحلزونية الزرقاء', en: 'Blue Helical Return Springs', mat: 'SWF Spring Steel', spec: 'Free 28.5 mm → Min 6.5 mm · 22 mm Stroke' },
    { group: corePlateGroup, ar: 'لوح القلب الداخلي المثقّب (B)', en: 'B-Side Core Plate', mat: 'NAK80 (HRC 40) + Green Sleeves', spec: '20 Drilled/Tapped Bores · CORE-B · ABDELKADER BAHRI' },
    { group: supportPlateGroup, ar: 'لوح الدعم وعمود الارتكاز البرونزي', en: 'Support Plate & Pillar', mat: 'P20 + CuSn12 Bronze', spec: '20 Drilled Bores · Ø23×60.7 Pillar · ABDELKADER BAHRI' },
    { group: risersGroup, ar: 'كتل التباعد (حجرة الدفع)', en: 'Spacer Risers', mat: 'S50C Mold Steel', spec: '44×270×59.7 · M12 Tie-Bolt Bores · ABDELKADER BAHRI' },
    { group: ejectorPinsGroup, ar: 'إبر الدفع والإرجاع المدرّجة', en: 'Stepped Ejector & Return Pins', mat: 'SKD61 Nitrided (HV 950)', spec: '8× Ø4.2/Ø8 (L=119.4) + 4× Ø11/Ø16 (L=110)' },
    { group: ejectorBoxGroup, ar: 'لوحا الدفع والتثبيت + أزرار التوقف', en: 'Ejector Plates & Stop Buttons', mat: 'S50C Mold Steel', spec: 'Ø26 Pillar Bore · 4×M8 CBORE Sub-Flush · 22 mm Stroke' },
    { group: rearClampGroup, ar: 'لوح التثبيت الخلفي (فتحة KO)', en: 'Bottom Clamping Plate', mat: 'S50C / P20', spec: 'KO Ø30 mm · 4×Ø21 CBORE @ ±88 · ABDELKADER BAHRI' },
    { group: rearBoltsGroup, ar: 'مسامير الربط الغاطسة (M12×118)', en: 'B-Side Recessed M12 Tie-Bolts', mat: 'SCM435 Grade 12.9', spec: '4× M12×118 · Ø21×13 CBORE · 0.5 mm Sub-Flush · 1.81×D' },
  ];

  // --- Professional Engineering Presentation Header & Footer (ABDELKADER BAHRI) ---
  const hdr = document.createElement('div');
  hdr.className = 'cm01-header';
  const hdrLeft = document.createElement('div');
  hdrLeft.className = 'cm01-hdr-left';
  const hdrTitle = document.createElement('div');
  hdrTitle.className = 'cm01-hdr-title';
  hdrTitle.textContent = 'CM-01  |  Cell Phone Case Plastic Injection Mold Design';
  const hdrSub = document.createElement('div');
  hdrSub.className = 'cm01-hdr-sub';
  hdrSub.textContent = '2-Plate Side-Slider LKM/HASCO Mold  •  MADE IN TUNISIA';
  hdrLeft.append(hdrTitle, hdrSub);
  const hdrSig = document.createElement('div');
  hdrSig.className = 'cm01-hdr-sig';
  hdrSig.textContent = 'ABDELKADER BAHRI';
  hdr.append(hdrLeft, hdrSig);
  root.appendChild(hdr);

  const footer = document.createElement('div');
  footer.className = 'cm01-footer';
  footer.innerHTML = '<span>TOOLING &amp; MOLDING ENGINEERING</span><span>ABDELKADER BAHRI  •  MADE IN TUNISIA  •  LKM / HASCO STD</span>';
  root.appendChild(footer);

  // --- Minimal Clean Controls ---
  const topBar = document.createElement('div');
  topBar.className = 'cm01-top';
  const brand = document.createElement('div');
  brand.className = 'cm01-brand';
  const titleEl = document.createElement('div');
  titleEl.className = 'cm01-title';
  titleEl.textContent = 'CM-01';
  const subEl = document.createElement('div');
  subEl.className = 'cm01-sub';
  brand.append(titleEl, subEl);

  const rightBar = document.createElement('div');
  rightBar.className = 'cm01-right';
  const mkBtn = (label: string, onClick: () => void, accent?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm01-btn';
    b.textContent = label;
    if (accent) {
      b.style.borderColor = accent;
      b.style.color = accent;
    }
    b.onclick = onClick;
    return b;
  };
  let cadColorMode = true;
  const applyCadColorMode = (on: boolean) => {
    resetMoldXray();
    cadColorMode = on;
    if (on) {
      // Exact Upmold SolidWorks color-coded CAD engineering visualization
      matAPlate.color.set('#38d1c8');
      matAPlate.metalness = 0.16;
      matAPlate.roughness = 0.22;
      matAPlate.opacity = 0.56;
      matAPlate.depthWrite = false;
      matBPlate.color.set('#f0829e');
      matBPlate.metalness = 0.16;
      matBPlate.roughness = 0.24;
      matBPlate.opacity = 0.62;
      matBPlate.depthWrite = false;
      matEjectPlate.color.set('#7cd7f8');
      matEjectPlate.metalness = 0.14;
      matEjectPlate.roughness = 0.26;
      matEjectPlate.opacity = 0.58;
      matEjectPlate.depthWrite = false;
      matLocRing.color.set('#14cc2c');
      matLocRing.metalness = 0.22;
      matGuideShaft.color.set('#3b46c4');
      matGuideShaft.metalness = 0.45;
      matBoltCap.color.set('#2843c4');
      matBoltCap.metalness = 0.35;
      caseMeshes.forEach((m) => { m.material = matCadCaseGreen; });
    } else {
      // Realistic Factory Tool Steel & Crystal-Clear PC/TPU Mode
      matAPlate.color.set('#a5b0bf');
      matAPlate.metalness = 0.92;
      matAPlate.roughness = 0.28;
      matAPlate.opacity = 1.0;
      matAPlate.depthWrite = true;
      matBPlate.color.set('#a5b0bf');
      matBPlate.metalness = 0.92;
      matBPlate.roughness = 0.28;
      matBPlate.opacity = 1.0;
      matBPlate.depthWrite = true;
      matEjectPlate.color.set('#788290');
      matEjectPlate.metalness = 0.88;
      matEjectPlate.roughness = 0.30;
      matEjectPlate.opacity = 1.0;
      matEjectPlate.depthWrite = true;
      matLocRing.color.set('#2b323d');
      matLocRing.metalness = 0.82;
      matGuideShaft.color.set('#f5f8fc');
      matGuideShaft.metalness = 0.98;
      matBoltCap.color.set('#2b323d');
      matBoltCap.metalness = 0.82;
      caseMeshes.forEach((m) => { m.material = matClearCase; });
    }
    matAPlate.needsUpdate = true;
    matBPlate.needsUpdate = true;
    matEjectPlate.needsUpdate = true;
    cadColorBtn.classList.toggle('active', on);
  };

  let pressVisible = false;
  const cadColorBtn = mkBtn('', () => {
    applyCadColorMode(!cadColorMode);
    syncLanguage();
  }, '#38d1c8');
  const pressBtn = mkBtn('', () => {
    pressVisible = !pressVisible;
    pressGroup.visible = pressVisible;
    pressBtn.classList.toggle('active', pressVisible);
  });
  const swAm03 = mkBtn('AM-03', () => options?.onSwitchModel?.('am03', lang), '#10d06c');
  const swAm01 = mkBtn('AM-01', () => options?.onSwitchModel?.('am01', lang), '#FF9233');
  let autoRotate = false;
  const rotBtn = mkBtn('', () => {
    autoRotate = !autoRotate;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.85;
    rotBtn.classList.toggle('active', autoRotate);
  });
  const langBtn = mkBtn('', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    syncLanguage();
  });
  rightBar.append(cadColorBtn, pressBtn, swAm03, swAm01, rotBtn, langBtn);
  topBar.append(brand, rightBar);
  root.appendChild(topBar);

  const bottom = document.createElement('div');
  bottom.className = 'cm01-bottom';

  // Stage Status Progress Strip
  const statusRow = document.createElement('div');
  statusRow.className = 'cm01-row';
  const stageBar = document.createElement('div');
  stageBar.className = 'cm01-stagebar';
  const stageText = document.createElement('span');
  const progWrap = document.createElement('div');
  progWrap.className = 'cm01-prog';
  const progFill = document.createElement('div');
  progWrap.appendChild(progFill);
  stageBar.append(stageText, progWrap);
  statusRow.appendChild(stageBar);

  // 6 Video Factory Stage Selector Buttons + Auto-Play Full Simulation
  const stageRow = document.createElement('div');
  stageRow.className = 'cm01-row';
  const stageBtns = new Map<StageId, HTMLButtonElement>();
  let activeStage: StageId = 0;
  let stageElapsed = 0;
  let autoPlaySequence = false;
  let currentExplode = 0;
  let targetExplode = 0;

  const setMoldHalvesVisible = (v: boolean) => {
    frontBoltsGroup.visible = v;
    locatingRingGroup.visible = v;
    topClampGroup.visible = v;
    guideBushingsGroup.visible = v;
    cavityPlateGroup.visible = v;
    sliderTopGroup.visible = v;
    sliderRightGroup.visible = v;
    sliderLeftGroup.visible = v;
    coolingFittingsGroup.visible = v;
    safetyStrapGroup.visible = v;
    topLatchGroup.visible = v;
    bSideMaster.visible = v;
  };

  const resetTransforms = (resetXray = true, resetCutaway = true) => {
    setMoldHalvesVisible(true);
    moldRoot.position.set(0, 0, 0);
    moldRoot.rotation.set(0, 0, 0);
    pressGroup.position.set(0, 0, 0);
    frontBoltsGroup.position.set(0, 0, 0);
    frontBoltOnlyGroup.position.set(0, 0, 0);
    frontWashersGroup.position.set(0, 0, 0);
    for (const b of frontBoltMeshes) b.rotation.z = 0;
    locatingRingGroup.position.set(0, 0, 0);
    locRingBoltsGroup.position.set(0, 0, 0);
    locRingBodyGroup.position.set(0, 0, 0);
    sprueBushingGroup.position.set(0, 0, 0);
    for (const b of locRingBoltMeshes) b.rotation.z = 0;
    topClampGroup.position.set(0, 0, 0);
    guideBushingsGroup.position.set(0, 0, 0);
    cavityPlateGroup.position.set(0, 0, 0);
    eyeBoltGroup.position.set(0, PLATE_H * 0.5 * MM, 22.7 * MM);
    eyeBoltGroup.rotation.set(0, 0, 0);
    hornPinsGroup.position.set(0, 0, 0);
    for (const hp of hornPinUnits) hp.group.position.set(0, 0, 0);
    sliderTopGroup.position.set(0, 0, 0);
    topSliderBodyGroup.position.set(0, 0, 0);
    topSliderGibGroup.position.set(0, 0, 0);
    topSliderWedgeGroup.position.set(0, 0, 0);
    topSliderBoltsGroup.position.set(0, 0, 0);
    for (const b of topSliderBoltMeshes) b.rotation.z = 0;
    sliderRightGroup.position.set(0, 0, 0);
    sliderLeftGroup.position.set(0, 0, 0);
    moldedCaseGroup.position.set(0, 0, 0);
    moldedCaseGroup.rotation.set(0, 0, 0);
    moldedCaseGroup.visible = true;
    aSideMaster.position.set(0, 0, 0);
    aSideMaster.rotation.set(0, 0, 0);
    bSideMaster.position.set(0, 0, 0);
    bSideMaster.rotation.set(0, 0, 0);
    guidePillarsGroup.position.set(0, 0, 0);
    wearPadsGroup.position.set(0, 0, 0);
    yellowSpringsGroup.position.set(0, 0, 0);
    blueCoilSprings.forEach((coil) => {
      coil.scale.z = 1.0;
      coil.position.z = -81.35 * MM;
    });
    supportPlateGroup.position.set(0, 0, 0);
    supportPillarGroup.position.set(0, 0, 0);
    risersGroup.position.set(0, 0, 0);
    riserRightGroup.position.set(0, 0, 0);
    riserLeftGroup.position.set(0, 0, 0);
    ejectorBoxGroup.position.set(0, 0, 0);
    ejPlateGroup.position.set(0, 0, 0);
    ejRetainerGroup.position.set(0, 0, 0);
    ejRetainerBoltsGroup.position.set(0, 0, 0);
    for (const b of ejRetBoltMeshes) b.rotation.z = 0;
    ejStopButtonsGroup.position.set(0, 0, 0);
    ejectorPinsGroup.position.set(0, 0, 0);
    ejPinsOnlyGroup.position.set(0, 0, 0);
    returnPinsGroup.position.set(0, 0, 0);
    rearClampGroup.position.set(0, 0, 0);
    rearBoltsGroup.position.set(0, 0, 0);
    rearBoltOnlyGroup.position.set(0, 0, 0);
    rearWashersGroup.position.set(0, 0, 0);
    for (const b of rearBoltMeshes) b.rotation.z = 0;
    coolingFittingsGroup.position.set(0, 0, 0);
    coolingFittingsGroup.children.forEach((child) => {
      const side = (child.userData.side as number) ?? (child.position.x >= 0 ? 1 : -1);
      const offX = (child.userData.offsetX as number) ?? 0;
      child.position.x = side * (PLATE_W * 0.5 + 2.5 + offX) * MM;
      child.rotation.x = 0;
    });
    coolingFittingsB.children.forEach((child) => {
      const side = (child.userData.side as number) ?? (child.position.x >= 0 ? 1 : -1);
      child.position.x = side * (PLATE_W * 0.5 + 2.5) * MM;
      child.rotation.x = 0;
    });
    safetyStrapGroup.visible = true;
    safetyStrapGroup.position.set(0, 0, 0);
    safetyStrapGroup.children.forEach((child) => { child.position.x = 0; });
    for (const b of safetyStrapBolts) b.rotation.z = 0;
    connectorBoxGroup.position.set(-66 * MM, PLATE_H * 0.5 * MM, 22.7 * MM);
    topLatchGroup.visible = true;
    topLatchGroup.position.set(62 * MM, PLATE_H * 0.5 * MM, 22.7 * MM);
    topLatchArmPivot.rotation.set(0, 0, 0);
    liftersGroup.position.set(0, 0, 0);
    setLifterStroke(0);
    if (resetCutaway) setPromoCutaway(false);
    eyeBoltBGroup.position.set(0, PLATE_H * 0.5 * MM, -22.7 * MM);
    eyeBoltBGroup.rotation.set(0, 0, 0);
    ejGuidePinsGroup.position.set(0, 0, 0);
    ejGuideBushingsGroup.position.set(0, 0, 0);
    movingPlaten.position.z = -3.514;
    koRodGroup.position.set(0, 0, 0);
    craneHookGroup.position.set(0, 0, 0);
    blueClamps.forEach((cg, idx) => { cg.position.set(clampSpecs[idx].x, clampSpecs[idx].y, clampSpecs[idx].z); });
    if (resetXray) {
      resetInjectionVisuals();
      matCoolingGlow.emissiveIntensity = 0.18;
    } else {
      nozzleUnitGroup.visible = false;
      nozzleUnitGroup.position.set(0, 0, 0);
      injectionFlowGroup.visible = false;
      cavityFillGroup.visible = false;
      moltenOverlay.visible = false;
      flowTip.visible = false;
      matMoltenResin.opacity = 0;
    }
  };

  const enterStage = (s: StageId, autoChain: boolean) => {
    activeStage = s;
    stageElapsed = 0;
    autoPlaySequence = autoChain;
    targetExplode = 0;
    currentExplode = 0;
    expSlider.value = '0';
    expVal.textContent = '0%';
    resetTransforms();
    stageBtns.forEach((btn, id) => btn.classList.toggle('active', id === s));
    autoBtn.classList.toggle('active', autoPlaySequence);
    syncStageUI();
    // Smooth cinematic camera glide for every exact reference video shot!
    if (s === 1) moveCamera([1.85, 0.45, -5.6], [-0.45, 0.05, 0.15], 0.95);
    else if (s === 2) moveCamera([5.2, 1.8, -5.4], [-1.0, 0.0, -0.4], 0.95);
    else if (s === 3) moveCamera([9.2, 3.3, 6.8], [0.0, 0.4, -0.6], 1.1);
    else if (s === 4) moveCamera([6.6, 1.6, 3.8], [0.0, 0.05, -0.4], 1.0);
    else if (s === 5) moveCamera([7.4, 1.9, 3.6], [0.0, 0.1, -1.8], 1.05);
    else if (s === 6) moveCamera([1.9, 0.45, 4.9], [0.0, 0.0, 0.0], 0.95);
  };

  let cadCycleActive = true;
  let cadCycleTime = 0;

  const cadCycleBtn = mkBtn('', () => {
    cadCycleActive = !cadCycleActive;
    if (cadCycleActive) {
      activeStage = 0;
      autoPlaySequence = false;
      cadCycleTime = 0;
      pressVisible = false;
      pressGroup.visible = false;
      pressBtn.classList.remove('active');
      autoBtn.classList.remove('active');
      stageBtns.forEach((b) => b.classList.remove('active'));
      resetTransforms();
      moveCamera([8.6, 4.1, 7.6], [0.0, -0.1, -1.5], 0.85);
    }
    cadCycleBtn.classList.toggle('active', cadCycleActive);
    syncStageUI();
  }, '#38d1c8');
  stageRow.appendChild(cadCycleBtn);

  const autoBtn = mkBtn('', () => {
    cadCycleActive = false;
    cadCycleBtn.classList.remove('active');
    if (autoPlaySequence) {
      autoPlaySequence = false;
      activeStage = 0;
      autoBtn.classList.remove('active');
      stageBtns.forEach((b) => b.classList.remove('active'));
      syncStageUI();
    } else {
      enterStage(1, true);
    }
  }, '#4da3ff');
  stageRow.appendChild(autoBtn);

  ([1, 2, 3, 4, 5, 6] as StageId[]).forEach((sid) => {
    const b = mkBtn(STAGE_META[sid][lang === 'ar' ? 'shortAr' : 'shortEn'], () => {
      stopPromo();
      cadCycleActive = false;
      cadCycleBtn.classList.remove('active');
      enterStage(sid, false);
    });
    stageBtns.set(sid, b);
    stageRow.appendChild(b);
  });

  // =========================================================================
  // CM-01 DEDICATED VIDEO STUDIO: YOUTUBE (16:9 · 160s) & REEL (9:16 · 45s)
  // Full Video Settings: 720p/1080p/4K • 30/60 FPS • Score • Voice • MP4/WebM
  // =========================================================================
  type LabelLang = 'ar' | 'en' | 'fr' | 'off';
  type MoldExportRes = '720p' | '1080p' | '4k';
  type VideoMode = 'youtube' | 'reel';
  const PROMO_DURATION = 160.0;
  const REEL_DURATION = 45.0;

  interface MoldChapterDef {
    id: string;
    index: string;
    startSec: number;
    endSec: number;
    lensLabel: string;
    title: { ar: string; en: string; fr: string };
    narration: { ar: string; en: string; fr: string };
  }
  const MOLD_CHAPTERS: MoldChapterDef[] = [
    { id: 'hero', index: '01', startSec: 0.0, endSec: 4.5, lensLabel: '35mm', title: { ar: 'عرض القالب الكامل', en: 'Mold Overview', fr: 'Vue d’ensemble' }, narration: { ar: 'قالب حقن بلاستيك دقيق لتصنيع غلاف هاتف شفاف بسماكة 1.8 ملم — تصميم عبد القادر بحري.', en: 'Precision injection mold for a 1.8 mm crystal-clear smartphone case — designed by Abdelkader Bahri.', fr: 'Moule d’injection de précision pour coque transparente de 1,8 mm — conçu par Abdelkader Bahri.' } },
    { id: 'workbench', index: '02', startSec: 4.5, endSec: 11.5, lensLabel: '28mm', title: { ar: 'فحص نصفي القالب', en: 'Open Mold Inspection', fr: 'Inspection moule ouvert' }, narration: { ar: 'فحص نصفي القالب A وB مفتوحَين مع اختبار حركة المنزلقات الميكانيكية الثلاثة.', en: 'Inspecting A-side cavity and B-side core halves open while testing all three cam sliders.', fr: 'Inspection des demi-moules A et B ouverts avec test des trois tiroirs mécaniques.' } },
    { id: 'closing', index: '03', startSec: 11.5, endSec: 17.5, lensLabel: '35mm', title: { ar: 'إغلاق القالب على الأعمدة', en: 'Closing onto Pillars', fr: 'Fermeture sur colonnes' }, narration: { ar: 'انزلاق النصف المتحرك ومحاذاة القالب بدقة صفرية فوق أعمدة التوجيه الكرومية الأربعة.', en: 'Sliding the B-side core smoothly into zero-gap alignment over the four hard-chrome guide pillars.', fr: 'Alignement précis à jeu nul du côté B sur les quatre colonnes de guidage chromées.' } },
    { id: 'disassembly', index: '04', startSec: 17.5, endSec: 37.5, lensLabel: '24mm WIDE', title: { ar: 'التفكيك الكامل بالترتيب', en: 'Complete Disassembly', fr: 'Démontage complet' }, narration: { ar: 'تفكيك ميكانيكي كامل ومتسلسل لجميع المسامير والحلقات والألواح والمنزلقات ونظام الدفع.', en: 'Complete sequential mechanical disassembly of every fastener, plate, slider, insert, and ejector part.', fr: 'Démontage mécanique complet et ordonné de chaque vis, plaque, glissière et éjecteur.' } },
    { id: 'exploded', index: '05', startSec: 37.5, endSec: 41.5, lensLabel: '28mm', title: { ar: 'العرض التفجيري المنظّم', en: 'Exploded Overview', fr: 'Vue éclatée' }, narration: { ar: 'تنظيم جميع قطع القالب في عرض تفجيري واضح ومتوازن من دون أي تداخل.', en: 'All mold components arranged in a structured, collision-free exploded assembly.', fr: 'Toutes les pièces organisées dans une vue éclatée structurée sans collision.' } },
    { id: 'identify', index: '06', startSec: 41.5, endSec: 111.5, lensLabel: '85mm MACRO', title: { ar: 'التعريف بكل قطعة (45)', en: 'Part-by-Part Tour (45)', fr: 'Identification (45 pièces)' }, narration: { ar: 'جولة سينمائية قريبة للتعريف بكل مكون من مكونات القالب الـ45 بالترتيب الهندسي الدقيق.', en: 'Smooth close-up engineering tour identifying all 45 individual mold components sequentially.', fr: 'Visite cinématographique rapprochée identifiant les 45 composants du moule dans l’ordre.' } },
    { id: 'reassembly', index: '07', startSec: 111.5, endSec: 120.5, lensLabel: '35mm', title: { ar: 'إعادة التجميع الكاملة', en: 'Reverse Reassembly', fr: 'Réassemblage inverse' }, narration: { ar: 'إعادة تجميع جميع المكونات بترتيب ميكانيكي عكسي دقيق إلى وضعها الأصلي.', en: 'Complete reverse mechanical reassembly restoring every fastener and plate to zero-gap alignment.', fr: 'Réassemblage mécanique inverse complet ramenant chaque pièce à sa position exacte.' } },
    { id: 'pressload', index: '08', startSec: 120.5, endSec: 127.5, lensLabel: '28mm', title: { ar: 'التركيب في المكبس والتثبيت', en: 'Press Loading & Clamping', fr: 'Montage & bridage presse' }, narration: { ar: 'إنزال القالب بواسطة خطاف الرافعة إلى داخل المكبس الأفقي وقفل مشابك التثبيت الهيدروليكية الثمانية.', en: 'Overhead crane hook lowers the closed mold into the horizontal press as eight blue hydraulic clamps lock both platens.', fr: 'Le palan descend le moule dans la presse horizontale puis huit brides hydrauliques verrouillent les plateaux.' } },
    { id: 'injection', index: '09', startSec: 127.5, endSec: 141.5, lensLabel: '50mm PRIME', title: { ar: 'عملية الحقن والتبريد', en: 'X-Ray Injection & Cooling', fr: 'Injection X-Ray & Refroidissement' }, narration: { ar: 'تثبيت فوهة الحقن الساخنة، تحوّل المكبس والقالب إلى عرض X-Ray شفاف، تدفق البلاستيك المنصهر لملء التجويف ثم التبريد السريع.', en: 'Heated nozzle seats flush as press and mold fade into X-ray cutaway, revealing molten PC/TPU filling the 1.8 mm cavity and cooling.', fr: 'La buse chauffée s’accoste en vue X-Ray pour révéler le remplissage du polymère fondu et le refroidissement.' } },
    { id: 'ejection', index: '10', startSec: 141.5, endSec: 149.5, lensLabel: '35mm', title: { ar: 'فتح القالب ودفع الغلاف', en: 'Press Opening & Ejection', fr: 'Ouverture & Éjection' }, narration: { ar: 'رجوع اللوح المتحرك في المكبس، سحب المنزلقات عبر مسامير الكام 20°، ثم شوط دفع حقيقي 22 ملم لتحرير الغلاف الشفاف.', en: 'Moving platen retracts with 20° horn-pin slider withdrawal, followed by a real 22 mm ejection stroke compressing the return springs.', fr: 'Recul du plateau mobile, retrait des tiroirs à 20° et course d’éjection de 22 mm comprimant les ressorts.' } },
    { id: 'qc', index: '11', startSec: 149.5, endSec: 156.5, lensLabel: '85mm MACRO', title: { ar: 'فحص الجودة للغلاف الشفاف', en: 'Optical QC Inspection', fr: 'Contrôle qualité optique' }, narration: { ar: 'استعراض نهائي دقيق للغلاف الشفاف بسماكة 1.8 ملم بعد التشكيل للتحقق من النقاء البصري والحواف.', en: 'Unobstructed macro optical QC inspection showcasing the finished 1.8 mm crystal-clear molded smartphone case.', fr: 'Inspection optique macro finale de la coque transparente moulée de 1,8 mm.' } },
    { id: 'signature', index: '12', startSec: 156.5, endSec: 160.0, lensLabel: '50mm', title: { ar: 'عبد القادر بحري', en: 'Abdelkader Bahri', fr: 'Abdelkader Bahri' }, narration: { ar: 'تصميم وهندسة عبد القادر بحري — صناعة تونسية.', en: 'Designed & engineered by Abdelkader Bahri — Made in Tunisia.', fr: 'Conçu et développé par Abdelkader Bahri — Fabriqué en Tunisie.' } },
  ];

  const REEL_CHAPTERS: MoldChapterDef[] = [
    { id: 'hero', index: '01', startSec: 0.0, endSec: 3.0, lensLabel: '35mm', title: { ar: 'القالب', en: 'Mold Hook', fr: 'Le Moule' }, narration: { ar: 'قالب حقن دقيق لغلاف هاتف شفاف.', en: 'Precision smartphone case injection mold.', fr: 'Moule de précision pour coque transparente.' } },
    { id: 'workbench', index: '02', startSec: 3.0, endSec: 5.0, lensLabel: '28mm', title: { ar: 'فحص النصفين', en: 'Open Check', fr: 'Inspection' }, narration: { ar: 'فحص نصفي القالب والمنزلقات.', en: 'Open mold halves & sliders check.', fr: 'Demi-moules et tiroirs.' } },
    { id: 'closing', index: '03', startSec: 5.0, endSec: 7.0, lensLabel: '35mm', title: { ar: 'الإغلاق', en: 'Closing', fr: 'Fermeture' }, narration: { ar: 'إغلاق القالب على الأعمدة الأربعة.', en: 'Closing onto four chrome guide pillars.', fr: 'Fermeture sur quatre colonnes.' } },
    { id: 'disassembly', index: '04', startSec: 7.0, endSec: 16.0, lensLabel: '24mm', title: { ar: 'التفكيك', en: 'Disassembly', fr: 'Démontage' }, narration: { ar: 'تفكيك ميكانيكي متسلسل كامل.', en: 'Complete sequential disassembly.', fr: 'Démontage séquentiel complet.' } },
    { id: 'exploded', index: '05', startSec: 16.0, endSec: 19.0, lensLabel: '28mm', title: { ar: 'عرض تفجيري', en: 'Exploded', fr: 'Vue éclatée' }, narration: { ar: 'جميع القطع منظمة بدون تداخل.', en: 'Collision-free exploded view.', fr: 'Vue éclatée sans collision.' } },
    { id: 'reassembly', index: '06', startSec: 19.0, endSec: 25.0, lensLabel: '35mm', title: { ar: 'إعادة التجميع', en: 'Reassembly', fr: 'Réassemblage' }, narration: { ar: 'إعادة التجميع العكسي الدقيق.', en: 'Reverse precision reassembly.', fr: 'Réassemblage inverse.' } },
    { id: 'pressload', index: '07', startSec: 25.0, endSec: 28.5, lensLabel: '28mm', title: { ar: 'التثبيت في المكبس', en: 'Press Load', fr: 'Montage presse' }, narration: { ar: 'إنزال القالب وقفل المشابك الثمانية.', en: 'Crane drop, unhook & 8 clamps lock.', fr: 'Descente, décrochage et bridage.' } },
    { id: 'injection', index: '08', startSec: 28.5, endSec: 36.5, lensLabel: '50mm', title: { ar: 'الحقن والتبريد', en: 'X-Ray Inject', fr: 'Injection X-Ray' }, narration: { ar: 'حقن البلاستيك المنصهر والتبريد السريع.', en: 'X-ray molten PC/TPU fill & cooling.', fr: 'Injection X-Ray et refroidissement.' } },
    { id: 'ejection', index: '09', startSec: 36.5, endSec: 40.5, lensLabel: '35mm', title: { ar: 'الفتح والدفع', en: 'Ejection', fr: 'Éjection' }, narration: { ar: 'فتح المكبس وتحرير الغلاف الشفاف.', en: 'Open, retract sliders & eject case.', fr: 'Ouverture et éjection de la coque.' } },
    { id: 'qc', index: '10', startSec: 40.5, endSec: 43.2, lensLabel: '85mm', title: { ar: 'الغلاف النهائي', en: 'Final Case', fr: 'Coque finale' }, narration: { ar: 'فحص بصري للغلاف الشفاف 1.8 ملم.', en: 'Optical inspection of 1.8 mm case.', fr: 'Contrôle optique 1,8 mm.' } },
    { id: 'signature', index: '11', startSec: 43.2, endSec: 45.0, lensLabel: '50mm', title: { ar: 'عبد القادر بحري', en: 'Signature', fr: 'Signature' }, narration: { ar: 'عبد القادر بحري — صناعة تونسية.', en: 'Abdelkader Bahri — Made in Tunisia.', fr: 'Abdelkader Bahri — Fabriqué en Tunisie.' } },
  ];

  const getMoldExportDims = (res: MoldExportRes, asp: ExportAspect): { width: number; height: number } => {
    if (asp === '9:16') {
      if (res === '4k') return { width: 2160, height: 3840 };
      if (res === '1080p') return { width: 1080, height: 1920 };
      return { width: 720, height: 1280 };
    }
    if (res === '4k') return { width: 3840, height: 2160 };
    if (res === '1080p') return { width: 1920, height: 1080 };
    return { width: 1280, height: 720 };
  };

  // Director state
  let videoMode: VideoMode = 'youtube';
  let promoActive = false;
  let promoPlaying = true;
  let promoTime = 0;
  let labelLang: LabelLang = lang === 'ar' ? 'ar' : 'en';
  let exportRes: MoldExportRes = '1080p';
  let exportAspect: ExportAspect = '16:9';
  let exportFps: ExportFps = 30;
  let includeMusic = true;
  let includeVoice = false;
  let showSettingsDrawer = false;
  let isExporting = false;
  let exportAbort: AbortController | null = null;
  let exportDownloadUrl: string | null = null;
  let exportDownloadUrl2: string | null = null;
  let lastSpokenChapterId = '';
  let cinemaAudio: CinematicAudio | null = null;
  let savedCanvasW = 1280;
  let savedCanvasH = 720;
  let savedFov = 36;
  let savedAspect = 16 / 9;

  const getActiveDuration = () => (videoMode === 'reel' ? REEL_DURATION : PROMO_DURATION);
  const getActiveChapters = (): MoldChapterDef[] => (videoMode === 'reel' ? REEL_CHAPTERS : MOLD_CHAPTERS);
  const getActiveChapterAt = (sec: number): MoldChapterDef => {
    const dur = getActiveDuration();
    const list = getActiveChapters();
    const t = THREE.MathUtils.clamp(sec, 0, dur);
    for (let i = list.length - 1; i >= 0; i--) {
      if (t >= list[i].startSec) return list[i];
    }
    return list[0];
  };

  const ytBtn = document.createElement('button');
  ytBtn.type = 'button';
  ytBtn.className = 'cm01-btn cm01-btn-yt';
  ytBtn.onclick = () => {
    if (promoActive && videoMode === 'youtube') stopPromo();
    else startPromo('youtube', false);
  };

  const reelBtn = document.createElement('button');
  reelBtn.type = 'button';
  reelBtn.className = 'cm01-btn cm01-btn-reel';
  reelBtn.onclick = () => {
    if (promoActive && videoMode === 'reel') stopPromo();
    else startPromo('reel', false);
  };
  stageRow.append(ytBtn, reelBtn);

  // Fullscreen Cinema Studio Shell
  const cinemaEl = document.createElement('div');
  cinemaEl.className = 'cm01-cinema';

  const cineTop = document.createElement('div');
  cineTop.className = 'cm01-cine-bar cm01-cine-top';
  const cineBadge = document.createElement('div');
  cineBadge.className = 'cm01-cine-badge';
  const recDot = document.createElement('span');
  recDot.className = 'cm01-rec-dot';
  const cineBadgeText = document.createElement('span');
  cineBadgeText.textContent = 'CM-01  •  YOUTUBE 16:9';
  cineBadge.append(recDot, cineBadgeText);
  const cineTopRight = document.createElement('div');
  cineTopRight.className = 'cm01-cine-grp';
  const cineLensHud = document.createElement('span');
  cineLensHud.className = 'cm01-cine-lens';
  const cineTopTime = document.createElement('span');
  cineTopTime.className = 'cm01-cine-time';
  cineTopTime.textContent = '00:00 / 02:40';
  const cineExitBtn = mkBtn(lang === 'ar' ? '✕ إغلاق' : '✕ Exit', () => stopPromo());
  cineTopRight.append(cineLensHud, cineTopTime, cineExitBtn);
  cineTop.append(cineBadge, cineTopRight);

  const cineViewport = document.createElement('div');
  cineViewport.className = 'cm01-cine-viewport';
  const cinePreviewCanvas = document.createElement('canvas');
  cinePreviewCanvas.className = 'cm01-cine-preview';
  cinePreviewCanvas.width = 1280;
  cinePreviewCanvas.height = 720;
  const cinePreviewCtx = cinePreviewCanvas.getContext('2d');
  cineViewport.appendChild(cinePreviewCanvas);

  // Export Progress Card
  const cineProgCard = document.createElement('div');
  cineProgCard.className = 'cm01-cine-progress-card';
  const cineProgHead = document.createElement('div');
  cineProgHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#f1f5f9;gap:10px';
  const cineProgLabel = document.createElement('span');
  const cineProgPct = document.createElement('span');
  cineProgPct.className = 'cm01-cine-time';
  cineProgHead.append(cineProgLabel, cineProgPct);
  const cineProgTrack = document.createElement('div');
  cineProgTrack.className = 'cm01-cine-prog-track';
  const cineProgFill = document.createElement('div');
  cineProgFill.className = 'cm01-cine-prog-fill';
  cineProgTrack.appendChild(cineProgFill);
  const cineProgCancel = mkBtn(lang === 'ar' ? 'إلغاء المعالجة' : 'Cancel Export', () => {
    exportAbort?.abort();
  });
  cineProgCancel.style.alignSelf = 'flex-start';
  cineProgCard.append(cineProgHead, cineProgTrack, cineProgCancel);
  cineViewport.appendChild(cineProgCard);

  // Bottom Studio Console (Settings Drawer + Scrubber + Chapters + Transport)
  const cineBot = document.createElement('div');
  cineBot.className = 'cm01-cine-bar cm01-cine-bot';

  // Export Settings Drawer (mirrors Watch CinematicDirectorModal!)
  const cineDrawer = document.createElement('div');
  cineDrawer.className = 'cm01-cine-drawer';
  const drawerRow1 = document.createElement('div');
  drawerRow1.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px';
  const drawerLeft = document.createElement('div');
  drawerLeft.className = 'cm01-cine-grp';

  const makeSeg = <T extends string | number>(items: { val: T; label: string }[], current: () => T, onPick: (v: T) => void, cyan = false) => {
    const wrap = document.createElement('div');
    wrap.className = cyan ? 'cm01-cine-seg cyan' : 'cm01-cine-seg';
    const btns = new Map<T, HTMLButtonElement>();
    items.forEach(({ val, label }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => {
        onPick(val);
        syncDrawerButtons();
      };
      btns.set(val, b);
      wrap.appendChild(b);
    });
    return { wrap, sync: () => btns.forEach((b, v) => b.classList.toggle('active', v === current())) };
  };

  const resSeg = makeSeg<MoldExportRes>(
    [{ val: '720p', label: '720p HD' }, { val: '1080p', label: '1080p FHD' }, { val: '4k', label: '4K UHD' }],
    () => exportRes,
    (v) => { exportRes = v; clearReadyDownload(); }
  );
  const modeSegTop = makeSeg<VideoMode>(
    [
      { val: 'youtube', label: 'YouTube 16:9' },
      { val: 'reel', label: 'Reel 9:16' },
    ],
    () => videoMode,
    (v) => { switchVideoMode(v); },
    true
  );
  cineTopRight.insertBefore(modeSegTop.wrap, cineLensHud);
  const fpsSeg = makeSeg<ExportFps>(
    [{ val: 30, label: '30 FPS' }, { val: 60, label: '60 FPS' }],
    () => exportFps,
    (v) => { exportFps = v; clearReadyDownload(); }
  );
  const langSegDrawer = makeSeg<LabelLang>(
    [{ val: 'ar', label: 'عربي' }, { val: 'en', label: 'EN' }, { val: 'fr', label: 'FR' }, { val: 'off', label: 'OFF' }],
    () => labelLang,
    (v) => { labelLang = v; lastSpokenChapterId = ''; syncDirectorUI(); clearReadyDownload(); },
    true
  );
  drawerLeft.append(resSeg.wrap, fpsSeg.wrap, langSegDrawer.wrap);

  const drawerRight = document.createElement('div');
  drawerRight.className = 'cm01-cine-grp';
  const formatBadge = document.createElement('span');
  formatBadge.className = 'cm01-cine-lens';
  const supportsWebCodecsMp4 = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  formatBadge.textContent = supportsWebCodecsMp4() ? 'MP4 (H.264)' : 'WebM (VP9)';
  const startExportBtn = document.createElement('button');
  startExportBtn.type = 'button';
  startExportBtn.className = 'cm01-cine-export-btn';
  startExportBtn.onclick = () => { void runSmoothMoldExport(); };
  const downloadLink = document.createElement('a');
  downloadLink.className = 'cm01-cine-export-btn';
  downloadLink.style.display = 'none';
  const downloadLink2 = document.createElement('a');
  downloadLink2.className = 'cm01-cine-export-btn';
  downloadLink2.style.display = 'none';
  drawerRight.append(formatBadge, startExportBtn, downloadLink, downloadLink2);
  drawerRow1.append(drawerLeft, drawerRight);

  const drawerNote = document.createElement('div');
  drawerNote.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10.5px;color:#8d96a6';
  const drawerNoteText = document.createElement('span');
  const drawerStatus = document.createElement('span');
  drawerStatus.style.color = '#e5c690';
  drawerNote.append(drawerNoteText, drawerStatus);
  cineDrawer.append(drawerRow1, drawerNote);

  const syncDrawerButtons = () => {
    resSeg.sync();
    modeSegTop.sync();
    fpsSeg.sync();
    langSegDrawer.sync();
    langSegBar.sync();
  };

  // Timeline Scrubber + Dynamic Clickable Chapter Buttons (12 for YouTube, 11 for Reel)
  const cineScrub = document.createElement('div');
  cineScrub.className = 'cm01-cine-scrubber';
  const cineScrubFill = document.createElement('div');
  cineScrub.appendChild(cineScrubFill);
  cineScrub.onclick = (e) => {
    if (isExporting) return;
    const rect = cineScrub.getBoundingClientRect();
    const frac = THREE.MathUtils.clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    promoTime = frac * getActiveDuration();
    lastSpokenChapterId = '';
  };

  const chapterRow = document.createElement('div');
  chapterRow.className = 'cm01-cine-chapters';
  const chapterBtns = new Map<string, HTMLButtonElement>();
  const rebuildChapterButtons = () => {
    chapterRow.innerHTML = '';
    chapterBtns.clear();
    const uiLang = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    getActiveChapters().forEach((ch) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cm01-cine-chap';
      b.textContent = `${ch.index} ${ch.title[uiLang]}`;
      b.onclick = () => {
        if (isExporting) return;
        promoTime = ch.startSec + 0.01;
        lastSpokenChapterId = '';
        promoPlaying = true;
        cinemaAudio?.start(true);
        syncDirectorUI();
      };
      chapterBtns.set(ch.id, b);
      chapterRow.appendChild(b);
    });
  };
  rebuildChapterButtons();

  // Transport Bar (Play/Pause, Restart, Music, Voice, Label Language AR/EN/FR/OFF, Settings Drawer)
  const ctrlRow = document.createElement('div');
  ctrlRow.className = 'cm01-cine-controls';
  const ctrlLeft = document.createElement('div');
  ctrlLeft.className = 'cm01-cine-grp';

  const cinePlayBtn = document.createElement('button');
  cinePlayBtn.type = 'button';
  cinePlayBtn.className = 'cm01-cine-export-btn';
  cinePlayBtn.onclick = () => {
    if (isExporting) return;
    if (promoTime >= getActiveDuration() - 0.05) { promoTime = 0; lastSpokenChapterId = ''; }
    promoPlaying = !promoPlaying;
    if (promoPlaying && includeMusic) cinemaAudio?.start(true);
    syncDirectorUI();
    pokeCinemaChrome();
  };
  const cineRestartBtn = mkBtn('', () => {
    if (isExporting) return;
    promoTime = 0;
    lastSpokenChapterId = '';
    promoPlaying = true;
    if (includeMusic) cinemaAudio?.start(true);
    syncDirectorUI();
    pokeCinemaChrome();
  });
  const cineMusicBtn = mkBtn('', () => {
    includeMusic = !includeMusic;
    cinemaAudio?.setMuted(!includeMusic);
    if (includeMusic) cinemaAudio?.start(true);
    syncDirectorUI();
  });
  const cineVoiceBtn = mkBtn('', () => {
    includeVoice = !includeVoice;
    if (!includeVoice) { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }
    lastSpokenChapterId = '';
    syncDirectorUI();
  });
  const langSegBar = makeSeg<LabelLang>(
    [{ val: 'ar', label: 'عربي' }, { val: 'en', label: 'EN' }, { val: 'fr', label: 'FR' }, { val: 'off', label: 'OFF' }],
    () => labelLang,
    (v) => { labelLang = v; lastSpokenChapterId = ''; syncDirectorUI(); clearReadyDownload(); },
    true
  );
  ctrlLeft.append(cinePlayBtn, cineRestartBtn, cineMusicBtn, cineVoiceBtn, langSegBar.wrap);

  const cineSettingsBtn = mkBtn('', () => {
    showSettingsDrawer = !showSettingsDrawer;
    cineDrawer.classList.toggle('open', showSettingsDrawer);
    cineSettingsBtn.classList.toggle('active', showSettingsDrawer);
    pokeCinemaChrome();
  });
  cineSettingsBtn.style.borderColor = 'rgba(229,198,144,.55)';
  ctrlRow.append(ctrlLeft, cineSettingsBtn);

  cineBot.append(cineDrawer, cineScrub, chapterRow, ctrlRow);
  cinemaEl.append(cineViewport, cineTop, cineBot);
  root.appendChild(cinemaEl);

  let chromeHideTimer = 0;
  const pokeCinemaChrome = () => {
    cinemaEl.classList.add('chrome-on');
    window.clearTimeout(chromeHideTimer);
    if (promoPlaying && !showSettingsDrawer && !isExporting) {
      chromeHideTimer = window.setTimeout(() => {
        if (promoPlaying && !showSettingsDrawer && !isExporting) {
          cinemaEl.classList.remove('chrome-on');
        }
      }, 1600);
    }
  };
  cinemaEl.addEventListener('pointermove', pokeCinemaChrome);
  cinemaEl.addEventListener('pointerdown', pokeCinemaChrome);

  const clearReadyDownload = () => {
    if (exportDownloadUrl) {
      URL.revokeObjectURL(exportDownloadUrl);
      exportDownloadUrl = null;
    }
    if (exportDownloadUrl2) {
      URL.revokeObjectURL(exportDownloadUrl2);
      exportDownloadUrl2 = null;
    }
    downloadLink.style.display = 'none';
    downloadLink2.style.display = 'none';
    startExportBtn.style.display = 'inline-flex';
    drawerStatus.textContent = '';
  };

  const syncDirectorUI = () => {
    const uiLang = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    const isReel = videoMode === 'reel';
    cineBadgeText.textContent = isReel
      ? (uiLang === 'ar' ? 'CM-01  •  ريل عمودي 9:16 (45ث)' : uiLang === 'fr' ? 'CM-01  •  REEL 9:16 (45s)' : 'CM-01  •  REEL 9:16 (45s)')
      : (uiLang === 'ar' ? 'CM-01  •  فيديو يوتيوب 16:9 (2:40)' : uiLang === 'fr' ? 'CM-01  •  YOUTUBE 16:9 (2:40)' : 'CM-01  •  YOUTUBE 16:9 (2:40)');
    cinePlayBtn.textContent = promoPlaying
      ? (uiLang === 'ar' ? '⏸ إيقاف' : uiLang === 'fr' ? '⏸ Pause' : '⏸ Pause')
      : (uiLang === 'ar' ? '▶ تشغيل' : uiLang === 'fr' ? '▶ Lire' : '▶ Play');
    cineRestartBtn.textContent = uiLang === 'ar' ? '↺ إعادة' : uiLang === 'fr' ? '↺ Reprise' : '↺ Restart';
    cineMusicBtn.textContent = includeMusic
      ? (uiLang === 'ar' ? '🔊 موسيقى' : uiLang === 'fr' ? '🔊 Musique' : '🔊 Score')
      : (uiLang === 'ar' ? '🔇 مكتوم' : uiLang === 'fr' ? '🔇 Muet' : '🔇 Muted');
    cineMusicBtn.classList.toggle('active', includeMusic);
    cineVoiceBtn.textContent = uiLang === 'ar' ? '🎙 تعليق' : uiLang === 'fr' ? '🎙 Voix' : '🎙 Voice';
    cineVoiceBtn.classList.toggle('active', includeVoice);
    cineSettingsBtn.textContent = isReel
      ? (uiLang === 'ar' ? '⬇ حفظ Reel' : uiLang === 'fr' ? '⬇ Exporter Reel' : '⬇ Export Reel')
      : (uiLang === 'ar' ? '⬇ حفظ YouTube' : uiLang === 'fr' ? '⬇ Exporter YouTube' : '⬇ Export YouTube');
    startExportBtn.textContent = isReel
      ? (uiLang === 'ar' ? 'تصدير فيديو Reel (9:16)' : uiLang === 'fr' ? 'Exporter le Reel (9:16)' : 'Render Reel Video (9:16)')
      : (uiLang === 'ar' ? 'تصدير فيديو YouTube (16:9)' : uiLang === 'fr' ? 'Exporter YouTube (16:9)' : 'Render YouTube Video (16:9)');
    cineProgCancel.textContent = uiLang === 'ar' ? 'إلغاء المعالجة' : uiLang === 'fr' ? 'Annuler' : 'Cancel';
    cineExitBtn.textContent = uiLang === 'ar' ? '✕ إغلاق' : uiLang === 'fr' ? '✕ Fermer' : '✕ Exit';
    drawerNoteText.textContent = isReel
      ? (uiLang === 'ar'
        ? 'ريل عمودي سريع ومتقن (45 ثانية · 9:16) يغطي جميع المراحل بإطارات مصممة خصيصًا للهاتف.'
        : uiLang === 'fr'
          ? 'Reel vertical dynamique (45 s · 9:16) couvrant toutes les étapes avec cadrage mobile.'
          : 'High-retention vertical Reel (45s · 9:16) covering every mold stage with portrait framing.')
      : (uiLang === 'ar'
        ? 'فيلم هندسي متكامل لليوتيوب (2:40 · 16:9) يشمل جميع المراحل وجولة التعريف بالـ35 قطعة.'
        : uiLang === 'fr'
          ? 'Documentaire YouTube complet (2:40 · 16:9) avec toutes les étapes et les 35 pièces.'
          : 'Full YouTube documentary (2:40 · 16:9) covering every stage plus the 35-part tour.');
    getActiveChapters().forEach((ch) => {
      const b = chapterBtns.get(ch.id);
      if (b) b.textContent = `${ch.index} ${ch.title[uiLang]}`;
    });
    syncDrawerButtons();
  };

  const speakChapter = (ch: MoldChapterDef) => {
    if (!includeVoice || labelLang === 'off' || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (lastSpokenChapterId === ch.id) return;
    lastSpokenChapterId = ch.id;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(ch.narration[labelLang]);
      utter.lang = labelLang === 'ar' ? 'ar-SA' : labelLang === 'fr' ? 'fr-FR' : 'en-US';
      utter.rate = 0.96;
      window.speechSynthesis.speak(utter);
    } catch { /* ignore */ }
  };

  // 45-Component Complete Sequential Identification Tour (exact 41.5 → 111.5 s documentary window!)
  const TOUR_START_SEC = 41.5;
  const TOUR_STEP_SEC = 70.0 / 45;
  interface TourPartDef {
    group: THREE.Object3D;
    localMM: [number, number, number];
    camDelta: [number, number, number];
    fov: number;
    spec: string;
    en: string;
    ar: string;
    fr: string;
  }
  const TOUR_PARTS: TourPartDef[] = [
    // 01–06: External Fasteners & Front Clamping Stack
    { group: frontBoltOnlyGroup,    localMM: [BOLT_X, BOLT_Y, 54],          camDelta: [3.2, 1.3, 3.0],   fov: 30, spec: 'SCM435 · Grade 12.9',
      en: 'M12×35 Socket Head Cap Screws (4×)',    ar: 'مسامير التثبيت الأمامية M12×35 (×4)',       fr: 'Vis CHC avant M12×35 (×4)' },
    { group: frontWashersGroup,     localMM: [BOLT_X, BOLT_Y, 58.6],        camDelta: [2.8, 1.1, 2.7],   fov: 28, spec: 'DIN 125 · Ø13/20×1.5 mm',
      en: 'Hardened Steel Flat Washers (4×)',      ar: 'حلقات فولاذية مقسّاة Ø20 (×4)',             fr: 'Rondelles plates trempées Ø20 (×4)' },
    { group: locRingBoltsGroup,     localMM: [34, 0, 74],                   camDelta: [2.6, 1.2, 2.9],   fov: 27, spec: 'SCM435 · Class 12.9',
      en: 'Locating Ring M8×20 Cap Screws (2×)',   ar: 'مسامير حلقة التمركز M8×20 (×2)',            fr: 'Vis bague de centrage M8×20 (×2)' },
    { group: locRingBodyGroup,      localMM: [0, 28, 78],                   camDelta: [3.2, 1.4, 3.2],   fov: 30, spec: 'H13 · HRC 48–52 · Ø96',
      en: 'Locating Ring (Ø96 mm)',                ar: 'حلقة التمركز (Ø96 ملم)',                    fr: 'Bague de centrage (Ø96 mm)' },
    { group: sprueBushingGroup,     localMM: [0, 0, 42],                    camDelta: [3.2, 1.2, 2.6],   fov: 29, spec: 'SKD61 · Ø6.4→10.4',
      en: 'Tapered Sprue Bushing',                 ar: 'جلبة فوهة الحقن المخروطية',                 fr: 'Buse d’injection conique' },
    { group: topClampGroup,         localMM: [66, 22, 58],                  camDelta: [4.6, 1.8, 3.8],   fov: 33, spec: 'S50C · 264×270×25.4',
      en: 'Front Clamping Plate (CLAMP-A)',        ar: 'لوح التثبيت الأمامي (CLAMP-A)',             fr: 'Plaque de bridage avant (CLAMP-A)' },
    // 07–14: Bushings, Quick-Connect Cooling (IN1/OUT1), Connector Box, Eye-Bolt, Latch Arm, Safety Straps, CAV-A & Horn Pins
    { group: guideBushingsGroup,    localMM: [PILLAR_X, PILLAR_Y, 12],      camDelta: [3.2, 1.3, 2.6],   fov: 28, spec: 'SUJ2 · H7 · Bronze Flange',
      en: 'Flanged Guide Bushings (4×)',           ar: 'جلب التوجيه ذات الحافة البرونزية (×4)',     fr: 'Douilles de guidage à collerette (×4)' },
    { group: coolingFittingsGroup,  localMM: [PLATE_W * 0.5 + 50, 92, 28],  camDelta: [3.1, 1.1, 2.4],   fov: 24, spec: 'G1/4" Brass Quick-Connect · IN1/OUT1',
      en: 'A-Side Cooling Nipples & Plugs (IN1/OUT1)', ar: 'فوهات التبريد السريعة والسدادات A (IN1/OUT1)', fr: 'Raccords rapides & bouchons A (IN1/OUT1)' },
    { group: connectorBoxGroup,     localMM: [0, 18, 0],                    camDelta: [-3.2, 1.8, 2.8],  fov: 27, spec: 'Harting HAN · IP65 Industrial',
      en: 'Top Electrical Sensor Connector Box',   ar: 'صندوق التوصيل الكهربائي العلوي',            fr: 'Boîtier connecteur électrique supérieur' },
    { group: eyeBoltGroup,          localMM: [0, -14, 0],                    camDelta: [2.8, 2.1, 3.0],   fov: 28, spec: 'DIN 580 · M10×1.5 Threaded',
      en: 'Front Lifting Eye-Bolt (M10×1.5)',      ar: 'حلقة الرفع الأمامية والثقب (M10×1.5)',      fr: 'Anneau de levage avant (M10×1,5)' },
    { group: topLatchGroup,         localMM: [0, 8, -22],                   camDelta: [3.2, 1.8, 2.8],   fov: 27, spec: 'CuSn12 Brass · Articulated',
      en: 'Articulated Brass Top Latch Arm',       ar: 'ذراع القفل النحاسي العلوي المفصلي',         fr: 'Bras de verrouillage en laiton' },
    { group: safetyStrapGroup,      localMM: [PLATE_W * 0.5 + 4, 52, 0],    camDelta: [3.4, 1.3, 2.6],   fov: 27, spec: 'Painted Steel · 2× M8 SHCS',
      en: 'Transport Safety Straps (2×)',          ar: 'شريطا أمان النقل الجانبيان (×2)',           fr: 'Barres de sécurité de transport (×2)' },
    { group: cavityPlateGroup,      localMM: [-10, 28, 11],                 camDelta: [3.6, 1.1, -2.6],  fov: 30, spec: 'NAK80 · SPI A-1 Mirror',
      en: 'Mirror-Polished Cavity Plate (CAV-A)',  ar: 'لوح التجويف المصقول (CAV-A)',               fr: 'Plaque empreinte polie miroir (CAV-A)' },
    { group: hornPinUnits[1].group, localMM: [54, -4, 16],                  camDelta: [3.2, 1.3, 2.8],   fov: 28, spec: 'SUJ2 Chrome · 20° Angle',
      en: 'Angled Cam Horn Pins (3×)',             ar: 'أعمدة الكامة المائلة بزاوية 20° (×3)',      fr: 'Doigts de démoulage inclinés 20° (×3)' },
    // 15–20: Cam-Action Sliders & S-1 Sub-Components
    { group: topSliderBoltsGroup,   localMM: [21, 100, 22],                 camDelta: [2.6, 1.3, 2.6],   fov: 25, spec: 'SCM435 · M6×14',
      en: 'S-1 Wedge Cap Screws M6×14 (2×)',       ar: 'مسامير إسفين المنزلق العلوي M6×14 (×2)',    fr: 'Vis coin verrouillage M6×14 (×2)' },
    { group: topSliderWedgeGroup,   localMM: [0, 100, 15.6],                camDelta: [2.8, 1.3, 2.6],   fov: 26, spec: 'Hardened Taper Block',
      en: 'S-1 Locking Wedge Block',               ar: 'إسفين القفل المائل للمنزلق (S-1)',          fr: 'Coin de verrouillage incliné (S-1)' },
    { group: topSliderGibGroup,     localMM: [0, 111.4, 13],                camDelta: [3.0, 1.5, 2.7],   fov: 27, spec: 'CuSn12 Wear Strip',
      en: 'Bronze Wear Gib Strip (S-1)',           ar: 'شريحة الانزلاق البرونزية (S-1)',            fr: 'Glissière d’usure en bronze (S-1)' },
    { group: topSliderBodyGroup,    localMM: [0, 100, 10],                  camDelta: [3.4, 1.5, 2.8],   fov: 29, spec: 'SKD61 · HRC 50–52',
      en: 'Top Cam-Action Slider (S-1)',           ar: 'المنزلق العلوي الميكانيكي (S-1)',           fr: 'Tiroir supérieur (S-1)' },
    { group: sliderRightGroup,      localMM: [54, -4, 11],                  camDelta: [3.6, 1.4, 2.6],   fov: 29, spec: 'SKD61 + Bronze Gib',
      en: 'Right Side Cam Slider (SLD-R)',         ar: 'المنزلق الجانبي الأيمن (SLD-R)',            fr: 'Tiroir latéral droit (SLD-R)' },
    { group: sliderLeftGroup,       localMM: [-52, 14, 11],                 camDelta: [-3.8, 1.4, 2.6],  fov: 29, spec: 'SKD61 + Bronze Gib',
      en: 'Left Side Cam Slider (SLD-L)',          ar: 'المنزلق الجانبي الأيسر (SLD-L)',            fr: 'Tiroir latéral gauche (SLD-L)' },
    // 21–26: Molded Part, Wear Pads, Core Plate, B-Side Eye-Bolt, IN2/OUT2 Cooling & Guide Pillars
    { group: moldedCaseGroup,       localMM: [0, 0, 5.6],                   camDelta: [3.2, 0.9, 3.0],   fov: 28, spec: 'PC Optical · 1.8 mm Wall',
      en: 'Molded Clear Phone Case',               ar: 'غلاف الهاتف الشفاف (1.8 ملم)',              fr: 'Coque transparente moulée (1,8 mm)' },
    { group: wearPadsGroup,         localMM: [72, 58, -1.4],                camDelta: [3.0, 1.2, 2.5],   fov: 27, spec: 'Hardened Tool Steel · Ø18',
      en: 'Return-Pin Wear Pads (4×)',             ar: 'وسادات التآكل لإبر الإرجاع (×4)',           fr: 'Pastilles d’usure de retour (×4)' },
    { group: eyeBoltBGroup,         localMM: [0, -14, 0],                   camDelta: [2.8, 2.1, -2.8],  fov: 28, spec: 'DIN 580 · M10×1.5 B-Side',
      en: 'B-Side Lifting Eye-Bolt (M10×1.5)',     ar: 'حلقة الرفع الخلفية للجانب B (M10×1.5)',     fr: 'Anneau de levage côté B (M10×1,5)' },
    { group: corePlateGroup,        localMM: [12, 18, 9.8],                 camDelta: [3.2, 1.3, 2.7],   fov: 27, spec: 'NAK80 · 4× Siphons + Wear Plates',
      en: 'Core Plate & Corner Wear Plates',       ar: 'لوح القلب وألواح التآكل (CORE-B)',          fr: 'Plaque noyau & plaques d’usure' },
    { group: dateStampGroup,        localMM: [0, -42, 10],                  camDelta: [2.2, 0.8, 2.2],   fov: 23, spec: 'Rotary Dial · Year 26 · >PC< · CAV 01',
      en: 'Date Stamp, CAV 01 & >PC< Inserts',     ar: 'ختم التاريخ ورقم التجويف ورمز >PC<',        fr: 'Dateur rotatif, CAV 01 & marquage >PC<' },
    { group: coolingFittingsB,      localMM: [PLATE_W * 0.5 + 50, 72, -26], camDelta: [3.1, 1.0, 2.4],   fov: 24, spec: 'G1/4" Brass + Viton O-Rings · IN2/OUT2',
      en: 'B-Side Cooling Nipples & Viton O-Rings', ar: 'فوهات التبريد وحلقات O-Ring B (IN2/OUT2)', fr: 'Raccords rapides & joints Viton B' },
    { group: guidePillarsGroup,     localMM: [PILLAR_X, PILLAR_Y, -4],      camDelta: [3.6, 1.5, 2.6],   fov: 29, spec: 'SUJ2 Chrome · Oil Grooves',
      en: 'Guide Pillars w/ Oil Grooves (4×)',     ar: 'أعمدة التوجيه بأخاديد التزييت (×4)',        fr: 'Colonnes à rainures de graissage (×4)' },
    // 28–33: Support Plate, Coil Springs, Bronze Pillar, Spacer Risers, Shot Counter & Limit Switch
    { group: supportPlateGroup,     localMM: [58, 22, -56],                 camDelta: [4.6, 1.7, 3.0],   fov: 32, spec: 'P20 Steel · 220×270×21.7',
      en: 'Support Plate (SUPP-P)',                ar: 'لوح الدعم الخلفي (SUPP-P)',                 fr: 'Plaque support (SUPP-P)' },
    { group: yellowSpringsGroup,    localMM: [46, 92, -81.35],              camDelta: [3.2, 1.3, 2.5],   fov: 27, spec: 'SWF Spring Steel · 28.5 mm',
      en: 'Helical Return Coil Springs (4×)',      ar: 'النوابض الحلزونية للإرجاع (×4)',            fr: 'Ressorts hélicoïdaux de rappel (×4)' },
    { group: supportPillarGroup,    localMM: [0, -18, -97.45],              camDelta: [3.6, 1.1, 2.6],   fov: 28, spec: 'CuSn12 Bronze · Ø23×60.7',
      en: 'Central Bronze Support Pillar',         ar: 'عمود الارتكاز البرونزي المركزي',            fr: 'Pilier de soutien central en bronze' },
    { group: riserRightGroup,       localMM: [88, 0, -97.45],               camDelta: [4.2, 1.6, 2.8],   fov: 32, spec: 'S50C Steel · 44×270×59.7',
      en: 'Spacer Risers (RISER-R / RISER-L)',     ar: 'كتل التباعد الجانبية (RISER-R / L)',        fr: 'Entretoises (RISER-R / RISER-L)' },
    { group: shotCounterGroup,      localMM: [10, 0, 0],                    camDelta: [2.5, 0.9, 2.2],   fov: 24, spec: '6-Digit Mechanical · 004821 Cycles',
      en: 'Mechanical Shot / Cycle Counter',       ar: 'عدّاد دورات الحقن الميكانيكي (004821)',     fr: 'Compteur mécanique de cycles' },
    { group: limitSwitchGroup,      localMM: [-5, 4, 0],                    camDelta: [-2.8, 1.1, 2.4],  fov: 25, spec: 'Ejector Return Switch + M12 Sensor',
      en: 'Return Limit Switch & M12 Sensor',      ar: 'مفتاح نهاية الشوط وحساس الرجوع M12',        fr: 'Fin de course & capteur de rappel M12' },
    // 34–42: Angled Lifters, Ejector Guide System & Complete Ejector Box
    { group: liftersGroup,          localMM: [35, 2, -26],                  camDelta: [3.6, 1.3, 2.5],   fov: 27, spec: '8° Angled Rod · T-Slot Bronze Shoe',
      en: '8° Angled Undercut Lifters (2×)',       ar: 'الرافعات الداخلية المائلة 8° (×2)',         fr: 'Cales montantes inclinées 8° (×2)' },
    { group: ejGuidePinsGroup,      localMM: [0, 82, -97],                  camDelta: [3.2, 1.3, 2.6],   fov: 27, spec: 'SUJ2 Chrome · Ø12×60.7',
      en: 'Ejector Guide Pins (2×)',               ar: 'أعمدة توجيه صندوق الدفع Ø12 (×2)',          fr: 'Colonnes de guidage éjection Ø12 (×2)' },
    { group: ejGuideBushingsGroup,  localMM: [0, 82, -102],                 camDelta: [3.1, 1.3, 2.6],   fov: 26, spec: 'CuSn12 Bronze · Flanged Ø18',
      en: 'Bronze Ejector Guide Bushings (2×)',    ar: 'جلب توجيه الدفع البرونزية (×2)',            fr: 'Douilles bronze de guidage éjection (×2)' },
    { group: ejPinsOnlyGroup,       localMM: [26, 22, -40],                 camDelta: [3.6, 1.3, 2.7],   fov: 29, spec: 'SKD61 Nitrided · Ø4.2/Ø8 + Z-Pin',
      en: 'Ejector Pins & Sprue Puller Z-Pin',     ar: 'إبر الدفع ومسمار سحب مجرى الحقن',           fr: 'Éjecteurs & arrache-carotte Z' },
    { group: returnPinsGroup,       localMM: [46, 92, -48],                 camDelta: [3.6, 1.4, 2.6],   fov: 29, spec: 'SKD61 · Ø11/Ø16×110',
      en: 'Stepped Return Pins (4×)',              ar: 'إبر الإرجاع المدرّجة Ø11 (×4)',             fr: 'Tiges de rappel épaulées Ø11 (×4)' },
    { group: ejRetainerBoltsGroup,  localMM: [46, 48, -100],                camDelta: [3.1, 1.3, 2.5],   fov: 26, spec: 'SCM435 · M8×20 SHCS',
      en: 'Ejector Retainer M8×20 Screws (4×)',    ar: 'مسامير تثبيت لوح الدفع M8×20 (×4)',         fr: 'Vis plaque porte-éjecteurs M8×20 (×4)' },
    { group: ejRetainerGroup,       localMM: [34, 18, -103],                camDelta: [4.2, 1.5, 2.8],   fov: 31, spec: 'S50C · T-Slot Gibs + CBORE',
      en: 'Ejector Retainer Plate (EJECT-RET)',    ar: 'لوح تثبيت الإبر ومجرى الرافعة (EJECT-RET)', fr: 'Plaque porte-éjecteurs (EJECT-RET)' },
    { group: ejPlateGroup,          localMM: [34, 10, -118],                camDelta: [4.2, 1.5, -2.8],  fov: 31, spec: 'S50C · M20 KO Socket + M8',
      en: 'Ejector Backing Plate (EJECT-PLT)',     ar: 'لوح الدفع الخلفي (EJECT-PLT)',              fr: 'Plaque d’éjection (EJECT-PLT)' },
    { group: ejStopButtonsGroup,    localMM: [46, 68, -127.1],              camDelta: [3.2, 1.3, -2.5],  fov: 27, spec: 'Bronze + Urethane Bumper Discs',
      en: 'Stop Buttons & Urethane Bumpers (4×)',  ar: 'أزرار التوقف ومصدّات البولي يوريثان (×4)',  fr: 'Butées bronze & tampons uréthane (×4)' },
    // 43–45: Rear Clamping Plate, Washers & 118 mm Tie-Bolts
    { group: rearClampGroup,        localMM: [58, -16, -140],               camDelta: [4.6, 1.8, -3.4],  fov: 33, spec: 'S50C · KO Ø30 Bore · M12 Stamped',
      en: 'Rear Clamping Plate (CLAMP-B)',         ar: 'لوح التثبيت الخلفي (CLAMP-B)',              fr: 'Plaque de bridage arrière (CLAMP-B)' },
    { group: rearWashersGroup,      localMM: [REAR_BOLT_X, REAR_BOLT_Y, -141], camDelta: [3.4, 1.3, -2.7], fov: 27, spec: 'DIN 125 · Ø13/20×1.5 mm',
      en: 'Rear Tie-Bolt Flat Washers (4×)',       ar: 'حلقات الربط الخلفية المقسّاة Ø20 (×4)',     fr: 'Rondelles de tirants arrière Ø20 (×4)' },
    { group: rearBoltOnlyGroup,     localMM: [REAR_BOLT_X, REAR_BOLT_Y, -100], camDelta: [3.8, 1.5, -3.8], fov: 30, spec: 'SCM435 · M12×118 Helical',
      en: 'Rear M12×118 Tie-Bolts (4×)',           ar: 'مسامير الربط الخلفية M12×118 (×4)',         fr: 'Tirants arrière M12×118 (×4)' },
  ];

  const dofCanvas = document.createElement('canvas');
  dofCanvas.width = 320;
  dofCanvas.height = 180;
  const dofCtx = dofCanvas.getContext('2d');

  // Unified single-take continuous C1 Catmull-Rom spline: Overview -> Disassembly -> Exploded -> 35-Part Tour -> Reassembly -> Finale!
  interface PromoSplineKey {
    t: number;
    pos: [number, number, number];
    tgt: [number, number, number];
    fov: number;
    dof: number;
    ex: number;
  }
  // Populated immediately after `applyExplode` is declared below (avoids Temporal Dead Zone crash).
  let TOUR_WORLD_ANCHORS: THREE.Vector3[] = [];
  let PROMO_SPLINE_KEYS: PromoSplineKey[] = [];
  let REEL_SPLINE_KEYS: PromoSplineKey[] = [];
  let initTourSpline: () => void = () => {};

  // Non-uniform time-weighted Fritsch-Carlson monotone cubic Hermite interpolation:
  // ZERO overshoot, ZERO whips across uneven keyframe intervals, silky C1 velocity continuity!
  const hermiteAt = (
    t0: number, y0: number,
    t1: number, y1: number,
    t2: number, y2: number,
    t3: number, y3: number,
    t: number,
    hasPrev: boolean,
    hasNext: boolean
  ): number => {
    const h1 = Math.max(0.0001, t2 - t1);
    const d1 = (y2 - y1) / h1;
    let m1 = d1;
    let m2 = d1;
    if (hasPrev) {
      const h0 = Math.max(0.0001, t1 - t0);
      const d0 = (y1 - y0) / h0;
      if (d0 * d1 <= 0) m1 = 0;
      else {
        const w0 = 2 * h1 + h0;
        const w1 = h1 + 2 * h0;
        m1 = (w0 + w1) / (w0 / d0 + w1 / d1);
      }
    } else {
      m1 = d1 * 0.5;
    }
    if (hasNext) {
      const h2 = Math.max(0.0001, t3 - t2);
      const d2 = (y3 - y2) / h2;
      if (d1 * d2 <= 0) m2 = 0;
      else {
        const w1 = 2 * h2 + h1;
        const w2 = h2 + 2 * h1;
        m2 = (w1 + w2) / (w1 / d1 + w2 / d2);
      }
    } else {
      m2 = d1 * 0.5;
    }
    const u = THREE.MathUtils.clamp((t - t1) / h1, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * y1 + (u3 - 2 * u2 + u) * h1 * m1 + (-2 * u3 + 3 * u2) * y2 + (u3 - u2) * h1 * m2;
  };
  const catmullScalar = (p0: number, p1: number, p2: number, p3: number, u: number) => {
    const u2 = u * u;
    const u3 = u2 * u;
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  };
  const catmullPairs = (keys: [number, number][], sec: number): number => {
    const n = keys.length;
    if (sec <= keys[0][0]) return keys[0][1];
    if (sec >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (i < n - 2 && sec > keys[i + 1][0]) i++;
    const p0 = keys[Math.max(0, i - 1)];
    const p1 = keys[i];
    const p2 = keys[i + 1];
    const p3 = keys[Math.min(n - 1, i + 2)];
    return hermiteAt(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], sec, i > 0, i + 2 < n);
  };
  const evalSplineKeys = (keys: PromoSplineKey[], sec: number): PromoSplineKey => {
    if (keys.length === 0) initTourSpline();
    const arr = keys.length > 0 ? keys : PROMO_SPLINE_KEYS;
    const n = arr.length;
    const t = THREE.MathUtils.clamp(sec, arr[0].t, arr[n - 1].t);
    let i = 0;
    while (i < n - 2 && t > arr[i + 1].t) i++;
    const k0 = arr[Math.max(0, i - 1)];
    const k1 = arr[i];
    const k2 = arr[i + 1];
    const k3 = arr[Math.min(n - 1, i + 2)];
    const hasPrev = i > 0;
    const hasNext = i + 2 < n;
    const u = THREE.MathUtils.clamp((t - k1.t) / Math.max(0.001, k2.t - k1.t), 0, 1);
    const evalAxis = (v0: number, v1: number, v2: number, v3: number) =>
      hermiteAt(k0.t, v0, k1.t, v1, k2.t, v2, k3.t, v3, t, hasPrev, hasNext);
    return {
      t,
      pos: [
        evalAxis(k0.pos[0], k1.pos[0], k2.pos[0], k3.pos[0]),
        evalAxis(k0.pos[1], k1.pos[1], k2.pos[1], k3.pos[1]),
        evalAxis(k0.pos[2], k1.pos[2], k2.pos[2], k3.pos[2]),
      ],
      tgt: [
        evalAxis(k0.tgt[0], k1.tgt[0], k2.tgt[0], k3.tgt[0]),
        evalAxis(k0.tgt[1], k1.tgt[1], k2.tgt[1], k3.tgt[1]),
        evalAxis(k0.tgt[2], k1.tgt[2], k2.tgt[2], k3.tgt[2]),
      ],
      fov: THREE.MathUtils.clamp(evalAxis(k0.fov, k1.fov, k2.fov, k3.fov), 20, 48),
      dof: THREE.MathUtils.clamp(evalAxis(k0.dof, k1.dof, k2.dof, k3.dof), 0.0, 0.40),
      ex: THREE.MathUtils.clamp(THREE.MathUtils.lerp(k1.ex, k2.ex, u), 0, 1),
    };
  };
  const evalActiveSpline = (sec: number): PromoSplineKey => {
    if (PROMO_SPLINE_KEYS.length === 0 || REEL_SPLINE_KEYS.length === 0) initTourSpline();
    return evalSplineKeys(videoMode === 'reel' ? REEL_SPLINE_KEYS : PROMO_SPLINE_KEYS, sec);
  };

  const CASE_ROT_Y_KEYS: [number, number][] = [
    [58.4, 0.0],
    [59.7, 0.22],
    [61.1, 0.68],
    [62.5, -0.52],
    [64.2, -0.06],
    [66.0, 0.38],
  ];
  const CASE_ROT_X_KEYS: [number, number][] = [
    [58.4, 0.0],
    [60.0, -0.09],
    [61.6, -0.11],
    [63.2, -0.04],
    [66.0, 0.0],
  ];
  const FLARE_ALPHA_KEYS: [number, number][] = [
    [0.0,  0.14],
    [3.8,  0.03],
    [5.0,  0.00],
    [58.8, 0.00],
    [60.5, 0.09],
    [63.0, 0.12],
    [66.0, 0.18],
  ];

  const _projV = new THREE.Vector3();
  const findActiveTourPart = (timeSec: number): { index: number; part: TourPartDef; alpha: number } | null => {
    const rel = timeSec - TOUR_START_SEC;
    const total = TOUR_PARTS.length * TOUR_STEP_SEC;
    if (rel < 0 || rel >= total) return null;
    const index = Math.floor(rel / TOUR_STEP_SEC);
    const localU = (rel - index * TOUR_STEP_SEC) / TOUR_STEP_SEC; // 0..1 inside this part's 2.0 s window
    const fadeIn = THREE.MathUtils.clamp(localU / 0.18, 0, 1);
    const fadeOut = THREE.MathUtils.clamp((1 - localU) / 0.18, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);
    if (alpha <= 0.01) return null;
    return { index, part: TOUR_PARTS[index], alpha };
  };

  /** Ultra-clean single engineering pointer line + technical name (ZERO boxes, borders, or clutter!) */
  const drawTourPointerLabel = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    index: number,
    part: TourPartDef,
    alpha: number,
    mode: LabelLang
  ) => {
    if (mode === 'off' || alpha <= 0.01) return;
    _projV.set(part.localMM[0] * MM, part.localMM[1] * MM, part.localMM[2] * MM);
    part.group.localToWorld(_projV);
    _projV.project(camera);
    if (_projV.z < -1 || _projV.z > 1) return;

    const isPortrait = H > W;
    const scale = isPortrait ? Math.min(W / 720, H / 1280) : Math.min(W / 1280, H / 720);
    const px = (_projV.x * 0.5 + 0.5) * W;
    const py = (-_projV.y * 0.5 + 0.5) * H;
    const isAr = mode === 'ar';
    const fontFam = isAr ? '"Cairo", "Plus Jakarta Sans", sans-serif' : '"Plus Jakarta Sans", sans-serif';
    const title = isAr ? part.ar : mode === 'fr' ? part.fr : part.en;
    const countText = `${String(index + 1).padStart(2, '0')} / ${TOUR_PARTS.length}`;
    const subText = `${countText}  ·  ${part.spec}`;

    // Automatically place pointer shelf on the spacious side of the frame
    const goRight = px < W * 0.50;
    const dirX = goRight ? 1 : -1;
    const diagX = 56 * scale * dirX;
    const diagY = (py > H * 0.52 ? -48 : -32) * scale;
    const kneeX = THREE.MathUtils.clamp(px + diagX, 42 * scale, W - 42 * scale);
    const kneeY = THREE.MathUtils.clamp(py + diagY, 64 * scale, H - 72 * scale);
    const shelfLen = Math.max(120 * scale, Math.min(240 * scale, W * 0.22));
    const endX = THREE.MathUtils.clamp(kneeX + shelfLen * dirX, 34 * scale, W - 34 * scale);

    ctx.save();
    ctx.globalAlpha = alpha;
    const titlePx = Math.max(15, Math.round(21 * scale));
    const subPx = Math.max(10, Math.round(12 * scale));
    const lineW = Math.max(1.2, 1.5 * scale);

    // Subtle dark glow behind text/line for effortless contrast on both bright chrome & dark background
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = Math.round(8 * scale);

    // 1. Target anchor dot + concentric precision ring
    ctx.fillStyle = '#e5c690';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3.2, 4.2 * scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(229, 198, 144, 0.72)';
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.beginPath();
    ctx.arc(px, py, Math.max(7, 9 * scale), 0, Math.PI * 2);
    ctx.stroke();

    // 2. Thin elegant diagonal leader + horizontal shelf line
    ctx.strokeStyle = 'rgba(229, 198, 144, 0.92)';
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(endX, kneeY);
    ctx.stroke();

    // 3. Technical name above shelf + sequential index & material spec below shelf (zero box!)
    const textAlign: CanvasTextAlign = goRight ? 'left' : 'right';
    const textX = goRight ? kneeX + 6 * scale : kneeX - 6 * scale;
    const maxW = Math.max(160 * scale, Math.min(440 * scale, Math.abs(goRight ? W - 28 * scale - textX : textX - 28 * scale)));

    ctx.textAlign = textAlign;
    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 ${titlePx}px ${fontFam}`;
    ctx.fillText(title, textX, kneeY - 7 * scale, maxW);

    ctx.textBaseline = 'top';
    ctx.direction = 'ltr';
    ctx.fillStyle = 'rgba(229, 198, 144, 0.92)';
    ctx.font = `500 ${subPx}px "JetBrains Mono", monospace`;
    ctx.fillText(subText, textX, kneeY + 7 * scale, maxW);

    ctx.restore();
  };


  let currentPromoState = {
    chapterIndex: '01',
    chapterTitle: '',
    chapterNarration: '',
    injectionStatus: '',
    processMode: 'none' as 'none' | 'injection' | 'ejection',
    processTempC: 0,
    processPressMPa: 0,
    processStrokeMM: 0,
    processPct: 0,
    processSub: '',
    processAlpha: 0,
    lensTag: '35mm',
    kicker: '',
    title: '',
    sub: '',
    titleAlpha: 0,
    dofStrength: 0.0,
    flareColor: 'cyan' as 'cyan' | 'amber',
    flareAlpha: 0.0,
    warmTint: 0,
    coolTint: 0,
    endAlpha: 0,
  };

  // Physically realistic 3-step crane hook unloading: seat -> slight slack + slide -Z clear of eye-bolt -> hoist +Y
  const applyCraneUnhookMotion = (u: number, dropEnd: number, unhookStart: number, unhookEnd: number, liftStart: number) => {
    const drop = stageEase(u, 0.0, dropEnd);
    const slack = stageEase(u, dropEnd, unhookStart) * (1 - stageEase(u, liftStart, Math.min(1, liftStart + 0.14)));
    const unhookZ = stageEase(u, unhookStart, unhookEnd);
    const liftHook = stageEase(u, liftStart, 1.0);
    moldRoot.position.y = (1 - drop) * 2.1;
    craneHookGroup.position.set(0, (1 - drop) * 2.1 - slack * 0.06 + liftHook * 2.4, -unhookZ * 0.44);
  };

  const applyPromoFrame = (t: number) => {
    const isReel = videoMode === 'reel';
    const activeDur = getActiveDuration();
    const s = THREE.MathUtils.clamp(t, 0, activeDur);
    const ch = getActiveChapterAt(s);
    const textLang: 'ar' | 'en' | 'fr' = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    cineTopTime.textContent = `${fmt(s)} / ${fmt(activeDur)}`;
    cineScrubFill.style.width = `${(s / activeDur) * 100}%`;
    chapterBtns.forEach((b, id) => b.classList.toggle('active', id === ch.id));

    const inHero      = isReel ? (s < 3.0)               : (s < 4.5);
    const inWorkbench = isReel ? (s >= 3.0 && s < 5.0)   : (s >= 4.5 && s < 11.5);
    const inClosing   = isReel ? (s >= 5.0 && s < 7.0)   : (s >= 11.5 && s < 17.5);
    const inPressLoad = isReel ? (s >= 25.0 && s < 28.5) : (s >= 120.5 && s < 127.5);
    const inInjection = isReel ? (s >= 28.5 && s < 36.5) : (s >= 127.5 && s < 141.5);
    const inEjection  = isReel ? (s >= 36.5 && s < 40.5) : (s >= 141.5 && s < 149.5);
    const inQc        = isReel ? (s >= 40.5 && s < 43.2) : (s >= 149.5 && s < 156.5);
    const inSignature = isReel ? (s >= 43.2)             : (s >= 156.5);

    resetTransforms(!inInjection, !inEjection);
    pressGroup.visible = inPressLoad || inInjection || inEjection || inQc || inSignature;
    moldedCaseGroup.visible = !(inHero || inWorkbench || inClosing || inPressLoad);

    const sp = evalActiveSpline(s);
    const isVertical = camera.aspect < 0.72;
    // Reel spline is authored natively for 9:16 vertical phone framing (aspectPull = 1.0).
    const aspectPull = isReel ? 1.0 : (isVertical ? 1.56 : camera.aspect < 0.85 ? 1.48 : camera.aspect < 1.35 ? 1.18 : 1.0);
    camera.fov = Math.min(48, sp.fov + (!isReel && isVertical ? 3.5 : 0));
    camera.updateProjectionMatrix();
    camera.position.set(
      sp.tgt[0] + (sp.pos[0] - sp.tgt[0]) * aspectPull,
      sp.pos[1],
      sp.tgt[2] + (sp.pos[2] - sp.tgt[2]) * aspectPull
    );
    controls.target.set(sp.tgt[0], sp.tgt[1], sp.tgt[2]);
    camera.lookAt(controls.target);

    cineLensHud.textContent = `${ch.index} · ${ch.title[textLang]}`;

    let processMode: 'none' | 'injection' | 'ejection' = 'none';
    let injectionStatus = '';
    let processSub = '';
    let processTempC = 0;
    let processPressMPa = 0;
    let processStrokeMM = 0;
    let processPct = 0;
    let processAlpha = 0;
    let warmTint = 0;
    let coolTint = 0;
    let flareColor: 'cyan' | 'amber' = 'amber';
    let flareAlpha = 0;

    if (inHero) {
      const heroDur = isReel ? 3.0 : 4.5;
      flareColor = 'amber';
      flareAlpha = THREE.MathUtils.lerp(0.16, 0.04, s / heroDur);
    } else if (inWorkbench) {
      const t0 = isReel ? 3.0 : 4.5;
      const dur = isReel ? 2.0 : 7.0;
      const u = THREE.MathUtils.clamp((s - t0) / dur, 0, 1);
      // Unlatch straps -> pull B-side straight off pillars -> OPEN LIKE A BOOK: rotate A-side 180° so BOTH empreintes face +Z camera!
      const unlatch = stageEase(u, 0.0, 0.14);
      safetyStrapGroup.visible = unlatch < 0.99;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * unlatch * 44 * MM;
      });
      topLatchGroup.visible = unlatch < 0.99;
      topLatchArmPivot.rotation.x = unlatch * 0.95; // Positive Rx swings -Z latch bar UPWARD cleanly off catch pin!
      const openZ = stageEase(u, 0.08, 0.28);
      const bookOpen = stageEase(u, 0.22, 0.50);
      aSideMaster.position.set(bookOpen * 3.4, 0, -bookOpen * 0.2);
      aSideMaster.rotation.y = bookOpen * Math.PI; // Rotates CAV-A female cavity straight toward the camera!
      bSideMaster.position.set(
        -bookOpen * 3.4,
        0,
        -openZ * 145 * MM - bookOpen * (0.2 - 145 * MM)
      );
      const slideU = THREE.MathUtils.clamp((u - 0.50) / 0.50, 0, 1);
      const slideWave = Math.sin(slideU * Math.PI);
      // Actuate all 3 cam sliders strictly radially along their guide gib rails (flush inside CAV-A at Z=0!)
      sliderTopGroup.position.set(0, slideWave * 6.5 * MM, 0);
      sliderRightGroup.position.set(slideWave * 7.5 * MM, 0, 0);
      sliderLeftGroup.position.set(-slideWave * 7.5 * MM, 0, 0);
      processMode = 'ejection';
      processStrokeMM = slideWave * 7.5;
      processPct = u;
      processAlpha = Math.min(stageEase(s, t0, t0 + 0.4), 1 - stageEase(s, t0 + dur - 0.4, t0 + dur));
      injectionStatus = textLang === 'ar' ? 'فحص نصفي القالب (les deux empreintes)' : textLang === 'fr' ? 'Inspection des deux empreintes' : 'Dual Cavity & Core Inspection';
      processSub = textLang === 'ar' ? 'تدوير النصف الأمامي 180° لعرض التجويف الأنثوي والقلب الذكري معاً' : textLang === 'fr' ? 'Rotation 180° côté A exposant empreinte et noyau' : 'A-side rotated 180° exposing cavity & core side-by-side';
    } else if (inClosing) {
      const t0 = isReel ? 5.0 : 11.5;
      const dur = isReel ? 2.0 : 6.0;
      const u = THREE.MathUtils.clamp((s - t0) / dur, 0, 1);
      // Smoothly fold A-side back from 180° -> 0° and align B-side squarely behind the 4 chrome guide pillars before closing!
      const foldBack = stageEase(u, 0.0, 0.50);
      const closeZ = stageEase(u, 0.46, 0.92);
      aSideMaster.position.set((1 - foldBack) * 3.4, 0, -(1 - foldBack) * 0.2);
      aSideMaster.rotation.y = (1 - foldBack) * Math.PI;
      bSideMaster.position.set(-(1 - foldBack) * 3.4, 0, -(1 - closeZ) * 145 * MM - (1 - foldBack) * (0.2 - 145 * MM));
      const lockStrap = stageEase(u, 0.88, 1.0);
      safetyStrapGroup.visible = lockStrap > 0.01;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * (1 - lockStrap) * 28 * MM;
      });
      topLatchGroup.visible = lockStrap > 0.01;
      topLatchArmPivot.rotation.x = (1 - lockStrap) * 0.9;
      processMode = 'ejection';
      processStrokeMM = (1 - closeZ) * 145;
      processPct = u;
      processAlpha = Math.min(stageEase(s, t0, t0 + 0.4), 1 - stageEase(s, t0 + dur - 0.4, t0 + dur));
      injectionStatus = textLang === 'ar' ? 'إغلاق القالب على أعمدة التوجيه' : textLang === 'fr' ? 'Fermeture sur colonnes' : 'Closing onto Guide Pillars';
      processSub = textLang === 'ar' ? 'محاذاة صفرية دقيقة عبر الأعمدة الكرومية الأربعة' : textLang === 'fr' ? 'Alignement précis sur 4 colonnes SUJ2' : 'Zero-gap alignment along 4 hard-chrome SUJ2 pillars';
    } else if (inPressLoad) {
      const t0 = isReel ? 25.0 : 120.5;
      const dur = isReel ? 3.5 : 7.0;
      const u = THREE.MathUtils.clamp((s - t0) / dur, 0, 1);
      // 100% Collision-Free Overhead Crane Load:
      // 1) Hook meets eye-bolt at Y=0 -> 2) Hoist mold straight UP to Y=+7.0 (bottom +4.3 > fixedPlaten top +3.8!)
      // 3) Press glides horizontally underneath (-X) with movingPlaten retracted OPEN ->
      // 4) Lower mold straight DOWN between open platens & upper tie-bars (X=±2.64 inside ±3.42 gap!) ->
      // 5) Close movingPlaten flush -> lock 8 blue clamps -> unhook & hoist cable clear!
      const hookMeet = stageEase(u, 0.0, 0.12);
      const hoist = stageEase(u, 0.10, 0.28);
      const pressSlide = stageEase(u, 0.24, 0.46);
      const lower = stageEase(u, 0.46, 0.68);
      const platenClose = stageEase(u, 0.68, 0.80);
      const slack = stageEase(u, 0.72, 0.80) * (1 - stageEase(u, 0.88, 0.96));
      const unhookZ = stageEase(u, 0.76, 0.88);
      const liftHook = stageEase(u, 0.86, 1.0);
      const moldY = hoist * (1 - lower) * 7.0; // Bottom of mold = +4.30 m > fixedPlaten top (+3.80 m) -> ZERO collision!
      const pressOffX = -(1 - pressSlide) * 18.0;
      const openBay = (1 - platenClose) * 1.6;
      moldRoot.position.y = moldY;
      pressGroup.position.set(pressOffX, 0, 0);
      movingPlaten.position.z = -3.514 - openBay;
      koRodGroup.position.z = -openBay; // Keep KO rod retracted clear inside movingPlaten while lowering mold!
      // Keep craneHookGroup strictly vertical over eye-bolt (world X = 0) while press slides beneath!
      craneHookGroup.position.set(
        -pressOffX,
        (1 - hookMeet) * 2.6 + moldY - slack * 0.06 + liftHook * 2.4,
        -unhookZ * 0.44
      );
      const clamp = stageEase(u, 0.74, 0.94);
      blueClamps.forEach((cg, idx) => {
        const spC = clampSpecs[idx];
        cg.position.set(spC.x + spC.side * (1 - clamp) * 0.95, spC.y, spC.sideZ === -1 ? spC.z - openBay : spC.z);
      });
      processMode = 'ejection';
      processStrokeMM = clamp * 100;
      processPct = u;
      processAlpha = Math.min(stageEase(s, t0, t0 + 0.4), 1 - stageEase(s, t0 + dur - 0.4, t0 + dur));
      injectionStatus = textLang === 'ar' ? 'التركيب في المكبس وقفل المشابك' : textLang === 'fr' ? 'Chargement & bridage presse' : 'Crane Loading & Hydraulic Clamping';
      processSub = textLang === 'ar' ? 'رفع القالب أعلى من المكبس ثم الإنزال النظيف بين اللوحين المفتوحين' : textLang === 'fr' ? 'Levage au-dessus de la presse puis descente entre plateaux ouverts' : 'Clear hoist above tie-bars, drop between open platens & lock';
    } else if (inInjection) {
      const t0 = isReel ? 28.5 : 127.5;
      const dur = isReel ? 8.0 : 14.0;
      const injU = THREE.MathUtils.clamp((s - t0) / dur, 0, 1);
      safetyStrapGroup.visible = false; // Transport safety straps are removed once clamped inside the press!
      craneHookGroup.position.set(0, 2.4, -0.44);
      const injInfo = applyInjectionPhase(injU, true, s);
      processMode = 'injection';
      processTempC = injInfo.tempC;
      processPressMPa = injInfo.pressMPa;
      processPct = injU;
      processAlpha = Math.min(stageEase(s, t0, t0 + 0.5), 1 - stageEase(s, t0 + dur - 0.5, t0 + dur));

      const hotWeight = stageEase(injU, 0.12, 0.45) * (1 - stageEase(injU, 0.70, 0.92));
      const coolWeight = stageEase(injU, 0.68, 0.86) * (1 - stageEase(injU, 0.92, 1.0));
      warmTint = hotWeight * 0.14;
      coolTint = coolWeight * 0.16;
      flareColor = hotWeight >= coolWeight ? 'amber' : 'cyan';
      flareAlpha = Math.max(hotWeight, coolWeight) * 0.18;

      if (injU < 0.13) {
        injectionStatus = textLang === 'ar' ? 'تثبيت فوهة الحقن الساخنة' : textLang === 'fr' ? 'Accostage de la buse chauffée' : 'Heated Nozzle Seating';
        processSub = textLang === 'ar' ? 'تحوّل المكبس والقالب إلى عرض X-Ray شفاف' : textLang === 'fr' ? 'Presse et moule en coupe X-Ray transparente' : 'Press & mold fading into X-ray cutaway view';
      } else if (injU < 0.46) {
        injectionStatus = textLang === 'ar' ? 'حقن البلاستيك المنصهر' : textLang === 'fr' ? 'Injection du polymère fondu' : 'Molten Polymer Injection';
        processSub = textLang === 'ar' ? 'الجلبة ← المجرى الرأسي ← المجرى الجانبي ← البوابة' : textLang === 'fr' ? 'Carotte → Canal vertical → Canal L → Seuil' : 'Sprue → Stem → L-Runner → Fan Gate';
      } else if (injU < 0.74) {
        injectionStatus = textLang === 'ar' ? 'ملء التجويف تدريجيًا (1.8 ملم)' : textLang === 'fr' ? 'Remplissage de l’empreinte (1,8 mm)' : 'Progressive Cavity Fill (1.8 mm)';
        processSub = textLang === 'ar' ? 'تدفق البولي كربونات حول فتحة الكاميرا والجدران' : textLang === 'fr' ? 'Écoulement PC/TPU autour du module caméra' : 'PC/TPU melt wrapping camera island & walls';
      } else {
        injectionStatus = textLang === 'ar' ? 'التبريد والتصلّب البصري' : textLang === 'fr' ? 'Refroidissement & solidification' : 'Cooling & Optical Solidification';
        processSub = textLang === 'ar' ? 'استخراج الحرارة عبر قنوات المياه واستعادة الفولاذ' : textLang === 'fr' ? 'Extraction thermique et retour à l’acier' : 'Water-channel heat extraction & steel restore';
      }
    } else if (inEjection) {
      const t0 = isReel ? 36.5 : 141.5;
      const dur = isReel ? 4.0 : 8.0;
      const ejU = THREE.MathUtils.clamp((s - t0) / dur, 0, 1);
      craneHookGroup.position.set(0, 2.4, -0.44);
      const op = stageEase(ejU, 0.0, 0.44);
      const ej = stageEase(ejU, 0.46, 0.86);
      const openDist = op * 145 * MM;
      bSideMaster.position.z = -openDist;
      safetyStrapGroup.visible = false; // Transport safety straps stay removed during press cycling
      topLatchArmPivot.rotation.x = op * 0.95; // Positive Rx swings -Z brass latch bar UPWARD cleanly off catch pin!
      movingPlaten.position.z = -3.514 - openDist;
      blueClamps.forEach((cg, idx) => {
        const spC = clampSpecs[idx];
        cg.position.set(spC.x, spC.y, spC.sideZ === -1 ? spC.z - openDist : spC.z);
      });
      // Retract all 3 cam sliders strictly radially along their guide gib rails (flush inside CAV-A at Z=0!)
      sliderTopGroup.position.set(0, op * 6.5 * MM, 0);
      sliderRightGroup.position.set(op * 7.5 * MM, 0, 0);
      sliderLeftGroup.position.set(-op * 7.5 * MM, 0, 0);
      const ejMM = ej * 22.0;
      ejectorBoxGroup.position.z = ejMM * MM;
      setLifterStroke(ejMM); // 8° diagonal undercut release!
      setPromoCutawayProgress(0); // Keep mold, press & phone case 100% solid & intact while opening!
      koRodGroup.position.z = -openDist + ej * 28.0 * MM; // KO rod visibly drives through CLAMP-B into EJECT-PLT!
      const springLen = SPRING_FREE_LEN - ejMM;
      const springCenterZ = ((-95.6 + ejMM) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });
      moldedCaseGroup.position.z = -openDist + ej * 52 * MM;

      processMode = 'ejection';
      processStrokeMM = ejMM;
      processPct = ejU;
      processAlpha = Math.min(stageEase(s, t0, t0 + 0.4), 1 - stageEase(s, t0 + dur - 0.4, t0 + dur));
      if (ejU < 0.46) {
        injectionStatus = textLang === 'ar' ? 'فتح المكبس وسحب المنزلقات' : textLang === 'fr' ? 'Ouverture presse & retrait tiroirs' : 'Press Opening & Slider Retraction';
        processSub = textLang === 'ar' ? 'مسامير الكام المائلة بزاوية 20° تسحب المنزلقات الثلاثة' : textLang === 'fr' ? 'Doigts inclinés à 20° libérant les 3 tiroirs' : 'Moving platen & 20° horn pins withdraw 3 sliders';
      } else {
        injectionStatus = textLang === 'ar' ? 'شوط الدفع الحقيقي لتحرير الغلاف' : textLang === 'fr' ? 'Course d’éjection de la coque' : '22.0 mm Ejection Stroke';
        processSub = textLang === 'ar' ? 'انضغاط النوابض الحلزونية الأربعة وتحرير الغلاف الشفاف' : textLang === 'fr' ? 'Compression des 4 ressorts et libération de la coque' : '4 helical return springs compress to release case';
      }
    } else if (inQc || inSignature) {
      const t0 = isReel ? 40.5 : 149.5;
      const dur = isReel ? 4.5 : 10.5;
      const qcU = THREE.MathUtils.clamp((s - t0) / dur, 0, 1);
      // Collision-free side extraction: mold & press remain 100% stationary in their exact ejU=1.0 open state
      // while the finished case glides straight out along +X through the wide-open daylight window (Y=0, Z=-93 mm),
      // clearing the retracted sliders, guide pillars, tie-bars (Y=±2.72) & platen outer edge (X=+4.4) before rotating!
      const openDist = 145 * MM;
      const extractEnd = isReel ? 0.34 : 0.26;
      const extractX = stageEase(qcU, 0.0, extractEnd);
      const rotBlend = stageEase(qcU, isReel ? 0.36 : 0.28, isReel ? 0.54 : 0.44);
      const exitX = extractX * 8.2;
      const exitZ = -openDist + 52 * MM;

      setMoldHalvesVisible(true);
      pressGroup.visible = true;
      moldRoot.position.set(0, 0, 0);
      pressGroup.position.set(0, 0, 0);
      craneHookGroup.position.set(0, 2.4, -0.44);
      bSideMaster.position.z = -openDist;
      movingPlaten.position.z = -3.514 - openDist;
      safetyStrapGroup.visible = false;
      topLatchArmPivot.rotation.x = 0.95;
      blueClamps.forEach((cg, idx) => {
        const spC = clampSpecs[idx];
        cg.position.set(spC.x, spC.y, spC.sideZ === -1 ? spC.z - openDist : spC.z);
      });
      sliderTopGroup.position.set(0, 6.5 * MM, 0);
      sliderRightGroup.position.set(7.5 * MM, 0, 0);
      sliderLeftGroup.position.set(-7.5 * MM, 0, 0);
      ejectorBoxGroup.position.z = 22.0 * MM;
      setLifterStroke(22.0);
      koRodGroup.position.z = -openDist + 28.0 * MM;
      const springLen = SPRING_FREE_LEN - 22.0;
      const springCenterZ = ((-95.6 + 22.0) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });

      moldedCaseGroup.visible = true;
      moldedCaseGroup.position.set(exitX, 0, exitZ);
      moldedCaseGroup.rotation.y = Math.sin(qcU * Math.PI * 2) * (isReel ? 0.92 : 0.72) * rotBlend;
      moldedCaseGroup.rotation.x = Math.sin(qcU * Math.PI) * -0.14 * rotBlend;
      flareColor = 'amber';
      flareAlpha = 0.14 * rotBlend;
      if (inQc) {
        processMode = 'ejection';
        processStrokeMM = 1.8;
        processPct = qcU;
        processAlpha = Math.min(stageEase(s, t0, t0 + 0.4), 1 - stageEase(s, t0 + (isReel ? 2.7 : 7.0) - 0.4, t0 + (isReel ? 2.7 : 7.0)));
        injectionStatus = textLang === 'ar'
          ? (qcU < extractEnd ? 'إخراج الغلاف جانبياً بأمان' : 'فحص الجودة البصري للغلاف الشفاف')
          : textLang === 'fr'
            ? (qcU < extractEnd ? 'Extraction latérale propre de la coque' : 'Contrôle qualité optique final')
            : (qcU < extractEnd ? 'Clean Lateral Case Extraction' : 'Optical QC Macro Inspection');
        processSub = textLang === 'ar'
          ? 'خروج الغلاف جانبياً من الممر المفتوح دون ملامسة القالب أو المكبس'
          : textLang === 'fr'
            ? 'Sortie latérale dégagée entre les plateaux ouverts sans collision'
            : 'Straight side exit through open platen daylight — zero collision';
      }
    } else {
      let exVal = 0;
      if (isReel) {
        if (s >= 7.0 && s < 16.0) {
          exVal = stageEase(s, 7.0, 16.0);
        } else if (s >= 16.0 && s < 19.0) {
          exVal = 1.0;
        } else if (s >= 19.0 && s < 25.0) {
          exVal = 1.0 - stageEase(s, 19.0, 25.0);
        }
      } else {
        if (s >= 17.5 && s < 37.5) {
          exVal = stageEase(s, 17.5, 37.5);
        } else if (s >= 37.5 && s < 111.5) {
          exVal = 1.0;
        } else if (s >= 111.5 && s < 120.5) {
          exVal = 1.0 - stageEase(s, 111.5, 120.5);
        }
      }
      applyExplode(exVal);
    }

    const endAlpha = isReel
      ? (s >= 43.2 ? stageEase(s, 43.2, 44.1) : 0)
      : (s >= 156.8 ? stageEase(s, 156.8, 158.2) : 0);

    currentPromoState = {
      chapterIndex: ch.index,
      chapterTitle: ch.title[textLang],
      chapterNarration: ch.narration[textLang],
      injectionStatus,
      processMode,
      processTempC,
      processPressMPa,
      processStrokeMM,
      processPct,
      processSub,
      processAlpha,
      lensTag: '',
      kicker: '',
      title: '',
      sub: '',
      titleAlpha: 0,
      dofStrength: sp.dof,
      flareColor,
      flareAlpha,
      warmTint,
      coolTint,
      endAlpha,
    };
  };

  const wrapCanvasLines = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] => {
    const words = text.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 2);
  };

  // Master Documentary Compositor: Razor-Sharp WebGL + Clear Chapter Headers + Readable Subtitles + Live X-Ray Readout + Detailed Callouts
  const drawCinemaComposite = (ctx: CanvasRenderingContext2D, W: number, H: number, timeSec: number, mode: LabelLang) => {
    const isPortrait = H > W;
    const scale = isPortrait ? Math.min(W / 720, H / 1280) : Math.min(W / 1280, H / 720);

    ctx.fillStyle = '#070d16';
    ctx.fillRect(0, 0, W, H);

    // 1. Razor-sharp 3D WebGL frame (center-cover fit)
    const src = renderer.domElement;
    let dw = W, dh = H, dx = 0, dy = 0;
    if (src.width > 0 && src.height > 0) {
      const sa = src.width / src.height;
      const da = W / H;
      if (sa > da) { dw = H * sa; dx = (W - dw) * 0.5; }
      else { dh = W / sa; dy = (H - dh) * 0.5; }
      ctx.drawImage(src, dx, dy, dw, dh);
    }

    // 2. Very gentle Depth-of-Field ONLY at the very end signature card (never blurs engineering views!)
    if (dofCtx && currentPromoState.dofStrength > 0.02 && src.width > 0 && src.height > 0) {
      const bw = Math.max(160, Math.round(W * 0.25));
      const bh = Math.max(90, Math.round(H * 0.25));
      if (dofCanvas.width !== bw || dofCanvas.height !== bh) {
        dofCanvas.width = bw;
        dofCanvas.height = bh;
      }
      dofCtx.clearRect(0, 0, bw, bh);
      dofCtx.save();
      dofCtx.filter = 'blur(2.5px)';
      dofCtx.drawImage(src, (dx / W) * bw, (dy / H) * bh, (dw / W) * bw, (dh / H) * bh);
      dofCtx.filter = 'none';
      dofCtx.globalCompositeOperation = 'destination-out';
      const mask = dofCtx.createRadialGradient(bw * 0.5, bh * 0.5, Math.min(bw, bh) * 0.25, bw * 0.5, bh * 0.5, Math.max(bw, bh) * 0.65);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      dofCtx.fillStyle = mask;
      dofCtx.fillRect(0, 0, bw, bh);
      dofCtx.restore();
      ctx.save();
      ctx.globalAlpha = THREE.MathUtils.clamp(currentPromoState.dofStrength * 1.4, 0, 0.35);
      ctx.drawImage(dofCanvas, 0, 0, W, H);
      ctx.restore();
    }

    // 3. Cinema lens color grading: warm amber during molten injection, cool cyan during rapid cooling, subtle anamorphic flare & vignette
    if (currentPromoState.warmTint > 0.005) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 128, 36, ${currentPromoState.warmTint.toFixed(3)})`;
      ctx.globalCompositeOperation = 'screen';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (currentPromoState.coolTint > 0.005) {
      ctx.save();
      ctx.fillStyle = `rgba(40, 195, 255, ${currentPromoState.coolTint.toFixed(3)})`;
      ctx.globalCompositeOperation = 'screen';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (currentPromoState.flareAlpha > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const fg = ctx.createRadialGradient(W * 0.52, H * 0.44, 0, W * 0.52, H * 0.44, Math.max(W, H) * 0.58);
      if (currentPromoState.flareColor === 'cyan') {
        fg.addColorStop(0, `rgba(92, 224, 255, ${(currentPromoState.flareAlpha * 0.9).toFixed(3)})`);
        fg.addColorStop(0.35, `rgba(38, 150, 215, ${(currentPromoState.flareAlpha * 0.35).toFixed(3)})`);
      } else {
        fg.addColorStop(0, `rgba(255, 200, 120, ${(currentPromoState.flareAlpha * 0.85).toFixed(3)})`);
        fg.addColorStop(0.35, `rgba(229, 146, 72, ${(currentPromoState.flareAlpha * 0.28).toFixed(3)})`);
      }
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.38, W * 0.5, H * 0.5, Math.max(W, H) * 0.80);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,5,10,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // 4. Single clean engineering pointer label during the YouTube 35-component tour (41.5s -> 111.5s)
    if (videoMode === 'youtube' && mode !== 'off') {
      const activeTour = findActiveTourPart(timeSec);
      if (activeTour) {
        drawTourPointerLabel(ctx, W, H, activeTour.index, activeTour.part, activeTour.alpha, mode);
      }
    }

    // 5. Clean closing signature card after complete manufacturing documentary (156.8s -> 160.0s)
    if (currentPromoState.endAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = currentPromoState.endAlpha;
      const endGrad = ctx.createLinearGradient(0, H * 0.55, 0, H);
      endGrad.addColorStop(0, 'rgba(3, 6, 12, 0)');
      endGrad.addColorStop(1, 'rgba(3, 6, 12, 0.86)');
      ctx.fillStyle = endGrad;
      ctx.fillRect(0, H * 0.55, W, H * 0.45);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = 'ltr';
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = Math.round(16 * scale);
      ctx.fillStyle = '#fde68a';
      ctx.font = `400 ${Math.max(38, Math.round(68 * scale))}px "Great Vibes", cursive`;
      ctx.fillText('Abdelkader Bahri', W * 0.5, H * 0.805);
      ctx.fillStyle = 'rgba(226,232,240,0.9)';
      ctx.font = `500 ${Math.max(11, Math.round(13 * scale))}px "JetBrains Mono", monospace`;
      ctx.fillText('MADE IN TUNISIA', W * 0.5, H * 0.88);
      ctx.restore();
    }
  };

  const updatePreviewViewportSize = () => {
    const dims = getMoldExportDims('1080p', exportAspect);
    const s = Math.min(1, 1280 / Math.max(dims.width, dims.height));
    const pw = Math.round(dims.width * s);
    const ph = Math.round(dims.height * s);
    cinePreviewCanvas.width = pw;
    cinePreviewCanvas.height = ph;
    if (exportAspect === '9:16') {
      cinePreviewCanvas.style.height = '100%';
      cinePreviewCanvas.style.width = 'auto';
      cinePreviewCanvas.style.maxWidth = '100%';
      cinePreviewCanvas.style.maxHeight = '100%';
    } else {
      const vw = Math.max(320, cineViewport.clientWidth || viewport.clientWidth || window.innerWidth);
      const vh = Math.max(240, cineViewport.clientHeight || viewport.clientHeight || window.innerHeight);
      if (vw / vh >= 16 / 9) {
        cinePreviewCanvas.style.height = '100%';
        cinePreviewCanvas.style.width = 'auto';
      } else {
        cinePreviewCanvas.style.width = '100%';
        cinePreviewCanvas.style.height = 'auto';
      }
      cinePreviewCanvas.style.maxWidth = '100%';
      cinePreviewCanvas.style.maxHeight = '100%';
    }
    camera.aspect = pw / ph;
    camera.updateProjectionMatrix();
    renderer.setSize(pw, ph, false);
  };

  const renderLiveCallouts = () => {
    if (!promoActive || !cinePreviewCtx || isExporting) return;
    drawCinemaComposite(cinePreviewCtx, cinePreviewCanvas.width, cinePreviewCanvas.height, promoTime, labelLang);
  };

  // Offline Smooth Export Engine: WebCodecs H.264 MP4 (+ AAC Audio Score!) with graceful WebM fallback
  const nextTickYield = () => new Promise<void>((r) => window.setTimeout(r, 0));

  async function renderAspectVideoBlob(
    asp: ExportAspect,
    controller: AbortController,
    uiLang: 'ar' | 'en' | 'fr',
    sharedAudioBuf: AudioBuffer | null,
    sharedAudioCfg: AudioEncoderConfig | null,
    stageIdx: number,
    stageCount: number
  ): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
    const activeDur = getActiveDuration();
    const { width, height } = getMoldExportDims(exportRes, asp);
    const totalFrames = Math.ceil(activeDur * exportFps);
    const prefix = stageCount > 1 ? `[${stageIdx}/${stageCount} · ${asp}] ` : `[${videoMode === 'reel' ? 'REEL 9:16' : 'YOUTUBE 16:9'}] `;

    const offCanvas = document.createElement('canvas');
    offCanvas.width = width;
    offCanvas.height = height;
    const offCtx = offCanvas.getContext('2d');
    if (!offCtx) throw new Error('Canvas 2D unavailable');

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);

    // Match live preview canvas proportions while rendering this aspect ratio
    if (cinePreviewCtx) {
      const pScale = Math.min(1, 960 / Math.max(width, height));
      cinePreviewCanvas.width = Math.max(160, Math.round(width * pScale));
      cinePreviewCanvas.height = Math.max(160, Math.round(height * pScale));
      if (asp === '9:16') {
        cinePreviewCanvas.style.height = '100%';
        cinePreviewCanvas.style.width = 'auto';
      } else {
        cinePreviewCanvas.style.width = '100%';
        cinePreviewCanvas.style.height = '100%';
      }
    }

    cineProgFill.style.width = '0%';
    cineProgPct.textContent = `0 / ${totalFrames} · 0%`;
    cineProgLabel.textContent = uiLang === 'ar'
      ? `${prefix}جارٍ معالجة الإطارات بدقة ثابتة…`
      : uiLang === 'fr'
        ? `${prefix}Rendu image par image…`
        : `${prefix}Rendering exact frames…`;

    // Attempt true WebCodecs H.264 MP4 + AAC Muxer
    if (supportsWebCodecsMp4()) {
      const is4k = Math.max(width, height) > 2000;
      const bitrate = is4k ? 18_000_000 : height >= 1080 || width >= 1080 ? 9_000_000 : 5_000_000;
      const codecs = is4k
        ? ['avc1.640033', 'avc1.4d0033', 'avc1.420033']
        : ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
      let vCfg: VideoEncoderConfig | null = null;
      for (const codec of codecs) {
        try {
          const cfg: VideoEncoderConfig = { codec, width, height, bitrate, framerate: exportFps, latencyMode: 'quality', avc: { format: 'avc' } };
          const sup = await VideoEncoder.isConfigSupported(cfg);
          if (sup.supported) { vCfg = sup.config ?? cfg; break; }
        } catch { /* try next codec */ }
      }
      if (vCfg) {
        const target = new ArrayBufferTarget();
        const muxer = new Muxer({
          target,
          video: { codec: 'avc', width, height },
          ...(sharedAudioBuf && sharedAudioCfg
            ? { audio: { codec: 'aac', numberOfChannels: sharedAudioBuf.numberOfChannels, sampleRate: sharedAudioBuf.sampleRate } }
            : {}),
          fastStart: 'in-memory',
        });
        let encErr: Error | null = null;
        const vEnc = new VideoEncoder({
          output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
          error: (e) => { encErr = e instanceof Error ? e : new Error(String(e)); },
        });
        vEnc.configure(vCfg);
        let aEnc: AudioEncoder | null = null;
        if (sharedAudioBuf && sharedAudioCfg) {
          aEnc = new AudioEncoder({
            output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
            error: (e) => { encErr = e instanceof Error ? e : new Error(String(e)); },
          });
          aEnc.configure(sharedAudioCfg);
        }
        const frameDurUs = Math.round(1_000_000 / exportFps);
        for (let i = 0; i < totalFrames; i++) {
          if (controller.signal.aborted) { vEnc.close(); aEnc?.close(); throw new DOMException('Aborted', 'AbortError'); }
          if (encErr) throw encErr;
          const tSec = Math.min(activeDur, i / exportFps);
          promoTime = tSec;
          applyPromoFrame(tSec);
          renderer.render(scene, camera);
          drawCinemaComposite(offCtx, width, height, tSec, labelLang);
          if (cinePreviewCtx && (i % 2 === 0 || i === totalFrames - 1)) {
            cinePreviewCtx.drawImage(offCanvas, 0, 0, cinePreviewCanvas.width, cinePreviewCanvas.height);
          }

          const vf = new VideoFrame(offCanvas, { timestamp: i * frameDurUs, duration: frameDurUs });
          vEnc.encode(vf, { keyFrame: i === 0 || i % (exportFps * 2) === 0 });
          vf.close();
          while (vEnc.encodeQueueSize > 6) {
            if (controller.signal.aborted) { vEnc.close(); aEnc?.close(); throw new DOMException('Aborted', 'AbortError'); }
            if (encErr) throw encErr;
            await nextTickYield();
          }
          if (i % 2 === 0 || i === totalFrames - 1) {
            const pct = Math.round(((i + 1) / totalFrames) * 100);
            cineProgFill.style.width = `${pct}%`;
            cineProgPct.textContent = `${i + 1} / ${totalFrames} · ${pct}%`;
            await nextTickYield();
          }
        }
        cineProgLabel.textContent = uiLang === 'ar'
          ? `${prefix}جارٍ دمج الصوت وتثبيت MP4…`
          : uiLang === 'fr'
            ? `${prefix}Assemblage MP4 + Audio…`
            : `${prefix}Muxing audio & finalizing MP4…`;
        await vEnc.flush();
        vEnc.close();
        if (sharedAudioBuf && aEnc) {
          const ch0 = sharedAudioBuf.getChannelData(0);
          const ch1 = sharedAudioBuf.numberOfChannels > 1 ? sharedAudioBuf.getChannelData(1) : ch0;
          const block = 1024;
          for (let offset = 0; offset < sharedAudioBuf.length; offset += block) {
            const frames = Math.min(block, sharedAudioBuf.length - offset);
            const planar = new Float32Array(frames * 2);
            planar.set(ch0.subarray(offset, offset + frames), 0);
            planar.set(ch1.subarray(offset, offset + frames), frames);
            const ad = new AudioData({
              format: 'f32-planar',
              sampleRate: sharedAudioBuf.sampleRate,
              numberOfFrames: frames,
              numberOfChannels: 2,
              timestamp: Math.round((offset / sharedAudioBuf.sampleRate) * 1_000_000),
              data: planar,
            });
            aEnc.encode(ad);
            ad.close();
          }
          await aEnc.flush();
          aEnc.close();
        }
        muxer.finalize();
        formatBadge.textContent = 'MP4 (H.264)';
        return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
      }
    }

    // Graceful WebM fallback if WebCodecs H.264 isn't available
    if (typeof MediaRecorder === 'undefined') throw new Error('Video export not supported');
    formatBadge.textContent = 'WebM (VP9)';
    const stream = offCanvas.captureStream(exportFps);
    const preferred = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = preferred.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const chunks: Blob[] = [];
    const mr = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 }) : new MediaRecorder(stream);
    mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
    const stopped = new Promise<void>((res) => { mr.onstop = () => res(); });
    mr.start(250);
    const stepMs = 1000 / exportFps;
    for (let i = 0; i < totalFrames; i++) {
      if (controller.signal.aborted) { mr.stop(); await stopped; throw new DOMException('Aborted', 'AbortError'); }
      const tSec = Math.min(activeDur, i / exportFps);
      promoTime = tSec;
      applyPromoFrame(tSec);
      renderer.render(scene, camera);
      drawCinemaComposite(offCtx, width, height, tSec, labelLang);
      if (cinePreviewCtx && (i % 2 === 0 || i === totalFrames - 1)) {
        cinePreviewCtx.drawImage(offCanvas, 0, 0, cinePreviewCanvas.width, cinePreviewCanvas.height);
      }
      const pct = Math.round(((i + 1) / totalFrames) * 100);
      cineProgFill.style.width = `${pct}%`;
      cineProgPct.textContent = `${i + 1} / ${totalFrames} · ${pct}%`;
      await new Promise<void>((r) => window.setTimeout(r, stepMs));
    }
    mr.stop();
    await stopped;
    return { blob: new Blob(chunks, { type: mimeType || 'video/webm' }), ext: 'webm' };
  }

  async function runSmoothMoldExport() {
    if (isExporting) return;
    clearReadyDownload();
    const uiLang = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    const asp: ExportAspect = videoMode === 'reel' ? '9:16' : '16:9';
    const activeDur = getActiveDuration();
    const activeChapters = getActiveChapters();
    const controller = new AbortController();
    exportAbort = controller;

    isExporting = true;
    promoPlaying = false;
    cinemaAudio?.setMuted(true);
    recDot.classList.add('on');
    startExportBtn.disabled = true;
    cineProgCard.classList.add('open');

    try {
      let audioBuf: AudioBuffer | null = null;
      let aCfg: AudioEncoderConfig | null = null;
      if (supportsWebCodecsMp4() && includeMusic && typeof AudioEncoder !== 'undefined') {
        const sampleRate = 48000;
        for (const c of ['mp4a.40.2', 'mp4a.40.5']) {
          try {
            const candidate: AudioEncoderConfig = { codec: c, sampleRate, numberOfChannels: 2, bitrate: 128_000 };
            const sup = await AudioEncoder.isConfigSupported(candidate);
            if (sup.supported) { aCfg = sup.config ?? candidate; break; }
          } catch { /* ignore */ }
        }
        if (aCfg) {
          cineProgLabel.textContent = uiLang === 'ar' ? 'جارٍ تحضير الموسيقى التصويرية…' : uiLang === 'fr' ? 'Préparation de la bande sonore…' : 'Rendering cinematic score…';
          audioBuf = await renderCinematicScoreOffline(
            activeDur,
            activeChapters.map((c) => ({ id: c.id, startSec: c.startSec })),
            sampleRate
          );
        }
      }

      const res = await renderAspectVideoBlob(asp, controller, uiLang, audioBuf, aCfg, 1, 1);
      exportDownloadUrl = URL.createObjectURL(res.blob);
      const mb1 = (res.blob.size / (1024 * 1024)).toFixed(1);
      const tag = videoMode === 'reel' ? 'REEL-9x16' : 'YOUTUBE-16x9';
      downloadLink.href = exportDownloadUrl;
      downloadLink.download = `CM-01-${tag}-${exportRes}-${exportFps}fps-${labelLang}.${res.ext}`;
      downloadLink.textContent = uiLang === 'ar'
        ? `⬇ حفظ ${videoMode === 'reel' ? 'Reel' : 'YouTube'} (${mb1} MB)`
        : uiLang === 'fr'
          ? `⬇ Télécharger ${videoMode === 'reel' ? 'Reel' : 'YouTube'} (${mb1} MB)`
          : `⬇ Download ${videoMode === 'reel' ? 'Reel' : 'YouTube'} (${mb1} MB)`;
      downloadLink.style.display = 'inline-flex';
      startExportBtn.style.display = 'none';
      drawerStatus.textContent = videoMode === 'reel'
        ? (uiLang === 'ar' ? '✓ فيديو Reel 9:16 جاهز للتحميل' : uiLang === 'fr' ? '✓ Reel 9:16 prêt à télécharger' : '✓ Reel 9:16 video ready')
        : (uiLang === 'ar' ? '✓ فيديو YouTube 16:9 جاهز للتحميل' : uiLang === 'fr' ? '✓ Vidéo YouTube 16:9 prête' : '✓ YouTube 16:9 video ready');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        drawerStatus.textContent = err instanceof Error ? err.message : 'Export error';
      }
    } finally {
      exportAbort = null;
      isExporting = false;
      startExportBtn.disabled = false;
      cineProgCard.classList.remove('open');
      recDot.classList.remove('on');
      cinemaAudio?.setMuted(!includeMusic);
      if (promoActive) updatePreviewViewportSize();
    }
  }

  const finishRecording = () => {
    exportAbort?.abort();
  };

  function stopPromo() {
    promoActive = false;
    promoPlaying = false;
    promoTime = 0;
    exportAbort?.abort();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    cinemaAudio?.stop();
    cinemaAudio = null;
    window.clearTimeout(chromeHideTimer);
    cinemaEl.classList.remove('chrome-on');
    root.classList.remove('cinema-mode');
    cinemaEl.classList.remove('open');
    ytBtn.classList.remove('active');
    reelBtn.classList.remove('active');
    camera.fov = savedFov;
    onResize();
    resetTransforms();
    syncStageUI();
    syncLanguage();
  }

  function switchVideoMode(mode: VideoMode) {
    if (isExporting) return;
    videoMode = mode;
    exportAspect = mode === 'reel' ? '9:16' : '16:9';
    promoTime = 0;
    lastSpokenChapterId = '';
    clearReadyDownload();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    rebuildChapterButtons();
    ytBtn.classList.toggle('active', promoActive && videoMode === 'youtube');
    reelBtn.classList.toggle('active', promoActive && videoMode === 'reel');
    if (promoActive) {
      promoPlaying = true;
      if (includeMusic) cinemaAudio?.start(true);
      updatePreviewViewportSize();
      applyPromoFrame(0);
    }
    syncDirectorUI();
    syncLanguage();
    pokeCinemaChrome();
  }

  function startPromo(mode: VideoMode, openExportPanel = false) {
    videoMode = mode;
    exportAspect = mode === 'reel' ? '9:16' : '16:9';
    cadCycleActive = false;
    autoPlaySequence = false;
    activeStage = 0;
    cadCycleBtn.classList.remove('active');
    autoBtn.classList.remove('active');
    stageBtns.forEach((b) => b.classList.remove('active'));
    tween = null;
    resetTransforms();
    applyCadColorMode(true);

    savedCanvasW = viewport.clientWidth || window.innerWidth;
    savedCanvasH = Math.max(1, viewport.clientHeight || window.innerHeight);
    savedFov = camera.fov;
    savedAspect = camera.aspect;

    labelLang = lang === 'ar' ? 'ar' : 'en';
    promoTime = 0;
    lastSpokenChapterId = '';
    promoActive = true;
    promoPlaying = !openExportPanel;
    showSettingsDrawer = openExportPanel;
    cineDrawer.classList.toggle('open', showSettingsDrawer);
    cineSettingsBtn.classList.toggle('active', showSettingsDrawer);
    clearReadyDownload();
    rebuildChapterButtons();

    if (typeof document !== 'undefined' && document.fonts?.load) {
      void Promise.all([
        document.fonts.load('400 64px "Great Vibes"'),
        document.fonts.load('700 48px "Cinzel"'),
      ]).catch(() => {});
    }

    cinemaAudio?.stop();
    cinemaAudio = new CinematicAudio();
    if (includeMusic && promoPlaying) cinemaAudio.start(true);
    else cinemaAudio.setMuted(!includeMusic);

    root.classList.add('cinema-mode');
    cinemaEl.classList.add('open');
    ytBtn.classList.toggle('active', mode === 'youtube');
    reelBtn.classList.toggle('active', mode === 'reel');
    updatePreviewViewportSize();
    applyPromoFrame(0);
    syncDirectorUI();
    syncLanguage();
    pokeCinemaChrome();
  }

  // Engineering CAD Dock (Explode + Section Cut + CAD Edges + Presets)
  const dock = document.createElement('div');
  dock.className = 'cm01-dock';
  const presetBtns = new Map<PresetId, HTMLButtonElement>();
  CAMERA_PRESETS.forEach((p) => {
    const b = mkBtn(p.label[lang], () => {
      cadCycleActive = false;
      cadCycleBtn.classList.remove('active');
      if (p.id === 'exploded') {
        autoPlaySequence = false;
        activeStage = 0;
        autoBtn.classList.remove('active');
        stageBtns.forEach((sb) => sb.classList.remove('active'));
        resetTransforms();
        pressVisible = false;
        pressGroup.visible = false;
        targetExplode = 1;
        expSlider.value = '100';
        expVal.textContent = '100%';
        syncStageUI();
      } else if (p.id === 'press') {
        resetTransforms();
        activeStage = 0;
        autoPlaySequence = false;
        pressVisible = true;
        pressGroup.visible = true;
        pressBtn.classList.add('active');
      } else if (p.id === 'cavity') {
        enterStage(1, false);
        return;
      } else if (p.id === 'case') {
        enterStage(6, false);
        return;
      } else if (p.id === 'core') {
        autoPlaySequence = false;
        activeStage = 0;
        resetTransforms();
        pressVisible = false;
        pressGroup.visible = false;
        bSideMaster.position.z = -125 * MM;
        cavityPlateGroup.visible = false;
        topClampGroup.visible = false;
        locatingRingGroup.visible = false;
        frontBoltsGroup.visible = false;
        safetyStrapGroup.visible = false;
        topLatchGroup.visible = false;
        moldedCaseGroup.visible = false;
      } else {
        autoPlaySequence = false;
        activeStage = 0;
        autoBtn.classList.remove('active');
        stageBtns.forEach((sb) => sb.classList.remove('active'));
        resetTransforms();
        pressVisible = false;
        pressGroup.visible = false;
        pressBtn.classList.remove('active');
        targetExplode = 0;
        currentExplode = 0;
        expSlider.value = '0';
        expVal.textContent = '0%';
        syncStageUI();
      }
      moveCamera(p.pos, p.target, 0.9);
      presetBtns.forEach((btn, id) => btn.classList.toggle('active', id === p.id));
    });
    presetBtns.set(p.id, b);
    dock.appendChild(b);
  });

  const expLabel = document.createElement('span');
  expLabel.className = 'cm01-badge';
  const expSlider = document.createElement('input');
  expSlider.type = 'range';
  expSlider.min = '0';
  expSlider.max = '100';
  expSlider.value = '0';
  expSlider.className = 'cm01-slider';
  const expVal = document.createElement('span');
  expVal.className = 'cm01-badge';
  expVal.textContent = '0%';
  expSlider.oninput = () => {
    cadCycleActive = false;
    cadCycleBtn.classList.remove('active');
    autoPlaySequence = false;
    activeStage = 0;
    autoBtn.classList.remove('active');
    stageBtns.forEach((b) => b.classList.remove('active'));
    setMoldHalvesVisible(true);
    moldRoot.position.set(0, 0, 0);
    moldRoot.rotation.set(0, 0, 0);
    moldedCaseGroup.rotation.set(0, 0, 0);
    pressVisible = false;
    pressGroup.visible = false;
    pressBtn.classList.remove('active');
    syncStageUI();
    targetExplode = Number(expSlider.value) / 100;
    expVal.textContent = `${expSlider.value}%`;
  };

  const secBtn = mkBtn('', () => {
    const order: SectionAxis[] = ['off', 'x', 'y', 'z'];
    sectionAxis = order[(order.indexOf(sectionAxis) + 1) % order.length];
    secSlider.style.display = sectionAxis === 'off' ? 'none' : 'inline-block';
    secBtn.classList.toggle('active', sectionAxis !== 'off');
    syncSecLabel();
    applySectionPlane();
  });
  const secSlider = document.createElement('input');
  secSlider.type = 'range';
  secSlider.min = '-100';
  secSlider.max = '100';
  secSlider.value = '0';
  secSlider.className = 'cm01-slider';
  secSlider.style.width = '80px';
  secSlider.style.display = 'none';
  secSlider.oninput = () => { sectionOffset = Number(secSlider.value) / 100; applySectionPlane(); };

  const cadBtn = mkBtn('', () => {
    setCadMode(!cadMode);
    cadBtn.classList.toggle('active', cadMode);
  });

  dock.append(expLabel, expSlider, expVal, secBtn, secSlider, cadBtn);
  bottom.append(statusRow, stageRow, dock);
  root.appendChild(bottom);

  // Click-to-Inspect BOM Card
  const specCard = document.createElement('div');
  specCard.style.cssText = 'position:absolute;left:14px;bottom:148px;z-index:25;max-width:310px;padding:10px 12px;border-radius:10px;background:rgba(10,18,28,0.95);border:1px solid rgba(77,163,255,0.48);color:#e6f1fb;font-size:11px;line-height:1.45;display:none;box-shadow:0 8px 24px rgba(0,0,0,0.45);';
  const specHead = document.createElement('div');
  specHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;';
  const specTitle = document.createElement('strong');
  const specClose = document.createElement('button');
  specClose.type = 'button';
  specClose.textContent = '×';
  specClose.style.cssText = 'cursor:pointer;background:transparent;border:none;color:#9cc9ff;font-size:15px;padding:0 3px;';
  specClose.onclick = () => { specCard.style.display = 'none'; };
  specHead.append(specTitle, specClose);
  const specMat = document.createElement('div');
  specMat.style.color = '#86c5ff';
  const specDim = document.createElement('div');
  specDim.style.cssText = 'color:#cbd5e1;font-family:"JetBrains Mono",monospace;font-size:10px;margin-top:2px;';
  specCard.append(specHead, specMat, specDim);
  root.appendChild(specCard);

  const syncSecLabel = () => {
    secBtn.textContent = sectionAxis === 'off' ? (lang === 'ar' ? 'قطع هندسي' : 'Section Cut') : `${lang === 'ar' ? 'قطع' : 'Cut'} ${sectionAxis.toUpperCase()}`;
  };
  const syncStageUI = () => {
    cadCycleBtn.textContent = cadCycleActive
      ? (lang === 'ar' ? '⏸ دورة CAD الكاملة' : '⏸ CAD Full Cycle')
      : (lang === 'ar' ? '▶ دورة CAD الكاملة' : '▶ CAD Full Cycle');
    autoBtn.textContent = autoPlaySequence
      ? (lang === 'ar' ? 'إيقاف المحاكاة' : 'Stop Full Sim')
      : (lang === 'ar' ? '▶ تشغيل المراحل الست كاملة' : '▶ Run All 6 Stages');
    stageText.textContent = STAGE_META[activeStage][lang];
  };
  const syncLanguage = () => {
    subEl.textContent = lang === 'ar'
      ? 'محاكاة قالب الحقن الكاملة (6 مراحل + تصميم CAD) • CNC: ABDELKADER BAHRI'
      : '6-Stage Injection Mold + CAD Color View • CNC: ABDELKADER BAHRI';
    cadColorBtn.textContent = cadColorMode
      ? (lang === 'ar' ? 'تصميم CAD شفاف' : 'CAD Color View')
      : (lang === 'ar' ? 'فولاذ المصنع' : 'Factory Steel');
    pressBtn.textContent = lang === 'ar' ? 'المكبس' : 'Press';
    rotBtn.textContent = lang === 'ar' ? 'دوران' : 'Orbit';
    langBtn.textContent = lang === 'ar' ? 'EN' : 'عربي';
    expLabel.textContent = lang === 'ar' ? 'التفكيك:' : 'Explode:';
    cadBtn.textContent = lang === 'ar' ? 'حواف CAD' : 'CAD Edges';
    ytBtn.textContent = promoActive && videoMode === 'youtube' ? '⏹ YouTube' : '▶ YouTube';
    reelBtn.textContent = promoActive && videoMode === 'reel' ? '⏹ Reel' : '▶ Reel';
    syncDirectorUI();
    CAMERA_PRESETS.forEach((p) => { const b = presetBtns.get(p.id); if (b) b.textContent = p.label[lang]; });
    ([1, 2, 3, 4, 5, 6] as StageId[]).forEach((sid) => {
      const b = stageBtns.get(sid);
      if (b) b.textContent = STAGE_META[sid][lang === 'ar' ? 'shortAr' : 'shortEn'];
    });
    syncSecLabel();
    syncStageUI();
  };
  syncLanguage();

  // --- Camera Tween ---
  let tween: { startPos: THREE.Vector3; endPos: THREE.Vector3; startTgt: THREE.Vector3; endTgt: THREE.Vector3; t: number; dur: number } | null = null;
  const moveCamera = (pos: [number, number, number], target: [number, number, number], dur = 0.9) => {
    tween = { startPos: camera.position.clone(), endPos: new THREE.Vector3(...pos), startTgt: controls.target.clone(), endTgt: new THREE.Vector3(...target), t: 0, dur };
  };
  controls.addEventListener('start', () => { tween = null; });

  // --- Raycast Click-to-Inspect ---
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPos = { x: 0, y: 0 };
  const onPointerDown = (e: PointerEvent) => { downPos = { x: e.clientX, y: e.clientY }; };
  const onPointerUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(moldRoot.children, true);
    const hit = hits.find((h) => h.object instanceof THREE.Mesh && h.object.visible && h.object !== moltenOverlay);
    if (!hit) { specCard.style.display = 'none'; return; }
    let node: THREE.Object3D | null = hit.object;
    while (node) {
      const found = PART_SPECS.find((p) => p.group === node);
      if (found) {
        specTitle.textContent = found[lang];
        specMat.textContent = found.mat;
        specDim.textContent = found.spec;
        specCard.style.display = 'block';
        return;
      }
      node = node.parent;
    }
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  const stageEase = (p: number, a: number, b: number) => {
    const x = THREE.MathUtils.clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    return x * x * (3 - 2 * x);
  };

  // --- Complete 7-Step Zero-Overlap SolidWorks Explode (100% of Mold Components Individually Separated!) ---
  const applyExplode = (p: number) => {
    // Phase 1: External Fasteners (unscrew first along true thread axes)
    const sFrontBolts    = stageEase(p, 0.00, 0.17);
    const sFrontWashers  = stageEase(p, 0.05, 0.19);
    const sLocBolts      = stageEase(p, 0.03, 0.17);
    const sRearBolts     = stageEase(p, 0.00, 0.17);
    const sRearWashers   = stageEase(p, 0.05, 0.18);
    const sEyeBolt       = stageEase(p, 0.00, 0.18);
    const sCooling       = stageEase(p, 0.08, 0.24);

    // Phase 1b: Locating Ring & Sprue Bushing exit forward before CLAMP-A lifts
    const sLocRing       = stageEase(p, 0.10, 0.24);
    const sSprue         = stageEase(p, 0.14, 0.28);

    // Phase 2: Outer Clamping Plates withdraw FIRST to create clear bays (ZERO collisions!)
    const sRearClamp     = stageEase(p, 0.18, 0.34);
    const sTopClamp      = stageEase(p, 0.20, 0.36);

    // Phase 3: Stop Buttons, Spacer Risers & Mold Opening (parting line + rear bay open cleanly!)
    const sStopBtns      = stageEase(p, 0.28, 0.40);
    const sRisers        = stageEase(p, 0.28, 0.42);
    const sCavPlate      = stageEase(p, 0.28, 0.46);
    const sBOpen         = stageEase(p, 0.28, 0.46);
    const sWearPads      = stageEase(p, 0.40, 0.54);

    // Phase 4: Rigid Ejector Box withdrawal, Sliders (strictly -Z THEN X/Y!), Horn Pins & Bushings
    const sBaseEj        = stageEase(p, 0.40, 0.56);
    const sSlideZ        = stageEase(p, 0.42, 0.52);
    const sSlideXY       = stageEase(p, 0.50, 0.62);
    const sHornPins      = stageEase(p, 0.44, 0.58);
    const sBushings      = stageEase(p, 0.48, 0.64);
    const sSlBolts       = stageEase(p, 0.54, 0.66);
    const sSlWedge       = stageEase(p, 0.58, 0.70);
    const sSlGib         = stageEase(p, 0.62, 0.74);

    // Phase 5: Unscrew EJECT-RET M8×20 bolts FORWARD (+Z) out of their counterbores!
    const sEjBolts       = stageEase(p, 0.56, 0.66);

    // Phase 6: Separate EJECT-PLT rearward, EJECT-RET behind pins/lifters, Coil Springs & Ejector Guide Pins
    const sEjPlateExtra  = stageEase(p, 0.66, 0.78);
    const sEjRetExtra    = stageEase(p, 0.72, 0.84);
    const sSprings       = stageEase(p, 0.72, 0.86);

    // Phase 7: Support Plate, Central Bronze Pillar & 4 Guide Pillars withdraw LAST into open bay
    const sSupport       = stageEase(p, 0.80, 0.94);
    const sGuidePillars  = stageEase(p, 0.82, 0.98);
    const sSuppPillar    = stageEase(p, 0.88, 1.00);

    // --- A-SIDE (Front -> Parting Plane, strictly monotonic +Z clearance) ---
    frontBoltOnlyGroup.position.z = 214 * MM * sFrontBolts;
    for (const b of frontBoltMeshes) b.rotation.z = sFrontBolts * Math.PI * 8;
    frontWashersGroup.position.z = 166 * MM * sFrontWashers;

    locRingBoltsGroup.position.z = 244 * MM * sLocBolts;
    for (const b of locRingBoltMeshes) b.rotation.z = sLocBolts * Math.PI * 6;
    locRingBodyGroup.position.z = 200 * MM * sLocRing;
    sprueBushingGroup.position.z = 178 * MM * sSprue;

    topClampGroup.position.z = 108 * MM * sTopClamp;
    // Withdraw flanged guide bushings cleanly forward (-Z relative to CAV-A) out the open parting face
    guideBushingsGroup.position.z = 6 * MM * sBushings;

    cavityPlateGroup.position.z = 44 * MM * sCavPlate;
    eyeBoltGroup.position.set(0, (PLATE_H * 0.5 + 74 * sEyeBolt) * MM, 22.7 * MM);
    eyeBoltGroup.rotation.y = sEyeBolt * Math.PI * 6;
    for (const hp of hornPinUnits) {
      // Withdraw along -hp.dir (+Z mounting side) into the open bay left by CLAMP-A!
      hp.group.position.copy(hp.dir).multiplyScalar(-54 * MM * sHornPins);
    }

    // A-side G1/4" cooling plugs, nipples & snapped quick coupler unscrew radially outward along X FIRST
    coolingFittingsGroup.position.z = 44 * MM * sCavPlate;
    coolingFittingsGroup.children.forEach((child) => {
      const side = (child.userData.side as number) ?? (child.position.x >= 0 ? 1 : -1);
      const offX = (child.userData.offsetX as number) ?? 0;
      child.position.x = side * (PLATE_W * 0.5 + 2.5 + offX + (offX > 0 ? 84 : 54) * sCooling) * MM;
      child.rotation.x = offX > 0 ? 0 : sCooling * Math.PI * 6 * side;
    });

    // Transport safety straps unbolt & slide radially clear BEFORE mold halves separate
    safetyStrapGroup.position.z = 0;
    safetyStrapGroup.children.forEach((child) => {
      const sDir = (child.userData.side as number) ?? 1;
      child.position.x = sDir * 52 * MM * sCooling;
    });
    for (const b of safetyStrapBolts) b.rotation.z = sCooling * Math.PI * 6;
    connectorBoxGroup.position.set(-66 * MM, (PLATE_H * 0.5 + 52 * sEyeBolt) * MM, 22.7 * MM);
    topLatchGroup.position.set(62 * MM, (PLATE_H * 0.5 + 48 * sEyeBolt) * MM, 22.7 * MM + 44 * MM * sCavPlate);
    topLatchArmPivot.rotation.x = sEyeBolt * 0.85;

    // Sliders pull straight forward (-Z) CLEAR of CAV-A pockets FIRST, then fan symmetrically outward!
    sliderTopGroup.position.set(0, 22 * MM * sSlideXY, (44 * sCavPlate - 58 * sSlideZ) * MM);
    topSliderGibGroup.position.y = 18 * MM * sSlGib;
    topSliderWedgeGroup.position.z = 26 * MM * sSlWedge;
    topSliderBoltsGroup.position.z = 20 * MM * sSlBolts;
    for (const b of topSliderBoltMeshes) b.rotation.z = sSlBolts * Math.PI * 6;
    sliderRightGroup.position.set(68 * MM * sSlideXY, 0, (44 * sCavPlate - 54 * sSlideZ) * MM);
    sliderLeftGroup.position.set(-68 * MM * sSlideXY, 0, (44 * sCavPlate - 54 * sSlideZ) * MM);

    // Molded clear phone case hovers cleanly centered inside the wide-open parting-line corridor
    moldedCaseGroup.position.z = -24 * MM * sCavPlate;

    // --- B-SIDE (Parting Plane -> Rear Tie-Bolts, strictly monotonic -Z clearance!) ---
    bSideMaster.position.z = -96 * MM * sBOpen;
    eyeBoltBGroup.position.set(0, (PLATE_H * 0.5 + 58 * sEyeBolt) * MM, -22.7 * MM);
    eyeBoltBGroup.rotation.y = sEyeBolt * Math.PI * 6;
    wearPadsGroup.position.z = 26 * MM * sWearPads;

    // B-side G1/4" cooling plugs & brass quick-connect nipples unscrew radially outward along X
    coolingFittingsB.children.forEach((child) => {
      const side = (child.userData.side as number) ?? (child.position.x >= 0 ? 1 : -1);
      child.position.x = side * (PLATE_W * 0.5 + 2.5 + 54 * sCooling) * MM;
      child.rotation.x = sCooling * Math.PI * 6 * side;
    });

    // Spacer risers clear rearward & fan symmetrically outward ±88 mm (leaves center 100% open!)
    riserRightGroup.position.set(88 * MM * sRisers, 0, -138 * MM * sRisers);
    riserLeftGroup.position.set(-88 * MM * sRisers, 0, -138 * MM * sRisers);

    // Phase 4–6: Rigid Ejector Box withdrawal (-164) -> M8 bolts unscrew +Z -> EJECT-PLT (-266) -> EJECT-RET (-224)
    const baseEjZ = -164 * sBaseEj;
    const ejRetZ = baseEjZ - 60 * sEjRetExtra;
    const ejPlateZ = baseEjZ - 102 * sEjPlateExtra;

    ejRetainerGroup.position.z = ejRetZ * MM;
    ejGuideBushingsGroup.position.z = 14 * MM * sEjRetExtra;
    // M8×20 SHCS unscrew +42 mm straight FORWARD (+Z) out of EJECT-RET counterbores & track cleanly in front of holes!
    ejRetainerBoltsGroup.position.z = (ejRetZ + 42 * sEjBolts) * MM;
    for (const b of ejRetBoltMeshes) b.rotation.z = sEjBolts * Math.PI * 6;

    ejPlateGroup.position.z = ejPlateZ * MM;
    ejPinsOnlyGroup.position.z = (baseEjZ - 6 * sEjRetExtra) * MM;
    returnPinsGroup.position.z = (baseEjZ - 6 * sEjRetExtra) * MM;
    liftersGroup.position.z = baseEjZ * MM;
    for (const lu of lifterUnits) {
      lu.group.position.x = lu.sx * 18 * MM * sEjRetExtra;
    }
    ejStopButtonsGroup.position.z = -294 * MM * sStopBtns;

    // Blue helical return coil springs & ejector guide pins clear cleanly between SUPP-P and EJECT-RET
    yellowSpringsGroup.position.z = -122 * MM * sSprings;
    ejGuidePinsGroup.position.z = -142 * MM * sSprings;

    // Phase 7: Support plate, central bronze pillar & 4 guide pillars withdraw LAST (zero collision!)
    supportPlateGroup.position.z = -78 * MM * sSupport;
    supportPillarGroup.position.z = -30 * MM * sSuppPillar;
    guidePillarsGroup.position.z = -58 * MM * sGuidePillars;

    // Rear clamping plate, washers & 118 mm tie-bolts (cleared FIRST in Phase 1–2!)
    rearClampGroup.position.z = -356 * MM * sRearClamp;
    rearWashersGroup.position.z = -418 * MM * sRearWashers;
    rearBoltOnlyGroup.position.z = -558 * MM * sRearBolts;
    for (const b of rearBoltMeshes) b.rotation.z = sRearBolts * Math.PI * 10;
  };

  // Snapshot exact exploded world coordinates once (now that applyExplode is initialized)
  // so the camera C1 Catmull-Rom spline is 100% locked to real 3D part geometry!
  initTourSpline = () => {
    applyExplode(1.0);
    moldRoot.updateMatrixWorld(true);
    TOUR_WORLD_ANCHORS = TOUR_PARTS.map((tp) => {
      const v = new THREE.Vector3(tp.localMM[0] * MM, tp.localMM[1] * MM, tp.localMM[2] * MM);
      return tp.group.localToWorld(v);
    });
    resetTransforms(true);
    moldRoot.updateMatrixWorld(true);
    PROMO_SPLINE_KEYS = [
      // 01: Full Mold Hero Overview (0.0 -> 4.5) — smooth arc into symmetrical Dual-Cavity Open Book view
      { t: 0.0,   pos: [ 7.6,  3.5,  10.4], tgt: [ 0.0,  0.0, -0.8], fov: 35, dof: 0.0,  ex: 0.00 },
      { t: 2.6,   pos: [ 8.8,  3.3,   9.6], tgt: [ 0.0,  0.0, -0.6], fov: 35, dof: 0.0,  ex: 0.00 },
      { t: 4.5,   pos: [ 6.2,  3.2,  13.2], tgt: [ 0.0,  0.0, -0.3], fov: 38, dof: 0.0,  ex: 0.00 },
      // 02: Workbench Dual-Cavity Open Book Inspection (BOTH CAV-A & CORE-B facing straight toward camera +Z!)
      { t: 7.4,   pos: [ 0.0,  1.8,  16.6], tgt: [ 0.0,  0.0, -0.2], fov: 39, dof: 0.0,  ex: 0.00 },
      { t: 9.8,   pos: [-2.2,  1.4,  13.8], tgt: [-1.2,  0.1, -0.2], fov: 36, dof: 0.0,  ex: 0.00 },
      { t: 11.5,  pos: [ 2.2,  1.4,  14.2], tgt: [ 0.8,  0.1, -0.2], fov: 36, dof: 0.0,  ex: 0.00 },
      // 03: Manual Folding & Closing onto 4 Chrome Guide Pillars (11.5 -> 17.5)
      { t: 14.5,  pos: [ 4.6,  2.8,  12.0], tgt: [ 0.0,  0.0, -0.4], fov: 35, dof: 0.0,  ex: 0.00 },
      { t: 17.5,  pos: [10.6,  3.6,   8.0], tgt: [ 0.0,  0.0, -0.6], fov: 34, dof: 0.0,  ex: 0.00 },
      // 04: Complete 7-Step Disassembly (17.5 -> 37.5) — sweeping wide arc into parting-line corridor showing BOTH les deux empreintes!
      { t: 22.5,  pos: [14.6,  5.0,   6.0], tgt: [ 0.0,  0.25, -1.0], fov: 36, dof: 0.0,  ex: 0.28 },
      { t: 28.0,  pos: [18.4,  4.8,  -3.6], tgt: [ 0.0,  0.25, -1.8], fov: 38, dof: 0.0,  ex: 0.62 },
      { t: 33.5,  pos: [16.6,  3.9,  -7.2], tgt: [-0.2,  0.20, -1.2], fov: 39, dof: 0.0,  ex: 0.88 },
      { t: 37.5,  pos: [21.6,  5.8,   3.6], tgt: [ 0.0,  0.35, -3.0], fov: 41, dof: 0.0,  ex: 1.00 },
      // 05: Structured Exploded Overview Hold (37.5 -> 41.5) — generous headroom above raised eye-bolt
      { t: 40.0,  pos: [19.4,  5.4,   9.2], tgt: [ 0.0,  0.32, -2.6], fov: 40, dof: 0.0,  ex: 1.00 },
      // 06: 45-Component Cinematic Identification Tour (41.5 -> 111.5)
      ...TOUR_PARTS.map((tp, idx) => {
        const a = TOUR_WORLD_ANCHORS[idx];
        return {
          t: TOUR_START_SEC + (idx + 0.5) * TOUR_STEP_SEC,
          pos: [a.x + tp.camDelta[0], a.y + tp.camDelta[1], a.z + tp.camDelta[2]] as [number, number, number],
          tgt: [a.x, a.y, a.z] as [number, number, number],
          fov: tp.fov,
          dof: 0.14,
          ex: 1.00,
        };
      }),
      // 07: Complete Reverse Mechanical Reassembly (111.5 -> 120.5)
      { t: 111.5, pos: [19.6,  5.8, -10.8], tgt: [ 0.0,  0.32, -3.2], fov: 40, dof: 0.0,  ex: 1.00 },
      { t: 116.0, pos: [15.8,  4.6,   2.0], tgt: [ 0.0,  0.22, -1.6], fov: 37, dof: 0.0,  ex: 0.52 },
      { t: 120.5, pos: [14.2,  4.2,  12.6], tgt: [ 0.0,  1.20, -0.6], fov: 42, dof: 0.0,  ex: 0.00 },
      // 08: Clear Overhead Crane Hoist (+7.0 m), Press Slide Underneath & Drop Between Open Platens (120.5 -> 127.5)
      { t: 122.6, pos: [16.8,  7.4,  15.4], tgt: [ 0.0,  4.4,  -0.4], fov: 44, dof: 0.0,  ex: 0.00 },
      { t: 124.8, pos: [15.4,  5.2,  14.8], tgt: [ 0.0,  1.8,  -0.4], fov: 42, dof: 0.0,  ex: 0.00 },
      { t: 127.5, pos: [11.6,  2.8,   9.8], tgt: [ 0.0,  0.20,  0.6], fov: 37, dof: 0.0,  ex: 0.00 },
      // 09: Live X-Ray Injection, Progressive Cavity Fill & Thermal Cooling inside Press (127.5 -> 141.5)
      { t: 129.0, pos: [10.8,  3.4,  10.6], tgt: [ 0.0,  0.2,  1.4], fov: 35, dof: 0.0,  ex: 0.00 },
      { t: 132.4, pos: [-7.8,  2.1,   9.4], tgt: [-0.35,-0.35, 0.25], fov: 29, dof: 0.0, ex: 0.00 },
      { t: 136.0, pos: [ 4.6,  1.9,   9.6], tgt: [ 0.0,  0.0,  0.15], fov: 28, dof: 0.0, ex: 0.00 },
      { t: 139.6, pos: [10.4,  3.0,   8.8], tgt: [ 0.0,  0.0, -0.25], fov: 33, dof: 0.0, ex: 0.00 },
      { t: 141.5, pos: [12.8,  3.2,   5.4], tgt: [ 0.0,  0.0, -1.2], fov: 35, dof: 0.0,  ex: 0.00 },
      // 10: Press Opening, 20° Horn-Pin Slider Retraction & Real 22.0 mm Ejection (141.5 -> 149.5)
      { t: 145.4, pos: [11.8,  2.8,   3.8], tgt: [ 0.0,  0.0, -1.2], fov: 33, dof: 0.0,  ex: 0.00 },
      { t: 149.5, pos: [ 8.8,  2.2,   7.4], tgt: [ 0.0,  0.0, -0.6], fov: 31, dof: 0.05, ex: 0.00 },
      // 11: Clean +X Side Exit & Final Clear Smartphone Case Optical QC Macro Inspection (149.5 -> 156.5)
      { t: 152.2, pos: [11.8,  1.1,   5.8], tgt: [ 8.2,  0.0, -1.86], fov: 31, dof: 0.08, ex: 0.00 },
      { t: 155.0, pos: [ 9.8,  0.5,   6.2], tgt: [ 8.2,  0.0, -1.86], fov: 28, dof: 0.14, ex: 0.00 },
      // 12: Closing Signature Hold (156.5 -> 160.0)
      { t: 160.0, pos: [ 8.8,  0.5,   6.8], tgt: [ 8.2,  0.0, -1.86], fov: 29, dof: 0.22, ex: 0.00 },
    ];

    // Tailored 9:16 Vertical Phone Reel Spline (45.0s · Fast, heroic, edge-to-edge portrait framing!)
    REEL_SPLINE_KEYS = [
      // 01: Vertical Hero Hook (0.0 -> 3.0) — continuous smooth arc into Dual-Cavity Open Book view
      { t: 0.0,  pos: [ 8.4,  3.6,  11.8], tgt: [ 0.0,  0.15, -0.6], fov: 40, dof: 0.0,  ex: 0.00 },
      { t: 2.1,  pos: [ 9.4,  3.5,  11.2], tgt: [ 0.0,  0.12, -0.5], fov: 41, dof: 0.0,  ex: 0.00 },
      { t: 3.1,  pos: [ 5.8,  3.6,  16.4], tgt: [ 0.0,  0.05, -0.3], fov: 43, dof: 0.0,  ex: 0.00 },
      // 02: Dual-Cavity Open Book Inspection (BOTH CAV-A & CORE-B facing camera +Z!)
      { t: 4.2,  pos: [ 0.0,  2.2,  21.8], tgt: [ 0.0,  0.0,  -0.2], fov: 44, dof: 0.0,  ex: 0.00 },
      { t: 5.0,  pos: [ 2.2,  2.0,  19.8], tgt: [ 0.2,  0.0,  -0.2], fov: 43, dof: 0.0,  ex: 0.00 },
      // 03: Crisp Folding & Closing onto Pillars (5.0 -> 7.0)
      { t: 6.2,  pos: [ 6.8,  3.4,  14.2], tgt: [ 0.0,  0.05, -0.5], fov: 41, dof: 0.0,  ex: 0.00 },
      { t: 7.0,  pos: [11.6,  4.0,  10.2], tgt: [ 0.0,  0.15, -0.6], fov: 40, dof: 0.0,  ex: 0.00 },
      // 04: Punchy Full 7-Step Disassembly showing BOTH les deux empreintes (7.0 -> 16.0)
      { t: 10.5, pos: [17.8,  6.4,   8.2], tgt: [ 0.0,  0.40, -1.6], fov: 43, dof: 0.0,  ex: 0.42 },
      { t: 14.0, pos: [19.4,  5.0,  -6.8], tgt: [ 0.0,  0.30, -1.8], fov: 45, dof: 0.0,  ex: 0.85 },
      { t: 16.0, pos: [24.2,  8.4,   6.2], tgt: [ 0.0,  0.50, -3.0], fov: 46, dof: 0.0,  ex: 1.00 },
      // 05: Vertical Exploded Showcase Hold (16.0 -> 19.0)
      { t: 18.8, pos: [22.2,  7.8,  13.2], tgt: [ 0.0,  0.50, -2.8], fov: 45, dof: 0.0,  ex: 1.00 },
      // 06: Snappy Reverse Reassembly (19.0 -> 25.0)
      { t: 22.0, pos: [18.4,  6.2,   6.8], tgt: [ 0.0,  0.30, -1.8], fov: 43, dof: 0.0,  ex: 0.50 },
      { t: 25.0, pos: [14.8,  4.8,  14.2], tgt: [ 0.0,  1.20, -0.5], fov: 44, dof: 0.0,  ex: 0.00 },
      // 07: Clear Overhead Crane Hoist (+7.0 m), Press Slide & Drop Between Platens (25.0 -> 28.5)
      { t: 26.4, pos: [18.2,  8.2,  18.0], tgt: [ 0.0,  4.2,  -0.4], fov: 46, dof: 0.0,  ex: 0.00 },
      { t: 27.6, pos: [16.4,  5.4,  15.6], tgt: [ 0.0,  1.8,  -0.4], fov: 44, dof: 0.0,  ex: 0.00 },
      { t: 28.5, pos: [12.8,  3.2,  11.8], tgt: [ 0.0,  0.20,  0.5], fov: 40, dof: 0.0,  ex: 0.00 },
      // 08: Dramatic Vertical X-Ray Injection & Cooling (28.5 -> 36.5)
      { t: 29.8, pos: [11.2,  3.4,  12.4], tgt: [ 0.0,  0.15,  1.1], fov: 39, dof: 0.0,  ex: 0.00 },
      { t: 31.8, pos: [-8.8,  2.2,  10.8], tgt: [-0.2, -0.20,  0.25], fov: 35, dof: 0.0, ex: 0.00 },
      { t: 34.4, pos: [ 5.8,  1.9,  10.8], tgt: [ 0.0,  0.0,   0.15], fov: 34, dof: 0.0, ex: 0.00 },
      { t: 36.5, pos: [13.4,  3.6,   9.6], tgt: [ 0.0,  0.0,  -0.8], fov: 39, dof: 0.0,  ex: 0.00 },
      // 09: Press Opening, 20° Horn-Pin Sliders & Ejection (36.5 -> 40.5)
      { t: 38.6, pos: [13.6,  3.4,   6.8], tgt: [ 0.0,  0.0,  -1.1], fov: 39, dof: 0.0,  ex: 0.00 },
      { t: 40.5, pos: [ 9.4,  2.4,   9.8], tgt: [ 0.0,  0.0,  -0.5], fov: 37, dof: 0.04, ex: 0.00 },
      // 10: Clean +X Side Exit & Macro Clear Case QC Spin (40.5 -> 43.2)
      { t: 41.8, pos: [11.2,  0.9,   6.2], tgt: [ 7.6, -0.10, -1.86], fov: 35, dof: 0.08, ex: 0.00 },
      { t: 43.2, pos: [ 9.6,  0.45,  5.8], tgt: [ 8.2, -0.15, -1.86], fov: 32, dof: 0.16, ex: 0.00 },
      // 11: Closing Signature Hold (43.2 -> 45.0)
      { t: 45.0, pos: [ 8.8,  0.45,  6.4], tgt: [ 8.2, -0.18, -1.86], fov: 33, dof: 0.22, ex: 0.00 },
    ];
  };
  initTourSpline();

  // --- Exact 6-Stage Reference Video Simulation Engine ---
  const applyVideoStage = (s: StageId, dt: number) => {
    const dur = STAGE_META[s].duration;
    stageElapsed += dt;
    const u = THREE.MathUtils.clamp(stageElapsed / dur, 0, 1);
    progFill.style.width = `${Math.round(u * 100)}%`;

    if (s === 1) {
      // Workbench Inspection (ref 00:00–00:02): A-side cavity open toward -Z, B-side resting beside it on the left
      pressVisible = false;
      pressGroup.visible = false;
      pressBtn.classList.remove('active');
      setMoldHalvesVisible(true);
      safetyStrapGroup.visible = false;
      topLatchGroup.visible = false;
      bSideMaster.position.set(-5.8, 0, -0.4);
      moldedCaseGroup.visible = false;
      const slideWave = Math.sin(u * Math.PI);
      sliderTopGroup.position.set(0, 0, -slideWave * 18 * MM);
      sliderRightGroup.position.set(0, 0, -slideWave * 18 * MM);
      sliderLeftGroup.position.set(0, 0, -slideWave * 18 * MM);
    } else if (s === 2) {
      // Manual Closing of Both Mold Halves onto Guide Pillars (ref 00:03–00:04)
      pressVisible = false;
      pressGroup.visible = false;
      pressBtn.classList.remove('active');
      setMoldHalvesVisible(true);
      const slideIn = stageEase(u, 0.0, 0.48);
      const closeZ = stageEase(u, 0.45, 0.90);
      bSideMaster.position.set(-(1 - slideIn) * 5.8, 0, -(1 - closeZ) * 125 * MM);
      const lockStrap = stageEase(u, 0.88, 1.0);
      safetyStrapGroup.visible = lockStrap > 0.01;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * (1 - lockStrap) * 28 * MM;
      });
      topLatchGroup.visible = lockStrap > 0.01;
      topLatchArmPivot.rotation.x = -(1 - lockStrap) * 0.9;
      moldedCaseGroup.visible = false;
    } else if (s === 3) {
      // Crane Hook Loading into Horizontal Gray Press + Symmetrical Blue Hydraulic Clamps Locking (ref 00:05!)
      pressVisible = true;
      pressGroup.visible = true;
      pressBtn.classList.add('active');
      setMoldHalvesVisible(true);
      applyCraneUnhookMotion(u, 0.48, 0.54, 0.72, 0.70);
      const clamp = stageEase(u, 0.46, 0.86);
      blueClamps.forEach((cg, idx) => {
        const sp = clampSpecs[idx];
        cg.position.set(sp.x + sp.side * (1 - clamp) * 0.85, sp.y, sp.z);
      });
      moldedCaseGroup.visible = false;
    } else if (s === 4) {
      // Live Multi-Stage Molten PC/TPU Injection & Rapid Water-Channel Cooling
      pressVisible = true;
      pressGroup.visible = true;
      pressBtn.classList.add('active');
      setMoldHalvesVisible(true);
      craneHookGroup.position.set(0, 2.4, -0.44);
      moldedCaseGroup.visible = true;
      const injInfo = applyInjectionPhase(u, true, stageElapsed);
      stageText.textContent = lang === 'ar' ? injInfo.labelAr : injInfo.labelEn;
    } else if (s === 5) {
      // Automatic Mold Open: Moving Platen + Rear Clamps + B-Side Retract, Sliders Retract, Ejector Pins Release Case (ref 00:07–00:09!)
      pressVisible = true;
      pressGroup.visible = true;
      pressBtn.classList.add('active');
      setMoldHalvesVisible(true);
      craneHookGroup.position.set(0, 2.4, -0.44);
      moldedCaseGroup.visible = true;
      const op = stageEase(u, 0.0, 0.5);
      const ej = stageEase(u, 0.52, 0.9);
      const openDist = op * 145 * MM;
      bSideMaster.position.z = -openDist;
      safetyStrapGroup.visible = false;
      topLatchArmPivot.rotation.x = op * 0.95;
      movingPlaten.position.z = -3.514 - openDist;
      blueClamps.forEach((cg, idx) => {
        const sp = clampSpecs[idx];
        cg.position.set(sp.x, sp.y, sp.sideZ === -1 ? sp.z - openDist : sp.z);
      });
      sliderTopGroup.position.set(0, op * 6.5 * MM, 0);
      sliderRightGroup.position.set(op * 7.5 * MM, 0, 0);
      sliderLeftGroup.position.set(-op * 7.5 * MM, 0, 0);
      // Exact collision-free 22.0 mm working stroke (stops 7.5 mm shy of SUPP-P) + real helical spring compression!
      const ejStrokeMM = ej * 22.0;
      ejectorBoxGroup.position.z = ejStrokeMM * MM;
      setLifterStroke(ejStrokeMM);
      koRodGroup.position.z = -openDist + ej * 28.0 * MM; // KO rod visibly drives through CLAMP-B into EJECT-PLT!
      const springLen = SPRING_FREE_LEN - ejStrokeMM;
      const springCenterZ = ((-95.6 + ejStrokeMM) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });
      moldedCaseGroup.position.z = -openDist + ej * 52 * MM;
      matMoltenResin.opacity = 0;
    } else if (s === 6) {
      // Clear Smartphone Case Optical QC Macro Inspection — Unobstructed Center Showcase (ref 00:10–00:12!)
      pressVisible = false;
      pressGroup.visible = false;
      pressBtn.classList.remove('active');
      setMoldHalvesVisible(false);
      moldedCaseGroup.visible = true;
      moldedCaseGroup.position.set(0, 0, 0);
      moldedCaseGroup.rotation.y = Math.sin(u * Math.PI * 2) * 0.72;
      moldedCaseGroup.rotation.x = Math.sin(u * Math.PI) * -0.16;
    }

    if (stageElapsed >= dur) {
      if (autoPlaySequence) {
        if (s < 6) enterStage((s + 1) as StageId, true);
        else {
          stageElapsed = dur;
          autoPlaySequence = false;
          autoBtn.classList.remove('active');
          syncStageUI();
        }
      } else {
        stageElapsed = dur;
      }
    }
  };

  // Sync CAD Cycle button label + smooth jump-free loop (Closed → Live Injection & Cooling → Open + Sliders → 22 mm Eject → Retract → Close → Disassembly → Reassemble)
  const applyCadCycleFrame = (t: number) => {
    const CYCLE = 30.0;
    const u = (t % CYCLE) / CYCLE;
    progFill.style.width = `${Math.round(u * 100)}%`;
    resetTransforms(!(u >= 0.08 && u < 0.34));
    pressGroup.visible = false;
    moldedCaseGroup.visible = true;

    const setSpringCompression = (ejMM: number) => {
      const springLen = SPRING_FREE_LEN - ejMM;
      const springCenterZ = ((-95.6 + ejMM) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });
    };

    if (u < 0.08) {
      expSlider.value = '0';
      expVal.textContent = '0%';
      stageText.textContent = lang === 'ar' ? '1/5 القالب مغلق بالكامل — CM-01 • MADE IN TUNISIA' : '1/5 Closed Mold Assembly — CM-01 • MADE IN TUNISIA';
    } else if (u < 0.34) {
      // Live gradual X-ray cutaway injection & thermal cooling right inside the default loop!
      const injU = (u - 0.08) / 0.26;
      const injInfo = applyInjectionPhase(injU, true, t);
      expSlider.value = '0';
      expVal.textContent = '0%';
      stageText.textContent = lang === 'ar' ? `${injInfo.tempC}°C · ${injInfo.pressMPa} MPa — حقن شفاف X-Ray وتبريد القالب` : `${injInfo.tempC}°C · ${injInfo.pressMPa} MPa — X-Ray Melt Flow & Cooling`;
    } else if (u < 0.46) {
      const op = stageEase(u, 0.34, 0.44);
      bSideMaster.position.z = -op * 125 * MM;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * 44 * MM * op;
      });
      topLatchArmPivot.rotation.x = -op * 0.95;
      sliderTopGroup.position.set(0, 0, -op * 30 * MM);
      sliderRightGroup.position.set(0, 0, -op * 30 * MM);
      sliderLeftGroup.position.set(0, 0, -op * 30 * MM);
      moldedCaseGroup.position.z = -op * 55 * MM;
      expSlider.value = '0';
      expVal.textContent = '0%';
      stageText.textContent = lang === 'ar' ? '3/5 فتح القالب وسحب المنزلقات عبر مسامير الكام 20°' : '3/5 Mold Opening & 20° Horn-Pin Slider Retraction';
    } else if (u < 0.54) {
      const ej = stageEase(u, 0.46, 0.53);
      const ejMM = ej * 22.0;
      bSideMaster.position.z = -125 * MM;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * 44 * MM;
      });
      sliderTopGroup.position.set(0, 0, -30 * MM);
      sliderRightGroup.position.set(0, 0, -30 * MM);
      sliderLeftGroup.position.set(0, 0, -30 * MM);
      ejectorBoxGroup.position.z = ejMM * MM;
      setLifterStroke(ejMM);
      topLatchArmPivot.rotation.x = -0.95;
      setSpringCompression(ejMM);
      moldedCaseGroup.position.z = -55 * MM + ej * 30 * MM;
      stageText.textContent = lang === 'ar' ? '4/5 شوط الدفع الحقيقي 22 mm وانضغاط النوابض الحلزونية' : '4/5 Real 22.0 mm Ejection Stroke & Coil Compression';
    } else if (u < 0.61) {
      const ret = 1 - stageEase(u, 0.54, 0.60);
      const ejMM = ret * 22.0;
      bSideMaster.position.z = -125 * MM;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * 44 * MM;
      });
      sliderTopGroup.position.set(0, 0, -30 * MM);
      sliderRightGroup.position.set(0, 0, -30 * MM);
      sliderLeftGroup.position.set(0, 0, -30 * MM);
      ejectorBoxGroup.position.z = ejMM * MM;
      setLifterStroke(ejMM);
      topLatchArmPivot.rotation.x = -0.95;
      setSpringCompression(ejMM);
      moldedCaseGroup.position.z = -55 * MM + ret * 30 * MM;
      stageText.textContent = lang === 'ar' ? 'إرجاع إبر الدفع وتمدد النوابض الحلزونية...' : 'Retracting Ejector Pins & Decompressing Coils...';
    } else if (u < 0.68) {
      const op = 1 - stageEase(u, 0.61, 0.67);
      bSideMaster.position.z = -op * 125 * MM;
      safetyStrapGroup.children.forEach((child) => {
        const sDir = (child.userData.side as number) ?? 1;
        child.position.x = sDir * 44 * MM * op;
      });
      topLatchArmPivot.rotation.x = -op * 0.95;
      sliderTopGroup.position.set(0, 0, -op * 30 * MM);
      sliderRightGroup.position.set(0, 0, -op * 30 * MM);
      sliderLeftGroup.position.set(0, 0, -op * 30 * MM);
      moldedCaseGroup.position.z = -op * 55 * MM;
      stageText.textContent = lang === 'ar' ? 'إغلاق القالب ومحاذاة المنزلقات...' : 'Closing Mold & Locking Cam Sliders...';
    } else if (u < 0.86) {
      const ex = stageEase(u, 0.68, 0.84);
      applyExplode(ex);
      expSlider.value = String(Math.round(ex * 100));
      expVal.textContent = `${Math.round(ex * 100)}%`;
      stageText.textContent = lang === 'ar' ? '5/5 تفكيك تسلسلي كامل لجميع الألواح والمسامير' : '5/5 Full Sequential Disassembly — All Plates & Bolts';
    } else {
      const cl = 1 - stageEase(u, 0.86, 0.99);
      applyExplode(cl);
      expSlider.value = String(Math.round(cl * 100));
      expVal.textContent = `${Math.round(cl * 100)}%`;
      stageText.textContent = lang === 'ar' ? 'إعادة التجميع والمحاذاة على أعمدة التوجيه...' : 'Reassembling & Aligning on H7/g6 Guide Pillars...';
    }
  };

  // Start straight in exact Upmold CAD Color Engineering View with smooth looping CAD Cycle!
  applyCadColorMode(true);
  cadCycleBtn.classList.add('active');
  cadCycleBtn.textContent = lang === 'ar' ? '⏸ دورة CAD الكاملة' : '⏸ CAD Full Cycle';
  syncLanguage();
  activeStage = 0;
  camera.position.set(8.6, 4.1, 7.6);
  controls.target.set(0.0, -0.1, -1.5);
  syncStageUI();

  const onResize = () => {
    if (promoActive) {
      if (!isExporting) updatePreviewViewportSize();
      return;
    }
    const w = Math.max(1, viewport.clientWidth || window.innerWidth);
    const h = Math.max(1, viewport.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const onCinemaKeyDown = (e: KeyboardEvent) => {
    if (!promoActive || isExporting) return;
    if (e.key === 'Escape') {
      stopPromo();
    } else if (e.key === ' ' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (promoTime >= getActiveDuration() - 0.05) { promoTime = 0; lastSpokenChapterId = ''; }
      promoPlaying = !promoPlaying;
      if (promoPlaying && includeMusic) cinemaAudio?.start(true);
      syncDirectorUI();
      pokeCinemaChrome();
    }
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onCinemaKeyDown);

  let raf = 0;
  let last = performance.now();
  const animate = (now: number) => {
    if (destroyed) return;
    raf = requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;

    if (tween) {
      tween.t += dt / tween.dur;
      const k = Math.min(1, tween.t);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(tween.startPos, tween.endPos, e);
      controls.target.lerpVectors(tween.startTgt, tween.endTgt, e);
      if (k >= 1) tween = null;
    }

    if (promoActive) {
      if (!isExporting) {
        if (promoPlaying) {
          promoTime += dt;
          const activeDur = getActiveDuration();
          if (promoTime >= activeDur) {
            promoTime = activeDur;
            promoPlaying = false;
            syncDirectorUI();
            pokeCinemaChrome();
          }
          const chNow = getActiveChapterAt(promoTime);
          cinemaAudio?.onSceneTransition(chNow.id);
          speakChapter(chNow);
        }
        applyPromoFrame(promoTime);
        renderer.render(scene, camera);
        renderLiveCallouts();
      }
      return;
    } else if (cadCycleActive && activeStage === 0) {
      cadCycleTime += dt;
      applyCadCycleFrame(cadCycleTime);
    } else if (activeStage !== 0) {
      applyVideoStage(activeStage, dt);
    } else if (targetExplode > 0.001 || currentExplode > 0.001) {
      currentExplode = THREE.MathUtils.lerp(currentExplode, targetExplode, Math.min(1, dt * 6));
      if (Math.abs(currentExplode - targetExplode) < 0.0005) currentExplode = targetExplode;
      applyExplode(currentExplode);
      moldedCaseGroup.visible = true;
      resetInjectionVisuals();
      progFill.style.width = `${Math.round(currentExplode * 100)}%`;
    }

    controls.update();
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(animate);

  return () => {
    destroyed = true;
    finishRecording();
    if (exportDownloadUrl) URL.revokeObjectURL(exportDownloadUrl);
    if (exportDownloadUrl2) URL.revokeObjectURL(exportDownloadUrl2);
    cinemaAudio?.stop();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    window.clearTimeout(chromeHideTimer);
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onCinemaKeyDown);
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    controls.dispose();
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    styleEl.remove();
    root.remove();
  };
}
