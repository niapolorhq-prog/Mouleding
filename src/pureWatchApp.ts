import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MechanicalCaliber } from './physics/MechanicalCaliber';

/**
 * NIAPOLOR AM-01 — Abdelkader Bahri Edition
 * Precision Pure Three.js Reconstruction (1 Three.js unit = 10 mm -> MM = 0.1)
 */
const MM = 0.1;

type Lang = 'ar' | 'en';
type PresetId = 'hero' | 'dial' | 'side' | 'back' | 'strap' | 'exploded';

interface CameraPreset {
  id: PresetId;
  pos: [number, number, number];
  target: [number, number, number];
  label: { ar: string; en: string };
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'hero', pos: [0, 0.3, 18.6], target: [0, -0.25, 0], label: { ar: 'رئيسي', en: 'Hero' } },
  { id: 'dial', pos: [0, 0, 10.2], target: [0, 0, 0.25], label: { ar: 'الواجهة', en: 'Front Dial' } },
  { id: 'side', pos: [-11.4, 1.55, 3.8], target: [0, 0.05, 0], label: { ar: 'الجانب', en: 'Side Profile' } },
  { id: 'back', pos: [0, 0.2, -12.6], target: [0, -0.1, -0.38], label: { ar: 'الخلف', en: 'Exhibition Caseback' } },
  { id: 'strap', pos: [5.2, -1.6, -10.8], target: [0, -4.9, -1.65], label: { ar: 'السوار والمشبك', en: 'Strap & Clasp' } },
  { id: 'exploded', pos: [13.2, 4.0, 13.8], target: [0, 0, 0.7], label: { ar: 'تفكيك', en: 'Exploded' } },
];

const UI_COPY = {
  ar: {
    subtitle: 'تصميم عبد القادر بحري • توربيون طائر',
    explode: 'تفكيك',
    reassemble: 'تجميع',
    simulation: 'المحاكاة',
    explorer: 'المستكشف',
    pause: 'إيقاف',
    play: 'تشغيل',
    autoRotate: 'دوران تلقائي',
    downloadHtml: 'HTML مستقل',
    langToggle: 'EN',
    speed: 'السرعة',
    cinema: 'فيلم إعلاني',
  },
  en: {
    subtitle: 'Designed by Abdelkader Bahri • Flying Tourbillon',
    explode: 'Explode',
    reassemble: 'Assemble',
    simulation: 'Simulation',
    explorer: 'Explorer',
    pause: 'Pause',
    play: 'Resume',
    autoRotate: 'Auto-Rotate',
    downloadHtml: 'Standalone HTML',
    langToggle: 'عربي',
    speed: 'Speed',
    cinema: 'Cinema Ad',
  },
} as const;

// Exact 8 octagonal vertex screw angles flanking each cardinal axis (11, 1, 2, 4, 5, 7, 8, 10)
const OCT_SCREW_DEGS = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5];

// ---------------------------------------------------------------------------
// PROCEDURAL CANVAS TEXTURES
// ---------------------------------------------------------------------------
function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  aniso: number,
  rx = 1,
  ry = 1
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = rx > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = ry > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = Math.min(aniso || 4, 16);
  t.needsUpdate = true;
  return t;
}

function drawArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  r: number,
  centerAngle: number,
  spacingRad: number,
  invertBottom = false
): void {
  const chars = Array.from(text);
  const widths = chars.map((ch) => Math.max(ctx.measureText('I').width * 0.65, ctx.measureText(ch).width));
  const totalPx = widths.reduce((a, b) => a + b, 0);
  const totalArc = (totalPx + spacingRad * r * Math.max(0, chars.length - 1)) / r;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let cursor = invertBottom ? centerAngle + totalArc * 0.5 : centerAngle - totalArc * 0.5;
  for (let i = 0; i < chars.length; i++) {
    const chArc = widths[i] / r;
    const angle = invertBottom ? cursor - chArc * 0.5 : cursor + chArc * 0.5;
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    ctx.rotate(invertBottom ? angle - Math.PI * 0.5 : angle + Math.PI * 0.5);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
    cursor += (invertBottom ? -1 : 1) * (chArc + spacingRad);
  }
}

function createTextures(aniso: number) {
  let seed = 4201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const disposables: THREE.Texture[] = [];
  const reg = (t: THREE.CanvasTexture) => {
    disposables.push(t);
    return t;
  };

  // 1. Deep dark studio backdrop (#0A0A0C with subtle warm amber center glow)
  const [bgC, bgCtx] = makeCanvas(1024, 1024);
  bgCtx.fillStyle = '#0A0A0C';
  bgCtx.fillRect(0, 0, 1024, 1024);
  const bgG = bgCtx.createRadialGradient(512, 512, 36, 512, 512, 480);
  bgG.addColorStop(0, 'rgba(255, 140, 66, 0.10)');
  bgG.addColorStop(0.32, 'rgba(110, 52, 18, 0.06)');
  bgG.addColorStop(0.68, 'rgba(18, 12, 10, 0.03)');
  bgG.addColorStop(1, 'rgba(10, 10, 12, 0)');
  bgCtx.fillStyle = bgG;
  bgCtx.fillRect(0, 0, 1024, 1024);
  const backdrop = reg(finalizeTex(bgC, true, aniso));

  // 2. Grade 5 Titanium (#9e9fa2 warm neutral silver-grey with crisp horizontal brushing)
  const [tiC, tiCtx] = makeCanvas(512, 512);
  const [tiB, tiBCtx] = makeCanvas(512, 512);
  const [tiR, tiRCtx] = makeCanvas(512, 512);
  tiCtx.fillStyle = '#9e9fa2';
  tiCtx.fillRect(0, 0, 512, 512);
  tiBCtx.fillStyle = '#808080';
  tiBCtx.fillRect(0, 0, 512, 512);
  tiRCtx.fillStyle = '#4e4e4e';
  tiRCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) {
    const wave = Math.sin(y * 0.28) * 8;
    const d = Math.floor((rand() - 0.5) * 28 + wave);
    const v = Math.max(124, Math.min(206, 160 + d));
    tiCtx.fillStyle = `rgb(${v + 1},${v},${v - 1})`;
    tiCtx.fillRect(0, y, 512, 1);

    const bv = Math.max(70, Math.min(194, 128 + Math.floor((rand() - 0.5) * 54)));
    tiBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    tiBCtx.fillRect(0, y, 512, 1);

    const rv = 64 + Math.floor(rand() * 28);
    tiRCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    tiRCtx.fillRect(0, y, 512, 1);

    if (rand() > 0.5) {
      tiCtx.fillStyle = rand() > 0.48 ? 'rgba(238,236,232,0.18)' : 'rgba(54,52,50,0.15)';
      tiCtx.fillRect(rand() * 512, y, 80 + rand() * 200, 1);
    }
  }
  const titaniumMap = reg(finalizeTex(tiC, true, aniso, 2, 2));
  const titaniumBump = reg(finalizeTex(tiB, false, aniso, 2, 2));
  const titaniumRough = reg(finalizeTex(tiR, false, aniso, 2, 2));

  // 3. Vertical brushed titanium for top/bottom integrated lugs
  const [tiVC, tiVCtx] = makeCanvas(512, 512);
  tiVCtx.save();
  tiVCtx.translate(256, 256);
  tiVCtx.rotate(Math.PI / 2);
  tiVCtx.drawImage(tiC, -256, -256);
  tiVCtx.restore();
  const titaniumVertMap = reg(finalizeTex(tiVC, true, aniso, 1, 1));

  // 4. Forged Carbon (deep obsidian matrix with crisp marbled charcoal-slate flakes)
  const [fcC, fcCtx] = makeCanvas(512, 512);
  const [fcB, fcBCtx] = makeCanvas(512, 512);
  fcCtx.fillStyle = '#0e0f12';
  fcCtx.fillRect(0, 0, 512, 512);
  fcBCtx.fillStyle = '#707070';
  fcBCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 780; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const ang = rand() * Math.PI * 2;
    const rx = 12 + rand() * 42;
    const ry = 3 + rand() * 12;
    const s = rand();
    const cv = s > 0.82 ? 78 + Math.floor(rand() * 24) : s > 0.48 ? 38 + Math.floor(rand() * 16) : 10 + Math.floor(rand() * 10);
    const drawFlake = (ctx: CanvasRenderingContext2D, fill: string) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.62, -ry * 0.25);
      ctx.quadraticCurveTo(0, -ry * 1.15, rx * 0.72, -ry * 0.14);
      ctx.quadraticCurveTo(rx * 0.24, ry * 0.92, -rx * 0.52, ry * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawFlake(fcCtx, `rgba(${cv},${cv + 1},${cv + 4},0.68)`);
    const bv = 92 + Math.floor(s * 84);
    drawFlake(fcBCtx, `rgba(${bv},${bv},${bv},0.52)`);
  }
  const forgedCarbonMap = reg(finalizeTex(fcC, true, aniso, 2, 2));
  const forgedCarbonBump = reg(finalizeTex(fcB, false, aniso, 2, 2));

  // 5. Fine diamond-knurl rubber texture for strap (matching 1798229636745.jpg)
  const [dwC, dwCtx] = makeCanvas(256, 256);
  const [dwB, dwBCtx] = makeCanvas(256, 256);
  dwCtx.fillStyle = '#0e0e10';
  dwCtx.fillRect(0, 0, 256, 256);
  dwBCtx.fillStyle = '#404040';
  dwBCtx.fillRect(0, 0, 256, 256);
  const st = 12;
  for (let y = -st; y < 256 + st; y += st) {
    for (let x = -st; x < 256 + st; x += st) {
      const off = (Math.round(y / st) % 2 === 0) ? 0 : st * 0.5;
      const cx = x + off;
      const cy = y;
      const g = dwCtx.createLinearGradient(cx - 4, cy - 4, cx + 4, cy + 4);
      g.addColorStop(0, '#2a2c31');
      g.addColorStop(0.5, '#191a1d');
      g.addColorStop(1, '#09090b');
      dwCtx.fillStyle = g;
      dwCtx.beginPath();
      dwCtx.moveTo(cx, cy - st * 0.42);
      dwCtx.lineTo(cx + st * 0.42, cy);
      dwCtx.lineTo(cx, cy + st * 0.42);
      dwCtx.lineTo(cx - st * 0.42, cy);
      dwCtx.closePath();
      dwCtx.fill();

      dwBCtx.fillStyle = '#dadada';
      dwBCtx.beginPath();
      dwBCtx.moveTo(cx, cy - st * 0.34);
      dwBCtx.lineTo(cx + st * 0.34, cy);
      dwBCtx.lineTo(cx, cy + st * 0.34);
      dwBCtx.lineTo(cx - st * 0.34, cy);
      dwBCtx.closePath();
      dwBCtx.fill();
    }
  }
  const weaveMap = reg(finalizeTex(dwC, true, aniso, 2, 4));
  const weaveBump = reg(finalizeTex(dwB, false, aniso, 2, 4));

  // 6. Dark sloped minute-track rehaut strip (U: 0..1 around circumference, V: 0 inner .. 1 outer)
  const [rhC, rhCtx] = makeCanvas(2048, 128);
  rhCtx.fillStyle = '#181a1f';
  rhCtx.fillRect(0, 0, 2048, 128);
  for (let i = 0; i < 60; i++) {
    const x = (i / 60) * 2048;
    const isH = i % 5 === 0;
    rhCtx.fillStyle = isH ? '#f6f7f9' : 'rgba(235, 238, 242, 0.76)';
    const w = isH ? 10 : 4;
    const y0 = isH ? 10 : 28;
    rhCtx.fillRect(x - w * 0.5, y0, w, 114 - y0);
  }
  const rehautMap = reg(finalizeTex(rhC, true, aniso, 1, 1));
  rehautMap.wrapS = THREE.RepeatWrapping;

  // 7. Dial upper curved bridge plaque: "NIAPOLOR" (brushed light titanium with crisp dark letters)
  const [dtC, dtCtx] = makeCanvas(1024, 220);
  dtCtx.fillStyle = '#a4a6aa';
  dtCtx.fillRect(0, 0, 1024, 220);
  for (let y = 0; y < 220; y += 2) {
    dtCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(20,20,22,0.05)';
    dtCtx.fillRect(0, y, 1024, 1);
  }
  dtCtx.fillStyle = '#141518';
  dtCtx.font = '800 124px "Plus Jakarta Sans", sans-serif';
  dtCtx.textAlign = 'center';
  dtCtx.textBaseline = 'middle';
  dtCtx.fillText('NIAPOLOR', 512, 114);
  const dialTopMap = reg(finalizeTex(dtC, true, aniso));

  // 8. Dial lower curved plaque: "DESIGNED BY / ABDELKADER BAHRI"
  const [dbC, dbCtx] = makeCanvas(1024, 256);
  dbCtx.fillStyle = '#a4a6aa';
  dbCtx.fillRect(0, 0, 1024, 256);
  for (let y = 0; y < 256; y += 2) {
    dbCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(20,20,22,0.05)';
    dbCtx.fillRect(0, y, 1024, 1);
  }
  dbCtx.strokeStyle = 'rgba(20,22,26,0.45)';
  dbCtx.lineWidth = 6;
  dbCtx.strokeRect(10, 10, 1004, 236);
  dbCtx.fillStyle = '#16181c';
  dbCtx.textAlign = 'center';
  dbCtx.textBaseline = 'middle';
  dbCtx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  dbCtx.fillText('DESIGNED BY', 512, 62);
  dbCtx.font = '800 66px "Plus Jakarta Sans", sans-serif';
  dbCtx.fillText('ABDELKADER BAHRI', 512, 138);
  dbCtx.fillStyle = '#252930';
  dbCtx.font = '700 32px "JetBrains Mono", monospace';
  dbCtx.fillText('TUNISIA MADE', 512, 206);
  const dialBottomMap = reg(finalizeTex(dbC, true, aniso));

  // 9. Left flank italic signature: "Abdelkader Bahri"
  const [sfC, sfCtx] = makeCanvas(1024, 256);
  sfCtx.fillStyle = '#9fa1a5';
  sfCtx.fillRect(0, 0, 1024, 256);
  for (let y = 0; y < 256; y += 2) {
    sfCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(20,20,22,0.06)';
    sfCtx.fillRect(0, y, 1024, 1);
  }
  sfCtx.fillStyle = '#14161a';
  sfCtx.font = 'italic 700 108px "Cinzel", "Plus Jakarta Sans", serif';
  sfCtx.textAlign = 'center';
  sfCtx.textBaseline = 'middle';
  sfCtx.fillText('Abdelkader Bahri', 512, 134);
  const flankSigMap = reg(finalizeTex(sfC, true, aniso));

  // 10. Exhibition caseback circular brushed titanium ring with exact reference engraving (clean bottom gap)
  const [cbC, cbCtx] = makeCanvas(1024, 1024);
  cbCtx.fillStyle = '#a4a6aa';
  cbCtx.fillRect(0, 0, 1024, 1024);
  for (let r = 100; r < 512; r += 2) {
    cbCtx.strokeStyle = r % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(18,20,24,0.06)';
    cbCtx.lineWidth = 1.6;
    cbCtx.beginPath();
    cbCtx.arc(512, 512, r, 0, Math.PI * 2);
    cbCtx.stroke();
  }
  cbCtx.strokeStyle = 'rgba(20,22,26,0.58)';
  cbCtx.lineWidth = 6;
  cbCtx.beginPath();
  cbCtx.arc(512, 512, 340, 0, Math.PI * 2);
  cbCtx.stroke();
  cbCtx.beginPath();
  cbCtx.arc(512, 512, 496, 0, Math.PI * 2);
  cbCtx.stroke();

  cbCtx.fillStyle = '#111317';
  cbCtx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  drawArcText(
    cbCtx,
    'TUNISIA MADE • TOURBILLON MOVEMENT • TITANIUM GRADE 5 • SAPPHIRE CRYSTAL • 50M • EDITION 01/01',
    512,
    512,
    420,
    -Math.PI * 0.5,
    0.0085,
    false
  );
  const casebackRingMap = reg(finalizeTex(cbC, true, aniso));

  // 11. Caseback top flat land: NIAPOLOR / AM-01 (transparent edge so zero seam box!)
  const [cbtC, cbtCtx] = makeCanvas(512, 160);
  cbtCtx.clearRect(0, 0, 512, 160);
  cbtCtx.fillStyle = '#14161a';
  cbtCtx.textAlign = 'center';
  cbtCtx.textBaseline = 'middle';
  cbtCtx.font = '800 72px "Plus Jakarta Sans", sans-serif';
  cbtCtx.fillText('NIAPOLOR', 256, 58);
  cbtCtx.font = '700 46px "Plus Jakarta Sans", sans-serif';
  cbtCtx.fillText('AM-01', 256, 122);
  const cbTopMap = reg(finalizeTex(cbtC, true, aniso));

  // 12. Caseback bottom flat land: DESIGNED BY / ABDELKADER BAHRI (transparent edge so zero seam box!)
  const [cbbC, cbbCtx] = makeCanvas(512, 160);
  cbbCtx.clearRect(0, 0, 512, 160);
  cbbCtx.fillStyle = '#14161a';
  cbbCtx.textAlign = 'center';
  cbbCtx.textBaseline = 'middle';
  cbbCtx.font = '700 34px "Plus Jakarta Sans", sans-serif';
  cbbCtx.fillText('DESIGNED BY', 256, 56);
  cbbCtx.font = '800 42px "Plus Jakarta Sans", sans-serif';
  cbbCtx.fillText('ABDELKADER BAHRI', 256, 114);
  const cbBotMap = reg(finalizeTex(cbbC, true, aniso));

  // 13. Clasp stepped engraved plaque (matching 1798229636745.jpg)
  const [clC, clCtx] = makeCanvas(768, 768);
  clCtx.fillStyle = '#a0a2a6';
  clCtx.fillRect(0, 0, 768, 768);
  for (let y = 0; y < 768; y += 2) {
    clCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(18,20,24,0.05)';
    clCtx.fillRect(0, y, 768, 1);
  }
  // Stepped bevel border
  clCtx.strokeStyle = 'rgba(24,26,30,0.45)';
  clCtx.lineWidth = 10;
  clCtx.strokeRect(36, 48, 696, 672);
  // Horizontal divider seam matching reference folding clasp
  clCtx.fillStyle = 'rgba(22,24,28,0.38)';
  clCtx.fillRect(50, 444, 668, 10);
  clCtx.fillStyle = 'rgba(255,255,255,0.22)';
  clCtx.fillRect(50, 454, 668, 6);
  clCtx.fillStyle = '#121316';
  clCtx.textAlign = 'center';
  clCtx.textBaseline = 'middle';
  clCtx.font = '800 108px "Plus Jakarta Sans", sans-serif';
  clCtx.fillText('NIAPOLOR', 384, 215);
  clCtx.font = '700 84px "Plus Jakarta Sans", sans-serif';
  clCtx.fillText('AM-01', 384, 345);
  clCtx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  clCtx.fillText('DESIGNED BY', 384, 548);
  clCtx.font = '800 50px "Plus Jakarta Sans", sans-serif';
  clCtx.fillText('ABDELKADER BAHRI', 384, 622);
  const claspMap = reg(finalizeTex(clC, true, aniso));

  // 14. Matte rubber micro-grain bump
  const [rbC, rbCtx] = makeCanvas(256, 256);
  rbCtx.fillStyle = '#808080';
  rbCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 2) {
      const v = 128 + Math.floor((rand() - 0.5) * 24);
      rbCtx.fillStyle = `rgb(${v},${v},${v})`;
      rbCtx.fillRect(x, y, 2, 2);
    }
  }
  const rubberBump = reg(finalizeTex(rbC, false, aniso, 2, 4));

  return {
    backdrop,
    titaniumMap,
    titaniumVertMap,
    titaniumBump,
    titaniumRough,
    forgedCarbonMap,
    forgedCarbonBump,
    weaveMap,
    weaveBump,
    rehautMap,
    dialTopMap,
    dialBottomMap,
    flankSigMap,
    casebackRingMap,
    cbTopMap,
    cbBotMap,
    claspMap,
    rubberBump,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

// ---------------------------------------------------------------------------
// GEOMETRY BUILDERS (exact mm * MM, always outward winding!)
// ---------------------------------------------------------------------------
function makeOctagonShape(outerRmm: number, cornerStretch = 1.04): THREE.Shape {
  const r = outerRmm * MM;
  const c = r * 0.41421356 * cornerStretch;
  const pts: [number, number][] = [
    [-c, r],
    [c, r],
    [r, c],
    [r, -c],
    [c, -r],
    [-c, -r],
    [-r, -c],
    [-r, c],
  ];
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return s;
}

/**
 * Full architectural integrated octagonal watch case silhouette matching 1798229625384 & 1798229687054:
 * - Solid tapered upper & lower lug blocks (width ±13 -> ±11.6 at y = ±25.8 mm)
 * - 4 integrated diagonal corner ear bars framing crisp open trapezoidal architectural windows
 * - Symmetrical protruding flank bumpers at 9 o'clock (signature) and 3 o'clock (crown guard)
 */
function makeCaseBodyShape(includeWindows = true): THREE.Shape {
  const pts: [number, number][] = [
    [-11.8, 25.8],
    [11.8, 25.8],
    [16.2, 24.4],
    [22.4, 13.0],
    [22.4, 8.6],
    [24.4, 6.2],
    [24.4, -6.2],
    [22.4, -8.6],
    [22.4, -13.0],
    [16.2, -24.4],
    [11.8, -25.8],
    [-11.8, -25.8],
    [-16.2, -24.4],
    [-22.4, -13.0],
    [-22.4, -8.6],
    [-24.4, -6.2],
    [-24.4, 6.2],
    [-22.4, 8.6],
    [-22.4, 13.0],
    [-16.2, 24.4],
  ];
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? s.moveTo(x * MM, y * MM) : s.lineTo(x * MM, y * MM)));
  s.closePath();

  // Central movement bore (R 16.2 mm)
  const bore = new THREE.Path();
  bore.absarc(0, 0, 16.2 * MM, 0, Math.PI * 2, true);
  s.holes.push(bore);

  if (includeWindows) {
    // 4 clean trapezoidal corner windows matching front & back reference photos closely
    const winQ1: [number, number][] = [
      [13.6, 22.8],
      [15.6, 22.1],
      [20.1, 13.7],
      [19.2, 11.4],
      [16.8, 13.8],
      [13.1, 19.6],
    ];
    [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].forEach(([sx, sy]) => {
      const p = new THREE.Path();
      const ordered = sx * sy < 0 ? [...winQ1].reverse() : winQ1;
      ordered.forEach(([x, y], i) =>
        i === 0 ? p.moveTo(sx * x * MM, sy * y * MM) : p.lineTo(sx * x * MM, sy * y * MM)
      );
      p.closePath();
      s.holes.push(p);
    });
  }
  return s;
}

