import * as THREE from 'three';

export interface GearGeometryOptions {
  teeth: number;
  module: number;
  thickness: number;
  spokes?: number;
  spokeRatio?: number;
  rimWidth?: number;
  hubRadius?: number;
  boreRadius?: number;
  bevelSize?: number;
  toothTipFactor?: number;
  toothRootFactor?: number;
}

/**
 * Generates an extruded, chamfered horological gear with involute-approximated
 * trapezoidal teeth and curved skeletal spoke cutouts.
 * Pitch radius R_p = (module * teeth) / 2.
 */
export function createGearGeometry(opts: GearGeometryOptions): THREE.ExtrudeGeometry {
  const {
    teeth,
    module: m,
    thickness,
    spokes = 5,
    spokeRatio = 0.24,
    rimWidth = m * 2.1,
    hubRadius = Math.max(m * 2.6, m * teeth * 0.16),
    boreRadius = Math.max(m * 0.85, hubRadius * 0.34),
    bevelSize = Math.min(0.0045, thickness * 0.14),
    toothTipFactor = 0.22,
    toothRootFactor = 0.38,
  } = opts;

  const pitchR = m * teeth * 0.5;
  const addendum = m * 0.92;
  const dedendum = m * 1.12;
  const outerR = pitchR + addendum;
  const rootR = Math.max(0.02, pitchR - dedendum);
  const stepAngle = (Math.PI * 2) / teeth;

  const shape = new THREE.Shape();

  for (let i = 0; i < teeth; i++) {
    const centerA = i * stepAngle;
    const rootHalf = stepAngle * toothRootFactor;
    const tipHalf = stepAngle * toothTipFactor;
    const midR = (rootR + outerR) * 0.5;
    const midHalf = (rootHalf + tipHalf) * 0.52;

    const a0 = centerA - stepAngle * 0.5;
    const a1 = centerA - rootHalf;
    const a2 = centerA - midHalf;
    const a3 = centerA - tipHalf;
    const a4 = centerA + tipHalf;
    const a5 = centerA + midHalf;
    const a6 = centerA + rootHalf;

    if (i === 0) shape.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    else shape.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);

    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
    shape.lineTo(Math.cos(a2) * midR, Math.sin(a2) * midR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * outerR, Math.sin(a4) * outerR);
    shape.lineTo(Math.cos(a5) * midR, Math.sin(a5) * midR);
    shape.lineTo(Math.cos(a6) * rootR, Math.sin(a6) * rootR);
  }
  shape.closePath();

  if (boreRadius > 0.005) {
    const bore = new THREE.Path();
    bore.absarc(0, 0, boreRadius, 0, Math.PI * 2, true);
    shape.holes.push(bore);
  }

  const innerRimR = rootR - rimWidth;
  if (spokes > 0 && innerRimR - hubRadius > 0.045) {
    const sector = (Math.PI * 2) / spokes;
    const halfSpokeAngle = Math.min(sector * 0.24, Math.max(0.08, spokeRatio * 0.45));
    const holeInnerR = hubRadius + 0.012;
    const holeOuterR = innerRimR - 0.012;

    for (let s = 0; s < spokes; s++) {
      const startA = s * sector + halfSpokeAngle;
      const endA = (s + 1) * sector - halfSpokeAngle;
      if (endA <= startA + 0.08) continue;

      const innerStartA = startA + 0.045;
      const innerEndA = endA - 0.045;
      if (innerEndA <= innerStartA + 0.04) continue;

      const hole = new THREE.Path();
      const segs = 12;
      hole.moveTo(Math.cos(innerStartA) * holeInnerR, Math.sin(innerStartA) * holeInnerR);
      for (let k = 0; k <= segs; k++) {
        const a = startA + (endA - startA) * (k / segs);
        hole.lineTo(Math.cos(a) * holeOuterR, Math.sin(a) * holeOuterR);
      }
      for (let k = segs; k >= 0; k--) {
        const a = innerStartA + (innerEndA - innerStartA) * (k / segs);
        hole.lineTo(Math.cos(a) * holeInnerR, Math.sin(a) * holeInnerR);
      }
      hole.closePath();
      shape.holes.push(hole);
    }
  }

  const extrudeDepth = Math.max(0.008, thickness - bevelSize * 2);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: bevelSize > 0.0005,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

