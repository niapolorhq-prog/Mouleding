import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { MechanicalCaliber } from './physics/MechanicalCaliber';
import { CinematicEngineAdapter, DirectorAnchorKey } from './types/cinematic';

/**
 * NIAPOLOR AM-03 — V12 Skeleton Tourbillon (Designed by Abdelkader Bahri)
 * Precision CAD-Level Pure Three.js Reconstruction (1 unit = 10 mm -> MM = 0.1)
 */
const MM = 0.1;

type Lang = 'ar' | 'en';
type EditionId = 'emerald' | 'orange' | 'crimson';
type PresetId = 'hero' | 'dial' | 'side' | 'back' | 'strap' | 'exploded';

interface EditionSpec {
  id: EditionId;
  label: { ar: string; en: string };
  swatch: string;
  accentHex: string;
  accentEmissive: string;
  strapHex: string;
  crownRingHex: string;
  rimHex: string;
  backdropGlow: string;
}

const EDITIONS: Record<EditionId, EditionSpec> = {
  emerald: {
    id: 'emerald',
    label: { ar: 'أخضر زمردي', en: 'Emerald' },
    swatch: '#10d06c',
    accentHex: '#0cc864',
    accentEmissive: '#04381c',
    strapHex: '#1d7e5b',
    crownRingHex: '#136b54',
    rimHex: '#18db74',
    backdropGlow: 'rgba(18, 160, 96, 0.16)',
  },
  orange: {
    id: 'orange',
    label: { ar: 'برتقالي فائق', en: 'Hyper Orange' },
    swatch: '#ff7a14',
    accentHex: '#f5750e',
    accentEmissive: '#451a00',
    strapHex: '#e0721b',
    crownRingHex: '#1e2025',
    rimHex: '#ff8e33',
    backdropGlow: 'rgba(255, 122, 20, 0.15)',
  },
  crimson: {
    id: 'crimson',
    label: { ar: 'أحمر قرمزي', en: 'Crimson' },
    swatch: '#ea1d2f',
    accentHex: '#dc1627',
    accentEmissive: '#420309',
    strapHex: '#16171b',
    crownRingHex: '#1b1c20',
    rimHex: '#ff3346',
    backdropGlow: 'rgba(220, 22, 39, 0.15)',
  },
};

interface CameraPreset {
  id: PresetId;
  pos: [number, number, number];
  target: [number, number, number];
  label: { ar: string; en: string };
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'hero', pos: [3.2, -1.8, 18.4], target: [0, -0.2, 0], label: { ar: 'رئيسي', en: 'Hero' } },
  { id: 'dial', pos: [0, 0, 10.6], target: [0, 0, 0.25], label: { ar: 'الواجهة', en: 'Front Dial' } },
  { id: 'side', pos: [-11.4, 0.8, 3.8], target: [0, 0, -0.15], label: { ar: 'الأجنحة الجانبية', en: 'Side Wings' } },
  { id: 'back', pos: [0, 0.1, -12.6], target: [0, 0, -0.3], label: { ar: 'الخلف', en: 'Caseback' } },
  { id: 'strap', pos: [5.4, 4.4, -12.4], target: [0, 1.4, -4.4], label: { ar: 'السوار والمشبك', en: 'Strap & Buckle' } },
  { id: 'exploded', pos: [14.0, 4.4, 14.6], target: [0, 0, 0.6], label: { ar: 'تفكيك', en: 'Explode' } },
];

const UI_COPY = {
  ar: {
    subtitle: 'تصميم عبد القادر بحري • V12 توربيون طائر',
    explode: 'تفكيك',
    reassemble: 'تجميع',
    pause: 'إيقاف',
    play: 'تشغيل',
    autoRotate: 'دوران تلقائي',
    langToggle: 'EN',
  },
  en: {
    subtitle: 'Designed by Abdelkader Bahri • V12 Flying Tourbillon',
    explode: 'Explode',
    reassemble: 'Assemble',
    pause: 'Pause',
    play: 'Resume',
    autoRotate: 'Auto-Rotate',
    langToggle: 'عربي',
  },
} as const;

export interface PureWatchAm03Options {
  onSwitchModel?: (model: 'am01' | 'am03' | 'cm01', lang: Lang) => void;
  onDirectorReady?: (adapter: CinematicEngineAdapter) => void;
  onOpenCinema?: (lang: Lang) => void;
  initialLang?: Lang;
}

// ---------------------------------------------------------------------------
// GEOMETRY & CURVE HELPERS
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

/**
 * Superellipse-style architectural tonneau contour matching the reference video.
 */
function sampleTonneauPoints(halfW: number, halfH: number, nExp = 3.2, segs = 96, bulgeY = 0): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / nExp) * halfW;
    const yBase = Math.sign(s) * Math.pow(Math.abs(s), 2 / nExp) * halfH;
    const y = yBase + Math.sign(s) * Math.pow(Math.abs(s), 3) * bulgeY;
    pts.push(new THREE.Vector2(x, y));
  }
  return pts;
}

function createTonneauShape(halfW: number, halfH: number, nExp = 3.2, segs = 96, bulgeY = 0): THREE.Shape {
  const pts = sampleTonneauPoints(halfW, halfH, nExp, segs, bulgeY);
  const s = new THREE.Shape();
  s.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i].x, pts[i].y);
  s.closePath();
  return s;
}

function createTonneauPath(halfW: number, halfH: number, nExp = 3.2, segs = 96, bulgeY = 0): THREE.Path {
  const pts = sampleTonneauPoints(halfW, halfH, nExp, segs, bulgeY).reverse();
  const p = new THREE.Path();
  p.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i].x, pts[i].y);
  p.closePath();
  return p;
}

/** Clockwise circular hole path for real drilled screw through-holes in THREE.Shape.holes */
function createCirclePath(cx: number, cy: number, r: number, segs = 24): THREE.Path {
  const p = new THREE.Path();
  p.absarc(cx, cy, r, 0, Math.PI * 2, true);
  if (segs > 0) p.closePath();
  return p;
}

/**
 * Normalizes planar XY UVs of an Extrude/ShapeGeometry so canvas textures align identically.
 */
function applyPlanarUVs(geo: THREE.BufferGeometry, halfW: number, halfH: number, flipX = false): void {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const uRaw = pos.getX(i) / (halfW * 2) + 0.5;
    uv[i * 2] = flipX ? 1 - uRaw : uRaw;
    uv[i * 2 + 1] = pos.getY(i) / (halfH * 2) + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function createGearShape(teeth: number, outerR: number, rootR: number, innerR: number, spokes = 5): THREE.Shape {
  const s = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  // Center tooth #0 symmetrically at angle 0 so gear meshing phase math is exact
  const halfRoot = step * 0.27;
  const halfTip = step * 0.13;
  for (let i = 0; i < teeth; i++) {
    const c = i * step;
    const p0 = c - step * 0.5;
    const p1 = c - halfRoot;
    const p2 = c - halfTip;
    const p3 = c + halfTip;
    const p4 = c + halfRoot;
    if (i === 0) s.moveTo(Math.cos(p0) * rootR, Math.sin(p0) * rootR);
    else s.lineTo(Math.cos(p0) * rootR, Math.sin(p0) * rootR);
    s.lineTo(Math.cos(p1) * rootR, Math.sin(p1) * rootR);
    s.lineTo(Math.cos(p2) * outerR, Math.sin(p2) * outerR);
    s.lineTo(Math.cos(p3) * outerR, Math.sin(p3) * outerR);
    s.lineTo(Math.cos(p4) * rootR, Math.sin(p4) * rootR);
  }
  s.closePath();

  if (innerR > 0 && spokes > 0) {
    const holeROut = rootR * 0.78;
    if (holeROut > innerR + 0.03) {
      const spStep = (Math.PI * 2) / spokes;
      const gap = spStep * 0.24;
      for (let i = 0; i < spokes; i++) {
        const start = i * spStep + gap * 0.5;
        const end = (i + 1) * spStep - gap * 0.5;
        const hole = new THREE.Path();
        hole.moveTo(Math.cos(start) * innerR, Math.sin(start) * innerR);
        const segs = 10;
        for (let k = 0; k <= segs; k++) {
          const a = start + ((end - start) * k) / segs;
          hole.lineTo(Math.cos(a) * holeROut, Math.sin(a) * holeROut);
        }
        for (let k = segs; k >= 0; k--) {
          const a = start + ((end - start) * k) / segs;
          hole.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
        }
        hole.closePath();
        s.holes.push(hole);
      }
    }
  }
  return s;
}

/**
 * Exact phase offset so a tooth of gear A seats cleanly in the valley between two teeth of gear B
 * when gear B's center lies at angle phi (radians) from gear A's center.
 */
function meshPhase(zA: number, thetaA: number, zB: number, phi: number): number {
  return phi + Math.PI + (Math.PI - zA * (thetaA - phi)) / zB;
}

/**
 * Builds a single smooth, continuous, ergonomically curved rubber strap half as one lofted BufferGeometry
 * (zero brick gaps, tapered width, beveled edges, exact end frame returned for buckle alignment!).
 */
function buildSmoothCurvedStrapHalf(
  dir: 1 | -1,
  curvePts: THREE.Vector3[],
  widthStartMM: number,
  widthEndMM: number,
  thickStartMM: number,
  thickEndMM: number,
  steps = 44
): {
  geometry: THREE.BufferGeometry;
  endPos: THREE.Vector3;
  endTan: THREE.Vector3;
  endNormal: THREE.Vector3;
  endWidth: number;
  updateCurve: (newPts: THREE.Vector3[]) => { endPos: THREE.Vector3; endTan: THREE.Vector3; endNormal: THREE.Vector3 };
} {
  const curve = new THREE.CatmullRomCurve3(curvePts);
  const up = new THREE.Vector3(1, 0, 0); // strap width axis = X

  // 12-point beveled rounded-rectangle cross-section in (width u, thickness v)
  const crossProfile: [number, number][] = [
    [-0.46, -0.5],
    [0.46, -0.5],
    [0.5, -0.32],
    [0.5, 0.32],
    [0.42, 0.5],
    [0.24, 0.5],
    [0.2, 0.58], // subtle raised center racing spine
    [-0.2, 0.58],
    [-0.24, 0.5],
    [-0.42, 0.5],
    [-0.5, 0.32],
    [-0.5, -0.32],
  ];
  const ringLen = crossProfile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const tmpV = new THREE.Vector3();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPoint(t, tmpPos);
    curve.getTangent(t, tmpTan).normalize();
    // Outward normal points in YZ plane perpendicular to tangent and X
    tmpNorm.crossVectors(up, tmpTan).normalize();
    if (dir === -1) tmpNorm.negate();

    const w = THREE.MathUtils.lerp(widthStartMM, widthEndMM, Math.pow(t, 0.85)) * MM;
    const h = THREE.MathUtils.lerp(thickStartMM, thickEndMM, t) * MM;
    // Smoothly taper off the raised center spine past the shoulder (t > 0.38)
    const spineFade = THREE.MathUtils.clamp(1 - (t - 0.16) / 0.34, 0, 1);

    for (let j = 0; j < ringLen; j++) {
      const pu = crossProfile[j][0];
      let pv = crossProfile[j][1];
      if (pv > 0.5) pv = 0.5 + (pv - 0.5) * spineFade;
      tmpV.copy(tmpPos).addScaledVector(up, pu * w).addScaledVector(tmpNorm, pv * h);
      positions.push(tmpV.x, tmpV.y, tmpV.z);
      uvs.push(j / ringLen, t * 4);
    }
  }

  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < ringLen; j++) {
      const jn = (j + 1) % ringLen;
      const a = i * ringLen + j;
      const b = (i + 1) * ringLen + j;
      const c = (i + 1) * ringLen + jn;
      const d = i * ringLen + jn;
      if (dir === 1) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  // Cap both ends cleanly
  const startCenterIdx = positions.length / 3;
  const p0 = curve.getPoint(0);
  positions.push(p0.x, p0.y, p0.z);
  uvs.push(0.5, 0);
  for (let j = 0; j < ringLen; j++) {
    const jn = (j + 1) % ringLen;
    if (dir === 1) indices.push(startCenterIdx, jn, j);
    else indices.push(startCenterIdx, j, jn);
  }

  const endCenterIdx = positions.length / 3;
  const p1 = curve.getPoint(1);
  const t1 = curve.getTangent(1).normalize();
  const n1 = new THREE.Vector3().crossVectors(up, t1).normalize();
  if (dir === -1) n1.negate();
  positions.push(p1.x, p1.y, p1.z);
  uvs.push(0.5, 4);
  const base = steps * ringLen;
  for (let j = 0; j < ringLen; j++) {
    const jn = (j + 1) % ringLen;
    if (dir === 1) indices.push(endCenterIdx, base + j, base + jn);
    else indices.push(endCenterIdx, base + jn, base + j);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const updateCurve = (newPts: THREE.Vector3[]) => {
    const c = new THREE.CatmullRomCurve3(newPts);
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      c.getPoint(t, tmpPos);
      c.getTangent(t, tmpTan).normalize();
      tmpNorm.crossVectors(up, tmpTan).normalize();
      if (dir === -1) tmpNorm.negate();
      const w = THREE.MathUtils.lerp(widthStartMM, widthEndMM, Math.pow(t, 0.85)) * MM;
      const h = THREE.MathUtils.lerp(thickStartMM, thickEndMM, t) * MM;
      const spineFade = THREE.MathUtils.clamp(1 - (t - 0.16) / 0.34, 0, 1);
      for (let j = 0; j < ringLen; j++) {
        const pu = crossProfile[j][0];
        let pv = crossProfile[j][1];
        if (pv > 0.5) pv = 0.5 + (pv - 0.5) * spineFade;
        tmpV.copy(tmpPos).addScaledVector(up, pu * w).addScaledVector(tmpNorm, pv * h);
        const idx = (i * ringLen + j) * 3;
        arr[idx] = tmpV.x;
        arr[idx + 1] = tmpV.y;
        arr[idx + 2] = tmpV.z;
      }
    }
    const np0 = c.getPoint(0);
    arr[startCenterIdx * 3] = np0.x;
    arr[startCenterIdx * 3 + 1] = np0.y;
    arr[startCenterIdx * 3 + 2] = np0.z;
    const np1 = c.getPoint(1);
    const nt1 = c.getTangent(1).normalize();
    const nn1 = new THREE.Vector3().crossVectors(up, nt1).normalize();
    if (dir === -1) nn1.negate();
    arr[endCenterIdx * 3] = np1.x;
    arr[endCenterIdx * 3 + 1] = np1.y;
    arr[endCenterIdx * 3 + 2] = np1.z;
    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return { endPos: np1, endTan: nt1, endNormal: nn1 };
  };

  return {
    geometry,
    endPos: p1,
    endTan: t1,
    endNormal: n1,
    endWidth: widthEndMM * MM,
    updateCurve,
  };
}

// ---------------------------------------------------------------------------
// PROCEDURAL PBR TEXTURES
// ---------------------------------------------------------------------------
function createTextures(aniso: number) {
  const disposables: THREE.Texture[] = [];
  const reg = (t: THREE.CanvasTexture) => {
    disposables.push(t);
    return t;
  };
  let seed = 3107;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Studio Backdrop
  const makeBackdrop = (glowColor: string) => {
    const [c, ctx] = makeCanvas(1024, 1024);
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, 1024, 1024);
    const g = ctx.createRadialGradient(512, 470, 30, 512, 512, 520);
    g.addColorStop(0, glowColor);
    g.addColorStop(0.45, 'rgba(18, 22, 26, 0.14)');
    g.addColorStop(1, 'rgba(5, 6, 8, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);
    return finalizeTex(c, true, aniso);
  };
  const backdrop = reg(makeBackdrop(EDITIONS.emerald.backdropGlow));

  // 2. Brushed Black DLC Titanium (high-contrast metallic satin grain)
  const [dlcC, dlcCtx] = makeCanvas(512, 512);
  const [dlcB, dlcBCtx] = makeCanvas(512, 512);
  const [dlcR, dlcRCtx] = makeCanvas(512, 512);
  dlcCtx.fillStyle = '#2d3037';
  dlcCtx.fillRect(0, 0, 512, 512);
  dlcBCtx.fillStyle = '#808080';
  dlcBCtx.fillRect(0, 0, 512, 512);
  dlcRCtx.fillStyle = '#4e4e4e';
  dlcRCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) {
    const v = 42 + Math.floor((rand() - 0.5) * 22 + Math.sin(y * 0.22) * 5);
    dlcCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    dlcCtx.fillRect(0, y, 512, 1);
    const bv = 100 + Math.floor(rand() * 58);
    dlcBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    dlcBCtx.fillRect(0, y, 512, 1);
    const rv = 64 + Math.floor(rand() * 32);
    dlcRCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    dlcRCtx.fillRect(0, y, 512, 1);
  }
  const dlcMap = reg(finalizeTex(dlcC, true, aniso, 2, 2));
  const dlcBump = reg(finalizeTex(dlcB, false, aniso, 2, 2));
  const dlcRough = reg(finalizeTex(dlcR, false, aniso, 2, 2));

  // 3. Honeycomb Perforated Carbon Grille Dial
  const [hcC, hcCtx] = makeCanvas(1024, 1024);
  const [hcB, hcBCtx] = makeCanvas(1024, 1024);
  hcCtx.fillStyle = '#1b1d22';
  hcCtx.fillRect(0, 0, 1024, 1024);
  hcBCtx.fillStyle = '#e0e0e0';
  hcBCtx.fillRect(0, 0, 1024, 1024);
  const hexR = 14;
  const dx = hexR * 1.73;
  const dy = hexR * 1.5;
  for (let row = -1; row < 1024 / dy + 2; row++) {
    for (let col = -1; col < 1024 / dx + 2; col++) {
      const cx = col * dx + (row % 2 === 0 ? 0 : dx * 0.5);
      const cy = row * dy;
      const drawHex = (ctx: CanvasRenderingContext2D, r: number, fill: string) => {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k + Math.PI / 6;
          if (k === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      drawHex(hcCtx, hexR * 0.72, '#030406');
      drawHex(hcBCtx, hexR * 0.72, '#181818');
      // Subtle top rim bevel on each hex cell
      hcCtx.strokeStyle = 'rgba(255,255,255,0.06)';
      hcCtx.lineWidth = 1.5;
      hcCtx.stroke();
    }
  }
  const honeycombMap = reg(finalizeTex(hcC, true, aniso, 2.2, 2.2));
  const honeycombBump = reg(finalizeTex(hcB, false, aniso, 2.2, 2.2));

  // 4. Anodized Brushed Grain Bump
  const [anB, anBCtx] = makeCanvas(256, 256);
  anBCtx.fillStyle = '#808080';
  anBCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const bv = 108 + Math.floor(rand() * 42);
    anBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    anBCtx.fillRect(0, y, 256, 1);
  }
  const anodizedBump = reg(finalizeTex(anB, false, aniso, 2, 2));

  // 5. Fine Vulcanized Rubber Micro-Texture
  const [rbB, rbBCtx] = makeCanvas(256, 256);
  rbBCtx.fillStyle = '#808080';
  rbBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 102 + Math.floor(rand() * 52);
    rbBCtx.fillStyle = `rgb(${v},${v},${v})`;
    rbBCtx.fillRect(rand() * 256, rand() * 256, 1.4, 1.4);
  }
  const rubberBump = reg(finalizeTex(rbB, false, aniso, 4, 4));

  // 6. Chapter Flange Minute Track & Numerals (aligned strictly onto the stepped flange!)
  const [chC, chCtx] = makeCanvas(1024, 1024);
  chCtx.clearRect(0, 0, 1024, 1024);
  const cx = 512;
  const cy = 512;
  for (let m = 0; m < 60; m++) {
    const a = (m / 60) * Math.PI * 2 - Math.PI / 2;
    const isMajor = m % 5 === 0;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rx = 472;
    const ry = 478;
    const nExp = 3.2;
    const norm = Math.pow(Math.abs(cos), nExp) + Math.pow(Math.abs(sin), nExp);
    const scale = 1 / Math.pow(norm || 1, 1 / nExp);
    const xOut = cx + cos * scale * rx;
    const yOut = cy + sin * scale * ry;
    const len = isMajor ? 28 : 14;
    const xIn = cx + cos * (scale * rx - len);
    const yIn = cy + sin * (scale * ry - len);
    chCtx.strokeStyle = isMajor ? '#f4f7fb' : 'rgba(218,226,236,0.72)';
    chCtx.lineWidth = isMajor ? 5 : 2.6;
    chCtx.beginPath();
    chCtx.moveTo(xOut, yOut);
    chCtx.lineTo(xIn, yIn);
    chCtx.stroke();

    if (isMajor) {
      const label = m === 0 ? '60' : String(m).padStart(2, '0');
      const tx = cx + cos * (scale * rx - 50);
      const ty = cy + sin * (scale * ry - 50);
      chCtx.save();
      chCtx.translate(tx, ty);
      chCtx.font = '700 22px "JetBrains Mono", monospace';
      chCtx.fillStyle = '#e8eef5';
      chCtx.textAlign = 'center';
      chCtx.textBaseline = 'middle';
      chCtx.fillText(label, 0, 0);
      chCtx.restore();
    }
  }
  // Permanent laser-engraved "TUNISIA MADE" micro-signature on 6 o'clock chapter flange
  chCtx.save();
  chCtx.font = '700 18px "JetBrains Mono", monospace';
  chCtx.fillStyle = 'rgba(235, 241, 249, 0.92)';
  chCtx.textAlign = 'center';
  chCtx.textBaseline = 'middle';
  chCtx.fillText('TUNISIA', cx - 64, 982);
  chCtx.fillText('MADE', cx + 64, 982);
  chCtx.restore();
  const chapterMap = reg(finalizeTex(chC, true, aniso));

  // 7. Tourbillon Sub-Seconds Ring Texture
  const [tbC, tbCtx] = makeCanvas(512, 512);
  tbCtx.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    const rOut = 238;
    const rIn = major ? 204 : 220;
    tbCtx.strokeStyle = major ? '#f4f8ff' : 'rgba(205,214,226,0.68)';
    tbCtx.lineWidth = major ? 5.5 : 2.6;
    tbCtx.beginPath();
    tbCtx.moveTo(256 + Math.cos(a) * rOut, 256 + Math.sin(a) * rOut);
    tbCtx.lineTo(256 + Math.cos(a) * rIn, 256 + Math.sin(a) * rIn);
    tbCtx.stroke();
  }
  const tourbRingMap = reg(finalizeTex(tbC, true, aniso));

  // 8. Center Spine Plaque (crisp vertical badge + LIVE rolling hour drum + TUNISIA MADE!)
  const [spC, spCtx] = makeCanvas(256, 640);
  const drawSpineCanvas = (activeHour: number) => {
    const hNow = ((activeHour - 1) % 12 + 12) % 12 + 1;
    const hPrev = ((hNow - 2) % 12 + 12) % 12 + 1;
    const hNext = (hNow % 12) + 1;
    spCtx.fillStyle = '#181a1f';
    spCtx.fillRect(0, 0, 256, 640);
    for (let y = 0; y < 640; y += 2) {
      spCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      spCtx.fillRect(0, y, 256, 1);
    }
    spCtx.strokeStyle = '#c8d0dc';
    spCtx.lineWidth = 6;
    spCtx.strokeRect(10, 10, 236, 620);

    spCtx.fillStyle = '#f4f7fb';
    spCtx.textAlign = 'center';
    spCtx.textBaseline = 'middle';
    spCtx.font = '700 34px "Cinzel", serif';
    spCtx.fillText('NIAPOLOR', 128, 78);
    spCtx.fillStyle = '#aeb6c2';
    spCtx.font = '700 28px "JetBrains Mono", monospace';
    spCtx.fillText('AM-03', 128, 134);

    // Recessed rolling mechanical hour drum window
    spCtx.fillStyle = '#07080b';
    spCtx.fillRect(38, 185, 180, 240);
    spCtx.strokeStyle = '#d4dce6';
    spCtx.lineWidth = 4;
    spCtx.strokeRect(38, 185, 180, 240);
    spCtx.fillStyle = 'rgba(255,255,255,0.22)';
    spCtx.font = '700 44px "JetBrains Mono", monospace';
    spCtx.fillText(String(hPrev).padStart(2, '0'), 128, 242);
    spCtx.fillStyle = '#f8fafc';
    spCtx.font = '700 66px "JetBrains Mono", monospace';
    spCtx.fillText(String(hNow).padStart(2, '0'), 128, 308);
    spCtx.fillStyle = 'rgba(255,255,255,0.22)';
    spCtx.font = '700 44px "JetBrains Mono", monospace';
    spCtx.fillText(String(hNext).padStart(2, '0'), 128, 376);

    // Bottom engraved V12 badge + authentic TUNISIA MADE signature
    spCtx.fillStyle = '#dce2ea';
    spCtx.font = '700 26px "JetBrains Mono", monospace';
    spCtx.fillText('V12 AUTO', 128, 492);
    spCtx.fillStyle = '#c5d0df';
    spCtx.font = '700 18px "JetBrains Mono", monospace';
    spCtx.fillText('TUNISIA MADE', 128, 545);
  };
  drawSpineCanvas(12);
  const spineMap = reg(finalizeTex(spC, true, aniso));
  let lastSpineHour = 12;
  const updateSpineHour = (hour: number) => {
    const h = ((Math.round(hour) - 1) % 12 + 12) % 12 + 1;
    if (h === lastSpineHour) return;
    lastSpineHour = h;
    drawSpineCanvas(h);
    spineMap.needsUpdate = true;
  };

  // 9. Caseback Engraved Tonneau Plate (transparent center exhibition window + TUNISIA MADE)
  const [cbC, cbCtx] = makeCanvas(1024, 1024);
  cbCtx.fillStyle = '#1f2228';
  cbCtx.fillRect(0, 0, 1024, 1024);
  for (let y = 0; y < 1024; y += 2) {
    cbCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
    cbCtx.fillRect(0, y, 1024, 1);
  }
  cbCtx.strokeStyle = 'rgba(218,226,236,0.32)';
  cbCtx.lineWidth = 8;
  cbCtx.beginPath();
  cbCtx.roundRect(36, 36, 952, 952, 180);
  cbCtx.stroke();

  // Subtle recessed shadow + laser-etched bright metallic text helper
  const drawEngraved = (txt: string, x: number, y: number, font: string, fill: string) => {
    cbCtx.font = font;
    cbCtx.fillStyle = 'rgba(0,0,0,0.72)';
    cbCtx.fillText(txt, x, y + 2);
    cbCtx.fillStyle = fill;
    cbCtx.fillText(txt, x, y);
  };
  cbCtx.textAlign = 'center';
  cbCtx.textBaseline = 'middle';
  drawEngraved('NIAPOLOR  AM-03', 512, 108, '700 50px "Cinzel", serif', '#e6ecf5');
  drawEngraved('V12 SKELETON TOURBILLON • EDITION 01/03', 512, 166, '600 24px "JetBrains Mono", monospace', '#a6b0bf');
  drawEngraved('DESIGNED BY ABDELKADER BAHRI', 512, 858, '600 28px "JetBrains Mono", monospace', '#d8e0eb');
  drawEngraved('TUNISIA MADE  •  TITANIUM DLC  •  SAPPHIRE  •  50M', 512, 916, '700 22px "JetBrains Mono", monospace', '#e8eef7');

  cbCtx.save();
  cbCtx.globalCompositeOperation = 'destination-out';
  cbCtx.beginPath();
  cbCtx.roundRect(190, 214, 644, 596, 115);
  cbCtx.fill();
  cbCtx.restore();
  const casebackMap = reg(finalizeTex(cbC, true, aniso));

  // 10. Buckle Engraved Bar Texture
  const [bkC, bkCtx] = makeCanvas(512, 192);
  bkCtx.fillStyle = '#202228';
  bkCtx.fillRect(0, 0, 512, 192);
  for (let y = 0; y < 192; y += 2) {
    bkCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    bkCtx.fillRect(0, y, 512, 1);
  }
  bkCtx.strokeStyle = 'rgba(210,218,228,0.28)';
  bkCtx.lineWidth = 6;
  bkCtx.strokeRect(12, 12, 488, 168);
  bkCtx.fillStyle = '#e5ebf2';
  bkCtx.textAlign = 'center';
  bkCtx.textBaseline = 'middle';
  bkCtx.font = '700 62px "Cinzel", serif';
  bkCtx.fillText('NIAPOLOR', 256, 98);
  const buckleMap = reg(finalizeTex(bkC, true, aniso));

  // 11. Geneva-Stripe Rear Movement Plate Texture
  const [mvC, mvCtx] = makeCanvas(512, 512);
  mvCtx.fillStyle = '#2d3138';
  mvCtx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 32) {
    const g = mvCtx.createLinearGradient(x, 0, x + 32, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.5, 'rgba(20,22,26,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0.05)');
    mvCtx.fillStyle = g;
    mvCtx.fillRect(x, 0, 32, 512);
  }
  const genevaMap = reg(finalizeTex(mvC, true, aniso));

  return {
    backdrop,
    updateBackdropGlow: (glowColor: string) => {
      const [c, ctx] = makeCanvas(1024, 1024);
      ctx.fillStyle = '#050608';
      ctx.fillRect(0, 0, 1024, 1024);
      const g = ctx.createRadialGradient(512, 470, 30, 512, 512, 520);
      g.addColorStop(0, glowColor);
      g.addColorStop(0.45, 'rgba(18, 22, 26, 0.14)');
      g.addColorStop(1, 'rgba(5, 6, 8, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 1024);
      backdrop.image = c;
      backdrop.needsUpdate = true;
    },
    dlcMap,
    dlcBump,
    dlcRough,
    honeycombMap,
    honeycombBump,
    anodizedBump,
    rubberBump,
    chapterMap,
    tourbRingMap,
    spineMap,
    updateSpineHour,
    casebackMap,
    buckleMap,
    genevaMap,
    dispose: () => disposables.forEach((t) => t.dispose()),
  };
}