function makeGearGeometry(teeth: number, modMm: number, thickMm: number, spokes = 5): THREE.ExtrudeGeometry {
  const m = modMm * MM;
  const pitchR = (m * teeth) * 0.5;
  const outerR = pitchR + m * 0.9;
  const rootR = Math.max(0.02, pitchR - m * 1.1);
  const step = (Math.PI * 2) / teeth;

  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts: [number, number][] = [
      [Math.cos(a - step * 0.5) * rootR, Math.sin(a - step * 0.5) * rootR],
      [Math.cos(a - step * 0.34) * rootR, Math.sin(a - step * 0.34) * rootR],
      [Math.cos(a - step * 0.2) * outerR, Math.sin(a - step * 0.2) * outerR],
      [Math.cos(a + step * 0.2) * outerR, Math.sin(a + step * 0.2) * outerR],
      [Math.cos(a + step * 0.34) * rootR, Math.sin(a + step * 0.34) * rootR],
    ];
    pts.forEach(([x, y], k) => (i === 0 && k === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  }
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, Math.max(0.03, pitchR * 0.16), 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const hubR = pitchR * 0.32;
  const innerRimR = rootR - m * 2.0;
  if (spokes > 0 && innerRimR - hubR > 0.04) {
    const sec = (Math.PI * 2) / spokes;
    for (let s = 0; s < spokes; s++) {
      const a0 = s * sec + 0.16;
      const a1 = (s + 1) * sec - 0.16;
      if (a1 <= a0 + 0.08) continue;
      const h = new THREE.Path();
      h.moveTo(Math.cos(a0 + 0.05) * hubR, Math.sin(a0 + 0.05) * hubR);
      for (let k = 0; k <= 8; k++) {
        const a = a0 + (a1 - a0) * (k / 8);
        h.lineTo(Math.cos(a) * innerRimR, Math.sin(a) * innerRimR);
      }
      for (let k = 8; k >= 0; k--) {
        const a = a0 + 0.05 + (a1 - a0 - 0.1) * (k / 8);
        h.lineTo(Math.cos(a) * hubR, Math.sin(a) * hubR);
      }
      h.closePath();
      shape.holes.push(h);
    }
  }

  const depth = Math.max(0.01, thickMm * MM - 0.006);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  g.translate(0, 0, -depth * 0.5);
  g.computeVertexNormals();
  return g;
}

function makeHexScrewGeom(headDiamMm: number, thickMm: number): THREE.ExtrudeGeometry {
  const outerR = (headDiamMm * 0.5) * MM;
  const shape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const hex = new THREE.Path();
  for (let i = 5; i >= 0; i--) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * outerR * 0.56;
    const y = Math.sin(a) * outerR * 0.56;
    if (i === 5) hex.moveTo(x, y);
    else hex.lineTo(x, y);
  }
  hex.closePath();
  shape.holes.push(hex);

  const depth = Math.max(0.01, thickMm * MM - 0.006);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  g.translate(0, 0, -depth * 0.5);
  g.computeVertexNormals();
  return g;
}

/**
 * Official NIAPOLOR 3D Logo — 9-part precision sculpted geometry traced from 1798282390587_6a426fa6.jpg
 * Includes: sharp left chevron leg & peak, sweeping right arrow shaft + barbs, upper & lower halo crescents
 * with secondary inner slivers, flanking upper & lower speed blades, and inner return accent.
 */
function makeNiapolorNGeometry(widthMm: number, heightMm: number, depthMm: number): THREE.ExtrudeGeometry {
  // 1. Left Chevron Leg + Peak + Rounded Return Valley
  const leftLeg = new THREE.Shape();
  leftLeg.moveTo(-0.90, -0.52);
  leftLeg.bezierCurveTo(-0.74, -0.34, -0.58, -0.10, -0.44, 0.14);
  leftLeg.bezierCurveTo(-0.34, 0.31, -0.26, 0.42, -0.19, 0.42);
  leftLeg.bezierCurveTo(-0.12, 0.42, -0.05, 0.24, 0.04, 0.02);
  leftLeg.lineTo(0.08, -0.10);
  leftLeg.quadraticCurveTo(0.01, -0.18, -0.08, -0.15);
  leftLeg.bezierCurveTo(-0.16, -0.01, -0.22, 0.14, -0.27, 0.18);
  leftLeg.bezierCurveTo(-0.34, 0.02, -0.46, -0.24, -0.60, -0.40);
  leftLeg.quadraticCurveTo(-0.72, -0.50, -0.90, -0.52);
  leftLeg.closePath();

  // 2. Right Sweeping Arrow Shaft + Sharp Arrowhead with Upper & Lower Barbs
  const rightArrow = new THREE.Shape();
  rightArrow.moveTo(-0.14, -0.19);
  rightArrow.bezierCurveTo(-0.04, -0.22, 0.04, -0.22, 0.12, -0.16);
  rightArrow.bezierCurveTo(0.24, 0.02, 0.38, 0.24, 0.56, 0.38);
  rightArrow.lineTo(0.51, 0.45);
  rightArrow.quadraticCurveTo(0.72, 0.53, 0.90, 0.56);
  rightArrow.quadraticCurveTo(0.84, 0.35, 0.72, 0.18);
  rightArrow.lineTo(0.66, 0.27);
  rightArrow.bezierCurveTo(0.46, 0.09, 0.28, -0.18, 0.14, -0.32);
  rightArrow.bezierCurveTo(0.01, -0.41, -0.08, -0.33, -0.14, -0.19);
  rightArrow.closePath();

  // 3. Upper Outer Circular Crescent Arc
  const upperArc = new THREE.Shape();
  upperArc.moveTo(-0.54, 0.02);
  upperArc.bezierCurveTo(-0.50, 0.34, -0.26, 0.55, 0.02, 0.53);
  upperArc.quadraticCurveTo(0.18, 0.51, 0.29, 0.41);
  upperArc.quadraticCurveTo(0.14, 0.47, 0.00, 0.46);
  upperArc.bezierCurveTo(-0.22, 0.44, -0.41, 0.28, -0.54, 0.02);
  upperArc.closePath();

  // 4. Upper Inner Twin Sliver
  const upperInner = new THREE.Shape();
  upperInner.moveTo(-0.46, 0.16);
  upperInner.bezierCurveTo(-0.36, 0.35, -0.18, 0.45, 0.02, 0.44);
  upperInner.quadraticCurveTo(0.12, 0.43, 0.21, 0.37);
  upperInner.quadraticCurveTo(0.08, 0.40, -0.02, 0.39);
  upperInner.bezierCurveTo(-0.18, 0.38, -0.34, 0.30, -0.46, 0.16);
  upperInner.closePath();

  // 5. Lower Outer Circular Crescent Arc
  const lowerArc = new THREE.Shape();
  lowerArc.moveTo(-0.40, -0.31);
  lowerArc.bezierCurveTo(-0.24, -0.50, 0.02, -0.56, 0.24, -0.44);
  lowerArc.quadraticCurveTo(0.36, -0.37, 0.46, -0.23);
  lowerArc.quadraticCurveTo(0.33, -0.32, 0.20, -0.38);
  lowerArc.bezierCurveTo(0.02, -0.46, -0.18, -0.44, -0.40, -0.31);
  lowerArc.closePath();

  // 6. Lower Inner Twin Sliver
  const lowerInner = new THREE.Shape();
  lowerInner.moveTo(-0.28, -0.37);
  lowerInner.bezierCurveTo(-0.14, -0.46, 0.04, -0.46, 0.18, -0.39);
  lowerInner.quadraticCurveTo(0.02, -0.42, -0.10, -0.41);
  lowerInner.quadraticCurveTo(-0.20, -0.40, -0.28, -0.37);
  lowerInner.closePath();

  // 7. Upper Flanking Speed Blade (hugging top of right arrow shaft)
  const upperBlade = new THREE.Shape();
  upperBlade.moveTo(0.18, 0.06);
  upperBlade.bezierCurveTo(0.28, 0.24, 0.42, 0.39, 0.56, 0.47);
  upperBlade.quadraticCurveTo(0.45, 0.35, 0.34, 0.20);
  upperBlade.quadraticCurveTo(0.25, 0.10, 0.18, 0.06);
  upperBlade.closePath();

  // 8. Lower Flanking Speed Blade (sweeping under right arrow shaft)
  const lowerBlade = new THREE.Shape();
  lowerBlade.moveTo(0.22, -0.40);
  lowerBlade.bezierCurveTo(0.36, -0.26, 0.50, -0.02, 0.66, 0.22);
  lowerBlade.quadraticCurveTo(0.56, 0.00, 0.42, -0.22);
  lowerBlade.quadraticCurveTo(0.32, -0.34, 0.22, -0.40);
  lowerBlade.closePath();

  // 9. Inner Lower-Left Return Blade
  const innerReturn = new THREE.Shape();
  innerReturn.moveTo(-0.44, -0.27);
  innerReturn.lineTo(-0.34, -0.06);
  innerReturn.lineTo(-0.29, -0.10);
  innerReturn.lineTo(-0.38, -0.29);
  innerReturn.closePath();

  const depth = depthMm * MM;
  const g = new THREE.ExtrudeGeometry(
    [leftLeg, rightArrow, upperArc, upperInner, lowerArc, lowerInner, upperBlade, lowerBlade, innerReturn],
    {
      depth,
      bevelEnabled: true,
      bevelThickness: Math.min(0.014, depth * 0.34),
      bevelSize: 0.012,
      bevelSegments: 4,
      curveSegments: 28,
    }
  );
  // Normalize native span (~1.80 x 1.12) to exact requested widthMm x heightMm
  const uvAttr = g.attributes.uv;
  if (uvAttr) {
    for (let i = 0; i < uvAttr.count; i++) {
      const u = (uvAttr.getX(i) + 0.90) / 1.80;
      const v = (uvAttr.getY(i) + 0.56) / 1.12;
      uvAttr.setXY(i, Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v)));
    }
    uvAttr.needsUpdate = true;
  }
  g.scale((widthMm * MM) / 1.80, (heightMm * MM) / 1.12, 1);
  g.translate(0, 0, -depth * 0.5);
  g.computeVertexNormals();
  return g;
}

function makeCurvedArcPlaque(
  innerRmm: number,
  outerRmm: number,
  centerAngle: number,
  spanRad: number,
  invertBottom = false
): THREE.BufferGeometry {
  const segs = 40;
  const rIn = innerRmm * MM;
  const rOut = outerRmm * MM;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = invertBottom ? centerAngle - spanRad * 0.5 + spanRad * t : centerAngle + spanRad * 0.5 - spanRad * t;
    pos.push(Math.cos(a) * rOut, Math.sin(a) * rOut, 0);
    pos.push(Math.cos(a) * rIn, Math.sin(a) * rIn, 0);
    if (invertBottom) uv.push(t, 0, t, 1);
    else uv.push(t, 1, t, 0);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    if (invertBottom) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeHandGeom(lengthMm: number, tailMm: number, baseWmm: number, tipWmm: number, thickMm: number, openWindow = true) {
  const L = lengthMm * MM;
  const tail = tailMm * MM;
  const bw = baseWmm * MM;
  const tw = tipWmm * MM;
  const shape = new THREE.Shape();
  shape.moveTo(-bw * 0.36, -tail);
  shape.lineTo(bw * 0.36, -tail);
  shape.lineTo(bw * 0.58, 0);
  shape.lineTo(tw * 0.8, L * 0.86);
  shape.lineTo(0, L);
  shape.lineTo(-tw * 0.8, L * 0.86);
  shape.lineTo(-bw * 0.58, 0);
  shape.closePath();

  if (openWindow) {
    const h = new THREE.Path();
    h.moveTo(-bw * 0.25, L * 0.16);
    h.lineTo(bw * 0.25, L * 0.16);
    h.lineTo(tw * 0.44, L * 0.8);
    h.lineTo(-tw * 0.44, L * 0.8);
    h.closePath();
    shape.holes.push(h);
  }
  const d = thickMm * MM;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: d * 0.35,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  g.translate(0, 0, -d * 0.5);
  g.computeVertexNormals();
  return g;
}

function makeConicalRehautGeom(rInMm: number, rOutMm: number, zInMm: number, zOutMm: number, segs = 96): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rIn = rInMm * MM;
  const rOut = rOutMm * MM;
  const zIn = zInMm * MM;
  const zOut = zOutMm * MM;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = -Math.PI * 0.5 - t * Math.PI * 2;
    const cx = Math.cos(a);
    const cy = Math.sin(a);
    pos.push(cx * rIn, cy * rIn, zIn);
    pos.push(cx * rOut, cy * rOut, zOut);
    uv.push(t, 0, t, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeHandLumeGeom(lengthMm: number, baseWmm: number, tipWmm: number, thickMm: number): THREE.ExtrudeGeometry {
  const L = lengthMm * MM;
  const bw = baseWmm * MM;
  const tw = tipWmm * MM;
  const shape = new THREE.Shape();
  shape.moveTo(-bw * 0.24, L * 0.17);
  shape.lineTo(bw * 0.24, L * 0.17);
  shape.lineTo(tw * 0.42, L * 0.79);
  shape.lineTo(-tw * 0.42, L * 0.79);
  shape.closePath();
  const d = thickMm * MM;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: false,
  });
  g.translate(0, 0, -d * 0.5);
  g.computeVertexNormals();
  return g;
}

/**
 * Shared parametric strap arc evaluator so the rubber body, curved diamond-knurl panels,
 * upper strap orange "N" logo, and folding clasp all conform seamlessly with ZERO air gaps!
 */
const STRAP_R = 32 * MM;
const STRAP_START_Y = 24.2 * MM;

function evalStrapFrame(sign: 1 | -1, t: number, lengthMm: number) {
  const arcSpan = (lengthMm * MM) / STRAP_R;
  const a = t * arcSpan;
  const sinA = Math.sin(a);
  const cosA = Math.cos(a);
  return {
    a,
    by: sign * (STRAP_START_Y + sinA * STRAP_R),
    bz: -1.1 * MM - (1 - cosA) * STRAP_R,
    ny: sign * sinA,
    nz: cosA,
    w: (26.2 + (20.8 - 26.2) * Math.pow(t, 0.78)) * MM,
    thick: (4.8 + (3.0 - 4.8) * t) * MM,
  };
}

