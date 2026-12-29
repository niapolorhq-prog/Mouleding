import {
  CinematicEngineAdapter,
  ENGINEERING_CALLOUTS,
  getSceneAtTime,
  SubtitleMode,
  TOTAL_AD_DURATION_SEC,
} from '../types/cinematic';

export interface DirectorFrameState {
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  watchRotY: number;
  watchRotX: number;
  explode: number;
  exposure: number;
  gearSpeed: number;
  balanceSpeed: number;
  sceneId: string;
  sceneProgress: number; // 0..1 within current scene
}

// Smooth cubic easing helpers
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Smooth Catmull-Rom 1D/3D spline interpolation for ZERO hard cuts & continuous cinema velocity
function catmull1D(keys: [number, number][], t: number): number {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(0, i - 1)];
  const p1 = keys[i];
  const p2 = keys[i + 1];
  const p3 = keys[Math.min(n - 1, i + 2)];
  const u = clamp01((t - p1[0]) / Math.max(0.0001, p2[0] - p1[0]));
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * u +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3)
  );
}

function catmull3D(keys: [number, [number, number, number]][], t: number): [number, number, number] {
  return [
    catmull1D(keys.map(([k, v]) => [k, v[0]]), t),
    catmull1D(keys.map(([k, v]) => [k, v[1]]), t),
    catmull1D(keys.map(([k, v]) => [k, v[2]]), t),
  ];
}

// Single unbroken continuous 56s cinematic one-take path:
// Refined closed showcase opening -> macro helical screw unscrewing -> full SolidWorks disassembly -> live caliber -> strap-threading reassembly -> signature
const CAM_POS_SPLINE: [number, [number, number, number]][] = [
  [0.0,  [-1.8,  0.55,  9.2]],  // Emerge dramatically from warm darkness in low 3/4 gleam
  [3.8,  [ 3.8,  0.75,  6.8]],  // Sweeping showcase orbit catching bezel chamfers & emerald wings
  [7.6,  [ 6.6,  0.45,  1.2]],  // Sculptural side profile: crown, open twin lugs & closed strap
  [11.0, [-2.4,  0.55,  6.1]],  // Hero front-diagonal dial reveal (live tourbillon & TUNISIA MADE)
  [14.2, [ 4.5,  1.95,  5.2]],  // Macro 3/4 angle watching helical ISO screws spin CCW & unthread!
  [19.2, [ 8.5,  2.30,  4.5]],  // Wide SolidWorks exploded assembly overview
  [25.8, [ 5.2,  0.70,  4.8]],  // Dive softly toward floating exact-module gear train
  [32.2, [ 1.7, -1.00,  4.2]],  // Artistic slow-motion macro on live tourbillon & balance wheel
  [38.6, [ 7.6,  1.40, -4.6]],  // Graceful continuous arc behind watch to rear train
  [44.2, [ 2.1,  0.55, -7.2]],  // Exhibition barrel, rotor, helical rear screws & TUNISIA MADE
  [49.8, [-3.3,  1.00,  5.7]],  // Smooth pull forward as strap threads through buckle & screws tighten CW
  [56.0, [ 0.0,  0.00,  7.6]],  // Dead-on symmetrical final signature hold
];

const CAM_TGT_SPLINE: [number, [number, number, number]][] = [
  [0.0,  [ 0.0,  0.15,  0.0]],
  [3.8,  [ 0.0,  0.02,  0.0]],
  [7.6,  [ 0.0,  0.00, -1.2]],
  [11.0, [ 0.0, -0.04,  0.0]],
  [14.2, [ 0.3,  0.35,  0.6]],
  [19.2, [ 0.0, -0.08,  0.3]],
  [25.8, [ 0.0,  0.02,  0.6]],
  [32.2, [ 0.0, -0.58,  0.55]],
  [38.6, [ 0.0,  0.05, -0.6]],
  [44.2, [ 0.0,  0.10, -1.0]],
  [49.8, [ 0.0,  0.00,  0.0]],
  [56.0, [ 0.0,  0.00,  0.0]],
];

const EXPLODE_SPLINE: [number, number][] = [
  [0.0,  0.00],
  [11.2, 0.00],  // Watch stays 100% assembled during entire showcase opening!
  [14.4, 0.18],  // Tang pin lifts, strap unthreads, helical ISO screws spin CCW out!
  [19.2, 1.00],  // Full SolidWorks exploded teardown
  [40.6, 1.00],  // Hold fully open across ENTIRE mechanical heart & rear exploration
  [48.6, 0.14],  // Smooth precision reassembly (straps dock & close)
  [51.4, 0.00],  // 6H tail threads through buckle & keepers; helical screws tighten CW!
  [56.0, 0.00],
];

