import * as THREE from 'three';

export interface EngravedPlateMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface ProceduralTextureSet {
  brushedMetalRoughness: THREE.CanvasTexture;
  brushedMetalBump: THREE.CanvasTexture;
  forgedCarbonMap: THREE.CanvasTexture;
  forgedCarbonBump: THREE.CanvasTexture;
  forgedCarbonRoughness: THREE.CanvasTexture;
  carbonWeaveMap: THREE.CanvasTexture;
  carbonWeaveBump: THREE.CanvasTexture;
  cotesDeGeneveMap: THREE.CanvasTexture;
  cotesDeGeneveBump: THREE.CanvasTexture;
  perlageBump: THREE.CanvasTexture;
  rehautMap: THREE.CanvasTexture;
  dialTopEngraving: EngravedPlateMaps;
  dialBannerEngraving: EngravedPlateMaps;
  dialBottomEngraving: EngravedPlateMaps;
  casebackEngraving: EngravedPlateMaps;
  casebackTopEngraving: EngravedPlateMaps;
  casebackBottomEngraving: EngravedPlateMaps;
  claspEngraving: EngravedPlateMaps;
  sideFlankEngraving: EngravedPlateMaps;
  strapBump: THREE.CanvasTexture;
  strapRoughness: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws text cleanly along a circular arc (centered at cx, cy with radius r).
 * When invertBottom is false, text reads left-to-right across the TOP of the circle.
 * When invertBottom is true, text reads left-to-right across the BOTTOM of the circle (upright!).
 */
function drawArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  r: number,
  centerAngle: number,
  letterSpacingRad: number,
  invertBottom = false
): void {
  const chars = Array.from(text);
  // Measure proportional angular widths so serif/wide letters breathe naturally
  const widths = chars.map((ch) => Math.max(ctx.measureText('I').width * 0.65, ctx.measureText(ch).width));
  const totalPx = widths.reduce((a, b) => a + b, 0);
  const gapPx = letterSpacingRad * r;
  const totalArc = (totalPx + gapPx * Math.max(0, chars.length - 1)) / r;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let cursor = invertBottom ? centerAngle + totalArc * 0.5 : centerAngle - totalArc * 0.5;
  for (let i = 0; i < chars.length; i++) {
    const chArc = widths[i] / r;
    const angle = invertBottom ? cursor - chArc * 0.5 : cursor + chArc * 0.5;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(invertBottom ? angle - Math.PI * 0.5 : angle + Math.PI * 0.5);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();

    cursor += (invertBottom ? -1 : 1) * (chArc + letterSpacingRad);
  }
}

/**
 * Generates synchronized color + true tangent-space Sobel normalMap + roughnessMap
 * from a vector engraving heightfield so studio light physically catches every carved
 * CNC wall on brushed silver titanium from every 360° orbit angle.
 */