/**
 * Curved vulcanized rubber strap matching 1798229636745.jpg:
 * - Watertight solid (capped at both t=0 and t=1)
 * - Raised outer shoulder rails + twin deep longitudinal grooves
 * - Central diamond-textured spine
 * - 3 pairs of trapezoidal recessed cutouts on shoulders
 * - 3 centered rectangular tongue holes visible below the folding clasp on lower strap
 */
function makeStrapHalfGeom(sign: 1 | -1, lengthMm: number): THREE.BufferGeometry {
  const segsLen = 68;
  const segsW = 28;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const getPt = (t: number, u: number, face: 'top' | 'bot'): [number, number, number] => {
    const f = evalStrapFrame(sign, t, lengthMm);
    const ef = Math.abs(u * 2 - 1); // 0 center .. 1 edge
    const tClamped = (t * lengthMm) / 36; // normalized detail scale across 42/56mm

    let relief = 0;
    // Twin deep recessed longitudinal channels separating central panel from outer side rails
    if (ef > 0.36 && ef < 0.48) relief -= 0.058;
    // Raised central spine step
    if (ef <= 0.36) relief += 0.028;
    // Raised outer beveled bumper rails
    if (ef >= 0.82) relief += 0.018;

    // 3 pairs of trapezoidal recessed cutouts on shoulders
    if (ef > 0.54 && ef < 0.78 && tClamped > 0.14 && tClamped < 0.74) {
      const slotT = (tClamped - 0.14) / (0.60 / 3);
      const frac = slotT % 1;
      if (frac > 0.24 && frac < 0.72) relief -= 0.085;
    }

    // 3 centered rectangular adjustment holes on the lower strap tongue (clearly visible below clasp!)
    if (sign === -1 && ef < 0.16 && t > 0.68 && t < 0.94) {
      const slotT = (t - 0.68) / (0.26 / 3);
      const frac = slotT % 1;
      if (frac > 0.24 && frac < 0.76) relief -= 0.19;
    }

    const offset = face === 'top' ? f.thick * 0.5 + relief : -f.thick * 0.5;
    return [(u * 2 - 1) * f.w * 0.5, f.by + f.ny * offset, f.bz + f.nz * offset];
  };

  const addGrid = (face: 'top' | 'bot', flip: boolean) => {
    const base = pos.length / 3;
    for (let i = 0; i <= segsLen; i++) {
      const t = i / segsLen;
      for (let j = 0; j <= segsW; j++) {
        const u = j / segsW;
        pos.push(...getPt(t, u, face));
        uv.push(u, t);
      }
    }
    const stride = segsW + 1;
    for (let i = 0; i < segsLen; i++) {
      for (let j = 0; j < segsW; j++) {
        const a = base + i * stride + j;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (!flip) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  };
  addGrid('top', sign === -1);
  addGrid('bot', sign === 1);

  const stitch = (u: number, flip: boolean) => {
    const base = pos.length / 3;
    for (let i = 0; i <= segsLen; i++) {
      const t = i / segsLen;
      pos.push(...getPt(t, u, 'top'), ...getPt(t, u, 'bot'));
      uv.push(0, t, 1, t);
    }
    for (let i = 0; i < segsLen; i++) {
      const a = base + i * 2;
      if (!flip) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  stitch(0, sign === -1);
  stitch(1, sign === 1);

  const addCap = (t: number, flip: boolean) => {
    const capBase = pos.length / 3;
    for (let j = 0; j <= segsW; j++) {
      const u = j / segsW;
      pos.push(...getPt(t, u, 'top'), ...getPt(t, u, 'bot'));
      uv.push(u, 0, u, 1);
    }
    for (let j = 0; j < segsW; j++) {
      const a = capBase + j * 2;
      if (!flip) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  addCap(0, sign === 1);
  addCap(1, sign === -1);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Conforming curved diamond-knurl weave inlay strip directly hugging the strap arc (zero air gap!)
 */
function makeStrapWeavePanelGeom(
  sign: 1 | -1,
  lengthMm: number,
  t0: number,
  t1: number,
  halfFracMin: number,
  halfFracMax: number,
  liftMm = 0.28
): THREE.BufferGeometry {
  const segsLen = 28;
  const segsW = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let side = 0; side < 2; side++) {
    const mult = side === 0 ? -1 : 1;
    const base = pos.length / 3;
    for (let i = 0; i <= segsLen; i++) {
      const lt = i / segsLen;
      const t = t0 + (t1 - t0) * lt;
      const f = evalStrapFrame(sign, t, lengthMm);
      const offset = f.thick * 0.5 + liftMm * MM;
      for (let j = 0; j <= segsW; j++) {
        const lu = j / segsW;
        const frac = halfFracMin + (halfFracMax - halfFracMin) * lu;
        const x = mult * frac * f.w * 0.5;
        pos.push(x, f.by + f.ny * offset, f.bz + f.nz * offset);
        uv.push(lu * 0.5 + (side === 1 ? 0.5 : 0), lt);
      }
    }
    const stride = segsW + 1;
    const flip = (sign === -1) !== (side === 0);
    for (let i = 0; i < segsLen; i++) {
      for (let j = 0; j < segsW; j++) {
        const a = base + i * stride + j;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (!flip) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
    if (halfFracMin === 0 && side === 1) break;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// PURE THREE.JS APP BOOTSTRAP
// ---------------------------------------------------------------------------
interface PureWatchOptions {
  onOpenCinema?: (lang: Lang) => void;
  onSwitchModel?: (model: 'am01' | 'am03' | 'cm01', lang: Lang) => void;
  initialLang?: Lang;
  onDirectorReady?: (adapter: {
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
      key:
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
        | 'casebackEngraving',
      width: number,
      height: number
    ): { x: number; y: number } | null;
  }) => void;
}

function showWatchErrorCard(container: HTMLElement, message: string, isContextLost = false): void {
  const existing = container.querySelector('[data-niap-error]');
  if (existing) {
    existing.remove();
  }
  const card = document.createElement('div');
  card.setAttribute('data-niap-error', '1');
  card.dir = 'rtl';
  card.style.cssText = [
    'position:absolute',
    'inset:0',
    'z-index:50',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:20px',
    'background:rgba(10,10,12,0.96)',
    'color:#f1f3f6',
    'font-family:"Cairo","Plus Jakarta Sans",sans-serif',
    'text-align:center',
    'box-sizing:border-box',
  ].join(';');

  const inner = document.createElement('div');
  inner.style.cssText = 'max-width:420px;width:100%;background:#121318;border:1px solid rgba(255,140,66,0.35);border-radius:14px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.6);';

  const h = document.createElement('h2');
  h.textContent = isContextLost ? 'توقف العرض ثلاثي الأبعاد مؤقتاً' : 'تعذر تشغيل العرض ثلاثي الأبعاد';
  h.style.cssText = 'margin:0 0 8px;font-size:16px;font-weight:700;color:#FF9233;';

  const p = document.createElement('p');
  p.textContent = isContextLost
    ? 'استهلك المتصفح ذاكرة الرسوميات (WebGL). أغلق التبويبات غير المستخدمة ثم أعد التحميل.'
    : 'حدث خطأ أثناء تهيئة WebGL على هذا المتصفح. أغلق التبويبات الإضافية أو أعد التحميل.';
  p.style.cssText = 'margin:0 0 12px;font-size:13px;line-height:1.6;color:#cbd1dc;';

  const detail = document.createElement('pre');
  detail.dir = 'ltr';
  detail.textContent = message.slice(0, 260);
  detail.style.cssText = 'margin:0 0 14px;padding:8px 10px;border-radius:8px;background:#09090c;border:1px solid rgba(255,255,255,0.08);font-size:11px;color:#9aa3b2;white-space:pre-wrap;word-break:break-word;text-align:left;';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap;';

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.textContent = 'إعادة التحميل';
  reloadBtn.style.cssText = 'cursor:pointer;border:1px solid rgba(255,140,66,0.6);background:#FF8000;color:#0a0a0c;font-weight:700;border-radius:8px;padding:8px 14px;font-size:12px;font-family:inherit;';
  reloadBtn.onclick = () => window.location.reload();

  const htmlLink = document.createElement('a');
  htmlLink.href = '/niapolor-am01.html';
  htmlLink.textContent = 'فتح النسخة المستقلة';
  htmlLink.style.cssText = 'text-decoration:none;border:1px solid rgba(255,255,255,0.2);background:#1a1c22;color:#f1f3f6;font-weight:600;border-radius:8px;padding:8px 14px;font-size:12px;';

  actions.append(reloadBtn, htmlLink);
  inner.append(h, p, detail, actions);
  card.appendChild(inner);
  container.appendChild(card);
}

export function mountPureWatchApp(container: HTMLElement, options?: PureWatchOptions): () => void {
  try {
    return mountPureWatchAppCore(container, options);
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error('[NIAPOLOR AM-01] Failed to initialize 3D scene:', err);
    showWatchErrorCard(container, msg, false);
    return () => {
      const card = container.querySelector('[data-niap-error]');
      if (card) card.remove();
    };
  }
}

function mountPureWatchAppCore(container: HTMLElement, options?: PureWatchOptions): () => void {
  container.innerHTML = '';
  container.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;background:#0a0a0c;color:#f1f3f6;font-family:"Cairo","Plus Jakarta Sans",sans-serif;';

  const viewport = document.createElement('div');
  viewport.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:grab;';
  container.appendChild(viewport);

  let renderer: THREE.WebGLRenderer;
  const rendererAttempts: THREE.WebGLRendererParameters[] = [
    { antialias: true, alpha: false, powerPreference: 'high-performance' },
    { antialias: true, alpha: false, powerPreference: 'default' },
    { antialias: false, alpha: false, powerPreference: 'default' },
  ];
  let lastGlErr: unknown = null;
  let created: THREE.WebGLRenderer | null = null;
  for (const opts of rendererAttempts) {
    try {
      created = new THREE.WebGLRenderer(opts);
      break;
    } catch (e) {
      lastGlErr = e;
    }
  }
  if (!created) {
    throw lastGlErr instanceof Error ? lastGlErr : new Error('WebGL context could not be created');
  }
  renderer = created;

  const isCompactMobile = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 600;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompactMobile ? 1.75 : 2));
  renderer.setSize(viewport.clientWidth || window.innerWidth, viewport.clientHeight || window.innerHeight);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  viewport.appendChild(renderer.domElement);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    showWatchErrorCard(container, 'WebGL context lost (webglcontextlost)', true);
  };
  const onContextRestored = () => {
    const card = container.querySelector('[data-niap-error]');
    if (card) card.remove();
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

  const tex = createTextures(renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  scene.background = tex.backdrop;

  let envRT: THREE.WebGLRenderTarget | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(new RoomEnvironment(), 0.03);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.88;
    pmrem.dispose();
  } catch (e) {
    console.warn('[NIAPOLOR AM-01] PMREM environment fallback:', e);
  }

  const aspect = (viewport.clientWidth || window.innerWidth) / Math.max(1, viewport.clientHeight || window.innerHeight);
  const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 200);
  const initDist = aspect < 0.85 ? 18.6 * (0.9 / Math.max(0.48, aspect)) : 18.6;
  camera.position.set(0, 0.3, Math.min(30, initDist));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 4;
  controls.maxDistance = 36;
  controls.target.set(0, -0.25, 0);
  controls.update();

  // Deep dramatic luxury lighting: strong directional key + warm amber rim, low ambient/fill
  const keyLight = new THREE.DirectionalLight('#f6f8fc', 3.2);
  keyLight.position.set(-10, 14, 15);
  keyLight.castShadow = true;
  const shadowSize = isCompactMobile || renderer.capabilities.maxTextureSize < 2048 ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 42;
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 9;
  keyLight.shadow.camera.bottom = -9;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.015;
  keyLight.shadow.radius = 3;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#FF8C42', 2.9);
  rimLight.position.set(12, 4, -12);
  scene.add(rimLight);

  const amberKiss = new THREE.PointLight('#FF8C42', 1.1, 18, 2);
  amberKiss.position.set(6.5, 3.2, 5.4);
  scene.add(amberKiss);

  const fillLight = new THREE.DirectionalLight('#c4ccd9', 0.38);
  fillLight.position.set(10, -2, 12);
  scene.add(fillLight);

  const backFill = new THREE.DirectionalLight('#d0d6e0', 0.72);
  backFill.position.set(-4, 6, -14);
  scene.add(backFill);

  scene.add(new THREE.HemisphereLight('#8c96a6', '#24140a', 0.2));

  // --- Shared PBR Materials (deep high-contrast luxury palette matching reference renders) ---
  // Calibrated color multipliers against canvas textures so final surface reads hit exact target tones
  const matTitanium = new THREE.MeshPhysicalMaterial({
    color: '#a6abb2',
    map: tex.titaniumMap,
    bumpMap: tex.titaniumBump,
    bumpScale: 0.011,
    roughnessMap: tex.titaniumRough,
    metalness: 0.92,
    roughness: 0.28,
    clearcoat: 0.2,
    envMapIntensity: 1.35,
  });
  const matTiVert = new THREE.MeshPhysicalMaterial({
    color: '#a6abb2',
    map: tex.titaniumVertMap,
    bumpMap: tex.titaniumBump,
    bumpScale: 0.011,
    roughnessMap: tex.titaniumRough,
    metalness: 0.92,
    roughness: 0.28,
    clearcoat: 0.2,
    envMapIntensity: 1.35,
  });
  const matTiPolished = new THREE.MeshPhysicalMaterial({
    color: '#9aa0a8',
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.34,
    envMapIntensity: 1.5,
  });
  const matBridgeSilver = new THREE.MeshPhysicalMaterial({
    color: '#525760',
    map: tex.titaniumMap,
    bumpMap: tex.titaniumBump,
    bumpScale: 0.008,
    metalness: 0.88,
    roughness: 0.3,
    envMapIntensity: 1.2,
  });
  const matDarkAnthracite = new THREE.MeshPhysicalMaterial({
    color: '#181a1f',
    metalness: 0.82,
    roughness: 0.38,
    envMapIntensity: 0.75,
  });
  const matGasket = new THREE.MeshStandardMaterial({
    color: '#0a0a0c',
    roughness: 0.9,
    metalness: 0.03,
  });
  const matCarbon = new THREE.MeshPhysicalMaterial({
    color: '#46484c',
    map: tex.forgedCarbonMap,
    bumpMap: tex.forgedCarbonBump,
    bumpScale: 0.02,
    metalness: 0.15,
    roughness: 0.48,
    clearcoat: 0.38,
    envMapIntensity: 0.55,
  });
  const matGoldGear = new THREE.MeshPhysicalMaterial({
    color: '#D97A2B',
    metalness: 0.95,
    roughness: 0.2,
    envMapIntensity: 1.45,
  });
  // Rich brushed metallic copper/rose-gold gradient (#D97A2B) for Y-rotor & orange emblems
  const [ogC, ogCtx] = makeCanvas(256, 256);
  const ogGrad = ogCtx.createLinearGradient(0, 0, 256, 256);
  ogGrad.addColorStop(0, '#f29f4b');
  ogGrad.addColorStop(0.38, '#D97A2B');
  ogGrad.addColorStop(0.74, '#b85c16');
  ogGrad.addColorStop(1, '#7a3507');
  ogCtx.fillStyle = ogGrad;
  ogCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    ogCtx.fillStyle = y % 4 === 0 ? 'rgba(255,215,165,0.08)' : 'rgba(40,12,0,0.09)';
    ogCtx.fillRect(0, y, 256, 1);
  }
  const orangeMetalMap = finalizeTex(ogC, true, renderer.capabilities.getMaxAnisotropy());

  const matRotorOrange = new THREE.MeshPhysicalMaterial({
    color: '#D97A2B',
    map: orangeMetalMap,
    emissive: '#3a1800',
    emissiveIntensity: 0.16,
    metalness: 0.95,
    roughness: 0.2,
    clearcoat: 0.55,
    envMapIntensity: 1.5,
  });
  const matOrangeLogo = new THREE.MeshPhysicalMaterial({
    color: '#FF8000',
    emissive: '#FF8000',
    emissiveIntensity: 0.8,
    metalness: 0.45,
    roughness: 0.18,
    clearcoat: 0.9,
    envMapIntensity: 1.4,
  });
  const matSteelGear = new THREE.MeshPhysicalMaterial({
    color: '#8d949e',
    metalness: 0.94,
    roughness: 0.2,
    envMapIntensity: 1.35,
  });
  const matRuby = new THREE.MeshPhysicalMaterial({
    color: '#9B1050',
    emissive: '#780b3c',
    emissiveIntensity: 0.45,
    metalness: 0.12,
    roughness: 0.06,
    clearcoat: 1.0,
  });
  const matBlued = new THREE.MeshPhysicalMaterial({
    color: '#1652c2',
    emissive: '#06205a',
    emissiveIntensity: 0.25,
    metalness: 0.92,
    roughness: 0.16,
    clearcoat: 0.5,
    envMapIntensity: 1.4,
  });
  const matLume = new THREE.MeshStandardMaterial({
    color: '#FF8000',
    emissive: '#FF8000',
    emissiveIntensity: 0.8,
    roughness: 0.22,
  });
  const matSapphire = new THREE.MeshPhysicalMaterial({
    color: '#b8c8dc',
    metalness: 0.0,
    roughness: 0.02,
    ior: 1.77,
    reflectivity: 0.9,
    clearcoat: 0.65,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const matRubber = new THREE.MeshStandardMaterial({
    color: '#111111',
    roughness: 0.9,
    metalness: 0.03,
    bumpMap: tex.rubberBump,
    bumpScale: 0.015,
    envMapIntensity: 0.35,
  });
  const matWeave = new THREE.MeshStandardMaterial({
    color: '#6e7278',
    map: tex.weaveMap,
    bumpMap: tex.weaveBump,
    bumpScale: 0.04,
    roughness: 0.72,
    metalness: 0.14,
    envMapIntensity: 0.45,
  });
  const matDarkCavity = new THREE.MeshStandardMaterial({
    color: '#060607',
    roughness: 0.96,
    metalness: 0.04,
  });

  // --- Scene Graph ---
  const watchRoot = new THREE.Group();
  watchRoot.name = 'watchRoot';
  scene.add(watchRoot);

  const caseGroup = new THREE.Group(); caseGroup.name = 'caseGroup';
  const crownGroup = new THREE.Group(); crownGroup.name = 'crownGroup';
  const bezelGroup = new THREE.Group(); bezelGroup.name = 'bezelGroup';
  const dialGroup = new THREE.Group(); dialGroup.name = 'dialGroup';
  const movementGroup = new THREE.Group(); movementGroup.name = 'movementGroup';
  const handsGroup = new THREE.Group(); handsGroup.name = 'handsGroup';
  const crystalGroup = new THREE.Group(); crystalGroup.name = 'crystalGroup';
  const casebackGroup = new THREE.Group(); casebackGroup.name = 'casebackGroup';
  const strapGroup = new THREE.Group(); strapGroup.name = 'strapGroup';
  const claspGroup = new THREE.Group(); claspGroup.name = 'claspGroup';
  const springBarTop = new THREE.Group(); springBarTop.name = 'springBarTop';
  const springBarBot = new THREE.Group(); springBarBot.name = 'springBarBot';

  watchRoot.add(caseGroup, crownGroup, bezelGroup, dialGroup, movementGroup, handsGroup, crystalGroup, casebackGroup, springBarTop, springBarBot, strapGroup, claspGroup);

  const dummy = new THREE.Object3D();

  // =========================================================================
  // 1. INTEGRATED CASE GROUP (Octagonal body + 4 real corner ear windows + vertical lugs + flank + crown)
  // =========================================================================
  const caseBodyGeom = new THREE.ExtrudeGeometry(makeCaseBodyShape(true), {
    depth: 5.4 * MM,
    bevelEnabled: true,
    bevelThickness: 0.35 * MM,
    bevelSize: 0.25 * MM,
    bevelSegments: 3,
    curveSegments: 64,
  });
  caseBodyGeom.translate(0, 0, -2.7 * MM);
  const caseBody = new THREE.Mesh(caseBodyGeom, matTitanium);
  caseBody.position.z = 0.0 * MM;
  caseBody.castShadow = true;
  caseBody.receiveShadow = true;
  caseGroup.add(caseBody);

  // Dark inner movement liner wall + stepped Grade 5 Ti inner movement spacer ring
  const linerGeom = new THREE.CylinderGeometry(16.15 * MM, 16.15 * MM, 6.2 * MM, 64, 1, true);
  linerGeom.rotateX(Math.PI / 2);
  const liner = new THREE.Mesh(linerGeom, matDarkCavity);
  liner.position.z = 0.0 * MM;
  const spacerShape = new THREE.Shape();
  spacerShape.absarc(0, 0, 16.18 * MM, 0, Math.PI * 2, false);
  const spacerHole = new THREE.Path();
  spacerHole.absarc(0, 0, 15.55 * MM, 0, Math.PI * 2, true);
  spacerShape.holes.push(spacerHole);
  const spacerGeom = new THREE.ExtrudeGeometry(spacerShape, { depth: 4.2 * MM, bevelEnabled: false, curveSegments: 64 });
  spacerGeom.translate(0, 0, -2.1 * MM);
  const spacerRing = new THREE.Mesh(spacerGeom, matDarkAnthracite);
  caseGroup.add(liner, spacerRing);

  // Vertical-brushed integrated lug end-blocks at 12 & 6 with flush outer width (±11.8 mm) and interlocking strap notch
  const lugEndShape = new THREE.Shape();
  lugEndShape.moveTo(-12.6 * MM, 0);
  lugEndShape.lineTo(12.6 * MM, 0);
  lugEndShape.lineTo(11.8 * MM, 5.2 * MM);
  lugEndShape.lineTo(5.2 * MM, 5.2 * MM);
  lugEndShape.lineTo(5.2 * MM, 3.2 * MM);
  lugEndShape.lineTo(-5.2 * MM, 3.2 * MM);
  lugEndShape.lineTo(-5.2 * MM, 5.2 * MM);
  lugEndShape.lineTo(-11.8 * MM, 5.2 * MM);
  lugEndShape.closePath();
  const lugEndGeom = new THREE.ExtrudeGeometry(lugEndShape, {
    depth: 5.0 * MM,
    bevelEnabled: true,
    bevelThickness: 0.22 * MM,
    bevelSize: 0.16 * MM,
    bevelSegments: 2,
  });
  lugEndGeom.translate(0, 0, -2.5 * MM);
  [1, -1].forEach((s) => {
    const endBlock = new THREE.Mesh(lugEndGeom, matTiVert);
    endBlock.position.set(0, s * 20.6 * MM, 0.2 * MM);
    if (s === -1) endBlock.rotation.z = Math.PI;
    endBlock.castShadow = true;
    endBlock.receiveShadow = true;
    caseGroup.add(endBlock);
  });

  // 4 side lug hex screws seated flush on the outer lug shoulder walls (not floating in corner windows!)
  const sideScrewCollarGeom = new THREE.CylinderGeometry(1.45 * MM, 1.45 * MM, 0.55 * MM, 16);
  sideScrewCollarGeom.rotateZ(Math.PI / 2);
  const sideScrewGeom = makeHexScrewGeom(2.2, 0.72);
  const sideCollars = new THREE.InstancedMesh(sideScrewCollarGeom, matDarkAnthracite, 4);
  const sideScrews = new THREE.InstancedMesh(sideScrewGeom, matTiPolished, 4);
  [
    [12.35, 22.8],
    [-12.35, 22.8],
    [12.35, -22.8],
    [-12.35, -22.8],
  ].forEach(([lx, ly], i) => {
    dummy.position.set(lx * MM, ly * MM, 0.12 * MM);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    sideCollars.setMatrixAt(i, dummy.matrix);

    dummy.position.set((lx + (lx > 0 ? 0.26 : -0.26)) * MM, ly * MM, 0.12 * MM);
    dummy.rotation.set(0, lx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
    dummy.updateMatrix();
    sideScrews.setMatrixAt(i, dummy.matrix);
  });
  sideCollars.instanceMatrix.needsUpdate = true;
  sideScrews.instanceMatrix.needsUpdate = true;
  sideCollars.computeBoundingSphere();
  sideScrews.computeBoundingSphere();
  caseGroup.add(sideCollars, sideScrews);

  // Machined polished steel quick-release lug spring bars / thru-pins locking straps to outer hex screws
  ([
    [1, springBarTop],
    [-1, springBarBot],
  ] as [1 | -1, THREE.Group][]).forEach(([s, barGrp]) => {
    const shaftGeom = new THREE.CylinderGeometry(0.62 * MM, 0.62 * MM, 24.4 * MM, 16);
    shaftGeom.rotateZ(Math.PI / 2);
    const shaft = new THREE.Mesh(shaftGeom, matSteelGear);
    const colGeom = new THREE.CylinderGeometry(0.95 * MM, 0.95 * MM, 1.4 * MM, 16);
    colGeom.rotateZ(Math.PI / 2);
    const colL = new THREE.Mesh(colGeom, matTiPolished);
    colL.position.x = -11.4 * MM;
    const colR = new THREE.Mesh(colGeom, matTiPolished);
    colR.position.x = 11.4 * MM;
    const midSleeveGeom = new THREE.CylinderGeometry(0.84 * MM, 0.84 * MM, 9.8 * MM, 16);
    midSleeveGeom.rotateZ(Math.PI / 2);
    const midSleeve = new THREE.Mesh(midSleeveGeom, matDarkAnthracite);
    barGrp.add(shaft, colL, colR, midSleeve);
    barGrp.position.set(0, s * 22.8 * MM, 0.12 * MM);
  });

  // Left flank (-X): recessed architectural pocket framed by beveled titanium rails + flush engraved signature
  const railShape = new THREE.Shape();
  railShape.moveTo(-6.2 * MM, -0.45 * MM);
  railShape.lineTo(6.2 * MM, -0.45 * MM);
  railShape.lineTo(5.6 * MM, 0.45 * MM);
  railShape.lineTo(-5.6 * MM, 0.45 * MM);
  railShape.closePath();
  const railGeom = new THREE.ExtrudeGeometry(railShape, {
    depth: 0.36 * MM,
    bevelEnabled: true,
    bevelThickness: 0.06 * MM,
    bevelSize: 0.06 * MM,
    bevelSegments: 2,
  });
  railGeom.translate(0, 0, -0.18 * MM);
  [-2.05, 2.05].forEach((rz) => {
    const rail = new THREE.Mesh(railGeom, matTiPolished);
    rail.rotation.set(0, -Math.PI * 0.5, Math.PI * 0.5);
    rail.position.set(-24.42 * MM, 0, rz * MM);
    caseGroup.add(rail);
  });
  const flankGrp = new THREE.Group();
  flankGrp.position.set(-24.46 * MM, 0, 0.08 * MM);
  flankGrp.rotation.y = -Math.PI * 0.5;
  flankGrp.rotation.z = Math.PI * 0.5;
  const flankPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(11.4 * MM, 3.1 * MM),
    new THREE.MeshPhysicalMaterial({
      color: '#a6abb2',
      map: tex.flankSigMap,
      metalness: 0.84,
      roughness: 0.28,
      envMapIntensity: 1.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  flankPlate.position.z = 0.04 * MM;
  flankGrp.add(flankPlate);
  caseGroup.add(flankGrp);

  // Beveled stepped flank bumper rails flanking crown side (+X, fits cleanly inside y=±12.4)
  [-2.05, 2.05].forEach((rz) => {
    const rRail = new THREE.Mesh(railGeom, matTiPolished);
    rRail.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.5);
    rRail.position.set(24.42 * MM, 0, rz * MM);
    caseGroup.add(rRail);
  });

  // Machined recessed crown tube bore on the 3 o'clock case flank
  const boreGeom = new THREE.CylinderGeometry(1.65 * MM, 1.65 * MM, 1.2 * MM, 24);
  boreGeom.rotateZ(Math.PI / 2);
  const crownBore = new THREE.Mesh(boreGeom, matDarkCavity);
  crownBore.position.set(24.15 * MM, 0, 0.15 * MM);
  caseGroup.add(crownBore);

  // Sculpted angular crown guard cheeks (+X) + deeply fluted crown with 3D recessed dish & orange "N" cap
  const cgTopShape = new THREE.Shape();
  cgTopShape.moveTo(0, 3.8 * MM);
  cgTopShape.lineTo(2.4 * MM, 4.6 * MM);
  cgTopShape.lineTo(2.8 * MM, 7.6 * MM);
  cgTopShape.lineTo(0, 9.6 * MM);
  cgTopShape.closePath();
  const cgTopGeom = new THREE.ExtrudeGeometry(cgTopShape, {
    depth: 4.8 * MM,
    bevelEnabled: true,
    bevelThickness: 0.16 * MM,
    bevelSize: 0.12 * MM,
    bevelSegments: 2,
  });
  cgTopGeom.translate(0, 0, -2.4 * MM);

  const cgBotShape = new THREE.Shape();
  cgBotShape.moveTo(0, -9.6 * MM);
  cgBotShape.lineTo(2.8 * MM, -7.6 * MM);
  cgBotShape.lineTo(2.4 * MM, -4.6 * MM);
  cgBotShape.lineTo(0, -3.8 * MM);
  cgBotShape.closePath();
  const cgBotGeom = new THREE.ExtrudeGeometry(cgBotShape, {
    depth: 4.8 * MM,
    bevelEnabled: true,
    bevelThickness: 0.16 * MM,
    bevelSize: 0.12 * MM,
    bevelSegments: 2,
  });
  cgBotGeom.translate(0, 0, -2.4 * MM);

  [cgTopGeom, cgBotGeom].forEach((geom) => {
    const cg = new THREE.Mesh(geom, matTitanium);
    cg.position.set(22.6 * MM, 0, 0.15 * MM);
    cg.castShadow = true;
    caseGroup.add(cg);
  });

  // Dedicated Crown Group (threaded tube + Viton O-ring gasket + steel winding stem + fluted crown + upright N cap)
  const crownTubeGeom = new THREE.CylinderGeometry(1.52 * MM, 1.52 * MM, 2.4 * MM, 24);
  crownTubeGeom.rotateZ(Math.PI / 2);
  const crownTube = new THREE.Mesh(crownTubeGeom, matTiPolished);
  crownTube.position.set(23.55 * MM, 0, 0.15 * MM);

  const crownGasket = new THREE.Mesh(new THREE.TorusGeometry(1.56 * MM, 0.18 * MM, 12, 28), matGasket);
  crownGasket.rotation.y = Math.PI / 2;
  crownGasket.position.set(23.85 * MM, 0, 0.15 * MM);

  const windingStemGeom = new THREE.CylinderGeometry(0.42 * MM, 0.42 * MM, 13.4 * MM, 16);
  windingStemGeom.rotateZ(Math.PI / 2);
  const windingStem = new THREE.Mesh(windingStemGeom, matSteelGear);
  windingStem.position.set(18.2 * MM, 0, 0.15 * MM);

  const clutchPinionGeom = new THREE.CylinderGeometry(1.12 * MM, 1.12 * MM, 1.8 * MM, 12);
  clutchPinionGeom.rotateZ(Math.PI / 2);
  const clutchPinion = new THREE.Mesh(clutchPinionGeom, matSteelGear);
  clutchPinion.position.set(12.2 * MM, 0, 0.15 * MM);

  crownGroup.add(crownTube, crownGasket, windingStem, clutchPinion);

  const crownPivot = new THREE.Group();
  crownPivot.position.set(25.2 * MM, 0, 0.15 * MM);
  const crownBodyGeom = new THREE.CylinderGeometry(3.85 * MM, 4.05 * MM, 3.2 * MM, 32);
  crownBodyGeom.rotateZ(Math.PI / 2);
  crownPivot.add(new THREE.Mesh(crownBodyGeom, matDarkAnthracite));

  const fluteGeom = new THREE.BoxGeometry(2.85 * MM, 0.72 * MM, 0.62 * MM);
  const flutes = new THREE.InstancedMesh(fluteGeom, matTiPolished, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    dummy.position.set(0, Math.cos(a) * 3.92 * MM, Math.sin(a) * 3.92 * MM);
    dummy.rotation.set(a, 0, 0);
    dummy.updateMatrix();
    flutes.setMatrixAt(i, dummy.matrix);
  }
  flutes.instanceMatrix.needsUpdate = true;
  flutes.computeBoundingSphere();
  crownPivot.add(flutes);

  // 3D beveled outer crown cap collar & recessed dish (never vanishes from oblique angles!)
  const capCollarShape = new THREE.Shape();
  capCollarShape.absarc(0, 0, 3.96 * MM, 0, Math.PI * 2, false);
  const capCollarHole = new THREE.Path();
  capCollarHole.absarc(0, 0, 2.72 * MM, 0, Math.PI * 2, true);
  capCollarShape.holes.push(capCollarHole);
  const capCollarGeom = new THREE.ExtrudeGeometry(capCollarShape, {
    depth: 0.45 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
    curveSegments: 36,
  });
  const capCollar = new THREE.Mesh(capCollarGeom, matTiPolished);
  capCollar.rotation.y = Math.PI / 2;
  capCollar.position.x = 1.42 * MM;

  const capFloorGeom = new THREE.CylinderGeometry(2.74 * MM, 2.74 * MM, 0.24 * MM, 32);
  capFloorGeom.rotateZ(Math.PI / 2);
  const capFloor = new THREE.Mesh(capFloorGeom, matDarkCavity);
  capFloor.position.x = 1.56 * MM;

  const crownN = new THREE.Mesh(makeNiapolorNGeometry(4.2, 2.65, 0.52), matOrangeLogo);
  crownN.rotation.y = Math.PI / 2;
  crownN.position.x = 1.66 * MM;
  crownPivot.add(capCollar, capFloor, crownN);
  crownGroup.add(crownPivot);

  // =========================================================================
  // 2. BEZEL GROUP (Octagonal Ti frame + Forged Carbon inlay + 8 hex screws in bosses!)
  // =========================================================================
  const bezelShape = makeOctagonShape(21.6);
  const bezelHole = new THREE.Path();
  bezelHole.absarc(0, 0, 19.3 * MM, 0, Math.PI * 2, true);
  bezelShape.holes.push(bezelHole);
  const bezelGeom = new THREE.ExtrudeGeometry(bezelShape, {
    depth: 1.55 * MM,
    bevelEnabled: true,
    bevelThickness: 0.25 * MM,
    bevelSize: 0.22 * MM,
    bevelSegments: 3,
    curveSegments: 72,
  });
  bezelGeom.translate(0, 0, -0.775 * MM);
  const bezelMesh = new THREE.Mesh(bezelGeom, matTitanium);
  bezelMesh.position.z = 3.85 * MM;
  bezelMesh.castShadow = true;
  bezelMesh.receiveShadow = true;
  bezelGroup.add(bezelMesh);

  // Forged carbon inlay ring between bright titanium outer bezel & inner rehaut rim
  const cbShape = new THREE.Shape();
  cbShape.absarc(0, 0, 19.55 * MM, 0, Math.PI * 2, false);
  const cbHole = new THREE.Path();
  cbHole.absarc(0, 0, 16.5 * MM, 0, Math.PI * 2, true);
  cbShape.holes.push(cbHole);
  const cbGeom = new THREE.ExtrudeGeometry(cbShape, {
    depth: 1.3 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
    curveSegments: 72,
  });
  cbGeom.translate(0, 0, -0.65 * MM);
  const carbonBezel = new THREE.Mesh(cbGeom, matCarbon);
  carbonBezel.position.z = 3.92 * MM;
  bezelGroup.add(carbonBezel);

  // Inner bright chamfered titanium bezel collar framing the crystal (R 16.2..16.75)
  const innerCollarShape = new THREE.Shape();
  innerCollarShape.absarc(0, 0, 16.82 * MM, 0, Math.PI * 2, false);
  const innerCollarHole = new THREE.Path();
  innerCollarHole.absarc(0, 0, 16.15 * MM, 0, Math.PI * 2, true);
  innerCollarShape.holes.push(innerCollarHole);
  const innerCollarGeom = new THREE.ExtrudeGeometry(innerCollarShape, {
    depth: 0.8 * MM,
    bevelEnabled: true,
    bevelThickness: 0.14 * MM,
    bevelSize: 0.1 * MM,
    bevelSegments: 2,
    curveSegments: 72,
  });
  innerCollarGeom.translate(0, 0, -0.4 * MM);
  const innerCollar = new THREE.Mesh(innerCollarGeom, matTiPolished);
  innerCollar.position.z = 4.38 * MM;
  bezelGroup.add(innerCollar);

  // 8 machined titanium hex screw bosses + 8 recessed hex screws at exact octagon vertex angles!
  const bossGeom = new THREE.CylinderGeometry(2.1 * MM, 2.25 * MM, 0.9 * MM, 6);
  bossGeom.rotateX(Math.PI / 2);
  const bezelBosses = new THREE.InstancedMesh(bossGeom, matTitanium, 8);
  const hexScrewGeom = makeHexScrewGeom(3.2, 0.95);
  const bezelScrews = new THREE.InstancedMesh(hexScrewGeom, matTiPolished, 8);
  OCT_SCREW_DEGS.forEach((deg, i) => {
    const a = THREE.MathUtils.degToRad(deg);
    const rx = Math.cos(a) * 19.35 * MM;
    const ry = Math.sin(a) * 19.35 * MM;
    dummy.position.set(rx, ry, 4.55 * MM);
    dummy.rotation.set(0, 0, a + Math.PI / 6);
    dummy.updateMatrix();
    bezelBosses.setMatrixAt(i, dummy.matrix);

    dummy.position.set(rx, ry, 4.82 * MM);
    dummy.rotation.set(0, 0, a);
    dummy.updateMatrix();
    bezelScrews.setMatrixAt(i, dummy.matrix);
  });
  bezelBosses.instanceMatrix.needsUpdate = true;
  bezelScrews.instanceMatrix.needsUpdate = true;
  bezelBosses.computeBoundingSphere();
  bezelScrews.computeBoundingSphere();
  bezelGroup.add(bezelBosses, bezelScrews);

  // =========================================================================
  // 3. FRONT SKELETON DIAL (Conical rehaut, wishbone bridges, mainplate depth, zero hand clipping!)
  // =========================================================================
  // Outer slim anthracite retaining ring (R 15.1..16.2)
  const outerDialShape = new THREE.Shape();
  outerDialShape.absarc(0, 0, 16.2 * MM, 0, Math.PI * 2, false);
  const outerDialHole = new THREE.Path();
  outerDialHole.absarc(0, 0, 15.15 * MM, 0, Math.PI * 2, true);
  outerDialShape.holes.push(outerDialHole);
  const outerDialGeom = new THREE.ExtrudeGeometry(outerDialShape, {
    depth: 0.9 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
    curveSegments: 72,
  });
  outerDialGeom.translate(0, 0, -0.45 * MM);
  const outerDialRing = new THREE.Mesh(outerDialGeom, matDarkAnthracite);
  outerDialRing.position.z = 3.0 * MM;
  dialGroup.add(outerDialRing);

  // Conical 3D sloped minute-track rehaut chapter ring (R 14.9..16.22, rising z 3.35 -> 4.52)
  const rehaut = new THREE.Mesh(
    makeConicalRehautGeom(14.9, 16.22, 3.35, 4.52, 96),
    new THREE.MeshStandardMaterial({ map: tex.rehautMap, roughness: 0.42, metalness: 0.22, side: THREE.DoubleSide })
  );
  dialGroup.add(rehaut);

  // Symmetrical brushed silver-titanium radiating architectural skeleton bridges matching 1798229625384.jpg
  const bridgeAngles = [28, 62, 118, 152, 208, 240, 300, 332];
  const spokeShape = new THREE.Shape();
  spokeShape.moveTo(-0.78 * MM, 2.2 * MM);
  spokeShape.lineTo(0.78 * MM, 2.2 * MM);
  spokeShape.quadraticCurveTo(0.9 * MM, 7.2 * MM, 1.32 * MM, 14.9 * MM);
  spokeShape.lineTo(-1.32 * MM, 14.9 * MM);
  spokeShape.quadraticCurveTo(-0.9 * MM, 7.2 * MM, -0.78 * MM, 2.2 * MM);
  spokeShape.closePath();
  const spokeSlot = new THREE.Path();
  spokeSlot.absarc(0, 9.8 * MM, 0.44 * MM, 0, Math.PI * 2, true);
  spokeShape.holes.push(spokeSlot);
  const spokeGeom = new THREE.ExtrudeGeometry(spokeShape, {
    depth: 0.72 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
  });
  spokeGeom.translate(0, 0, -0.36 * MM);
  bridgeAngles.forEach((deg) => {
    const a = THREE.MathUtils.degToRad(deg);
    const arm = new THREE.Mesh(spokeGeom, matBridgeSilver);
    arm.position.set(0, 0, 2.86 * MM);
    arm.rotation.z = a - Math.PI * 0.5;
    arm.castShadow = true;
    arm.receiveShadow = true;
    dialGroup.add(arm);
  });

  // Concentric brushed silver arched mid-ring (R 6.1..7.6) framing center hands & gear cutouts
  const midArchShape = new THREE.Shape();
  midArchShape.absarc(0, 0, 7.6 * MM, 0, Math.PI * 2, false);
  const midArchHole = new THREE.Path();
  midArchHole.absarc(0, 0, 6.1 * MM, 0, Math.PI * 2, true);
  midArchShape.holes.push(midArchHole);
  const midArchGeom = new THREE.ExtrudeGeometry(midArchShape, {
    depth: 0.7 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
    curveSegments: 64,
  });
  midArchGeom.translate(0, 0, -0.35 * MM);
  const midArch = new THREE.Mesh(midArchGeom, matBridgeSilver);
  midArch.position.z = 2.88 * MM;
  dialGroup.add(midArch);

  // 8 precision micro polished bridge screws placed symmetrically at spoke-to-ring junctions
  const microScrewGeom = new THREE.CylinderGeometry(0.32 * MM, 0.32 * MM, 0.24 * MM, 12);
  microScrewGeom.rotateX(Math.PI / 2);
  const bridgeMicroScrews = new THREE.InstancedMesh(microScrewGeom, matTiPolished, bridgeAngles.length);
  bridgeAngles.forEach((deg, i) => {
    const a = THREE.MathUtils.degToRad(deg);
    dummy.position.set(Math.cos(a) * 6.85 * MM, Math.sin(a) * 6.85 * MM, 3.3 * MM);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    bridgeMicroScrews.setMatrixAt(i, dummy.matrix);
  });
  bridgeMicroScrews.instanceMatrix.needsUpdate = true;
  bridgeMicroScrews.computeBoundingSphere();
  dialGroup.add(bridgeMicroScrews);

  // Lower tourbillon bezel bridge frame at (0, -7.8)
  const tFrameShape = new THREE.Shape();
  tFrameShape.absarc(0, -7.8 * MM, 5.15 * MM, 0, Math.PI * 2, false);
  const tFrameHole = new THREE.Path();
  tFrameHole.absarc(0, -7.8 * MM, 4.15 * MM, 0, Math.PI * 2, true);
  tFrameShape.holes.push(tFrameHole);
  const tFrameGeom = new THREE.ExtrudeGeometry(tFrameShape, {
    depth: 0.78 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
  });
  tFrameGeom.translate(0, 0, -0.39 * MM);
  const tFrame = new THREE.Mesh(tFrameGeom, matBridgeSilver);
  tFrame.position.z = 2.9 * MM;
  dialGroup.add(tFrame);

  // Right-side (3 o'clock) sculpted chamfered vertical power/winding drum carriage + true ribbed cylinder barrel
  const indShape = new THREE.Shape();
  indShape.moveTo(-1.05 * MM, -2.55 * MM);
  indShape.lineTo(1.05 * MM, -2.55 * MM);
  indShape.quadraticCurveTo(1.42 * MM, 0, 1.05 * MM, 2.55 * MM);
  indShape.lineTo(-1.05 * MM, 2.55 * MM);
  indShape.quadraticCurveTo(-1.42 * MM, 0, -1.05 * MM, -2.55 * MM);
  indShape.closePath();
  const indWin = new THREE.Path();
  indWin.moveTo(-0.56 * MM, -1.78 * MM);
  indWin.lineTo(0.56 * MM, -1.78 * MM);
  indWin.lineTo(0.56 * MM, 1.78 * MM);
  indWin.lineTo(-0.56 * MM, 1.78 * MM);
  indWin.closePath();
  indShape.holes.push(indWin);
  const indGeom = new THREE.ExtrudeGeometry(indShape, {
    depth: 0.62 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.07 * MM,
    bevelSegments: 2,
  });
  indGeom.translate(0, 0, -0.31 * MM);
  const indBridge = new THREE.Mesh(indGeom, matBridgeSilver);
  indBridge.position.set(10.6 * MM, 0, 2.86 * MM);
  const indDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.46 * MM, 0.46 * MM, 3.65 * MM, 18), matDarkAnthracite);
  indDrum.position.set(10.6 * MM, 0, 2.82 * MM);
  const drumRibGeom = new THREE.CylinderGeometry(0.54 * MM, 0.54 * MM, 0.14 * MM, 18);
  const drumTeeth = new THREE.InstancedMesh(drumRibGeom, matTiPolished, 7);
  for (let i = 0; i < 7; i++) {
    dummy.position.set(10.6 * MM, (-1.35 + i * 0.45) * MM, 2.82 * MM);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    drumTeeth.setMatrixAt(i, dummy.matrix);
  }
  drumTeeth.instanceMatrix.needsUpdate = true;
  drumTeeth.computeBoundingSphere();
  const indPinTop = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * MM, 0.2 * MM, 0.85 * MM, 10), matTiPolished);
  indPinTop.position.set(10.6 * MM, 2.1 * MM, 2.82 * MM);
  const indPinBot = indPinTop.clone();
  indPinBot.position.y = -2.1 * MM;
  dialGroup.add(indBridge, indDrum, drumTeeth, indPinTop, indPinBot);

  // 12 bold applied faceted hour batons (silver-titanium frame + warm amber-peach lume, cleanly below hands!)
  const batonFrameGeom = new THREE.BoxGeometry(1.12 * MM, 2.65 * MM, 0.56 * MM);
  const batonLumeGeom = new THREE.BoxGeometry(0.66 * MM, 2.1 * MM, 0.24 * MM);
  const batonFrames = new THREE.InstancedMesh(batonFrameGeom, matTiPolished, 12);
  const batonLumes = new THREE.InstancedMesh(batonLumeGeom, matLume, 12);
  let bIdx = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    if (i === 0) {
      // Double shorter baton flanking 12 o'clock above the orange N logo
      [-0.78, 0.78].forEach((off) => {
        dummy.position.set(off * MM, 14.1 * MM, 3.56 * MM);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.75, 0.65, 1);
        dummy.updateMatrix();
        batonFrames.setMatrixAt(bIdx, dummy.matrix);
        dummy.position.z = 3.82 * MM;
        dummy.updateMatrix();
        batonLumes.setMatrixAt(bIdx, dummy.matrix);
        bIdx++;
      });
    } else if (i === 6) {
      continue; // leaves space cleanly for "DESIGNED BY ABDELKADER BAHRI" plaque!
    } else {
      dummy.position.set(Math.sin(a) * 13.75 * MM, Math.cos(a) * 13.75 * MM, 3.56 * MM);
      dummy.rotation.set(0, 0, -a);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      batonFrames.setMatrixAt(bIdx, dummy.matrix);
      dummy.position.z = 3.82 * MM;
      dummy.updateMatrix();
      batonLumes.setMatrixAt(bIdx, dummy.matrix);
      bIdx++;
    }
  }
  dummy.scale.set(1, 1, 1);
  batonFrames.instanceMatrix.needsUpdate = true;
  batonLumes.instanceMatrix.needsUpdate = true;
  batonFrames.computeBoundingSphere();
  batonLumes.computeBoundingSphere();
  dialGroup.add(batonFrames, batonLumes);

  // Iconic sweeping 3D orange "N" arrow emblem at 12 o'clock (positioned cleanly BELOW hour hand!)
  const dialN = new THREE.Mesh(makeNiapolorNGeometry(7.0, 4.38, 0.44), matOrangeLogo);
  dialN.position.set(0, 10.25 * MM, 3.55 * MM);
  dialGroup.add(dialN);

  // Brushed silver curved bridge plaque directly below N: "NIAPOLOR" flanked by 2 rubies in silver chatons
  const topPlaque = new THREE.Mesh(
    makeCurvedArcPlaque(5.5, 7.6, Math.PI * 0.5, 1.12, false),
    new THREE.MeshPhysicalMaterial({
      color: '#a6abb2',
      map: tex.dialTopMap,
      metalness: 0.85,
      roughness: 0.28,
      envMapIntensity: 1.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  topPlaque.position.z = 3.36 * MM;
  dialGroup.add(topPlaque);

  const chatonGeom = new THREE.CylinderGeometry(0.68 * MM, 0.72 * MM, 0.24 * MM, 20);
  chatonGeom.rotateX(Math.PI / 2);
  [-0.59, 0.59].forEach((angOff) => {
    const a = Math.PI * 0.5 + angOff;
    const rx = Math.cos(a) * 6.55 * MM;
    const ry = Math.sin(a) * 6.55 * MM;
    const chat = new THREE.Mesh(chatonGeom, matTiPolished);
    chat.position.set(rx, ry, 3.38 * MM);
    const rub = new THREE.Mesh(new THREE.CylinderGeometry(0.46 * MM, 0.46 * MM, 0.34 * MM, 20), matRuby);
    rub.rotation.x = Math.PI / 2;
    rub.position.set(rx, ry, 3.44 * MM);
    dialGroup.add(chat, rub);
  });

  // Lower curved plaque at 6 o'clock: "DESIGNED BY / ABDELKADER BAHRI"
  const botPlaque = new THREE.Mesh(
    makeCurvedArcPlaque(12.2, 15.0, -Math.PI * 0.5, 0.94, true),
    new THREE.MeshPhysicalMaterial({
      color: '#a6abb2',
      map: tex.dialBottomMap,
      metalness: 0.85,
      roughness: 0.28,
      envMapIntensity: 1.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  botPlaque.position.z = 3.4 * MM;
  dialGroup.add(botPlaque);

  // =========================================================================
  // 4. MOVEMENT GROUP (Skeleton mainplate + golden/silver gear trains + tourbillon @ 6)
  // =========================================================================
  // Dark anthracite recessed skeleton mainplate so studio background never bleeds hollowly through front face
  const plateShape = new THREE.Shape();
  plateShape.absarc(0, 0, 15.8 * MM, 0, Math.PI * 2, false);
  const plateHoles: [number, number, number][] = [
    [0, -7.8, 4.3], // tourbillon aperture
    [-7.15, 2.15, 3.45], // left golden wheel window
    [5.4, 6.3, 3.85], // upper-right barrel window
    [6.15, -1.58, 2.8], // lower-right wheel window
    [-6.1, -4.4, 2.45], // lower-left wheel window
  ];
  plateHoles.forEach(([hx, hy, hr]) => {
    const h = new THREE.Path();
    h.absarc(hx * MM, hy * MM, hr * MM, 0, Math.PI * 2, true);
    plateShape.holes.push(h);
  });
  const plateGeom = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.42 * MM,
    bevelEnabled: false,
    curveSegments: 48,
  });
  plateGeom.translate(0, 0, -0.21 * MM);
  const mainplate = new THREE.Mesh(plateGeom, matDarkAnthracite);
  mainplate.position.z = 0.0 * MM;
  movementGroup.add(mainplate);

  // Rear skeleton Y-bridge (z = -2.25) mechanically supporting rear gear arbors & tourbillon lower pivot
  const rearBridgeShape = new THREE.Shape();
  rearBridgeShape.absarc(0, 0, 15.0 * MM, 0, Math.PI * 2, false);
  ([
    [0, -7.8, 4.35],
    [4.8, 6.8, 3.9],
    [-4.8, 7.2, 2.95],
    [-8.05, 1.32, 2.45],
    [9.85, 1.15, 2.05],
    [0.0, 10.6, 2.4],
  ] as [number, number, number][]).forEach(([hx, hy, hr]) => {
    const h = new THREE.Path();
    h.absarc(hx * MM, hy * MM, hr * MM, 0, Math.PI * 2, true);
    rearBridgeShape.holes.push(h);
  });
  const rearBridgeGeom = new THREE.ExtrudeGeometry(rearBridgeShape, {
    depth: 0.48 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.07 * MM,
    bevelSegments: 2,
    curveSegments: 48,
  });
  rearBridgeGeom.translate(0, 0, -0.24 * MM);
  const rearBridge = new THREE.Mesh(rearBridgeGeom, matBridgeSilver);
  rearBridge.position.z = -2.25 * MM;
  movementGroup.add(rearBridge);

  // Sculpted curved keyless-works bridge with rounded bosses & 2 slotted screws between center & 3 o'clock
  const klShape = new THREE.Shape();
  klShape.moveTo(-2.7 * MM, -0.58 * MM);
  klShape.quadraticCurveTo(0, -1.1 * MM, 2.7 * MM, -0.58 * MM);
  klShape.absarc(2.7 * MM, 0, 0.58 * MM, -Math.PI / 2, Math.PI / 2, false);
  klShape.quadraticCurveTo(0, 1.05 * MM, -2.7 * MM, 0.58 * MM);
  klShape.absarc(-2.7 * MM, 0, 0.58 * MM, Math.PI / 2, Math.PI * 1.5, false);
  klShape.closePath();
  const klGeom = new THREE.ExtrudeGeometry(klShape, {
    depth: 0.52 * MM,
    bevelEnabled: true,
    bevelThickness: 0.07 * MM,
    bevelSize: 0.06 * MM,
    bevelSegments: 2,
  });
  klGeom.translate(0, 0, -0.26 * MM);
  const keylessBridge = new THREE.Mesh(klGeom, matBridgeSilver);
  keylessBridge.position.set(4.5 * MM, -1.9 * MM, 2.02 * MM);
  keylessBridge.rotation.z = -0.32;
  const klScrewGeom = new THREE.CylinderGeometry(0.42 * MM, 0.42 * MM, 0.24 * MM, 16);
  klScrewGeom.rotateX(Math.PI / 2);
  [-2.2, 2.2].forEach((off) => {
    const sc = new THREE.Mesh(klScrewGeom, matTiPolished);
    sc.position.set(off * MM, 0, 0.34 * MM);
    keylessBridge.add(sc);
  });
  movementGroup.add(keylessBridge);

  const animatedGears: { mesh: THREE.Object3D; speed: number }[] = [];
  const arborSpecs: [number, number, number, number][] = [];
  const addGearWithArbor = (
    teeth: number,
    mod: number,
    thick: number,
    spokes: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    speed: number,
    arborTopZ: number,
    arborBotZ: number
  ) => {
    const g = new THREE.Mesh(makeGearGeometry(teeth, mod, thick, spokes), mat);
    g.position.set(x * MM, y * MM, z * MM);
    movementGroup.add(g);
    animatedGears.push({ mesh: g, speed });
    arborSpecs.push([x, y, arborBotZ, arborTopZ]);
    return g;
  };

  // Exact pitch-circle meshing gear train (d = (z1 + z2) * mod / 2) with synced ratios!
  const sC = -0.22;
  const gCenterMesh = addGearWithArbor(34, 0.22, 0.58, 5, matGoldGear, 0, 0, 1.45, sC, 2.1, -2.1); // pitchR 3.74
  const sG1 = -sC * (34 / 30);
  addGearWithArbor(30, 0.25, 0.62, 5, matGoldGear, -7.15, 2.15, 1.2, sG1, 1.75, -0.25); // d=7.47 vs 7.49
  const sG2 = -sG1 * (30 / 24);
  addGearWithArbor(24, 0.24, 0.56, 5, matGoldGear, -6.1, -4.4, 1.05, sG2, 1.55, -0.25); // d=6.63 vs 6.63
  const sGLT = -sG1 * (30 / 24);
  addGearWithArbor(24, 0.22, 0.54, 5, matSteelGear, -3.8, 7.6, 0.9, sGLT, 1.38, -0.25); // d=6.40 vs 6.39
  const sBTop = -sC * (34 / 38);
  const barrelTopMesh = addGearWithArbor(38, 0.24, 0.82, 6, matSteelGear, 5.4, 6.3, 0.72, sBTop, 1.32, -0.25); // d=8.30 vs 8.30
  const sBSide = -sBTop * (38 / 28);
  addGearWithArbor(28, 0.24, 0.7, 5, matSteelGear, 6.15, -1.58, 0.92, sBSide, 1.5, -0.25); // d=7.92 vs 7.92

  // Back-side exhibition gear train (exact mesh pairs mounted between mainplate & rearBridge!)
  addGearWithArbor(38, 0.26, 0.78, 5, matSteelGear, 4.8, 6.8, -1.3, 0.2, 0.2, -2.42); // pitchR 4.94
  addGearWithArbor(22, 0.24, 0.6, 4, matSteelGear, 9.85, 1.15, -1.2, -0.2 * (38 / 22), 0.2, -2.42); // d=7.58 vs 7.58
  addGearWithArbor(30, 0.24, 0.6, 5, matGoldGear, -4.8, 7.2, -1.25, -0.24, 0.2, -2.42); // pitchR 3.60
  addGearWithArbor(26, 0.24, 0.56, 5, matGoldGear, -8.05, 1.32, -1.15, 0.24 * (30 / 26), 0.2, -2.42); // d=6.72 vs 6.72

  // Steel pivot arbors/staffs tying EVERY front & back gear cleanly to the mainplate & bridges
  const unitArborGeom = new THREE.CylinderGeometry(0.32 * MM, 0.32 * MM, 1, 12);
  unitArborGeom.rotateX(Math.PI / 2);
  const arborsMesh = new THREE.InstancedMesh(unitArborGeom, matTiPolished, arborSpecs.length);
  arborSpecs.forEach(([ax, ay, z0, z1], i) => {
    const len = Math.max(0.2, z1 - z0) * MM;
    dummy.position.set(ax * MM, ay * MM, ((z0 + z1) * 0.5) * MM);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, len);
    dummy.updateMatrix();
    arborsMesh.setMatrixAt(i, dummy.matrix);
  });
  dummy.scale.set(1, 1, 1);
  arborsMesh.instanceMatrix.needsUpdate = true;
  arborsMesh.computeBoundingSphere();
  movementGroup.add(arborsMesh);

  // Instanced magenta-ruby jewels seated directly on front & back gear arbor bearings
  const rubyGeom = new THREE.CylinderGeometry(0.46 * MM, 0.46 * MM, 0.36 * MM, 20);
  rubyGeom.rotateX(Math.PI / 2);
  const rubyCoords: [number, number, number][] = [
    [0, 0, 1.86],
    [-7.15, 2.15, 1.62],
    [-6.1, -4.4, 1.44],
    [-3.8, 7.6, 1.26],
    [5.4, 6.3, 1.22],
    [6.15, -1.58, 1.38],
    [4.8, 6.8, -2.48],
    [9.85, 1.15, -2.48],
    [-4.8, 7.2, -2.48],
    [-8.05, 1.32, -2.48],
  ];
  const rubies = new THREE.InstancedMesh(rubyGeom, matRuby, rubyCoords.length);
  rubyCoords.forEach(([rx, ry, rz], i) => {
    dummy.position.set(rx * MM, ry * MM, rz * MM);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    rubies.setMatrixAt(i, dummy.matrix);
  });
  rubies.instanceMatrix.needsUpdate = true;
  rubies.computeBoundingSphere();
  movementGroup.add(rubies);

  // Flying Tourbillon cage at (0, -7.8, +2.05) with gold balance wheel, 8 inertia weights, 4 blued screws, and central ruby
  const tourbillonPivot = new THREE.Group();
  tourbillonPivot.position.set(0, -7.8 * MM, 2.05 * MM);
  movementGroup.add(tourbillonPivot);

  const cageShape = new THREE.Shape();
  cageShape.absarc(0, 0, 4.18 * MM, 0, Math.PI * 2, false);
  for (let i = 0; i < 3; i++) {
    const a0 = (i / 3) * Math.PI * 2 + 0.24;
    const a1 = ((i + 1) / 3) * Math.PI * 2 - 0.24;
    const h = new THREE.Path();
    h.moveTo(Math.cos(a0 + 0.08) * 1.2 * MM, Math.sin(a0 + 0.08) * 1.2 * MM);
    for (let k = 0; k <= 10; k++) {
      const a = a0 + (a1 - a0) * (k / 10);
      h.lineTo(Math.cos(a) * 3.62 * MM, Math.sin(a) * 3.62 * MM);
    }
    for (let k = 10; k >= 0; k--) {
      const a = a0 + 0.08 + (a1 - a0 - 0.16) * (k / 10);
      h.lineTo(Math.cos(a) * 1.2 * MM, Math.sin(a) * 1.2 * MM);
    }
    h.closePath();
    cageShape.holes.push(h);
  }
  const cageGeom = new THREE.ExtrudeGeometry(cageShape, {
    depth: 0.34 * MM,
    bevelEnabled: true,
    bevelThickness: 0.05 * MM,
    bevelSize: 0.05 * MM,
    bevelSegments: 2,
  });
  cageGeom.translate(0, 0, -0.17 * MM);
  const lowerCage = new THREE.Mesh(cageGeom, matTiPolished);
  lowerCage.position.z = -0.34 * MM;
  const upperCage = new THREE.Mesh(cageGeom, matSteelGear);
  upperCage.position.z = 0.34 * MM;
  tourbillonPivot.add(lowerCage, upperCage);

  const balancePivot = new THREE.Group();
  const balRing = new THREE.Mesh(new THREE.TorusGeometry(3.0 * MM, 0.26 * MM, 12, 48), matGoldGear);
  const balSpoke = new THREE.Mesh(new THREE.BoxGeometry(6.0 * MM, 0.24 * MM, 0.18 * MM), matGoldGear);
  const balSpoke2 = new THREE.Mesh(new THREE.BoxGeometry(6.0 * MM, 0.24 * MM, 0.18 * MM), matGoldGear);
  balSpoke2.rotation.z = Math.PI / 2;
  const balWtGeom = new THREE.CylinderGeometry(0.18 * MM, 0.18 * MM, 0.26 * MM, 10);
  balWtGeom.rotateZ(Math.PI / 2);
  const balWeights = new THREE.InstancedMesh(balWtGeom, matGoldGear, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 3.3 * MM, Math.sin(a) * 3.3 * MM, 0);
    dummy.rotation.set(0, 0, a);
    dummy.updateMatrix();
    balWeights.setMatrixAt(i, dummy.matrix);
  }
  balWeights.instanceMatrix.needsUpdate = true;
  balWeights.computeBoundingSphere();
  // Concentric fine blued hairspring coils inside the balance wheel
  const coil1 = new THREE.Mesh(new THREE.TorusGeometry(1.15 * MM, 0.055 * MM, 8, 36), matBlued);
  const coil2 = new THREE.Mesh(new THREE.TorusGeometry(1.65 * MM, 0.05 * MM, 8, 40), matBlued);
  const coil3 = new THREE.Mesh(new THREE.TorusGeometry(2.15 * MM, 0.048 * MM, 8, 44), matBlued);
  coil1.position.z = 0.08 * MM;
  coil2.position.z = 0.08 * MM;
  coil3.position.z = 0.08 * MM;
  balancePivot.add(balRing, balSpoke, balSpoke2, balWeights, coil1, coil2, coil3);
  tourbillonPivot.add(balancePivot);

  const tRuby = new THREE.Mesh(rubyGeom, matRuby);
  tRuby.position.z = 0.56 * MM;
  tourbillonPivot.add(tRuby);

  const bScrewGeom = new THREE.CylinderGeometry(0.36 * MM, 0.36 * MM, 0.22 * MM, 16);
  bScrewGeom.rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bs = new THREE.Mesh(bScrewGeom, matBlued);
    bs.position.set(Math.cos(a) * 3.68 * MM, Math.sin(a) * 3.68 * MM, 0.58 * MM);
    tourbillonPivot.add(bs);
  }

  // Fixed tourbillon rear bridge bar & central steel axis staff anchoring cage to mainplate/rearBridge
  const tBackBar = new THREE.Mesh(new THREE.BoxGeometry(9.2 * MM, 1.05 * MM, 0.42 * MM), matBridgeSilver);
  tBackBar.position.set(0, -7.8 * MM, -2.28 * MM);
  const tAxisGeom = new THREE.CylinderGeometry(0.36 * MM, 0.36 * MM, 4.9 * MM, 16);
  tAxisGeom.rotateX(Math.PI / 2);
  const tAxisStaff = new THREE.Mesh(tAxisGeom, matTiPolished);
  tAxisStaff.position.set(0, -7.8 * MM, 0.1 * MM);
  const tBackRuby = new THREE.Mesh(rubyGeom, matRuby);
  tBackRuby.position.set(0, -7.8 * MM, -2.5 * MM);
  movementGroup.add(tBackBar, tAxisStaff, tBackRuby);

  // =========================================================================
  // 5. HANDS GROUP (Coaxial cannon pinion & hand pipes cleanly tying hands to gCenter!)
  // =========================================================================
  const hourPipeGeom = new THREE.CylinderGeometry(1.12 * MM, 1.18 * MM, 2.75 * MM, 20);
  hourPipeGeom.rotateX(Math.PI / 2);
  const hourPipe = new THREE.Mesh(hourPipeGeom, matDarkAnthracite);
  hourPipe.position.z = 2.95 * MM;

  const minPipeGeom = new THREE.CylinderGeometry(0.84 * MM, 0.88 * MM, 3.15 * MM, 20);
  minPipeGeom.rotateX(Math.PI / 2);
  const minPipe = new THREE.Mesh(minPipeGeom, matSteelGear);
  minPipe.position.z = 3.18 * MM;

  const secPinGeom = new THREE.CylinderGeometry(0.32 * MM, 0.32 * MM, 3.4 * MM, 16);
  secPinGeom.rotateX(Math.PI / 2);
  const secPin = new THREE.Mesh(secPinGeom, matTiPolished);
  secPin.position.z = 3.35 * MM;

  const hourPivot = new THREE.Group();
  hourPivot.position.z = 4.22 * MM;
  hourPivot.add(new THREE.Mesh(makeHandGeom(9.2, 2.2, 1.65, 0.92, 0.26, true), matTiPolished));
  const hrLume = new THREE.Mesh(makeHandLumeGeom(9.2, 1.65, 0.92, 0.2), matLume);
  hrLume.position.z = 0.05 * MM;
  hourPivot.add(hrLume);

  const minutePivot = new THREE.Group();
  minutePivot.position.z = 4.60 * MM;
  minutePivot.add(new THREE.Mesh(makeHandGeom(13.2, 2.6, 1.38, 0.78, 0.24, true), matTiPolished));
  const minLume = new THREE.Mesh(makeHandLumeGeom(13.2, 1.38, 0.78, 0.18), matLume);
  minLume.position.z = 0.05 * MM;
  minutePivot.add(minLume);

  const secondPivot = new THREE.Group();
  secondPivot.position.z = 4.92 * MM;
  secondPivot.add(new THREE.Mesh(makeHandGeom(14.5, 3.6, 0.30, 0.14, 0.14, false), matOrangeLogo));

  const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(0.95 * MM, 1.05 * MM, 1.0 * MM, 24), matTiPolished);
  centerCap.rotation.x = Math.PI / 2;
  centerCap.position.z = 4.62 * MM;
  handsGroup.add(hourPipe, minPipe, secPin, hourPivot, minutePivot, secondPivot, centerCap);

  // =========================================================================
  // 6. DOMED SAPPHIRE CRYSTAL + VITON SEALING GASKET (Seated flush inside bezel collar!)
  // =========================================================================
  const sPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const r = Math.max(0.01, t * 16.22 * MM);
    sPts.push(new THREE.Vector2(r, (6.08 - 0.88 * t * t) * MM));
  }
  for (let i = 24; i >= 0; i--) {
    const t = i / 24;
    const r = Math.max(0.01, t * 16.22 * MM);
    sPts.push(new THREE.Vector2(r, (5.86 - 0.88 * t * t) * MM));
  }
  const sapphireGeom = new THREE.LatheGeometry(sPts, 72);
  sapphireGeom.rotateX(Math.PI / 2);
  const sapphireMesh = new THREE.Mesh(sapphireGeom, matSapphire);
  sapphireMesh.renderOrder = 10;
  const frontGasket = new THREE.Mesh(new THREE.TorusGeometry(16.16 * MM, 0.19 * MM, 10, 72), matGasket);
  frontGasket.position.z = 5.02 * MM;
  crystalGroup.add(frontGasket, sapphireMesh);

  // =========================================================================
  // 7. EXHIBITION CASEBACK (Zero overlap plaques, recessed screws, flush glass, 360° rotor collar!)
  // =========================================================================
  const cbOuterShape = makeOctagonShape(21.6);
  const cbInnerHole = new THREE.Path();
  cbInnerHole.absarc(0, 0, 15.6 * MM, 0, Math.PI * 2, true);
  cbOuterShape.holes.push(cbInnerHole);
  const cbBodyGeom = new THREE.ExtrudeGeometry(cbOuterShape, {
    depth: 2.2 * MM,
    bevelEnabled: true,
    bevelThickness: 0.16 * MM,
    bevelSize: 0.16 * MM,
    bevelSegments: 2,
    curveSegments: 64,
  });
  cbBodyGeom.translate(0, 0, -1.1 * MM);
  const cbBody = new THREE.Mesh(cbBodyGeom, matTitanium);
  cbBody.position.z = -3.8 * MM;
  casebackGroup.add(cbBody);

  // Engraved circular brushed exhibition ring (R 15.5..18.2 — cleanly inside outer flat land!)
  const ringFaceShape = new THREE.Shape();
  ringFaceShape.absarc(0, 0, 18.2 * MM, 0, Math.PI * 2, false);
  const ringFaceHole = new THREE.Path();
  ringFaceHole.absarc(0, 0, 15.5 * MM, 0, Math.PI * 2, true);
  ringFaceShape.holes.push(ringFaceHole);
  const ringFaceGeom = new THREE.ShapeGeometry(ringFaceShape, 72);
  const rfPos = ringFaceGeom.attributes.position;
  const rfUv = ringFaceGeom.attributes.uv;
  for (let i = 0; i < rfPos.count; i++) {
    rfUv.setXY(i, (rfPos.getX(i) + 18.2 * MM) / (36.4 * MM), (rfPos.getY(i) + 18.2 * MM) / (36.4 * MM));
  }
  const cbRingFace = new THREE.Mesh(
    ringFaceGeom,
    new THREE.MeshPhysicalMaterial({
      color: '#a6abb2',
      map: tex.casebackRingMap,
      metalness: 0.88,
      roughness: 0.3,
      envMapIntensity: 1.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  cbRingFace.position.z = -5.09 * MM;
  cbRingFace.rotation.y = Math.PI;
  casebackGroup.add(cbRingFace);

  // Caseback top & bottom transparent-backed engraved texts cleanly on outer octagonal lands (ZERO overlap!)
  const cbTopPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6 * MM, 2.9 * MM),
    new THREE.MeshBasicMaterial({ map: tex.cbTopMap, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 })
  );
  cbTopPlaque.position.set(0, 19.75 * MM, -5.12 * MM);
  cbTopPlaque.rotation.y = Math.PI;
  casebackGroup.add(cbTopPlaque);

  const cbBotPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(10.8 * MM, 2.9 * MM),
    new THREE.MeshBasicMaterial({ map: tex.cbBotMap, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 })
  );
  cbBotPlaque.position.set(0, -19.75 * MM, -5.12 * MM);
  cbBotPlaque.rotation.y = Math.PI;
  casebackGroup.add(cbBotPlaque);

  // 8 recessed hexagonal titanium collars + 8 hex caseback screws matching reference!
  const cbBossGeom = new THREE.CylinderGeometry(2.05 * MM, 2.15 * MM, 0.55 * MM, 6);
  cbBossGeom.rotateX(Math.PI / 2);
  const backBosses = new THREE.InstancedMesh(cbBossGeom, matDarkAnthracite, 8);
  const backScrews = new THREE.InstancedMesh(hexScrewGeom, matTiPolished, 8);
  OCT_SCREW_DEGS.forEach((deg, i) => {
    const a = THREE.MathUtils.degToRad(deg);
    const rx = Math.cos(a) * 19.4 * MM;
    const ry = Math.sin(a) * 19.4 * MM;
    dummy.position.set(rx, ry, -4.85 * MM);
    dummy.rotation.set(0, 0, a + Math.PI / 6);
    dummy.updateMatrix();
    backBosses.setMatrixAt(i, dummy.matrix);

    dummy.position.set(rx, ry, -4.98 * MM);
    dummy.rotation.set(0, Math.PI, a);
    dummy.updateMatrix();
    backScrews.setMatrixAt(i, dummy.matrix);
  });
  backBosses.instanceMatrix.needsUpdate = true;
  backScrews.instanceMatrix.needsUpdate = true;
  backBosses.computeBoundingSphere();
  backScrews.computeBoundingSphere();
  casebackGroup.add(backBosses, backScrews);

  // Flush recessed back sapphire window + rear Viton O-ring gasket (50m water-resistance engineering)
  const backGlass = new THREE.Mesh(new THREE.CylinderGeometry(15.5 * MM, 15.5 * MM, 0.42 * MM, 64), matSapphire);
  backGlass.rotation.x = Math.PI / 2;
  backGlass.position.z = -4.88 * MM;
  backGlass.renderOrder = 8;
  const backGasket = new THREE.Mesh(new THREE.TorusGeometry(15.62 * MM, 0.2 * MM, 10, 72), matGasket);
  backGasket.position.z = -4.64 * MM;
  casebackGroup.add(backGasket, backGlass);

  // Exact curved horseshoe/crescent orange rotor with complete 360° bearing halo matching 1798229687054.jpg
  const rotorPivot = new THREE.Group();
  rotorPivot.position.set(0, 0.1 * MM, -3.95 * MM);

  const rotorOuter = new THREE.Shape();
  rotorOuter.moveTo(-12.2 * MM, -1.6 * MM);
  rotorOuter.lineTo(-4.8 * MM, -1.6 * MM);
  rotorOuter.absarc(0, 0, 5.0 * MM, Math.PI + 0.32, -0.32, true);
  rotorOuter.lineTo(12.2 * MM, -1.6 * MM);
  rotorOuter.absarc(0, 0, 12.2 * MM, -0.13, -Math.PI + 0.13, true);
  rotorOuter.closePath();

  const rotorWin = new THREE.Path();
  rotorWin.moveTo(-10.1 * MM, -3.1 * MM);
  rotorWin.lineTo(-4.9 * MM, -3.1 * MM);
  rotorWin.absarc(0, 0, 5.9 * MM, Math.PI + 0.56, -0.56, false);
  rotorWin.lineTo(10.1 * MM, -3.1 * MM);
  rotorWin.absarc(0, 0, 10.6 * MM, -0.3, -Math.PI + 0.3, true);
  rotorWin.closePath();
  rotorOuter.holes.push(rotorWin);

  const rotorGeom = new THREE.ExtrudeGeometry(rotorOuter, {
    depth: 0.72 * MM,
    bevelEnabled: true,
    bevelThickness: 0.14 * MM,
    bevelSize: 0.12 * MM,
    bevelSegments: 3,
    curveSegments: 64,
  });
  rotorGeom.translate(0, 0, -0.36 * MM);
  const rUv = rotorGeom.attributes.uv;
  if (rUv) {
    for (let i = 0; i < rUv.count; i++) {
      rUv.setXY(i, (rUv.getX(i) + 1.22) / 2.44, (rUv.getY(i) + 1.22) / 1.72);
    }
    rUv.needsUpdate = true;
  }
  rotorPivot.add(new THREE.Mesh(rotorGeom, matRotorOrange));

  // Raised tungsten-orange peripheral oscillating mass rim for realistic inertia sculpture
  const rimArcShape = new THREE.Shape();
  rimArcShape.absarc(0, 0, 12.22 * MM, -0.14, -Math.PI + 0.14, true);
  rimArcShape.absarc(0, 0, 10.95 * MM, -Math.PI + 0.16, -0.16, false);
  rimArcShape.closePath();
  const rimArcGeom = new THREE.ExtrudeGeometry(rimArcShape, {
    depth: 0.42 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.07 * MM,
    bevelSegments: 2,
    curveSegments: 56,
  });
  rimArcGeom.translate(0, 0, -0.21 * MM);
  const rimArc = new THREE.Mesh(rimArcGeom, matRotorOrange);
  rimArc.position.z = -0.32 * MM;
  rotorPivot.add(rimArc);

  // Full 360° beveled copper-orange bearing collar wrapping silver hub
  const haloShape = new THREE.Shape();
  haloShape.absarc(0, 0, 4.9 * MM, 0, Math.PI * 2, false);
  const haloHole = new THREE.Path();
  haloHole.absarc(0, 0, 3.35 * MM, 0, Math.PI * 2, true);
  haloShape.holes.push(haloHole);
  const haloGeom = new THREE.ExtrudeGeometry(haloShape, {
    depth: 0.65 * MM,
    bevelEnabled: true,
    bevelThickness: 0.12 * MM,
    bevelSize: 0.1 * MM,
    bevelSegments: 2,
    curveSegments: 48,
  });
  haloGeom.translate(0, 0, -0.325 * MM);
  rotorPivot.add(new THREE.Mesh(haloGeom, matRotorOrange));

  // Brushed silver central rotor bearing plate with center slotted screw & 3 ruby jewels
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(3.3 * MM, 3.3 * MM, 0.88 * MM, 36), matTiPolished);
  hubCap.rotation.x = Math.PI / 2;
  const hubInnerRing = new THREE.Mesh(new THREE.TorusGeometry(2.65 * MM, 0.16 * MM, 10, 36), matDarkAnthracite);
  hubInnerRing.position.z = -0.45 * MM;
  const hubSlot = new THREE.Mesh(new THREE.BoxGeometry(1.5 * MM, 0.24 * MM, 0.14 * MM), matDarkCavity);
  hubSlot.position.z = -0.46 * MM;
  rotorPivot.add(hubCap, hubInnerRing, hubSlot);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.52;
    const hr = new THREE.Mesh(rubyGeom, matRuby);
    hr.position.set(Math.cos(a) * 1.55 * MM, Math.sin(a) * 1.55 * MM, -0.46 * MM);
    rotorPivot.add(hr);
  }
  // Glossy 3D orange "N" nested cleanly inside the lower curved window!
  const rotorN = new THREE.Mesh(makeNiapolorNGeometry(9.2, 5.75, 0.62), matOrangeLogo);
  rotorN.position.set(0, -7.8 * MM, -0.42 * MM);
  rotorN.rotation.y = Math.PI;
  rotorPivot.add(rotorN);
  casebackGroup.add(rotorPivot);

  // =========================================================================
  // 8. ARCHITECTURAL RUBBER STRAP (CONFORMING CURVE PANELS!) & STEPPED CLASP (1798229636745.jpg)
  // =========================================================================
  const strapTop = new THREE.Group();
  const strapBot = new THREE.Group();
  strapGroup.add(strapTop, strapBot);

  const STRAP_LEN_TOP = 42;
  const STRAP_LEN_BOT = 56;

  ([
    [1, STRAP_LEN_TOP, strapTop],
    [-1, STRAP_LEN_BOT, strapBot],
  ] as [1 | -1, number, THREE.Group][]).forEach(([s, lenMm, grp]) => {
    const strap = new THREE.Mesh(makeStrapHalfGeom(s, lenMm), matRubber);
    strap.castShadow = true;
    strap.receiveShadow = true;
    grp.add(strap);

    // Parametric curved central diamond-knurl weave panel hugging the strap surface (ZERO air gap!)
    const centerWeave = new THREE.Mesh(
      makeStrapWeavePanelGeom(s, lenMm, 0.04, 0.44, 0.0, 0.34, 0.28),
      matWeave
    );
    grp.add(centerWeave);

    // Parametric curved side shoulder diamond-knurl weave strips
    const sideWeave = new THREE.Mesh(
      makeStrapWeavePanelGeom(s, lenMm, 0.04, s === -1 ? 0.92 : 0.88, 0.50, 0.80, 0.14),
      matWeave
    );
    grp.add(sideWeave);

    // Orange 3D "N" emblem embedded flush along the upper strap curved tangent normal!
    if (s === 1) {
      const fN = evalStrapFrame(1, 0.15, lenMm);
      const lift = fN.thick * 0.5 + 0.34 * MM;
      const sn = new THREE.Mesh(makeNiapolorNGeometry(6.2, 3.9, 0.46), matOrangeLogo);
      sn.position.set(0, fN.by + fN.ny * lift, fN.bz + fN.nz * lift);
      sn.rotation.x = -fN.a;
      grp.add(sn);
    }
  });

  // Sculpted stepped brushed titanium folding clasp with side pushers, top slot & folded deployant blades!
  const claspShape = new THREE.Shape();
  claspShape.moveTo(-10.8 * MM, -9.6 * MM);
  claspShape.lineTo(10.8 * MM, -9.6 * MM);
  claspShape.lineTo(12.2 * MM, -5.8 * MM);
  claspShape.lineTo(12.2 * MM, 5.8 * MM);
  claspShape.lineTo(10.8 * MM, 9.6 * MM);
  claspShape.lineTo(-10.8 * MM, 9.6 * MM);
  claspShape.lineTo(-12.2 * MM, 5.8 * MM);
  claspShape.lineTo(-12.2 * MM, -5.8 * MM);
  claspShape.closePath();

  const claspSlot = new THREE.Path();
  claspSlot.moveTo(-4.8 * MM, 6.8 * MM);
  claspSlot.lineTo(4.8 * MM, 6.8 * MM);
  claspSlot.lineTo(4.8 * MM, 8.4 * MM);
  claspSlot.lineTo(-4.8 * MM, 8.4 * MM);
  claspSlot.closePath();
  claspShape.holes.push(claspSlot);

  const claspGeom = new THREE.ExtrudeGeometry(claspShape, {
    depth: 5.2 * MM,
    bevelEnabled: true,
    bevelThickness: 0.3 * MM,
    bevelSize: 0.24 * MM,
    bevelSegments: 3,
  });
  claspGeom.translate(0, 0, -2.6 * MM);
  const claspBody = new THREE.Mesh(claspGeom, matTitanium);
  claspBody.castShadow = true;
  claspGroup.add(claspBody);

  // Dual beveled side titanium release pushers seated in recessed dark collars
  const pusherShape = new THREE.Shape();
  pusherShape.moveTo(-2.3 * MM, -1.25 * MM);
  pusherShape.lineTo(2.3 * MM, -1.25 * MM);
  pusherShape.quadraticCurveTo(2.65 * MM, 0, 2.3 * MM, 1.25 * MM);
  pusherShape.lineTo(-2.3 * MM, 1.25 * MM);
  pusherShape.quadraticCurveTo(-2.65 * MM, 0, -2.3 * MM, -1.25 * MM);
  pusherShape.closePath();
  const pusherGeom = new THREE.ExtrudeGeometry(pusherShape, {
    depth: 1.5 * MM,
    bevelEnabled: true,
    bevelThickness: 0.16 * MM,
    bevelSize: 0.14 * MM,
    bevelSegments: 2,
  });
  pusherGeom.translate(0, 0, -0.75 * MM);
  [-12.6, 12.6].forEach((px) => {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.9 * MM, 5.6 * MM, 3.3 * MM), matDarkAnthracite);
    collar.position.set((px > 0 ? 12.05 : -12.05) * MM, 0, 0);
    const pusher = new THREE.Mesh(pusherGeom, matTiPolished);
    pusher.rotation.y = Math.PI / 2;
    pusher.position.set(px * MM, 0, 0);
    claspGroup.add(collar, pusher);
  });

  // Hinged tri-fold deployant assembly: twin hinge pins + sculpted curved folding blades
  const hingePinGeom = new THREE.CylinderGeometry(0.58 * MM, 0.58 * MM, 21.6 * MM, 16);
  hingePinGeom.rotateZ(Math.PI / 2);
  [-9.3, 9.3].forEach((hy) => {
    const pin = new THREE.Mesh(hingePinGeom, matSteelGear);
    pin.position.set(0, hy * MM, 2.1 * MM);
    claspGroup.add(pin);
  });
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-1.35 * MM, 0);
  bladeShape.lineTo(1.35 * MM, 0);
  bladeShape.lineTo(1.22 * MM, 18.6 * MM);
  bladeShape.lineTo(-1.22 * MM, 18.6 * MM);
  bladeShape.closePath();
  const bladeGeom = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.65 * MM,
    bevelEnabled: true,
    bevelThickness: 0.08 * MM,
    bevelSize: 0.06 * MM,
    bevelSegments: 2,
  });
  bladeGeom.translate(0, 0, -0.325 * MM);
  [-4.4, 4.4].forEach((bx) => {
    const blade = new THREE.Mesh(bladeGeom, matTiPolished);
    blade.position.set(bx * MM, -9.3 * MM, 2.15 * MM);
    claspGroup.add(blade);
  });
  // Angled folded inner deployant bridge arm connected to the upper hinge pin
  const foldArm = new THREE.Mesh(new THREE.BoxGeometry(10.8 * MM, 7.6 * MM, 0.72 * MM), matTitanium);
  foldArm.position.set(0, 12.6 * MM, 3.1 * MM);
  foldArm.rotation.x = 0.28;
  claspGroup.add(foldArm);

  const claspPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(18.6 * MM, 14.4 * MM),
    new THREE.MeshPhysicalMaterial({
      color: '#a6abb2',
      map: tex.claspMap,
      metalness: 0.85,
      roughness: 0.3,
      envMapIntensity: 1.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  claspPlaque.position.set(0, -0.7 * MM, -2.92 * MM);
  claspPlaque.rotation.y = Math.PI;
  claspGroup.add(claspPlaque);

  // Analytically mount clasp around lower strap at t = 0.56 so 3 rectangular tongue holes exit cleanly below!
  const claspFrame = evalStrapFrame(-1, 0.56, STRAP_LEN_BOT);
  const claspBaseY = claspFrame.by;
  const claspBaseZ = claspFrame.bz;
  claspGroup.position.set(0, claspBaseY, claspBaseZ);
  claspGroup.rotation.x = claspFrame.a;

  // =========================================================================
  // 9. INTERACTIVE ARABIC + EN HUD (clean top-left brand, top-right clock/tools, bottom dock)
  // =========================================================================
  const caliber = new MechanicalCaliber(true);
  const prReadoutEl = document.createElement('span');
  prReadoutEl.style.cssText = 'font-size:11px;color:#FF9233;font-family:"JetBrains Mono",monospace;padding:3px 7px;border-radius:6px;background:rgba(10,10,12,0.85);border:1px solid rgba(255,146,51,0.28);white-space:nowrap;';
  let lang: Lang = options?.initialLang ?? 'ar';
  let isPlaying = true;
  let exploded = false;
  let explodeProgress = 0;
  let explodeTarget = 0;
  let simSpeed = 1;
  let simPanelOpen = false;
  let explorerOpen = false;
  let autoRotate = false;
  let dockCollapsed = false;
  let camTransition = false;
  const camGoalPos = new THREE.Vector3(0, 0.3, Math.min(30, initDist));
  const camGoalTarget = new THREE.Vector3(0, -0.25, 0);

  controls.addEventListener('start', () => { camTransition = false; });

  const hudStyle = document.createElement('style');
  hudStyle.textContent = `
    .niap-hud-top { position:absolute;top:0;left:0;right:0;z-index:20;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:14px 20px;pointer-events:none;flex-wrap:wrap;box-sizing:border-box; }
    .niap-brand { pointer-events:auto;display:flex;align-items:center;gap:10px;background:rgba(10,10,12,0.88);padding:7px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);max-width:52vw;box-sizing:border-box; }
    .niap-logo { width:40px;height:40px;object-fit:contain;mix-blend-mode:screen;flex-shrink:0; }
    .niap-title { margin:0;font-family:"Cinzel","Plus Jakarta Sans",serif;font-size:17px;font-weight:700;letter-spacing:0.18em;color:#f5f7fa;white-space:nowrap; }
    .niap-sub { margin:3px 0 0;font-size:11px;color:#b8bec8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
    .niap-topright { pointer-events:auto;display:flex;align-items:center;gap:7px;flex-wrap:wrap;justify-content:flex-end; }
    .niap-clock { font-family:"JetBrains Mono",monospace;font-size:14px;font-weight:600;letter-spacing:0.08em;color:#FF9233;background:rgba(10,10,12,0.88);padding:6px 10px;border-radius:8px;border:1px solid rgba(255,146,51,0.28);white-space:nowrap; }
    .niap-dock { position:absolute;bottom:18px;left:50%;transform:translateX(-50%);z-index:20;display:flex;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 20px);box-sizing:border-box;transition:transform 0.28s ease; }
    .niap-bar { display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;padding:8px 10px;border-radius:12px;background:rgba(12,13,17,0.92);border:1px solid rgba(255,255,255,0.12);box-sizing:border-box; }
    .niap-btn { cursor:pointer;border:1px solid rgba(255,255,255,0.14);background:rgba(16,17,22,0.92);color:#e7eaf0;border-radius:8px;padding:9px 14px;font-size:12px;font-weight:600;font-family:inherit;transition:border-color 0.2s,background 0.2s;white-space:nowrap;flex-shrink:0;line-height:1.2; }
    .niap-btn-sm { padding:6px 10px;font-size:11px; }
    .niap-toggle { cursor:pointer;border:1px solid rgba(255,255,255,0.14);background:rgba(12,13,17,0.9);color:#b8bec8;border-radius:6px;padding:2px 12px;font-size:11px;font-family:inherit;line-height:1.4; }
    @media (max-width: 720px) {
      .niap-hud-top { padding:10px 12px;gap:6px; }
      .niap-brand { max-width:100%;padding:5px 9px;gap:8px; }
      .niap-logo { width:28px;height:28px; }
      .niap-title { font-size:13px;letter-spacing:0.12em; }
      .niap-sub { font-size:10px; }
      .niap-topright { width:100%;justify-content:flex-start;gap:5px; }
      .niap-clock { font-size:12px;padding:4px 8px; }
      .niap-btn { padding:7px 10px;font-size:11px; }
      .niap-btn-sm { padding:5px 8px;font-size:10px; }
      .niap-dock { bottom:10px; }
      .niap-bar { gap:5px;padding:6px 8px; }
    }
  `;
  document.head.appendChild(hudStyle);

  const hudTop = document.createElement('header');
  hudTop.dir = 'ltr';
  hudTop.className = 'niap-hud-top';
  container.appendChild(hudTop);

  const brandBox = document.createElement('div');
  brandBox.className = 'niap-brand';
  const logoImg = document.createElement('img');
  logoImg.src = '/assets/aistudio/1798282390587_6a426fa6.jpg';
  logoImg.alt = 'NIAPOLOR logo';
  logoImg.className = 'niap-logo';
  logoImg.onerror = () => { logoImg.style.display = 'none'; };
  const brandText = document.createElement('div');
  brandText.style.cssText = 'min-width:0;';
  const titleEl = document.createElement('h1');
  titleEl.textContent = 'NIAPOLOR AM-01';
  titleEl.className = 'niap-title';
  const subEl = document.createElement('p');
  subEl.className = 'niap-sub';
  brandText.append(titleEl, subEl);
  brandBox.append(logoImg, brandText);

  const topRight = document.createElement('div');
  topRight.className = 'niap-topright';
  const clockEl = document.createElement('div');
  clockEl.className = 'niap-clock';

  const mkBtn = (label: string, compact = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = compact ? 'niap-btn niap-btn-sm' : 'niap-btn';
    b.onmouseenter = () => { b.style.borderColor = '#FF8C42'; };
    b.onmouseleave = () => { if (!b.dataset.active) b.style.borderColor = 'rgba(255,255,255,0.14)'; };
    return b;
  };

  const langBtn = mkBtn('EN', true);
  const rotBtn = mkBtn('Auto-Rotate', true);
  const dlBtn = mkBtn('HTML', true);
  if (options?.onSwitchModel) {
    const am03Btn = mkBtn('AM-03', true);
    am03Btn.style.borderColor = 'rgba(18,184,106,0.55)';
    am03Btn.style.color = '#12b86a';
    am03Btn.onmouseenter = () => { am03Btn.style.borderColor = '#12b86a'; };
    am03Btn.onmouseleave = () => { am03Btn.style.borderColor = 'rgba(18,184,106,0.55)'; };
    am03Btn.onclick = () => options.onSwitchModel?.('am03', lang);
    const cm01Btn = mkBtn('CM-01', true);
    cm01Btn.style.borderColor = 'rgba(77,163,255,0.6)';
    cm01Btn.style.color = '#7fb7ff';
    cm01Btn.onmouseenter = () => { cm01Btn.style.borderColor = '#4da3ff'; };
    cm01Btn.onmouseleave = () => { cm01Btn.style.borderColor = 'rgba(77,163,255,0.6)'; };
    cm01Btn.onclick = () => options.onSwitchModel?.('cm01', lang);
    topRight.append(clockEl, cm01Btn, am03Btn, rotBtn, dlBtn, langBtn);
  } else {
    topRight.append(clockEl, rotBtn, dlBtn, langBtn);
  }
  hudTop.append(brandBox, topRight);

  const dockWrap = document.createElement('div');
  dockWrap.className = 'niap-dock';
  container.appendChild(dockWrap);

  const dockToggle = document.createElement('button');
  dockToggle.type = 'button';
  dockToggle.className = 'niap-toggle';
  dockToggle.textContent = '▾';
  dockToggle.title = 'Toggle controls';
  dockToggle.onclick = () => {
    dockCollapsed = !dockCollapsed;
    bar.style.display = dockCollapsed ? 'none' : 'flex';
    subPop.style.display = dockCollapsed ? 'none' : (explorerOpen || simPanelOpen ? 'flex' : 'none');
    dockToggle.textContent = dockCollapsed ? '▴' : '▾';
  };
  dockWrap.appendChild(dockToggle);

  const subPop = document.createElement('div');
  subPop.style.cssText = 'display:none;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;padding:8px 12px;border-radius:10px;background:rgba(12,13,17,0.95);border:1px solid rgba(255,140,66,0.34);';
  dockWrap.appendChild(subPop);

  const bar = document.createElement('div');
  bar.className = 'niap-bar';
  dockWrap.appendChild(bar);

  const explodeBtn = mkBtn('');
  const simBtn = mkBtn('');
  const explorerBtn = mkBtn('');
  const pauseBtn = mkBtn('');
  const cinemaBtn = mkBtn('');
  cinemaBtn.style.borderColor = 'rgba(255,140,66,0.52)';
  cinemaBtn.style.background = 'rgba(255,140,66,0.16)';
  cinemaBtn.style.color = '#ffd2a8';
  bar.append(explodeBtn, simBtn, explorerBtn, pauseBtn);
  if (options?.onOpenCinema) bar.appendChild(cinemaBtn);

  const setBtnActive = (btn: HTMLButtonElement, active: boolean) => {
    btn.dataset.active = active ? '1' : '';
    btn.style.background = active ? 'rgba(255,140,66,0.22)' : 'rgba(16,17,22,0.88)';
    btn.style.borderColor = active ? '#FF8C42' : 'rgba(255,255,255,0.14)';
    btn.style.color = active ? '#ffbc85' : '#e7eaf0';
  };

  const gotoPreset = (id: PresetId) => {
    const p = CAMERA_PRESETS.find((x) => x.id === id) ?? CAMERA_PRESETS[0];
    const scaleDist = camera.aspect < 0.85 ? Math.min(1.65, 0.9 / Math.max(0.48, camera.aspect)) : 1;
    camGoalTarget.set(...p.target);
    camGoalPos.set(...p.pos).sub(camGoalTarget).multiplyScalar(scaleDist).add(camGoalTarget);
    camTransition = true;
    if (id === 'exploded' && !exploded) {
      exploded = true;
      explodeTarget = 1;
      syncLabels();
    }
  };

  const renderSubPop = () => {
    subPop.innerHTML = '';
    if (explorerOpen) {
      subPop.style.display = dockCollapsed ? 'none' : 'flex';
      CAMERA_PRESETS.filter((p) => p.id !== 'hero').forEach((p) => {
        const pb = mkBtn(p.label[lang], true);
        pb.onclick = () => gotoPreset(p.id);
        subPop.appendChild(pb);
      });
    } else if (simPanelOpen) {
      subPop.style.display = dockCollapsed ? 'none' : 'flex';
      const lbl = document.createElement('span');
      lbl.textContent = `${UI_COPY[lang].speed}: ${simSpeed.toFixed(1)}x`;
      lbl.style.cssText = 'font-size:12px;color:#b2b8c2;font-family:"JetBrains Mono",monospace;';
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0.2';
      slider.max = '12';
      slider.step = '0.2';
      slider.value = String(simSpeed);
      slider.style.cssText = 'accent-color:#FF8C42;width:130px;';
      slider.oninput = () => {
        simSpeed = parseFloat(slider.value);
        lbl.textContent = `${UI_COPY[lang].speed}: ${simSpeed.toFixed(1)}x`;
      };
      const windBtn = mkBtn(lang === 'ar' ? 'تعبئة التاج' : 'Wind Crown', true);
      windBtn.onclick = () => caliber.windCrown(1.4);
      const shakeBtn = mkBtn(lang === 'ar' ? 'هز الدوّار' : 'Shake Rotor', true);
      shakeBtn.onclick = () => caliber.shakeRotor(1.3);
      const drainBtn = mkBtn(lang === 'ar' ? 'تفريغ' : 'Drain', true);
      drainBtn.onclick = () => caliber.drainReserve();
      const snap = caliber.getSnapshot();
      prReadoutEl.textContent = `PR ${Math.round(snap.powerReserve * 100)}% · ${Math.round(snap.amplitudeDeg)}° · ${snap.beatHz.toFixed(1)}Hz`;
      subPop.append(lbl, slider, windBtn, shakeBtn, drainBtn, prReadoutEl);
    } else {
      subPop.style.display = 'none';
    }
  };

  const syncLabels = () => {
    const t = UI_COPY[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    subEl.textContent = t.subtitle;
    langBtn.textContent = t.langToggle;
    rotBtn.textContent = t.autoRotate;
    dlBtn.textContent = t.downloadHtml;
    explodeBtn.textContent = exploded ? t.reassemble : t.explode;
    simBtn.textContent = t.simulation;
    explorerBtn.textContent = t.explorer;
    pauseBtn.textContent = isPlaying ? t.pause : t.play;
    cinemaBtn.textContent = t.cinema;
    setBtnActive(explodeBtn, exploded);
    setBtnActive(simBtn, simPanelOpen);
    setBtnActive(explorerBtn, explorerOpen);
    setBtnActive(pauseBtn, !isPlaying);
    setBtnActive(rotBtn, autoRotate);
    renderSubPop();
  };

  langBtn.onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; syncLabels(); };
  rotBtn.onclick = () => { autoRotate = !autoRotate; controls.autoRotate = autoRotate; controls.autoRotateSpeed = 1.4; syncLabels(); };
  dlBtn.onclick = () => {
    const a = document.createElement('a');
    a.href = '/niapolor-am01.html';
    a.download = 'niapolor-am01.html';
    a.click();
  };
  explodeBtn.onclick = () => {
    exploded = !exploded;
    explodeTarget = exploded ? 1 : 0;
    gotoPreset(exploded ? 'exploded' : 'hero');
    syncLabels();
  };
  simBtn.onclick = () => { simPanelOpen = !simPanelOpen; explorerOpen = false; syncLabels(); };
  explorerBtn.onclick = () => { explorerOpen = !explorerOpen; simPanelOpen = false; syncLabels(); };
  pauseBtn.onclick = () => {
    isPlaying = !isPlaying;
    caliber.setPaused(!isPlaying);
    syncLabels();
  };
  cinemaBtn.onclick = () => { options?.onOpenCinema?.(lang); };
  syncLabels();

  // --- Physically staged disassembly sequence & Cinematic Director adapter ---
  const am01Stage = (p: number, a: number, b: number) => {
    const t = THREE.MathUtils.clamp((p - a) / Math.max(0.001, b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const applyExplode = (p: number) => {
    const sCrown = am01Stage(p, 0.0, 0.34);
    const sSpringBars = am01Stage(p, 0.04, 0.32);
    const sStraps = am01Stage(p, 0.24, 0.58);
    const sCrystal = am01Stage(p, 0.14, 0.46);
    const sBezel = am01Stage(p, 0.24, 0.58);
    const sCaseback = am01Stage(p, 0.16, 0.52);
    const sHands = am01Stage(p, 0.42, 0.74);
    const sDial = am01Stage(p, 0.52, 0.84);
    const sMove = am01Stage(p, 0.62, 0.96);

    crystalGroup.position.z = 46 * MM * sCrystal;
    bezelGroup.position.z = 33 * MM * sBezel;
    handsGroup.position.z = 23 * MM * sHands;
    dialGroup.position.z = 14 * MM * sDial;
    movementGroup.position.z = 4.5 * MM * sMove;
    caseGroup.position.z = 0;
    casebackGroup.position.z = -24 * MM * sCaseback;
    crownGroup.position.x = 20 * MM * sCrown;
    springBarTop.position.x = 28 * MM * sSpringBars;
    springBarTop.position.y = 22.8 * MM;
    springBarBot.position.x = -28 * MM * sSpringBars;
    springBarBot.position.y = -22.8 * MM;
    strapTop.position.y = 18 * MM * sStraps;
    strapBot.position.y = -18 * MM * sStraps;
    claspGroup.position.y = claspBaseY - 18 * MM * sStraps;
    claspGroup.position.z = claspBaseZ - 10 * MM * sStraps;
  };

  let directorActive = false;
  let directorVirtualSec = 10 * 3600 + 10 * 60 + 30;
  let directorBeatPhase = 0;
  const projVec = new THREE.Vector3();
  const DIR_SCALE = 2.45; // Maps WatchEngine storyboard coordinates onto pureWatchApp (MM = 0.1) scale

  const onResize = () => {
    const w = Math.max(1, viewport.clientWidth || window.innerWidth);
    const h = Math.max(1, viewport.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const directorAdapter = {
    getCanvas: () => renderer.domElement,
    enterDirectorMode: () => {
      directorActive = true;
      controls.enabled = false;
      camTransition = false;
      hudTop.style.visibility = 'hidden';
      dockWrap.style.visibility = 'hidden';
    },
    exitDirectorMode: () => {
      directorActive = false;
      controls.enabled = true;
      hudTop.style.visibility = 'visible';
      dockWrap.style.visibility = 'visible';
      watchRoot.rotation.set(0, 0, 0);
      renderer.toneMappingExposure = 0.9;
      explodeProgress = explodeTarget;
      applyExplode(explodeProgress);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      onResize();
      gotoPreset(exploded ? 'exploded' : 'hero');
    },
    setExportViewport: (width: number, height: number) => {
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
    },
    setExportRenderMode: (enabled: boolean) => {
      matSapphire.clearcoat = enabled ? 0.35 : 0.72;
      matSapphire.needsUpdate = true;
    },
    resetDirectorSimulation: () => {
      directorBeatPhase = 0;
      directorVirtualSec = 10 * 3600 + 10 * 60 + 30;
      tourbillonPivot.rotation.z = 0;
      balancePivot.rotation.z = 0;
      rotorPivot.rotation.z = 0;
    },
    applyDirectorFrame: (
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
    ) => {
      watchRoot.rotation.set(state.watchRotX, state.watchRotY, 0);
      renderer.toneMappingExposure = state.exposure;
      explodeProgress = state.explode;
      applyExplode(state.explode);

      const safeDt = Math.max(0.001, Math.min(0.05, dt));
      directorVirtualSec = (directorVirtualSec + safeDt * Math.max(1, state.gearSpeed * 1.1)) % 86400;
      const s = directorVirtualSec % 60;
      const m = (directorVirtualSec / 60) % 60;
      const h = (directorVirtualSec / 3600) % 12;
      secondPivot.rotation.z = -(s / 60) * Math.PI * 2;
      minutePivot.rotation.z = -(m / 60) * Math.PI * 2;
      hourPivot.rotation.z = -(h / 12) * Math.PI * 2;

      tourbillonPivot.rotation.z -= 0.45 * Math.max(0.25, state.gearSpeed) * safeDt;
      directorBeatPhase += safeDt * (2.6 * state.balanceSpeed) * Math.PI * 2;
      balancePivot.rotation.z = Math.sin(directorBeatPhase) * 1.45;
      rotorPivot.rotation.z = Math.sin(directorBeatPhase * 0.08) * 0.52;
      animatedGears.forEach((g) => { g.mesh.rotation.z += g.speed * state.gearSpeed * safeDt; });
      crownPivot.rotation.x = 0;

      // Adapt camera framing cleanly for both 16:9 and 9:16 Reels exports
      const aspectPull = camera.aspect < 0.85 ? 1.55 : 1.0;
      const tx = state.cameraTarget[0] * DIR_SCALE;
      const ty = state.cameraTarget[1] * DIR_SCALE;
      const tz = state.cameraTarget[2] * DIR_SCALE;
      const dx = (state.cameraPos[0] - state.cameraTarget[0]) * DIR_SCALE * aspectPull;
      const dy = (state.cameraPos[1] - state.cameraTarget[1]) * DIR_SCALE * aspectPull;
      const dz = (state.cameraPos[2] - state.cameraTarget[2]) * DIR_SCALE * aspectPull;
      camera.position.set(tx + dx, ty + dy, tz + dz);
      controls.target.set(tx, ty, tz);
      camera.lookAt(tx, ty, tz);
      watchRoot.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      renderer.render(scene, camera);
    },
    getPartScreenAnchor: (
      key:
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
        | 'casebackEngraving',
      width: number,
      height: number
    ) => {
      let obj: THREE.Object3D | undefined;
      if (key === 'sapphire') obj = sapphireMesh;
      else if (key === 'barrel') obj = barrelTopMesh;
      else if (key === 'center') obj = gCenterMesh;
      else if (key === 'tourbillon') obj = upperCage;
      else if (key === 'balance') obj = balancePivot;
      else if (key === 'escape') obj = tourbillonPivot;
      else if (key === 'rotor') obj = rotorPivot;
      else if (key === 'case') obj = caseBody;
      else if (key === 'engravingTop') obj = topPlaque;
      else if (key === 'engravingBottom') obj = botPlaque;
      else if (key === 'sideSignature') obj = flankPlate;
      else if (key === 'casebackEngraving') obj = cbRingFace;
      if (!obj) return null;
      obj.getWorldPosition(projVec);
      projVec.project(camera);
      if (projVec.z < -1 || projVec.z > 1) return null;
      return {
        x: (projVec.x * 0.5 + 0.5) * width,
        y: (-projVec.y * 0.5 + 0.5) * height,
      };
    },
  };
  options?.onDirectorReady?.(directorAdapter);

  // --- Real Coupled Horological Physics Loop (60fps) ---
  let rafId = 0;
  let lastNow = performance.now();
  let lastClock = 0;
  let disposed = false;

  const tick = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    if (directorActive) return;

    // Couple camera/watch tilt into automatic gravity-pendulum rotor
    caliber.setGravityTilt(Math.atan2(camera.position.x, Math.max(0.5, Math.abs(camera.position.z))));

    // Step real differential equations & discrete Swiss-lever escapement
    const snap = caliber.step(dt, simSpeed);

    // Every rotating component derives strictly from the coupled physical caliber:
    secondPivot.rotation.z = snap.secondsAngle;
    minutePivot.rotation.z = snap.minuteAngle;
    hourPivot.rotation.z = snap.hourAngle;

    tourbillonPivot.rotation.z = snap.secondsAngle;
    balancePivot.rotation.z = snap.balanceAngle;
    rotorPivot.rotation.z = snap.rotorAngle;
    crownPivot.rotation.x = snap.crownAngle;

    // Exact tooth-ratio gear train propagation (front & back exhibition gears)
    if (animatedGears.length >= 10) {
      const zCenter = snap.secondsAngle * (16 / 34); // center wheel (34T)
      const zG1 = -zCenter * (34 / 30); // meshes center 34T -> 30T
      animatedGears[0].mesh.rotation.z = zCenter;
      animatedGears[1].mesh.rotation.z = zG1;
      animatedGears[2].mesh.rotation.z = -zG1 * (30 / 24); // meshes 30T -> 24T
      animatedGears[3].mesh.rotation.z = -zG1 * (30 / 24); // meshes 30T -> 24T
      const zBTop = -zCenter * (34 / 38); // meshes center 34T -> 38T
      animatedGears[4].mesh.rotation.z = zBTop;
      animatedGears[5].mesh.rotation.z = -zBTop * (38 / 28); // meshes 38T -> 28T
      const zBack1 = snap.barrelAngle; // 38T rear barrel drive
      animatedGears[6].mesh.rotation.z = zBack1;
      animatedGears[7].mesh.rotation.z = -zBack1 * (38 / 22); // meshes 38T -> 22T
      const zBack3 = -snap.barrelAngle * (38 / 30); // 30T rear train
      animatedGears[8].mesh.rotation.z = zBack3;
      animatedGears[9].mesh.rotation.z = -zBack3 * (30 / 26); // meshes 30T -> 26T
    }

    // Live clock & physical telemetry readout derived strictly from hands/physics
    if (now - lastClock > 120) {
      lastClock = now;
      const totalSec = (((-snap.hourAngle) / (Math.PI * 2)) * 43200) % 43200;
      const hh = Math.floor(totalSec / 3600) % 12 || 12;
      const mm = Math.floor((totalSec % 3600) / 60);
      const ss = Math.floor(totalSec % 60);
      clockEl.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
      const pr = Math.round(snap.powerReserve * 100);
      prReadoutEl.textContent = `PR ${pr}% · ${Math.round(snap.amplitudeDeg)}° · ${snap.beatHz.toFixed(1)}Hz`;
      prReadoutEl.style.color = pr < 12 ? '#ff6a4a' : '#FF9233';
    }

    explodeProgress = THREE.MathUtils.lerp(explodeProgress, explodeTarget, 1 - Math.exp(-6 * dt));
    applyExplode(explodeProgress);

    if (camTransition) {
      const k = 1 - Math.exp(-5.5 * dt);
      camera.position.lerp(camGoalPos, k);
      controls.target.lerp(camGoalTarget, k);
      if (camera.position.distanceToSquared(camGoalPos) < 0.002 && controls.target.distanceToSquared(camGoalTarget) < 0.002) {
        camTransition = false;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(tick);

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
    hudStyle.remove();
    controls.dispose();
    const disposedMats = new Set<THREE.Material>();
    const disposedGeos = new Set<THREE.BufferGeometry>();
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
          disposedGeos.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        });
      }
    });
    orangeMetalMap.dispose();
    tex.dispose();
    envRT?.dispose();
    renderer.dispose();
  };
}
