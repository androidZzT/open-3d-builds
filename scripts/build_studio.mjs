#!/usr/bin/env node
/**
 * Builds the standalone Open 3D Builds Studio (index.html) at repo root.
 * Embeds the default parametric Geneva Drive STLs so it runs on GitHub Pages
 * or any local static server with zero build tools, AND supports dragging & dropping
 * any custom binary/ASCII .stl file directly in the browser!
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STL_DIR = path.join(ROOT, 'examples', 'geneva-drive', 'stl');

const stls = {
  base: fs.readFileSync(path.join(STL_DIR, '01_base_chassis_BLACK.stl')).toString('base64'),
  cap: fs.readFileSync(path.join(STL_DIR, '02_shaft_cap_BLACK_x1.stl')).toString('base64'),
  drive: fs.readFileSync(path.join(STL_DIR, '03_drive_crank_wheel_GOLD.stl')).toString('base64'),
  geneva: fs.readFileSync(path.join(STL_DIR, '04_geneva_cross_wheel_GOLD.stl')).toString('base64'),
};

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230B0D12'/%3E%3Ccircle cx='16' cy='16' r='8' fill='%23E6B85C'/%3E%3C/svg%3E" />
<title>Open 3D Builds Studio · Local 3D Print &amp; Kinematics Visualizer</title>
<style>
  :root {
    --bg: #0B0D12;
    --panel: rgba(18, 21, 28, 0.90);
    --border: rgba(255, 255, 255, 0.11);
    --gold: #E6B85C;
    --gold-soft: rgba(230, 184, 92, 0.16);
    --cyan: #38BDF8;
    --green: #10B981;
    --text: #F1F5F9;
    --muted: #94A3B8;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Noto Sans SC", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #canvas-wrap { position: fixed; inset: 0; z-index: 1; }
  canvas { display: block; width: 100%; height: 100%; }

  /* Drag-and-drop overlay */
  #drop-overlay {
    position: fixed; inset: 0; z-index: 90; display: none;
    background: rgba(11, 13, 18, 0.84); backdrop-filter: blur(8px);
    align-items: center; justify-content: center;
    border: 3px dashed var(--gold); margin: 18px; border-radius: 20px;
    pointer-events: none;
  }
  #drop-overlay.show { display: flex; }
  .drop-box { text-align: center; }
  .drop-title { font-size: 26px; font-weight: 700; color: var(--gold); }
  .drop-sub { font-size: 14px; color: var(--muted); margin-top: 8px; }

  /* Top Navigation Bar */
  .topbar {
    position: fixed; top: 0; left: 0; right: 0; height: 56px; z-index: 20;
    display: flex; align-items: center; justify-content: space-between; padding: 0 20px;
    background: linear-gradient(180deg, rgba(11,13,18,0.92) 0%, rgba(11,13,18,0.68) 100%);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 14px; letter-spacing: 0.3px; }
  .brand-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--gold); box-shadow: 0 0 10px var(--gold); }
  .brand-sub { color: var(--muted); font-weight: 500; font-size: 12px; margin-left: 2px; }

  .tabs {
    display: flex; align-items: center; gap: 4px;
    background: rgba(255,255,255,0.05); padding: 4px; border-radius: 10px;
    border: 1px solid var(--border);
  }
  .tab-btn {
    padding: 6px 16px; border: none; border-radius: 7px; cursor: pointer;
    background: transparent; color: var(--muted); font-size: 13px; font-weight: 600;
    transition: all 0.18s ease;
  }
  .tab-btn:hover { color: #fff; }
  .tab-btn.active {
    background: rgba(230, 184, 92, 0.18); color: var(--gold);
    box-shadow: inset 0 0 0 1px rgba(230, 184, 92, 0.42);
  }

  .top-actions { display: flex; align-items: center; gap: 8px; }
  .chip-btn {
    padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border);
    background: rgba(255,255,255,0.05); color: var(--text); font-size: 12px;
    cursor: pointer; transition: all 0.15s;
  }
  .chip-btn:hover { background: rgba(255,255,255,0.12); border-color: rgba(255,255,255,0.22); }
  .chip-btn.active { background: var(--gold-soft); color: var(--gold); border-color: rgba(230,184,92,0.5); }
  .chip-btn.primary { background: rgba(230,184,92,0.18); color: var(--gold); border-color: rgba(230,184,92,0.5); font-weight: 600; }

  /* Right Floating Inspector Card */
  .side-card {
    position: fixed; top: 72px; right: 20px; width: 296px; z-index: 15;
    background: var(--panel); backdrop-filter: blur(14px);
    border: 1px solid var(--border); border-radius: 14px;
    padding: 16px; box-shadow: 0 20px 48px rgba(0,0,0,0.5);
    display: flex; flex-direction: column; gap: 12px;
    max-height: calc(100vh - 180px); overflow-y: auto;
  }
  .card-title { font-size: 14px; font-weight: 700; display: flex; justify-content: space-between; align-items: center; }
  .card-sub { font-size: 12px; color: var(--muted); line-height: 1.5; }
  .sub-toggle {
    display: grid; grid-template-columns: 1fr 1fr; gap: 4px;
    background: rgba(255,255,255,0.05); padding: 3px; border-radius: 8px;
  }
  .sub-btn {
    padding: 6px 8px; border: none; border-radius: 6px; background: transparent;
    color: var(--muted); font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .sub-btn.active { background: rgba(255,255,255,0.12); color: #fff; }

  .part-row {
    display: flex; align-items: center; justify-content: space-between;
    padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.035);
    border: 1px solid rgba(255,255,255,0.06); gap: 8px;
  }
  .part-row.clickable { cursor: pointer; }
  .part-row.clickable:hover { border-color: rgba(230,184,92,0.45); background: rgba(230,184,92,0.07); }
  .part-row.step-active { border-color: var(--gold); background: rgba(230,184,92,0.12); }
  .swatch { width: 12px; height: 12px; border-radius: 3px; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.25); }
  .part-meta { flex: 1; min-width: 0; }
  .part-name { font-size: 12.5px; font-weight: 600; color: #F8FAFC; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .part-spec { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .part-eye {
    background: none; border: 1px solid var(--border); color: var(--muted);
    border-radius: 6px; padding: 3px 7px; font-size: 11px; cursor: pointer;
  }
  .part-eye.on { color: var(--gold); border-color: rgba(230,184,92,0.45); }

  .stat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .stat-pill {
    padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.06);
  }
  .stat-k { font-size: 10px; color: var(--muted); letter-spacing: 0.5px; }
  .stat-v { font-size: 13px; font-weight: 700; color: var(--green); margin-top: 2px; }
  .stat-v.gold { color: var(--gold); }

  /* Bottom Floating Control Dock */
  .dock {
    position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%); z-index: 18;
    background: rgba(15, 18, 24, 0.90); backdrop-filter: blur(14px);
    border: 1px solid var(--border); border-radius: 14px;
    padding: 10px 16px; display: flex; align-items: center; gap: 12px;
    box-shadow: 0 18px 44px rgba(0,0,0,0.58);
  }
  .dock-btn {
    padding: 7px 14px; border-radius: 8px; border: 1px solid transparent;
    background: transparent; color: var(--muted); font-size: 13px; font-weight: 600;
    cursor: pointer; transition: all 0.15s; white-space: nowrap;
  }
  .dock-btn:hover { color: #fff; background: rgba(255,255,255,0.07); }
  .dock-btn.active { background: rgba(230,184,92,0.2); color: var(--gold); border-color: rgba(230,184,92,0.45); }
  .dock-sep { width: 1px; height: 22px; background: var(--border); }
  .dock-range { width: 180px; accent-color: var(--gold); cursor: pointer; }
  .dock-label { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 62px; text-align: center; }

  /* Left Live Telemetry HUD */
  .hud-left {
    position: fixed; top: 72px; left: 20px; z-index: 15;
    background: var(--panel); backdrop-filter: blur(12px);
    border: 1px solid var(--border); border-radius: 12px;
    padding: 12px 15px; min-width: 230px;
  }
  .hud-k { font-size: 11px; color: var(--gold); letter-spacing: 1px; font-weight: 700; }
  .hud-v { font-size: 15px; font-weight: 700; margin-top: 3px; }
  .hud-s { font-size: 11.5px; color: var(--muted); margin-top: 4px; font-variant-numeric: tabular-nums; }

  .hidden { display: none !important; }
</style>

<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"
  }
}
</script>
</head>
<body>
  <div id="canvas-wrap"></div>
  <div id="drop-overlay">
    <div class="drop-box">
      <div class="drop-title" id="drop-title">Drop .STL file(s) to preview &amp; simulate printing</div>
      <div class="drop-sub" id="drop-sub">Supports binary &amp; ASCII STL · runs 100% locally in your browser</div>
    </div>
  </div>
  <input id="stl-file-input" type="file" accept=".stl" multiple class="hidden" />

  <header class="topbar">
    <div class="brand">
      <span class="brand-dot"></span>
      <span>Open 3D Builds</span>
      <span class="brand-sub" id="brand-sub">· Geneva Drive Demo</span>
    </div>

    <div class="tabs">
      <button class="tab-btn" data-tab="editor">Editor</button>
      <button class="tab-btn active" data-tab="build">Build it</button>
      <button class="tab-btn" data-tab="try">Try it</button>
    </div>

    <div class="top-actions">
      <button id="btn-import" class="chip-btn primary">+ Import STL</button>
      <button id="btn-demo" class="chip-btn hidden">↩ Geneva Demo</button>
      <button id="btn-wire" class="chip-btn">Wireframe</button>
      <button id="btn-autorot" class="chip-btn">Orbit</button>
      <button id="btn-reset" class="chip-btn">Reset</button>
      <button id="btn-lang" class="chip-btn">中文</button>
    </div>
  </header>

  <div id="hud-left" class="hud-left">
    <div id="hud-k" class="hud-k">BUILD IT · STEP 1 / 2</div>
    <div id="hud-v" class="hud-v">CoreXY Layer-by-Layer Print</div>
    <div id="hud-s" class="hud-s">0.16mm layers · Z = 0.0 / 23.0 mm · 0%</div>
  </div>

  <aside id="side-card" class="side-card"></aside>
  <div id="dock" class="dock"></div>