export function createEscapeWheelGeometry(
  teeth = 15,
  outerRadius = 0.21,
  thickness = 0.022
): THREE.ExtrudeGeometry {
  const rootR = outerRadius * 0.68;
  const step = (Math.PI * 2) / teeth;
  const shape = new THREE.Shape();

  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    if (i === 0) shape.moveTo(Math.cos(a) * rootR, Math.sin(a) * rootR);
    else shape.lineTo(Math.cos(a) * rootR, Math.sin(a) * rootR);

    shape.lineTo(Math.cos(a + step * 0.08) * (rootR * 1.03), Math.sin(a + step * 0.08) * (rootR * 1.03));
    shape.lineTo(Math.cos(a + step * 0.42) * outerRadius, Math.sin(a + step * 0.42) * outerRadius);
    shape.lineTo(
      Math.cos(a + step * 0.52) * (outerRadius * 0.96),
      Math.sin(a + step * 0.52) * (outerRadius * 0.96)
    );
    shape.lineTo(
      Math.cos(a + step * 0.44) * (rootR * 1.08),
      Math.sin(a + step * 0.44) * (rootR * 1.08)
    );
    shape.lineTo(Math.cos((i + 1) * step) * rootR, Math.sin((i + 1) * step) * rootR);
  }
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, outerRadius * 0.14, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const spokes = 3;
  const sector = (Math.PI * 2) / spokes;
  for (let s = 0; s < spokes; s++) {
    const sa = s * sector + 0.16;
    const ea = (s + 1) * sector - 0.16;
    const innerR = outerRadius * 0.25;
    const outerCut = rootR * 0.86;
    const hole = new THREE.Path();
    hole.moveTo(Math.cos(sa + 0.12) * innerR, Math.sin(sa + 0.12) * innerR);
    for (let k = 0; k <= 10; k++) {
      const ang = sa + (ea - sa) * (k / 10);
      hole.lineTo(Math.cos(ang) * outerCut, Math.sin(ang) * outerCut);
    }
    for (let k = 10; k >= 0; k--) {
      const ang = sa + 0.12 + (ea - sa - 0.24) * (k / 10);
      hole.lineTo(Math.cos(ang) * innerR, Math.sin(ang) * innerR);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness * 0.5);
  geom.computeVertexNormals();
  return geom;
}

export function createSpiralSpringGeometry(
  innerR: number,
  outerR: number,
  turns: number,
  wireThickness: number,
  height: number,
  segments = 240
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const totalAngle = turns * Math.PI * 2;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = t * totalAngle;
    const r = innerR + (outerR - innerR) * t;
    pts.push(new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geom = new THREE.TubeGeometry(curve, segments, wireThickness, 6, false);
  const zScale = Math.max(1, height / (wireThickness * 2));
  geom.scale(1, 1, zScale);
  geom.computeVertexNormals();
  return geom;
}

export function normalizePlanarUVs(geom: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  if (!pos || !uv) return geom;
  const invSpan = 1 / (radius * 2);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + radius) * invSpan, (pos.getY(i) + radius) * invSpan);
  }
  uv.needsUpdate = true;
  return geom;
}

export function createRingGeometry(
  outerR: number,
  innerR: number,
  thickness: number,
  bevelSize = 0.008,
  segments = 72
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  if (innerR > 0.005) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const depth = Math.max(0.01, thickness - bevelSize * 2);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 3,
    curveSegments: segments,
  });
  geom.translate(0, 0, -depth * 0.5);
  normalizePlanarUVs(geom, outerR);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Generates a sleek rounded-capsule luminous insert matching the exact hollow window
 * of the faceted skeleton sword-baton hands in the official reference image (zero corner poke!).
 */
export function createHandLumeGeometry(
  startY: number,
  endY: number,
  baseWidth: number,
  tipWidth: number,
  thickness = 0.016
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hbw = baseWidth * 0.5;
  const htw = tipWidth * 0.5;
  shape.moveTo(-hbw, startY);
  shape.quadraticCurveTo(0, startY - hbw * 0.9, hbw, startY);
  shape.lineTo(htw, endY);
  shape.quadraticCurveTo(0, endY + htw * 1.15, -htw, endY);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds one radial chamfered skeleton lattice bridge strut with rounded ends & optional
 * milled lightening pocket, recreating the unmistakable symmetrical architectural lattice
 * seen inside the dial of the official NIAPOLOR AM-01 reference image!
 */
export function createRadialStrutGeometry(
  innerR: number,
  outerR: number,
  innerW: number,
  outerW: number,
  thickness = 0.036,
  withPocket = true
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hi = innerW * 0.5;
  const ho = outerW * 0.5;
  shape.moveTo(innerR, -hi);
  shape.lineTo(outerR, -ho);
  shape.lineTo(outerR, ho);
  shape.lineTo(innerR, hi);
  shape.closePath();

  if (withPocket && outerR - innerR > 0.36 && Math.min(innerW, outerW) > 0.095) {
    const hole = new THREE.Path();
    const p0 = innerR + 0.09;
    const p1 = outerR - 0.09;
    const ph0 = hi * 0.42;
    const ph1 = ho * 0.42;
    hole.moveTo(p0, -ph0);
    hole.lineTo(p1, -ph1);
    hole.lineTo(p1, ph1);
    hole.lineTo(p0, ph0);
    hole.closePath();
    shape.holes.push(hole);
  }

  const depth = Math.max(0.012, thickness - 0.01);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -depth * 0.5);
  normalizePlanarUVs(geom, outerR);
  geom.computeVertexNormals();
  return geom;
}

/**
 * NIAPOLOR AM-01 — 1 unit = 10 mm architectural octagonal silhouette.
 * Outer diameter: 4.40 units (X = ±2.20, Y = ±2.20).
 * Crisp 45-degree chamfered corners frame the 4 deep trapezoidal corner cutouts.
 */
