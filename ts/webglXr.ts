import type { ArVrScenePreset } from './models.ts';

interface WebXRViewLike {
  projectionMatrix: Float32Array;
  transform: { inverse: { matrix: Float32Array } };
}

interface WebXRFrameLike {
  getViewerPose: (refSpace: unknown) => { views: WebXRViewLike[] } | null;
}

interface WebXRLayerLike {
  framebuffer: WebGLFramebuffer | null;
  getViewport: (view: WebXRViewLike) => { x: number; y: number; width: number; height: number } | null;
}

interface WebXRSessionLike {
  updateRenderState: (state: { baseLayer: WebXRLayerLike }) => void;
  requestReferenceSpace: (type: string) => Promise<unknown>;
  requestAnimationFrame: (cb: (time: number, frame: WebXRFrameLike) => void) => number;
  addEventListener: (type: string, listener: () => void) => void;
  end: () => Promise<void>;
}

export interface XrCapabilities {
  webglSupported: boolean;
  xrArSupported: boolean;
  xrVrSupported: boolean;
  cameraSupported: boolean;
}

export interface SpatialViewerController {
  setPreset: (preset: ArVrScenePreset) => void;
  setExplodeFactor: (value: number) => void;
  setWireframe: (enabled: boolean) => void;
  setAutoSpin: (enabled: boolean) => void;
  setCameraView: (view: 'iso' | 'front' | 'top') => void;
  startWebXr: (mode: 'immersive-ar' | 'immersive-vr') => Promise<{ ok: boolean; message: string }>;
  toggleCameraAr: (enable?: boolean) => Promise<{ active: boolean; message: string }>;
  getCapabilities: () => Promise<XrCapabilities>;
  dispose: () => void;
}

interface MeshPart {
  positions: Float32Array;
  normals: Float32Array;
  color: [number, number, number];
  alpha: number;
  baseOffset: [number, number, number];
  explodeDir: [number, number, number];
  orbitSpeed?: number;
  orbitRadius?: number;
  orbitPhase?: number;
  isWireframeEligible?: boolean;
}

// Minimal 4x4 column-major matrix math
function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(
  eye: [number, number, number],
  center: [number, number, number],
  up: [number, number, number]
): Float32Array {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = mat4Identity();
  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  return out;
}