const EXPOSURE_SPLINE: [number, number][] = [
  [0.0,  0.14],
  [2.8,  1.08],
  [11.2, 1.12],
  [19.0, 1.15],
  [32.2, 1.16],
  [44.2, 1.20],
  [52.5, 1.04],
  [56.0, 0.88],
];

const GEAR_SPEED_SPLINE: [number, number][] = [
  [0.0,  0.80],
  [11.0, 1.00],
  [19.5, 0.50],  // Slow down during exploded study so meshing teeth read clearly
  [32.2, 0.42],  // Hypnotic slow-motion escapement & balance oscillation
  [43.0, 0.65],
  [51.0, 1.12],
  [56.0, 0.85],
];

const BALANCE_SPEED_SPLINE: [number, number][] = [
  [0.0,  1.00],
  [17.5, 1.00],
  [20.5, 0.68],
  [39.5, 0.68],
  [42.5, 1.00],
  [56.0, 1.00],
];

/**
 * Continuous zero-cut C2-smooth single-take cinematographer for the 56-second
 * NIAPOLOR AM-03 — Mechanical Disassembly & Horology Study film.
 */
export function evaluateCinematicFrame(rawTimeSec: number): DirectorFrameState {
  const t = Math.max(0, Math.min(TOTAL_AD_DURATION_SEC, rawTimeSec));
  const scene = getSceneAtTime(t);
  const sceneProgress = clamp01((t - scene.startSec) / Math.max(0.001, scene.endSec - scene.startSec));

  // Subtle living breathing tilt on watch chassis (zero abrupt rotation snaps!)
  const watchRotY = Math.sin((t / TOTAL_AD_DURATION_SEC) * Math.PI * 2) * 0.12;
  const watchRotX = Math.sin((t / TOTAL_AD_DURATION_SEC) * Math.PI * 4) * 0.04;

  return {
    sceneId: scene.id,
    sceneProgress,
    cameraPos: catmull3D(CAM_POS_SPLINE, t),
    cameraTarget: catmull3D(CAM_TGT_SPLINE, t),
    watchRotY,
    watchRotX,
    explode: clamp01(catmull1D(EXPLODE_SPLINE, t)),
    exposure: Math.max(0.05, catmull1D(EXPOSURE_SPLINE, t)),
    gearSpeed: Math.max(0.25, catmull1D(GEAR_SPEED_SPLINE, t)),
    balanceSpeed: Math.max(0.5, catmull1D(BALANCE_SPEED_SPLINE, t)),
  };
}

function fadeEnvelope(p: number, fadeIn = 0.15, fadeOut = 0.18): number {
  const a = clamp01(p / fadeIn);
  const b = clamp01((1 - p) / fadeOut);
  return Math.min(a, b);
}

/**
 * Draws centered text with explicit character tracking so letter-spacing works
 * consistently across live Canvas2D previews and offline MP4/WebM export engines.
 */
function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  trackingPx: number
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((sum, w) => sum + w, 0) + trackingPx * (chars.length - 1);
  let x = cx - totalW * 0.5;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], x, cy);
    x += widths[i] + trackingPx;
  }
}

/**
 * Renders a complete cinema-grade composited frame (real 3D WebGL frame + vignettes +
 * Scene 01/04/09/10 luxury typography + Scene 07 live 3D-projected engineering leader lines +
 * Arabic/English subtitles) onto any 2D Canvas (live preview OR 1080p/4K MP4 export!).
 */