function buildRefOuterOctagonShape(radius = 2.2): THREE.Shape {
  const c = radius * 0.41421356; // tan(22.5°) => true regular octagon flat-to-flat = 2 * radius
  const r = radius;
  // Slightly elongated chamfered octagonal profile matching reference sheets
  const pts: [number, number][] = [
    [-c * 1.05, r],
    [c * 1.05, r],
    [r, c * 1.05],
    [r, -c * 1.05],
    [c * 1.05, -r],
    [-c * 1.05, -r],
    [-r, -c * 1.05],
    [-r, c * 1.05],
  ];
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

/**
 * 4 deep trapezoidal corner cutouts at 45°/135°/225°/315° (width ~0.70, radial depth ~0.45).
 * Returns closed CCW holes for extrusion.
 */
function addCornerLugCutouts(shape: THREE.Shape, centerR = 2.02, width = 0.7, depth = 0.45): void {
  const angles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const hwOuter = width * 0.5;
  const hwInner = width * 0.34;
  const rOut = centerR + depth * 0.5;
  const rIn = centerR - depth * 0.5;

  angles.forEach((ang) => {
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const tx = -uy;
    const ty = ux;

    const p0: [number, number] = [ux * rIn - tx * hwInner, uy * rIn - ty * hwInner];
    const p1: [number, number] = [ux * rOut - tx * hwOuter, uy * rOut - ty * hwOuter];
    const p2: [number, number] = [ux * rOut + tx * hwOuter, uy * rOut + ty * hwOuter];
    const p3: [number, number] = [ux * rIn + tx * hwInner, uy * rIn + ty * hwInner];

    // Hole winding opposite to CCW outer shape (CW)
    const p = new THREE.Path();
    p.moveTo(p0[0], p0[1]);
    p.lineTo(p1[0], p1[1]);
    p.lineTo(p2[0], p2[1]);
    p.lineTo(p3[0], p3[1]);
    p.closePath();
    shape.holes.push(p);
  });
}

/**
 * Solid extruded octagonal bezel/caseback plate layer (diameter 4.40).
 */
export function createRefCaseGeometry(height = 0.78, outerRadius = 2.05, innerBoreR = 1.66): THREE.ExtrudeGeometry {
  const shape = buildRefOuterOctagonShape(outerRadius);
  const bore = new THREE.Path();
  bore.absarc(0, 0, innerBoreR, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const depth = Math.max(0.12, height - 0.06);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 3,
    curveSegments: 72,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Recessed chamfered architectural mid-case (Z = -0.48 to +0.30, outer radius = 2.05, 45° bevels).
 */
export function createCaseWaistRecessGeometry(height = 0.78): THREE.ExtrudeGeometry {
  const shape = buildRefOuterOctagonShape(2.05);
  const bore = new THREE.Path();
  bore.absarc(0, 0, 1.65, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const depth = Math.max(0.12, height - 0.08);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 72,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Sculpted trapezoidal corner pocket housing (width 0.70, depth 0.45) recessed into the 4 corners.
 */
export function createCornerCutoutPocketGeometry(
  width = 0.7,
  depth = 0.45,
  height = 0.34,
  asCavityFloor = false
): THREE.ExtrudeGeometry {
  const hwOut = width * 0.5;
  const hwIn = width * 0.34;
  const hh = depth * 0.5;

  const outer = new THREE.Shape();
  outer.moveTo(-hwIn - 0.04, -hh - 0.04);
  outer.lineTo(hwIn + 0.04, -hh - 0.04);
  outer.lineTo(hwOut + 0.04, hh + 0.04);
  outer.lineTo(-hwOut - 0.04, hh + 0.04);
  outer.closePath();

  if (!asCavityFloor) {
    const hole = new THREE.Path();
    hole.moveTo(-hwIn, -hh);
    hole.lineTo(hwIn, -hh);
    hole.lineTo(hwOut, hh);
    hole.lineTo(-hwOut, hh);
    hole.closePath();
    outer.holes.push(hole);
  }

  const d = Math.max(0.02, height - 0.016);
  const geom = new THREE.ExtrudeGeometry(outer, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -d * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Integrated stepped titanium end-link lug bridging the case edge to the curved rubber strap.
 * Total width 2.60 tapering to 2.20.
 */
export function createStrapEndLinkGeometry(
  widthTop = 2.6,
  widthEnd = 2.2,
  height = 0.38,
  depth = 0.52
): THREE.ExtrudeGeometry {
  const hwT = widthTop * 0.5;
  const hwE = widthEnd * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hwT, -hh);
  shape.lineTo(hwT, -hh);
  shape.lineTo(hwE, hh);
  shape.lineTo(-hwE, hh);
  shape.closePath();

  const innerDepth = Math.max(0.08, depth - 0.04);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: 3,
  });
  geom.translate(0, 0, -innerDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Raised sculpted trapezoidal brushed titanium lug shoulder reaching lug-to-lug 5.15 (Y = ±2.575).
 */
export function createLugHoodGeometry(
  widthTop = 2.6,
  widthEnd = 2.2,
  height = 0.56,
  depth = 0.72
): THREE.ExtrudeGeometry {
  const hwT = widthTop * 0.5;
  const hwE = widthEnd * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hwT, -hh);
  shape.lineTo(hwT, -hh);
  shape.lineTo(hwE, hh);
  shape.lineTo(-hwE, hh);
  shape.closePath();

  const innerDepth = Math.max(0.1, depth - 0.06);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.024,
    bevelSegments: 3,
  });
  geom.translate(0, 0, -innerDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Sculpted multi-angled trapezoidal crown guard wing (upper = +1, lower = -1) on right flank.
 */
export function createCrownGuardGeometry(side: 1 | -1, depth = 0.62): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const pts: [number, number][] = [
    [0.0, side * 0.36],
    [0.26, side * 0.42],
    [0.34, side * 0.64],
    [0.24, side * 0.92],
    [0.08, side * 1.02],
    [-0.12, side * 0.96],
    [-0.12, side * 0.38],
  ];
  const ordered = side === 1 ? pts : [...pts].reverse();
  ordered.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();

  const innerDepth = Math.max(0.08, depth - 0.056);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 3,
  });
  geom.translate(0, 0, -innerDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Multi-stepped circular brushed titanium inner bezel seat / ring.
 */
export function createCircularBezelGeometry(
  outerR = 2.02,
  innerR = 1.68,
  thickness = 0.22
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const depth = Math.max(0.04, thickness - 0.048);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.024,
    bevelSegments: 4,
    curveSegments: 96,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Raised octagonal brushed Grade 5 titanium top bezel frame (outer flat-to-flat = 4.40, Z +0.30..+0.70).
 */
export function createOctagonalBezelGeometry(
  outerR = 2.2,
  innerR = 1.98,
  thickness = 0.4
): THREE.ExtrudeGeometry {
  const shape = buildRefOuterOctagonShape(outerR);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const depth = Math.max(0.04, thickness - 0.056);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.028,
    bevelSegments: 3,
    curveSegments: 84,
  });
  geom.translate(0, 0, -depth * 0.5);
  normalizePlanarUVs(geom, outerR);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Domed circular sapphire crystal (radius 1.72, total thickness 0.18).
 * Outer dome rises gently from edge y=0.05 to center y=0.14; inner dome sits above hands.
 */
export function createDomedSapphireGeometry(
  radius = 1.72,
  edgeThick = 0.06,
  domeLift = 0.12
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const segs = 24;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = Math.max(0.004, t * radius);
    const y = domeLift * (1 - t * t) + edgeThick * 0.5;
    pts.push(new THREE.Vector2(r, y));
  }
  // Vertical optical gasket skirt down to -edgeThick * 0.5
  pts.push(new THREE.Vector2(radius, -edgeThick * 0.5));
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const r = Math.max(0.004, t * radius);
    const y = domeLift * 0.72 * (1 - t * t) - edgeThick * 0.5;
    pts.push(new THREE.Vector2(r, y));
  }
  const geom = new THREE.LatheGeometry(pts, 84);
  geom.rotateX(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Hexagonal socket bolt head (6 on bezel, 6 on exhibition caseback, matching reference!).
 */
export function createHexBoltGeometry(outerR = 0.095, height = 0.044): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hexHole = new THREE.Path();
  for (let i = 5; i >= 0; i--) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * outerR * 0.54;
    const y = Math.sin(a) * outerR * 0.54;
    if (i === 5) hexHole.moveTo(x, y);
    else hexHole.lineTo(x, y);
  }
  hexHole.closePath();
  shape.holes.push(hexHole);

  const depth = Math.max(0.014, height - 0.008);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Curved tapered turbine blade geometry for the signature burnt-orange 10-ray crown medallion.
 */
export function createTurbineBladeGeometry(outerR = 0.175, thickness = 0.022): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.032, -0.014);
  shape.quadraticCurveTo(outerR * 0.52, -0.022, outerR, 0.012);
  shape.quadraticCurveTo(outerR * 0.56, 0.026, 0.032, 0.016);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Creates a real extruded bevelled backing arch beneath each curved dial plaque so the
 * satin-silver `NIAPOLOR` and `DESIGNED BY / ABDELKADER BAHRI` plaques have genuine CNC thickness.
 */
export function createCurvedArcBackingGeometry(
  innerR: number,
  outerR: number,
  centerAngleRad: number,
  spanRad: number,
  thickness = 0.026,
  segments = 40
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const a0 = centerAngleRad - spanRad * 0.5;
  const a1 = centerAngleRad + spanRad * 0.5;
  shape.absarc(0, 0, outerR, a0, a1, false);
  for (let i = segments; i >= 0; i--) {
    const a = a0 + (a1 - a0) * (i / segments);
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const depth = Math.max(0.008, thickness - 0.008);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: segments,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Creates a real curved circular arch plaque segment with clean UV mapping (0..1 left-to-right)
 * so engraved dial typography (`NIAPOLOR` top & `DESIGNED BY / ABDELKADER BAHRI` bottom)
 * curves naturally inside the circular bezel just like the reference image!
 */
export function createCurvedArcPlaqueGeometry(
  innerR: number,
  outerR: number,
  centerAngleRad: number,
  spanRad: number,
  segments = 48,
  invertBottom = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = invertBottom
      ? centerAngleRad - spanRad * 0.5 + spanRad * t
      : centerAngleRad + spanRad * 0.5 - spanRad * t;
    const ca = Math.cos(a);
    const sa = Math.sin(a);

    positions.push(ca * outerR, sa * outerR, 0);
    positions.push(ca * innerR, sa * innerR, 0);

    if (invertBottom) {
      uvs.push(t, 0);
      uvs.push(t, 1);
    } else {
      uvs.push(t, 1);
      uvs.push(t, 0);
    }
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (invertBottom) {
      indices.push(a, c, b, b, c, d);
    } else {
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Circular openworked anthracite mainplate / movement holder (radius 1.62) with machined cutouts.
 */
export function createCircularMainplateGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 1.62, 0, Math.PI * 2, false);

  const cutouts: [number, number, number][] = [
    [0, -0.85, 0.52],
    [0, 0.84, 0.36],
    [-0.78, -0.18, 0.28],
    [0.74, -0.18, 0.26],
    [-0.86, 0.48, 0.22],
    [0.86, 0.48, 0.22],
  ];
  cutouts.forEach(([cx, cy, cr]) => {
    const h = new THREE.Path();
    h.absarc(cx, cy, cr, 0, Math.PI * 2, true);
    shape.holes.push(h);
  });

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 64,
  });
  geom.translate(0, 0, -0.04);
  geom.computeVertexNormals();
  return geom;
}

/**
 * X-shaped gunmetal anthracite architectural skeleton dial bridge (radius 1.64)
 * with circular lightening cutouts at Z = +0.38.
 */
export function createXSkeletonBridgeGeometry(
  outerR = 1.64,
  thickness = 0.058
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);

  // Outer perimeter ring width ~0.12; carve 4 large sector cutouts leaving bold X-shaped arms
  const angles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
  angles.forEach((a) => {
    const hole = new THREE.Path();
    const rIn = 0.42;
    const rOut = outerR - 0.14;
    const halfSpan = 0.52;
    const steps = 16;
    const a0 = a - halfSpan;
    const a1 = a + halfSpan;
    hole.moveTo(Math.cos(a0 + 0.16) * rIn, Math.sin(a0 + 0.16) * rIn);
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + (a1 - a0) * (k / steps);
      hole.lineTo(Math.cos(ang) * rOut, Math.sin(ang) * rOut);
    }
    for (let k = steps; k >= 0; k--) {
      const ang = a0 + 0.16 + (a1 - a0 - 0.32) * (k / steps);
      hole.lineTo(Math.cos(ang) * rIn, Math.sin(ang) * rIn);
    }
    hole.closePath();
    shape.holes.push(hole);
  });

  // 4 circular lightening holes inside the thick X-arms
  const armAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  armAngles.forEach((ang) => {
    const h = new THREE.Path();
    h.absarc(Math.cos(ang) * 0.96, Math.sin(ang) * 0.96, 0.085, 0, Math.PI * 2, true);
    shape.holes.push(h);
  });

  // Central bore around hand cannon pinion
  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.14, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const depth = Math.max(0.014, thickness - 0.012);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 72,
  });
  geom.translate(0, 0, -depth * 0.5);
  normalizePlanarUVs(geom, outerR);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Octagonal brushed Grade 5 titanium caseback plate (Z = -0.70 to -0.48, height 0.22)
 * with circular exhibition window opening (R = 1.28).
 */