function mat4Translate(x: number, y: number, z: number): Float32Array {
  const m = mat4Identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function mat4RotateY(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const m = mat4Identity();
  m[0] = c;
  m[2] = -s;
  m[8] = s;
  m[10] = c;
  return m;
}

function mat4RotateX(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const m = mat4Identity();
  m[5] = c;
  m[6] = s;
  m[9] = -s;
  m[10] = c;
  return m;
}

// Geometry Helpers (flat-shaded triangle soup for crisp polyhedral facets)
function pushTriangle(
  pos: number[],
  norm: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number]
): void {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

function buildBoxGeometry(w: number, h: number, d: number): { positions: Float32Array; normals: Float32Array } {
  const x = w / 2;
  const y = h / 2;
  const z = d / 2;
  const pos: number[] = [];
  const norm: number[] = [];
  const faces: [number, number, number][][] = [
    [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], // front
    [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]], // back
    [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]], // top
    [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]], // bottom
    [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]], // right
    [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]], // left
  ];
  for (const [a, b, c, dPt] of faces) {
    pushTriangle(pos, norm, a, b, c);
    pushTriangle(pos, norm, a, c, dPt);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildOctahedronGeometry(radius: number): { positions: Float32Array; normals: Float32Array } {
  const r = radius;
  const top: [number, number, number] = [0, r, 0];
  const bot: [number, number, number] = [0, -r, 0];
  const p1: [number, number, number] = [r, 0, 0];
  const p2: [number, number, number] = [0, 0, r];
  const p3: [number, number, number] = [-r, 0, 0];
  const p4: [number, number, number] = [0, 0, -r];

  const pos: number[] = [];
  const norm: number[] = [];
  const tris: [[number, number, number], [number, number, number], [number, number, number]][] = [
    [top, p2, p1],
    [top, p3, p2],
    [top, p4, p3],
    [top, p1, p4],
    [bot, p1, p2],
    [bot, p2, p3],
    [bot, p3, p4],
    [bot, p4, p1],
  ];
  for (const [a, b, c] of tris) pushTriangle(pos, norm, a, b, c);
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildTetrahedronGeometry(radius: number): { positions: Float32Array; normals: Float32Array } {
  const s = radius / Math.sqrt(3);
  const v0: [number, number, number] = [s, s, s];
  const v1: [number, number, number] = [-s, -s, s];
  const v2: [number, number, number] = [-s, s, -s];
  const v3: [number, number, number] = [s, -s, -s];
  const pos: number[] = [];
  const norm: number[] = [];
  pushTriangle(pos, norm, v0, v1, v2);
  pushTriangle(pos, norm, v0, v3, v1);
  pushTriangle(pos, norm, v0, v2, v3);
  pushTriangle(pos, norm, v1, v3, v2);
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildIcosahedronGeometry(radius: number): { positions: Float32Array; normals: Float32Array } {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw: [number, number, number][] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  const verts: [number, number, number][] = raw.map(([x, y, z]) => {
    const len = Math.hypot(x, y, z);
    return [(x / len) * radius, (y / len) * radius, (z / len) * radius];
  });
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const pos: number[] = [];
  const norm: number[] = [];
  for (const [a, b, c] of faces) {
    pushTriangle(pos, norm, verts[a], verts[b], verts[c]);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildSphereGeometry(radius: number, segs = 16): { positions: Float32Array; normals: Float32Array } {
  const pos: number[] = [];
  const norm: number[] = [];
  const rings = Math.max(8, Math.floor(segs * 0.75));
  for (let r = 0; r < rings; r++) {
    const theta1 = (r / rings) * Math.PI;
    const theta2 = ((r + 1) / rings) * Math.PI;
    for (let s = 0; s < segs; s++) {
      const phi1 = (s / segs) * Math.PI * 2;
      const phi2 = ((s + 1) / segs) * Math.PI * 2;
      const pt = (th: number, ph: number): [number, number, number] => [
        radius * Math.sin(th) * Math.cos(ph),
        radius * Math.cos(th),
        radius * Math.sin(th) * Math.sin(ph),
      ];
      const a = pt(theta1, phi1);
      const b = pt(theta2, phi1);
      const c = pt(theta2, phi2);
      const d = pt(theta1, phi2);
      if (r > 0) pushTriangle(pos, norm, a, c, d);
      if (r < rings - 1) pushTriangle(pos, norm, a, b, c);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildCylinderBetween(
  p1: [number, number, number],
  p2: [number, number, number],
  radius: number,
  segs = 12
): { positions: Float32Array; normals: Float32Array } {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const dz = p2[2] - p1[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir: [number, number, number] = [dx / len, dy / len, dz / len];
  const ref: [number, number, number] = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];

  // u = normalize(cross(dir, ref))
  let ux = dir[1] * ref[2] - dir[2] * ref[1];
  let uy = dir[2] * ref[0] - dir[0] * ref[2];
  let uz = dir[0] * ref[1] - dir[1] * ref[0];
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  // v = cross(dir, u)
  const vx = dir[1] * uz - dir[2] * uy;
  const vy = dir[2] * ux - dir[0] * uz;
  const vz = dir[0] * uy - dir[1] * ux;

  const pos: number[] = [];
  const norm: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a1 = (i / segs) * Math.PI * 2;
    const a2 = ((i + 1) / segs) * Math.PI * 2;
    const c1 = Math.cos(a1) * radius;
    const s1 = Math.sin(a1) * radius;
    const c2 = Math.cos(a2) * radius;
    const s2 = Math.sin(a2) * radius;

    const r1: [number, number, number] = [ux * c1 + vx * s1, uy * c1 + vy * s1, uz * c1 + vz * s1];
    const r2: [number, number, number] = [ux * c2 + vx * s2, uy * c2 + vy * s2, uz * c2 + vz * s2];

    const b1: [number, number, number] = [p1[0] + r1[0], p1[1] + r1[1], p1[2] + r1[2]];
    const b2: [number, number, number] = [p1[0] + r2[0], p1[1] + r2[1], p1[2] + r2[2]];
    const t1: [number, number, number] = [p2[0] + r1[0], p2[1] + r1[1], p2[2] + r1[2]];
    const t2: [number, number, number] = [p2[0] + r2[0], p2[1] + r2[1], p2[2] + r2[2]];

    pushTriangle(pos, norm, b1, b2, t2);
    pushTriangle(pos, norm, b1, t2, t1);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildRingTorus(majorR: number, minorR: number, segs = 32): { positions: Float32Array; normals: Float32Array } {
  const pos: number[] = [];
  const norm: number[] = [];
  const tubeSegs = 8;
  for (let i = 0; i < segs; i++) {
    const u1 = (i / segs) * Math.PI * 2;
    const u2 = ((i + 1) / segs) * Math.PI * 2;
    for (let j = 0; j < tubeSegs; j++) {
      const v1 = (j / tubeSegs) * Math.PI * 2;
      const v2 = ((j + 1) / tubeSegs) * Math.PI * 2;
      const pt = (u: number, v: number): [number, number, number] => [
        (majorR + minorR * Math.cos(v)) * Math.cos(u),
        minorR * Math.sin(v),
        (majorR + minorR * Math.cos(v)) * Math.sin(u),
      ];
      const a = pt(u1, v1);
      const b = pt(u2, v1);
      const c = pt(u2, v2);
      const d = pt(u1, v2);
      pushTriangle(pos, norm, a, b, c);
      pushTriangle(pos, norm, a, c, d);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(norm) };
}

function buildSceneParts(preset: ArVrScenePreset): MeshPart[] {
  const parts: MeshPart[] = [];

  if (preset === 'molecule_tetrahedral') {
    const central = buildSphereGeometry(0.48, 18);
    parts.push({
      ...central,
      color: [0.15, 0.23, 0.35],
      alpha: 1,
      baseOffset: [0, 0.9, 0],
      explodeDir: [0, 0, 0],
      isWireframeEligible: true,
    });
    const dirs: [number, number, number][] = [
      [1, 1, 1],
      [-1, -1, 1],
      [-1, 1, -1],
      [1, -1, -1],
    ];
    for (const [dx, dy, dz] of dirs) {
      const scale = 0.85;
      const hx = dx * scale;
      const hy = 0.9 + dy * scale;
      const hz = dz * scale;
      const hSphere = buildSphereGeometry(0.28, 14);
      parts.push({
        ...hSphere,
        color: [0.08, 0.52, 0.88],
        alpha: 1,
        baseOffset: [hx, hy, hz],
        explodeDir: [dx * 0.65, dy * 0.65, dz * 0.65],
        isWireframeEligible: true,
      });
      const bond = buildCylinderBetween([0, 0.9, 0], [hx, hy, hz], 0.08, 10);
      parts.push({
        ...bond,
        color: [0.85, 0.89, 0.95],
        alpha: 1,
        baseOffset: [0, 0, 0],
        explodeDir: [dx * 0.2, dy * 0.2, dz * 0.2],
        isWireframeEligible: true,
      });
    }
    const ring = buildRingTorus(1.48, 0.025, 36);
    parts.push({
      ...ring,
      color: [0.96, 0.62, 0.04],
      alpha: 1,
      baseOffset: [0, 0.9, 0],
      explodeDir: [0, 0.4, 0],
    });
    return parts;
  }

  if (preset === 'solar_orrery') {
    const sun = buildSphereGeometry(0.56, 20);
    parts.push({
      ...sun,
      color: [0.96, 0.62, 0.04],
      alpha: 1,
      baseOffset: [0, 0.9, 0],
      explodeDir: [0, 0.2, 0],
      isWireframeEligible: true,
    });
    const planets: { r: number; dist: number; speed: number; phase: number; color: [number, number, number] }[] = [
      { r: 0.14, dist: 0.95, speed: 1.5, phase: 0.4, color: [0.58, 0.64, 0.72] },
      { r: 0.22, dist: 1.48, speed: 0.9, phase: 2.1, color: [0.12, 0.45, 0.9] },
      { r: 0.18, dist: 2.02, speed: 0.55, phase: 4.3, color: [0.86, 0.26, 0.18] },
    ];
    for (const p of planets) {
      const orbitRing = buildRingTorus(p.dist, 0.016, 40);
      parts.push({
        ...orbitRing,
        color: [0.35, 0.5, 0.7],
        alpha: 1,
        baseOffset: [0, 0.9, 0],
        explodeDir: [0, 0.15, 0],
      });
      const sphere = buildSphereGeometry(p.r, 14);
      parts.push({
        ...sphere,
        color: p.color,
        alpha: 1,
        baseOffset: [0, 0.9, 0],
        explodeDir: [0, 0.4, 0],
        orbitRadius: p.dist,
        orbitSpeed: p.speed,
        orbitPhase: p.phase,
        isWireframeEligible: true,
      });
    }
    return parts;
  }

  if (preset === 'dna_helix') {
    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const t = (i / (steps - 1)) * Math.PI * 2.4;
      const y = 0.15 + i * 0.14;
      const r = 0.72;
      const a: [number, number, number] = [Math.cos(t) * r, y, Math.sin(t) * r];
      const b: [number, number, number] = [Math.cos(t + Math.PI) * r, y, Math.sin(t + Math.PI) * r];
      const nodeA = buildSphereGeometry(0.11, 10);
      const nodeB = buildSphereGeometry(0.11, 10);
      parts.push({
        ...nodeA,
        color: [0.12, 0.35, 0.88],
        alpha: 1,
        baseOffset: a,
        explodeDir: [Math.cos(t) * 0.45, 0, Math.sin(t) * 0.45],
        isWireframeEligible: true,
      });
      parts.push({
        ...nodeB,
        color: [0.04, 0.58, 0.55],
        alpha: 1,
        baseOffset: b,
        explodeDir: [Math.cos(t + Math.PI) * 0.45, 0, Math.sin(t + Math.PI) * 0.45],
        isWireframeEligible: true,
      });
      const rung = buildCylinderBetween(a, b, 0.045, 8);
      parts.push({
        ...rung,
        color: i % 2 === 0 ? [0.96, 0.62, 0.04] : [0.38, 0.68, 0.96],
        alpha: 1,
        baseOffset: [0, 0, 0],
        explodeDir: [0, (i - steps / 2) * 0.05, 0],
        isWireframeEligible: true,
      });
    }
    return parts;
  }

  if (preset === 'vr_classroom_lab') {
    // Ground stage platform
    const stage = buildBoxGeometry(3.8, 0.14, 3.0);
    parts.push({
      ...stage,
      color: [0.16, 0.22, 0.32],
      alpha: 1,
      baseOffset: [0, 0.07, 0],
      explodeDir: [0, -0.1, 0],
    });
    // 4 Corner Laboratory Pillars
    const pillarCoords: [number, number][] = [
      [-1.65, -1.25],
      [1.65, -1.25],
      [-1.65, 1.25],
      [1.65, 1.25],
    ];
    for (const [px, pz] of pillarCoords) {
      const pillar = buildBoxGeometry(0.14, 1.8, 0.14);
      parts.push({
        ...pillar,
        color: [0.24, 0.32, 0.45],
        alpha: 1,
        baseOffset: [px, 1.0, pz],
        explodeDir: [px * 0.15, 0.2, pz * 0.15],
      });
    }
    // 3 Educational Pedestal Exhibits inside VR Classroom
    const ped1 = buildBoxGeometry(0.65, 0.45, 0.65);
    parts.push({ ...ped1, color: [0.2, 0.26, 0.38], alpha: 1, baseOffset: [-1.0, 0.36, 0], explodeDir: [-0.2, 0, 0] });
    const cube = buildBoxGeometry(0.48, 0.48, 0.48);
    parts.push({ ...cube, color: [0.15, 0.42, 0.92], alpha: 1, baseOffset: [-1.0, 0.95, 0], explodeDir: [-0.2, 0.5, 0], isWireframeEligible: true });

    const ped2 = buildBoxGeometry(0.65, 0.55, 0.65);
    parts.push({ ...ped2, color: [0.2, 0.26, 0.38], alpha: 1, baseOffset: [0, 0.41, -0.2], explodeDir: [0, 0, 0] });
    const ico = buildIcosahedronGeometry(0.42);
    parts.push({ ...ico, color: [0.96, 0.62, 0.04], alpha: 1, baseOffset: [0, 1.12, -0.2], explodeDir: [0, 0.6, 0], isWireframeEligible: true });

    const ped3 = buildBoxGeometry(0.65, 0.45, 0.65);
    parts.push({ ...ped3, color: [0.2, 0.26, 0.38], alpha: 1, baseOffset: [1.0, 0.36, 0], explodeDir: [0.2, 0, 0] });
    const oct = buildOctahedronGeometry(0.4);
    parts.push({ ...oct, color: [0.05, 0.65, 0.55], alpha: 1, baseOffset: [1.0, 0.98, 0], explodeDir: [0.2, 0.5, 0], isWireframeEligible: true });
    return parts;
  }

  if (preset === 'vr_physics_optics') {
    // Optical Bench Table
    const bench = buildBoxGeometry(3.8, 0.16, 2.0);
    parts.push({ ...bench, color: [0.14, 0.2, 0.3], alpha: 1, baseOffset: [0, 0.12, 0], explodeDir: [0, -0.15, 0] });
    // Central Equilateral Prism (approximated cleanly with tetrahedron/wedge crystal)
    const prism = buildTetrahedronGeometry(0.75);
    parts.push({ ...prism, color: [0.55, 0.82, 0.98], alpha: 0.9, baseOffset: [0, 0.72, 0], explodeDir: [0, 0.45, 0], isWireframeEligible: true });
    // Laser Emitter Block
    const emitter = buildBoxGeometry(0.45, 0.32, 0.32);
    parts.push({ ...emitter, color: [0.3, 0.38, 0.48], alpha: 1, baseOffset: [-1.45, 0.68, 0], explodeDir: [-0.3, 0, 0] });
    // Incident White Beam
    const incident = buildCylinderBetween([-1.25, 0.68, 0], [-0.2, 0.68, 0], 0.04, 10);
    parts.push({ ...incident, color: [0.98, 0.98, 1.0], alpha: 1, baseOffset: [0, 0, 0], explodeDir: [0, 0.1, 0] });
    // Dispersed Spectrum Beams (Red, Amber, Emerald, Cobalt)
    const spectrum: { target: [number, number, number]; color: [number, number, number] }[] = [
      { target: [1.65, 0.88, -0.35], color: [0.92, 0.22, 0.22] },
      { target: [1.65, 0.72, -0.12], color: [0.96, 0.62, 0.04] },
      { target: [1.65, 0.56, 0.12], color: [0.06, 0.72, 0.48] },
      { target: [1.65, 0.4, 0.35], color: [0.15, 0.45, 0.96] },
    ];
    for (const ray of spectrum) {
      const cyl = buildCylinderBetween([0.15, 0.68, 0], ray.target, 0.032, 8);
      parts.push({ ...cyl, color: ray.color, alpha: 1, baseOffset: [0, 0, 0], explodeDir: [0.25, 0.15, 0] });
    }
    return parts;
  }

  // Default: polyhedron_euler
  const pedBase = buildBoxGeometry(2.0, 0.12, 2.0);
  parts.push({
    ...pedBase,
    color: [0.2, 0.26, 0.36],
    alpha: 1,
    baseOffset: [0, 0.06, 0],
    explodeDir: [0, -0.2, 0],
  });
  const outerSolid = buildIcosahedronGeometry(0.88);
  parts.push({
    ...outerSolid,
    color: [0.15, 0.42, 0.88],
    alpha: 1,
    baseOffset: [0, 1.15, 0],
    explodeDir: [0, 0.55, 0],
    isWireframeEligible: true,
  });
  const innerCore = buildOctahedronGeometry(0.45);
  parts.push({
    ...innerCore,
    color: [0.96, 0.62, 0.04],
    alpha: 1,
    baseOffset: [0, 1.15, 0],
    explodeDir: [0, -0.45, 0],
    isWireframeEligible: true,
  });
  const ring = buildRingTorus(1.28, 0.03, 36);
  parts.push({
    ...ring,
    color: [0.22, 0.74, 0.97],
    alpha: 1,
    baseOffset: [0, 1.15, 0],
    explodeDir: [0, 0.85, 0],
  });
  return parts;
}

export async function detectXrCapabilities(canvasSupported = true): Promise<XrCapabilities> {
  const navXr = (navigator as unknown as { xr?: { isSessionSupported: (mode: string) => Promise<boolean> } }).xr;
  let xrArSupported = false;
  let xrVrSupported = false;

  if (navXr && typeof navXr.isSessionSupported === 'function') {
    try {
      xrArSupported = await navXr.isSessionSupported('immersive-ar');
    } catch {
      xrArSupported = false;
    }
    try {
      xrVrSupported = await navXr.isSessionSupported('immersive-vr');
    } catch {
      xrVrSupported = false;
    }
  }

  const cameraSupported = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
  );

  return {
    webglSupported: canvasSupported,
    xrArSupported,
    xrVrSupported,
    cameraSupported,
  };
}

export function mountNative3DViewer(
  container: HTMLElement,
  initialPreset: ArVrScenePreset = 'polyhedron_euler'
): SpatialViewerController {
  container.innerHTML = '';
  container.style.position = 'relative';

  // Camera AR video backdrop (hidden unless Camera AR active)
  const videoEl = document.createElement('video');
  videoEl.autoplay = true;
  videoEl.playsInline = true;
  videoEl.muted = true;
  videoEl.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;z-index:0;';
  container.appendChild(videoEl);

  const canvas = document.createElement('canvas');
  canvas.style.cssText =
    'position:relative;z-index:1;width:100%;height:100%;display:block;touch-action:none;cursor:grab;';
  container.appendChild(canvas);

  const gl = canvas.getContext('webgl', { alpha: true, antialias: true });

  let currentPreset = initialPreset;
  let explodeTarget = 0;
  let explodeCurrent = 0;
  let wireframeEnabled = false;
  let autoSpin = true;
  let yaw = 0.65;
  let pitch = 0.42;
  let distance = 4.6;
  let cameraArActive = false;
  let cameraStream: MediaStream | null = null;
  let xrSession: WebXRSessionLike | null = null;
  let disposed = false;
  let rafId = 0;

  let parts = buildSceneParts(currentPreset);

  // Pointer Orbit & Wheel Zoom
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.style.cursor = 'grabbing';
    canvas.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    autoSpin = false;
    yaw += dx * 0.01;
    pitch = Math.max(-0.4, Math.min(1.45, pitch + dy * 0.008));
  };
  const onPointerUp = (e: PointerEvent) => {
    dragging = false;
    canvas.style.cursor = 'grab';
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    distance = Math.max(2.3, Math.min(8.5, distance + e.deltaY * 0.003));
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // WebGL Shaders & Buffers
  let program: WebGLProgram | null = null;
  let posBuffer: WebGLBuffer | null = null;
  let normBuffer: WebGLBuffer | null = null;
  let uMvpLoc: WebGLUniformLocation | null = null;
  let uModelLoc: WebGLUniformLocation | null = null;
  let uColorLoc: WebGLUniformLocation | null = null;

  function initGlResources(): void {
    if (!gl) return;
    const vsSrc = `
      attribute vec3 aPosition;
      attribute vec3 aNormal;
      uniform mat4 uMvp;
      uniform mat4 uModel;
      varying vec3 vNormal;
      void main() {
        gl_Position = uMvp * vec4(aPosition, 1.0);
        vNormal = normalize(mat3(uModel) * aNormal);
      }
    `;
    const fsSrc = `
      precision mediump float;
      varying vec3 vNormal;
      uniform vec4 uColor;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 keyDir = normalize(vec3(0.55, 0.85, 0.65));
        vec3 rimDir = normalize(vec3(-0.6, 0.4, -0.5));
        float keyDiff = max(dot(n, keyDir), 0.0);
        float rimDiff = max(dot(n, rimDir), 0.0);
        vec3 lit = uColor.rgb * (0.34 + 0.68 * keyDiff) + vec3(0.22, 0.62, 0.95) * (0.28 * rimDiff);
        gl_FragColor = vec4(lit, uColor.a);
      }
    `;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.useProgram(program);

    posBuffer = gl.createBuffer();
    normBuffer = gl.createBuffer();
    uMvpLoc = gl.getUniformLocation(program, 'uMvp');
    uModelLoc = gl.getUniformLocation(program, 'uModel');
    uColorLoc = gl.getUniformLocation(program, 'uColor');
    gl.enable(gl.DEPTH_TEST);
  }

  initGlResources();

  const handleContextLost = (e: Event) => {
    e.preventDefault();
  };
  const handleContextRestored = () => {
    initGlResources();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);

  function renderWebGlScene(
    viewMatrix: Float32Array,
    projMatrix: Float32Array,
    timeSec: number,
    clearBg: boolean
  ): void {
    if (!gl || !program || !posBuffer || !normBuffer) return;

    if (clearBg) {
      if (cameraArActive) {
        gl.clearColor(0, 0, 0, 0);
      } else {
        gl.clearColor(0.059, 0.09, 0.165, 1);
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }

    gl.useProgram(program);
    const aPos = gl.getAttribLocation(program, 'aPosition');
    const aNorm = gl.getAttribLocation(program, 'aNormal');

    const rootRot = mat4RotateY(yaw * 0.25);

    for (const part of parts) {
      let tx = part.baseOffset[0] + part.explodeDir[0] * explodeCurrent;
      let ty = part.baseOffset[1] + part.explodeDir[1] * explodeCurrent;
      let tz = part.baseOffset[2] + part.explodeDir[2] * explodeCurrent;

      if (part.orbitRadius && part.orbitSpeed) {
        const ang = timeSec * part.orbitSpeed + (part.orbitPhase ?? 0);
        tx = Math.cos(ang) * part.orbitRadius;
        tz = Math.sin(ang) * part.orbitRadius;
      }

      const trans = mat4Translate(tx, ty, tz);
      const model = mat4Multiply(rootRot, trans);
      const mv = mat4Multiply(viewMatrix, model);
      const mvp = mat4Multiply(projMatrix, mv);

      gl.uniformMatrix4fv(uMvpLoc, false, mvp);
      gl.uniformMatrix4fv(uModelLoc, false, model);
      gl.uniform4f(uColorLoc, part.color[0], part.color[1], part.color[2], part.alpha);

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, part.positions, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, normBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, part.normals, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(aNorm);
      gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

      const vertCount = part.positions.length / 3;
      if (wireframeEnabled && part.isWireframeEligible) {
        gl.drawArrays(gl.LINE_LOOP, 0, vertCount);
      } else {
        gl.drawArrays(gl.TRIANGLES, 0, vertCount);
      }
    }
  }

  // Fallback 2D Isometric Renderer if WebGL context is unavailable
  function render2DFallback(timeSec: number): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!cameraArActive) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
    }
    const cx = w / 2;
    const cy = h * 0.55;
    const scale = Math.min(w, h) * 0.28 * (4.6 / distance);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch);
    const sinX = Math.sin(pitch);

    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.4;
    for (const part of parts) {
      const rx = part.baseOffset[0] + part.explodeDir[0] * explodeCurrent;
      const ry = part.baseOffset[1] + part.explodeDir[1] * explodeCurrent - 0.8;
      const rz = part.baseOffset[2] + part.explodeDir[2] * explodeCurrent;
      const pos = part.positions;
      ctx.fillStyle = `rgba(${Math.round(part.color[0] * 255)}, ${Math.round(part.color[1] * 255)}, ${Math.round(part.color[2] * 255)}, 0.85)`;
      for (let i = 0; i < pos.length; i += 9) {
        const proj = (px: number, py: number, pz: number): [number, number] => {
          const x = px + rx;
          const y = py + ry;
          const z = pz + rz;
          const x1 = x * cosY - z * sinY;
          const z1 = x * sinY + z * cosY;
          const y2 = y * cosX - z1 * sinX;
          return [cx + x1 * scale, cy - y2 * scale];
        };
        const p1 = proj(pos[i], pos[i + 1], pos[i + 2]);
        const p2 = proj(pos[i + 3], pos[i + 4], pos[i + 5]);
        const p3 = proj(pos[i + 6], pos[i + 7], pos[i + 8]);
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.lineTo(p3[0], p3[1]);
        ctx.closePath();
        if (wireframeEnabled) ctx.stroke();
        else {
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    void timeSec;
  }

  let lastTime = performance.now();
  function frameLoop(now: number): void {
    if (disposed || xrSession) return;
    const dt = Math.min(0.08, (now - lastTime) / 1000);
    lastTime = now;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(300, Math.floor(container.clientWidth * dpr));
    const targetH = Math.max(240, Math.floor(container.clientHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      if (gl) gl.viewport(0, 0, targetW, targetH);
    }

    if (autoSpin) {
      yaw += dt * 0.65;
    }
    explodeCurrent += (explodeTarget - explodeCurrent) * Math.min(1, dt * 6);

    if (gl && program) {
      const eye: [number, number, number] = [
        Math.sin(yaw * 0.75) * Math.cos(pitch) * distance,
        0.95 + Math.sin(pitch) * distance,
        Math.cos(yaw * 0.75) * Math.cos(pitch) * distance,
      ];
      const view = mat4LookAt(eye, [0, 0.85, 0], [0, 1, 0]);
      const proj = mat4Perspective((45 * Math.PI) / 180, targetW / targetH, 0.1, 60);
      renderWebGlScene(view, proj, now / 1000, true);
    } else {
      render2DFallback(now / 1000);
    }

    rafId = requestAnimationFrame(frameLoop);
  }

  rafId = requestAnimationFrame(frameLoop);

  return {
    setPreset(preset) {
      currentPreset = preset;
      parts = buildSceneParts(preset);
      explodeTarget = 0;
    },
    setExplodeFactor(value) {
      explodeTarget = Math.max(0, Math.min(1.5, value));
    },
    setWireframe(enabled) {
      wireframeEnabled = enabled;
    },
    setAutoSpin(enabled) {
      autoSpin = enabled;
    },
    setCameraView(view) {
      autoSpin = false;
      if (view === 'top') {
        yaw = 0.05;
        pitch = 1.38;
        distance = 5.2;
      } else if (view === 'front') {
        yaw = 0;
        pitch = 0.12;
        distance = 4.5;
      } else {
        yaw = 0.65;
        pitch = 0.42;
        distance = 4.6;
      }
    },
    async getCapabilities() {
      return detectXrCapabilities(Boolean(gl));
    },
    async toggleCameraAr(enable) {
      const nextState = enable ?? !cameraArActive;
      if (!nextState) {
        cameraArActive = false;
        videoEl.style.display = 'none';
        if (cameraStream) {
          cameraStream.getTracks().forEach((t) => t.stop());
          cameraStream = null;
        }
        videoEl.srcObject = null;
        return { active: false, message: 'Camera AR overlay turned off; standard 3D view active.' };
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return {
          active: false,
          message: 'Device camera API is not supported in this browser. Interactive 3D fallback remains active.',
        };
      }
      try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        videoEl.srcObject = cameraStream;
        videoEl.style.display = 'block';
        cameraArActive = true;
        return { active: true, message: 'Camera AR passthrough active. Drag the 3D model to inspect.' };
      } catch {
        cameraArActive = false;
        videoEl.style.display = 'none';
        return {
          active: false,
          message: 'Camera access was denied or unavailable. Interactive 3D simulation remains active.',
        };
      }
    },
    async startWebXr(mode) {
      const navXr = (
        navigator as unknown as {
          xr?: {
            isSessionSupported: (m: string) => Promise<boolean>;
            requestSession: (m: string, opts?: Record<string, unknown>) => Promise<WebXRSessionLike>;
          };
        }
      ).xr;
      const XrLayerCtor = (
        window as unknown as {
          XRWebGLLayer?: new (session: WebXRSessionLike, glCtx: WebGLRenderingContext) => WebXRLayerLike;
        }
      ).XRWebGLLayer;
      if (!navXr || !gl || !XrLayerCtor) {
        return {
          ok: false,
          message: 'WebXR runtime is unavailable on this browser. Interactive 3D fallback is active.',
        };
      }
      try {
        const supported = await navXr.isSessionSupported(mode);
        if (!supported) {
          return {
            ok: false,
            message: `${mode === 'immersive-ar' ? 'WebXR AR' : 'WebXR VR'} is not supported on this device.`,
          };
        }
        const session = await navXr.requestSession(mode, { optionalFeatures: ['local-floor'] });
        xrSession = session;
        await (gl as unknown as { makeXRCompatible: () => Promise<void> }).makeXRCompatible();
        const layer = new XrLayerCtor(session, gl);
        session.updateRenderState({ baseLayer: layer });
        const refSpace = await session.requestReferenceSpace('local');

        session.addEventListener('end', () => {
          xrSession = null;
          if (!disposed) rafId = requestAnimationFrame(frameLoop);
        });

        const onXrFrame = (time: number, frame: WebXRFrameLike) => {
          if (!xrSession || disposed) return;
          xrSession.requestAnimationFrame(onXrFrame);
          const pose = frame.getViewerPose(refSpace);
          if (!pose) return;
          gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
          if (mode === 'immersive-ar') {
            gl.clearColor(0, 0, 0, 0);
          } else {
            gl.clearColor(0.059, 0.09, 0.165, 1);
          }
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          for (const view of pose.views) {
            const vp = layer.getViewport(view);
            if (!vp) continue;
            gl.viewport(vp.x, vp.y, vp.width, vp.height);
            // Offset stage 2.2m forward in viewer space
            const sceneShift = mat4Translate(0, -0.7, -2.3);
            const viewMat = mat4Multiply(view.transform.inverse.matrix, sceneShift);
            renderWebGlScene(viewMat, view.projectionMatrix, time / 1000, false);
          }
        };
        session.requestAnimationFrame(onXrFrame);
        return { ok: true, message: `Entered ${mode} session.` };
      } catch (err) {
        xrSession = null;
        return {
          ok: false,
          message:
            err instanceof Error
              ? `Could not launch WebXR session: ${err.message}`
              : 'WebXR session unavailable on this hardware.',
        };
      }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (xrSession) {
        void xrSession.end();
        xrSession = null;
      }
      if (cameraStream) {
        cameraStream.getTracks().forEach((t) => t.stop());
        cameraStream = null;
      }
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    },
  };
}