function showWatchErrorCard(container: HTMLElement, message: string, isContextLost = false): void {
  const existing = container.querySelector('[data-niap-error]');
  if (existing) existing.remove();
  const card = document.createElement('div');
  card.setAttribute('data-niap-error', '1');
  card.dir = 'rtl';
  card.style.cssText = 'position:absolute;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,10,12,0.96);color:#f1f3f6;font-family:"Cairo","Plus Jakarta Sans",sans-serif;text-align:center;box-sizing:border-box;';
  const inner = document.createElement('div');
  inner.style.cssText = 'max-width:420px;width:100%;background:#121318;border:1px solid rgba(16,208,108,0.4);border-radius:14px;padding:20px;';
  const h = document.createElement('h2');
  h.textContent = isContextLost ? 'توقف العرض ثلاثي الأبعاد مؤقتاً' : 'تعذر تشغيل AM-03';
  h.style.cssText = 'margin:0 0 8px;font-size:16px;font-weight:700;color:#10d06c;';
  const p = document.createElement('p');
  p.textContent = isContextLost
    ? 'أغلق التبويبات غير المستخدمة ثم أعد تحميل الصفحة.'
    : 'حدث خطأ أثناء تهيئة WebGL.';
  p.style.cssText = 'margin:0 0 12px;font-size:13px;color:#cbd1dc;';
  const pre = document.createElement('pre');
  pre.dir = 'ltr';
  pre.textContent = message.slice(0, 260);
  pre.style.cssText = 'margin:0 0 14px;padding:8px;border-radius:8px;background:#08090c;font-size:11px;color:#9aa3b2;white-space:pre-wrap;word-break:break-word;text-align:left;';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'إعادة التحميل';
  btn.style.cssText = 'cursor:pointer;border:none;background:#10d06c;color:#050a07;font-weight:700;border-radius:8px;padding:8px 16px;font-size:12px;font-family:inherit;';
  btn.onclick = () => window.location.reload();
  inner.append(h, p, pre, btn);
  card.appendChild(inner);
  container.appendChild(card);
}

// ---------------------------------------------------------------------------
// PUBLIC MOUNT
// ---------------------------------------------------------------------------
export function mountPureWatchAm03(container: HTMLElement, options?: PureWatchAm03Options): () => void {
  try {
    return mountPureWatchAm03Core(container, options);
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error('[NIAPOLOR AM-03] Failed to initialize 3D scene:', err);
    showWatchErrorCard(container, msg, false);
    return () => {
      const card = container.querySelector('[data-niap-error]');
      if (card) card.remove();
    };
  }
}