export function createRefCasebackFrameGeometry(thickness = 0.22): THREE.ExtrudeGeometry {
  const shape = buildRefOuterOctagonShape(2.18);
  const win = new THREE.Path();
  win.absarc(0, 0, 1.28, 0, Math.PI * 2, true);
  shape.holes.push(win);
  addCornerLugCutouts(shape, 1.98, 0.62, 0.36);

  const depth = Math.max(0.06, thickness - 0.044);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.024,
    bevelSegments: 3,
    curveSegments: 72,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * UV-mapped circular dark brushed titanium engraving ring on the exhibition caseback.
 */
export function createRefCasebackFaceGeometry(outerR = 1.72, innerR = 1.29): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  const win = new THREE.Path();
  win.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(win);

  const geom = new THREE.ShapeGeometry(shape, 72);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const maxR = outerR + 0.06;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + maxR) / (maxR * 2), (pos.getY(i) + maxR) / (maxR * 2));
  }
  uv.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

/**
 * Signature 3D Extruded Burnt-Orange Stylized Twin-Ribbon "N" Arrow Emblem matching the
 * EXACT official NIAPOLOR logo across front dial, crown, strap, and exhibition rotor!
 * Uses two beveled extruded shapes in one single ExtrudeGeometry (primary bold N-arrow +
 * parallel flowing inner ribbon swoosh for unmistakable luxury depth).
 */