<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ============================================================================
// 1. EMBEDDED DEFAULT GENEVA DRIVE STLs + GENERIC BINARY/ASCII STL PARSER
// ============================================================================
const STLS = ${JSON.stringify(stls)};
const C = 44.0;
const R_CRANK = C * Math.sin(Math.PI / 4);
const DRIVE_Z = 10.5;
const GENEVA_Z = 16.75;
const CAP_TOP_Z = 25.4;

function parseSTLBuffer(arrayBuffer) {
  // Detect ASCII vs Binary STL safely
  const dv = new DataView(arrayBuffer);
  let isBinary = false;
  if (arrayBuffer.byteLength >= 84) {
    const nTris = dv.getUint32(80, true);
    if (84 + nTris * 50 === arrayBuffer.byteLength) isBinary = true;
  }
  if (isBinary) {
    const nTris = dv.getUint32(80, true);
    const pos = new Float32Array(nTris * 9);
    const nrm = new Float32Array(nTris * 9);
    let off = 84;
    for (let i = 0; i < nTris; i++) {
      const nx = dv.getFloat32(off, true), ny = dv.getFloat32(off+4, true), nz = dv.getFloat32(off+8, true);
      off += 12;
      for (let k = 0; k < 3; k++) {
        const idx = i * 9 + k * 3;
        pos[idx] = dv.getFloat32(off, true);
        pos[idx+1] = dv.getFloat32(off+4, true);
        pos[idx+2] = dv.getFloat32(off+8, true);
        nrm[idx] = nx; nrm[idx+1] = ny; nrm[idx+2] = nz;
        off += 12;
      }
      off += 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.computeBoundingBox();
    return g;
  } else {
    const text = new TextDecoder().decode(arrayBuffer);
    const verts = [];
    const re = /vertex\\s+([-+\\deE.]+)\\s+([-+\\deE.]+)\\s+([-+\\deE.]+)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
    g.computeVertexNormals();
    g.computeBoundingBox();
    return g;
  }
}

function parseBase64STL(b64) {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return parseSTLBuffer(buf);
}

const demoGeos = {
  base: parseBase64STL(STLS.base),
  cap: parseBase64STL(STLS.cap),
  drive: parseBase64STL(STLS.drive),
  geneva: parseBase64STL(STLS.geneva),
};

// ============================================================================
// 2. THREE.JS SCENE, LIGHTING & COREXY PRINTER RIG
// ============================================================================
const wrap = document.getElementById('canvas-wrap');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.24;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0B0D12');

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.5, 2500);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.49;

scene.add(new THREE.AmbientLight(0xdbeafe, 0.58));
const keyLight = new THREE.DirectionalLight(0xfff3da, 2.35);
keyLight.position.set(140, 210, 140);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
const d = 190;
keyLight.shadow.camera.left = -d; keyLight.shadow.camera.right = d;
keyLight.shadow.camera.top = d; keyLight.shadow.camera.bottom = -d;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.15);
rimLight.position.set(-150, 90, -130);
scene.add(rimLight);
const warmFill = new THREE.DirectionalLight(0xf6c46a, 0.85);
warmFill.position.set(-80, 60, 160);
scene.add(warmFill);

const printClipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);

function makePartMats(useClip = false) {
  const clips = useClip ? [printClipPlane] : [];
  return {
    black: new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.56, metalness: 0.20, clippingPlanes: clips, clipShadows: true, side: THREE.DoubleSide }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe4b34f, roughness: 0.24, metalness: 0.82, clippingPlanes: clips, clipShadows: true, side: THREE.DoubleSide }),
    custom: new THREE.MeshStandardMaterial({ color: 0xd8a84e, roughness: 0.32, metalness: 0.45, clippingPlanes: clips, clipShadows: true, side: THREE.DoubleSide }),
  };
}
const stdMats = makePartMats(false);
const printMats = makePartMats(true);
const xRayMat = new THREE.MeshPhysicalMaterial({
  color: 0x38bdf8, roughness: 0.12, metalness: 0.1, transmission: 0.72, transparent: true, opacity: 0.42, side: THREE.DoubleSide
});

const cadGrid = new THREE.GridHelper(420, 42, 0x2b3344, 0x161a23);
scene.add(cadGrid);

function makeWoodTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#3c2a1e';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const v = Math.sin(y * 0.08) * 10 + Math.sin(y * 0.31) * 5;
    ctx.fillStyle = \`rgb(\${62+v},\${43+v*0.7},\${30+v*0.5})\`;
    ctx.fillRect(0, y, 512, 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

const deskGroup = new THREE.Group();
const deskMesh = new THREE.Mesh(
  new THREE.BoxGeometry(520, 12, 340),
  new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.72, metalness: 0.05 })
);
deskMesh.position.y = -6.1;
deskMesh.receiveShadow = true;
deskGroup.add(deskMesh);
const matMesh = new THREE.Mesh(
  new THREE.BoxGeometry(190, 1.2, 130),
  new THREE.MeshStandardMaterial({ color: 0x1b262c, roughness: 0.85, metalness: 0.05 })
);
matMesh.position.y = -0.5;
matMesh.receiveShadow = true;
deskGroup.add(matMesh);
scene.add(deskGroup);

// CoreXY 3D Printer Rig
const printerGroup = new THREE.Group();
const frameMat = new THREE.MeshStandardMaterial({ color: 0x151820, roughness: 0.45, metalness: 0.65 });
const silverMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.3, metalness: 0.8 });
const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.25 });
const peiMat = new THREE.MeshStandardMaterial({ color: 0xb78b3d, roughness: 0.68, metalness: 0.32 });
const whiteBodyMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.45, metalness: 0.1 });

const pBase = new THREE.Mesh(new THREE.BoxGeometry(260, 18, 220), whiteBodyMat);
pBase.position.set(0, -10.5, 0); pBase.receiveShadow = true;
printerGroup.add(pBase);
const pSkirt = new THREE.Mesh(new THREE.BoxGeometry(256, 14, 216), frameMat);
pSkirt.position.set(0, -24, 0);
printerGroup.add(pSkirt);
const peiPlate = new THREE.Mesh(new THREE.BoxGeometry(224, 2.2, 184), peiMat);
peiPlate.position.set(0, -1.1, 0); peiPlate.receiveShadow = true;
printerGroup.add(peiPlate);

const pxOff = 122, pzOff = 102, pH = 148;
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  const col = new THREE.Mesh(new THREE.BoxGeometry(8, pH, 8), frameMat);
  col.position.set(sx * pxOff, pH / 2 - 2, sz * pzOff);
  printerGroup.add(col);
}
for (const sz of [-1, 1]) {
  const bx = new THREE.Mesh(new THREE.BoxGeometry(pxOff*2 + 8, 8, 8), frameMat);
  bx.position.set(0, pH - 2, sz * pzOff);
  printerGroup.add(bx);
}
for (const sx of [-1, 1]) {
  const bz = new THREE.Mesh(new THREE.BoxGeometry(8, 8, pzOff*2 + 8), frameMat);
  bz.position.set(sx * pxOff, pH - 2, 0);
  printerGroup.add(bz);
}
const screenBezel = new THREE.Mesh(new THREE.BoxGeometry(44, 16, 4), frameMat);
screenBezel.position.set(0, -16, 111); screenBezel.rotation.x = -0.25;
printerGroup.add(screenBezel);
const screenGlow = new THREE.Mesh(new THREE.BoxGeometry(36, 10, 1), new THREE.MeshBasicMaterial({ color: 0x10b981 }));
screenGlow.position.set(0, -16, 113.2); screenGlow.rotation.x = -0.25;
printerGroup.add(screenGlow);

const spoolGroup = new THREE.Group();
spoolGroup.add(new THREE.Mesh(new THREE.TorusGeometry(26, 6, 12, 32), new THREE.MeshStandardMaterial({ color: 0xe6b85c, roughness: 0.3, metalness: 0.7 })));
const spoolHub = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 12, 24), frameMat);
spoolHub.rotation.x = Math.PI / 2;
spoolGroup.add(spoolHub);
spoolGroup.position.set(-72, 92, -112);
printerGroup.add(spoolGroup);

const gantryGroup = new THREE.Group();
const gantryRod = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, pxOff*2 - 8, 16), silverMat);
gantryRod.rotation.z = Math.PI / 2;
gantryGroup.add(gantryRod);
for (const sx of [-1, 1]) {
  const truck = new THREE.Mesh(new THREE.BoxGeometry(12, 14, 16), redMat);
  truck.position.set(sx * (pxOff - 6), 0, 0);
  gantryGroup.add(truck);
}
const toolhead = new THREE.Group();
const thBody = new THREE.Mesh(new THREE.BoxGeometry(20, 26, 20), whiteBodyMat);
thBody.position.y = 14; toolhead.add(thBody);
const thFan = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 2, 20), frameMat);
thFan.rotation.x = Math.PI / 2; thFan.position.set(0, 14, 10.5); toolhead.add(thFan);
const thNozzle = new THREE.Mesh(
  new THREE.ConeGeometry(2.5, 6, 16),
  new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xff5a00, emissiveIntensity: 0.65, metalness: 0.9, roughness: 0.2 })
);
thNozzle.rotation.x = Math.PI; thNozzle.position.y = 1.5; toolhead.add(thNozzle);
gantryGroup.add(toolhead);
printerGroup.add(gantryGroup);
scene.add(printerGroup);

const dualPlatesGroup = new THREE.Group();
for (const sx of [-1, 1]) {
  const pl = new THREE.Mesh(new THREE.BoxGeometry(156, 2.5, 146), new THREE.MeshStandardMaterial({ color: 0x262b36, roughness: 0.72, metalness: 0.25 }));
  pl.position.set(sx * 88, -1.25, 0);
  dualPlatesGroup.add(pl);
}
scene.add(dualPlatesGroup);

// ============================================================================
// 3. DEMO GENEVA ROOT + CUSTOM USER-IMPORTED STL ROOT
// ============================================================================
const demoRoot = new THREE.Group();
demoRoot.rotation.x = -Math.PI / 2;
scene.add(demoRoot);

function makeMesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
const parts = {
  base: makeMesh(demoGeos.base, stdMats.black),
  drive: makeMesh(demoGeos.drive, stdMats.gold),
  geneva: makeMesh(demoGeos.geneva, stdMats.gold),
  cap1: makeMesh(demoGeos.cap, stdMats.black),
  cap2: makeMesh(demoGeos.cap, stdMats.black),
};
Object.values(parts).forEach(m => demoRoot.add(m));

const overlayGroup = new THREE.Group();
const pinOrbitRing = new THREE.Mesh(
  new THREE.RingGeometry(R_CRANK - 0.55, R_CRANK + 0.55, 72),
  new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
);
pinOrbitRing.position.set(-C/2, 0, 23.9);
overlayGroup.add(pinOrbitRing);
const lockArcRing = new THREE.Mesh(
  new THREE.RingGeometry(17.7, 18.5, 64, 1, 50 * Math.PI/180, 260 * Math.PI/180),
  new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
);
lockArcRing.position.set(-C/2, 0, 23.95);
overlayGroup.add(lockArcRing);
demoRoot.add(overlayGroup);

// Custom imported STL container (Z-up CAD space mapped to Y-up)
const customRoot = new THREE.Group();
customRoot.rotation.x = -Math.PI / 2;
customRoot.visible = false;
scene.add(customRoot);
let customItems = []; // { name, mesh, tris, size:[x,y,z], basePos:[x,y,z], visible }
let customMaxZ = 25;

// ============================================================================
// 4. KINEMATICS, SOUND & I18N
// ============================================================================
let audioCtx = null;
let soundEnabled = false;
function playClickSound() {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.032);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.start(now); osc.stop(now + 0.04);
  } catch {}
}

let driveAngle = -0.35;
let lastLockState = false;
function computeGenevaAngle(thetaDrive) {
  const twoPi = Math.PI * 2;
  const k = Math.floor((thetaDrive + Math.PI) / twoPi);
  const local = thetaDrive - k * twoPi;
  let localG = 0, isLocked = true;
  if (local >= -Math.PI/4 && local <= Math.PI/4) {
    const px = -C + R_CRANK * Math.cos(local);
    const py = R_CRANK * Math.sin(local);
    localG = Math.atan2(py, px) - Math.PI;
    while (localG < -Math.PI) localG += twoPi;
    while (localG > Math.PI) localG -= twoPi;
    isLocked = false;
  } else if (local > Math.PI/4) {
    localG = -Math.PI/4;
  } else {
    localG = Math.PI/4;
  }
  return { angle: localG - k * (Math.PI / 2), isLocked };
}

const state = {
  lang: 'en',            // 'en' | 'zh'
  mode: 'demo',          // 'demo' | 'custom'
  tab: 'build',          // 'editor' | 'build' | 'try'
  buildSub: 'steps',     // 'steps' | 'parts'
  buildStep: 1,          // 1 = Print, 2 = Assemble
  buildProgress: 0.0,
  buildPlaying: true,
  tryScene: 'drive',     // 'drive' | 'explode' | 'xray'
  tryPlaying: true,
  rpm: 36,
  dir: 1,
  explodeAmt: 0.0,
  explodeTarget: 0.0,
  wireframe: false,
  autoRotate: false,
  visible: { base: true, drive: true, geneva: true, cap1: true, cap2: true },
};

const T = (en, zh) => (state.lang === 'zh' ? zh : en);

const PRINT_LAYOUT = {
  base:   { x: -38, y: -12, z: 0 },
  cap1:   { x: -70, y: 54,  z: 0 },
  cap2:   { x: -42, y: 54,  z: 0 },
  drive:  { x: 60,  y: -30, z: 0 },
  geneva: { x: 56,  y: 44,  z: 0 },
};
const PLATES_LAYOUT = {
  base:   { x: -88, y: -14, z: 0 },
  cap1:   { x: -106, y: 46, z: 0 },
  cap2:   { x: -70,  y: 46, z: 0 },
  drive:  { x: 56,  y: -18, z: 0 },
  geneva: { x: 118, y: 24,  z: 0 },
};

function setCameraPreset(pos, target) {
  camera.position.set(pos[0], pos[1], pos[2]);
  controls.target.set(target[0], target[1], target[2]);
  controls.update();
}

function resetCameraForCurrentView() {
  if (state.tab === 'editor') {
    setCameraPreset([0, 125, 165], [0, 12, 0]);
  } else if (state.tab === 'build') {
    if (state.buildSub === 'parts' && state.mode === 'demo') setCameraPreset([32, 275, 275], [32, 0, 4]);
    else if (state.buildStep === 1) setCameraPreset([190, 180, 268], [22, 34, 0]);
    else setCameraPreset([45, 130, 175], [8, 20, 0]);
  } else {
    if (state.tryScene === 'explode') setCameraPreset([70, 130, 185], [0, 32, 0]);
    else setCameraPreset([0, 125, 155], [0, 14, 0]);
  }
}

function applyMaterials() {
  const useClip = (state.tab === 'build' && state.buildSub === 'steps' && state.buildStep === 1);
  const mSet = useClip ? printMats : stdMats;
  const isXray = (state.tab === 'try' && state.tryScene === 'xray');

  parts.base.material = mSet.black;
  parts.cap1.material = mSet.black;
  parts.cap2.material = mSet.black;
  parts.drive.material = mSet.gold;
  parts.geneva.material = isXray ? xRayMat : mSet.gold;

  for (const item of customItems) {
    item.mesh.material = isXray ? xRayMat : mSet.custom;
  }
  for (const m of [stdMats.black, stdMats.gold, stdMats.custom, printMats.black, printMats.gold, printMats.custom]) {
    m.wireframe = state.wireframe;
  }
}

// Import arbitrary user .STL file(s)
async function handleSTLFiles(fileList) {
  const files = Array.from(fileList).filter(f => f.name.toLowerCase().endsWith('.stl'));
  if (!files.length) return;
  while (customRoot.children.length) customRoot.remove(customRoot.children[0]);
  customItems = [];
  customMaxZ = 10;

  // Arrange imported STLs neatly centered on PEI plate (Z=0 flat!)
  let cursorX = 0;
  const loaded = [];
  for (const f of files) {
    const buf = await f.arrayBuffer();
    const g = parseSTLBuffer(buf);
    const bb = g.boundingBox;
    const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
    const cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2;
    g.translate(-cx, -cy, -bb.min.z); // center XY, ground Z=0
    g.computeBoundingBox();
    loaded.push({ name: f.name, geo: g, sx, sy, sz, tris: g.attributes.position.count / 3 });
  }
  const totalW = loaded.reduce((acc, it) => acc + it.sx, 0) + Math.max(0, loaded.length - 1) * 12;
  cursorX = -totalW / 2;
  for (const it of loaded) {
    const x = cursorX + it.sx / 2;
    cursorX += it.sx + 12;
    const mesh = makeMesh(it.geo, stdMats.custom);
    mesh.position.set(x, 0, 0);
    customRoot.add(mesh);
    customItems.push({ name: it.name, mesh, tris: it.tris, size: [it.sx, it.sy, it.sz], basePos: [x, 0, 0], visible: true });
    customMaxZ = Math.max(customMaxZ, it.sz);
  }
  state.mode = 'custom';
  state.tab = 'build';
  state.buildSub = 'steps';
  state.buildStep = 1;
  state.buildProgress = 0;
  state.buildPlaying = true;
  applyMaterials();
  updateUI();
  resetCameraForCurrentView();
}

function updateUI() {
  document.getElementById('brand-sub').textContent = state.mode === 'demo'
    ? T('· Geneva Drive Showcase', '· 黑金透视日内瓦间歇齿轮')
    : \`· \${customItems.length} \${T('Custom STL(s)', '个自定义 STL')}\`;
  document.getElementById('btn-import').textContent = T('+ Import STL', '+ 导入 STL');
  document.getElementById('btn-demo').textContent = T('↩ Geneva Demo', '↩ 返回日内瓦示例');
  document.getElementById('btn-demo').classList.toggle('hidden', state.mode === 'demo');
  document.getElementById('btn-wire').textContent = T('Wireframe', '线框');
  document.getElementById('btn-autorot').textContent = T('Orbit', '自动旋转');
  document.getElementById('btn-reset').textContent = T('Reset', '重置视角');
  document.getElementById('btn-lang').textContent = state.lang === 'zh' ? 'EN' : '中文';

  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  document.getElementById('btn-wire').classList.toggle('active', state.wireframe);
  document.getElementById('btn-autorot').classList.toggle('active', state.autoRotate);

  const side = document.getElementById('side-card');
  const dock = document.getElementById('dock');

  if (state.tab === 'editor') {
    if (state.mode === 'demo') {
      document.getElementById('hud-k').textContent = 'EDITOR · MESH INSPECTOR';
      document.getElementById('hud-v').textContent = T('5/5 Watertight · Zero Collisions', '5/5 水密封闭 · 零碰撞');
      document.getElementById('hud-s').textContent = T('5,480 tris · ~66.6g PLA · 360° verified', '5,480 三角面 · 约 66.6g PLA · 360° 已校验');
      side.innerHTML = \`
        <div class="card-title"><span>\${T('Parts (5)', '零件列表 (5 件)')}</span><span style="color:var(--green);font-size:11px">\${T('0 open edges', '0 开放边')}</span></div>
        <div class="stat-grid">
          <div class="stat-pill"><div class="stat-k">\${T('CENTER / STEP', '中心距 / 步进')}</div><div class="stat-v gold">44mm / 90°</div></div>
          <div class="stat-pill"><div class="stat-k">\${T('MIN CLEARANCE', '最小运动间隙')}</div><div class="stat-v">0.345 mm</div></div>
        </div>
        \${[
          ['base', '#262b36', T('01 Matte Black Chassis', '01 哑光黑底座'), '126×82×23mm · 45.8g'],
          ['drive', '#e4b34f', T('03 Silk Gold Drive Wheel', '03 丝绸金主驱轮'), 'Ø72×12.4mm · 14.0g'],
          ['geneva', '#e4b34f', T('04 Silk Gold Geneva Wheel', '04 丝绸金十字轮'), 'Ø63.6×6.0mm · 6.3g'],
          ['cap1', '#262b36', T('02 Left Shaft Cap', '02 左轴锁止帽'), 'Ø15.2×7.2mm · 0.3g'],
          ['cap2', '#262b36', T('02 Right Shaft Cap', '02 右轴锁止帽'), 'Ø15.2×7.2mm · 0.3g'],
        ].map(([k, col, nm, sp]) => \`
          <div class="part-row">
            <span class="swatch" style="background:\${col}"></span>
            <div class="part-meta"><div class="part-name">\${nm}</div><div class="part-spec">\${sp}</div></div>
            <button class="part-eye \${state.visible[k]?'on':''}" data-eye="\${k}">\${state.visible[k]?T('Show','显示'):T('Hide','隐藏')}</button>
          </div>
        \`).join('')}
      \`;
      side.querySelectorAll('[data-eye]').forEach(btn => {
        btn.onclick = () => { state.visible[btn.dataset.eye] = !state.visible[btn.dataset.eye]; updateUI(); };
      });
    } else {
      const totalT = customItems.reduce((a, b) => a + b.tris, 0);
      document.getElementById('hud-k').textContent = 'EDITOR · CUSTOM STL';
      document.getElementById('hud-v').textContent = \`\${customItems.length} \${T('Imported Mesh(es)', '个导入网格')}\`;
      document.getElementById('hud-s').textContent = \`\${totalT.toLocaleString()} tris · Max Z = \${customMaxZ.toFixed(1)} mm\`;
      side.innerHTML = \`
        <div class="card-title"><span>\${T('Imported STL Parts', '导入的 STL 零件')}</span></div>
        \${customItems.map((it, idx) => \`
          <div class="part-row">
            <span class="swatch" style="background:#d8a84e"></span>
            <div class="part-meta"><div class="part-name">\${it.name}</div><div class="part-spec">\${it.size.map(v=>v.toFixed(1)).join('×')}mm · \${it.tris.toLocaleString()} tris</div></div>
            <button class="part-eye \${it.visible?'on':''}" data-ceye="\${idx}">\${it.visible?T('Show','显示'):T('Hide','隐藏')}</button>
          </div>
        \`).join('')}
      \`;
      side.querySelectorAll('[data-ceye]').forEach(btn => {
        btn.onclick = () => { const i = Number(btn.dataset.ceye); customItems[i].visible = !customItems[i].visible; updateUI(); };
      });
    }
    dock.classList.add('hidden');
  } else if (state.tab === 'build') {
    const showDual = state.mode === 'demo';
    side.innerHTML = \`
      \${showDual ? \`
      <div class="sub-toggle">
        <button class="sub-btn \${state.buildSub==='steps'?'active':''}" id="bs-steps">\${T('Steps · Print', 'Steps 打印拼装')}</button>
        <button class="sub-btn \${state.buildSub==='parts'?'active':''}" id="bs-parts">\${T('Parts · Plates', 'Parts 双盘排板')}</button>
      </div>\` : ''}
      \${(state.buildSub === 'steps' || !showDual) ? \`
        <div class="card-title"><span>\${T('Build Simulation', '制造与拼装流程')}</span><span style="color:var(--gold);font-size:11px">\${showDual ? '2 Steps' : '1 Step'}</span></div>
        <div class="part-row clickable \${state.buildStep===1?'step-active':''}" id="pick-step1">
          <span class="swatch" style="background:var(--gold)"></span>
          <div class="part-meta"><div class="part-name">\${T('Step 1 · CoreXY Layer Print', 'Step 1 · 逐层 3D 打印')}</div><div class="part-spec">\${T('Real clipping-plane layer growth', 'CoreXY 逐层生长 · 全免支撑')}</div></div>
        </div>
        \${showDual ? \`
        <div class="part-row clickable \${state.buildStep===2?'step-active':''}" id="pick-step2">
          <span class="swatch" style="background:var(--green)"></span>
          <div class="part-meta"><div class="part-name">\${T('Step 2 · Snap-Fit Assembly', 'Step 2 · 30 秒免胶水拼装')}</div><div class="part-spec">\${T('Drive → Geneva → Dual Shaft Caps', '主驱轮 → 十字轮 → 双轴帽压入')}</div></div>
        </div>\` : ''}
        <div class="card-sub">\${T('Scrub the timeline below to inspect any layer height, or drop your own .STL file anywhere on the window.', '拖动下方进度条可查看任意打印层高，或直接把任意 .STL 文件拖进窗口模拟打印。')}</div>
      \` : \`
        <div class="card-title"><span>\${T('Dual-Plate Slicing Plan', '2 盘分色切片方案')}</span><span style="color:var(--green);font-size:11px">\${T('Zero AMS Waste', '零换色废料')}</span></div>
        <div class="stat-grid">
          <div class="stat-pill"><div class="stat-k">\${T('TOTAL FILAMENT', '整套总耗材')}</div><div class="stat-v gold">~66.6 g</div></div>
          <div class="stat-pill"><div class="stat-k">\${T('SLICING', '切片推荐')}</div><div class="stat-v">0.16mm No Sup</div></div>
        </div>
        <div class="part-row"><span class="swatch" style="background:#262b36"></span><div class="part-meta"><div class="part-name">Plate 1 · Matte PLA-CF Black</div><div class="part-spec">Chassis ×1 + Caps ×2 · ~46.4g</div></div></div>
        <div class="part-row"><span class="swatch" style="background:#e4b34f"></span><div class="part-meta"><div class="part-name">Plate 2 · Silk PLA Gold</div><div class="part-spec">Drive ×1 + Geneva ×1 · ~20.3g</div></div></div>
        <div class="card-sub">\${T('Print walls Outer/Inner, 3 walls, 20% gyroid infill. Zero supports required on Bambu A1/P1/X1 or Prusa.', '推荐外壁先外后内，3 墙 20% 螺旋填充，全免支撑打印。')}</div>
      \`}
    \`;
    if (showDual) {
      side.querySelector('#bs-steps').onclick = () => { state.buildSub = 'steps'; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
      side.querySelector('#bs-parts').onclick = () => { state.buildSub = 'parts'; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
    }
    if (state.buildSub === 'steps' || !showDual) {
      side.querySelector('#pick-step1').onclick = () => { state.buildStep = 1; state.buildProgress = 0; state.buildPlaying = true; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
      const s2 = side.querySelector('#pick-step2');
      if (s2) s2.onclick = () => { state.buildStep = 2; state.buildProgress = 0; state.buildPlaying = true; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
      dock.classList.remove('hidden');
      dock.innerHTML = \`
        <button class="dock-btn active" id="d-play">\${state.buildPlaying ? T('⏸ Pause', '⏸ 暂停') : T('▶ Play', '▶ 播放')}</button>
        <input class="dock-range" id="d-prog" type="range" min="0" max="1000" value="\${Math.round(state.buildProgress*1000)}" />
        <span class="dock-label" id="d-pct">\${Math.round(state.buildProgress*100)}%</span>
        <div class="dock-sep"></div>
        <button class="dock-btn" id="d-restart">↺ \${T('Restart', '重播')}</button>
        \${showDual ? \`<button class="dock-btn" id="d-next">\${state.buildStep===1 ? T('Next: Assemble →', '下一步：拼装 →') : T('← Back to Print', '← 回看打印')}</button>\` : ''}
      \`;
      dock.querySelector('#d-play').onclick = () => { state.buildPlaying = !state.buildPlaying; updateUI(); };
      dock.querySelector('#d-prog').oninput = (e) => { state.buildProgress = Number(e.target.value)/1000; state.buildPlaying = false; updateUI(); };
      dock.querySelector('#d-restart').onclick = () => { state.buildProgress = 0; state.buildPlaying = true; updateUI(); };
      const dn = dock.querySelector('#d-next');
      if (dn) dn.onclick = () => { state.buildStep = state.buildStep===1 ? 2 : 1; state.buildProgress = 0; state.buildPlaying = true; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
    } else {
      dock.classList.add('hidden');
    }
  } else {
    side.innerHTML = \`
      <div class="card-title"><span>\${T('Try it · Interactive Stage', 'Try it · 交互物理舞台')}</span><span style="color:var(--cyan);font-size:11px">\${T('Live Sim', '实时仿真')}</span></div>
      \${state.mode === 'custom' ? \`
        <div class="card-sub">\${T('Inspecting your imported STL(s) on the studio workbench. Switch to X-Ray or Explode to review multi-part spacing.', '正在木桌舞台预览导入的 STL，可切换透视或分层展开查看间距。')}</div>
      \` : state.tryScene === 'drive' ? \`
        <div class="card-sub">\${T('Exact 4-slot Geneva kinematics: 90° pin-driven index, 270° crescent-locked dwell with zero play.', '严格按 4 槽日内瓦运动学方程驱动：前 90° 拨销步进，后 270° 月牙锁止零晃动。')}</div>
        <div class="stat-grid">
          <div class="stat-pill"><div class="stat-k">\${T('DRIVE SPEED', '主轮转速')}</div><div class="stat-v gold" id="st-rpm">\${state.rpm} RPM</div></div>
          <div class="stat-pill"><div class="stat-k">\${T('WHEEL STATE', '十字轮状态')}</div><div class="stat-v" id="st-lock">\${T('Locked', '锁止停顿')}</div></div>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="chip-btn" style="flex:1" id="btn-step90">⚡ \${T('Step +90°', '步进一格 (+90°)')}</button>
          <button class="chip-btn" id="btn-dir">\${state.dir>0 ? T('↻ CW', '↻ 顺时针') : T('↺ CCW', '↺ 逆时针')}</button>
        </div>
        <button class="chip-btn \${soundEnabled?'active':''}" id="btn-sfx">\${soundEnabled ? T('🔊 Click SFX: ON', '🔊 机械咔哒声：开') : T('🔇 Click SFX: OFF', '🔇 机械咔哒声：关')}</button>
      \` : state.tryScene === 'explode' ? \`
        <div class="card-sub">\${T('Explode all 5 glue-free parts vertically to inspect coaxial shafts and tolerances.', '一键分层查看 5 个免胶水零件的同轴叠层关系。')}</div>
        <div style="display:flex;gap:8px;">
          <button class="chip-btn" style="flex:1" id="btn-ex-open">⬆ \${T('Explode', '全部展开')}</button>
          <button class="chip-btn" style="flex:1" id="btn-ex-close">⬇ \${T('Assemble', '一键装回')}</button>
        </div>
      \` : \`
        <div class="card-sub">\${T('Translucent Geneva wheel reveals the cyan pin orbit and emerald 270° crescent locking arc.', '半透明十字轮高亮青色拨销轨迹圆与绿色 270° 月牙锁止弧。')}</div>
      \`}
    \`;
    if (state.mode === 'demo' && state.tryScene === 'drive') {
      side.querySelector('#btn-step90').onclick = () => {
        state.tryPlaying = false;
        const target = driveAngle + Math.PI * 2 * state.dir;
        const start = driveAngle, t0 = performance.now();
        function animStep(now) {
          const p = Math.min(1, (now - t0) / 750);
          const ease = p < 0.5 ? 2*p*p : 1 - Math.pow(-2*p+2, 2)/2;
          driveAngle = start + (target - start) * ease;
          if (p < 1) requestAnimationFrame(animStep);
        }
        requestAnimationFrame(animStep);
        updateUI();
      };
      side.querySelector('#btn-dir').onclick = () => { state.dir *= -1; updateUI(); };
      side.querySelector('#btn-sfx').onclick = () => { soundEnabled = !soundEnabled; playClickSound(); updateUI(); };
    } else if (state.mode === 'demo' && state.tryScene === 'explode') {
      side.querySelector('#btn-ex-open').onclick = () => { state.explodeTarget = 1.0; };
      side.querySelector('#btn-ex-close').onclick = () => { state.explodeTarget = 0.0; };
    }

    dock.classList.remove('hidden');
    dock.innerHTML = \`
      <button class="dock-btn \${state.tryScene==='drive'?'active':''}" id="ts-drive">\${T('Drive', '驱动转动')}</button>
      <button class="dock-btn \${state.tryScene==='explode'?'active':''}" id="ts-explode">\${T('Explode', '分层拆装')}</button>
      <button class="dock-btn \${state.tryScene==='xray'?'active':''}" id="ts-xray">\${T('X-Ray Lock', '锁止透视')}</button>
      <div class="dock-sep"></div>
      \${state.tryScene === 'explode' ? \`
        <span class="dock-label">\${T('Spread', '拆解度')}</span>
        <input class="dock-range" id="d-ex" type="range" min="0" max="100" value="\${Math.round(state.explodeTarget*100)}" />
      \` : \`
        <button class="dock-btn active" id="d-tplay">\${state.tryPlaying ? '⏸' : '▶'}</button>
        <input class="dock-range" id="d-rpm" type="range" min="8" max="110" value="\${state.rpm}" />
        <span class="dock-label">\${state.rpm} rpm</span>
      \`}
    \`;
    dock.querySelector('#ts-drive').onclick = () => { state.tryScene='drive'; state.explodeTarget=0; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
    dock.querySelector('#ts-explode').onclick = () => { state.tryScene='explode'; state.explodeTarget=1; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
    dock.querySelector('#ts-xray').onclick = () => { state.tryScene='xray'; state.explodeTarget=0; state.tryPlaying=true; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
    if (state.tryScene === 'explode') {
      dock.querySelector('#d-ex').oninput = (e) => { state.explodeTarget = Number(e.target.value)/100; };
    } else {
      dock.querySelector('#d-tplay').onclick = () => { state.tryPlaying = !state.tryPlaying; updateUI(); };
      dock.querySelector('#d-rpm').oninput = (e) => { state.rpm = Number(e.target.value); updateUI(); };
    }
  }
}

// Header & Drag-Drop Events
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.onclick = () => {
    state.tab = btn.dataset.tab;
    if (state.tab === 'build') { state.buildProgress = 0; state.buildPlaying = true; }
    applyMaterials(); updateUI(); resetCameraForCurrentView();
  };
});
document.getElementById('btn-import').onclick = () => document.getElementById('stl-file-input').click();
document.getElementById('stl-file-input').onchange = (e) => { handleSTLFiles(e.target.files); e.target.value = ''; };
document.getElementById('btn-demo').onclick = () => { state.mode = 'demo'; state.tab = 'build'; state.buildStep = 1; state.buildProgress = 0; state.buildPlaying = true; applyMaterials(); updateUI(); resetCameraForCurrentView(); };
document.getElementById('btn-wire').onclick = () => { state.wireframe = !state.wireframe; applyMaterials(); updateUI(); };
document.getElementById('btn-autorot').onclick = () => { state.autoRotate = !state.autoRotate; controls.autoRotate = state.autoRotate; controls.autoRotateSpeed = 1.6; updateUI(); };
document.getElementById('btn-reset').onclick = () => resetCameraForCurrentView();
document.getElementById('btn-lang').onclick = () => { state.lang = state.lang === 'en' ? 'zh' : 'en'; updateUI(); };

const dropEl = document.getElementById('drop-overlay');
window.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('show'); });
window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) dropEl.classList.remove('show'); });
window.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('show'); handleSTLFiles(e.dataTransfer.files); });

// ============================================================================
// 5. ANIMATION LOOP
// ============================================================================
function easeOutCubic(t) { return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3); }
function lerp(a, b, t) { return a + (b - a) * t; }

let prevTime = performance.now();
function updateScene(dt) {
  const isDemo = (state.mode === 'demo');
  demoRoot.visible = isDemo;
  customRoot.visible = !isDemo;

  cadGrid.visible = (state.tab === 'editor' || (state.tab === 'build' && state.buildSub === 'parts' && isDemo));
  printerGroup.visible = (state.tab === 'build' && (state.buildSub === 'steps' || !isDemo) && state.buildStep === 1);
  dualPlatesGroup.visible = (state.tab === 'build' && state.buildSub === 'parts' && isDemo);
  deskGroup.visible = (state.tab === 'try' || (state.tab === 'build' && state.buildSub === 'steps' && state.buildStep === 2 && isDemo));
  overlayGroup.visible = (isDemo && state.tab === 'try' && state.tryScene === 'xray');

  if (isDemo) {
    for (const [k, m] of Object.entries(parts)) m.visible = (state.tab === 'editor') ? state.visible[k] : true;
  } else {
    for (const it of customItems) it.mesh.visible = (state.tab === 'editor') ? it.visible : true;
  }

  if (!isDemo) {
    // Custom STL mode
    if (state.tab === 'build') {
      if (state.buildPlaying) {
        state.buildProgress += dt * 0.085;
        if (state.buildProgress >= 1.0) state.buildProgress = 0.0;
      }
      const p = state.buildProgress;
      const curZ = Math.max(0.2, p * (customMaxZ + 0.4));
      printClipPlane.constant = curZ;
      const tFast = p * 90;
      gantryGroup.position.set(0, curZ, Math.cos(tFast * 1.9) * 32);
      toolhead.position.set(Math.sin(tFast * 2.7) * 44, 0, 0);
      spoolGroup.rotation.z -= dt * 1.4;
      for (const it of customItems) it.mesh.position.set(it.basePos[0], it.basePos[1], 0);
      const pct = Math.round(p * 100);
      document.getElementById('hud-k').textContent = 'BUILD IT · CUSTOM STL';
      document.getElementById('hud-v').textContent = T('CoreXY Layer-by-Layer Print', 'CoreXY 逐层打印自定义 STL');
      document.getElementById('hud-s').textContent = \`Z = \${curZ.toFixed(1)} / \${customMaxZ.toFixed(1)} mm · \${pct}%\`;
      const sl = document.getElementById('d-prog'), lbl = document.getElementById('d-pct');
      if (sl) sl.value = Math.round(p * 1000);
      if (lbl) lbl.textContent = pct + '%';
    } else {
      state.explodeAmt += (state.explodeTarget - state.explodeAmt) * Math.min(1, dt * 6.5);
      customItems.forEach((it, idx) => {
        it.mesh.position.set(it.basePos[0], it.basePos[1], state.explodeAmt * idx * 24);
      });
    }
    return;
  }

  // Demo Geneva Drive mode
  if (state.tab === 'editor') {
    const g = computeGenevaAngle(driveAngle);
    parts.base.position.set(0, 0, 0); parts.base.rotation.set(0, 0, 0);
    parts.drive.position.set(-C/2, 0, DRIVE_Z); parts.drive.rotation.set(0, 0, driveAngle);
    parts.geneva.position.set(C/2, 0, GENEVA_Z); parts.geneva.rotation.set(0, 0, g.angle);
    parts.cap1.position.set(-C/2, 0, CAP_TOP_Z); parts.cap1.rotation.set(Math.PI, 0, 0);
    parts.cap2.position.set(C/2, 0, CAP_TOP_Z); parts.cap2.rotation.set(Math.PI, 0, 0);
  } else if (state.tab === 'build') {
    if (state.buildSub === 'parts') {
      for (const [k, lay] of Object.entries(PLATES_LAYOUT)) {
        parts[k].position.set(lay.x, lay.y, lay.z); parts[k].rotation.set(0, 0, 0);
      }
      document.getElementById('hud-k').textContent = 'BUILD IT · DUAL PLATES';
      document.getElementById('hud-v').textContent = T('2 Color Plates · Zero AMS Waste', '双盘分色排板 · 零换色废料');
      document.getElementById('hud-s').textContent = 'Plate 1 Black (46.4g) · Plate 2 Gold (20.3g)';
    } else if (state.buildStep === 1) {
      if (state.buildPlaying) {
        state.buildProgress += dt * 0.082;
        if (state.buildProgress >= 1.0) {
          state.buildStep = 2; state.buildProgress = 0.0;
          applyMaterials(); updateUI(); resetCameraForCurrentView();
          return;
        }
      }
      const p = state.buildProgress;
      for (const [k, lay] of Object.entries(PRINT_LAYOUT)) {
        parts[k].position.set(lay.x, lay.y, lay.z); parts[k].rotation.set(0, 0, 0);
      }
      const curZ = Math.max(0.2, p * 23.2);
      printClipPlane.constant = curZ;
      const tFast = p * 95.0;
      let tx = -38 + Math.sin(tFast * 2.1) * 48, tz = 12 + Math.cos(tFast * 1.4) * 32;
      if (curZ < 6.2) {
        const z = Math.floor(tFast * 0.7) % 3;
        if (z === 0) { tx = -38 + Math.sin(tFast*3.7)*48; tz = 12 + Math.cos(tFast*2.3)*30; }
        else if (z === 1) { tx = 60 + Math.sin(tFast*4.2)*26; tz = 30 + Math.cos(tFast*3.1)*26; }
        else { tx = 56 + Math.sin(tFast*4.5)*24; tz = -44 + Math.cos(tFast*3.3)*24; }
      } else if (curZ < 12.6) {
        const z = Math.floor(tFast * 0.9) % 2;
        if (z === 0) { tx = -38 + (Math.sin(tFast*2.5)>0?22:-22) + Math.sin(tFast*6)*4; tz = 12 + Math.cos(tFast*6)*4; }
        else { tx = 60 + Math.sin(tFast*5)*14; tz = 30 + Math.cos(tFast*5)*14; }
      } else {
        tx = -38 + (Math.sin(tFast*1.6)>0?-22:22) + Math.sin(tFast*7.5)*4.2;
        tz = 12 + Math.cos(tFast*7.5)*4.2;
      }
      gantryGroup.position.set(0, curZ, tz);
      toolhead.position.set(tx, 0, 0);
      spoolGroup.rotation.z -= dt * 1.4;
      const pct = Math.round(p * 100), layer = Math.max(1, Math.round(curZ / 0.16));
      document.getElementById('hud-k').textContent = 'BUILD IT · STEP 1 / 2';
      document.getElementById('hud-v').textContent = T('CoreXY Layer-by-Layer Print (5 Parts)', 'CoreXY 逐层打印 5 个零件');
      document.getElementById('hud-s').textContent = \`Layer \${layer}/144 · Z = \${curZ.toFixed(1)} / 23.0 mm · \${pct}%\`;
      const sl = document.getElementById('d-prog'), lbl = document.getElementById('d-pct');
      if (sl) sl.value = Math.round(p * 1000);
      if (lbl) lbl.textContent = pct + '%';
    } else {
      if (state.buildPlaying) {
        state.buildProgress += dt * 0.14;
        if (state.buildProgress >= 1.0) { state.buildProgress = 1.0; state.buildPlaying = false; updateUI(); }
      }
      const p = state.buildProgress;
      const tBase = easeOutCubic(p / 0.20), tDrive = easeOutCubic((p - 0.18) / 0.25);
      const tGeneva = easeOutCubic((p - 0.42) / 0.25), tCaps = easeOutCubic((p - 0.68) / 0.26);
      parts.base.position.set(0, 0, lerp(36, 0, tBase)); parts.base.rotation.set(0, 0, 0);
      const g0 = computeGenevaAngle(-0.35);
      parts.drive.position.set(lerp(-78, -C/2, tDrive), lerp(-18, 0, tDrive), lerp(52, DRIVE_Z, tDrive)); parts.drive.rotation.set(0, 0, -0.35);
      parts.geneva.position.set(lerp(76, C/2, tGeneva), lerp(20, 0, tGeneva), lerp(68, GENEVA_Z, tGeneva)); parts.geneva.rotation.set(0, 0, g0.angle);
      parts.cap1.position.set(-C/2, 0, lerp(78, CAP_TOP_Z, tCaps)); parts.cap1.rotation.set(Math.PI, 0, 0);
      parts.cap2.position.set(C/2, 0, lerp(78, CAP_TOP_Z, tCaps)); parts.cap2.rotation.set(Math.PI, 0, 0);
      const pct = Math.round(p * 100);
      document.getElementById('hud-k').textContent = 'BUILD IT · STEP 2 / 2';
      document.getElementById('hud-v').textContent = p < 0.22 ? T('Place Matte Black Chassis', '放置哑光黑底座')
        : p < 0.46 ? T('Seat Gold Drive Wheel', '套入鎏金主驱轮')
        : p < 0.72 ? T('Seat 4-Slot Geneva Wheel', '装入十字日内瓦轮')
        : p < 0.96 ? T('Press-Fit Dual Shaft Caps', '压紧两颗锁止轴帽')
        : T('Assembled · Ready to Spin', '拼装完成 · 随时可玩');
      document.getElementById('hud-s').textContent = \`\${T('Glue-free · Screw-free ·', '免胶水 · 免螺丝 ·')} \${pct}%\`;
      const sl = document.getElementById('d-prog'), lbl = document.getElementById('d-pct');
      if (sl) sl.value = Math.round(p * 1000);
      if (lbl) lbl.textContent = pct + '%';
    }
  } else {
    state.explodeAmt += (state.explodeTarget - state.explodeAmt) * Math.min(1, dt * 6.5);
    if (state.tryPlaying && state.tryScene !== 'explode') driveAngle += (state.rpm * Math.PI * 2 / 60) * dt * state.dir;
    const g = computeGenevaAngle(driveAngle);
    if (g.isLocked && !lastLockState) playClickSound();
    lastLockState = g.isLocked;
    const ex = state.explodeAmt;
    parts.base.position.set(0, 0, 0); parts.base.rotation.set(0, 0, 0);
    parts.drive.position.set(-C/2, 0, DRIVE_Z + ex * 22); parts.drive.rotation.set(0, 0, driveAngle);
    parts.geneva.position.set(C/2, 0, GENEVA_Z + ex * 44); parts.geneva.rotation.set(0, 0, g.angle);
    parts.cap1.position.set(-C/2, 0, CAP_TOP_Z + ex * 56); parts.cap1.rotation.set(Math.PI, 0, 0);
    parts.cap2.position.set(C/2, 0, CAP_TOP_Z + ex * 56); parts.cap2.rotation.set(Math.PI, 0, 0);
    lockArcRing.rotation.z = driveAngle;
    document.getElementById('hud-k').textContent = 'TRY IT · ' + state.tryScene.toUpperCase();
    document.getElementById('hud-v').textContent = state.tryScene === 'explode'
      ? \`\${T('Exploded View', '五件同轴展开')} \${Math.round(ex * 100)}%\`
      : (g.isLocked ? T('Crescent Locked Dwell (270°)', '月牙锁止停顿中 (270°)') : T('Pin-Driven Index (90°)', '拨销驱动步进中 (90°)'));
    document.getElementById('hud-s').textContent = \`Drive \${((driveAngle*180/Math.PI)%360+360)%360|0}° · Geneva \${((g.angle*180/Math.PI)%360+360)%360|0}°\`;
    const lockEl = document.getElementById('st-lock');
    if (lockEl) {
      lockEl.textContent = g.isLocked ? T('Locked Dwell', '月牙锁止停顿') : T('Indexing', '精准步进中');
      lockEl.style.color = g.isLocked ? '#10B981' : '#38BDF8';
    }
  }
}

window.__setStudioState = (patch) => {
  Object.assign(state, patch);
  if (patch.explodeAmt !== undefined) state.explodeTarget = patch.explodeAmt;
  applyMaterials(); updateUI(); resetCameraForCurrentView(); updateScene(0);
  renderer.render(scene, camera);
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

applyMaterials();
updateUI();
resetCameraForCurrentView();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;
  updateScene(dt);
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);
</script>
</body>
</html>`;

const outHtml = path.join(ROOT, 'index.html');
fs.writeFileSync(outHtml, html, 'utf8');
console.log('BUILT:', outHtml, (fs.statSync(outHtml).size / 1024).toFixed(1), 'KB');
