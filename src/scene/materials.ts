import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

export interface WatchMaterialLibrary {
  titaniumBlack: THREE.MeshPhysicalMaterial;
  titaniumPolished: THREE.MeshPhysicalMaterial;
  titaniumDarkBridge: THREE.MeshPhysicalMaterial;
  forgedCarbon: THREE.MeshPhysicalMaterial;
  niapolorOrange: THREE.MeshPhysicalMaterial;
  rotorCopper: THREE.MeshPhysicalMaterial;
  rhodiumBrushed: THREE.MeshPhysicalMaterial;
  rhodiumPolished: THREE.MeshPhysicalMaterial;
  cotesBridge: THREE.MeshPhysicalMaterial;
  perlageMainplate: THREE.MeshPhysicalMaterial;
  goldChampagne: THREE.MeshPhysicalMaterial;
  goldPolished: THREE.MeshPhysicalMaterial;
  tungstenRotor: THREE.MeshPhysicalMaterial;
  bluedSteel: THREE.MeshPhysicalMaterial;
  rubyJewel: THREE.MeshPhysicalMaterial;
  sapphireCrystal: THREE.MeshPhysicalMaterial;
  sapphireFlat: THREE.MeshPhysicalMaterial;
  lumeWhite: THREE.MeshStandardMaterial;
  darkFrameMetal: THREE.MeshStandardMaterial;
  rehautFace: THREE.MeshStandardMaterial;
  dialTopEngraved: THREE.MeshPhysicalMaterial;
  dialBannerEngraved: THREE.MeshPhysicalMaterial;
  dialBottomEngraved: THREE.MeshPhysicalMaterial;
  casebackEngraved: THREE.MeshPhysicalMaterial;
  casebackTopEngraved: THREE.MeshPhysicalMaterial;
  casebackBottomEngraved: THREE.MeshPhysicalMaterial;
  claspEngraved: THREE.MeshPhysicalMaterial;
  sideFlankEngraved: THREE.MeshPhysicalMaterial;
  rubberStrap: THREE.MeshStandardMaterial;
  strapWeave: THREE.MeshStandardMaterial;
  rubberStrapAccent: THREE.MeshStandardMaterial;
  gasketDark: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createWatchMaterials(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): WatchMaterialLibrary {
  const mats: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  // Brushed Grade 5 Titanium (#8C9095, metalness 0.92, roughness 0.34)
  const titaniumBlack = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#8C9095'),
      metalness: 0.92,
      roughness: 0.34,
      roughnessMap: textures.brushedMetalRoughness,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.006,
      clearcoat: 0.14,
      clearcoatRoughness: 0.28,
      envMapIntensity: 1.25,
      anisotropy: isSoftwareGl ? 0 : 0.72,
    })
  );

  // Polished Grade 5 Titanium chamfers, lug bevels, hex screw rims
  const titaniumPolished = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#b6bcc4'),
      metalness: 0.94,
      roughness: 0.16,
      clearcoat: 0.24,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.38,
    })
  );

  // Gunmetal anthracite X-shaped skeleton bridges (#3D4045, metalness 0.88, roughness 0.32)
  const titaniumDarkBridge = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#3D4045'),
      metalness: 0.88,
      roughness: 0.32,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.0045,
      envMapIntensity: 1.22,
    })
  );

  // Black Forged Carbon Ring (#161616 with subtle marbled noise)
  const forgedCarbon = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d8dadf'),
      map: textures.forgedCarbonMap,
      bumpMap: textures.forgedCarbonBump,
      bumpScale: 0.015,
      roughnessMap: textures.forgedCarbonRoughness,
      metalness: 0.28,
      roughness: 0.48,
      clearcoat: 0.56,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.92,
    })
  );

  // Signature raised NIAPOLOR burnt-orange emblem & seconds hand
  const niapolorOrange = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#E86F1E'),
      emissive: new THREE.Color('#7a2b00'),
      emissiveIntensity: 0.28,
      metalness: 0.76,
      roughness: 0.22,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.42,
    })
  );

  // Central metallic copper-orange Y-shaped rotor bridge (#D97A2B)
  const rotorCopper = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#D97A2B'),
      emissive: new THREE.Color('#5a2604'),
      emissiveIntensity: 0.14,
      metalness: 0.9,
      roughness: 0.24,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.004,
      clearcoat: 0.45,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.42,
    })
  );

  // Satin brushed silver-steel secondary gears & pinions
  const rhodiumBrushed = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#aeb4be'),
      metalness: 0.92,
      roughness: 0.25,
      roughnessMap: textures.brushedMetalRoughness,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.003,
      envMapIntensity: 1.28,
      anisotropy: isSoftwareGl ? 0 : 0.7,
    })
  );

  // Polished steel arbors, shafts & bevel accents
  const rhodiumPolished = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d2d7df'),
      metalness: 0.95,
      roughness: 0.13,
      envMapIntensity: 1.4,
    })
  );

  // Gunmetal-silver Côtes de Genève decorative bridges
  const cotesBridge = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#6e737b'),
      map: textures.cotesDeGeneveMap,
      bumpMap: textures.cotesDeGeneveBump,
      bumpScale: 0.006,
      metalness: 0.88,
      roughness: 0.3,
      envMapIntensity: 1.2,
    })
  );

  // Perlage-grained dark anthracite mainplate
  const perlageMainplate = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#4a4e56'),
      bumpMap: textures.perlageBump,
      bumpScale: 0.008,
      metalness: 0.86,
      roughness: 0.34,
      envMapIntensity: 1.15,
    })
  );

  // Layered copper/rose-gold metallic gear train (#C87A3E)
  const goldChampagne = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#C87A3E'),
      metalness: 0.92,
      roughness: 0.24,
      roughnessMap: textures.brushedMetalRoughness,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.0035,
      envMapIntensity: 1.38,
    })
  );

  // Polished copper-gold balance rim & ruby chatons
  const goldPolished = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#df914f'),
      metalness: 0.94,
      roughness: 0.15,
      envMapIntensity: 1.45,
    })
  );

  // Brushed tungsten counter-weight mass on rotor rim
  const tungstenRotor = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#5a5f68'),
      map: textures.cotesDeGeneveMap,
      bumpMap: textures.cotesDeGeneveBump,
      bumpScale: 0.006,
      metalness: 0.9,
      roughness: 0.28,
      envMapIntensity: 1.2,
    })
  );

  // Blued screws & hairspring (#2A4B7C)
  const bluedSteel = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#2A4B7C'),
      metalness: 0.92,
      roughness: 0.18,
      clearcoat: 0.42,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.4,
    })
  );

  // Purple ruby jewels (#8E1B59)
  const rubyJewel = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#8E1B59'),
      emissive: new THREE.Color('#420928'),
      emissiveIntensity: 0.34,
      metalness: 0.12,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
      envMapIntensity: 1.45,
    })
  );

  // Domed sapphire crystal (IOR 1.77, roughness 0.02, crisp see-through transmission fallback)
  const sapphireCrystal = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#dce6f2'),
      metalness: 0.0,
      roughness: 0.02,
      ior: 1.77,
      reflectivity: 0.9,
      clearcoat: 0.6,
      clearcoatRoughness: 0.03,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      envMapIntensity: 1.15,
      side: THREE.FrontSide,
    })
  );

  // Exhibition caseback sapphire crystal
  const sapphireFlat = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#dce6f2'),
      metalness: 0.0,
      roughness: 0.02,
      ior: 1.77,
      clearcoat: 0.52,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      envMapIntensity: 1.02,
      side: THREE.DoubleSide,
    })
  );

  // Warm amber-orange luminous tips (#FF9233)
  const lumeWhite = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FF9233'),
      emissive: new THREE.Color('#d95e0a'),
      emissiveIntensity: 0.48,
      metalness: 0.1,
      roughness: 0.28,
    })
  );

  // Dark metallic frame for hands & double-baton hour markers
  const darkFrameMetal = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2d3138'),
      metalness: 0.9,
      roughness: 0.28,
      envMapIntensity: 1.15,
    })
  );

  const rehautFace = reg(
    new THREE.MeshStandardMaterial({
      map: textures.rehautMap,
      transparent: true,
      metalness: 0.55,
      roughness: 0.38,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.FrontSide,
    })
  );

  // Brushed Grade 5 Titanium Engraved Plaque Materials (smooth Sobel normalMap, zero foil artifacts)
  const makeEngravedMat = (
    maps: ProceduralTextureSet['dialTopEngraving'],
    doubleSide = false,
    isTransparent = false
  ) =>
    reg(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(isTransparent ? '#14171d' : '#969aa1'),
        map: maps.map,
        normalMap: isTransparent ? null : maps.normalMap,
        normalScale: new THREE.Vector2(0.3, 0.3),
        roughnessMap: isTransparent ? null : maps.roughnessMap,
        transparent: isTransparent,
        depthWrite: !isTransparent,
        metalness: isTransparent ? 0.32 : 0.78,
        roughness: isTransparent ? 0.44 : 0.36,
        clearcoat: isTransparent ? 0 : 0.12,
        clearcoatRoughness: 0.28,
        envMapIntensity: isTransparent ? 0.6 : 1.18,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      })
    );

  const dialTopEngraved = makeEngravedMat(textures.dialTopEngraving);
  const dialBannerEngraved = makeEngravedMat(textures.dialBannerEngraving);
  const dialBottomEngraved = makeEngravedMat(textures.dialBottomEngraving);
  const casebackEngraved = makeEngravedMat(textures.casebackEngraving, false);
  const casebackTopEngraved = makeEngravedMat(textures.casebackTopEngraving, false, true);
  const casebackBottomEngraved = makeEngravedMat(textures.casebackBottomEngraving, false, true);
  const claspEngraved = makeEngravedMat(textures.claspEngraving, false);
  const sideFlankEngraved = makeEngravedMat(textures.sideFlankEngraving, false, true);

  // Matte black vulcanized rubber strap (#121212, roughness 0.85)
  const rubberStrap = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#121212'),
      roughness: 0.85,
      metalness: 0.04,
      roughnessMap: textures.strapRoughness,
      bumpMap: textures.strapBump,
      bumpScale: 0.012,
    })
  );

  // Raised central carbon-weave band on strap
  const strapWeave = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#d2d5da'),
      map: textures.carbonWeaveMap,
      bumpMap: textures.carbonWeaveBump,
      bumpScale: 0.024,
      roughness: 0.62,
      metalness: 0.22,
    })
  );

  const rubberStrapAccent = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0c0c0e'),
      roughness: 0.9,
      metalness: 0.03,
    })
  );

  // Deep dark cavity backing for trapezoidal corner cutouts & gaskets
  const gasketDark = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#08080a'),
      roughness: 0.92,
      metalness: 0.08,
    })
  );

  return {
    titaniumBlack,
    titaniumPolished,
    titaniumDarkBridge,
    forgedCarbon,
    niapolorOrange,
    rotorCopper,
    rhodiumBrushed,
    rhodiumPolished,
    cotesBridge,
    perlageMainplate,
    goldChampagne,
    goldPolished,
    tungstenRotor,
    bluedSteel,
    rubyJewel,
    sapphireCrystal,
    sapphireFlat,
    lumeWhite,
    darkFrameMetal,
    rehautFace,
    dialTopEngraved,
    dialBannerEngraved,
    dialBottomEngraved,
    casebackEngraved,
    casebackTopEngraved,
    casebackBottomEngraved,
    claspEngraved,
    sideFlankEngraved,
    rubberStrap,
    strapWeave,
    rubberStrapAccent,
    gasketDark,
    dispose: () => {
      mats.forEach((m) => m.dispose());
    },
  };
}