export function createNiapolorNEmblemGeometry(scale = 0.25, depth = 0.032): THREE.ExtrudeGeometry {
  // Primary bold italic "N" swooping seamlessly into a soaring curved arrow (↗)
  const main = new THREE.Shape();
  // Bottom-left tapered tail
  main.moveTo(-1.12, -0.8);
  // Outer left sweeping leg up to top-left crest
  main.bezierCurveTo(-0.98, -0.1, -0.76, 0.56, -0.34, 0.8);
  main.bezierCurveTo(-0.08, 0.94, 0.08, 0.72, 0.14, 0.34);
  // Bold diagonal stroke down to lower center-right valley
  main.bezierCurveTo(0.22, -0.18, 0.34, -0.46, 0.52, -0.38);
  // Rising curved arrow shaft on the right
  main.bezierCurveTo(0.68, -0.3, 0.8, 0.08, 0.88, 0.44);
  // Sharp curved arrowhead pointing top-right (↗)
  main.lineTo(0.62, 0.52);
  main.quadraticCurveTo(0.92, 0.78, 1.24, 0.88);
  main.quadraticCurveTo(1.16, 0.52, 1.1, 0.2);
  main.lineTo(0.98, 0.32);
  // Outer bottom belly sweeping back left from the arrow base
  main.bezierCurveTo(0.86, -0.36, 0.64, -0.78, 0.32, -0.82);
  main.bezierCurveTo(0.06, -0.86, -0.06, -0.44, -0.18, 0.08);
  // Inner curve rising up the diagonal back to top-left arch
  main.bezierCurveTo(-0.26, 0.42, -0.36, 0.44, -0.5, 0.24);
  // Sweeping inner return down to bottom-left point
  main.bezierCurveTo(-0.72, -0.08, -0.88, -0.48, -1.12, -0.8);
  main.closePath();

  // Secondary parallel flowing upper flame-ribbon swoosh framing the left crest
  const swoosh = new THREE.Shape();
  swoosh.moveTo(-0.92, -0.12);
  swoosh.bezierCurveTo(-0.82, 0.38, -0.56, 0.86, -0.16, 0.96);
  swoosh.bezierCurveTo(0.12, 1.02, 0.3, 0.82, 0.38, 0.48);
  swoosh.bezierCurveTo(0.24, 0.64, 0.08, 0.74, -0.14, 0.7);
  swoosh.bezierCurveTo(-0.46, 0.64, -0.72, 0.28, -0.92, -0.12);
  swoosh.closePath();

  const geom = new THREE.ExtrudeGeometry([main, swoosh], {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 24,
  });
  geom.scale(scale, scale, 1);
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Sleek openworked faceted sword-baton watch hands matching the reference image.
 */
export function createWatchHandGeometry(
  length: number,
  tail: number,
  baseWidth: number,
  tipWidth: number,
  thickness: number,
  withWindow = true
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-baseWidth * 0.38, -tail);
  shape.lineTo(baseWidth * 0.38, -tail);
  shape.lineTo(baseWidth * 0.58, 0);
  shape.lineTo(tipWidth * 0.85, length * 0.89);
  shape.lineTo(0, length);
  shape.lineTo(-tipWidth * 0.85, length * 0.89);
  shape.lineTo(-baseWidth * 0.58, 0);
  shape.closePath();

  if (withWindow && length > 0.6) {
    const w = new THREE.Path();
    w.moveTo(-baseWidth * 0.24, length * 0.14);
    w.lineTo(baseWidth * 0.24, length * 0.14);
    w.lineTo(tipWidth * 0.45, length * 0.84);
    w.lineTo(-tipWidth * 0.45, length * 0.84);
    w.closePath();
    shape.holes.push(w);
  }

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.32,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Real 3D U-shaped chamfered brushed-silver titanium tang buckle frame (matches hero shot rear!).
 */
export function createTangBuckleGeometry(width = 1.44, length = 0.78, thickness = 0.11): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const hh = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw * 0.96, hh);
  shape.lineTo(-hw * 0.96, hh);
  shape.closePath();

  const inner = new THREE.Path();
  inner.moveTo(-hw + 0.18, -hh + 0.14);
  inner.lineTo(hw - 0.18, -hh + 0.14);
  inner.lineTo(hw * 0.96 - 0.18, hh - 0.16);
  inner.lineTo(-hw * 0.96 + 0.18, hh - 0.16);
  inner.closePath();
  shape.holes.push(inner);

  const depth = Math.max(0.04, thickness - 0.024);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.014,
    bevelSegments: 3,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Solid CNC-machined Grade 5 brushed titanium folding clasp housing sized for the 2.20 strap tip.
 */
