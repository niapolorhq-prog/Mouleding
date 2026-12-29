import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  CAMERA_PRESETS,
  CameraPresetId,
  MECHANICAL_PARTS,
  MechanicalPartId,
  PartTelemetry,
  SubsystemsState,
} from '../types/watch';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { createWatchMaterials, WatchMaterialLibrary } from './materials';
import {
  createCaseWaistRecessGeometry,
  createCircularBezelGeometry,
  createCircularMainplateGeometry,
  createCornerCutoutPocketGeometry,
  createCrownGuardGeometry,
  createCurvedArcBackingGeometry,
  createCurvedArcPlaqueGeometry,
  createDeployantClaspGeometry,
  createDomedSapphireGeometry,
  createEscapeWheelGeometry,
  createGearGeometry,
  createHandLumeGeometry,
  createHexBoltGeometry,
  createLugHoodGeometry,
  createNiapolorNEmblemGeometry,
  createOctagonalBezelGeometry,
  createOrangeRotorFrameGeometry,
  createRefCasebackFaceGeometry,
  createRefCasebackFrameGeometry,
  createRingGeometry,
  createSpiralSpringGeometry,
  createStarChatonGeometry,
  createStrapEndLinkGeometry,
  createStrapHalfGeometry,
  createStrapKeeperGeometry,
  createTourbillonCageGeometry,
  createWatchHandGeometry,
  createXSkeletonBridgeGeometry,
} from './geometry';

interface MeshedGear {
  id: MechanicalPartId;
  mesh: THREE.Group;
  x: number;
  y: number;
  teeth: number;
  module: number;
  pitchR: number;
  ratio: number;
  phase: number;
}

interface ExplodableLayer {
  id: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
}

interface HighlightableMesh {
  mesh: THREE.Mesh;
  baseEmissive: THREE.Color;
  baseIntensity: number;
}

export interface WatchEngineCallbacks {
  onTimeUpdate: (date: Date) => void;
  onPartSelect?: (telemetry: PartTelemetry | null) => void;
  onWebGLContextLost?: () => void;
  onWebGLContextRestored?: () => void;
}