function mountPureWatchAm03Core(container: HTMLElement, options?: PureWatchAm03Options): () => void {
  container.innerHTML = '';
  container.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;background:#050608;color:#f1f3f6;font-family:"Cairo","Plus Jakarta Sans",sans-serif;';

  const viewport = document.createElement('div');
  viewport.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:grab;';
  container.appendChild(viewport);

  const isSoftwareGl = (() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  })();

  let created: THREE.WebGLRenderer | null = null;
  let lastErr: unknown = null;
  const attempts: THREE.WebGLRendererParameters[] = [
    { antialias: !isSoftwareGl, alpha: false, powerPreference: 'high-performance' },
    { antialias: false, alpha: false, powerPreference: 'default' },
  ];
  for (const opts of attempts) {
    try {
      created = new THREE.WebGLRenderer(opts);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!created) throw lastErr instanceof Error ? lastErr : new Error('WebGL context failed');
  const renderer = created;

  const isCompactMobile = Math.min(window.innerWidth, window.innerHeight) < 600;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, isCompactMobile ? 1.75 : 2));
  renderer.setSize(viewport.clientWidth || window.innerWidth, viewport.clientHeight || window.innerHeight);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  viewport.appendChild(renderer.domElement);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    showWatchErrorCard(container, 'WebGL context lost', true);
  };
  const onContextRestored = () => {
    const card = container.querySelector('[data-niap-error]');
    if (card) card.remove();
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

  const aniso = renderer.capabilities.getMaxAnisotropy();
  const tex = createTextures(aniso);
  const scene = new THREE.Scene();
  scene.background = tex.backdrop;

  let envRT: THREE.WebGLRenderTarget | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(new RoomEnvironment(), 0.03);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1.05;
    pmrem.dispose();
  } catch (e) {
    console.warn('[NIAPOLOR AM-03] PMREM fallback:', e);
  }

  const aspect = (viewport.clientWidth || window.innerWidth) / Math.max(1, viewport.clientHeight || window.innerHeight);
  const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 200);
  const initDist = aspect < 0.85 ? 18.8 * (0.94 / Math.max(0.48, aspect)) : 18.4;
  camera.position.set(aspect < 0.85 ? 0 : 3.2, -1.2, Math.min(32, initDist));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.065;
  controls.minDistance = 4.2;
  controls.maxDistance = 38;
  controls.target.set(0, -0.2, 0);
  controls.update();

  // High-contrast supercar studio lighting rig
  const keyLight = new THREE.DirectionalLight('#f8fbff', 3.4);
  keyLight.position.set(-9, 13, 15);
  keyLight.castShadow = !isSoftwareGl;
  const shadowSize = isCompactMobile || renderer.capabilities.maxTextureSize < 2048 ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 45;
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 9;
  keyLight.shadow.camera.bottom = -9;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(EDITIONS.emerald.rimHex, 3.0);
  rimLight.position.set(12, 4, -10);
  scene.add(rimLight);

  const wingSpec = new THREE.DirectionalLight('#eef6ff', 1.7);
  wingSpec.position.set(-14, 1.5, 4);
  scene.add(wingSpec);

  const fillLight = new THREE.DirectionalLight('#b9c6d6', 0.65);
  fillLight.position.set(9, -4, 11);
  scene.add(fillLight);

  const backFill = new THREE.DirectionalLight('#d5dde8', 1.0);
  backFill.position.set(-2, 5, -15);
  scene.add(backFill);

  scene.add(new THREE.HemisphereLight('#90a0b4', '#080e0b', 0.28));

  // Studio softbox panel strips matching reference video macro reflections (skipped on software WebGL)
  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const softTop = new THREE.RectAreaLight('#f7fbff', 3.4, 14, 3.2);
    softTop.position.set(0, 10.5, 9.5);
    softTop.lookAt(0, 0, 0);
    scene.add(softTop);

    const softLeft = new THREE.RectAreaLight('#e2ecf8', 2.6, 4.0, 12);
    softLeft.position.set(-10.5, 1.0, 5.5);
    softLeft.lookAt(0, 0, 0);
    scene.add(softLeft);
  }

  // --- Shared PBR Materials (anisotropic brushed DLC + velvety FKM rubber + AR corundum sapphire) ---
  const matCaseDLC = new THREE.MeshPhysicalMaterial({
    color: '#24272d',
    map: tex.dlcMap,
    bumpMap: tex.dlcBump,
    bumpScale: 0.016,
    roughnessMap: tex.dlcRough,
    metalness: 0.92,
    roughness: 0.26,
    anisotropy: 0.65,
    anisotropyRotation: 0,
    clearcoat: 0.3,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.4,
  });
  const matCasePolished = new THREE.MeshPhysicalMaterial({
    color: '#464b55',
    metalness: 0.97,
    roughness: 0.12,
    clearcoat: 0.6,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.65,
  });
  const matSteelBright = new THREE.MeshPhysicalMaterial({
    color: '#d8dee6',
    metalness: 0.95,
    roughness: 0.18,
    clearcoat: 0.3,
    envMapIntensity: 1.5,
  });
  const matGunmetal = new THREE.MeshPhysicalMaterial({
    color: '#3c424c',
    metalness: 0.9,
    roughness: 0.3,
    envMapIntensity: 1.15,
  });
  const matAccent = new THREE.MeshPhysicalMaterial({
    color: EDITIONS.emerald.accentHex,
    emissive: EDITIONS.emerald.accentEmissive,
    emissiveIntensity: 0.22,
    bumpMap: tex.anodizedBump,
    bumpScale: 0.008,
    metalness: 0.92,
    roughness: 0.15,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.85,
  });
  const matStrap = new THREE.MeshStandardMaterial({
    color: EDITIONS.emerald.strapHex,
    bumpMap: tex.rubberBump,
    bumpScale: 0.016,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.32,
  });
  const matCrownRing = new THREE.MeshStandardMaterial({
    color: EDITIONS.emerald.crownRingHex,
    bumpMap: tex.rubberBump,
    bumpScale: 0.02,
    roughness: 0.78,
    metalness: 0.08,
  });
  const matHoneycomb = new THREE.MeshStandardMaterial({
    color: '#9ea5b0',
    map: tex.honeycombMap,
    bumpMap: tex.honeycombBump,
    bumpScale: 0.036,
    metalness: 0.65,
    roughness: 0.4,
    envMapIntensity: 0.95,
  });
  const matCopper = new THREE.MeshPhysicalMaterial({
    color: '#e08e3a',
    metalness: 0.95,
    roughness: 0.18,
    envMapIntensity: 1.5,
  });
  const matRuby = new THREE.MeshPhysicalMaterial({
    color: '#b01256',
    emissive: '#78093b',
    emissiveIntensity: 0.52,
    roughness: 0.05,
    metalness: 0.1,
    clearcoat: 1.0,
  });
  const matBlued = new THREE.MeshPhysicalMaterial({
    color: '#1864e6',
    emissive: '#07225c',
    emissiveIntensity: 0.32,
    metalness: 0.92,
    roughness: 0.14,
    clearcoat: 0.6,
  });
  const matLume = new THREE.MeshStandardMaterial({
    color: '#f5f9ff',
    emissive: '#dceaff',
    emissiveIntensity: 0.75,
    roughness: 0.22,
  });
  const matSapphire = new THREE.MeshPhysicalMaterial({
    color: '#d4e4f7',
    metalness: 0,
    roughness: 0.018,
    ior: 1.77, // Corundum sapphire optical refractive index
    reflectivity: 0.95,
    specularIntensity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.095,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const matCavity = new THREE.MeshStandardMaterial({ color: '#050608', roughness: 0.96, metalness: 0.04 });

  // Countersunk ISO 10642 3-lobe security screw (with conical countersunk neck!)
  const buildScrew = (radiusMM: number, heightMM: number, mat: THREE.Material, withWell = false) => {
    const g = new THREE.Group();
    if (withWell) {
      const well = new THREE.Mesh(
        new THREE.RingGeometry(radiusMM * 0.98 * MM, radiusMM * 1.24 * MM, 28),
        matCavity
      );
      well.position.z = heightMM * 0.3 * MM;
      g.add(well);
    }
    const head = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusMM * MM, radiusMM * 0.88 * MM, heightMM * MM, 24),
      mat
    );
    head.rotation.x = Math.PI / 2;
    g.add(head);
    // Machined conical countersunk seat neck under the screw head
    const csNeck = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusMM * 0.86 * MM, radiusMM * 0.56 * MM, heightMM * 0.52 * MM, 20),
      mat
    );
    csNeck.rotation.x = Math.PI / 2;
    csNeck.position.z = -heightMM * 0.62 * MM;
    g.add(csNeck);
    const centerHole = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusMM * 0.32 * MM, radiusMM * 0.32 * MM, (heightMM + 0.14) * MM, 12),
      matCavity
    );
    centerHole.rotation.x = Math.PI / 2;
    g.add(centerHole);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const lobe = new THREE.Mesh(
        new THREE.BoxGeometry(radiusMM * 0.92 * MM, radiusMM * 0.2 * MM, (heightMM + 0.18) * MM),
        matCavity
      );
      lobe.rotation.z = a;
      g.add(lobe);
    }
    return g;
  };

  // Machined ISO metric 60° helical V-thread materials (vertexColors encode crest highlight vs oiled root AO!)
  const matThreadSteel = new THREE.MeshPhysicalMaterial({
    color: '#e8eef7',
    vertexColors: true,
    metalness: 0.94,
    roughness: 0.24,
    envMapIntensity: 1.5,
  });
  const matThreadBlued = new THREE.MeshPhysicalMaterial({
    color: '#3468d6',
    vertexColors: true,
    metalness: 0.88,
    roughness: 0.26,
    envMapIntensity: 1.4,
  });
  const matTappedBore = new THREE.MeshStandardMaterial({
    color: '#7c8696',
    vertexColors: true,
    metalness: 0.62,
    roughness: 0.52,
    side: THREE.BackSide,
  });

  /**
   * Builds a genuine continuous single-start helical ISO 60° metric V-thread shank
   * along local -Z (starting at zTopMM right beneath the countersunk neck down to zTopMM - lengthMM).
   */
  const buildHelicalThreadedShank = (
    majorRMM: number,
    lengthMM: number,
    zTopMM: number,
    pitchMM: number,
    isBlued = false,
    handedness: 1 | -1 = 1
  ): THREE.Mesh => {
    const radialSegs = 28;
    const zSteps = Math.max(20, Math.round((lengthMM / pitchMM) * 9));
    const majorR = majorRMM * MM;
    const minorR = majorR * 0.78;
    const unthreadedNeckMM = Math.min(0.24, lengthMM * 0.10);
    const tipChamferMM = Math.min(pitchMM * 0.9, lengthMM * 0.18);

    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const crestRGB: [number, number, number] = isBlued ? [0.46, 0.68, 1.0] : [0.98, 0.99, 1.0];
    const rootRGB: [number, number, number] = isBlued ? [0.06, 0.12, 0.28] : [0.16, 0.19, 0.24];

    // ISO 60° trapezoidal V-tooth profile across normalized pitch phase [0..1)
    const isoTooth = (phase: number): number => {
      const p = phase - Math.floor(phase);
      if (p < 0.13) return 0;
      if (p < 0.44) return (p - 0.13) / 0.31;
      if (p < 0.56) return 1;
      if (p < 0.87) return 1 - (p - 0.56) / 0.31;
      return 0;
    };

    for (let iz = 0; iz <= zSteps; iz++) {
      const f = iz / zSteps;
      const distMM = f * lengthMM;
      const z = (zTopMM - distMM) * MM;

      // Clean cylindrical neck under countersunk seat & 45° chamfered lead-in tip at bottom!
      const neckFade = THREE.MathUtils.clamp((distMM - unthreadedNeckMM) / (pitchMM * 0.55), 0, 1);
      const tipDist = lengthMM - distMM;
      const tipTaper = tipDist < tipChamferMM ? THREE.MathUtils.clamp(tipDist / tipChamferMM, 0, 1) : 1;
      const radialScale = THREE.MathUtils.lerp(0.76, 1.0, tipTaper);

      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const theta = u * Math.PI * 2;
        const phase = (distMM - unthreadedNeckMM) / pitchMM - handedness * u;
        const tooth = isoTooth(phase) * neckFade * (0.25 + 0.75 * tipTaper);
        const r = THREE.MathUtils.lerp(minorR, majorR, tooth) * radialScale;

        positions.push(Math.cos(theta) * r, Math.sin(theta) * r, z);
        const shade = THREE.MathUtils.lerp(0, 1, tooth);
        colors.push(
          THREE.MathUtils.lerp(rootRGB[0], crestRGB[0], shade),
          THREE.MathUtils.lerp(rootRGB[1], crestRGB[1], shade),
          THREE.MathUtils.lerp(rootRGB[2], crestRGB[2], shade)
        );
      }
    }

    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        const b = a + 1;
        const c = (iz + 1) * row + ia;
        const d = c + 1;
        // Outward-facing winding for helix descending along -Z
        indices.push(a, c, b, b, c, d);
      }
    }

    // Solid bottom tip cap
    const capCenterIdx = positions.length / 3;
    const zTip = (zTopMM - lengthMM) * MM;
    positions.push(0, 0, zTip - 0.04 * MM);
    colors.push(rootRGB[0], rootRGB[1], rootRGB[2]);
    const lastRow = zSteps * row;
    for (let ia = 0; ia < radialSegs; ia++) {
      indices.push(capCenterIdx, lastRow + ia + 1, lastRow + ia);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, isBlued ? matThreadBlued : matThreadSteel);
  };

  /** Internal female helical tapped bore threads (taraudage) lining mid-case screw bosses */
  const addTappedBoreThreads = (
    parent: THREE.Object3D,
    boreRMM: number,
    lengthMM: number,
    xMM: number,
    yMM: number,
    zCenterMM: number,
    pitchMM: number,
    rotY = 0,
    rotZ = 0
  ) => {
    const radialSegs = 22;
    const zSteps = Math.max(12, Math.round((lengthMM / pitchMM) * 7));
    const majorR = boreRMM * MM;
    const minorR = majorR * 0.87;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    for (let iz = 0; iz <= zSteps; iz++) {
      const f = iz / zSteps;
      const distMM = f * lengthMM;
      const z = (lengthMM * 0.5 - distMM) * MM;
      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const theta = u * Math.PI * 2;
        const ph = (distMM / pitchMM - u) % 1;
        const p = ph < 0 ? ph + 1 : ph;
        const groove = p < 0.5 ? p * 2 : (1 - p) * 2;
        const r = THREE.MathUtils.lerp(minorR, majorR, groove);
        positions.push(Math.cos(theta) * r, Math.sin(theta) * r, z);
        const lum = THREE.MathUtils.lerp(0.14, 0.72, 1 - groove);
        colors.push(lum, lum * 1.03, lum * 1.1);
      }
    }
    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        const b = a + 1;
        const c = (iz + 1) * row + ia;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, matTappedBore);
    mesh.position.set(xMM * MM, yMM * MM, zCenterMM * MM);
    mesh.rotation.y = rotY;
    mesh.rotation.z = rotZ;
    parent.add(mesh);
  };

  // Track individual screw meshes so applyExplode spins every helical screw synchronously when unscrewing/tightening!
  const bezelScrewMeshes: THREE.Object3D[] = [];
  const casebackScrewMeshes: THREE.Object3D[] = [];
  const lugEndScrewMeshes: THREE.Object3D[] = [];
  const wingBoltMeshes: THREE.Object3D[] = [];

  // --- Shared engineering axes & materials ---
  const STEM_Z = -1.10; // Single unified Z-axis for crown, tube bore, O-ring, winding stem & bevel clutch
  const matGasket = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.92, metalness: 0.02 });
  const matBrass = new THREE.MeshPhysicalMaterial({ color: '#d4a84f', metalness: 0.94, roughness: 0.22, envMapIntensity: 1.4 });

  // --- Scene Hierarchy (separated for true mechanical disassembly!) ---
  const watchRoot = new THREE.Group();
  watchRoot.name = 'am03Root';
  scene.add(watchRoot);

  const caseGroup = new THREE.Group();
  const spacerRingGroup = new THREE.Group(); // Movement holder ring + casing clamps
  const bezelGroup = new THREE.Group();
  const bezelGasketGroup = new THREE.Group();
  const bezelScrewsGroup = new THREE.Group();
  const wingLeftGroup = new THREE.Group();
  const wingRightTopGroup = new THREE.Group();
  const wingRightBotGroup = new THREE.Group();
  const crownGuardGroup = new THREE.Group();
  const crownGroup = new THREE.Group();
  const dialGroup = new THREE.Group(); // Honeycomb skeleton dial + V12 bridge
  const flangeGroup = new THREE.Group(); // 3D chapter flange & markers
  const movementMainGroup = new THREE.Group(); // Mainplate + fixed pillars
  const frontBridgeGroup = new THREE.Group(); // Upper skeleton going-train bridge
  const frontGearsGroup = new THREE.Group(); // Going train wheels + arbors
  const tourbModuleGroup = new THREE.Group(); // 6 o'clock Flying Tourbillon sub-assembly
  const rearGearsGroup = new THREE.Group(); // Mainspring barrel + crown/clutch wheels
  const rearBridgeGroup = new THREE.Group(); // Rear skeleton Y-bridge + jewels + screws
  const rotorGroup = new THREE.Group(); // Automatic oscillating mass
  const handHourGroup = new THREE.Group();
  const handMinGroup = new THREE.Group();
  const handSecGroup = new THREE.Group();
  const crystalGasketGroup = new THREE.Group();
  const crystalGroup = new THREE.Group();
  const rearGasketGroup = new THREE.Group();
  const casebackGroup = new THREE.Group();
  const casebackScrewsGroup = new THREE.Group();
  const springBarTopGroup = new THREE.Group();
  const springBarBotGroup = new THREE.Group();
  const strapTopGroup = new THREE.Group();
  const strapBotGroup = new THREE.Group();
  const buckleGroup = new THREE.Group();

  watchRoot.add(
    caseGroup,
    spacerRingGroup,
    bezelGroup,
    bezelGasketGroup,
    bezelScrewsGroup,
    wingLeftGroup,
    wingRightTopGroup,
    wingRightBotGroup,
    crownGuardGroup,
    crownGroup,
    dialGroup,
    flangeGroup,
    movementMainGroup,
    frontBridgeGroup,
    frontGearsGroup,
    tourbModuleGroup,
    rearGearsGroup,
    rearBridgeGroup,
    rotorGroup,
    handHourGroup,
    handMinGroup,
    handSecGroup,
    crystalGasketGroup,
    crystalGroup,
    rearGasketGroup,
    casebackGroup,
    casebackScrewsGroup,
    springBarTopGroup,
    springBarBotGroup,
    strapTopGroup,
    strapBotGroup,
    buckleGroup
  );

  // Shared corner fastener coordinates for bezel, mid-case tapped bores & caseback through-holes
  const bezelScrewPos: [number, number][] = [
    [-15.2, 16.4],
    [15.2, 16.4],
    [-15.2, -16.4],
    [15.2, -16.4],
  ];

  // Helper: countersunk chamfered metallic rim around a drilled screw hole
  const addHoleRim = (parent: THREE.Object3D, x: number, y: number, z: number, rInner: number, rOuter: number, rotX = 0, rotY = 0) => {
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(rInner * MM, rOuter * MM, 28),
      matSteelBright
    );
    rim.rotation.set(rotX, rotY, 0);
    rim.position.set(x * MM, y * MM, z * MM);
    parent.add(rim);
  };

  // =========================================================================
  // 1. ARCHITECTURAL TONNEAU DLC CASE, MOVEMENT SPACER RING & LUG HOODS
  // =========================================================================
  const midCaseShape = createTonneauShape(21.2 * MM, 23.6 * MM, 3.25, 96, 1.0 * MM);
  midCaseShape.holes.push(createTonneauPath(16.6 * MM, 19.0 * MM, 3.25, 72, 0.4 * MM));
  // Real drilled corner screw holes straight through the mid-case corner bosses!
  // Path radius = 0.74 clear bore + 0.55 bevelSize = 1.29 mm (no bevel pinch!)
  bezelScrewPos.forEach(([sx, sy]) => {
    midCaseShape.holes.push(createCirclePath(sx * MM, sy * MM, 1.29 * MM));
  });
  const midCaseGeo = new THREE.ExtrudeGeometry(midCaseShape, {
    depth: 5.2 * MM,
    bevelEnabled: true,
    bevelThickness: 0.6 * MM,
    bevelSize: 0.55 * MM,
    bevelSegments: 4,
    curveSegments: 24,
  });
  midCaseGeo.translate(0, 0, -3.15 * MM); // spans -3.75 .. +2.65 mm
  const midCaseMesh = new THREE.Mesh(midCaseGeo, matCaseDLC);
  midCaseMesh.castShadow = true;
  midCaseMesh.receiveShadow = true;
  caseGroup.add(midCaseMesh);

  // Machined metallic counterbore thread collars + internal tapped helical threads (taraudage) on mid-case bosses!
  bezelScrewPos.forEach(([sx, sy]) => {
    addHoleRim(caseGroup, sx, sy, 2.66, 0.78, 1.18, 0, 0);
    addHoleRim(caseGroup, sx, sy, -3.76, 0.78, 1.15, 0, Math.PI);
    addTappedBoreThreads(caseGroup, 0.73, 2.1, sx, sy, 1.55, 0.30);
    addTappedBoreThreads(caseGroup, 0.66, 2.1, sx, sy, -2.65, 0.25);
  });

  // 6 real tapped lateral bolt sockets in mid-case left & right flanks matching the 6 side-wing bolts!
  const flankBoltHoles: [number, number, -1 | 1][] = [
    [-20.00, -12.05, -1],
    [-20.00, 12.05, -1],
    [21.41, 4.95, 1],
    [19.51, 14.04, 1],
    [19.51, -14.04, 1],
    [21.41, -4.95, 1],
  ];
  flankBoltHoles.forEach(([fx, fy, side]) => {
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.56 * MM, 0.56 * MM, 1.8 * MM, 18), matCavity);
    bore.rotation.z = Math.PI / 2;
    bore.position.set((fx - side * 0.75) * MM, fy * MM, -0.55 * MM);
    caseGroup.add(bore);
    addTappedBoreThreads(caseGroup, 0.54, 1.6, fx - side * 0.72, fy, -0.55, 0.22, Math.PI * 0.5);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.62 * MM, 0.1 * MM, 8, 22), matSteelBright);
    collar.rotation.y = Math.PI / 2;
    collar.position.set((fx + side * 0.04) * MM, fy * MM, -0.55 * MM);
    caseGroup.add(collar);
  });

  // Inner machined case shelf lip supporting dial flange & caseback sealing ledge
  const shelfShape = createTonneauShape(16.8 * MM, 19.2 * MM, 3.25, 72, 0.4 * MM);
  shelfShape.holes.push(createTonneauPath(15.2 * MM, 17.6 * MM, 3.25, 64, 0.35 * MM));
  const shelfMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shelfShape, { depth: 0.55 * MM, bevelEnabled: false }),
    matGunmetal
  );
  shelfMesh.position.z = -3.15 * MM;
  caseGroup.add(shelfMesh);

  // Machined recessed crown-tube bore collar in 3 o'clock case flank (aligned strictly to STEM_Z!)
  const boreCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(1.95 * MM, 1.95 * MM, 2.6 * MM, 28),
    matGunmetal
  );
  boreCollar.rotation.z = Math.PI / 2;
  boreCollar.position.set(20.6 * MM, 0, STEM_Z * MM);
  caseGroup.add(boreCollar);
  const boreHole = new THREE.Mesh(
    new THREE.CylinderGeometry(1.22 * MM, 1.22 * MM, 5.2 * MM, 20),
    matCavity
  );
  boreHole.rotation.z = Math.PI / 2;
  boreHole.position.set(19.0 * MM, 0, STEM_Z * MM);
  caseGroup.add(boreHole);

  // REAL Annular Movement Holder Spacer Ring + 2 Casing Clamps & Screws (replaces solid opaque floor!)
  const spacerShape = createTonneauShape(16.5 * MM, 18.9 * MM, 3.25, 72, 0.4 * MM);
  spacerShape.holes.push(createTonneauPath(14.5 * MM, 16.9 * MM, 3.2, 64, 0.3 * MM));
  const spacerGeo = new THREE.ExtrudeGeometry(spacerShape, {
    depth: 1.95 * MM,
    bevelEnabled: true,
    bevelThickness: 0.1 * MM,
    bevelSize: 0.08 * MM,
    bevelSegments: 2,
  });
  spacerGeo.translate(0, 0, -2.55 * MM);
  spacerRingGroup.add(new THREE.Mesh(spacerGeo, matGunmetal));
  // 2 horizontal casing clamps anchoring spacer ring inside mid-case (with tapped pilot holes!)
  for (const sx of [-1, 1]) {
    const cy = sx === 1 ? -6.8 : 6.8;
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(1.6 * MM, 3.8 * MM, 0.38 * MM), matSteelBright);
    clamp.position.set(sx * 14.9 * MM, cy * MM, -2.62 * MM);
    const cBore = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * MM, 0.42 * MM, 0.55 * MM, 14), matCavity);
    cBore.rotation.x = Math.PI / 2;
    cBore.position.set(sx * 15.1 * MM, cy * MM, -2.55 * MM);
    const cScrew = buildScrew(0.62, 0.32, matBlued);
    cScrew.rotation.y = Math.PI;
    cScrew.position.set(sx * 15.1 * MM, cy * MM, -2.76 * MM);
    spacerRingGroup.add(clamp, cBore, cScrew);
  }

  // Sculpted TWIN OPEN tonneau lug horns (left & right) framing a real 25.2 mm open strap channel!
  // Strap barrel sits at y = ±27.35 mm (clearing curved mid-case nose at 25.15 mm by 0.10 mm!).
  const LUG_PIN_Y = 27.35;
  const LUG_PIN_Z = -1.1;
  const buildLugHorns = (dir: 1 | -1) => {
    const lugG = new THREE.Group();
    // Side silhouette of ONE sculpted horn: sweeps seamlessly from mid-case shoulder (y=20.0) past spring-bar (27.35) to tapered lug tip (29.8)
    const hornProfile = new THREE.Shape();
    hornProfile.moveTo(-2.5 * MM, 0.0);
    hornProfile.lineTo(-2.2 * MM, 5.2 * MM);
    hornProfile.quadraticCurveTo(-0.9 * MM, 8.6 * MM, 1.0 * MM, 9.8 * MM);
    hornProfile.quadraticCurveTo(2.4 * MM, 9.7 * MM, 3.3 * MM, 7.8 * MM);
    hornProfile.lineTo(3.9 * MM, 2.8 * MM);
    hornProfile.lineTo(3.6 * MM, 0.0);
    hornProfile.closePath();
    // REAL circular through-hole right through the sculpted DLC horn aligned to (LUG_PIN_Y=27.35, LUG_PIN_Z=-1.10)!
    // Path radius = 0.90 clear bore + 0.24 bevelSize = 1.14 mm (clears 0.85 mm spring bar pin!)
    hornProfile.holes.push(createCirclePath(1.2 * MM, 7.35 * MM, 1.14 * MM, 24));

    // Extrusion depth 2.84 + 2*0.28 bevel = exact 3.40 mm horn width -> placed at x=±14.3 mm => clear open central pocket [-12.6, +12.6] (25.2 mm)!
    const hornDepth = 2.84 * MM;
    const hornGeo = new THREE.ExtrudeGeometry(hornProfile, {
      depth: hornDepth,
      bevelEnabled: true,
      bevelThickness: 0.28 * MM,
      bevelSize: 0.24 * MM,
      bevelSegments: 3,
      curveSegments: 18,
    });
    hornGeo.translate(0, 0, -hornDepth * 0.5);
    hornGeo.rotateY(Math.PI / 2);

    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(hornGeo, matCaseDLC);
      if (dir === -1) horn.scale.y = -1;
      horn.position.set(sx * 14.3 * MM, dir * 20.0 * MM, 0.1 * MM);
      horn.castShadow = true;
      horn.receiveShadow = true;
      lugG.add(horn);

      // Brushed steel chamfered bushing collars framing both ends of the real through-bore!
      for (const sideX of [12.59, 16.01]) {
        const bushing = new THREE.Mesh(new THREE.TorusGeometry(1.06 * MM, 0.12 * MM, 8, 22), matSteelBright);
        bushing.rotation.y = Math.PI / 2;
        bushing.position.set(sx * sideX * MM, dir * LUG_PIN_Y * MM, LUG_PIN_Z * MM);
        lugG.add(bushing);
      }
    }

    // Subtle contoured case-lug seating ledge recessed strictly BEHIND the strap barrel (y=21.2..24.7 mm) so curved mid-case flows naturally into horns without blocking the strap
    const ledge = new THREE.Mesh(
      new THREE.BoxGeometry(25.4 * MM, 2.8 * MM, 3.6 * MM),
      matCaseDLC
    );
    ledge.position.set(0, dir * 22.8 * MM, -1.65 * MM);
    ledge.receiveShadow = true;
    lugG.add(ledge);
    return lugG;
  };
  caseGroup.add(buildLugHorns(1), buildLugHorns(-1));

  // Removable steel thru-bar spring pins spanning BOTH sculpted lug horns + hollow strap barrel!
  const populateSpringBar = (grp: THREE.Group, dir: 1 | -1) => {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.85 * MM, 0.85 * MM, 32.2 * MM, 18), matSteelBright);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, dir * LUG_PIN_Y * MM, LUG_PIN_Z * MM);
    grp.add(bar);
    for (const sx of [-1, 1]) {
      const endScrew = buildScrew(1.0, 0.42, matSteelBright);
      endScrew.add(buildHelicalThreadedShank(0.46, 1.8, -0.22, 0.24, false, 1));
      endScrew.rotation.y = sx * Math.PI * 0.5;
      endScrew.position.set(sx * 16.12 * MM, dir * LUG_PIN_Y * MM, LUG_PIN_Z * MM);
      grp.add(endScrew);
      lugEndScrewMeshes.push(endScrew);
    }
  };
  populateSpringBar(springBarTopGroup, 1);
  populateSpringBar(springBarBotGroup, -1);

  // =========================================================================
  // 2. TWO-TIER STEPPED DLC BEZEL, GASKET & 4 REMOVABLE CORNER SCREWS
  // =========================================================================
  const bezelShape = createTonneauShape(20.6 * MM, 22.8 * MM, 3.25, 96, 0.8 * MM);
  bezelShape.holes.push(createTonneauPath(15.6 * MM, 18.0 * MM, 3.2, 80, 0.35 * MM));
  // Real drilled corner screw through-holes right through the DLC bezel!
  // Path radius = 0.82 clear bore + 0.55 bevelSize = 1.37 mm (clears 0.68 mm screw shank!)
  bezelScrewPos.forEach(([sx, sy]) => {
    bezelShape.holes.push(createCirclePath(sx * MM, sy * MM, 1.37 * MM));
  });
  const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
    depth: 2.0 * MM,
    bevelEnabled: true,
    bevelThickness: 0.65 * MM,
    bevelSize: 0.55 * MM,
    bevelSegments: 5,
    curveSegments: 24,
  });
  bezelGeo.translate(0, 0, 2.75 * MM);
  const bezelMesh = new THREE.Mesh(bezelGeo, matCaseDLC);
  bezelMesh.castShadow = true;
  bezelMesh.receiveShadow = true;
  bezelGroup.add(bezelMesh);

  // Separate colored anodized compression gasket sealing mid-case/bezel seam
  const gasketShape = createTonneauShape(20.85 * MM, 23.05 * MM, 3.25, 96, 0.82 * MM);
  gasketShape.holes.push(createTonneauPath(19.5 * MM, 21.7 * MM, 3.25, 84, 0.72 * MM));
  const gasketMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(gasketShape, { depth: 0.45 * MM, bevelEnabled: true, bevelThickness: 0.08 * MM, bevelSize: 0.08 * MM, bevelSegments: 2 }),
    matAccent
  );
  gasketMesh.position.z = 2.35 * MM;
  bezelGasketGroup.add(gasketMesh);

  // Polished chamfered top inner bezel lip holding crystal rabbet
  const topLipShape = createTonneauShape(16.1 * MM, 18.5 * MM, 3.2, 80, 0.35 * MM);
  topLipShape.holes.push(createTonneauPath(15.2 * MM, 17.6 * MM, 3.2, 72, 0.32 * MM));
  const topLip = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topLipShape, { depth: 0.58 * MM, bevelEnabled: true, bevelThickness: 0.14 * MM, bevelSize: 0.1 * MM, bevelSegments: 2 }),
    matCasePolished
  );
  topLip.position.z = 4.78 * MM;
  bezelGroup.add(topLip);

  // 4 signature countersunk ISO 10642 3-lobe security screws with TRUE helical M1.4×0.30 threading!
  bezelScrewPos.forEach(([sx, sy]) => {
    // Chamfered steel countersink seat on the bezel hole rim (visible clearly when screws unscrew!)
    addHoleRim(bezelGroup, sx, sy, 5.42, 0.88, 1.82, 0, 0);
    const sc = buildScrew(1.65, 0.5, matSteelBright, true);
    sc.position.set(sx * MM, sy * MM, 5.28 * MM);
    sc.add(buildHelicalThreadedShank(0.69, 3.15, -0.30, 0.30, false, 1));
    bezelScrewsGroup.add(sc);
    bezelScrewMeshes.push(sc);
  });

  // =========================================================================
  // 3. SCULPTED ANODIZED SIDE WINGS (SEPARATE GROUPS FOR ±X DISASSEMBLY)
  // =========================================================================
  const buildSideWing = (side: -1 | 1, yCenter: number, lenY: number, tiltZ: number) => {
    const wingG = new THREE.Group();
    const len = lenY * MM;
    const h = len * 0.5;
    const ws = new THREE.Shape();
    ws.moveTo(-0.3 * MM, -h);
    ws.lineTo(1.7 * MM, -h * 0.86);
    ws.quadraticCurveTo(2.75 * MM, 0, 1.7 * MM, h * 0.86);
    ws.lineTo(-0.3 * MM, h);
    ws.quadraticCurveTo(0.25 * MM, 0, -0.3 * MM, -h);
    ws.closePath();

    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(ws, {
        depth: 4.8 * MM,
        bevelEnabled: true,
        bevelThickness: 0.48 * MM,
        bevelSize: 0.36 * MM,
        bevelSegments: 4,
        curveSegments: 22,
      }),
      matAccent
    );
    body.geometry.translate(0, 0, -2.4 * MM);
    body.castShadow = true;
    wingG.add(body);

    // 3 CNC-machined recessed longitudinal intake flutes matching reference video macro profile!
    for (const gz of [-1.32, 0.0, 1.32]) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(0.55 * MM, len * 0.66, 0.5 * MM), matCavity);
      ch.position.set(2.35 * MM, 0, gz * MM);
      wingG.add(ch);
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24 * MM, len * 0.6, 0.14 * MM), matSteelBright);
      fin.position.set(2.58 * MM, 0, gz * MM);
      wingG.add(fin);
    }

    // Countersunk end retaining hex bolts with TRUE helical M0.9×0.22 threading (right-hand even on left wing!)
    for (const sy of [-1, 1]) {
      const bolt = buildScrew(0.85, 0.32, matSteelBright, true);
      bolt.rotation.y = Math.PI / 2;
      bolt.position.set(2.05 * MM, sy * (h - 1.55 * MM), 0);
      bolt.add(buildHelicalThreadedShank(0.46, 2.75, -0.20, 0.22, false, side === -1 ? -1 : 1));
      wingG.add(bolt);
      wingBoltMeshes.push(bolt);
    }

    if (side === -1) wingG.scale.x = -1;
    wingG.position.set(side * 21.0 * MM, yCenter * MM, -0.55 * MM);
    wingG.rotation.z = tiltZ;
    return wingG;
  };

  wingLeftGroup.add(buildSideWing(-1, 0, 27.2, 0));
  wingRightTopGroup.add(buildSideWing(1, 9.6, 12.2, -0.05));
  wingRightBotGroup.add(buildSideWing(1, -9.6, 12.2, 0.05));

  // Center DLC crown-guard saddle bridging between upper & lower right wings
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(1.6 * MM, 7.6 * MM, 4.6 * MM), matCaseDLC);
  saddle.position.set(21.4 * MM, 0, -0.55 * MM);
  crownGuardGroup.add(saddle);

  // =========================================================================
  // 4. KEYLESS TURBINE CROWN, O-RING GASKET, FULL WINDING STEM & BEVEL PINION
  // =========================================================================
  // Align strictly to STEM_Z so stem runs coaxially through bore to keyless clutch wheel!
  crownGroup.position.set(22.9 * MM, 0, STEM_Z * MM);
  const crownTube = new THREE.Mesh(new THREE.CylinderGeometry(1.52 * MM, 1.52 * MM, 3.0 * MM, 24), matSteelBright);
  crownTube.rotation.z = Math.PI / 2;
  crownTube.position.x = -1.1 * MM;
  crownGroup.add(crownTube);

  // Viton waterproof crown-tube O-ring gasket
  const crownOring = new THREE.Mesh(new THREE.TorusGeometry(1.56 * MM, 0.2 * MM, 10, 28), matGasket);
  crownOring.rotation.y = Math.PI / 2;
  crownOring.position.x = -0.35 * MM;
  crownGroup.add(crownOring);

  // Full-length hardened steel winding stem connecting crown directly into movement keyless works
  const stemLen = 11.45; // reaches from x=22.9 down to x=11.45 (clutch wheel hub center 11.418!)
  const windingStem = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * MM, 0.42 * MM, stemLen * MM, 16), matSteelBright);
  windingStem.rotation.z = Math.PI / 2;
  windingStem.position.x = -(stemLen * 0.5 - 0.15) * MM;
  crownGroup.add(windingStem);

  // Sliding bevel winding pinion seated on stem tip engaging rear clutch wheel (rCl) top rim!
  const clutchPinion = new THREE.Mesh(new THREE.CylinderGeometry(0.62 * MM, 0.96 * MM, 1.05 * MM, 14), matSteelBright);
  clutchPinion.rotation.z = Math.PI / 2;
  clutchPinion.position.x = -(stemLen - 0.65) * MM;
  crownGroup.add(clutchPinion);

  const crownPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(3.15 * MM, 0),
    new THREE.Vector2(3.65 * MM, 0.9 * MM),
    new THREE.Vector2(3.65 * MM, 1.45 * MM),
    new THREE.Vector2(2.75 * MM, 2.15 * MM),
    new THREE.Vector2(2.65 * MM, 3.05 * MM),
    new THREE.Vector2(0, 3.35 * MM),
  ];
  const crownBody = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 36), matAccent);
  crownBody.rotation.z = -Math.PI / 2;
  crownGroup.add(crownBody);

  const gripBand = new THREE.Mesh(new THREE.TorusGeometry(3.55 * MM, 0.62 * MM, 12, 32), matCrownRing);
  gripBand.rotation.y = Math.PI / 2;
  gripBand.position.x = 1.65 * MM;
  crownGroup.add(gripBand);

  const capRing = new THREE.Mesh(new THREE.TorusGeometry(1.7 * MM, 0.16 * MM, 10, 28), matSteelBright);
  capRing.rotation.y = Math.PI / 2;
  capRing.position.x = 3.12 * MM;
  crownGroup.add(capRing);

  // =========================================================================
  // 5. DIAL: PERFORATED HONEYCOMB WITH REAL APERTURES + 3D CHAPTER FLANGE + V12
  // =========================================================================
  // Honeycomb skeleton dial baseplate with REAL circular cutouts so going train & tourbillon show through!
  const hcShape = createTonneauShape(15.4 * MM, 17.8 * MM, 3.2, 72, 0.35 * MM);
  const tbAperture = new THREE.Path();
  tbAperture.absarc(0, -8.4 * MM, 5.25 * MM, 0, Math.PI * 2, true);
  hcShape.holes.push(tbAperture);
  const ctrAperture = new THREE.Path();
  ctrAperture.absarc(0, 0, 3.7 * MM, 0, Math.PI * 2, true);
  hcShape.holes.push(ctrAperture);
  const leftAperture = new THREE.Path();
  leftAperture.absarc(-5.26 * MM, 2.34 * MM, 2.95 * MM, 0, Math.PI * 2, true);
  hcShape.holes.push(leftAperture);
  const rightAperture = new THREE.Path();
  rightAperture.absarc(4.82 * MM, 2.15 * MM, 2.55 * MM, 0, Math.PI * 2, true);
  hcShape.holes.push(rightAperture);

  const hcGeo = new THREE.ExtrudeGeometry(hcShape, { depth: 0.24 * MM, bevelEnabled: false, curveSegments: 32 });
  applyPlanarUVs(hcGeo, 15.4 * MM, 17.8 * MM);
  const honeycombBase = new THREE.Mesh(hcGeo, matHoneycomb);
  honeycombBase.position.z = 1.12 * MM;
  honeycombBase.receiveShadow = true;
  dialGroup.add(honeycombBase);

  // Real 3D stepped inner chapter flange wall (separate group for clean exploded disassembly!)
  const flangeShape = createTonneauShape(15.8 * MM, 18.2 * MM, 3.2, 84, 0.35 * MM);
  flangeShape.holes.push(createTonneauPath(12.6 * MM, 15.0 * MM, 3.2, 72, 0.25 * MM));
  const flangeGeo = new THREE.ExtrudeGeometry(flangeShape, {
    depth: 1.55 * MM,
    bevelEnabled: true,
    bevelThickness: 0.2 * MM,
    bevelSize: 0.18 * MM,
    bevelSegments: 2,
  });
  flangeGeo.translate(0, 0, 1.15 * MM);
  flangeGroup.add(new THREE.Mesh(flangeGeo, matGunmetal));

  const chShape = createTonneauShape(15.7 * MM, 18.1 * MM, 3.2, 84, 0.35 * MM);
  chShape.holes.push(createTonneauPath(12.7 * MM, 15.1 * MM, 3.2, 72, 0.25 * MM));
  const chGeo = new THREE.ShapeGeometry(chShape, 24);
  applyPlanarUVs(chGeo, 15.7 * MM, 18.1 * MM);
  const chapterTrack = new THREE.Mesh(
    chGeo,
    new THREE.MeshBasicMaterial({ map: tex.chapterMap, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  chapterTrack.position.z = 2.92 * MM;
  flangeGroup.add(chapterTrack);

  // Raised luminous hour marker batons seated flush inside the flange step
  const markerCoords: [number, number, number][] = [
    [8.2, 13.8, -0.52],
    [13.0, 7.6, -1.04],
    [13.5, 0, -Math.PI / 2],
    [13.0, -7.6, -2.1],
    [8.2, -13.8, -2.6],
    [-8.2, -13.8, 2.6],
    [-13.0, -7.6, 2.1],
    [-13.5, 0, Math.PI / 2],
    [-13.0, 7.6, 1.04],
    [-8.2, 13.8, 0.52],
  ];
  markerCoords.forEach(([mx, my, rot]) => {
    const baton = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.9 * MM, 2.1 * MM, 0.42 * MM), matSteelBright);
    const lume = new THREE.Mesh(new THREE.BoxGeometry(0.55 * MM, 1.7 * MM, 0.48 * MM), matLume);
    lume.position.z = 0.06 * MM;
    baton.add(frame, lume);
    baton.position.set(mx * MM, my * MM, 2.94 * MM);
    baton.rotation.z = rot;
    flangeGroup.add(baton);
  });

  // --- Signature Sculpted Tapered V12 Engine Plenum Bridge (clears hour hand at z=3.20!) ---
  const v12Group = new THREE.Group();
  v12Group.position.set(0, 7.6 * MM, 1.38 * MM);
  for (const sx of [-1, 1]) {
    const bankG = new THREE.Group();
    const bs = new THREE.Shape();
    bs.moveTo(-1.35 * MM, -5.8 * MM);
    bs.lineTo(1.55 * MM, -5.4 * MM);
    bs.lineTo(2.1 * MM, 5.6 * MM);
    bs.lineTo(-1.6 * MM, 6.2 * MM);
    bs.closePath();
    const bGeo = new THREE.ExtrudeGeometry(bs, { depth: 1.05 * MM, bevelEnabled: true, bevelThickness: 0.16 * MM, bevelSize: 0.14 * MM, bevelSegments: 3 });
    const housing = new THREE.Mesh(bGeo, matAccent);
    housing.castShadow = true;
    bankG.add(housing);

    for (let i = 0; i < 6; i++) {
      const yy = (-4.4 + i * 1.8) * MM;
      const slot = new THREE.Mesh(new THREE.BoxGeometry(2.3 * MM, 0.48 * MM, 0.28 * MM), matCavity);
      slot.position.set(0.1 * MM, yy, 1.15 * MM);
      bankG.add(slot);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(2.6 * MM, 0.22 * MM, 0.36 * MM), matSteelBright);
      rib.position.set(0.1 * MM, yy + 0.44 * MM, 1.2 * MM);
      bankG.add(rib);
    }

    const runnerPts = [
      new THREE.Vector3(1.85 * MM, -5.0 * MM, 0.85 * MM),
      new THREE.Vector3(2.3 * MM, 0.2 * MM, 1.06 * MM),
      new THREE.Vector3(2.25 * MM, 5.4 * MM, 0.85 * MM),
    ];
    bankG.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(runnerPts), 16, 0.28 * MM, 10, false), matSteelBright));

    if (sx === -1) bankG.scale.x = -1;
    bankG.position.set(sx * 4.35 * MM, 0, 0);
    bankG.rotation.z = sx * -0.06;
    v12Group.add(bankG);
  }

  const spineGeo = new THREE.BoxGeometry(4.1 * MM, 12.2 * MM, 1.32 * MM);
  const spineMesh = new THREE.Mesh(spineGeo, [
    matGunmetal,
    matGunmetal,
    matGunmetal,
    matGunmetal,
    new THREE.MeshStandardMaterial({ map: tex.spineMap, metalness: 0.6, roughness: 0.28 }),
    matGunmetal,
  ]);
  spineMesh.position.z = 0.72 * MM; // top face at 1.38 + 0.72 + 0.66 = 2.76 mm -> 0.44 mm clearance under hour hand!
  v12Group.add(spineMesh);
  dialGroup.add(v12Group);

  for (const sx of [-1, 1]) {
    const ws = new THREE.Shape();
    ws.moveTo(0, -1.2 * MM);
    ws.lineTo(sx * 5.8 * MM, 1.8 * MM);
    ws.lineTo(sx * 5.5 * MM, 6.4 * MM);
    ws.lineTo(sx * 1.1 * MM, 8.6 * MM);
    ws.lineTo(0, 6.0 * MM);
    ws.closePath();
    const slot = new THREE.Path();
    slot.moveTo(sx * 1.5 * MM, 2.2 * MM);
    slot.lineTo(sx * 4.4 * MM, 3.5 * MM);
    slot.lineTo(sx * 4.2 * MM, 5.2 * MM);
    slot.lineTo(sx * 1.4 * MM, 4.1 * MM);
    slot.closePath();
    ws.holes.push(slot);
    const wMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(ws, { depth: 0.62 * MM, bevelEnabled: true, bevelThickness: 0.12 * MM, bevelSize: 0.1 * MM, bevelSegments: 2 }),
      matSteelBright
    );
    wMesh.position.set(sx * 6.5 * MM, 1.6 * MM, 1.38 * MM);
    dialGroup.add(wMesh);

    const dBore = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * MM, 0.5 * MM, 0.4 * MM, 16), matCavity);
    dBore.rotation.x = Math.PI / 2;
    dBore.position.set(sx * 10.2 * MM, 10.6 * MM, 1.88 * MM);
    const dScrew = buildScrew(0.75, 0.28, matSteelBright, true);
    dScrew.add(buildHelicalThreadedShank(0.32, 1.05, -0.16, 0.20, false, 1));
    dScrew.position.set(sx * 10.2 * MM, 10.6 * MM, 2.04 * MM);
    dialGroup.add(dBore, dScrew);
  }

  // =========================================================================
  // 6. PRECISION COUPLED MOVEMENT (EXACT MODULE GEARS, ARBORS, JEWELS & BRIDGES)
  // =========================================================================
  const mkGearMod = (teeth: number, mod: number, innerR: number, thick: number, mat: THREE.Material, spokes = 5) => {
    const rP = (teeth * mod) / 2;
    const rO = rP + 0.95 * mod;
    const rR = Math.max(innerR + 0.12, rP - 1.2 * mod);
    const geo = new THREE.ExtrudeGeometry(createGearShape(teeth, rO * MM, rR * MM, innerR * MM, spokes), {
      depth: thick * MM,
      bevelEnabled: true,
      bevelThickness: 0.04 * MM,
      bevelSize: 0.03 * MM,
      bevelSegments: 1,
      curveSegments: 10,
    });
    geo.translate(0, 0, -thick * 0.5 * MM);
    return new THREE.Mesh(geo, mat);
  };

  const addArborAndJewel = (
    parent: THREE.Group,
    x: number,
    y: number,
    zBot: number,
    zTop: number,
    radius: number,
    jewelZ?: number
  ) => {
    const len = Math.max(0.25, zTop - zBot);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * MM, radius * MM, len * MM, 14), matSteelBright);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(x * MM, y * MM, ((zBot + zTop) * 0.5) * MM);
    parent.add(shaft);
    if (jewelZ !== undefined) {
      const chaton = new THREE.Mesh(new THREE.CylinderGeometry((radius + 0.34) * MM, (radius + 0.38) * MM, 0.24 * MM, 18), matBrass);
      chaton.rotation.x = Math.PI / 2;
      chaton.position.set(x * MM, y * MM, jewelZ * MM);
      const jewel = new THREE.Mesh(new THREE.CylinderGeometry((radius + 0.18) * MM, (radius + 0.14) * MM, 0.3 * MM, 18), matRuby);
      jewel.rotation.x = Math.PI / 2;
      jewel.position.set(x * MM, y * MM, jewelZ * MM);
      parent.add(chaton, jewel);
    }
  };

  // --- 6A. Skeletonized Geneva-Striped Tonneau Mainplate (with real tourbillon & center apertures!) ---
  const mpShape = createTonneauShape(14.4 * MM, 16.8 * MM, 3.2, 72, 0.3 * MM);
  const mpTbHole = new THREE.Path();
  mpTbHole.absarc(0, -8.4 * MM, 4.95 * MM, 0, Math.PI * 2, true);
  mpShape.holes.push(mpTbHole);
  // Skeleton cutout windows between going-train bridges so both sides show real depth
  for (const [hx, hy, hr] of [[-7.2, -3.2, 2.2], [7.2, -4.4, 2.4], [0, 11.4, 2.1]] as [number, number, number][]) {
    const wh = new THREE.Path();
    wh.absarc(hx * MM, hy * MM, hr * MM, 0, Math.PI * 2, true);
    mpShape.holes.push(wh);
  }
  const mpGeo = new THREE.ExtrudeGeometry(mpShape, { depth: 0.72 * MM, bevelEnabled: true, bevelThickness: 0.08 * MM, bevelSize: 0.06 * MM, bevelSegments: 2 });
  mpGeo.translate(0, 0, -1.05 * MM); // spans -1.13 .. -0.25 mm
  applyPlanarUVs(mpGeo, 14.4 * MM, 16.8 * MM, true);
  const mainplateMesh = new THREE.Mesh(
    mpGeo,
    new THREE.MeshStandardMaterial({ map: tex.genevaMap, metalness: 0.85, roughness: 0.32 })
  );
  movementMainGroup.add(mainplateMesh);

  // Brass movement pillar posts tying mainplate rigidly to front & rear bridges
  const pillarCoords: [number, number][] = [[-11.0, 9.2], [11.0, 9.2], [-10.8, -8.6], [10.8, -8.6]];
  pillarCoords.forEach(([px, py]) => {
    const pFront = new THREE.Mesh(new THREE.CylinderGeometry(0.85 * MM, 0.85 * MM, 1.2 * MM, 16), matBrass);
    pFront.rotation.x = Math.PI / 2;
    pFront.position.set(px * MM, py * MM, 0.32 * MM);
    const pRear = new THREE.Mesh(new THREE.CylinderGeometry(0.85 * MM, 0.85 * MM, 1.1 * MM, 16), matBrass);
    pRear.rotation.x = Math.PI / 2;
    pRear.position.set(px * MM, py * MM, -1.62 * MM);
    // Real dark tapped pilot screw holes on BOTH front & rear ends of every brass movement pillar!
    const fTap = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * MM, 0.42 * MM, 0.22 * MM, 14), matCavity);
    fTap.rotation.x = Math.PI / 2;
    fTap.position.set(px * MM, py * MM, 0.88 * MM);
    const rTap = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * MM, 0.42 * MM, 0.22 * MM, 14), matCavity);
    rTap.rotation.x = Math.PI / 2;
    rTap.position.set(px * MM, py * MM, -2.14 * MM);
    movementMainGroup.add(pFront, pRear, fTap, rTap);
  });

  // --- 6B. Front Going Train (SINGLE module mFront = 0.24 mm -> 0.0000 mm pitch error!) ---
  const mFront = 0.24;
  const gCZ = 26, gLZ = 22, gRZ = 18, g3Z = 18, gTZ = 32;
  const dCL = ((gCZ + gLZ) * mFront) / 2;
  const phiCL = (156 * Math.PI) / 180;
  const gLX = dCL * Math.cos(phiCL), gLY = dCL * Math.sin(phiCL);
  const dCR = ((gCZ + gRZ) * mFront) / 2;
  const phiCR = (24 * Math.PI) / 180;
  const gRX = dCR * Math.cos(phiCR), gRY = dCR * Math.sin(phiCR);
  const gTY = -8.4;
  const dC3 = ((gCZ + g3Z) * mFront) / 2;
  const d3T = ((g3Z + gTZ) * mFront) / 2;
  const g3Y = (dC3 * dC3 - d3T * d3T + gTY * gTY) / (2 * gTY);
  const g3X = -Math.sqrt(Math.max(0, dC3 * dC3 - g3Y * g3Y));
  const phiC3 = Math.atan2(g3Y, g3X);
  const phi3T = Math.atan2(gTY - g3Y, -g3X);

  const FRONT_GEAR_Z = 0.45;
  const gCenter = mkGearMod(gCZ, mFront, 1.05, 0.56, matCopper, 6);
  gCenter.position.set(0, 0, FRONT_GEAR_Z * MM);
  const gLeft = mkGearMod(gLZ, mFront, 0.9, 0.54, matCopper, 5);
  gLeft.position.set(gLX * MM, gLY * MM, FRONT_GEAR_Z * MM);
  const gRight = mkGearMod(gRZ, mFront, 0.78, 0.54, matSteelBright, 4);
  gRight.position.set(gRX * MM, gRY * MM, FRONT_GEAR_Z * MM);
  const gThird = mkGearMod(g3Z, mFront, 0.75, 0.54, matSteelBright, 4);
  gThird.position.set(g3X * MM, g3Y * MM, FRONT_GEAR_Z * MM);
  const gTourbDrive = mkGearMod(gTZ, mFront, 2.1, 0.52, matBrass, 6);
  gTourbDrive.position.set(0, gTY * MM, FRONT_GEAR_Z * MM);
  frontGearsGroup.add(gCenter, gLeft, gRight, gThird, gTourbDrive);

  // Steel pivot arbors tying EVERY front gear cleanly between mainplate (-0.85) & front bridge (+1.02)
  addArborAndJewel(frontGearsGroup, 0, 0, -0.85, 1.12, 0.36);
  addArborAndJewel(frontGearsGroup, gLX, gLY, -0.85, 1.02, 0.3, 0.96);
  addArborAndJewel(frontGearsGroup, gRX, gRY, -0.85, 1.02, 0.28, 0.96);
  addArborAndJewel(frontGearsGroup, g3X, g3Y, -0.85, 1.02, 0.28, 0.96);

  // CNC-milled rounded bridge arms with cylindrical bearing bosses at both pivot ends!
  const makeBridgeArm = (x0: number, y0: number, x1: number, y1: number, w: number, z: number, thk: number) => {
    const grp = new THREE.Group();
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(len * MM, w * MM, thk * MM), matGunmetal);
    bar.position.set(((x0 + x1) * 0.5) * MM, ((y0 + y1) * 0.5) * MM, z * MM);
    bar.rotation.z = Math.atan2(dy, dx);
    grp.add(bar);
    const bossGeo = new THREE.CylinderGeometry((w * 0.56) * MM, (w * 0.62) * MM, (thk * 1.1) * MM, 18);
    bossGeo.rotateX(Math.PI / 2);
    for (const [bx, by] of [[x0, y0], [x1, y1]] as [number, number][]) {
      const boss = new THREE.Mesh(bossGeo, matGunmetal);
      boss.position.set(bx * MM, by * MM, z * MM);
      grp.add(boss);
    }
    return grp;
  };
  frontBridgeGroup.add(
    makeBridgeArm(-11.0, 9.2, gLX, gLY, 1.6, 0.94, 0.28),
    makeBridgeArm(gLX, gLY, 0, 0, 1.7, 0.94, 0.28),
    makeBridgeArm(0, 0, gRX, gRY, 1.6, 0.94, 0.28),
    makeBridgeArm(gRX, gRY, 11.0, 9.2, 1.6, 0.94, 0.28),
    makeBridgeArm(0, 0, g3X, g3Y, 1.5, 0.94, 0.28),
    makeBridgeArm(g3X, g3Y, -10.8, -8.6, 1.5, 0.94, 0.28)
  );
  pillarCoords.forEach(([px, py]) => {
    addHoleRim(frontBridgeGroup, px, py, 1.09, 0.56, 0.92, 0, 0);
    const sc = buildScrew(0.75, 0.28, matBlued, true);
    sc.add(buildHelicalThreadedShank(0.32, 1.15, -0.16, 0.20, true, 1));
    sc.position.set(px * MM, py * MM, 1.06 * MM);
    frontBridgeGroup.add(sc);
  });

  // --- 6C. Rear Automatic & Winding Train (SINGLE module mRear = 0.30 mm -> 0.0000 mm pitch error!) ---
  const mRear = 0.30;
  const rPinZ = 14, rBarZ = 34, rCrnZ = 20, rClZ = 16;
  const rPinX = 0, rPinY = 0;
  const rBarX = 0, rBarY = ((rPinZ + rBarZ) * mRear) / 2; // 7.2000 mm
  const rCrnX = 6.8;
  const dBC = ((rBarZ + rCrnZ) * mRear) / 2; // 8.1000 mm
  const rCrnY = rBarY - Math.sqrt(dBC * dBC - rCrnX * rCrnX); // 2.7989 mm
  const dCCl = ((rCrnZ + rClZ) * mRear) / 2; // 5.4000 mm
  const rClY = 0;
  const rClX = rCrnX + Math.sqrt(dCCl * dCCl - rCrnY * rCrnY); // 11.4180 mm (right on winding stem axis!)
  const phiPB = Math.atan2(rBarY - rPinY, rBarX - rPinX);
  const phiBC = Math.atan2(rCrnY - rBarY, rCrnX - rBarX);
  const phiCCl = Math.atan2(rClY - rCrnY, rClX - rCrnX);

  const REAR_GEAR_Z = -1.72;
  const gRotorPinion = mkGearMod(rPinZ, mRear, 0.72, 0.52, matSteelBright, 0);
  gRotorPinion.position.set(rPinX * MM, rPinY * MM, REAR_GEAR_Z * MM);

  // Full Mainspring Barrel Drum housing coiled mainspring (34T toothed drum)
  const gBarrelGroup = new THREE.Group();
  gBarrelGroup.position.set(rBarX * MM, rBarY * MM, REAR_GEAR_Z * MM);
  const barrelTeeth = mkGearMod(rBarZ, mRear, 0.9, 0.56, matSteelBright, 0);
  const barrelDrum = new THREE.Mesh(new THREE.CylinderGeometry(4.65 * MM, 4.65 * MM, 0.86 * MM, 36), matGunmetal);
  barrelDrum.rotation.x = Math.PI / 2;
  barrelDrum.position.z = 0.28 * MM; // extends cleanly toward mainplate (-1.44 -> -1.01)
  const barrelRatchetCap = new THREE.Mesh(new THREE.CylinderGeometry(4.15 * MM, 4.15 * MM, 0.16 * MM, 32), matCopper);
  barrelRatchetCap.rotation.x = Math.PI / 2;
  barrelRatchetCap.position.z = -0.3 * MM;
  gBarrelGroup.add(barrelTeeth, barrelDrum, barrelRatchetCap);

  const gRearCrown = mkGearMod(rCrnZ, mRear, 0.95, 0.54, matCopper, 5);
  gRearCrown.position.set(rCrnX * MM, rCrnY * MM, REAR_GEAR_Z * MM);
  const gRearClutch = mkGearMod(rClZ, mRear, 0.65, 0.54, matSteelBright, 4);
  gRearClutch.position.set(rClX * MM, rClY * MM, REAR_GEAR_Z * MM);
  rearGearsGroup.add(gRotorPinion, gBarrelGroup, gRearCrown, gRearClutch);

  addArborAndJewel(rearGearsGroup, rPinX, rPinY, -2.55, -0.95, 0.42);
  addArborAndJewel(rearGearsGroup, rBarX, rBarY, -2.35, -0.95, 0.48, -2.28);
  addArborAndJewel(rearGearsGroup, rCrnX, rCrnY, -2.35, -0.95, 0.34, -2.28);
  addArborAndJewel(rearGearsGroup, rClX, rClY, -2.35, -0.95, 0.3, -2.28);

  // Rear Skeleton Y-Bridge supporting barrel, crown wheel, clutch wheel, rotor bearing & tourbillon lower jewel!
  rearBridgeGroup.add(
    makeBridgeArm(-11.0, 9.2, rBarX, rBarY, 1.9, -2.18, 0.3),
    makeBridgeArm(rBarX, rBarY, 11.0, 9.2, 1.9, -2.18, 0.3),
    makeBridgeArm(rBarX, rBarY, rCrnX, rCrnY, 1.75, -2.18, 0.3),
    makeBridgeArm(rCrnX, rCrnY, rClX, rClY, 1.65, -2.18, 0.3),
    makeBridgeArm(rClX, rClY, 10.8, -8.6, 1.5, -2.18, 0.3),
    makeBridgeArm(0, 0, rBarX, rBarY, 1.75, -2.18, 0.3),
    makeBridgeArm(-10.8, -8.6, 0, -8.4, 1.65, -2.18, 0.3),
    makeBridgeArm(10.8, -8.6, 0, -8.4, 1.65, -2.18, 0.3)
  );
  // Tourbillon rear lower cap jewel seated on rear bridge bridge bar
  addArborAndJewel(rearBridgeGroup, 0, -8.4, -2.32, -1.9, 0.38, -2.36);
  pillarCoords.forEach(([px, py]) => {
    addHoleRim(rearBridgeGroup, px, py, -2.35, 0.56, 0.94, 0, Math.PI);
    const sc = buildScrew(0.78, 0.28, matBlued, true);
    sc.add(buildHelicalThreadedShank(0.32, 1.15, -0.16, 0.20, true, 1));
    sc.rotation.y = Math.PI;
    sc.position.set(px * MM, py * MM, -2.34 * MM);
    rearBridgeGroup.add(sc);
  });

  // --- 6D. Openwork Weighted Automatic Rotor (coaxial at (0,0) on ball-bearing hub!) ---
  const rotorPivot = new THREE.Group();
  rotorPivot.position.set(0, 0, -2.72 * MM);
  const rotorShape = new THREE.Shape();
  rotorShape.absarc(0, 0, 12.2 * MM, Math.PI * 1.06, Math.PI * 1.94, false);
  rotorShape.absarc(0, 0, 7.6 * MM, Math.PI * 1.9, Math.PI * 1.1, true);
  rotorShape.closePath();
  rotorPivot.add(
    new THREE.Mesh(
      new THREE.ExtrudeGeometry(rotorShape, { depth: 0.56 * MM, bevelEnabled: true, bevelThickness: 0.1 * MM, bevelSize: 0.08 * MM, bevelSegments: 2 }),
      matAccent
    )
  );
  // Two radial spokes linking oscillating arc weight solidly to ball-bearing hub (no floating arc!)
  for (const ang of [-Math.PI * 0.65, -Math.PI * 0.35]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(1.4 * MM, 8.8 * MM, 0.44 * MM), matGunmetal);
    sp.position.set(Math.cos(ang) * 4.4 * MM, Math.sin(ang) * 4.4 * MM, 0.24 * MM);
    sp.rotation.z = ang - Math.PI / 2;
    rotorPivot.add(sp);
  }
  const rHub = new THREE.Mesh(new THREE.CylinderGeometry(2.35 * MM, 2.35 * MM, 0.72 * MM, 24), matSteelBright);
  rHub.rotation.x = Math.PI / 2;
  rHub.position.z = 0.24 * MM;
  rotorPivot.add(rHub);
  // 5 micro ceramic ball-bearing beads around rotor race
  for (let b = 0; b < 5; b++) {
    const ba = (b / 5) * Math.PI * 2;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.32 * MM, 10, 10), matCasePolished);
    ball.position.set(Math.cos(ba) * 1.35 * MM, Math.sin(ba) * 1.35 * MM, -0.08 * MM);
    rotorPivot.add(ball);
  }
  rotorGroup.add(rotorPivot);

  // --- 6E. Multi-Tier 6 o'clock Flying Tourbillon Module (zero overlapping parts!) ---
  const tourbCenter = new THREE.Group();
  tourbCenter.position.set(0, -8.4 * MM, 0.75 * MM);
  tourbModuleGroup.add(tourbCenter);

  // Lower steel axis shaft descending from tourbillon cage directly to rear bridge jewel (-2.18)
  const tbLowerAxis = new THREE.Mesh(new THREE.CylinderGeometry(0.36 * MM, 0.36 * MM, 2.9 * MM, 16), matSteelBright);
  tbLowerAxis.rotation.x = Math.PI / 2;
  tbLowerAxis.position.z = -1.45 * MM; // spans world z = -2.15 .. +0.75 mm!
  tourbCenter.add(tbLowerAxis);

  // Outer chamfered aperture collar seated flush into dial opening
  const tbCollarShape = new THREE.Shape();
  tbCollarShape.absarc(0, 0, 6.2 * MM, 0, Math.PI * 2, false);
  const tbHole = new THREE.Path();
  tbHole.absarc(0, 0, 4.95 * MM, 0, Math.PI * 2, true);
  tbCollarShape.holes.push(tbHole);
  const tbCollar = new THREE.Mesh(
    new THREE.ExtrudeGeometry(tbCollarShape, { depth: 0.78 * MM, bevelEnabled: true, bevelThickness: 0.14 * MM, bevelSize: 0.12 * MM, bevelSegments: 3, curveSegments: 40 }),
    matSteelBright
  );
  tbCollar.position.z = 0.36 * MM;
  tourbCenter.add(tbCollar);

  const tbTicks = new THREE.Mesh(
    new THREE.PlaneGeometry(12.2 * MM, 12.2 * MM),
    new THREE.MeshBasicMaterial({ map: tex.tourbRingMap, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  tbTicks.position.z = 1.3 * MM;
  tourbCenter.add(tbTicks);

  // Rotating 1-minute Tourbillon Carriage (clean Z-tiers: lower cage -0.28, escape/pallet 0.0, balance +0.42, upper bridge +0.82)
  const tourbillonPivot = new THREE.Group();
  tourbillonPivot.position.z = 0.25 * MM;
  tourbCenter.add(tourbillonPivot);

  // Lower cage ring (-0.28)
  const lowerCageRing = new THREE.Mesh(new THREE.TorusGeometry(4.15 * MM, 0.22 * MM, 10, 38), matSteelBright);
  lowerCageRing.position.z = -0.28 * MM;
  tourbillonPivot.add(lowerCageRing);
  // 3 vertical carriage pillars uniting lower & upper cage rings
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * MM, 0.24 * MM, 1.12 * MM, 10), matSteelBright);
    pil.rotation.x = Math.PI / 2;
    pil.position.set(Math.cos(a) * 4.15 * MM, Math.sin(a) * 4.15 * MM, 0.28 * MM);
    tourbillonPivot.add(pil);
    // Upper 3-arm flying bridge (+0.82)
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.56 * MM, 4.25 * MM, 0.24 * MM), matSteelBright);
    arm.position.set(Math.cos(a) * 2.08 * MM, Math.sin(a) * 2.08 * MM, 0.82 * MM);
    arm.rotation.z = a - Math.PI / 2;
    tourbillonPivot.add(arm);
    const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * MM, 0.28 * MM, 0.34 * MM, 12), matBlued);
    bs.rotation.x = Math.PI / 2;
    bs.position.set(Math.cos(a) * 4.15 * MM, Math.sin(a) * 4.15 * MM, 0.88 * MM);
    tourbillonPivot.add(bs);
  }
  const upperCageRing = new THREE.Mesh(new THREE.TorusGeometry(4.15 * MM, 0.2 * MM, 10, 38), matSteelBright);
  upperCageRing.position.z = 0.82 * MM;
  tourbillonPivot.add(upperCageRing);

  // TIER 0.0: 15-tooth Blued Escape Wheel (strictly BELOW balance wheel z=+0.42 -> zero collision!)
  const escapeWheelPivot = new THREE.Group();
  escapeWheelPivot.position.set(1.95 * MM, -1.65 * MM, 0.0 * MM);
  escapeWheelPivot.add(mkGearMod(15, 0.16, 0.36, 0.24, matBlued, 3)); // pitchR = 1.20 mm
  const escArbor = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * MM, 0.18 * MM, 0.72 * MM, 10), matSteelBright);
  escArbor.rotation.x = Math.PI / 2;
  escArbor.position.z = -0.1 * MM;
  escapeWheelPivot.add(escArbor);
  tourbillonPivot.add(escapeWheelPivot);

  // TIER 0.0: Swiss-Lever Anchor Pallet Fork (dual ruby stones positioned exactly on rP=1.20 mm!)
  const palletForkPivot = new THREE.Group();
  palletForkPivot.position.set(0.85 * MM, -0.72 * MM, 0.0 * MM); // d = 1.44 mm from escape arbor
  const forkBar = new THREE.Mesh(new THREE.BoxGeometry(1.5 * MM, 0.2 * MM, 0.22 * MM), matSteelBright);
  forkBar.rotation.z = -0.70;
  const palletArbor = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * MM, 0.16 * MM, 0.65 * MM, 10), matBrass);
  palletArbor.rotation.x = Math.PI / 2;
  const stoneL = new THREE.Mesh(new THREE.BoxGeometry(0.24 * MM, 0.14 * MM, 0.26 * MM), matRuby);
  stoneL.position.set(0.45 * MM, -0.45 * MM, 0.02 * MM);
  const stoneR = new THREE.Mesh(new THREE.BoxGeometry(0.24 * MM, 0.14 * MM, 0.26 * MM), matRuby);
  stoneR.position.set(0.12 * MM, -0.66 * MM, 0.02 * MM);
  palletForkPivot.add(forkBar, palletArbor, stoneL, stoneR);
  tourbillonPivot.add(palletForkPivot);

  // TIER +0.42: Free-Sprung Balance Wheel, 8 Poising Weights & Concentric Hairspring
  const balancePivot = new THREE.Group();
  balancePivot.position.z = 0.42 * MM;
  balancePivot.add(new THREE.Mesh(new THREE.TorusGeometry(2.95 * MM, 0.22 * MM, 12, 40), matCopper));
  balancePivot.add(new THREE.Mesh(new THREE.BoxGeometry(5.8 * MM, 0.32 * MM, 0.18 * MM), matCopper));
  for (let w = 0; w < 8; w++) {
    const wa = (w / 8) * Math.PI * 2;
    const wt = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * MM, 0.15 * MM, 0.22 * MM, 8), matBrass);
    wt.rotation.z = wa + Math.PI / 2;
    wt.position.set(Math.cos(wa) * 3.16 * MM, Math.sin(wa) * 3.16 * MM, 0);
    balancePivot.add(wt);
  }
  for (let r = 0.9; r <= 1.75; r += 0.28) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(r * MM, 0.05 * MM, 6, 28), matBlued);
    coil.position.z = 0.08 * MM;
    balancePivot.add(coil);
  }
  // Balance impulse roller pin descending toward pallet fork horn
  const rollerPin = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * MM, 0.12 * MM, 0.32 * MM, 8), matRuby);
  rollerPin.rotation.x = Math.PI / 2;
  rollerPin.position.set(0.32 * MM, -0.26 * MM, -0.24 * MM);
  balancePivot.add(rollerPin);
  tourbillonPivot.add(balancePivot);

  const centerRuby = new THREE.Mesh(new THREE.CylinderGeometry(0.62 * MM, 0.52 * MM, 0.36 * MM, 18), matRuby);
  centerRuby.rotation.x = Math.PI / 2;
  centerRuby.position.z = 0.96 * MM;
  tourbillonPivot.add(centerRuby);

  // =========================================================================
  // 7. HIGH-CONTRAST SKELETON HANDS + COAXIAL CANNON PINION PIPES
  // =========================================================================
  // Hour hand (+3.18..+3.52) with coaxial hour pipe reaching straight down to center wheel!
  const hourPipe = new THREE.Mesh(new THREE.CylinderGeometry(1.02 * MM, 1.06 * MM, 2.55 * MM, 20), matGunmetal);
  hourPipe.rotation.x = Math.PI / 2;
  hourPipe.position.z = -1.2 * MM;
  const hourPivot = new THREE.Group();
  hourPivot.position.set(0, 0, 3.18 * MM);
  const hourShape = new THREE.Shape();
  hourShape.moveTo(-1.15 * MM, -1.9 * MM);
  hourShape.lineTo(1.15 * MM, -1.9 * MM);
  hourShape.lineTo(0.92 * MM, 8.2 * MM);
  hourShape.lineTo(0, 10.6 * MM);
  hourShape.lineTo(-0.92 * MM, 8.2 * MM);
  hourShape.closePath();
  const hHole = new THREE.Path();
  hHole.moveTo(-0.45 * MM, 1.4 * MM);
  hHole.lineTo(0.45 * MM, 1.4 * MM);
  hHole.lineTo(0.36 * MM, 5.2 * MM);
  hHole.lineTo(-0.36 * MM, 5.2 * MM);
  hHole.closePath();
  hourShape.holes.push(hHole);
  hourPivot.add(hourPipe);
  hourPivot.add(new THREE.Mesh(new THREE.ExtrudeGeometry(hourShape, { depth: 0.3 * MM, bevelEnabled: true, bevelThickness: 0.04 * MM, bevelSize: 0.04 * MM, bevelSegments: 1 }), matGunmetal));
  const hLume = new THREE.Mesh(new THREE.BoxGeometry(0.88 * MM, 3.0 * MM, 0.34 * MM), matLume);
  hLume.position.set(0, 7.6 * MM, 0.16 * MM);
  hourPivot.add(hLume);
  handHourGroup.add(hourPivot);

  // Minute hand (+3.72..+4.02) with nested cannon pinion pipe
  const minPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.76 * MM, 0.8 * MM, 3.1 * MM, 20), matSteelBright);
  minPipe.rotation.x = Math.PI / 2;
  minPipe.position.z = -1.48 * MM;
  const minutePivot = new THREE.Group();
  minutePivot.position.set(0, 0, 3.72 * MM);
  const minShape = new THREE.Shape();
  minShape.moveTo(-0.92 * MM, -2.2 * MM);
  minShape.lineTo(0.92 * MM, -2.2 * MM);
  minShape.lineTo(0.72 * MM, 12.2 * MM);
  minShape.lineTo(0, 14.8 * MM);
  minShape.lineTo(-0.72 * MM, 12.2 * MM);
  minShape.closePath();
  const mHole = new THREE.Path();
  mHole.moveTo(-0.36 * MM, 1.6 * MM);
  mHole.lineTo(0.36 * MM, 1.6 * MM);
  mHole.lineTo(0.28 * MM, 8.2 * MM);
  mHole.lineTo(-0.28 * MM, 8.2 * MM);
  mHole.closePath();
  minShape.holes.push(mHole);
  minutePivot.add(minPipe);
  minutePivot.add(new THREE.Mesh(new THREE.ExtrudeGeometry(minShape, { depth: 0.28 * MM, bevelEnabled: true, bevelThickness: 0.04 * MM, bevelSize: 0.03 * MM, bevelSegments: 1 }), matGunmetal));
  const mLume = new THREE.Mesh(new THREE.BoxGeometry(0.7 * MM, 3.8 * MM, 0.32 * MM), matLume);
  mLume.position.set(0, 11.4 * MM, 0.14 * MM);
  minutePivot.add(mLume);
  handMinGroup.add(minutePivot);

  // Seconds hand (+4.22..+4.65) with central pivot staff descending cleanly inside cannon pinion
  const secStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.34 * MM, 0.34 * MM, 3.65 * MM, 16), matSteelBright);
  secStaff.rotation.x = Math.PI / 2;
  secStaff.position.z = -1.8 * MM;
  const secondPivot = new THREE.Group();
  secondPivot.position.set(0, 0, 4.22 * MM);
  const secBody = new THREE.Mesh(new THREE.BoxGeometry(0.26 * MM, 16.5 * MM, 0.2 * MM), matSteelBright);
  secBody.position.y = 5.4 * MM;
  const secTip = new THREE.Mesh(new THREE.BoxGeometry(0.45 * MM, 3.2 * MM, 0.26 * MM), matAccent);
  secTip.position.y = 12.8 * MM;
  const secCap = new THREE.Mesh(new THREE.CylinderGeometry(1.08 * MM, 1.08 * MM, 0.42 * MM, 22), matAccent);
  secCap.rotation.x = Math.PI / 2;
  secondPivot.add(secStaff, secBody, secTip, secCap);
  handSecGroup.add(secondPivot);

  // =========================================================================
  // 8. FRONT SAPPHIRE CRYSTAL & WATERPROOF O-RING GASKET
  // =========================================================================
  const cgShape = createTonneauShape(15.7 * MM, 18.1 * MM, 3.2, 72, 0.35 * MM);
  cgShape.holes.push(createTonneauPath(15.1 * MM, 17.5 * MM, 3.2, 64, 0.32 * MM));
  const cgMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cgShape, { depth: 0.24 * MM, bevelEnabled: false }),
    matGasket
  );
  cgMesh.position.z = 4.78 * MM;
  crystalGasketGroup.add(cgMesh);

  const crystal = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createTonneauShape(15.45 * MM, 17.85 * MM, 3.2, 80, 0.35 * MM), {
      depth: 0.65 * MM,
      bevelEnabled: true,
      bevelThickness: 0.16 * MM,
      bevelSize: 0.12 * MM,
      bevelSegments: 3,
    }),
    matSapphire
  );
  crystal.position.z = 5.0 * MM;
  crystal.renderOrder = 10;
  crystalGroup.add(crystal);

  // =========================================================================
  // 9. EXHIBITION CASEBACK, REAR O-RING GASKET & 4 REMOVABLE SCREWS
  // =========================================================================
  const rgShape = createTonneauShape(19.3 * MM, 21.5 * MM, 3.25, 72, 0.65 * MM);
  rgShape.holes.push(createTonneauPath(18.5 * MM, 20.7 * MM, 3.25, 64, 0.6 * MM));
  const rgMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(rgShape, { depth: 0.24 * MM, bevelEnabled: false }),
    matGasket
  );
  rgMesh.position.z = -3.62 * MM;
  rearGasketGroup.add(rgMesh);

  const cbRimShape = createTonneauShape(20.4 * MM, 22.6 * MM, 3.25, 84, 0.72 * MM);
  cbRimShape.holes.push(createTonneauPath(12.2 * MM, 12.8 * MM, 3.1, 64, 0.2 * MM));
  // Real drilled corner screw through-holes right through the exhibition caseback rim!
  // Path radius = 0.76 clear bore + 0.22 bevelSize = 0.98 mm (clears 0.58 mm screw shank!)
  bezelScrewPos.forEach(([sx, sy]) => {
    cbRimShape.holes.push(createCirclePath(sx * MM, sy * MM, 0.98 * MM));
  });
  const cbRim = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cbRimShape, { depth: 0.85 * MM, bevelEnabled: true, bevelThickness: 0.24 * MM, bevelSize: 0.22 * MM, bevelSegments: 3 }),
    matCaseDLC
  );
  cbRim.position.z = -4.25 * MM;
  casebackGroup.add(cbRim);

  const cbPlateShape = createTonneauShape(20.0 * MM, 22.2 * MM, 3.25, 80, 0.7 * MM);
  // Cut matching real holes in the engraved caseback plate so screw bores remain cleanly open!
  bezelScrewPos.forEach(([sx, sy]) => {
    cbPlateShape.holes.push(createCirclePath(sx * MM, sy * MM, 0.78 * MM));
  });
  const cbGeo = new THREE.ShapeGeometry(cbPlateShape, 24);
  applyPlanarUVs(cbGeo, 20.0 * MM, 22.2 * MM, true);
  const cbPlate = new THREE.Mesh(
    cbGeo,
    new THREE.MeshStandardMaterial({ map: tex.casebackMap, transparent: true, metalness: 0.82, roughness: 0.32, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  cbPlate.rotation.y = Math.PI;
  cbPlate.position.z = -4.5 * MM;
  casebackGroup.add(cbPlate);

  const rearGlass = new THREE.Mesh(
    new THREE.ShapeGeometry(createTonneauShape(12.6 * MM, 13.2 * MM, 3.1, 64, 0.2 * MM), 16),
    matSapphire
  );
  rearGlass.position.z = -4.1 * MM;
  rearGlass.renderOrder = 11;
  casebackGroup.add(rearGlass);

  bezelScrewPos.forEach(([sx, sy]) => {
    // Chamfered steel countersink seat visible on rear face of caseback when screws unscrew!
    addHoleRim(casebackGroup, sx, sy, -4.52, 0.84, 1.56, 0, Math.PI);
    const sc = buildScrew(1.4, 0.45, matSteelBright, true);
    sc.rotation.y = Math.PI;
    sc.position.set(sx * MM, sy * MM, -4.46 * MM);
    sc.add(buildHelicalThreadedShank(0.59, 2.65, -0.26, 0.25, false, 1));
    casebackScrewsGroup.add(sc);
    casebackScrewMeshes.push(sc);
  });

  // =========================================================================
  // 10. AUTHENTIC CLOSED STRAP LOOP (12H SHORT BUCKLE+KEEPERS, 6H LONG HOLED TAIL)
  // =========================================================================
  // Standard luxury watchmaking orientation:
  // - 12 o'clock (topStrapGroup, dir=+1): SHORT strap holding the DLC tang buckle & 2 hollow keepers!
  // - 6 o'clock (botStrapGroup, dir=-1):  LONG strap with sizing holes passing through buckle & keepers!
  const topCurvePts = [
    new THREE.Vector3(0, LUG_PIN_Y * MM, LUG_PIN_Z * MM),
    new THREE.Vector3(0, 37.2 * MM, -4.8 * MM),
    new THREE.Vector3(0, 43.6 * MM, -13.5 * MM),
    new THREE.Vector3(0, 43.6 * MM, -26.2 * MM),
    new THREE.Vector3(0, 35.8 * MM, -36.8 * MM),
    new THREE.Vector3(0, 22.0 * MM, -41.8 * MM),
    new THREE.Vector3(0, 9.0 * MM, -43.0 * MM),
    new THREE.Vector3(0, 2.0 * MM, -43.0 * MM),
  ];

  const topStrapBuilt = buildSmoothCurvedStrapHalf(1, topCurvePts, 24.6, 20.0, 4.3, 3.0, 52);
  const topStrapMesh = new THREE.Mesh(topStrapBuilt.geometry, matStrap);
  topStrapMesh.castShadow = true;
  topStrapMesh.receiveShadow = true;
  strapTopGroup.add(topStrapMesh);
  // Cylindrical spring-bar barrel wrapped coaxially around upper spring bar
  const topBarrel = new THREE.Mesh(new THREE.CylinderGeometry(2.1 * MM, 2.1 * MM, 24.4 * MM, 20), matStrap);
  topBarrel.rotation.z = Math.PI / 2;
  topBarrel.position.set(0, LUG_PIN_Y * MM, LUG_PIN_Z * MM);
  strapTopGroup.add(topBarrel);
  // Molded hinge barrel at 12H strap tip wrapping the steel buckle crossbar pin
  const topBuckleBarrel = new THREE.Mesh(new THREE.CylinderGeometry(1.55 * MM, 1.55 * MM, 19.8 * MM, 18), matStrap);
  topBuckleBarrel.rotation.z = Math.PI / 2;
  topBuckleBarrel.position.copy(topStrapBuilt.endPos);
  strapTopGroup.add(topBuckleBarrel);

  // Sample exact outward normal offsets along the 12H strap curve (RIGHT-HANDED frame: det = +1!)
  const topCurveRef = new THREE.CatmullRomCurve3(topCurvePts);
  const strapUpX = new THREE.Vector3(1, 0, 0);
  const sampleTopOutward = (t: number, offsetMM: number) => {
    const p = topCurveRef.getPoint(t);
    const tan = topCurveRef.getTangent(t).normalize();
    const outN = new THREE.Vector3().crossVectors(strapUpX, tan).normalize();
    return {
      point: p.clone().addScaledVector(outN, offsetMM * MM),
      base: p,
      tan,
      outN,
    };
  };

  // Long 6H strap enters lower twin lug horns coaxially, wraps around wrist oval,
  // threads UNDER the engraved NIAPOLOR buckle bar (y=-4.5), OVER the hinge crossbar (y=+2.0),
  // gets pierced at its center sizing hole by the steel tang pin (bkPin), and tucks neatly
  // through BOTH hollow rectangular rubber keeper loops mounted on the 12H strap!
  const tail1 = sampleTopOutward(0.88, 3.12).point;
  const tail2 = sampleTopOutward(0.76, 3.12).point;
  const tail3 = sampleTopOutward(0.64, 3.12).point;
  const tail4 = sampleTopOutward(0.54, 3.12).point;

  const botCurvePts = [
    new THREE.Vector3(0, -LUG_PIN_Y * MM, LUG_PIN_Z * MM),
    new THREE.Vector3(0, -37.2 * MM, -4.8 * MM),
    new THREE.Vector3(0, -43.6 * MM, -13.5 * MM),
    new THREE.Vector3(0, -43.6 * MM, -26.2 * MM),
    new THREE.Vector3(0, -35.8 * MM, -36.8 * MM),
    new THREE.Vector3(0, -22.0 * MM, -41.9 * MM),
    new THREE.Vector3(0, -10.5 * MM, -43.5 * MM),
    new THREE.Vector3(0, -4.5 * MM, -44.75 * MM),  // cleanly UNDER bkBar inner face (-46.3 mm)
    new THREE.Vector3(0, 2.0 * MM, -46.10 * MM),   // cleanly OVER topBuckleBarrel outer face (-44.55 mm)
    tail1,
    tail2,
    tail3,
    tail4,
  ];

  const botStrapBuilt = buildSmoothCurvedStrapHalf(-1, botCurvePts, 24.6, 18.8, 4.3, 2.8, 72);
  const botStrapMesh = new THREE.Mesh(botStrapBuilt.geometry, matStrap);
  botStrapMesh.castShadow = true;
  botStrapMesh.receiveShadow = true;
  strapBotGroup.add(botStrapMesh);
  // Molded cylindrical strap spring-bar barrel wrapped coaxially around lower spring bar
  const botBarrel = new THREE.Mesh(new THREE.CylinderGeometry(2.1 * MM, 2.1 * MM, 24.4 * MM, 20), matStrap);
  botBarrel.rotation.z = Math.PI / 2;
  botBarrel.position.set(0, -LUG_PIN_Y * MM, LUG_PIN_Z * MM);
  strapBotGroup.add(botBarrel);

  // Subtle curved rubber end-shoulders tucked neatly into the crescent gap inside each open lug pocket
  for (const dir of [1, -1] as const) {
    const grp = dir === 1 ? strapTopGroup : strapBotGroup;
    const filler = new THREE.Mesh(new THREE.BoxGeometry(24.0 * MM, 2.1 * MM, 3.3 * MM), matStrap);
    filler.position.set(0, dir * 25.4 * MM, -1.0 * MM);
    grp.add(filler);
  }

  // Forward-pointing V-chevron vented recesses using strictly RIGHT-HANDED basis (det = +1)
  interface VentRef { mesh: THREE.Mesh; t: number; sx: number; dir: 1 | -1; w: number; }
  const topVentRefs: VentRef[] = [];
  const botVentRefs: VentRef[] = [];
  const addChevronVents = (group: THREE.Group, curvePts: THREE.Vector3[], dir: 1 | -1, ts: number[], refs: VentRef[]) => {
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const up = new THREE.Vector3(1, 0, 0);
    const xAxis = new THREE.Vector3(dir, 0, 0); // flips X for dir=-1 so cross(xAxis, tan) == outward normal!
    for (const t of ts) {
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      const norm = new THREE.Vector3().crossVectors(xAxis, tan).normalize();
      const w = THREE.MathUtils.lerp(24.6, 19.8, Math.pow(t, 0.85)) * MM;
      for (const sx of [-1, 1]) {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(w * 0.22, 1.8 * MM, 0.62 * MM), matCavity);
        const basis = new THREE.Matrix4().makeBasis(xAxis, tan, norm);
        slot.quaternion.setFromRotationMatrix(basis);
        // Converge away-from-case tip cleanly toward center spine x=0 (forward arrowhead >>>)
        slot.rotateZ(sx * dir * 0.48);
        slot.position.copy(p).addScaledVector(up, sx * w * 0.29).addScaledVector(norm, 1.75 * MM);
        group.add(slot);
        refs.push({ mesh: slot, t, sx, dir, w });
      }
    }
  };
  addChevronVents(strapTopGroup, topCurvePts, 1, [0.12, 0.21, 0.30, 0.39], topVentRefs);
  addChevronVents(strapBotGroup, botCurvePts, -1, [0.08, 0.14, 0.20, 0.26], botVentRefs);

  // Sizing holes centered along the long 6H strap tail (one aligns directly with the tang tongue pin!)
  const botHoleRefs: { mesh: THREE.Mesh; t: number }[] = [];
  const topKeeperRefs: { mesh: THREE.Mesh; t: number }[] = [];
  {
    const botCurve = new THREE.CatmullRomCurve3(botCurvePts);
    const xNeg = new THREE.Vector3(-1, 0, 0);
    for (const t of [0.56, 0.62, 0.68, 0.74, 0.80, 0.86, 0.92]) {
      const p = botCurve.getPoint(t);
      const tan = botCurve.getTangent(t).normalize();
      const norm = new THREE.Vector3().crossVectors(xNeg, tan).normalize();
      const hole = new THREE.Mesh(new THREE.BoxGeometry(2.5 * MM, 1.7 * MM, 3.2 * MM), matCavity);
      hole.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xNeg, tan, norm));
      hole.position.copy(p);
      strapBotGroup.add(hole);
      botHoleRefs.push({ mesh: hole, t });
    }

    // REAL HOLLOW BEVELED FKM RUBBER KEEPER LOOPS on 12H strap wrapping BOTH stacked layers!
    const buildHollowKeeper = (innerW: number, innerH: number, wall: number, bandLen: number) => {
      const outer = new THREE.Shape();
      const hw = (innerW * 0.5 + wall) * MM;
      const hh = (innerH * 0.5 + wall) * MM;
      const r = 1.0 * MM;
      outer.moveTo(-hw + r, -hh);
      outer.lineTo(hw - r, -hh);
      outer.quadraticCurveTo(hw, -hh, hw, -hh + r);
      outer.lineTo(hw, hh - r);
      outer.quadraticCurveTo(hw, hh, hw - r, hh);
      outer.lineTo(-hw + r, hh);
      outer.quadraticCurveTo(-hw, hh, -hw, hh - r);
      outer.lineTo(-hw, -hh + r);
      outer.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

      const ihw = innerW * 0.5 * MM;
      const ihh = innerH * 0.5 * MM;
      const ir = 0.55 * MM;
      const hole = new THREE.Path();
      hole.moveTo(-ihw + ir, -ihh);
      hole.lineTo(ihw - ir, -ihh);
      hole.quadraticCurveTo(ihw, -ihh, ihw, -ihh + ir);
      hole.lineTo(ihw, ihh - ir);
      hole.quadraticCurveTo(ihw, ihh, ihw - ir, ihh);
      hole.lineTo(-ihw + ir, ihh);
      hole.quadraticCurveTo(-ihw, ihh, -ihw, ihh - ir);
      hole.lineTo(-ihw, -ihh + ir);
      hole.quadraticCurveTo(-ihw, -ihh, -ihw + ir, -ihh);
      outer.holes.push(hole);

      const geo = new THREE.ExtrudeGeometry(outer, {
        depth: bandLen * MM,
        bevelEnabled: true,
        bevelThickness: 0.25 * MM,
        bevelSize: 0.18 * MM,
        bevelSegments: 2,
      });
      geo.translate(0, 0, -bandLen * 0.5 * MM);
      geo.rotateX(Math.PI / 2);
      return geo;
    };

    const keeperGeo = buildHollowKeeper(20.8, 7.05, 1.4, 4.6);
    for (const t of [0.80, 0.67]) {
      const s = sampleTopOutward(t, 1.62);
      const keeper = new THREE.Mesh(keeperGeo, matStrap);
      keeper.castShadow = true;
      keeper.receiveShadow = true;
      keeper.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(strapUpX, s.tan, s.outN));
      keeper.position.copy(s.point);
      strapTopGroup.add(keeper);
      topKeeperRefs.push({ mesh: keeper, t });
    }
  }

  // Brushed Black DLC Tang Buckle anchored to 12H strap tip (RIGHT-HANDED basis: det = +1!)
  const bkBasis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    topStrapBuilt.endTan,
    topStrapBuilt.endNormal
  );
  buckleGroup.position.copy(topStrapBuilt.endPos);
  buckleGroup.quaternion.setFromRotationMatrix(bkBasis);

  const bkW = topStrapBuilt.endWidth + 4.4 * MM; // generous inner opening for 20.0 mm strap + rails
  // Steel hinge crossbar pin uniting both side rails and lower strap molded hinge barrel!
  const bkCrossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.86 * MM, 0.86 * MM, bkW + 0.6 * MM, 18), matSteelBright);
  bkCrossbar.rotation.z = Math.PI / 2;
  bkCrossbar.position.set(0, 0, 0);
  buckleGroup.add(bkCrossbar);
  // Machined countersunk steel hinge-pin end caps seated flush on both outer rail faces
  for (const sx of [-1, 1]) {
    const endCap = new THREE.Mesh(new THREE.CylinderGeometry(1.08 * MM, 1.08 * MM, 0.34 * MM, 18), matSteelBright);
    endCap.rotation.z = Math.PI / 2;
    endCap.position.set(sx * (bkW * 0.5 + 0.14 * MM), 0, 0);
    buckleGroup.add(endCap);
  }

  // Engraved NIAPOLOR front crossbar raised above strap window (+Z local = outward from wrist)
  const bkBar = new THREE.Mesh(
    new THREE.BoxGeometry(bkW, 5.4 * MM, 2.3 * MM),
    [
      matCaseDLC,
      matCaseDLC,
      matCaseDLC,
      matCaseDLC,
      new THREE.MeshStandardMaterial({ map: tex.buckleMap, metalness: 0.88, roughness: 0.28 }),
      matCaseDLC,
    ]
  );
  bkBar.position.set(0, 6.5 * MM, 4.45 * MM);
  bkBar.castShadow = true;
  buckleGroup.add(bkBar);

  // Sculpted angled side rails spanning smoothly from hinge pin (y=0, z=0) up to raised engraved bar (y=6.5, z=4.45)
  for (const sx of [-1, 1]) {
    const railShape = new THREE.Shape();
    railShape.moveTo(-1.35 * MM, -1.6 * MM);
    railShape.lineTo(1.7 * MM, -1.6 * MM);
    railShape.lineTo(9.1 * MM, 3.0 * MM);
    railShape.lineTo(9.1 * MM, 5.6 * MM);
    railShape.lineTo(4.0 * MM, 5.6 * MM);
    railShape.lineTo(-1.35 * MM, 1.8 * MM);
    railShape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(railShape, {
      depth: 2.0 * MM,
      bevelEnabled: true,
      bevelThickness: 0.25 * MM,
      bevelSize: 0.2 * MM,
      bevelSegments: 2,
    });
    rGeo.translate(0, 0, -1.0 * MM);
    // Rotate so (X_shape -> +Y_local along strap, Y_shape -> +Z_local outward, Z_shape -> +X_local rail width)
    rGeo.rotateY(Math.PI / 2);
    rGeo.rotateX(Math.PI / 2);
    const rail = new THREE.Mesh(rGeo, matCaseDLC);
    rail.position.set(sx * (bkW * 0.5 - 1.25 * MM), 0, 0);
    rail.castShadow = true;
    buckleGroup.add(rail);
  }
  // Tang tongue collar & pin wrapped inside crossbar pivot so it lifts OUT of the sizing hole during unbuckling!
  const bkPinPivot = new THREE.Group();
  bkPinPivot.position.set(0, 0, 0);
  const bkCollar = new THREE.Mesh(new THREE.CylinderGeometry(1.32 * MM, 1.32 * MM, 2.3 * MM, 16), matSteelBright);
  bkCollar.rotation.z = Math.PI / 2;
  bkCollar.position.set(0, 0, 0);
  const bkPin = new THREE.Mesh(new THREE.BoxGeometry(1.9 * MM, 9.2 * MM, 1.3 * MM), matSteelBright);
  bkPin.position.set(0, 3.25 * MM, 2.75 * MM);
  bkPin.rotation.x = Math.atan2(5.4, 6.5);
  bkPinPivot.add(bkCollar, bkPin);
  buckleGroup.add(bkPinPivot);

  // Constant-arc-length live strap kinematics solver:
  // 1) Unpin: bkPinPivot lifts cleanly out of the sizing hole
  // 2) Unthread: 6H tail retracts strictly along the verified buckle/keeper rail (zero clipping!) while lower belly bows outward
  // 3) Open: both flexible straps unroll smoothly backward/outward behind the watch at EXACT constant arc length
  const topCurveClosed = new THREE.CatmullRomCurve3(topCurvePts);
  const botCurveClosed = new THREE.CatmullRomCurve3(botCurvePts);
  const sampleClosedProfile = (curve: THREE.CatmullRomCurve3, n: number) => {
    const pts: THREE.Vector3[] = [];
    const segLen = curve.getLength() / n;
    const angs: number[] = [];
    for (let i = 0; i <= n; i++) pts.push(curve.getPointAt(i / n));
    for (let i = 0; i < n; i++) angs.push(Math.atan2(pts[i + 1].z - pts[i].z, pts[i + 1].y - pts[i].y));
    for (let i = 1; i < angs.length; i++) {
      while (angs[i] - angs[i - 1] > Math.PI) angs[i] -= Math.PI * 2;
      while (angs[i] - angs[i - 1] < -Math.PI) angs[i] += Math.PI * 2;
    }
    return { p0: pts[0].clone(), segLen, angs };
  };
  const topClosedProf = sampleClosedProfile(topCurveClosed, 52);
  const BOT_SAMPLES = 96;
  const botClosedProf = sampleClosedProfile(botCurveClosed, BOT_SAMPLES);
  const BOT_JOIN_IDX = Math.round(BOT_SAMPLES * 0.59); // right before entering under bkBar (-9.25 mm)
  const botBaseCtrlPts: THREE.Vector3[] = [];
  for (let i = 0; i <= BOT_JOIN_IDX; i++) botBaseCtrlPts.push(botCurveClosed.getPointAt(i / BOT_SAMPLES));
  const botBowDir = new THREE.Vector3(0, -0.58, -0.82).normalize();

  const integrateUnrolled = (prof: { p0: THREE.Vector3; segLen: number; angs: number[] }, openAmt: number, rootSteps: number, relaxFactor: number) => {
    const pts: THREE.Vector3[] = [prof.p0.clone()];
    let a = prof.angs[0];
    let y = prof.p0.y;
    let z = prof.p0.z;
    for (let i = 0; i < prof.angs.length; i++) {
      const da = i === 0 ? 0 : prof.angs[i] - prof.angs[i - 1];
      const flex = i < rootSteps ? 0 : Math.min(1, (i - rootSteps) / 14);
      a += da * (1 - openAmt * relaxFactor * flex);
      y += Math.cos(a) * prof.segLen;
      z += Math.sin(a) * prof.segLen;
      pts.push(new THREE.Vector3(0, y, z));
    }
    return pts;
  };

  const buildLiveBotPts = (unthread: number, openAmt: number): THREE.Vector3[] => {
    const segLen = botClosedProf.segLen;
    const pullSteps = (54.0 * unthread * MM) / segLen;
    const bowCount = Math.min(BOT_SAMPLES, Math.round(BOT_JOIN_IDX + pullSteps));
    let bowCurve: THREE.CatmullRomCurve3 | null = null;
    if (bowCount > BOT_JOIN_IDX) {
      const targetBowLen = bowCount * segLen;
      const evalBow = (amp: number) => {
        const pts = botBaseCtrlPts.map((pt, i) => {
          const f = i / BOT_JOIN_IDX;
          const w = f < 0.12 ? 0 : Math.pow(Math.sin(((f - 0.12) / 0.88) * Math.PI), 1.35);
          return pt.clone().addScaledVector(botBowDir, amp * w);
        });
        const c = new THREE.CatmullRomCurve3(pts);
        return { c, len: c.getLength() };
      };
      let lo = 0;
      let hi = 4.6;
      let bestC = evalBow(0).c;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) * 0.5;
        const r = evalBow(mid);
        bestC = r.c;
        if (r.len < targetBowLen) lo = mid;
        else hi = mid;
      }
      bowCurve = bestC;
    }

    const outPts: THREE.Vector3[] = [];
    for (let i = 0; i <= bowCount; i++) {
      outPts.push(bowCurve ? bowCurve.getPointAt(i / Math.max(1, bowCount)) : botBaseCtrlPts[Math.min(i, BOT_JOIN_IDX)].clone());
    }
    for (let k = 1; k <= BOT_SAMPLES - bowCount; k++) {
      outPts.push(botCurveClosed.getPointAt(Math.min(1, (BOT_JOIN_IDX + k) / BOT_SAMPLES)));
    }
    if (openAmt <= 0.0005) return outPts;

    const angs: number[] = [];
    for (let i = 0; i < outPts.length - 1; i++) {
      angs.push(Math.atan2(outPts[i + 1].z - outPts[i].z, outPts[i + 1].y - outPts[i].y));
    }
    for (let i = 1; i < angs.length; i++) {
      while (angs[i] - angs[i - 1] > Math.PI) angs[i] -= Math.PI * 2;
      while (angs[i] - angs[i - 1] < -Math.PI) angs[i] += Math.PI * 2;
    }
    const unrolled: THREE.Vector3[] = [botClosedProf.p0.clone()];
    let a = angs[0];
    let y = botClosedProf.p0.y;
    let z = botClosedProf.p0.z;
    for (let i = 0; i < angs.length; i++) {
      const da = i === 0 ? 0 : angs[i] - angs[i - 1];
      const flex = i < 10 ? 0 : Math.min(1, (i - 10) / 14);
      a += da * (1 - openAmt * 0.42 * flex);
      y += Math.cos(a) * segLen;
      z += Math.sin(a) * segLen;
      unrolled.push(new THREE.Vector3(0, y, z));
    }
    return unrolled;
  };

  let lastUnpin = -1;
  let lastUnthread = -1;
  let lastOpen = -1;
  const liveBkEndPos = topStrapBuilt.endPos.clone();
  const liveBkEndTan = topStrapBuilt.endTan.clone();
  const liveBkEndNormal = topStrapBuilt.endNormal.clone();
  const tmpStrapBasis = new THREE.Matrix4();
  const tmpStrapXPos = new THREE.Vector3(1, 0, 0);
  const tmpStrapXNeg = new THREE.Vector3(-1, 0, 0);
  const tmpNorm = new THREE.Vector3();

  const updateStrapAttachments = (curve: THREE.CatmullRomCurve3, vents: VentRef[]) => {
    for (const vr of vents) {
      const xAxis = vr.dir === 1 ? tmpStrapXPos : tmpStrapXNeg;
      const p = curve.getPoint(vr.t);
      const tan = curve.getTangent(vr.t).normalize();
      tmpNorm.crossVectors(xAxis, tan).normalize();
      tmpStrapBasis.makeBasis(xAxis, tan, tmpNorm);
      vr.mesh.quaternion.setFromRotationMatrix(tmpStrapBasis);
      vr.mesh.rotateZ(vr.sx * vr.dir * 0.48);
      vr.mesh.position.copy(p).addScaledVector(tmpStrapXPos, vr.sx * vr.w * 0.29).addScaledVector(tmpNorm, 1.75 * MM);
    }
  };

  const updateLiveStraps = (unpin: number, unthread: number, openAmt: number) => {
    // 1. Lift/drop tang pin straight around buckle hinge crossbar
    bkPinPivot.rotation.x = 1.18 * unpin;
    if (
      Math.abs(unpin - lastUnpin) < 1e-4 &&
      Math.abs(unthread - lastUnthread) < 1e-4 &&
      Math.abs(openAmt - lastOpen) < 1e-4
    ) {
      return;
    }
    lastUnpin = unpin;
    lastUnthread = unthread;
    lastOpen = openAmt;

    // 2. Update 12H buckle strap (smooth curvature unroll past rigid lug shoulder)
    const liveTopPts = openAmt < 0.0005 ? topCurvePts : integrateUnrolled(topClosedProf, openAmt, 8, 0.46);
    const liveTopEnd = topStrapBuilt.updateCurve(liveTopPts);
    liveBkEndPos.copy(liveTopEnd.endPos);
    liveBkEndTan.copy(liveTopEnd.endTan);
    liveBkEndNormal.copy(liveTopEnd.endNormal);
    topBuckleBarrel.position.copy(liveBkEndPos);
    const liveTopCurve = new THREE.CatmullRomCurve3(liveTopPts);
    updateStrapAttachments(liveTopCurve, topVentRefs);
    for (const kr of topKeeperRefs) {
      const p = liveTopCurve.getPoint(kr.t);
      const tan = liveTopCurve.getTangent(kr.t).normalize();
      tmpNorm.crossVectors(tmpStrapXPos, tan).normalize();
      kr.mesh.quaternion.setFromRotationMatrix(tmpStrapBasis.makeBasis(tmpStrapXPos, tan, tmpNorm));
      kr.mesh.position.copy(p).addScaledVector(tmpNorm, 1.62 * MM);
    }

    // 3. Update 6H long perforated strap (exact constant-arc-length unthread + smooth open)
    const liveBotPts = (unthread < 0.0005 && openAmt < 0.0005) ? botCurvePts : buildLiveBotPts(unthread, openAmt);
    botStrapBuilt.updateCurve(liveBotPts);
    const liveBotCurve = new THREE.CatmullRomCurve3(liveBotPts);
    updateStrapAttachments(liveBotCurve, botVentRefs);
    for (const hr of botHoleRefs) {
      const p = liveBotCurve.getPoint(hr.t);
      const tan = liveBotCurve.getTangent(hr.t).normalize();
      tmpNorm.crossVectors(tmpStrapXNeg, tan).normalize();
      hr.mesh.quaternion.setFromRotationMatrix(tmpStrapBasis.makeBasis(tmpStrapXNeg, tan, tmpNorm));
      hr.mesh.position.copy(p);
    }
  };

  // Subtle dark contact shadow directly underneath the lowest point of the closed strap (NO bright white floor table!)
  const shadowCanvas = makeCanvas(256, 256);
  const sGrad = shadowCanvas[1].createRadialGradient(128, 128, 10, 128, 128, 122);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.48)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  shadowCanvas[1].fillStyle = sGrad;
  shadowCanvas[1].fillRect(0, 0, 256, 256);
  const shadowTex = finalizeTex(shadowCanvas[0], true, aniso);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(10.5, 10.5),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.42, depthWrite: false })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, -4.85, -2.2);
  scene.add(contactShadow);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  // --- Edition Switcher ---
  let currentEdition: EditionId = 'emerald';
  const applyEdition = (id: EditionId) => {
    currentEdition = id;
    const spec = EDITIONS[id];
    matAccent.color.set(spec.accentHex);
    matAccent.emissive.set(spec.accentEmissive);
    matStrap.color.set(spec.strapHex);
    matCrownRing.color.set(spec.crownRingHex);
    rimLight.color.set(spec.rimHex);
    tex.updateBackdropGlow(spec.backdropGlow);
    editionButtons.forEach(({ btn, id: btnId }) => {
      const active = btnId === id;
      btn.style.borderColor = active ? spec.swatch : 'rgba(255,255,255,0.16)';
      btn.style.background = active ? 'rgba(255,255,255,0.09)' : 'rgba(12,14,18,0.9)';
    });
  };

  // --- State ---
  let lang: Lang = options?.initialLang ?? 'ar';
  let exploded = false;
  let explodeTarget = 0;
  let explodeProgress = 0;
  let isPlaying = true;
  let autoRotate = false;
  let simSpeed = 1;
  let activePreset: PresetId = 'hero';
  let camTransition = false;
  const camGoalPos = new THREE.Vector3();
  const camGoalTarget = new THREE.Vector3();

  const gotoPreset = (id: PresetId) => {
    activePreset = id;
    const p = CAMERA_PRESETS.find((x) => x.id === id) || CAMERA_PRESETS[0];
    const distScale = camera.aspect < 0.85 ? 0.94 / Math.max(0.48, camera.aspect) : 1;
    camGoalPos.set(
      camera.aspect < 0.85 && id === 'hero' ? 0 : p.pos[0],
      p.pos[1],
      Math.min(35, p.pos[2] * (id === 'hero' ? distScale : Math.max(1, distScale * 0.9)))
    );
    camGoalTarget.set(p.target[0], p.target[1], p.target[2]);
    camTransition = true;
    syncLabels();
  };
  controls.addEventListener('start', () => { camTransition = false; });

  // --- Minimal Responsive Collapsible Bottom Dock HUD ---
  const hudStyle = document.createElement('style');
  hudStyle.textContent = `
    .am03-top { position:absolute;top:0;left:0;right:0;z-index:20;display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:12px 16px;pointer-events:none;flex-wrap:wrap;box-sizing:border-box; }
    .am03-brand { pointer-events:auto;display:flex;align-items:center;gap:10px;background:rgba(9,11,14,0.92);padding:7px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.1); }
    .am03-logo { width:34px;height:34px;object-fit:contain;mix-blend-mode:screen;flex-shrink:0; }
    .am03-title { margin:0;font-family:"Cinzel",serif;font-size:16px;font-weight:700;letter-spacing:0.16em;color:#f4f7fa;white-space:nowrap; }
    .am03-sub { margin:2px 0 0;font-size:11px;color:#aeb7c4;white-space:nowrap; }
    .am03-right { pointer-events:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end; }
    .am03-clock { font-family:"JetBrains Mono",monospace;font-size:13px;font-weight:600;color:#10d06c;background:rgba(9,11,14,0.92);padding:6px 10px;border-radius:8px;border:1px solid rgba(16,208,108,0.3); }
    .am03-btn { cursor:pointer;border:1px solid rgba(255,255,255,0.16);background:rgba(12,14,18,0.92);color:#e6ebf2;border-radius:8px;padding:7px 11px;font-size:11px;font-weight:600;font-family:inherit;white-space:nowrap;line-height:1.2;transition:border-color 0.2s,background 0.2s; }
    .am03-btn:hover { border-color:#10d06c; }
    .am03-swatch-btn { display:inline-flex;align-items:center;gap:6px; }
    .am03-dot { width:10px;height:10px;border-radius:999px;flex-shrink:0;display:inline-block; }
    .am03-dock { position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:20;display:flex;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 16px);transition:transform 0.26s ease; }
    .am03-bar { display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;padding:7px 9px;border-radius:12px;background:rgba(9,11,14,0.94);border:1px solid rgba(255,255,255,0.12); }
    .am03-toggle { cursor:pointer;border:1px solid rgba(255,255,255,0.14);background:rgba(9,11,14,0.92);color:#aeb7c4;border-radius:6px;padding:2px 12px;font-size:11px;line-height:1.3; }
    @media (max-width: 720px) {
      .am03-top { padding:8px 10px; }
      .am03-logo { width:26px;height:26px; }
      .am03-title { font-size:13px; }
      .am03-sub { font-size:10px; }
      .am03-btn { padding:6px 8px;font-size:10px; }
      .am03-clock { font-size:11px;padding:5px 8px; }
      .am03-dock { bottom:8px; }
      .am03-bar { gap:4px;padding:5px 6px; }
    }
  `;
  document.head.appendChild(hudStyle);

  const hudTop = document.createElement('header');
  hudTop.dir = 'ltr';
  hudTop.className = 'am03-top';
  container.appendChild(hudTop);

  const brand = document.createElement('div');
  brand.className = 'am03-brand';
  const logo = document.createElement('img');
  logo.src = '/assets/aistudio/1798282390587_6a426fa6.jpg';
  logo.alt = 'NIAPOLOR logo';
  logo.className = 'am03-logo';
  logo.onerror = () => { logo.style.display = 'none'; };
  const bText = document.createElement('div');
  const titleEl = document.createElement('h1');
  titleEl.className = 'am03-title';
  titleEl.textContent = 'NIAPOLOR AM-03';
  const subEl = document.createElement('p');
  subEl.className = 'am03-sub';
  bText.append(titleEl, subEl);
  brand.append(logo, bText);

  const rightBar = document.createElement('div');
  rightBar.className = 'am03-right';
  const clockEl = document.createElement('div');
  clockEl.className = 'am03-clock';
  const cinemaBtn = document.createElement('button');
  cinemaBtn.type = 'button';
  cinemaBtn.className = 'am03-btn';
  cinemaBtn.style.borderColor = 'rgba(16,208,108,0.6)';
  cinemaBtn.style.background = 'rgba(16,208,108,0.14)';
  cinemaBtn.style.color = '#e8fff2';
  cinemaBtn.onclick = () => options?.onOpenCinema?.(lang);

  const switchBtn = document.createElement('button');
  switchBtn.type = 'button';
  switchBtn.className = 'am03-btn';
  switchBtn.textContent = 'AM-01';
  switchBtn.style.borderColor = 'rgba(255,140,66,0.55)';
  switchBtn.style.color = '#FF9233';
  switchBtn.onclick = () => options?.onSwitchModel?.('am01', lang);

  const cm01Btn = document.createElement('button');
  cm01Btn.type = 'button';
  cm01Btn.className = 'am03-btn';
  cm01Btn.textContent = 'CM-01';
  cm01Btn.style.borderColor = 'rgba(77,163,255,0.6)';
  cm01Btn.style.color = '#7fb7ff';
  cm01Btn.onclick = () => options?.onSwitchModel?.('cm01', lang);

  const rotBtn = document.createElement('button');
  rotBtn.type = 'button';
  rotBtn.className = 'am03-btn';
  const langBtn = document.createElement('button');
  langBtn.type = 'button';
  langBtn.className = 'am03-btn';
  rightBar.append(clockEl, cinemaBtn, cm01Btn, switchBtn, rotBtn, langBtn);
  hudTop.append(brand, rightBar);

  const dockWrap = document.createElement('div');
  dockWrap.className = 'am03-dock';
  container.appendChild(dockWrap);

  let dockCollapsed = false;
  const dockToggle = document.createElement('button');
  dockToggle.type = 'button';
  dockToggle.className = 'am03-toggle';
  dockToggle.textContent = '▾';
  dockToggle.onclick = () => {
    dockCollapsed = !dockCollapsed;
    dockWrap.style.transform = dockCollapsed ? 'translate(-50%, calc(100% - 24px))' : 'translate(-50%, 0)';
    dockToggle.textContent = dockCollapsed ? '▴' : '▾';
  };

  const bar1 = document.createElement('div');
  bar1.className = 'am03-bar';
  const editionButtons: { id: EditionId; btn: HTMLButtonElement }[] = (['emerald', 'orange', 'crimson'] as EditionId[]).map((id) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'am03-btn am03-swatch-btn';
    const dot = document.createElement('span');
    dot.className = 'am03-dot';
    dot.style.background = EDITIONS[id].swatch;
    const lbl = document.createElement('span');
    btn.append(dot, lbl);
    btn.onclick = () => {
      applyEdition(id);
      syncLabels();
    };
    bar1.appendChild(btn);
    return { id, btn };
  });

  const explodeBtn = document.createElement('button');
  explodeBtn.type = 'button';
  explodeBtn.className = 'am03-btn';
  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'am03-btn';
  const windBtn = document.createElement('button');
  windBtn.type = 'button';
  windBtn.className = 'am03-btn';
  const shakeBtn = document.createElement('button');
  shakeBtn.type = 'button';
  shakeBtn.className = 'am03-btn';
  const drainBtn = document.createElement('button');
  drainBtn.type = 'button';
  drainBtn.className = 'am03-btn';
  const mechReadout = document.createElement('span');
  mechReadout.className = 'am03-clock';
  mechReadout.style.fontSize = '11px';
  mechReadout.style.padding = '5px 8px';

  const speedSel = document.createElement('select');
  speedSel.className = 'am03-btn';
  [0.25, 0.5, 1, 2, 4, 12].forEach((v) => {
    const o = document.createElement('option');
    o.value = String(v);
    o.textContent = `${v}x`;
    if (v === 1) o.selected = true;
    speedSel.appendChild(o);
  });
  speedSel.onchange = () => { simSpeed = Number(speedSel.value) || 1; };
  const explodeSlider = document.createElement('input');
  explodeSlider.type = 'range';
  explodeSlider.min = '0';
  explodeSlider.max = '100';
  explodeSlider.step = '1';
  explodeSlider.value = '0';
  explodeSlider.style.cssText = 'width:86px;accent-color:#10d06c;cursor:pointer;';
  explodeSlider.oninput = () => {
    const v = Number(explodeSlider.value) / 100;
    explodeTarget = v;
    exploded = v > 0.05;
    syncLabels();
  };
  bar1.append(explodeBtn, explodeSlider, pauseBtn, windBtn, shakeBtn, drainBtn, speedSel, mechReadout);

  const bar2 = document.createElement('div');
  bar2.className = 'am03-bar';
  const presetBtns = CAMERA_PRESETS.map((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'am03-btn';
    b.onclick = () => {
      if (p.id === 'exploded') {
        exploded = true;
        explodeTarget = 1;
        explodeSlider.value = '100';
      } else if (exploded) {
        exploded = false;
        explodeTarget = 0;
        explodeSlider.value = '0';
      }
      gotoPreset(p.id);
    };
    bar2.appendChild(b);
    return { p, b };
  });

  // --- SolidWorks CAD Inspection Controls (Section Cut, CAD Edges/Grid, Click-to-Inspect Specs) ---
  type CutAxis = 'off' | 'x' | 'y' | 'z';
  let cutAxis: CutAxis = 'off';
  let cutPos = 0; // normalized -1..+1
  let cadMode = false;
  let cadEdgesBuilt = false;
  const clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);

  // Subtle cyan CAD section plane indicator frame
  const sectionGuide = new THREE.Group();
  const sgPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(10.8, 10.8),
    new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })
  );
  const sgFrame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(10.8, 10.8)),
    new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.65 })
  );
  sectionGuide.add(sgPlane, sgFrame);
  sectionGuide.visible = false;
  scene.add(sectionGuide);

  // Engineering blueprint millimeter grid (shown only in CAD Shaded-with-Edges mode)
  const cadGrid = new THREE.GridHelper(18, 36, '#1e3a5f', '#12263d');
  cadGrid.position.set(0, -4.82, -2.2);
  cadGrid.visible = false;
  scene.add(cadGrid);

  const cadEdgesGroup = new THREE.Group();
  cadEdgesGroup.visible = false;
  const solidClipMats = new Set<THREE.Material>([
    matCaseDLC, matCasePolished, matSteelBright, matGunmetal, matAccent,
    matStrap, matCrownRing, matCopper, matRuby, matBlued, matGasket, matBrass, matCavity,
  ]);
  // Collect all unique materials inside watchRoot for clipping + CAD edges
  const allWatchMats = new Set<THREE.Material>(solidClipMats);
  watchRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = (obj as THREE.Mesh).material;
      (Array.isArray(m) ? m : [m]).forEach((x) => { if (x && x !== matSapphire) allWatchMats.add(x); });
    }
  });
  const savedSide = new Map<THREE.Material, THREE.Side>();
  allWatchMats.forEach((m) => savedSide.set(m, m.side));

  const cadEdgesMat = new THREE.LineBasicMaterial({ color: '#67e8f9', transparent: true, opacity: 0.42 });
  const ensureCadEdges = () => {
    if (cadEdgesBuilt) return;
    cadEdgesBuilt = true;
    const skip = new Set<THREE.Object3D>([crystal, rearGlass]);
    watchRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && !skip.has(obj)) {
        const mesh = obj as THREE.Mesh;
        if (!mesh.geometry) return;
        const posCount = mesh.geometry.attributes.position?.count ?? 0;
        if (posCount < 8 || posCount > 45000) return;
        const edges = new THREE.EdgesGeometry(mesh.geometry, 30);
        const lines = new THREE.LineSegments(edges, cadEdgesMat);
        lines.raycast = () => {};
        mesh.add(lines);
        cadEdgesGroup.userData.lines = cadEdgesGroup.userData.lines || [];
        (cadEdgesGroup.userData.lines as THREE.LineSegments[]).push(lines);
      }
    });
  };

  const applySectionPlane = () => {
    if (cutAxis === 'off') {
      allWatchMats.forEach((m) => {
        m.clippingPlanes = null;
        m.side = savedSide.get(m) ?? THREE.FrontSide;
        m.needsUpdate = true;
      });
      cadEdgesMat.clippingPlanes = null;
      cadEdgesMat.needsUpdate = true;
      sectionGuide.visible = false;
      return;
    }
    const range = cutAxis === 'x' ? 2.8 : cutAxis === 'y' ? 4.8 : 4.8;
    const offset = cutPos * range;
    if (cutAxis === 'x') {
      clipPlane.set(new THREE.Vector3(-1, 0, 0), offset);
      sectionGuide.position.set(offset, 0, -2.0);
      sectionGuide.rotation.set(0, Math.PI / 2, 0);
    } else if (cutAxis === 'y') {
      clipPlane.set(new THREE.Vector3(0, -1, 0), offset);
      sectionGuide.position.set(0, offset, -2.0);
      sectionGuide.rotation.set(Math.PI / 2, 0, 0);
    } else {
      clipPlane.set(new THREE.Vector3(0, 0, -1), offset - 2.0);
      sectionGuide.position.set(0, 0, offset - 2.0);
      sectionGuide.rotation.set(0, 0, 0);
    }
    allWatchMats.forEach((m) => {
      m.clippingPlanes = [clipPlane];
      m.side = THREE.DoubleSide;
      m.needsUpdate = true;
    });
    cadEdgesMat.clippingPlanes = [clipPlane];
    cadEdgesMat.needsUpdate = true;
    sectionGuide.visible = true;
  };

  const applyCadMode = (enabled: boolean) => {
    cadMode = enabled;
    if (enabled) ensureCadEdges();
    const lines = (cadEdgesGroup.userData.lines as THREE.LineSegments[]) || [];
    lines.forEach((l) => { l.visible = enabled; });
    cadGrid.visible = enabled;
    scene.background = enabled ? new THREE.Color('#0c1724') : tex.backdrop;
    contactShadow.visible = !enabled && !directorActive;
  };

  // --- BOM Part Spec Map for Click-to-Inspect SolidWorks Readout ---
  const PART_SPECS: { group: THREE.Object3D; ar: string; en: string; mat: string; spec: string }[] = [
    { group: crystalGroup, ar: 'زجاج الياقوت الأمامي', en: 'Sapphire Crystal', mat: 'Corundum Al₂O₃ · IOR 1.77', spec: '30.9 × 35.7 × 0.97 mm · AR Coating' },
    { group: crystalGasketGroup, ar: 'حشوة إحكام الزجاج', en: 'Crystal O-Ring Gasket', mat: 'Viton FKM Elastomer', spec: '0.24 mm Seal · IP68 Compression' },
    { group: bezelScrewsGroup, ar: 'مسامير الإطار الحلزونية', en: 'Bezel Helical Screws', mat: '316L Stainless · ISO 3-Lobe', spec: '4× M1.4×0.30 ISO 60° Helical' },
    { group: bezelGroup, ar: 'الإطار العلوي (البيزل)', en: 'Tonneau Bezel', mat: 'Grade 5 DLC Titanium', spec: '41.2 × 45.6 mm · 4× Ø1.64 Through-Holes' },
    { group: bezelGasketGroup, ar: 'حشوة الإطار الملونة', en: 'Bezel Compression Gasket', mat: 'Anodized Alloy Seal', spec: '0.45 mm Step · Flush Seam' },
    { group: wingLeftGroup, ar: 'الجناح الجانبي الأيسر', en: 'Left Intake Wing', mat: 'CNC Anodized Titanium', spec: '3 Flutes · 2× M0.9×0.22 RH Helical' },
    { group: wingRightTopGroup, ar: 'الجناح العلوي الأيمن', en: 'Right Upper Wing', mat: 'CNC Anodized Titanium', spec: '12.2 mm · 2× M0.9×0.22 RH Helical' },
    { group: wingRightBotGroup, ar: 'الجناح السفلي الأيمن', en: 'Right Lower Wing', mat: 'CNC Anodized Titanium', spec: '12.2 mm · 2× M0.9×0.22 RH Helical' },
    { group: crownGuardGroup, ar: 'واقي التاج الجانبي', en: 'Crown Guard Saddle', mat: 'Grade 5 DLC Titanium', spec: '7.6 × 4.6 mm · Center Bridge' },
    { group: crownGroup, ar: 'التاج ومحور التعبئة', en: 'Crown & Winding Stem', mat: 'Titanium + Hardened Steel', spec: 'STEM_Z = -1.10 mm · 11.45 mm Stem' },
    { group: handSecGroup, ar: 'عقرب الثواني', en: 'Seconds Hand', mat: 'Rhodium-Plated Steel', spec: 'Coaxial Staff Ø0.68 mm · +4.22 mm' },
    { group: handMinGroup, ar: 'عقرب الدقائق', en: 'Minutes Hand', mat: 'Gunmetal + Super-LumiNova', spec: 'Cannon Pinion Ø1.52 mm · +3.72 mm' },
    { group: handHourGroup, ar: 'عقرب الساعات', en: 'Hours Hand', mat: 'Gunmetal + Super-LumiNova', spec: 'Hour Pipe Ø2.20 mm · +3.22 mm' },
    { group: flangeGroup, ar: 'حلقة المؤشرات (TUNISIA MADE)', en: 'Chapter Flange Ring', mat: 'Brushed DLC Titanium', spec: '12 Indices · Laser Engraved' },
    { group: dialGroup, ar: 'الميناء المفرغ وجسر V12', en: 'Skeleton Dial & V12 Spine', mat: 'CNC Honeycomb + Alloy', spec: '2× M0.6×0.20 Helical + Hour Drum' },
    { group: tourbModuleGroup, ar: 'التوربيون الطائر', en: '6H Flying Tourbillon', mat: 'Ti Cage · Ruby · Glucydur', spec: '4.00 Hz · 1-Min Rotation · 15T Escape' },
    { group: frontBridgeGroup, ar: 'جسر الحركة الأمامي', en: 'Front Gear Train Bridge', mat: 'Ruthenium Gunmetal', spec: 'CNC Bosses · 4× M0.6 Blued Helical' },
    { group: frontGearsGroup, ar: 'مجموعة تروس المسار الأمامي', en: 'Going Train Gear Set', mat: 'Brass / Copper / Steel', spec: 'm = 0.24 mm · 26T/22T/18T/18T/32T' },
    { group: movementMainGroup, ar: 'الصفيحة الرئيسية والأعمدة', en: 'Mainplate & Pillars', mat: 'Geneva-Striped Brass', spec: '4× Tapped Pillars · Open Apertures' },
    { group: spacerRingGroup, ar: 'حلقة تثبيت الحركة', en: 'Movement Holder Ring', mat: 'Machined Gunmetal', spec: '2× Casing Clamps + Tapped Bores' },
    { group: rearGearsGroup, ar: 'برميل النابض وتروس التعبئة', en: 'Barrel & Winding Train', mat: 'Hardened Steel / Brass', spec: 'm = 0.30 mm · 14T/34T/20T/16T' },
    { group: rearBridgeGroup, ar: 'جسر الحركة الخلفي (Y)', en: 'Rear Y-Bridge', mat: 'Ruthenium Gunmetal', spec: 'Lower Jewel · 4× M0.6 Blued Helical' },
    { group: rotorGroup, ar: 'الدوّار الأوتوماتيكي', en: 'Automatic Rotor', mat: 'Anodized Tungsten-Alloy', spec: 'Ball-Bearing Hub · Gravity Coupled' },
    { group: rearGasketGroup, ar: 'حشوة إحكام الخلفية', en: 'Caseback O-Ring Gasket', mat: 'Viton FKM Elastomer', spec: '0.24 mm Waterproof Rear Seal' },
    { group: casebackScrewsGroup, ar: 'مسامير الغطاء الخلفي الحلزونية', en: 'Caseback Helical Screws', mat: '316L Stainless · ISO 3-Lobe', spec: '4× M1.2×0.25 ISO 60° Helical' },
    { group: casebackGroup, ar: 'الغطاء الخلفي الشفاف', en: 'Exhibition Caseback', mat: 'DLC Titanium + Sapphire', spec: '4× Ø1.52 Through-Holes · TUNISIA MADE' },
    { group: springBarTopGroup, ar: 'قضيب تثبيت السوار العلوي', en: 'Top Thru-Bar Spring Pin', mat: '316L Stainless Steel', spec: 'Ø1.70 × 32.2 mm · Hex End Screws' },
    { group: springBarBotGroup, ar: 'قضيب تثبيت السوار السفلي', en: 'Bottom Thru-Bar Spring Pin', mat: '316L Stainless Steel', spec: 'Ø1.70 × 32.2 mm · Hex End Screws' },
    { group: strapTopGroup, ar: 'السوار العلوي (12) وحلقات التثبيت', en: 'Upper Strap (12H) & Keepers', mat: 'FKM Fluoroelastomer', spec: '24.6→20.0 mm · 2× Hollow Sleeves' },
    { group: strapBotGroup, ar: 'السوار السفلي المثقّب (6)', en: 'Lower Holed Strap (6H)', mat: 'FKM Fluoroelastomer', spec: '24.6→18.8 mm · 7× Sizing Holes' },
    { group: buckleGroup, ar: 'الإبزيم المفصلي (NIAPOLOR)', en: 'Tang Buckle Assembly', mat: 'Brushed DLC Titanium', spec: 'Hinge Crossbar + End Caps + Tongue' },
    { group: caseGroup, ar: 'الهيكل الأوسط وقرون العروات', en: 'Mid-Case & Twin Lugs', mat: 'Grade 5 DLC Titanium', spec: '42.4×47.2 mm · 4× + 6× + 4× Bores' },
  ];

  // Minimal floating bottom-left CAD inspection badge (hidden until a part is clicked!)
  const specCard = document.createElement('div');
  specCard.style.cssText = 'position:absolute;left:14px;bottom:112px;z-index:25;max-width:290px;padding:10px 12px;border-radius:10px;background:rgba(10,18,28,0.95);border:1px solid rgba(56,189,248,0.45);color:#e6f1fb;font-size:11px;line-height:1.45;display:none;box-shadow:0 8px 24px rgba(0,0,0,0.45);';
  const specHead = document.createElement('div');
  specHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;';
  const specTitle = document.createElement('strong');
  specTitle.style.cssText = 'color:#67e8f9;font-size:12px;';
  const specClose = document.createElement('button');
  specClose.type = 'button';
  specClose.textContent = '×';
  specClose.style.cssText = 'cursor:pointer;background:transparent;border:none;color:#9ab0c7;font-size:15px;line-height:1;padding:0 2px;';
  specClose.onclick = () => { specCard.style.display = 'none'; };
  specHead.append(specTitle, specClose);
  const specMat = document.createElement('div');
  specMat.style.color = '#b8cadb';
  const specDim = document.createElement('div');
  specDim.style.cssText = 'color:#86efac;font-family:"JetBrains Mono",monospace;font-size:10px;margin-top:3px;';
  specCard.append(specHead, specMat, specDim);
  container.appendChild(specCard);

  const raycaster = new THREE.Raycaster();
  const ptr = new THREE.Vector2();
  let downX = 0, downY = 0;
  const onPtrDown = (e: PointerEvent) => { downX = e.clientX; downY = e.clientY; };
  const onPtrUp = (e: PointerEvent) => {
    if (directorActive || Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ptr, camera);
    const hits = raycaster.intersectObject(watchRoot, true);
    if (!hits.length) { specCard.style.display = 'none'; return; }
    let cur: THREE.Object3D | null = hits[0].object;
    while (cur && cur !== watchRoot) {
      const found = PART_SPECS.find((p) => p.group === cur);
      if (found) {
        specCard.dir = lang === 'ar' ? 'rtl' : 'ltr';
        specTitle.textContent = lang === 'ar' ? found.ar : found.en;
        specMat.textContent = found.mat;
        specDim.textContent = found.spec;
        specCard.style.display = 'block';
        return;
      }
      cur = cur.parent;
    }
    specCard.style.display = 'none';
  };
  renderer.domElement.addEventListener('pointerdown', onPtrDown);
  renderer.domElement.addEventListener('pointerup', onPtrUp);

  const sectionBtn = document.createElement('button');
  sectionBtn.type = 'button';
  sectionBtn.className = 'am03-btn';
  const sectionSlider = document.createElement('input');
  sectionSlider.type = 'range';
  sectionSlider.min = '-100';
  sectionSlider.max = '100';
  sectionSlider.step = '1';
  sectionSlider.value = '0';
  sectionSlider.style.cssText = 'width:76px;accent-color:#38bdf8;cursor:pointer;display:none;';
  sectionSlider.oninput = () => {
    cutPos = Number(sectionSlider.value) / 100;
    applySectionPlane();
  };
  sectionBtn.onclick = () => {
    const order: CutAxis[] = ['off', 'x', 'y', 'z'];
    cutAxis = order[(order.indexOf(cutAxis) + 1) % order.length];
    sectionSlider.style.display = cutAxis === 'off' ? 'none' : 'inline-block';
    applySectionPlane();
    syncLabels();
  };

  const cadBtn = document.createElement('button');
  cadBtn.type = 'button';
  cadBtn.className = 'am03-btn';
  cadBtn.onclick = () => {
    applyCadMode(!cadMode);
    syncLabels();
  };

  bar2.append(sectionBtn, sectionSlider, cadBtn);
  dockWrap.append(dockToggle, bar1, bar2);

  const syncLabels = () => {
    const t = UI_COPY[lang];
    subEl.textContent = t.subtitle;
    rotBtn.textContent = t.autoRotate;
    rotBtn.style.borderColor = autoRotate ? EDITIONS[currentEdition].swatch : 'rgba(255,255,255,0.16)';
    langBtn.textContent = t.langToggle;
    cinemaBtn.textContent = lang === 'ar' ? '🎬 فيديو إعلاني' : '🎬 Cinema Ad';
    explodeBtn.textContent = exploded ? t.reassemble : t.explode;
    pauseBtn.textContent = isPlaying ? t.pause : t.play;
    windBtn.textContent = lang === 'ar' ? 'تعبئة التاج' : 'Wind Crown';
    shakeBtn.textContent = lang === 'ar' ? 'هز الدوّار' : 'Shake Rotor';
    drainBtn.textContent = lang === 'ar' ? 'تفريغ' : 'Drain';
    const cutLabel = cutAxis === 'off'
      ? (lang === 'ar' ? 'مقطع: لا' : 'Section: Off')
      : (lang === 'ar' ? `مقطع ${cutAxis.toUpperCase()}` : `Cut ${cutAxis.toUpperCase()}`);
    sectionBtn.textContent = cutLabel;
    sectionBtn.style.borderColor = cutAxis !== 'off' ? '#38bdf8' : 'rgba(255,255,255,0.16)';
    sectionBtn.style.color = cutAxis !== 'off' ? '#7dd3fc' : '#cfd6e0';
    cadBtn.textContent = lang === 'ar' ? 'خطوط CAD' : 'CAD Edges';
    cadBtn.style.borderColor = cadMode ? '#38bdf8' : 'rgba(255,255,255,0.16)';
    cadBtn.style.color = cadMode ? '#7dd3fc' : '#cfd6e0';
    editionButtons.forEach(({ id, btn }) => {
      const span = btn.querySelectorAll('span')[1];
      if (span) span.textContent = EDITIONS[id].label[lang];
    });
    presetBtns.forEach(({ p, b }) => {
      b.textContent = p.label[lang];
      const active = activePreset === p.id;
      b.style.borderColor = active ? EDITIONS[currentEdition].swatch : 'rgba(255,255,255,0.16)';
      b.style.color = active ? '#ffffff' : '#cfd6e0';
    });
  };

  rotBtn.onclick = () => {
    autoRotate = !autoRotate;
    controls.autoRotate = !isSoftwareGl && autoRotate;
    controls.autoRotateSpeed = 1.4;
    syncLabels();
  };
  langBtn.onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; syncLabels(); };
  explodeBtn.onclick = () => {
    exploded = !exploded;
    explodeTarget = exploded ? 1 : 0;
    explodeSlider.value = String(exploded ? 100 : 0);
    gotoPreset(exploded ? 'exploded' : 'hero');
  };
  pauseBtn.onclick = () => {
    isPlaying = !isPlaying;
    caliber.setPaused(!isPlaying);
    syncLabels();
  };
  windBtn.onclick = () => { caliber.windCrown(1.4); };
  shakeBtn.onclick = () => { caliber.shakeRotor(1.3); };
  drainBtn.onclick = () => { caliber.drainReserve(); };

  applyEdition('emerald');
  syncLabels();

  // --- Physically Sequenced Staged Watchmaking Disassembly ---
  // Smoothstage helper: eases [a..b] cleanly into [0..1] so screws unscrew BEFORE plates lift, etc.
  const stage = (p: number, a: number, b: number) => {
    const t = THREE.MathUtils.clamp((p - a) / Math.max(0.001, b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const applyExplode = (p: number) => {
    // STAGE 1: External Fasteners unscrew axially/laterally BEFORE covers move!
    const sBezelScr = stage(p, 0.0, 0.28);
    const sBackScr = stage(p, 0.0, 0.28);
    const sCrown = stage(p, 0.02, 0.36);
    const sWings = stage(p, 0.20, 0.48);
    // Authentic strap opening/closing sequence:
    // Disassemble: 1) unpin tang -> 2) unthread tail from keepers & buckle -> 3) open both straps -> 4) slide spring bars -> 5) detach straps & buckle
    // Reassemble:  1) dock straps -> 2) lock spring bars -> 3) close straps -> 4) thread 6H tail through buckle & keepers -> 5) drop tang pin into hole
    const sUnpin = stage(p, 0.00, 0.08);
    const sUnthread = stage(p, 0.04, 0.22);
    const sStrapOpen = stage(p, 0.17, 0.34);
    const sSpringBars = stage(p, 0.26, 0.44);
    const sStraps = stage(p, 0.34, 0.62);

    // STAGE 2: Case Seals & Exterior Covers (after screws & crown have cleared!)
    const sCrystal = stage(p, 0.18, 0.48);
    const sCrystalGasket = stage(p, 0.22, 0.52);
    const sBezel = stage(p, 0.28, 0.58);
    const sBezelGasket = stage(p, 0.32, 0.62);
    const sCaseback = stage(p, 0.22, 0.54);
    const sRearGasket = stage(p, 0.28, 0.60);

    // STAGE 3: Hands (strictly in coaxial order BEFORE flange/dial!)
    const sHandSec = stage(p, 0.40, 0.68);
    const sHandMin = stage(p, 0.44, 0.72);
    const sHandHour = stage(p, 0.48, 0.76);
    const sFlange = stage(p, 0.54, 0.84);
    const sDial = stage(p, 0.58, 0.88);

    // STAGE 4: Full Internal Caliber Teardown (both front & rear along legal Z insertion axes)
    const sTourb = stage(p, 0.62, 0.94);
    const sFrontBridge = stage(p, 0.66, 0.94);
    const sFrontGears = stage(p, 0.70, 0.98);
    const sMain = stage(p, 0.76, 1.0);
    const sRotor = stage(p, 0.38, 0.74);
    const sRearBridge = stage(p, 0.50, 0.86);
    const sRearGears = stage(p, 0.62, 0.96);
    const sSpacer = stage(p, 0.74, 1.0);

    // Apply front stack (+Z insertion path — monotonically ordered, zero passing through solids!)
    bezelScrewsGroup.position.z = 58 * MM * sBezelScr;
    // Right-hand ISO unscrewing rotation: CCW (+Z) while exiting, CW while tightening!
    for (const sc of bezelScrewMeshes) sc.rotation.z = sBezelScr * Math.PI * 8;
    crystalGroup.position.z = 50 * MM * sCrystal;
    crystalGasketGroup.position.z = 44 * MM * sCrystalGasket;
    bezelGroup.position.z = 38 * MM * sBezel;
    bezelGasketGroup.position.z = 33 * MM * sBezelGasket;
    handSecGroup.position.z = 29 * MM * sHandSec;
    handMinGroup.position.z = 25 * MM * sHandMin;
    handHourGroup.position.z = 21 * MM * sHandHour;
    flangeGroup.position.z = 17.5 * MM * sFlange;
    dialGroup.position.z = 14.0 * MM * sDial;
    tourbModuleGroup.position.z = 11.5 * MM * sTourb;
    frontBridgeGroup.position.z = 9.0 * MM * sFrontBridge;
    frontGearsGroup.position.z = 5.8 * MM * sFrontGears;
    movementMainGroup.position.z = 1.6 * MM * sMain;

    // Case stays rigidly anchored at world origin as reference chassis
    caseGroup.position.set(0, 0, 0);

    // Apply rear stack (-Z insertion path — monotonically ordered!)
    spacerRingGroup.position.z = -5.5 * MM * sSpacer;
    rearGearsGroup.position.z = -12.5 * MM * sRearGears;
    rearBridgeGroup.position.z = -19.5 * MM * sRearBridge;
    rotorGroup.position.z = -26.5 * MM * sRotor;
    rearGasketGroup.position.z = -33.5 * MM * sRearGasket;
    casebackGroup.position.z = -39.5 * MM * sCaseback;
    casebackScrewsGroup.position.z = -46.5 * MM * sBackScr;
    for (const sc of casebackScrewMeshes) sc.rotation.z = sBackScr * Math.PI * 8;

    // Lateral wing & crown guard disassembly (±X perpendicular to flanks)
    wingLeftGroup.position.x = -12.0 * MM * sWings;
    wingRightTopGroup.position.x = 12.0 * MM * sWings;
    wingRightBotGroup.position.x = 12.0 * MM * sWings;
    crownGuardGroup.position.x = 9.5 * MM * sWings;
    for (const b of wingBoltMeshes) b.rotation.z = sWings * Math.PI * 6;
    for (const s of lugEndScrewMeshes) s.rotation.z = sSpringBars * Math.PI * 6;

    // Winding crown & full steel stem pull straight out along exact +X bore axis!
    crownGroup.position.x = 22.9 * MM + 19.5 * MM * sCrown;

    // Run live physical unpin / unthread / open deformation on both strap halves
    updateLiveStraps(sUnpin, sUnthread, sStrapOpen);

    // Spring bars slide cleanly past outer lug horn walls (±16.0 mm) AFTER straps unbuckle & open!
    springBarTopGroup.position.x = 36.0 * MM * sSpringBars;
    springBarBotGroup.position.x = -36.0 * MM * sSpringBars;
    // Detached open straps translate cleanly apart along ±Y / -Z
    strapTopGroup.position.set(0, 18.0 * MM * sStraps, 0);
    strapBotGroup.position.set(0, -18.0 * MM * sStraps, -6.0 * MM * sStraps);
    // Buckle rides faithfully on live 12H hinge barrel until sStraps pulls it off along live tangent!
    tmpStrapBasis.makeBasis(tmpStrapXPos, liveBkEndTan, liveBkEndNormal);
    buckleGroup.quaternion.setFromRotationMatrix(tmpStrapBasis);
    buckleGroup.position.set(
      liveBkEndPos.x,
      liveBkEndPos.y + 18.0 * MM * sStraps + liveBkEndTan.y * 10.0 * MM * sStraps,
      liveBkEndPos.z + liveBkEndTan.z * 10.0 * MM * sStraps
    );
  };

  const onResize = () => {
    const w = Math.max(1, viewport.clientWidth || window.innerWidth);
    const h = Math.max(1, viewport.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  // --- Real Coupled Horological Physics Simulation Kernel ---
  const caliber = new MechanicalCaliber(true);
  let disposed = false;
  let directorActive = false;
  let frameId = 0;
  let lastNow = performance.now();
  let lastClock = 0;
  const projVec = new THREE.Vector3();
  const DIR_SCALE = 2.45;

  const syncCaliberToMeshes = (snap: ReturnType<MechanicalCaliber['step']>) => {
    secondPivot.rotation.z = snap.secondsAngle;
    minutePivot.rotation.z = snap.minuteAngle;
    hourPivot.rotation.z = snap.hourAngle;

    // Real 1-minute flying tourbillon carriage IS the fourth wheel (steps 8 times/sec!)
    tourbillonPivot.rotation.z = snap.secondsAngle;
    balancePivot.rotation.z = snap.balanceAngle;
    escapeWheelPivot.rotation.z = snap.escapeWheelAngle;
    palletForkPivot.rotation.z = snap.palletAngle;

    // Rigidly meshed going-train gear ratios WITH EXACT TOOTH-VALLEY PHASE ALIGNMENT!
    const zC = snap.secondsAngle * (16 / gCZ);
    const zL = meshPhase(gCZ, zC, gLZ, phiCL);
    const zR = meshPhase(gCZ, zC, gRZ, phiCR);
    const z3 = meshPhase(gCZ, zC, g3Z, phiC3);
    const zT = meshPhase(g3Z, z3, gTZ, phi3T);
    gCenter.rotation.z = zC;
    gLeft.rotation.z = zL;
    gRight.rotation.z = zR;
    gThird.rotation.z = z3;
    gTourbDrive.rotation.z = zT;

    // Rear automatic & keyless winding train WITH EXACT TOOTH-VALLEY PHASE ALIGNMENT!
    const zPin = snap.rotorAngle;
    const zBar = meshPhase(rPinZ, zPin, rBarZ, phiPB);
    const zCrn = meshPhase(rBarZ, zBar, rCrnZ, phiBC);
    const zCl = meshPhase(rCrnZ, zCrn, rClZ, phiCCl);
    gRotorPinion.rotation.z = zPin;
    gBarrelGroup.rotation.z = zBar;
    gRearCrown.rotation.z = zCrn;
    gRearClutch.rotation.z = zCl;

    // Gravity-driven rotor & manual winding crown
    rotorPivot.rotation.z = snap.rotorAngle;
    crownGroup.rotation.x = snap.crownAngle;
  };

  const afterDraw = (cb: () => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush?.();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter?.(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync?.(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  };

  const tick = () => {
    if (disposed) return;
    if (directorActive) {
      if (!isSoftwareGl) frameId = requestAnimationFrame(tick);
      else frameId = window.setTimeout(tick, 120);
      return;
    }
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    // Couple camera/watch tilt angle into the automatic gravity-pendulum rotor!
    caliber.setGravityTilt(Math.atan2(camera.position.x, Math.max(0.5, Math.abs(camera.position.z))));

    // Step real differential equations & discrete Swiss-lever escapement
    const snap = caliber.step(dt, simSpeed);
    syncCaliberToMeshes(snap);

    // Display true mechanical readout derived from hands/physics (no wall clock override!)
    if (now - lastClock > 120) {
      lastClock = now;
      const totalSec = (((-snap.hourAngle) / (Math.PI * 2)) * 43200) % 43200;
      const hh = Math.floor(totalSec / 3600) % 12 || 12;
      const mm = Math.floor((totalSec % 3600) / 60);
      const ss = Math.floor(totalSec % 60);
      clockEl.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
      tex.updateSpineHour(hh);
      const pr = Math.round(snap.powerReserve * 100);
      const amp = Math.round(snap.amplitudeDeg);
      const hz = snap.beatHz.toFixed(1);
      mechReadout.textContent = `PR ${pr}% · ${amp}° · ${hz}Hz`;
      mechReadout.style.color = pr < 12 ? '#ff6a4a' : EDITIONS[currentEdition].swatch;
    }

    explodeProgress = THREE.MathUtils.damp(explodeProgress, explodeTarget, 6, dt);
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

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);
  };

  // --- Promotional Video Director Adapter (matches CinematicEngineAdapter) ---
  const directorAdapter: CinematicEngineAdapter = {
    getCanvas: () => renderer.domElement,
    enterDirectorMode: () => {
      directorActive = true;
      controls.enabled = false;
      camTransition = false;
      hudTop.style.visibility = 'hidden';
      dockWrap.style.visibility = 'hidden';
      specCard.style.display = 'none';
      contactShadow.visible = false;
      sectionGuide.visible = false;
      cadGrid.visible = false;
      if (cutAxis !== 'off') {
        allWatchMats.forEach((m) => { m.clippingPlanes = null; m.needsUpdate = true; });
      }
      if (cadMode) {
        const lines = (cadEdgesGroup.userData.lines as THREE.LineSegments[]) || [];
        lines.forEach((l) => { l.visible = false; });
        scene.background = tex.backdrop;
      }
    },
    exitDirectorMode: () => {
      directorActive = false;
      controls.enabled = true;
      hudTop.style.visibility = 'visible';
      dockWrap.style.visibility = 'visible';
      contactShadow.visible = !cadMode;
      if (cutAxis !== 'off') applySectionPlane();
      if (cadMode) applyCadMode(true);
      watchRoot.rotation.set(0, 0, 0);
      renderer.toneMappingExposure = 1.08;
      explodeProgress = explodeTarget;
      applyExplode(explodeProgress);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      onResize();
      gotoPreset(exploded ? 'exploded' : 'hero');
      lastNow = performance.now();
    },
    setExportViewport: (width: number, height: number) => {
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
    },
    setExportRenderMode: (enabled: boolean) => {
      matSapphire.clearcoat = enabled ? 0.45 : 1.0;
      matSapphire.needsUpdate = true;
    },
    resetDirectorSimulation: () => {
      caliber.windCrown(1.0);
    },
    applyDirectorFrame: (state, dt) => {
      watchRoot.rotation.set(state.watchRotX, state.watchRotY, 0);
      renderer.toneMappingExposure = state.exposure;
      explodeProgress = state.explode;
      applyExplode(state.explode);

      const safeDt = Math.max(0.001, Math.min(0.05, dt));
      caliber.setGravityTilt(Math.sin(state.watchRotY) * 0.85);
      const snap = caliber.step(safeDt, Math.max(0.25, state.gearSpeed * 1.1));
      syncCaliberToMeshes(snap);
      const totalSec = (((-snap.hourAngle) / (Math.PI * 2)) * 43200) % 43200;
      tex.updateSpineHour(Math.floor(totalSec / 3600) % 12 || 12);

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
    getPartScreenAnchor: (key: DirectorAnchorKey, width: number, height: number) => {
      let obj: THREE.Object3D | undefined;
      if (key === 'sapphire') obj = crystal;
      else if (key === 'barrel') obj = gBarrelGroup;
      else if (key === 'center') obj = gCenter;
      else if (key === 'tourbillon') obj = tourbillonPivot;
      else if (key === 'balance') obj = balancePivot;
      else if (key === 'escape') obj = escapeWheelPivot;
      else if (key === 'rotor') obj = rotorPivot;
      else if (key === 'case') obj = midCaseMesh;
      else if (key === 'engravingTop') obj = flangeGroup;
      else if (key === 'engravingBottom') obj = spineMesh;
      else if (key === 'sideSignature') obj = wingLeftGroup;
      else if (key === 'casebackEngraving') obj = cbPlate;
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

  if (isSoftwareGl) tick();
  else frameId = requestAnimationFrame(tick);

  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    window.clearTimeout(frameId);
    window.removeEventListener('resize', onResize);
    renderer.domElement.removeEventListener('pointerdown', onPtrDown);
    renderer.domElement.removeEventListener('pointerup', onPtrUp);
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
    specCard.remove();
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
    shadowTex.dispose();
    tex.dispose();
    envRT?.dispose();
    renderer.dispose();
  };
}