export function createDeployantClaspGeometry(
  width = 2.28,
  length = 1.24,
  thickness = 0.24
): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const hh = length * 0.5;
  const c = 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, -hh);
  shape.lineTo(hw - c, -hh);
  shape.lineTo(hw, -hh + c);
  shape.lineTo(hw, hh - c);
  shape.lineTo(hw - c, hh);
  shape.lineTo(-hw + c, hh);
  shape.lineTo(-hw, hh - c);
  shape.lineTo(-hw, -hh + c);
  shape.closePath();

  const depth = Math.max(0.08, thickness - 0.044);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.022,
    bevelSegments: 3,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Iconic metallic copper-orange (#D97A2B) Y-shaped rotor bridge with sweeping lower arc,
 * chamfered edges, and central circular hub ring (sized for 3 jewels).
 */
export function createOrangeRotorFrameGeometry(outerR = 1.22, thickness = 0.052): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const startA = -Math.PI + 0.08;
  const endA = -0.08;
  const hubR = 0.31;

  shape.absarc(0, 0, outerR, startA, endA, false);
  // Curved right shoulder sweeping cleanly into central hub
  shape.quadraticCurveTo(0.68, 0.08, Math.cos(endA) * hubR, Math.sin(endA) * hubR);
  // Upper-center crown around the hub
  shape.absarc(0, 0, hubR, endA, startA, true);
  // Curved left shoulder back out to arc
  shape.quadraticCurveTo(-0.68, 0.08, Math.cos(startA) * outerR, Math.sin(startA) * outerR);
  shape.closePath();

  // Left openworked wing cavity
  const makeWing = (a0: number, a1: number) => {
    const hole = new THREE.Path();
    const rIn = hubR + 0.09;
    const rOut = outerR - 0.1;
    const steps = 20;
    hole.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (a1 - a0) * (k / steps);
      hole.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
    }
    for (let k = steps; k >= 0; k--) {
      const a = a0 + (a1 - a0) * (k / steps);
      hole.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    }
    hole.closePath();
    shape.holes.push(hole);
  };
  makeWing(-Math.PI + 0.24, -Math.PI * 0.5 - 0.14);
  makeWing(-Math.PI * 0.5 + 0.14, -0.24);

  // Central hub bore
  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.19, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const depth = Math.max(0.016, thickness - 0.016);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 64,
  });
  geom.translate(0, 0, -depth * 0.5);
  normalizePlanarUVs(geom, outerR);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Matte black architectural rubber strap keeper loop wrapping around the overlapping strap tail.
 */