const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();
const _emissiveSelect = new THREE.Color('#f0c26c');
const _emissiveNeighbor = new THREE.Color('#5298ff');

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class WatchEngine {
  private container: HTMLElement;
  private callbacks: WatchEngineCallbacks;
  private isSoftwareGl: boolean;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;
  private raycaster = new THREE.Raycaster();

  private textures!: ProceduralTextureSet;
  private materials!: WatchMaterialLibrary;
  private geometries: THREE.BufferGeometry[] = [];
  private clonedHighlightMats: THREE.Material[] = [];
  private envMapRT: THREE.WebGLRenderTarget | null = null;
  private studioBackdropTex: THREE.CanvasTexture | null = null;

  private watchRoot = new THREE.Group();
  private layers: ExplodableLayer[] = [];
  private gears: MeshedGear[] = [];
  private pickableMeshes: THREE.Mesh[] = [];
  private partHighlightMap = new Map<MechanicalPartId, HighlightableMesh[]>();

  // Modular architectural THREE.Group references
  private caseGroup = new THREE.Group();
  private bezelGroup = new THREE.Group();
  private frontDialGroup = new THREE.Group();
  private movementGroup = new THREE.Group();
  private handsGroup = new THREE.Group();
  private sapphireGroup = new THREE.Group();
  private casebackGroup = new THREE.Group();
  private strapGroup = new THREE.Group();
  private claspGroup = new THREE.Group();

  // Animated mechanical parts
  private hourHandPivot = new THREE.Group();
  private minuteHandPivot = new THREE.Group();
  private secondHandPivot = new THREE.Group();
  private tourbillonPivot = new THREE.Group();
  private tourbillonUpperBridge = new THREE.Group();
  private balanceWheelPivot = new THREE.Group();
  private hairspringMesh!: THREE.Mesh;
  private escapeWheelMesh!: THREE.Mesh;
  private palletForkPivot = new THREE.Group();
  private mainspringMesh!: THREE.Mesh;
  private crownAssembly = new THREE.Group();
  private clutchPinionMesh!: THREE.Mesh;
  private rotorPivot = new THREE.Group();
  private strapTopGroup = new THREE.Group();
  private strapBottomGroup = new THREE.Group();
  private dialTopPlaqueMesh!: THREE.Mesh;
  private dialBottomPlaqueMesh!: THREE.Mesh;
  private sideSignatureMesh!: THREE.Mesh;
  private casebackFaceMesh!: THREE.Mesh;

  // Simulation state
  private isPlaying = true;
  private explorerMode = false;
  private speedMultiplier = 1;
  private balanceSpeedMultiplier = 1;
  private subsystems: SubsystemsState = {
    gears: true,
    tourbillon: true,
    balance: true,
    hands: true,
    rotor: true,
  };
  private targetExplode = 0;
  private currentExplode = 0;

  private virtualTimeSec = 0;
  private masterDriveAngle = 0;
  private beatPhase = 0;
  private balanceManualOffset = 0;
  private tourbillonAngle = 0;
  private escapeStepIndex = 0;
  private escapeDisplayAngle = 0;
  private escapeManualOffset = 0;
  private crownAngle = 0;
  private rotorAngle = 0.0;
  private rotorVelocity = 0.32;

  private selectedPartId: MechanicalPartId | null = null;
  private pointerDownPos = new THREE.Vector2();
  private pointerMoved = false;

  private cameraGoalPos = new THREE.Vector3();
  private cameraGoalTarget = new THREE.Vector3();
  private cameraTransitionActive = false;

  private resizeObserver: ResizeObserver | null = null;
  private frameId = 0;
  private lastTimestamp = 0;
  private lastUiSync = 0;
  private disposed = false;
  private directorActive = false;
  private projVec = new THREE.Vector3();

  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;

  constructor(container: HTMLElement, callbacks: WatchEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.callbacks.onWebGLContextLost?.();
    };
    this.boundContextRestored = () => {
      this.callbacks.onWebGLContextRestored?.();
    };
    this.boundPointerDown = (e: PointerEvent) => this.handlePointerDown(e);
    this.boundPointerUp = (e: PointerEvent) => this.handlePointerUp(e);
    this.boundPointerMove = (e: PointerEvent) => this.handlePointerMove(e);

    this.initScene();
    this.initStudioEnvironment();
    this.initLighting();
    this.initMaterials();
    this.buildWatch();
    this.syncToRealWallClock();
    this.attachEvents();
    this.startLoop();
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private registerLayer(id: string, group: THREE.Group, explodeOffset: THREE.Vector3): void {
    this.layers.push({
      id,
      group,
      basePos: group.position.clone(),
      explodeOffset,
    });
  }

  private tagPickable(obj: THREE.Object3D, partId: MechanicalPartId): void {
    const list = this.partHighlightMap.get(partId) ?? [];
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.userData.nonPickable) {
        child.userData.partId = partId;
        this.pickableMeshes.push(child);
        const stdMat = child.material as THREE.MeshStandardMaterial;
        if (stdMat && 'emissive' in stdMat) {
          list.push({
            mesh: child,
            baseEmissive: stdMat.emissive.clone(),
            baseIntensity: stdMat.emissiveIntensity ?? 0,
          });
        }
      }
    });
    this.partHighlightMap.set(partId, list);
  }

  private initScene(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0B0B0D');

    // Exact specified FOV = 34°, default camera (0, 0.5, 8.2), target (0, 0, 0)
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    const hero = CAMERA_PRESETS[0];
    this.camera.position.set(...hero.position);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    this.container.appendChild(canvas);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.65;
    this.controls.rotateSpeed = 0.85;
    this.controls.minDistance = 1.9;
    this.controls.maxDistance = 18.0;
    this.controls.target.set(...hero.target);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.cameraTransitionActive = false;
    });

    this.watchRoot.name = 'NIAPOLOR_AM01_WatchRoot';
    this.scene.add(this.watchRoot);
  }

  private initStudioEnvironment(): void {
    // Dark low-key studio RoomEnvironment via PMREMGenerator for crisp Grade 5 titanium reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this.envMapRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envMapRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Subtle radial warm amber studio glow behind the watch (#0B0B0D outer edge -> muted amber halo)
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0B0B0D';
    ctx.fillRect(0, 0, 1024, 1024);
    const g = ctx.createRadialGradient(512, 480, 40, 512, 480, 520);
    g.addColorStop(0, 'rgba(92, 52, 22, 0.42)');
    g.addColorStop(0.38, 'rgba(48, 28, 14, 0.24)');
    g.addColorStop(0.75, 'rgba(18, 14, 13, 0.08)');
    g.addColorStop(1, 'rgba(11, 11, 13, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);
    this.studioBackdropTex = new THREE.CanvasTexture(c);
    this.studioBackdropTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.studioBackdropTex;
  }

  private initLighting(): void {
    const hemi = new THREE.HemisphereLight('#d6dde8', '#2a1d14', 0.42);
    this.scene.add(hemi);

    // Key softbox light (upper-left front) for crisp brushed titanium edge speculars without blowing white
    const key = new THREE.DirectionalLight('#fff2e0', 1.85);
    key.position.set(-4.5, 5.2, 7.2);
    if (!this.isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 22;
      key.shadow.camera.left = -5;
      key.shadow.camera.right = 5;
      key.shadow.camera.top = 5;
      key.shadow.camera.bottom = -5;
      key.shadow.bias = -0.0005;
    }
    this.scene.add(key);

    // Cool steel fill light from right-front to highlight crown ridges & copper-gold gears
    const fill = new THREE.DirectionalLight('#c4d4ea', 0.95);
    fill.position.set(5.5, 1.5, 5.2);
    this.scene.add(fill);

    // Warm amber studio rim light framing the octagonal titanium silhouette from behind
    const warmRim = new THREE.DirectionalLight('#ff9a46', 1.25);
    warmRim.position.set(3.8, 2.2, -5.8);
    this.scene.add(warmRim);

    // Balanced back key for inspecting the exhibition caseback & copper-orange Y-rotor
    const backKey = new THREE.DirectionalLight('#f2f4f8', 1.45);
    backKey.position.set(-2.4, 3.0, -7.2);
    this.scene.add(backKey);

    // Subtle warm point accent deep near the tourbillon for rich internal jewel sparkle
    const tourbAccent = new THREE.PointLight('#ffaa66', 0.55, 6.0, 2);
    tourbAccent.position.set(0.0, -0.85, 1.4);
    this.scene.add(tourbAccent);
  }

  private initMaterials(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.materials = createWatchMaterials(this.textures, this.isSoftwareGl);
  }

  private buildWatch(): void {
    this.caseGroup.name = 'CaseGroup';
    this.bezelGroup.name = 'BezelGroup';
    this.frontDialGroup.name = 'FrontDialGroup';
    this.movementGroup.name = 'MovementGroup';
    this.handsGroup.name = 'HandsGroup';
    this.sapphireGroup.name = 'SapphireCrystalGroup';
    this.casebackGroup.name = 'CasebackGroup';
    this.strapGroup.name = 'StrapGroup';
    this.claspGroup.name = 'ClaspGroup';

    this.watchRoot.add(
      this.caseGroup,
      this.bezelGroup,
      this.frontDialGroup,
      this.movementGroup,
      this.handsGroup,
      this.sapphireGroup,
      this.casebackGroup,
      this.strapGroup
    );

    // Build all modular architectural layers (1 unit = 10 mm)
    this.buildCaseLayer();
    this.buildBezelLayer();
    this.buildFrontDialLayer();
    this.buildMovementLayer();
    this.buildHandsLayer();
    this.buildSapphireLayer();
    this.buildCasebackLayer();
    this.buildStrapAndClaspLayers();

    // Subtle studio floor contact shadow plane below watch
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadowMap,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(this.trackGeom(new THREE.PlaneGeometry(8.5, 5.2)), shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, -3.75, -0.85);
    this.scene.add(shadowPlane);

    // Exact specified Explode Z offsets
    this.registerLayer('case', this.caseGroup, new THREE.Vector3(0, 0, 0));
    this.registerLayer('bezel', this.bezelGroup, new THREE.Vector3(0, 0, 2.0));
    this.registerLayer('dial', this.frontDialGroup, new THREE.Vector3(0, 0, 1.2));
    this.registerLayer('movement', this.movementGroup, new THREE.Vector3(0, 0, 0.4));
    this.registerLayer('hands', this.handsGroup, new THREE.Vector3(0, 0, 1.65));
    this.registerLayer('sapphire', this.sapphireGroup, new THREE.Vector3(0, 0, 2.6));
    this.registerLayer('caseback', this.casebackGroup, new THREE.Vector3(0, 0, -1.0));
  }

  /**
   * Layer B — Recessed Chamfered Mid-Case (Z = -0.48 to +0.30, radius = 2.05)
   * with 4 deep dark trapezoidal corner cutouts (width 0.70, depth 0.45),
   * sculpted stepped lugs (width 2.60 -> 2.20, lug-to-lug 5.15),
   * left flank italic "Abdelkader Bahri", right flank crown guard & 12-ridge fluted crown.
   */
  private buildCaseLayer(): void {
    const midCaseH = 0.78; // Z = -0.48 to +0.30 -> center Z = -0.09
    const midCaseZ = -0.09;

    const midCaseGeom = this.trackGeom(createCaseWaistRecessGeometry(midCaseH));
    const midCaseMesh = new THREE.Mesh(midCaseGeom, this.materials.titaniumBlack);
    midCaseMesh.position.z = midCaseZ;
    midCaseMesh.castShadow = true;
    midCaseMesh.receiveShadow = true;
    this.caseGroup.add(midCaseMesh);

    // Subtle dark movement inner barrel liner sleeve
    const barrelLinerGeom = this.trackGeom(new THREE.CylinderGeometry(1.66, 1.66, 0.74, 72, 1, true));
    barrelLinerGeom.rotateX(Math.PI / 2);
    const barrelLiner = new THREE.Mesh(barrelLinerGeom, this.materials.gasketDark);
    barrelLiner.position.z = midCaseZ;
    this.caseGroup.add(barrelLiner);

    // 4 deep dark trapezoidal corner cutouts at 45°/135°/225°/315° (width 0.70, depth 0.45)
    const pocketFrameGeom = this.trackGeom(createCornerCutoutPocketGeometry(0.7, 0.45, 0.56, false));
    const pocketFloorGeom = this.trackGeom(createCornerCutoutPocketGeometry(0.7, 0.45, 0.14, true));
    const cornerAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
    cornerAngles.forEach((ang) => {
      const cg = new THREE.Group();
      const r = 1.96;
      cg.position.set(Math.cos(ang) * r, Math.sin(ang) * r, midCaseZ + 0.02);
      cg.rotation.z = ang - Math.PI * 0.5;

      const frame = new THREE.Mesh(pocketFrameGeom, this.materials.titaniumPolished);
      frame.castShadow = true;
      frame.receiveShadow = true;
      cg.add(frame);

      const floor = new THREE.Mesh(pocketFloorGeom, this.materials.gasketDark);
      floor.position.z = -0.18;
      cg.add(floor);

      this.caseGroup.add(cg);
    });

    // Integrated sculpted stepped lugs at 12 and 6 o'clock (width 2.60 -> 2.20, lug-to-lug 5.15 -> ±2.575)
    const lugHoodGeom = this.trackGeom(createLugHoodGeometry(2.6, 2.2, 0.5, 0.76));
    const endLinkGeom = this.trackGeom(createStrapEndLinkGeometry(2.6, 2.2, 0.34, 0.52));
    [1, -1].forEach((sign) => {
      const hood = new THREE.Mesh(lugHoodGeom, this.materials.titaniumBlack);
      hood.position.set(0, sign * 2.325, -0.06); // extends outer edge to ±2.575 (L2L = 5.15!)
      if (sign === -1) hood.rotation.z = Math.PI;
      hood.castShadow = true;
      hood.receiveShadow = true;
      this.caseGroup.add(hood);

      const endLink = new THREE.Mesh(endLinkGeom, this.materials.titaniumPolished);
      endLink.position.set(0, sign * 2.405, -0.08);
      if (sign === -1) endLink.rotation.z = Math.PI;
      this.caseGroup.add(endLink);
    });

    // Left flank (9 o'clock): recessed rectangular window with italic engraved "Abdelkader Bahri"
    const leftWindow = new THREE.Group();
    leftWindow.position.set(-2.07, 0, midCaseZ);
    leftWindow.rotation.y = -Math.PI * 0.5;
    leftWindow.rotation.z = Math.PI * 0.5;

    const plaqueBaseGeom = this.trackGeom(new THREE.BoxGeometry(1.56, 0.36, 0.06));
    const plaqueFrame = new THREE.Mesh(plaqueBaseGeom, this.materials.titaniumBlack);
    leftWindow.add(plaqueFrame);

    const recessGeom = this.trackGeom(new THREE.PlaneGeometry(1.48, 0.28));
    const sigMesh = new THREE.Mesh(recessGeom, this.materials.sideFlankEngraved);
    sigMesh.position.z = 0.032;
    this.sideSignatureMesh = sigMesh;
    leftWindow.add(sigMesh);
    this.caseGroup.add(leftWindow);

    // Right flank (3 o'clock): sculpted crown-guard wings framing the 12-ridge fluted crown
    const cgUpper = new THREE.Mesh(this.trackGeom(createCrownGuardGeometry(1, 0.62)), this.materials.titaniumBlack);
    cgUpper.position.set(2.04, 0, midCaseZ);
    cgUpper.castShadow = true;
    this.caseGroup.add(cgUpper);

    const cgLower = new THREE.Mesh(this.trackGeom(createCrownGuardGeometry(-1, 0.62)), this.materials.titaniumBlack);
    cgLower.position.set(2.04, 0, midCaseZ);
    cgLower.castShadow = true;
    this.caseGroup.add(cgLower);

    // Fluted titanium crown (radius 0.44, protrudes 0.35 past case edge, 12 ridges)
    const crownRadius = 0.44;
    const crownHeight = 0.35;
    this.crownAssembly.name = 'CrownAssembly';
    this.crownAssembly.position.set(2.2 + crownHeight * 0.5 - 0.04, 0, midCaseZ + 0.02);

    const crownTubeGeom = this.trackGeom(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 24));
    crownTubeGeom.rotateZ(Math.PI / 2);
    const crownTube = new THREE.Mesh(crownTubeGeom, this.materials.rhodiumPolished);
    crownTube.position.x = -0.18;
    this.crownAssembly.add(crownTube);

    const crownBodyGeom = this.trackGeom(new THREE.CylinderGeometry(crownRadius * 0.92, crownRadius * 0.94, crownHeight, 36));
    crownBodyGeom.rotateZ(Math.PI / 2);
    const crownBody = new THREE.Mesh(crownBodyGeom, this.materials.titaniumDarkBridge);
    crownBody.castShadow = true;
    this.crownAssembly.add(crownBody);

    // 12 precision radial grip ridges around the crown circumference
    const ridgeGeom = this.trackGeom(new THREE.BoxGeometry(crownHeight * 0.88, 0.068, 0.056));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const ridge = new THREE.Mesh(ridgeGeom, this.materials.titaniumPolished);
      ridge.position.set(0, Math.cos(a) * (crownRadius * 0.92), Math.sin(a) * (crownRadius * 0.92));
      ridge.rotation.x = a;
      this.crownAssembly.add(ridge);
    }

    // Crown end cap with recessed orange "N" emblem
    const capRingGeom = this.trackGeom(new THREE.RingGeometry(crownRadius * 0.72, crownRadius * 0.92, 36));
    capRingGeom.rotateY(Math.PI / 2);
    const capRing = new THREE.Mesh(capRingGeom, this.materials.titaniumPolished);
    capRing.position.x = crownHeight * 0.5 + 0.004;
    this.crownAssembly.add(capRing);

    const capFloorGeom = this.trackGeom(new THREE.CircleGeometry(crownRadius * 0.72, 36));
    capFloorGeom.rotateY(Math.PI / 2);
    const capFloor = new THREE.Mesh(capFloorGeom, this.materials.gasketDark);
    capFloor.position.x = crownHeight * 0.5 + 0.001;
    this.crownAssembly.add(capFloor);

    const crownNGeom = this.trackGeom(createNiapolorNEmblemGeometry(0.18, 0.02));
    crownNGeom.rotateY(Math.PI / 2);
    const crownN = new THREE.Mesh(crownNGeom, this.materials.niapolorOrange);
    crownN.position.x = crownHeight * 0.5 + 0.012;
    this.crownAssembly.add(crownN);

    this.caseGroup.add(this.crownAssembly);
  }

  /**
   * Layer C — Raised Octagonal Top Bezel Frame (Z = +0.30 to +0.70),
   * Black forged carbon ring (#161616) between R = 1.72 and R = 1.98,
   * and 6 recessed hexagonal titanium screws at R = 1.85 (i * π/3 + π/6).
   */
  private buildBezelLayer(): void {
    const bezelCenterZ = 0.5; // spans Z = +0.30 to +0.70 (height 0.40)

    // Outer octagonal titanium frame (4.40 diameter)
    const octBezelGeom = this.trackGeom(createOctagonalBezelGeometry(2.2, 1.98, 0.4));
    const octBezel = new THREE.Mesh(octBezelGeom, this.materials.titaniumBlack);
    octBezel.position.z = bezelCenterZ;
    octBezel.castShadow = true;
    octBezel.receiveShadow = true;
    this.bezelGroup.add(octBezel);

    // Black forged carbon ring inlaid between R = 1.72 and R = 1.98
    const carbonGeom = this.trackGeom(createRingGeometry(1.98, 1.72, 0.36, 0.014, 96));
    const carbonRing = new THREE.Mesh(carbonGeom, this.materials.forgedCarbon);
    carbonRing.position.z = bezelCenterZ + 0.01;
    carbonRing.receiveShadow = true;
    this.bezelGroup.add(carbonRing);

    // Thin polished inner titanium retaining lip around sapphire (R = 1.66..1.73)
    const innerLipGeom = this.trackGeom(createCircularBezelGeometry(1.735, 1.66, 0.38));
    const innerLip = new THREE.Mesh(innerLipGeom, this.materials.titaniumPolished);
    innerLip.position.z = bezelCenterZ - 0.005;
    this.bezelGroup.add(innerLip);

    // 6 recessed hexagonal titanium screws at R = 1.85 (1, 3, 5, 7, 9, 11 o'clock)
    const screwGeom = this.trackGeom(createHexBoltGeometry(0.105, 0.055));
    const socketFloorGeom = this.trackGeom(new THREE.CylinderGeometry(0.064, 0.064, 0.02, 6));
    socketFloorGeom.rotateX(Math.PI / 2);

    for (let i = 0; i < 6; i++) {
      const a = i * (Math.PI / 3) + Math.PI / 6;
      const sx = Math.cos(a) * 1.85;
      const sy = Math.sin(a) * 1.85;

      const screw = new THREE.Mesh(screwGeom, this.materials.titaniumPolished);
      screw.position.set(sx, sy, bezelCenterZ + 0.175);
      screw.rotation.z = a;
      this.bezelGroup.add(screw);

      const socket = new THREE.Mesh(socketFloorGeom, this.materials.gasketDark);
      socket.position.set(sx, sy, bezelCenterZ + 0.16);
      this.bezelGroup.add(socket);
    }
  }

  /**
   * Front Skeleton Dial (R = 1.65)
   * X-shaped gunmetal anthracite skeleton bridges (#3D4045) at Z = +0.38,
   * 12 applied double-baton hour markers at R = 1.48,
   * raised orange "N" logo above curved "NIAPOLOR" plaque at 12,
   * curved "DESIGNED BY ABDELKADER BAHRİ" plaque at 6.
   */
  private buildFrontDialLayer(): void {
    // Gunmetal anthracite X-shaped skeleton bridges with circular cutouts at Z = +0.38
    const xBridgeGeom = this.trackGeom(createXSkeletonBridgeGeometry(1.64, 0.058));
    const xBridge = new THREE.Mesh(xBridgeGeom, this.materials.titaniumDarkBridge);
    xBridge.position.z = 0.38;
    xBridge.castShadow = true;
    xBridge.receiveShadow = true;
    this.frontDialGroup.add(xBridge);

    // Chapter ring / minute track flange around inner dial wall (R = 1.54..1.66)
    const rehautGeom = this.trackGeom(new THREE.RingGeometry(1.52, 1.655, 96));
    const rehaut = new THREE.Mesh(rehautGeom, this.materials.rehautFace);
    rehaut.position.z = 0.415;
    this.frontDialGroup.add(rehaut);

    // 12 applied double-baton hour markers at R = 1.48 (dark metallic frame + amber lume tips #FF9233)
    const frameBarGeom = this.trackGeom(new THREE.BoxGeometry(0.036, 0.22, 0.032));
    const lumeBarGeom = this.trackGeom(new THREE.BoxGeometry(0.022, 0.16, 0.018));

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      // Keep 12 and 6 slightly shorter to breathe neatly alongside brand plaques
      const scaleLen = i === 0 || i === 6 ? 0.78 : 1.0;
      const mg = new THREE.Group();
      mg.position.set(Math.sin(a) * 1.48, Math.cos(a) * 1.48, 0.43);
      mg.rotation.z = -a;

      [-0.028, 0.028].forEach((offX) => {
        const frame = new THREE.Mesh(frameBarGeom, this.materials.darkFrameMetal);
        frame.position.x = offX;
        frame.scale.y = scaleLen;
        mg.add(frame);

        const lume = new THREE.Mesh(lumeBarGeom, this.materials.lumeWhite);
        lume.position.set(offX, 0, 0.012);
        lume.scale.y = scaleLen;
        mg.add(lume);
      });
      this.frontDialGroup.add(mg);
    }

    // Raised orange "N" logo at 12 o'clock above curved "NIAPOLOR" plaque
    const nLogoGeom = this.trackGeom(createNiapolorNEmblemGeometry(0.24, 0.036));
    const nLogo = new THREE.Mesh(nLogoGeom, this.materials.niapolorOrange);
    nLogo.position.set(0, 1.06, 0.44);
    nLogo.castShadow = true;
    this.frontDialGroup.add(nLogo);

    // Curved top "NIAPOLOR" plaque just below the orange "N" emblem
    const topBackingGeom = this.trackGeom(createCurvedArcBackingGeometry(0.66, 0.85, Math.PI * 0.5, 0.92, 0.026));
    const topBacking = new THREE.Mesh(topBackingGeom, this.materials.titaniumBlack);
    topBacking.position.z = 0.418;
    this.frontDialGroup.add(topBacking);

    const topPlaqueGeom = this.trackGeom(createCurvedArcPlaqueGeometry(0.665, 0.845, Math.PI * 0.5, 0.9, 48, false));
    this.dialTopPlaqueMesh = new THREE.Mesh(topPlaqueGeom, this.materials.dialTopEngraved);
    this.dialTopPlaqueMesh.position.z = 0.436;
    this.frontDialGroup.add(this.dialTopPlaqueMesh);

    // Curved bottom "DESIGNED BY / ABDELKADER BAHRİ" plaque at 6 o'clock
    const botBackingGeom = this.trackGeom(
      createCurvedArcBackingGeometry(1.29, 1.54, -Math.PI * 0.5, 0.96, 0.026)
    );
    const botBacking = new THREE.Mesh(botBackingGeom, this.materials.titaniumBlack);
    botBacking.position.z = 0.418;
    this.frontDialGroup.add(botBacking);

    const botPlaqueGeom = this.trackGeom(
      createCurvedArcPlaqueGeometry(1.295, 1.535, -Math.PI * 0.5, 0.94, 48, true)
    );
    this.dialBottomPlaqueMesh = new THREE.Mesh(botPlaqueGeom, this.materials.dialBottomEngraved);
    this.dialBottomPlaqueMesh.position.z = 0.436;
    this.frontDialGroup.add(this.dialBottomPlaqueMesh);
  }

  /**
   * Layered Mechanical Movement inside the case cavity:
   * Copper/rose-gold gears (#C87A3E) + brushed silver contrast wheels, purple ruby jewels (#8E1B59),
   * blued screws (#2A4B7C), and flying tourbillon centered at 6 o'clock (Y = -0.85).
   * All gear pairwise clearances mathematically verified non-overlapping!
   */
  private buildMovementLayer(): void {
    // Openworked anthracite perlage mainplate
    const mainplateGeom = this.trackGeom(createCircularMainplateGeometry());
    const mainplate = new THREE.Mesh(mainplateGeom, this.materials.perlageMainplate);
    mainplate.position.z = -0.06;
    mainplate.receiveShadow = true;
    this.movementGroup.add(mainplate);

    // Decorative gunmetal Côtes de Genève upper bridge
    const rearBridgeGeom = this.trackGeom(createRingGeometry(1.22, 0.72, 0.04, 0.008, 48));
    const rearBridge = new THREE.Mesh(rearBridgeGeom, this.materials.cotesBridge);
    rearBridge.position.z = -0.18;
    this.movementGroup.add(rearBridge);

    // Meshed gear train (module m = 0.021 -> exact zero-overlap pitch circle meshing!)
    const m = 0.021;
    const addGear = (
      id: MechanicalPartId,
      x: number,
      y: number,
      z: number,
      teeth: number,
      mat: THREE.Material,
      spokes = 5,
      thickness = 0.052,
      parent?: { x: number; y: number; teeth: number; ratio: number; phase: number }
    ): MeshedGear => {
      const pitchR = (m * teeth) / 2;
      const gGroup = new THREE.Group();
      gGroup.position.set(x, y, z);

      const gearGeom = this.trackGeom(createGearGeometry({ teeth, module: m, thickness, spokes }));
      const gearMesh = new THREE.Mesh(gearGeom, mat);
      gearMesh.castShadow = true;
      gearMesh.receiveShadow = true;
      gGroup.add(gearMesh);

      // Polished center arbor + ruby chaton jewel
      const arborGeom = this.trackGeom(new THREE.CylinderGeometry(0.036, 0.036, thickness + 0.04, 18));
      arborGeom.rotateX(Math.PI / 2);
      gGroup.add(new THREE.Mesh(arborGeom, this.materials.rhodiumPolished));

      const chatonGeom = this.trackGeom(createStarChatonGeometry(0.078, 0.042, 0.024, 6));
      const chaton = new THREE.Mesh(chatonGeom, this.materials.goldPolished);
      chaton.position.z = thickness * 0.5 + 0.008;
      gGroup.add(chaton);

      const rubyGeom = this.trackGeom(new THREE.CylinderGeometry(0.042, 0.042, 0.026, 20));
      rubyGeom.rotateX(Math.PI / 2);
      const ruby = new THREE.Mesh(rubyGeom, this.materials.rubyJewel);
      ruby.position.z = thickness * 0.5 + 0.012;
      gGroup.add(ruby);

      // Compute exact phase & ratio relative to parent meshing gear
      let ratio = 1;
      let phase = 0;
      if (parent) {
        ratio = -(parent.ratio * (parent.teeth / teeth));
        const ang = Math.atan2(y - parent.y, x - parent.x);
        const childToothOffset = Math.PI / teeth;
        phase = Math.PI + ang + childToothOffset - (parent.phase + (ang - parent.phase) * (-parent.teeth / teeth)) * 0;
        // Align tooth trough accurately at contact point
        phase = ang + Math.PI + Math.PI / teeth;
      }

      const entry: MeshedGear = { id, mesh: gGroup, x, y, teeth, module: m, pitchR, ratio, phase };
      gGroup.rotation.z = phase;
      this.gears.push(entry);
      this.movementGroup.add(gGroup);
      this.tagPickable(gGroup, id);
      return entry;
    };

    const center = addGear('center', 0, 0, 0.08, 32, this.materials.rhodiumBrushed, 5, 0.056);

    // Barrel wheel at 12 o'clock (copper-gold + visible coiled blued mainspring)
    const barrel = addGear('barrel', 0, 0.777, 0.02, 42, this.materials.goldChampagne, 6, 0.068, center);
    const mainspringGeom = this.trackGeom(createSpiralSpringGeometry(0.08, 0.34, 6, 0.011, 0.045, 180));
    this.mainspringMesh = new THREE.Mesh(mainspringGeom, this.materials.bluedSteel);
    this.mainspringMesh.position.set(0, 0.777, 0.024);
    this.movementGroup.add(this.mainspringMesh);

    // Winding ratchet wheel meshing with barrel (upper-right, ~1:30)
    const wAng = -Math.PI / 12;
    const winding = addGear(
      'winding',
      0 + Math.cos(wAng) * 0.714,
      0.777 + Math.sin(wAng) * 0.714,
      0.04,
      26,
      this.materials.rhodiumBrushed,
      5,
      0.05,
      barrel
    );

    // Crown intermediate wheel meshing with winding wheel (~3 o'clock)
    const ciAng = -Math.PI * 0.305;
    addGear(
      'crownInter',
      winding.x + Math.cos(ciAng) * 0.462,
      winding.y + Math.sin(ciAng) * 0.462,
      0.04,
      18,
      this.materials.goldChampagne,
      4,
      0.048,
      winding
    );

    // Crown stem clutch pinion connecting visually to 3 o'clock crown
    const clutchGeom = this.trackGeom(new THREE.CylinderGeometry(0.11, 0.11, 0.32, 16));
    clutchGeom.rotateZ(Math.PI / 2);
    this.clutchPinionMesh = new THREE.Mesh(clutchGeom, this.materials.rhodiumPolished);
    this.clutchPinionMesh.position.set(1.48, 0, -0.04);
    this.movementGroup.add(this.clutchPinionMesh);

    // Third wheel (~9:30 o'clock)
    const tAng = Math.PI * 0.9;
    const third = addGear(
      'third',
      Math.cos(tAng) * 0.63,
      Math.sin(tAng) * 0.63,
      0.03,
      28,
      this.materials.goldChampagne,
      5,
      0.05,
      center
    );

    // Fourth wheel (~8 o'clock)
    const fAng = -Math.PI * 0.655;
    addGear(
      'fourth',
      third.x + Math.cos(fAng) * 0.546,
      third.y + Math.sin(fAng) * 0.546,
      0.05,
      24,
      this.materials.rhodiumBrushed,
      5,
      0.048,
      third
    );

    // Differential wheel (~3:30 o'clock, verified clear of tourbillon & crownInter)
    const dAng = -Math.PI * 0.1;
    const diff = addGear(
      'differential',
      Math.cos(dAng) * 0.567,
      Math.sin(dAng) * 0.567,
      0.06,
      22,
      this.materials.goldChampagne,
      4,
      0.05,
      center
    );

    // Auxiliary gold wheel (~4:30 o'clock)
    const aAng = -Math.PI * 0.289;
    addGear(
      'auxGold',
      diff.x + Math.cos(aAng) * 0.42,
      diff.y + Math.sin(aAng) * 0.42,
      0.06,
      18,
      this.materials.goldPolished,
      4,
      0.046,
      diff
    );

    // Decorative blued steel screws (#2A4B7C) & purple rubies (#8E1B59) on mainplate bridges
    const screwPositions: [number, number][] = [
      [-1.12, 0.72],
      [1.12, 0.72],
      [-0.78, -0.96],
      [0.78, -0.96],
      [-0.58, 1.05],
      [0.58, 1.05],
    ];
    const bluedScrewGeom = this.trackGeom(new THREE.CylinderGeometry(0.056, 0.056, 0.036, 20));
    bluedScrewGeom.rotateX(Math.PI / 2);
    const slotGeom = this.trackGeom(new THREE.BoxGeometry(0.092, 0.014, 0.012));

    screwPositions.forEach(([sx, sy]) => {
      const sc = new THREE.Group();
      sc.position.set(sx, sy, 0.04);
      sc.add(new THREE.Mesh(bluedScrewGeom, this.materials.bluedSteel));
      const slot = new THREE.Mesh(slotGeom, this.materials.gasketDark);
      slot.position.z = 0.016;
      sc.add(slot);
      this.movementGroup.add(sc);
    });

    // Flying Tourbillon Cage centered at 6 o'clock (Y = -0.85)
    this.tourbillonPivot.name = 'FlyingTourbillon';
    this.tourbillonPivot.position.set(0, -0.85, 0.08);
    this.movementGroup.add(this.tourbillonPivot);

    const cageGeom = this.trackGeom(createTourbillonCageGeometry(0.45, 0.034));
    const lowerCage = new THREE.Mesh(cageGeom, this.materials.rhodiumPolished);
    lowerCage.position.z = -0.042;
    this.tourbillonPivot.add(lowerCage);

    this.tourbillonUpperBridge.position.z = 0.056;
    const upperCage = new THREE.Mesh(cageGeom, this.materials.rhodiumBrushed);
    this.tourbillonUpperBridge.add(upperCage);
    const topRubyGeom = this.trackGeom(new THREE.CylinderGeometry(0.058, 0.058, 0.028, 24));
    topRubyGeom.rotateX(Math.PI / 2);
    const topRuby = new THREE.Mesh(topRubyGeom, this.materials.rubyJewel);
    topRuby.position.z = 0.012;
    this.tourbillonUpperBridge.add(topRuby);
    this.tourbillonPivot.add(this.tourbillonUpperBridge);

    // 3 polished steel carriage pillars + blued screws
    const pillarGeom = this.trackGeom(new THREE.CylinderGeometry(0.024, 0.024, 0.098, 12));
    pillarGeom.rotateX(Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const p = new THREE.Mesh(pillarGeom, this.materials.rhodiumPolished);
      p.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.008);
      this.tourbillonPivot.add(p);

      const screw = new THREE.Mesh(bluedScrewGeom, this.materials.bluedSteel);
      screw.scale.setScalar(0.68);
      screw.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.078);
      this.tourbillonUpperBridge.add(screw);
    }

    // Oscillating balance wheel + blued hairspring inside cage
    this.balanceWheelPivot.position.set(0, 0, -0.005);
    const balRimGeom = this.trackGeom(createRingGeometry(0.32, 0.255, 0.032, 0.006, 48));
    this.balanceWheelPivot.add(new THREE.Mesh(balRimGeom, this.materials.goldPolished));
    const balArmGeom = this.trackGeom(new THREE.BoxGeometry(0.54, 0.026, 0.022));
    this.balanceWheelPivot.add(new THREE.Mesh(balArmGeom, this.materials.goldChampagne));
    const balArm2 = new THREE.Mesh(balArmGeom, this.materials.goldChampagne);
    balArm2.rotation.z = Math.PI / 2;
    this.balanceWheelPivot.add(balArm2);
    this.tourbillonPivot.add(this.balanceWheelPivot);

    const hsGeom = this.trackGeom(createSpiralSpringGeometry(0.052, 0.205, 5.5, 0.0065, 0.018, 160));
    this.hairspringMesh = new THREE.Mesh(hsGeom, this.materials.bluedSteel);
    this.hairspringMesh.position.z = 0.022;
    this.tourbillonPivot.add(this.hairspringMesh);

    // Club-tooth Swiss escape wheel + pallet fork
    const escGeom = this.trackGeom(createEscapeWheelGeometry(15, 0.19, 0.024));
    this.escapeWheelMesh = new THREE.Mesh(escGeom, this.materials.goldPolished);
    this.escapeWheelMesh.position.set(0.22, 0.15, -0.018);
    this.tourbillonPivot.add(this.escapeWheelMesh);

    this.palletForkPivot.position.set(0.11, 0.07, -0.018);
    const forkBarGeom = this.trackGeom(new THREE.BoxGeometry(0.13, 0.022, 0.018));
    this.palletForkPivot.add(new THREE.Mesh(forkBarGeom, this.materials.rhodiumPolished));
    this.tourbillonPivot.add(this.palletForkPivot);

    this.tagPickable(this.tourbillonPivot, 'tourbillon');
    this.tagPickable(this.balanceWheelPivot, 'balance');
    this.tagPickable(this.escapeWheelMesh, 'escape');
  }

  /**
   * Faceted skeleton dauphine hands:
   * Hour = 0.95, Minute = 1.35, Thin orange seconds = 1.45.
   * Dark metallic frames with warm amber luminous tips (#FF9233).
   * Strictly layered between front dial relief (Z=+0.47) and sapphire inner dome (Z>=+0.63).
   */
  private buildHandsLayer(): void {
    // Hour hand (length 0.95)
    this.hourHandPivot.position.z = 0.505;
    const hrGeom = this.trackGeom(createWatchHandGeometry(0.95, 0.24, 0.15, 0.068, 0.024, true));
    this.hourHandPivot.add(new THREE.Mesh(hrGeom, this.materials.darkFrameMetal));
    const hrLumeGeom = this.trackGeom(createHandLumeGeometry(0.32, 0.82, 0.066, 0.036, 0.014));
    const hrLume = new THREE.Mesh(hrLumeGeom, this.materials.lumeWhite);
    hrLume.position.z = 0.008;
    this.hourHandPivot.add(hrLume);
    this.handsGroup.add(this.hourHandPivot);

    // Minute hand (length 1.35)
    this.minuteHandPivot.position.z = 0.545;
    const minGeom = this.trackGeom(createWatchHandGeometry(1.35, 0.28, 0.13, 0.056, 0.022, true));
    this.minuteHandPivot.add(new THREE.Mesh(minGeom, this.materials.darkFrameMetal));
    const minLumeGeom = this.trackGeom(createHandLumeGeometry(0.42, 1.2, 0.056, 0.028, 0.012));
    const minLume = new THREE.Mesh(minLumeGeom, this.materials.lumeWhite);
    minLume.position.z = 0.008;
    this.minuteHandPivot.add(minLume);
    this.handsGroup.add(this.minuteHandPivot);

    // Thin orange seconds hand (length 1.45)
    this.secondHandPivot.position.z = 0.58;
    const secGeom = this.trackGeom(createWatchHandGeometry(1.45, 0.36, 0.038, 0.016, 0.014, false));
    this.secondHandPivot.add(new THREE.Mesh(secGeom, this.materials.niapolorOrange));
    this.handsGroup.add(this.secondHandPivot);

    // Center cannon pinion cap
    const capGeom = this.trackGeom(new THREE.CylinderGeometry(0.088, 0.094, 0.048, 24));
    capGeom.rotateX(Math.PI / 2);
    const cap = new THREE.Mesh(capGeom, this.materials.titaniumPolished);
    cap.position.z = 0.594;
    this.handsGroup.add(cap);
  }

  /**
   * Domed AR Sapphire Crystal (R = 1.72, total thickness 0.18, IOR 1.77, roughness 0.02).
   */
  private buildSapphireLayer(): void {
    const sapphireGeom = this.trackGeom(createDomedSapphireGeometry(1.72, 0.06, 0.12));
    const glass = new THREE.Mesh(sapphireGeom, this.materials.sapphireCrystal);
    glass.position.z = 0.65;
    glass.renderOrder = 10;
    glass.userData.nonPickable = true;
    this.sapphireGroup.add(glass);
  }

  /**
   * Layer A — Exhibition Caseback Plate (Z = -0.70 to -0.48),
   * 6 recessed hex screws at R = 1.85, engraved circular ring (EDITION 10/10),
   * top "NIAPOLOR AM-01" plaque, bottom "DESIGNED BY ABDELKADER BAHRİ" plaque,
   * rear sapphire window, and central copper-orange Y-shaped rotor bridge (#D97A2B).
   */
  private buildCasebackLayer(): void {
    const cbCenterZ = -0.59; // spans Z = -0.70 to -0.48 (height 0.22)

    const cbFrameGeom = this.trackGeom(createRefCasebackFrameGeometry(0.22));
    const cbFrame = new THREE.Mesh(cbFrameGeom, this.materials.titaniumBlack);
    cbFrame.position.z = cbCenterZ;
    cbFrame.receiveShadow = true;
    cbFrame.castShadow = true;
    this.casebackGroup.add(cbFrame);

    // Engraved dark brushed titanium circular retaining ring (faces -Z)
    const cbFaceGeom = this.trackGeom(createRefCasebackFaceGeometry(1.72, 1.29));
    this.casebackFaceMesh = new THREE.Mesh(cbFaceGeom, this.materials.casebackEngraved);
    this.casebackFaceMesh.position.z = -0.702;
    this.casebackFaceMesh.rotation.y = Math.PI;
    this.casebackGroup.add(this.casebackFaceMesh);

    // Outer top plaque: "NIAPOLOR AM-01" (faces -Z)
    const topPlaque = new THREE.Mesh(
      this.trackGeom(new THREE.PlaneGeometry(1.42, 0.36)),
      this.materials.casebackTopEngraved
    );
    topPlaque.position.set(0, 1.92, -0.705);
    topPlaque.rotation.y = Math.PI;
    this.casebackGroup.add(topPlaque);

    // Outer bottom plaque: "DESIGNED BY ABDELKADER BAHRİ" (faces -Z)
    const botPlaque = new THREE.Mesh(
      this.trackGeom(new THREE.PlaneGeometry(1.52, 0.38)),
      this.materials.casebackBottomEngraved
    );
    botPlaque.position.set(0, -1.92, -0.705);
    botPlaque.rotation.y = Math.PI;
    this.casebackGroup.add(botPlaque);

    // Rear right-flank italic "Abdelkader Bahri" signature (visible when flipped to caseback)
    const backFlankSig = new THREE.Mesh(
      this.trackGeom(new THREE.PlaneGeometry(1.24, 0.22)),
      this.materials.sideFlankEngraved
    );
    backFlankSig.position.set(-1.98, 0, -0.706);
    backFlankSig.rotation.y = Math.PI;
    backFlankSig.rotation.z = -Math.PI * 0.5;
    this.casebackGroup.add(backFlankSig);

    // 6 recessed hexagonal titanium screws at R = 1.85 matching front bezel
    const screwGeom = this.trackGeom(createHexBoltGeometry(0.105, 0.052));
    for (let i = 0; i < 6; i++) {
      const a = i * (Math.PI / 3) + Math.PI / 6;
      const screw = new THREE.Mesh(screwGeom, this.materials.titaniumPolished);
      screw.position.set(Math.cos(a) * 1.85, Math.sin(a) * 1.85, -0.688);
      screw.rotation.y = Math.PI;
      screw.rotation.z = a;
      this.casebackGroup.add(screw);
    }

    // Clear rear exhibition sapphire window (R = 1.28)
    const rearGlassGeom = this.trackGeom(new THREE.CircleGeometry(1.28, 72));
    const rearGlass = new THREE.Mesh(rearGlassGeom, this.materials.sapphireFlat);
    rearGlass.position.z = -0.676;
    rearGlass.rotation.y = Math.PI;
    rearGlass.renderOrder = 8;
    rearGlass.userData.nonPickable = true;
    this.casebackGroup.add(rearGlass);

    // Central metallic copper-orange (#D97A2B) Y-shaped rotor bridge with 3 jewels & bottom "N" logo
    this.rotorPivot.name = 'OscillatingRotor';
    this.rotorPivot.position.set(0, 0, -0.52);

    const rotorFrameGeom = this.trackGeom(createOrangeRotorFrameGeometry(1.22, 0.052));
    const rotorFrame = new THREE.Mesh(rotorFrameGeom, this.materials.rotorCopper);
    rotorFrame.castShadow = true;
    this.rotorPivot.add(rotorFrame);

    // Tungsten rim counterweight mass
    const bottomWeight = new THREE.Mesh(
      this.trackGeom(createCurvedArcBackingGeometry(1.06, 1.22, -Math.PI * 0.5, Math.PI - 0.16, 0.058, 48)),
      this.materials.tungstenRotor
    );
    bottomWeight.position.z = 0.012;
    this.rotorPivot.add(bottomWeight);

    // Central hub cap + 3 purple ruby bearing jewels
    const hubCapGeom = this.trackGeom(new THREE.CylinderGeometry(0.19, 0.19, 0.068, 32));
    hubCapGeom.rotateX(Math.PI / 2);
    this.rotorPivot.add(new THREE.Mesh(hubCapGeom, this.materials.titaniumPolished));

    const hubRubyGeom = this.trackGeom(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 18));
    hubRubyGeom.rotateX(Math.PI / 2);
    for (let j = 0; j < 3; j++) {
      const a = (j / 3) * Math.PI * 2 + Math.PI * 0.5;
      const r = new THREE.Mesh(hubRubyGeom, this.materials.rubyJewel);
      r.position.set(Math.cos(a) * 0.105, Math.sin(a) * 0.105, -0.036);
      this.rotorPivot.add(r);
    }

    // Raised orange "N" emblem at bottom of the rotor bridge (faces -Z)
    const rotorNGeom = this.trackGeom(createNiapolorNEmblemGeometry(0.24, 0.036));
    const rotorN = new THREE.Mesh(rotorNGeom, this.materials.niapolorOrange);
    rotorN.position.set(0, -0.82, -0.036);
    rotorN.rotation.y = Math.PI;
    this.rotorPivot.add(rotorN);

    this.casebackGroup.add(this.rotorPivot);
  }

  /**
   * Architectural Composite Strap & Titanium Folding Clasp:
   * Matte black vulcanized rubber (#121212, arc radius 3.2), width 2.60 -> 2.20,
   * thickness 0.45 -> 0.32, raised central carbon-weave band (+0.04), geometric side cutouts,
   * small raised orange "N" emblem near each lug, and titanium folding clasp with engraved plaque.
   */
  private buildStrapAndClaspLayers(): void {
    this.strapTopGroup.name = 'StrapTopHalf';
    this.strapBottomGroup.name = 'StrapBottomHalf';
    this.strapGroup.add(this.strapTopGroup, this.strapBottomGroup);

    [1, -1].forEach((sign) => {
      const s = sign as 1 | -1;
      const target = s === 1 ? this.strapTopGroup : this.strapBottomGroup;

      const rubberGeom = this.trackGeom(createStrapHalfGeometry(s, 2.6, 2.2, 2.9, false));
      const rubberMesh = new THREE.Mesh(rubberGeom, this.materials.rubberStrap);
      rubberMesh.castShadow = true;
      rubberMesh.receiveShadow = true;
      target.add(rubberMesh);

      const weaveGeom = this.trackGeom(createStrapHalfGeometry(s, 2.6, 2.2, 2.9, true));
      const weaveMesh = new THREE.Mesh(weaveGeom, this.materials.strapWeave);
      weaveMesh.castShadow = true;
      target.add(weaveMesh);

      // Small raised orange "N" emblem near each lug
      const strapNGeom = this.trackGeom(createNiapolorNEmblemGeometry(0.14, 0.022));
      const strapN = new THREE.Mesh(strapNGeom, this.materials.niapolorOrange);
      strapN.position.set(0, s * 2.86, 0.14);
      strapN.rotation.x = s * -0.11;
      target.add(strapN);
    });

    // Strap keeper loop near top strap tip
    const keeperGeom = this.trackGeom(createStrapKeeperGeometry(2.34, 0.44, 0.32));
    const keeper = new THREE.Mesh(keeperGeom, this.materials.rubberStrapAccent);
    keeper.position.set(0, 4.48, -1.04);
    keeper.rotation.x = 0.72;
    this.strapTopGroup.add(keeper);

    // Titanium folding clasp attached cleanly to lower strap tail
    const claspHousingGeom = this.trackGeom(createDeployantClaspGeometry(2.28, 1.24, 0.24));
    const claspHousing = new THREE.Mesh(claspHousingGeom, this.materials.titaniumBlack);
    claspHousing.castShadow = true;
    this.claspGroup.add(claspHousing);

    const claspPlaqueGeom = this.trackGeom(new THREE.PlaneGeometry(1.76, 0.96));
    const claspPlaque = new THREE.Mesh(claspPlaqueGeom, this.materials.claspEngraved);
    claspPlaque.position.z = 0.126;
    this.claspGroup.add(claspPlaque);

    this.claspGroup.position.set(0, -4.92, -1.52);
    this.claspGroup.rotation.x = -0.82;
    this.strapBottomGroup.add(this.claspGroup);
  }

  private attachEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', this.boundContextLost);
    canvas.addEventListener('webglcontextrestored', this.boundContextRestored);
    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('pointermove', this.boundPointerMove);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  private handlePointerDown(e: PointerEvent): void {
    this.pointerDownPos.set(e.clientX, e.clientY);
    this.pointerMoved = false;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.pointerDownPos.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) > 5) {
      this.pointerMoved = true;
    }
    if (!this.explorerMode || this.directorActive) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
    this.renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.pointerMoved || this.directorActive) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
    if (hits.length > 0) {
      const partId = hits[0].object.userData.partId as MechanicalPartId | undefined;
      if (partId) {
        this.selectPart(partId);
        return;
      }
    }
    if (this.selectedPartId) this.selectPart(null);
  }

  private applyHighlights(): void {
    this.partHighlightMap.forEach((items) => {
      items.forEach(({ mesh, baseEmissive, baseIntensity }) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && 'emissive' in mat) {
          mat.emissive.copy(baseEmissive);
          mat.emissiveIntensity = baseIntensity;
        }
      });
    });

    if (!this.selectedPartId) return;
    const info = MECHANICAL_PARTS[this.selectedPartId];
    const tint = (id: MechanicalPartId, color: THREE.Color, intensity: number) => {
      const items = this.partHighlightMap.get(id);
      if (!items) return;
      items.forEach(({ mesh }) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && 'emissive' in mat) {
          if (!mesh.userData.highlightCloned) {
            const clone = mat.clone();
            mesh.material = clone;
            mesh.userData.highlightCloned = true;
            this.clonedHighlightMats.push(clone);
          }
          const activeMat = mesh.material as THREE.MeshStandardMaterial;
          activeMat.emissive.copy(color);
          activeMat.emissiveIntensity = intensity;
        }
      });
    };

    info.connectedTo.forEach((nId) => tint(nId, _emissiveNeighbor, 0.25));
    tint(this.selectedPartId, _emissiveSelect, 0.55);
  }

  private emitPartTelemetry(id: MechanicalPartId): void {
    const info = MECHANICAL_PARTS[id];
    let angleDeg = 0;
    if (id === 'balance') {
      angleDeg = THREE.MathUtils.radToDeg(this.balanceWheelPivot.rotation.z);
    } else if (id === 'escape') {
      angleDeg = THREE.MathUtils.radToDeg(this.escapeWheelMesh.rotation.z);
    } else if (id === 'tourbillon') {
      angleDeg = THREE.MathUtils.radToDeg(this.tourbillonPivot.rotation.z);
    } else {
      const g = this.gears.find((item) => item.id === id);
      angleDeg = g ? THREE.MathUtils.radToDeg(g.mesh.rotation.z) : 0;
    }
    this.callbacks.onPartSelect?.({ id, angleDeg: ((angleDeg % 360) + 360) % 360, info });
  }

  public selectPart(partId: MechanicalPartId | null): void {
    this.selectedPartId = partId;
    this.applyHighlights();
    if (!partId) {
      this.callbacks.onPartSelect?.(null);
      return;
    }
    this.emitPartTelemetry(partId);
  }

  public rotatePart(partId: MechanicalPartId, deltaRadians: number): void {
    if (partId === 'balance') {
      this.balanceManualOffset += deltaRadians;
      this.balanceWheelPivot.rotation.z = Math.sin(this.beatPhase) * 1.42 + this.balanceManualOffset;
    } else if (partId === 'escape') {
      this.escapeManualOffset += deltaRadians;
      this.escapeWheelMesh.rotation.z = this.escapeDisplayAngle + this.escapeManualOffset;
    } else if (partId === 'tourbillon') {
      this.tourbillonAngle += deltaRadians;
      this.tourbillonPivot.rotation.z = this.tourbillonAngle;
    } else {
      const gear = this.gears.find((g) => g.id === partId);
      const ratio = gear ? gear.ratio : 1;
      const masterDelta = deltaRadians / (Math.abs(ratio) > 0.001 ? ratio : 1);
      this.masterDriveAngle += masterDelta;
      this.crownAngle += masterDelta * 0.65;
      this.virtualTimeSec = (this.virtualTimeSec - masterDelta * 90 + 86400) % 86400;
      this.rotorVelocity += masterDelta * 0.4;
      this.updateHandsFromTime();
      this.applyGearRotations();
      this.callbacks.onTimeUpdate(this.getVirtualDate());
    }
    if (this.selectedPartId === partId) {
      this.emitPartTelemetry(partId);
    }
  }

  public syncToRealWallClock(): void {
    const now = new Date();
    this.virtualTimeSec =
      now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
    this.updateHandsFromTime();
  }

  private updateHandsFromTime(): void {
    const sec = this.virtualTimeSec % 60;
    const quantSec = this.speedMultiplier <= 1.5 ? Math.floor(sec * 8) / 8 : sec;
    const min = (this.virtualTimeSec / 60) % 60;
    const hr = (this.virtualTimeSec / 3600) % 12;

    this.secondHandPivot.rotation.z = -(quantSec / 60) * Math.PI * 2;
    this.minuteHandPivot.rotation.z = -(min / 60) * Math.PI * 2;
    this.hourHandPivot.rotation.z = -(hr / 12) * Math.PI * 2;
  }

  public setPlaying(playing: boolean): void {
    this.isPlaying = playing;
  }

  public setExplorerMode(enabled: boolean): void {
    this.explorerMode = enabled;
    if (!enabled) {
      this.renderer.domElement.style.cursor = 'grab';
    } else if (!this.selectedPartId) {
      this.setCameraPreset('macro', false);
      this.selectPart('center');
    }
  }

  public setSpeed(multiplier: number): void {
    this.speedMultiplier = Math.max(0.1, Math.min(60, multiplier));
  }

  public setBalanceSpeed(multiplier: number): void {
    this.balanceSpeedMultiplier = Math.max(0.2, Math.min(4, multiplier));
  }

  public setSubsystems(partial: Partial<SubsystemsState>): void {
    this.subsystems = { ...this.subsystems, ...partial };
  }

  public setExplode(value: number): void {
    this.targetExplode = Math.max(0, Math.min(1, value));
  }

  public scrubCrown(deltaRadians: number): void {
    this.crownAngle += deltaRadians * 2.2;
    this.masterDriveAngle += deltaRadians * 0.55;
    this.virtualTimeSec = (this.virtualTimeSec + deltaRadians * 120 + 86400) % 86400;
    this.rotorVelocity += deltaRadians * 1.4;
    this.updateHandsFromTime();
    this.applyGearRotations();
    this.callbacks.onTimeUpdate(this.getVirtualDate());
    if (this.selectedPartId) this.emitPartTelemetry(this.selectedPartId);
  }

  public setCameraPreset(presetId: CameraPresetId, instant = false): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId) ?? CAMERA_PRESETS[0];
    this.cameraGoalPos.set(...preset.position);
    this.cameraGoalTarget.set(...preset.target);

    if (instant) {
      this.camera.position.copy(this.cameraGoalPos);
      this.controls.target.copy(this.cameraGoalTarget);
      this.controls.update();
      this.cameraTransitionActive = false;
    } else {
      this.cameraTransitionActive = true;
    }
  }

  public resetMechanism(): void {
    this.balanceManualOffset = 0;
    this.escapeManualOffset = 0;
    this.speedMultiplier = 1;
    this.balanceSpeedMultiplier = 1;
    this.subsystems = {
      gears: true,
      tourbillon: true,
      balance: true,
      hands: true,
      rotor: true,
    };
    this.isPlaying = true;
    this.syncToRealWallClock();
    if (this.selectedPartId) this.emitPartTelemetry(this.selectedPartId);
    this.callbacks.onTimeUpdate(this.getVirtualDate());
  }

  public reset(): void {
    this.targetExplode = 0;
    this.explorerMode = false;
    this.selectPart(null);
    this.resetMechanism();
    this.setCameraPreset('hero', false);
  }

  public getVirtualDate(): Date {
    const d = new Date();
    const total = ((this.virtualTimeSec % 86400) + 86400) % 86400;
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = Math.floor(total % 60);
    d.setHours(h, m, s, 0);
    return d;
  }

  private applyGearRotations(): void {
    for (let i = 0; i < this.gears.length; i++) {
      const g = this.gears[i];
      g.mesh.rotation.z = g.phase + this.masterDriveAngle * g.ratio;
    }
    this.crownAssembly.rotation.x = this.crownAngle;
    this.clutchPinionMesh.rotation.x = this.crownAngle;
    if (this.mainspringMesh) {
      const breathe = 1 + Math.sin(this.masterDriveAngle * 0.5) * 0.022;
      this.mainspringMesh.scale.set(breathe, breathe, 1);
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private stepSimulation(dt: number, nowMs: number): void {
    if (this.isPlaying) {
      const scaledDt = dt * this.speedMultiplier;

      if (this.subsystems.hands) {
        this.virtualTimeSec = (this.virtualTimeSec + scaledDt) % 86400;
        this.updateHandsFromTime();
      }

      if (this.subsystems.gears) {
        const trainAngularSpeed = 0.24 * this.speedMultiplier;
        this.masterDriveAngle -= trainAngularSpeed * dt;
        this.crownAngle += trainAngularSpeed * 0.12 * dt;
        this.applyGearRotations();
      }

      if (this.subsystems.tourbillon) {
        this.tourbillonAngle -= 0.42 * this.speedMultiplier * dt;
        this.tourbillonPivot.rotation.z = this.tourbillonAngle;
      }

      if (this.subsystems.balance) {
        const visualBeatHz =
          Math.min(8, 2.5 * Math.pow(this.speedMultiplier, 0.35)) * this.balanceSpeedMultiplier;
        this.beatPhase += dt * visualBeatHz * Math.PI * 2;
        const balanceAngle = Math.sin(this.beatPhase) * 1.42 + this.balanceManualOffset;
        this.balanceWheelPivot.rotation.z = balanceAngle;

        const hsScale = 1 + Math.sin(this.beatPhase) * 0.068;
        this.hairspringMesh.scale.set(hsScale, hsScale, 1);

        const nextStep = Math.floor(this.beatPhase / Math.PI);
        if (nextStep !== this.escapeStepIndex) {
          this.escapeStepIndex = nextStep;
          if (this.subsystems.rotor && Math.abs(this.rotorVelocity) < 0.08 && nextStep % 16 === 0) {
            this.rotorVelocity += (Math.sin(nowMs * 0.001) > 0 ? 1 : -1) * 0.045;
          }
        }
        const targetEscapeAngle = -(this.escapeStepIndex * (Math.PI * 2)) / 30;
        this.escapeDisplayAngle = THREE.MathUtils.damp(
          this.escapeDisplayAngle,
          targetEscapeAngle,
          26,
          dt
        );
        this.escapeWheelMesh.rotation.z = this.escapeDisplayAngle + this.escapeManualOffset;

        const targetFork = this.escapeStepIndex % 2 === 0 ? -0.34 : 0.34;
        this.palletForkPivot.rotation.z = THREE.MathUtils.damp(
          this.palletForkPivot.rotation.z,
          targetFork,
          30,
          dt
        );
      }
    }

    if (this.subsystems.rotor) {
      const gravityTorque = -Math.sin(this.rotorAngle) * 1.15;
      this.rotorVelocity += gravityTorque * dt;
      this.rotorVelocity *= Math.exp(-1.1 * dt);
      this.rotorAngle += this.rotorVelocity * dt;
      this.rotorPivot.rotation.z = this.rotorAngle;
    }

    this.currentExplode = THREE.MathUtils.damp(this.currentExplode, this.targetExplode, 6.2, dt);
    this.applyExplodePositions(this.currentExplode);

    if (this.cameraTransitionActive) {
      _camTargetPos.copy(this.cameraGoalPos);
      _camTargetLook.copy(this.cameraGoalTarget);

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, 5.5, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camTargetPos.y, 5.5, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camTargetPos.z, 5.5, dt);

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _camTargetLook.x, 5.5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _camTargetLook.y, 5.5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _camTargetLook.z, 5.5, dt);

      if (
        this.camera.position.distanceToSquared(_camTargetPos) < 0.0008 &&
        this.controls.target.distanceToSquared(_camTargetLook) < 0.0008
      ) {
        this.camera.position.copy(_camTargetPos);
        this.controls.target.copy(_camTargetLook);
        this.cameraTransitionActive = false;
      }
    }

    if (nowMs - this.lastUiSync > 200) {
      this.lastUiSync = nowMs;
      this.callbacks.onTimeUpdate(this.getVirtualDate());
      if (this.selectedPartId) {
        this.emitPartTelemetry(this.selectedPartId);
      }
    }
  }

  private applyExplodePositions(exp: number): void {
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      layer.group.position.set(
        layer.basePos.x + layer.explodeOffset.x * exp,
        layer.basePos.y + layer.explodeOffset.y * exp,
        layer.basePos.z + layer.explodeOffset.z * exp
      );
    }
    this.mainspringMesh.position.z = 0.024 + exp * 0.22;
    this.tourbillonUpperBridge.position.z = 0.056 + exp * 0.24;
    this.hairspringMesh.position.z = 0.022 + exp * 0.14;
    this.balanceWheelPivot.position.z = -0.005 + exp * 0.08;
    const strapPull = exp * 1.1;
    this.strapTopGroup.position.y = strapPull;
    this.strapBottomGroup.position.y = -strapPull;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  // --- Automated Cinematic Director Integration Hooks ---

  public getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public enterDirectorMode(): void {
    this.directorActive = true;
    this.selectPart(null);
    this.controls.enabled = false;
    this.cameraTransitionActive = false;
  }

  public exitDirectorMode(): void {
    this.directorActive = false;
    this.controls.enabled = true;
    this.watchRoot.rotation.set(0, 0, 0);
    this.renderer.toneMappingExposure = 0.95;
    this.speedMultiplier = 1;
    this.balanceSpeedMultiplier = 1;
    this.targetExplode = 0;
    this.currentExplode = 0;
    this.applyExplodePositions(0);
    this.restoreViewport();
    this.syncToRealWallClock();
    this.setCameraPreset('hero', true);
  }

  public setExportViewport(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
  }

  public setExportRenderMode(enabled: boolean): void {
    const front = this.materials.sapphireCrystal;
    front.clearcoat = enabled ? 0.35 : 0.6;
    front.needsUpdate = true;
  }

  public resetDirectorSimulation(): void {
    this.beatPhase = 0;
    this.escapeStepIndex = 0;
    this.escapeDisplayAngle = 0;
    this.tourbillonAngle = 0;
    this.masterDriveAngle = 0;
    this.crownAngle = 0;
    this.rotorAngle = 0;
  }

  public restoreViewport(): void {
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.handleResize();
  }

  public applyDirectorFrame(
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
  ): void {
    this.watchRoot.rotation.set(state.watchRotX, state.watchRotY, 0);
    this.renderer.toneMappingExposure = state.exposure;
    this.targetExplode = state.explode;
    this.currentExplode = state.explode;
    this.applyExplodePositions(state.explode);

    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    this.virtualTimeSec = (this.virtualTimeSec + safeDt * Math.max(1, state.gearSpeed * 1.1)) % 86400;
    this.updateHandsFromTime();

    this.masterDriveAngle -= 0.28 * state.gearSpeed * safeDt;
    this.crownAngle += 0.04 * state.gearSpeed * safeDt;
    this.applyGearRotations();

    this.tourbillonAngle -= 0.48 * Math.max(0.25, state.gearSpeed) * safeDt;
    this.tourbillonPivot.rotation.z = this.tourbillonAngle;

    this.beatPhase += safeDt * (2.6 * state.balanceSpeed) * Math.PI * 2;
    this.balanceWheelPivot.rotation.z = Math.sin(this.beatPhase) * 1.42;
    const hsScale = 1 + Math.sin(this.beatPhase) * 0.068;
    this.hairspringMesh.scale.set(hsScale, hsScale, 1);

    const nextStep = Math.floor(this.beatPhase / Math.PI);
    if (nextStep !== this.escapeStepIndex) this.escapeStepIndex = nextStep;
    const targetEscape = -(this.escapeStepIndex * (Math.PI * 2)) / 30;
    this.escapeDisplayAngle = THREE.MathUtils.damp(this.escapeDisplayAngle, targetEscape, 26, safeDt);
    this.escapeWheelMesh.rotation.z = this.escapeDisplayAngle;
    this.palletForkPivot.rotation.z = THREE.MathUtils.damp(
      this.palletForkPivot.rotation.z,
      this.escapeStepIndex % 2 === 0 ? -0.34 : 0.34,
      30,
      safeDt
    );

    this.rotorAngle = Math.sin(this.beatPhase * 0.08) * 0.55;
    this.rotorPivot.rotation.z = this.rotorAngle;

    this.camera.position.set(...state.cameraPos);
    this.controls.target.set(...state.cameraTarget);
    this.camera.lookAt(state.cameraTarget[0], state.cameraTarget[1], state.cameraTarget[2]);
    this.watchRoot.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    this.renderer.render(this.scene, this.camera);
  }

  public getPartScreenAnchor(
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
  ): { x: number; y: number } | null {
    const vec = this.projVec;
    let obj: THREE.Object3D | undefined;
    if (key === 'sapphire') obj = this.sapphireGroup;
    else if (key === 'case') obj = this.caseGroup;
    else if (key === 'rotor') obj = this.rotorPivot;
    else if (key === 'tourbillon') obj = this.tourbillonUpperBridge;
    else if (key === 'balance') obj = this.balanceWheelPivot;
    else if (key === 'escape') obj = this.escapeWheelMesh;
    else if (key === 'engravingTop') obj = this.dialTopPlaqueMesh;
    else if (key === 'engravingBottom') obj = this.dialBottomPlaqueMesh;
    else if (key === 'sideSignature') obj = this.sideSignatureMesh;
    else if (key === 'casebackEngraving') obj = this.casebackFaceMesh;
    else obj = this.gears.find((g) => g.id === key)?.mesh;

    if (!obj) return null;
    obj.getWorldPosition(vec);
    vec.project(this.camera);
    if (vec.z > 1 || vec.z < -1) return null;
    return {
      x: (vec.x * 0.5 + 0.5) * width,
      y: (-vec.y * 0.5 + 0.5) * height,
    };
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now?: number) => {
      if (this.disposed) return;
      const t = now ?? performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (t - this.lastTimestamp) / 1000));
      this.lastTimestamp = t;

      if (!this.directorActive) {
        this.stepSimulation(dt, t);
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
      }

      if (this.directorActive) {
        this.frameId = window.setTimeout(tick, 120);
      } else if (this.isSoftwareGl) {
        this.afterDraw(() => tick());
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    tick(this.lastTimestamp);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    this.resizeObserver?.disconnect();
    this.controls?.dispose();

    const canvas = this.renderer?.domElement;
    if (canvas) {
      canvas.removeEventListener('webglcontextlost', this.boundContextLost);
      canvas.removeEventListener('webglcontextrestored', this.boundContextRestored);
      canvas.removeEventListener('pointerdown', this.boundPointerDown);
      canvas.removeEventListener('pointerup', this.boundPointerUp);
      canvas.removeEventListener('pointermove', this.boundPointerMove);
      canvas.parentNode?.removeChild(canvas);
    }

    this.geometries.forEach((g) => g.dispose());
    this.clonedHighlightMats.forEach((m) => m.dispose());
    this.materials?.dispose();
    this.textures?.dispose();
    this.studioBackdropTex?.dispose();
    this.envMapRT?.dispose();
    this.renderer?.dispose();
  }
}