function buildEngravedPlateMaps(
  width: number,
  height: number,
  surfaceHex: string,
  grooveHex: string,
  normalStrength: number,
  aniso: number,
  drawHeightCarve: (hCtx: CanvasRenderingContext2D, w: number, h: number) => void,
  drawColorOverlay: (cCtx: CanvasRenderingContext2D, w: number, h: number) => void,
  register: (t: THREE.CanvasTexture) => THREE.CanvasTexture,
  radialBrush = false,
  transparentBg = false
): EngravedPlateMaps {
  // 1. Heightmap (smooth white satin face, dark deeply carved CNC grooves — NO noisy jitter!)
  const [hCanvas, hCtx] = makeCanvas(width, height);
  hCtx.fillStyle = '#f8f8f8';
  hCtx.fillRect(0, 0, width, height);

  if (radialBrush) {
    const mcx = width * 0.5;
    const mcy = height * 0.5;
    for (let r = 80; r < width * 0.56; r += 3) {
      hCtx.strokeStyle = r % 6 === 0 ? '#f1f1f1' : '#fbfbfb';
      hCtx.lineWidth = 1.4;
      hCtx.beginPath();
      hCtx.arc(mcx, mcy, r, 0, Math.PI * 2);
      hCtx.stroke();
    }
  } else {
    for (let y = 0; y < height; y += 3) {
      hCtx.fillStyle = y % 6 === 0 ? '#f3f3f3' : '#fbfbfb';
      hCtx.fillRect(0, y, width, 1);
    }
  }
  drawHeightCarve(hCtx, width, height);

  const srcData = hCtx.getImageData(0, 0, width, height).data;

  // 2. Sobel tangent-space normal map from heightmap
  const [nCanvas, nCtx] = makeCanvas(width, height);
  const nImg = nCtx.createImageData(width, height);
  const nData = nImg.data;
  const sampleH = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    return srcData[(cy * width + cx) * 4] / 255;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);
      const nx = -dX * normalStrength;
      const ny = dY * normalStrength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * width + x) * 4;
      nData[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  // 3. Roughness map (satin silver face ~0.26 vs matte sandblasted carved floor ~0.78)
  const [rCanvas, rCtx] = makeCanvas(width, height);
  const rImg = rCtx.createImageData(width, height);
  const rData = rImg.data;
  for (let i = 0; i < width * height; i++) {
    const hVal = srcData[i * 4] / 255;
    const rough = Math.round((0.26 + (1 - hVal) * 0.52) * 255);
    rData[i * 4] = rough;
    rData[i * 4 + 1] = rough;
    rData[i * 4 + 2] = rough;
    rData[i * 4 + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);

  // 4. Albedo color map (brushed silver titanium base OR transparent laser-etched overlay!)
  const [cCanvas, cCtx] = makeCanvas(width, height);
  if (!transparentBg) {
    cCtx.fillStyle = surfaceHex;
    cCtx.fillRect(0, 0, width, height);

    if (radialBrush) {
      const mcx = width * 0.5;
      const mcy = height * 0.5;
      for (let r = 80; r < width * 0.58; r += 2) {
        cCtx.strokeStyle =
          r % 4 === 0 ? 'rgba(255,255,255,0.065)' : 'rgba(20,24,30,0.05)';
        cCtx.lineWidth = 1.4;
        cCtx.beginPath();
        cCtx.arc(mcx, mcy, r, 0, Math.PI * 2);
        cCtx.stroke();
      }
    } else {
      for (let y = 0; y < height; y++) {
        cCtx.fillStyle = y % 3 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(18,22,28,0.05)';
        cCtx.fillRect(0, y, width, 1);
      }
    }
  }

  cCtx.save();
  cCtx.globalAlpha = 0.65;
  cCtx.fillStyle = grooveHex;
  drawColorOverlay(cCtx, width, height);
  cCtx.restore();
  drawColorOverlay(cCtx, width, height);

  return {
    map: register(configureTexture(cCanvas, true, aniso)),
    normalMap: register(configureTexture(nCanvas, false, aniso)),
    roughnessMap: register(configureTexture(rCanvas, false, aniso)),
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(maxAnisotropy || 4, 8);
  const allTextures: THREE.CanvasTexture[] = [];
  const register = (t: THREE.CanvasTexture) => {
    allTextures.push(t);
    return t;
  };

  // Deterministic pseudo-random helper so forged carbon looks identically crisp every load
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Satin Linear Brushed Silver Grade 5 Titanium roughness + bump
  const [brCanvas, brCtx] = makeCanvas(512, 512);
  const [bbCanvas, bbCtx] = makeCanvas(512, 512);
  brCtx.fillStyle = '#525252';
  brCtx.fillRect(0, 0, 512, 512);
  bbCtx.fillStyle = '#808080';
  bbCtx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y++) {
    const base = 66 + Math.floor((Math.sin(y * 0.45) * 0.5 + 0.5) * 30 + rand() * 24);
    brCtx.fillStyle = `rgb(${base},${base},${base})`;
    brCtx.fillRect(0, y, 512, 1);

    const bVal = 114 + Math.floor((rand() - 0.5) * 42);
    bbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bbCtx.fillRect(0, y, 512, 1);

    if (rand() > 0.68) {
      const sx = rand() * 512;
      const len = 48 + rand() * 240;
      const v = 134 + Math.floor(rand() * 34);
      bbCtx.fillStyle = `rgba(${v},${v},${v},0.4)`;
      bbCtx.fillRect(sx, y, len, 1);
    }
  }
  const brushedMetalRoughness = register(configureTexture(brCanvas, false, aniso, 2, 2));
  const brushedMetalBump = register(configureTexture(bbCanvas, false, aniso, 2, 2));

  // 2. Black Forged Carbon Fiber Composite (#161616 with subtle marble noise)
  const [fcCanvas, fcCtx] = makeCanvas(512, 512);
  const [fcbCanvas, fcbCtx] = makeCanvas(512, 512);
  const [fcrCanvas, fcrCtx] = makeCanvas(512, 512);
  fcCtx.fillStyle = '#161616';
  fcCtx.fillRect(0, 0, 512, 512);
  fcbCtx.fillStyle = '#707070';
  fcbCtx.fillRect(0, 0, 512, 512);
  fcrCtx.fillStyle = '#686868';
  fcrCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 960; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const ang = rand() * Math.PI * 2;
    const fw = 8 + rand() * 28;
    const fh = 4 + rand() * 13;
    const shade = rand();
    const cVal =
      shade > 0.84
        ? 58 + Math.floor(rand() * 24)
        : shade > 0.4
          ? 28 + Math.floor(rand() * 18)
          : 12 + Math.floor(rand() * 8);
    const rVal = shade > 0.78 ? 52 : 122 + Math.floor(rand() * 52);
    const bVal = 92 + Math.floor(shade * 70);

    const drawShard = (ctx: CanvasRenderingContext2D, fill: string, ox = 0, oy = 0) => {
      ctx.save();
      ctx.translate(px + ox, py + oy);
      ctx.rotate(ang);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(-fw * 0.5, -fh * 0.35);
      ctx.lineTo(fw * 0.45, -fh * 0.5);
      ctx.lineTo(fw * 0.55, fh * 0.38);
      ctx.lineTo(-fw * 0.38, fh * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const col = `rgba(${cVal},${cVal + 1},${cVal + 2},0.88)`;
    const rCol = `rgba(${rVal},${rVal},${rVal},0.72)`;
    const bCol = `rgba(${bVal},${bVal},${bVal},0.72)`;
    drawShard(fcCtx, col);
    drawShard(fcrCtx, rCol);
    drawShard(fcbCtx, bCol);
  }
  const forgedCarbonMap = register(configureTexture(fcCanvas, true, aniso, 1, 1));
  const forgedCarbonBump = register(configureTexture(fcbCanvas, false, aniso, 1, 1));
  const forgedCarbonRoughness = register(configureTexture(fcrCanvas, false, aniso, 1, 1));

  // 3. Fine Dark Carbon Weave Pattern (matte black center inlay strip — not light grey!)
  const [cwCanvas, cwCtx] = makeCanvas(256, 256);
  const [cwbCanvas, cwbCtx] = makeCanvas(256, 256);
  cwCtx.fillStyle = '#09090b';
  cwCtx.fillRect(0, 0, 256, 256);
  cwbCtx.fillStyle = '#5c5c5c';
  cwbCtx.fillRect(0, 0, 256, 256);

  const cell = 8;
  for (let y = 0; y < 256; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      const diag = phase < 2;
      const g = diag
        ? cwCtx.createLinearGradient(x, y, x + cell, y)
        : cwCtx.createLinearGradient(x, y, x, y + cell);
      g.addColorStop(0, '#0a0a0c');
      g.addColorStop(0.5, diag ? '#22252a' : '#15171b');
      g.addColorStop(1, '#0a0a0c');
      cwCtx.fillStyle = g;
      cwCtx.fillRect(x, y, cell - 1, cell - 1);

      const bg = diag
        ? cwbCtx.createLinearGradient(x, y, x + cell, y)
        : cwbCtx.createLinearGradient(x, y, x, y + cell);
      bg.addColorStop(0, '#383838');
      bg.addColorStop(0.5, '#d6d6d6');
      bg.addColorStop(1, '#383838');
      cwbCtx.fillStyle = bg;
      cwbCtx.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  const carbonWeaveMap = register(configureTexture(cwCanvas, true, aniso, 2, 7));
  const carbonWeaveBump = register(configureTexture(cwbCanvas, false, aniso, 2, 7));

  // 4. Dark Gunmetal Côtes de Genève (Geneva Stripes)
  const [cgCanvas, cgCtx] = makeCanvas(512, 512);
  const [cgbCanvas, cgbCtx] = makeCanvas(512, 512);
  cgCtx.fillStyle = '#62676f';
  cgCtx.fillRect(0, 0, 512, 512);
  cgbCtx.fillStyle = '#7c7c7c';
  cgbCtx.fillRect(0, 0, 512, 512);

  const stripes = 12;
  const sw = 512 / stripes;
  for (let i = 0; i < stripes; i++) {
    const x0 = i * sw;
    const grad = cgCtx.createLinearGradient(x0, 0, x0 + sw, 0);
    grad.addColorStop(0, '#444850');
    grad.addColorStop(0.22, '#6d727b');
    grad.addColorStop(0.5, '#8c929c');
    grad.addColorStop(0.82, '#5c616a');
    grad.addColorStop(1, '#383c43');
    cgCtx.fillStyle = grad;
    cgCtx.fillRect(x0, 0, sw, 512);

    const bGrad = cgbCtx.createLinearGradient(x0, 0, x0 + sw, 0);
    bGrad.addColorStop(0, '#444');
    bGrad.addColorStop(0.15, '#c8c8c8');
    bGrad.addColorStop(0.85, '#c8c8c8');
    bGrad.addColorStop(1, '#3a3a3a');
    cgbCtx.fillStyle = bGrad;
    cgbCtx.fillRect(x0, 0, sw, 512);

    cgCtx.save();
    cgCtx.beginPath();
    cgCtx.rect(x0, 0, sw, 512);
    cgCtx.clip();
    for (let y = -40; y < 560; y += 8) {
      cgCtx.strokeStyle = 'rgba(255,255,255,0.09)';
      cgCtx.lineWidth = 1;
      cgCtx.beginPath();
      cgCtx.arc(x0 + sw * 0.5, y + 60, sw * 1.15, -Math.PI * 0.72, -Math.PI * 0.28);
      cgCtx.stroke();
    }
    cgCtx.restore();

    cgCtx.fillStyle = 'rgba(35,39,47,0.34)';
    cgCtx.fillRect(x0, 0, 1.5, 512);
    cgbCtx.fillStyle = '#252525';
    cgbCtx.fillRect(x0, 0, 2, 512);
  }
  const cotesDeGeneveMap = register(configureTexture(cgCanvas, true, aniso, 1, 1));
  const cotesDeGeneveBump = register(configureTexture(cgbCanvas, false, aniso, 1, 1));

  // 5. Perlage (circular graining) for silver titanium openworked movement mainplate
  const [pCanvas, pCtx] = makeCanvas(512, 512);
  pCtx.fillStyle = '#888';
  pCtx.fillRect(0, 0, 512, 512);
  const step = 28;
  for (let row = -1; row < 22; row++) {
    for (let col = -1; col < 22; col++) {
      const cx = col * step + (row % 2 === 0 ? 0 : step * 0.5);
      const cy = row * step * 0.85;
      const g = pCtx.createRadialGradient(cx, cy, 2, cx, cy, step * 0.65);
      g.addColorStop(0, 'rgba(235,235,235,0.42)');
      g.addColorStop(0.35, 'rgba(110,110,110,0.38)');
      g.addColorStop(0.7, 'rgba(215,215,215,0.38)');
      g.addColorStop(1, 'rgba(80,80,80,0.0)');
      pCtx.fillStyle = g;
      pCtx.beginPath();
      pCtx.arc(cx, cy, step * 0.65, 0, Math.PI * 2);
      pCtx.fill();
    }
  }
  const perlageBump = register(configureTexture(pCanvas, false, aniso, 2, 2));

  // 6. Circular Chapter Ring / Minute Track (with copper-gold hour ticks)
  const [rCanvas, rCtx] = makeCanvas(1024, 1024);
  rCtx.clearRect(0, 0, 1024, 1024);
  const cx = 512;
  const cy = 512;

  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % 5 === 0;
    const rOuter = 492;
    const rInner = isHour ? 446 : 466;

    rCtx.strokeStyle = isHour ? '#FF9233' : 'rgba(182, 188, 196, 0.62)';
    rCtx.lineWidth = isHour ? 6 : 2.5;
    rCtx.beginPath();
    rCtx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
    rCtx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
    rCtx.stroke();
  }
  const rehautMap = register(configureTexture(rCanvas, true, aniso));

  // 7. Curved Upper Dial Satin Titanium Engraved Plaque (`NIAPOLOR`)
  const dialTopEngraving = buildEngravedPlateMaps(
    1024,
    256,
    '#8C9095',
    '#0b0d10',
    1.5,
    aniso,
    (hCtx, w, h) => {
      hCtx.strokeStyle = '#383838';
      hCtx.lineWidth = 6;
      hCtx.strokeRect(10, 10, w - 20, h - 20);
      hCtx.fillStyle = '#080808';
      hCtx.font = '800 138px "Plus Jakarta Sans", sans-serif';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.fillText('NIAPOLOR', w * 0.5, h * 0.54);
    },
    (cCtx, w, h) => {
      cCtx.strokeStyle = 'rgba(16, 18, 22, 0.52)';
      cCtx.lineWidth = 4;
      cCtx.strokeRect(10, 10, w - 20, h - 20);
      cCtx.fillStyle = '#0d0f13';
      cCtx.font = '800 138px "Plus Jakarta Sans", sans-serif';
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillText('NIAPOLOR', w * 0.5, h * 0.54);
    },
    register
  );

  // 7b. Horizontal Center-Upper Skeleton Bridge Banner: `NIAPOLOR`
  const dialBannerEngraving = buildEngravedPlateMaps(
    1024,
    256,
    '#8C9095',
    '#101216',
    1.5,
    aniso,
    (hCtx, w, h) => {
      hCtx.strokeStyle = '#3c3c3c';
      hCtx.lineWidth = 6;
      hCtx.strokeRect(14, 14, w - 28, h - 28);
      hCtx.fillStyle = '#080808';
      hCtx.font = '800 144px "Plus Jakarta Sans", sans-serif';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.fillText('NIAPOLOR', w * 0.5, h * 0.53);
    },
    (cCtx, w, h) => {
      cCtx.strokeStyle = 'rgba(18, 20, 24, 0.45)';
      cCtx.lineWidth = 4;
      cCtx.strokeRect(14, 14, w - 28, h - 28);
      cCtx.fillStyle = '#101318';
      cCtx.font = '800 144px "Plus Jakarta Sans", sans-serif';
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillText('NIAPOLOR', w * 0.5, h * 0.53);
    },
    register
  );

  // 8. Curved Lower Dial Satin Titanium Engraved Plaque: `DESIGNED BY / ABDELKADER BAHRI`
  const dialBottomEngraving = buildEngravedPlateMaps(
    1024,
    256,
    '#8C9095',
    '#0e1014',
    1.5,
    aniso,
    (hCtx, w, h) => {
      hCtx.strokeStyle = '#383838';
      hCtx.lineWidth = 6;
      hCtx.strokeRect(10, 10, w - 20, h - 20);
      hCtx.fillStyle = '#0c0c0c';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.font = '700 54px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('DESIGNED BY', w * 0.5, h * 0.31);
      hCtx.font = '800 78px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('ABDELKADER BAHRİ', w * 0.5, h * 0.71);
    },
    (cCtx, w, h) => {
      cCtx.strokeStyle = 'rgba(18, 20, 24, 0.45)';
      cCtx.lineWidth = 4;
      cCtx.strokeRect(10, 10, w - 20, h - 20);
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillStyle = '#14171c';
      cCtx.font = '700 54px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('DESIGNED BY', w * 0.5, h * 0.31);
      cCtx.fillStyle = '#0b0d11';
      cCtx.font = '800 78px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('ABDELKADER BAHRİ', w * 0.5, h * 0.71);
    },
    register
  );

  // 9. Exhibition Caseback Circular Dark Brushed Titanium Retaining Ring
  const casebackRingText =
    'TOURBILLON MOVEMENT • TITANIUM GRADE 5 • SAPPHIRE CRYSTAL • 50 METERS • EDITION 10/10';
  const casebackEngraving = buildEngravedPlateMaps(
    1024,
    1024,
    '#8C9095',
    '#0e1014',
    1.4,
    aniso,
    (hCtx, w, h) => {
      const mcx = w * 0.5;
      const mcy = h * 0.5;
      hCtx.strokeStyle = '#303030';
      hCtx.lineWidth = 7;
      hCtx.beginPath();
      hCtx.arc(mcx, mcy, 376, 0, Math.PI * 2);
      hCtx.stroke();
      hCtx.lineWidth = 5;
      hCtx.beginPath();
      hCtx.arc(mcx, mcy, 480, 0, Math.PI * 2);
      hCtx.stroke();

      hCtx.fillStyle = '#0a0a0a';
      hCtx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      drawArcText(hCtx, casebackRingText, mcx, mcy, 428, -Math.PI * 0.5, 0.012, false);
    },
    (cCtx, w, h) => {
      const mcx = w * 0.5;
      const mcy = h * 0.5;
      cCtx.strokeStyle = 'rgba(16, 18, 22, 0.55)';
      cCtx.lineWidth = 6;
      cCtx.beginPath();
      cCtx.arc(mcx, mcy, 376, 0, Math.PI * 2);
      cCtx.stroke();
      cCtx.lineWidth = 4;
      cCtx.beginPath();
      cCtx.arc(mcx, mcy, 480, 0, Math.PI * 2);
      cCtx.stroke();

      cCtx.fillStyle = '#0f1217';
      cCtx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      drawArcText(cCtx, casebackRingText, mcx, mcy, 428, -Math.PI * 0.5, 0.012, false);
    },
    register,
    true
  );

  // 9b. Caseback Outer Top Plaque (`NIAPOLOR AM-01`)
  const casebackTopEngraving = buildEngravedPlateMaps(
    1024,
    256,
    '#8C9095',
    '#0e1014',
    1.4,
    aniso,
    (hCtx, w, h) => {
      hCtx.fillStyle = '#090909';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.font = '800 108px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('NIAPOLOR', w * 0.5, h * 0.36);
      hCtx.font = '700 62px "JetBrains Mono", monospace';
      hCtx.fillText('AM-01', w * 0.5, h * 0.78);
    },
    (cCtx, w, h) => {
      cCtx.fillStyle = '#0f1217';
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.font = '800 108px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('NIAPOLOR', w * 0.5, h * 0.36);
      cCtx.fillStyle = '#181c22';
      cCtx.font = '700 62px "JetBrains Mono", monospace';
      cCtx.fillText('AM-01', w * 0.5, h * 0.78);
    },
    register,
    false,
    true
  );

  // 9c. Caseback Outer Bottom Plaque (`DESIGNED BY / ABDELKADER BAHRİ`)
  const casebackBottomEngraving = buildEngravedPlateMaps(
    1024,
    256,
    '#8C9095',
    '#0e1014',
    1.4,
    aniso,
    (hCtx, w, h) => {
      hCtx.fillStyle = '#0c0c0c';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.font = '700 52px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('DESIGNED BY', w * 0.5, h * 0.32);
      hCtx.font = '800 76px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('ABDELKADER BAHRİ', w * 0.5, h * 0.72);
    },
    (cCtx, w, h) => {
      cCtx.fillStyle = '#15191f';
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.font = '700 52px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('DESIGNED BY', w * 0.5, h * 0.32);
      cCtx.fillStyle = '#0c0e12';
      cCtx.font = '800 76px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('ABDELKADER BAHRİ', w * 0.5, h * 0.72);
    },
    register,
    false,
    true
  );

  // 9d. Solid Brushed Titanium Folding Clasp Plate (`NIAPOLOR AM-01 / DESIGNED BY ABDELKADER BAHRİ`)
  const claspEngraving = buildEngravedPlateMaps(
    768,
    768,
    '#8C9095',
    '#0e1014',
    1.5,
    aniso,
    (hCtx, w, h) => {
      hCtx.strokeStyle = '#383838';
      hCtx.lineWidth = 10;
      hCtx.strokeRect(32, 32, w - 64, h - 64);
      hCtx.fillStyle = '#080808';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.font = '800 108px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('NIAPOLOR', w * 0.5, h * 0.25);
      hCtx.font = '700 92px "JetBrains Mono", monospace';
      hCtx.fillText('AM-01', w * 0.5, h * 0.43);
      hCtx.strokeStyle = '#2d2d2d';
      hCtx.lineWidth = 5;
      hCtx.beginPath();
      hCtx.moveTo(140, h * 0.56);
      hCtx.lineTo(w - 140, h * 0.56);
      hCtx.stroke();
      hCtx.font = '700 44px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('DESIGNED BY', w * 0.5, h * 0.67);
      hCtx.font = '800 54px "Plus Jakarta Sans", sans-serif';
      hCtx.fillText('ABDELKADER BAHRİ', w * 0.5, h * 0.79);
    },
    (cCtx, w, h) => {
      cCtx.strokeStyle = 'rgba(18, 20, 24, 0.48)';
      cCtx.lineWidth = 8;
      cCtx.strokeRect(32, 32, w - 64, h - 64);
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillStyle = '#0f1217';
      cCtx.font = '800 108px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('NIAPOLOR', w * 0.5, h * 0.25);
      cCtx.font = '700 92px "JetBrains Mono", monospace';
      cCtx.fillText('AM-01', w * 0.5, h * 0.43);
      cCtx.strokeStyle = 'rgba(18, 20, 24, 0.36)';
      cCtx.lineWidth = 4;
      cCtx.beginPath();
      cCtx.moveTo(140, h * 0.56);
      cCtx.lineTo(w - 140, h * 0.56);
      cCtx.stroke();
      cCtx.fillStyle = '#181c22';
      cCtx.font = '700 44px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('DESIGNED BY', w * 0.5, h * 0.67);
      cCtx.fillStyle = '#0e1116';
      cCtx.font = '800 54px "Plus Jakarta Sans", sans-serif';
      cCtx.fillText('ABDELKADER BAHRİ', w * 0.5, h * 0.79);
    },
    register
  );

  // 10. Left Case Flank & Caseback Right Flank Italic Engraving (`Abdelkader Bahri`)
  const sideFlankEngraving = buildEngravedPlateMaps(
    1024,
    192,
    '#8C9095',
    '#0e1014',
    1.4,
    aniso,
    (hCtx, w, h) => {
      hCtx.fillStyle = '#0c0c0c';
      hCtx.font = 'italic 700 88px "Plus Jakarta Sans", sans-serif';
      hCtx.textAlign = 'center';
      hCtx.textBaseline = 'middle';
      hCtx.fillText('Abdelkader Bahri', w * 0.5, h * 0.52);
    },
    (cCtx, w, h) => {
      cCtx.fillStyle = '#12151a';
      cCtx.font = 'italic 700 88px "Plus Jakarta Sans", sans-serif';
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillText('Abdelkader Bahri', w * 0.5, h * 0.52);
    },
    register,
    false,
    true
  );

  // 11. Matte Black FKM Rubber Strap micro-grain
  const [sbCanvas, sbCtx] = makeCanvas(256, 256);
  const [srCanvas, srCtx] = makeCanvas(256, 256);
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 256, 256);
  srCtx.fillStyle = '#bebebe';
  srCtx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const n = Math.floor(rand() * 18) - 9;
      const v = 128 + n;
      sbCtx.fillStyle = `rgb(${v},${v},${v})`;
      sbCtx.fillRect(x, y, 3, 3);
      const rv = 186 + n;
      srCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      srCtx.fillRect(x, y, 4, 4);
    }
  }
  const strapBump = register(configureTexture(sbCanvas, false, aniso, 2, 5));
  const strapRoughness = register(configureTexture(srCanvas, false, aniso, 2, 5));

  // 12. Soft radial studio contact shadow beneath the watch
  const [shCanvas, shCtx] = makeCanvas(512, 512);
  shCtx.clearRect(0, 0, 512, 512);
  const sg = shCtx.createRadialGradient(256, 256, 18, 256, 256, 240);
  sg.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  sg.addColorStop(0.42, 'rgba(0, 0, 0, 0.3)');
  sg.addColorStop(0.75, 'rgba(0, 0, 0, 0.06)');
  sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = sg;
  shCtx.fillRect(0, 0, 512, 512);
  const contactShadowMap = register(configureTexture(shCanvas, true, aniso));

  return {
    brushedMetalRoughness,
    brushedMetalBump,
    forgedCarbonMap,
    forgedCarbonBump,
    forgedCarbonRoughness,
    carbonWeaveMap,
    carbonWeaveBump,
    cotesDeGeneveMap,
    cotesDeGeneveBump,
    perlageBump,
    rehautMap,
    dialTopEngraving,
    dialBannerEngraving,
    dialBottomEngraving,
    casebackEngraving,
    casebackTopEngraving,
    casebackBottomEngraving,
    claspEngraving,
    sideFlankEngraving,
    strapBump,
    strapRoughness,
    contactShadowMap,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    },
  };
}