export function createStrapKeeperGeometry(outerW = 1.42, outerH = 0.34, bandLen = 0.24): THREE.ExtrudeGeometry {
  const hw = outerW * 0.5;
  const hh = outerH * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-hw + 0.09, -hh + 0.07);
  hole.lineTo(hw - 0.09, -hh + 0.07);
  hole.lineTo(hw - 0.09, hh - 0.07);
  hole.lineTo(-hw + 0.09, hh - 0.07);
  hole.closePath();
  shape.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: bandLen,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -bandLen * 0.5);
  geom.computeVertexNormals();
  return geom;
}

export function createRotorGeometry(outerR = 1.18, thickness = 0.048): {
  body: THREE.ExtrudeGeometry;
  rimWeight: THREE.ExtrudeGeometry;
} {
  const bodyShape = new THREE.Shape();
  const startA = -Math.PI + 0.05;
  const endA = -0.05;
  const innerHubR = 0.26;
  const midOuterR = outerR - 0.18;

  bodyShape.absarc(0, 0, midOuterR, startA, endA, false);
  bodyShape.absarc(0, 0, innerHubR, endA, startA, true);
  bodyShape.closePath();

  const cutouts = 4;
  const totalSpan = endA - startA - 0.34;
  const segSpan = totalSpan / cutouts;
  for (let i = 0; i < cutouts; i++) {
    const a0 = startA + 0.17 + i * segSpan + 0.045;
    const a1 = startA + 0.17 + (i + 1) * segSpan - 0.045;
    const hole = new THREE.Path();
    const rIn = innerHubR + 0.1;
    const rOut = midOuterR - 0.08;
    hole.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
    for (let k = 0; k <= 8; k++) {
      const a = a0 + (a1 - a0) * (k / 8);
      hole.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
    }
    for (let k = 8; k >= 0; k--) {
      const a = a0 + (a1 - a0) * (k / 8);
      hole.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    }
    hole.closePath();
    bodyShape.holes.push(hole);
  }

  const body = new THREE.ExtrudeGeometry(bodyShape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 48,
  });
  body.translate(0, 0, -thickness * 0.5);
  normalizePlanarUVs(body, outerR);
  body.computeVertexNormals();

  const weightShape = new THREE.Shape();
  weightShape.absarc(0, 0, outerR, startA - 0.03, endA + 0.03, false);
  weightShape.absarc(0, 0, midOuterR - 0.02, endA + 0.03, startA - 0.03, true);
  weightShape.closePath();

  const rimWeight = new THREE.ExtrudeGeometry(weightShape, {
    depth: thickness * 1.65,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.009,
    bevelSegments: 3,
    curveSegments: 56,
  });
  rimWeight.translate(0, 0, -thickness * 0.825);
  normalizePlanarUVs(rimWeight, outerR);
  rimWeight.computeVertexNormals();

  return { body, rimWeight };
}

/**
 * Matte black vulcanized rubber strap (#121212) curved downward along arc radius 3.2.
 * Width: 2.60 at lugs tapering to 2.20. Thickness: 0.45 tapering to 0.32.
 * Includes raised central carbon-weave band (+0.04) and recessed geometric side cutouts.
 */