export function drawCompositedFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  engine: CinematicEngineAdapter,
  timeSec: number,
  subtitleMode: SubtitleMode
): void {
  const state = evaluateCinematicFrame(timeSec);
  const scene = getSceneAtTime(timeSec);
  const isPortrait = h > w;
  const scale = Math.min(w, h) / 1080;

  // 1. Background warm-obsidian clear + draw live WebGL watch canvas centered
  ctx.fillStyle = '#09080a';
  ctx.fillRect(0, 0, w, h);

  const glCanvas = engine.getCanvas();
  const srcW = glCanvas.width || w;
  const srcH = glCanvas.height || h;
  const srcAspect = srcW / srcH;
  const dstAspect = w / h;

  let drawW = w;
  let drawH = h;
  let drawX = 0;
  let drawY = 0;
  if (srcAspect > dstAspect) {
    drawH = h;
    drawW = h * srcAspect;
    drawX = (w - drawW) * 0.5;
  } else {
    drawW = w;
    drawH = w / srcAspect;
    drawY = (h - drawH) * 0.5;
  }
  ctx.drawImage(glCanvas, drawX, drawY, drawW, drawH);

  // 2. Subtle cinema edge vignette for deep studio drama
  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    Math.min(w, h) * 0.34,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(9,8,10,0.6)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Subtle gold hairline cinema letterbox frame
  ctx.strokeStyle = 'rgba(220, 184, 126, 0.16)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  const pad = 28 * scale;
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Small unobtrusive scene index kicker top-start (except intro & signature)
  if (state.sceneId !== 'signature' && state.sceneId !== 'intro') {
    const kAlpha = fadeEnvelope(state.sceneProgress, 0.12, 0.12) * 0.88;
    ctx.save();
    ctx.globalAlpha = kAlpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#dcb87e';
    ctx.font = `600 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillText(`SCENE ${scene.index}`, pad + 26 * scale, pad + 22 * scale);

    ctx.fillStyle = 'rgba(241, 243, 246, 0.88)';
    ctx.font = `500 ${Math.round(22 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(scene.title.en, pad + 26 * scale, pad + 50 * scale);
    ctx.restore();
  }

  // 3. SCENE 01 — Opening Brand Title Card (clean top backdrop so title never clashes with bezel)
  if (state.sceneId === 'intro') {
    const alpha = fadeEnvelope(state.sceneProgress, 0.22, 0.22);
    ctx.save();
    ctx.globalAlpha = alpha;
    const titleGrad = ctx.createLinearGradient(0, 0, 0, h * 0.34);
    titleGrad.addColorStop(0, 'rgba(5, 7, 11, 0.88)');
    titleGrad.addColorStop(0.65, 'rgba(5, 7, 11, 0.46)');
    titleGrad.addColorStop(1, 'rgba(5, 7, 11, 0)');
    ctx.fillStyle = titleGrad;
    ctx.fillRect(0, 0, w, h * 0.34);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleY = isPortrait ? h * 0.14 : h * 0.13;
    ctx.fillStyle = '#f5f7fa';
    ctx.font = `600 ${Math.round((isPortrait ? 58 : 76) * scale)}px "Cinzel", Georgia, serif`;
    ctx.fillText('NIAPOLOR', w * 0.5, titleY);

    ctx.fillStyle = '#dcb87e';
    ctx.font = `500 ${Math.round(20 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('AM-03  ·  TUNISIA MADE  ·  MECHANICAL ANATOMY', w * 0.5, titleY + 52 * scale);

    // Thin animated gold rule
    const lineW = (isPortrait ? 200 : 280) * scale * easeOutCubic(state.sceneProgress * 1.4);
    ctx.strokeStyle = 'rgba(220, 184, 126, 0.65)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - lineW * 0.5, titleY + 84 * scale);
    ctx.lineTo(w * 0.5 + lineW * 0.5, titleY + 84 * scale);
    ctx.stroke();
    ctx.restore();
  }

  // 4. SCENE 04 — Subtle engraving beat indicator for dial & flank close-ups
  if (state.sceneId === 'engravings') {
    const p = state.sceneProgress;
    const tag =
      p < 0.36
        ? 'ENGRAVED DIAL · NIAPOLOR'
        : p < 0.68
          ? 'ENGRAVED DIAL · DESIGNED BY ABDELKADER BAHRI'
          : 'LEFT CASE FLANK · ABDELKADER BAHRI';
    const localAlpha =
      p < 0.36
        ? fadeEnvelope(p / 0.36, 0.18, 0.18)
        : p < 0.68
          ? fadeEnvelope((p - 0.36) / 0.32, 0.18, 0.18)
          : fadeEnvelope((p - 0.68) / 0.32, 0.18, 0.18);

    ctx.save();
    ctx.globalAlpha = localAlpha * 0.9;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = h * 0.13;
    const fSize = Math.round(17 * scale);
    ctx.font = `500 ${fSize}px "JetBrains Mono", monospace`;
    const mW = ctx.measureText(tag).width + 38 * scale;
    ctx.fillStyle = 'rgba(6, 9, 14, 0.72)';
    ctx.fillRect(w * 0.5 - mW * 0.5, y - 18 * scale, mW, 36 * scale);
    ctx.fillStyle = '#dcb87e';
    ctx.fillText(tag, w * 0.5, y);
    ctx.restore();
  }

  // 5. SCENE 07 — Live 3D-Projected Engineering Leader Lines & Labels
  if (state.sceneId === 'explanation') {
    const masterAlpha = fadeEnvelope(state.sceneProgress, 0.12, 0.12);
    const labelLang = subtitleMode === 'ar' ? 'ar' : 'en';

    // Subtle kinematic dashed line linking barrel -> center -> tourbillon
    const pBarrel = engine.getPartScreenAnchor('barrel', w, h);
    const pCenter = engine.getPartScreenAnchor('center', w, h);
    const pTourb = engine.getPartScreenAnchor('tourbillon', w, h);
    if (pBarrel && pCenter && pTourb) {
      ctx.save();
      ctx.globalAlpha = masterAlpha * 0.55;
      ctx.strokeStyle = '#5298ff';
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.setLineDash([8 * scale, 6 * scale]);
      ctx.beginPath();
      ctx.moveTo(pBarrel.x, pBarrel.y);
      ctx.lineTo(pCenter.x, pCenter.y);
      ctx.lineTo(pTourb.x, pTourb.y);
      ctx.stroke();
      ctx.restore();
    }

    ENGINEERING_CALLOUTS.forEach((callout, idx) => {
      const revealStart = idx * 0.08;
      const itemAlpha = masterAlpha * easeOutCubic((state.sceneProgress - revealStart) / 0.18);
      if (itemAlpha <= 0.02) return;

      const anchor = engine.getPartScreenAnchor(callout.anchorKey, w, h);
      if (!anchor) return;

      const marginX = (isPortrait ? 52 : 96) * scale;
      const targetX =
        callout.side === 'left'
          ? marginX + (isPortrait ? 190 : 285) * scale
          : w - marginX - (isPortrait ? 190 : 285) * scale;
      const targetY = h * callout.slotY;
      const textX = callout.side === 'left' ? marginX : w - marginX;

      ctx.save();
      ctx.globalAlpha = itemAlpha;

      // Anchor dot
      ctx.fillStyle = '#dcb87e';
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 4.5 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Subtle glowing halo
      ctx.strokeStyle = 'rgba(220, 184, 126, 0.5)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 9 * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Leader polyline
      ctx.strokeStyle = 'rgba(220, 184, 126, 0.72)';
      ctx.lineWidth = Math.max(1, 1.6 * scale);
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(targetX, targetY);
      ctx.lineTo(textX, targetY);
      ctx.stroke();

      // Callout typography with crisp dark backing plate for guaranteed legibility
      const maxLabelW = (isPortrait ? 300 : 330) * scale;
      const titleFontSize = Math.round((isPortrait ? 20 : 23) * scale);
      const detailFontSize = Math.round((isPortrait ? 15 : 17) * scale);
      const fontFamily =
        labelLang === 'ar' ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif';

      ctx.font = `600 ${titleFontSize}px ${fontFamily}`;
      const wTitle = Math.min(maxLabelW, ctx.measureText(callout.label[labelLang]).width);
      ctx.font = `400 ${detailFontSize}px ${fontFamily}`;
      const wDetail = Math.min(maxLabelW, ctx.measureText(callout.detail[labelLang]).width);
      const boxW = Math.max(wTitle, wDetail) + 22 * scale;
      const boxH = titleFontSize + detailFontSize + 24 * scale;
      const boxX = callout.side === 'left' ? textX - 10 * scale : textX - boxW + 10 * scale;
      const boxY = targetY - titleFontSize - 13 * scale;

      ctx.fillStyle = 'rgba(6, 9, 14, 0.78)';
      ctx.fillRect(boxX, boxY, boxW, boxH);

      ctx.direction = labelLang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = callout.side === 'left' ? 'left' : 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#f5f7fa';
      ctx.font = `600 ${titleFontSize}px ${fontFamily}`;
      ctx.fillText(callout.label[labelLang], textX, targetY - 6 * scale, maxLabelW);

      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(218, 224, 235, 0.92)';
      ctx.font = `400 ${detailFontSize}px ${fontFamily}`;
      ctx.fillText(callout.detail[labelLang], textX, targetY + 6 * scale, maxLabelW);

      ctx.restore();
    });
  }

  // 6. SCENE 09 — Engraved Exhibition Caseback Label
  if (state.sceneId === 'caseback') {
    const alpha = fadeEnvelope(state.sceneProgress, 0.28, 0.16);
    if (alpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.92;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = 'EXHIBITION CASEBACK · TUNISIA MADE · GRADE 5 TI';
      ctx.font = `500 ${Math.round(17 * scale)}px "JetBrains Mono", monospace`;
      const mW = ctx.measureText(label).width + 40 * scale;
      ctx.fillStyle = 'rgba(9, 8, 10, 0.74)';
      ctx.fillRect(w * 0.5 - mW * 0.5, h * 0.13 - 18 * scale, mW, 36 * scale);
      ctx.fillStyle = '#e6b082';
      ctx.fillText(label, w * 0.5, h * 0.13);
      ctx.restore();
    }
  }

  // 7. SCENE 07 — FINAL SIGNATURE CARD (matching user reference composition & cursive signature)
  if (state.sceneId === 'signature') {
    const p = state.sceneProgress;
    const scrimStrength = easeOutCubic(p * 1.4);

    // Subtle radial scrim keeps the straight-on assembled watch rich & visible behind the text
    const endVig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.12,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.68
    );
    endVig.addColorStop(0, `rgba(4, 6, 10, ${lerp(0.14, 0.42, scrimStrength)})`);
    endVig.addColorStop(0.55, `rgba(4, 6, 10, ${lerp(0.22, 0.54, scrimStrength)})`);
    endVig.addColorStop(1, `rgba(3, 4, 8, ${lerp(0.42, 0.86, scrimStrength)})`);
    ctx.fillStyle = endVig;
    ctx.fillRect(0, 0, w, h);

    const alpha = easeOutCubic(Math.min(1, p * 2.1));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 18 * scale;
    ctx.shadowOffsetY = 2 * scale;

    const cy = h * 0.49;

    // 1. Primary brand wordmark centered over the dial
    ctx.fillStyle = '#f8f9fc';
    ctx.font = `600 ${Math.round((isPortrait ? 78 : 74) * scale)}px "Cinzel", Georgia, serif`;
    drawTrackedText(ctx, 'NIAPOLOR', w * 0.5, cy - 58 * scale, (isPortrait ? 6 : 7) * scale);

    // 2. Model code in refined champagne gold
    ctx.fillStyle = '#e0bc80';
    ctx.font = `500 ${Math.round((isPortrait ? 26 : 24) * scale)}px "JetBrains Mono", monospace`;
    drawTrackedText(ctx, 'AM-03', w * 0.5, cy + 4 * scale, 5 * scale);

    // 3. Delicate centered gold hairline rule
    const lw = (isPortrait ? 190 : 210) * scale * easeOutCubic(Math.min(1, p * 1.9));
    ctx.strokeStyle = 'rgba(220, 184, 126, 0.76)';
    ctx.lineWidth = Math.max(1, 1.6 * scale);
    ctx.shadowBlur = 8 * scale;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - lw * 0.5, cy + 32 * scale);
    ctx.lineTo(w * 0.5 + lw * 0.5, cy + 32 * scale);
    ctx.stroke();

    // 4. Handwritten cursive designer signature matching reference frame
    ctx.shadowBlur = 16 * scale;
    ctx.fillStyle = '#f8f9fc';
    ctx.textAlign = 'center';
    ctx.font = `400 ${Math.round((isPortrait ? 68 : 66) * scale)}px "Great Vibes", "Apple Chancery", "Brush Script MT", cursive`;
    ctx.fillText('Abdelkader Bahri', w * 0.5, cy + 84 * scale);

    // 5. Minimal spaced-out origin mark below signature
    ctx.shadowBlur = 12 * scale;
    ctx.fillStyle = 'rgba(244, 240, 232, 0.92)';
    ctx.font = `500 ${Math.round((isPortrait ? 17 : 16) * scale)}px "Plus Jakarta Sans", sans-serif`;
    drawTrackedText(ctx, 'TUNISIA MADE', w * 0.5, cy + 138 * scale, (isPortrait ? 4.5 : 5) * scale);

    ctx.restore();
  }

  // 8. Synchronized Burned-in Subtitles (AR or EN)
  if (subtitleMode !== 'off' && state.sceneId !== 'signature') {
    const subAlpha = fadeEnvelope(state.sceneProgress, 0.14, 0.14);
    const subText = scene.subtitle[subtitleMode];
    ctx.save();
    ctx.globalAlpha = subAlpha;
    const subY = h - (isPortrait ? 130 : 78) * scale;
    const fontSize = Math.round((isPortrait ? 25 : 27) * scale);
    ctx.font = `500 ${fontSize}px ${
      subtitleMode === 'ar' ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif'
    }`;
    ctx.direction = subtitleMode === 'ar' ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Measured dark translucent strip behind subtitle for guaranteed WCAG contrast
    const maxW = w - 120 * scale;
    const metrics = ctx.measureText(subText);
    const boxW = Math.min(maxW, metrics.width + 48 * scale);
    const boxH = fontSize * 1.9;
    ctx.fillStyle = 'rgba(6, 8, 12, 0.7)';
    ctx.fillRect(w * 0.5 - boxW * 0.5, subY - boxH * 0.5, boxW, boxH);

    ctx.fillStyle = '#f5f7fa';
    ctx.fillText(subText, w * 0.5, subY, maxW - 20 * scale);
    ctx.restore();
  }
}