export function createStrapHalfGeometry(
  sign: 1 | -1,
  widthTop = 2.6,
  widthEnd = 2.2,
  length = 2.9,
  centerWeaveOnly = false
): THREE.BufferGeometry {
  const segsLen = 40;
  const segsW = centerWeaveOnly ? 4 : 16;
  const thicknessTop = centerWeaveOnly ? 0.04 : 0.45;
  const thicknessEnd = centerWeaveOnly ? 0.04 : 0.32;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const radius = 3.2; // Exact specified arc radius = 3.2
  const arcSpan = length / radius;
  const startY = 2.48; // Seats flush into stepped lug hood ending at ±2.575

  const getCrossPoint = (t: number, u: number, face: 'top' | 'bot') => {
    const baseWidth = widthTop + (widthEnd - widthTop) * Math.pow(t, 0.88);
    const halfW = (centerWeaveOnly ? baseWidth * 0.44 : baseWidth) * 0.5;
    const thick = thicknessTop + (thicknessEnd - thicknessTop) * t;
    const edgeFrac = Math.abs(u * 2 - 1);

    // Recessed geometric side cutouts flanking the raised central carbon-weave band
    const railRaise = !centerWeaveOnly && edgeFrac > 0.54 ? 0.022 : 0;
    const ventCut =
      !centerWeaveOnly && edgeFrac > 0.62 && t > 0.08 && t < 0.72
        ? Math.sin(t * Math.PI * 11 - edgeFrac * 0.8) > 0.42
          ? -0.048
          : 0
        : 0;

    // Buckle adjustment slots along lower strap tail
    let holeIndent = 0;
    if (sign === -1 && !centerWeaveOnly && edgeFrac < 0.14 && t > 0.46 && t < 0.9) {
      const slotPhase = ((t - 0.46) / 0.11) % 1;
      if (slotPhase > 0.25 && slotPhase < 0.68) holeIndent = -0.075;
    }

    const arcAngle = t * arcSpan;
    const sinA = Math.sin(arcAngle);
    const cosA = Math.cos(arcAngle);
    const baseY = sign * (startY + sinA * radius);
    const baseZ = -0.14 - (1 - cosA) * radius;

    // Analytic outward perpendicular normal (+Z at t=0)
    const ny = sign * sinA;
    const nz = cosA;

    const baseThick = 0.45 + (0.32 - 0.45) * t;
    const weaveBaseZ = centerWeaveOnly ? baseThick * 0.5 + 0.002 : 0;
    const offset =
      face === 'top'
        ? weaveBaseZ + (centerWeaveOnly ? thick : thick * 0.5 + railRaise + ventCut + holeIndent)
        : weaveBaseZ - (centerWeaveOnly ? 0.01 : thick * 0.5);
    const x = (u * 2 - 1) * halfW;
    return [x, baseY + ny * offset, baseZ + nz * offset];
  };

  // Correct outward-facing CCW winding verified via cross product for BOTH sign=+1 and sign=-1:
  // sign=+1: du=+X, dt=+Y -> (+X)x(+Y)=+Z (top outward uses (a,b,c))
  // sign=-1: du=+X, dt=-Y -> (-Y)x(+X)=+Z (top outward uses (a,c,b))
  const addGrid = (face: 'top' | 'bot', flipWinding: boolean) => {
    const startIdx = positions.length / 3;
    for (let i = 0; i <= segsLen; i++) {
      const t = i / segsLen;
      for (let j = 0; j <= segsW; j++) {
        const u = j / segsW;
        positions.push(...getCrossPoint(t, u, face));
        uvs.push(u, t);
      }
    }
    const stride = segsW + 1;
    for (let i = 0; i < segsLen; i++) {
      for (let j = 0; j < segsW; j++) {
        const a = startIdx + i * stride + j;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (!flipWinding) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
  };

  addGrid('top', sign === -1);
  addGrid('bot', sign === 1);

  const stitchEdge = (u: number, flip: boolean) => {
    const startIdx = positions.length / 3;
    for (let i = 0; i <= segsLen; i++) {
      const t = i / segsLen;
      positions.push(...getCrossPoint(t, u, 'top'), ...getCrossPoint(t, u, 'bot'));
      uvs.push(0, t, 1, t);
    }
    for (let i = 0; i < segsLen; i++) {
      const a = startIdx + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (!flip) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  };

  // Left edge (u=0) faces -X; right edge (u=1) faces +X
  stitchEdge(0, sign === -1);
  stitchEdge(1, sign === 1);

  // Tip end cap (t=1) faces outward along strap tangent
  const capStart = positions.length / 3;
  for (let j = 0; j <= segsW; j++) {
    const u = j / segsW;
    positions.push(...getCrossPoint(1, u, 'top'), ...getCrossPoint(1, u, 'bot'));
    uvs.push(u, 0, u, 1);
  }
  for (let j = 0; j < segsW; j++) {
    const a = capStart + j * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (sign === 1) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export function createTourbillonCageGeometry(outerR = 0.45, thickness = 0.026): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);

  const arms = 3;
  const sector = (Math.PI * 2) / arms;
  const rIn = outerR * 0.28;
  const rOut = outerR * 0.87;
  for (let s = 0; s < arms; s++) {
    const startA = s * sector + 0.22;
    const endA = (s + 1) * sector - 0.22;
    const hole = new THREE.Path();
    hole.moveTo(Math.cos(startA + 0.08) * rIn, Math.sin(startA + 0.08) * rIn);
    const steps = 14;
    for (let k = 0; k <= steps; k++) {
      const a = startA + (endA - startA) * (k / steps);
      hole.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
    }
    for (let k = steps; k >= 0; k--) {
      const a = startA + 0.08 + (endA - startA - 0.16) * (k / steps);
      hole.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  const bore = new THREE.Path();
  bore.absarc(0, 0, outerR * 0.13, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  const depth = Math.max(0.01, thickness - 0.008);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 48,
  });
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

export function createStarChatonGeometry(
  outerR = 0.095,
  innerR = 0.052,
  thickness = 0.026,
  points = 6
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const segs = 48;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const mod = 1 + 0.08 * Math.cos(a * points);
    const r = outerR * mod;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness * 0.5);
  geom.computeVertexNormals();
  return geom;
}
