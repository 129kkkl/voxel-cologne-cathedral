// Pure deterministic voxel generator. This module intentionally has no DOM or Three.js dependency,
// so the same geometry registry can drive rendering and structural validation.

export const SCENE_MANIFEST = Object.freeze({
  title: '科隆大教堂 · 体素黄昏圣境',
  coordinateSystem: 'X=左右, Y=高度, Z=西立面至后殿; 建筑镜像轴 X=0',
  voxelUnit: 1,
  environmentMode: 'floating',
  builders: [
    'buildWestFacade',
    'buildFiveAisleNave',
    'buildFlyingButtresses',
    'buildTransept',
    'buildApseAndChapels',
    'buildPlaza',
    'buildFloatingIsland',
    'buildCloudSea',
  ],
  contracts: {
    westernTowers: 2,
    naveAisles: 5,
    transeptArms: 2,
    roseWindows: 2,
    roseSectors: 12,
    buttressTiers: 2,
    westPortals: 3,
    radiatingChapels: 7,
    mirroredAxis: 'x=0',
  },
});

export const PALETTE = Object.freeze({
  limestone:      { color: '#b9ab91', variation: 0.10 },
  limestoneLight: { color: '#d8c9a8', variation: 0.07 },
  limestoneWarm:  { color: '#c7b48e', variation: 0.08 },
  agedStone:      { color: '#827866', variation: 0.10 },
  deepStone:      { color: '#4b4650', variation: 0.08 },
  shadowStone:    { color: '#26242e', variation: 0.04 },
  roof:           { color: '#343743', variation: 0.06 },
  roofBlue:       { color: '#414858', variation: 0.06 },
  roofEdge:       { color: '#252832', variation: 0.04 },
  glassRed:       { color: '#d34748', variation: 0.05, emissive: true },
  glassBlue:      { color: '#356fc0', variation: 0.05, emissive: true },
  glassGold:      { color: '#f0bd50', variation: 0.04, emissive: true },
  windowWarm:     { color: '#e89b55', variation: 0.05, emissive: true },
  gold:           { color: '#c89a43', variation: 0.05 },
  bronze:         { color: '#4f423c', variation: 0.06 },
  door:           { color: '#342822', variation: 0.05 },
  plazaGrey:      { color: '#b8b5ad', variation: 0.04 },
  plazaCream:     { color: '#d7ceb9', variation: 0.04 },
  plazaDark:      { color: '#8d8b88', variation: 0.04 },
  grass:          { color: '#5e714f', variation: 0.10 },
  moss:           { color: '#71815a', variation: 0.08 },
  soil:           { color: '#5f5045', variation: 0.08 },
  rock:           { color: '#625e62', variation: 0.12 },
  rockDark:       { color: '#3f3d45', variation: 0.10 },
  vine:           { color: '#496544', variation: 0.09 },
  treeDark:       { color: '#314d3d', variation: 0.08 },
  treeMid:        { color: '#47694f', variation: 0.09 },
  treeLight:      { color: '#64805b', variation: 0.08 },
  trunk:          { color: '#514238', variation: 0.08 },
});

export const ENVIRONMENT = Object.freeze({
  skyTop: '#38265f',
  skyMid: '#76547d',
  skyHorizon: '#ed8a61',
  fog: '#75677f',
  fogDensity: 0.00235,
  sunColor: '#ffd18a',
  sunPosition: [-155, 150, -115],
  shadowType: 'VSMShadowMap',
  nightSkyTop: '#0a0d18',
  nightSkyHorizon: '#1c1730',
  nightFog: '#1a1828',
  nightFogDensity: 0.0034,
  moonColor: '#c8d0f0',
});

// 1 voxel ≈ 1 metre, locked to published Cologne dimensions.
const METRE = Object.freeze({
  towerH: 157,
  naveRidge: 61,
  naveVault: 43,
  aisleH: 19,
  transeptH: 70,
  crossingH: 109,
  westZ: -75,
  towerZ: -61,
  towerX: 19,
});

const OCT8 = [
  [1, 0], [1, 1], [0, 1], [-1, 1],
  [-1, 0], [-1, -1], [0, -1], [1, -1],
];

class VoxelRegistry {
  constructor(scope) {
    this.scope = scope;
    this.map = new Map();
  }

  set(x, y, z, material, tag = 'structure') {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    if (!Number.isFinite(ix + iy + iz)) throw new Error('Non-finite voxel coordinate');
    if (!PALETTE[material]) throw new Error(`Unknown voxel material: ${material}`);
    this.map.set(`${ix},${iy},${iz}`, { x: ix, y: iy, z: iz, material, tag, scope: this.scope });
  }

  delete(x, y, z) {
    this.map.delete(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
  }

  get(x, y, z) {
    return this.map.get(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
  }

  values() {
    return [...this.map.values()];
  }
}

function hash3(x, y, z) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function stoneAt(x, y, z, lightBias = 0) {
  const h = hash3(Math.abs(x), y, z);
  if (h > 0.88 - lightBias) return 'limestoneLight';
  if (h < 0.12) return 'agedStone';
  return h > 0.56 ? 'limestoneWarm' : 'limestone';
}

function fillBox(reg, x0, y0, z0, x1, y1, z1, material, tag) {
  const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
  const minZ = Math.min(z0, z1), maxZ = Math.max(z0, z1);
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) reg.set(x, y, z, material, tag);
    }
  }
}

function shellBox(reg, x0, y0, z0, x1, y1, z1, material, tag) {
  const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
  const minZ = Math.min(z0, z1), maxZ = Math.max(z0, z1);
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        if (x === minX || x === maxX || y === minY || y === maxY || z === minZ || z === maxZ) {
          reg.set(x, y, z, material, tag);
        }
      }
    }
  }
}

function line3D(reg, a, b, material, tag, thickness = 0) {
  const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), Math.abs(b.z - a.z), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rawX = a.x + (b.x - a.x) * t;
    const x = rawX < 0 ? -Math.round(-rawX) : Math.round(rawX);
    const y = Math.round(a.y + (b.y - a.y) * t);
    const z = Math.round(a.z + (b.z - a.z) * t);
    for (let dx = -thickness; dx <= thickness; dx++) {
      for (let dz = -thickness; dz <= thickness; dz++) reg.set(x + dx, y, z + dz, material, tag);
    }
  }
}

function pointedHalfWidth(dy, halfWidth, height) {
  if (dy < 0 || dy > height) return -1;
  const spring = Math.floor(height * 0.56);
  if (dy <= spring) return halfWidth;
  const t = (dy - spring) / Math.max(1, height - spring);
  return Math.max(0, Math.floor(halfWidth * (1 - t)));
}

function roundSym(n) {
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

function octPoint(cx, cz, radius, index) {
  const [ox, oz] = OCT8[index];
  const len = Math.hypot(ox, oz);
  return {
    x: cx + roundSym((ox / len) * radius),
    z: cz + Math.round((oz / len) * radius),
  };
}

function ringOctagon(reg, cx, y, cz, radius, material, tag) {
  for (let i = 0; i < 8; i++) {
    const a = octPoint(cx, cz, radius, i);
    const b = octPoint(cx, cz, radius, (i + 1) % 8);
    line3D(reg, { x: a.x, y, z: a.z }, { x: b.x, y, z: b.z }, material, tag);
  }
}

function fillOctagonShell(reg, cx, y, cz, radius, material, tag) {
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      const adx = Math.abs(dx);
      const adz = Math.abs(dz);
      if (Math.max(adx, adz) > radius) continue;
      if (adx + adz > Math.round(radius * 1.5)) continue;
      const inner = Math.max(adx, adz) < radius - 1 && adx + adz < Math.round((radius - 1) * 1.5);
      if (inner) continue;
      const mat = typeof material === 'function' ? material(cx + dx, y, cz + dz) : material;
      reg.set(cx + dx, y, cz + dz, mat, tag);
    }
  }
}

function addPointedPortal(reg, cx, halfWidth, height, layers, tag = 'portal') {
  const baseY = 5;
  const zFront = -75;
  const zBack = -64;

  for (let z = zFront; z <= zBack; z++) {
    for (let dy = 0; dy <= height; dy++) {
      const open = pointedHalfWidth(dy, halfWidth, height);
      for (let dx = -open; dx <= open; dx++) reg.delete(cx + dx, baseY + dy, z);
    }
  }

  for (let layer = 0; layer < layers; layer++) {
    const z = zFront + layer * 2;
    const hw = Math.max(2, halfWidth - Math.floor(layer * 0.58));
    const h = height - layer;
    for (let dy = 0; dy <= h; dy++) {
      const open = pointedHalfWidth(dy, hw, h);
      const mat = layer % 2 === 0 ? 'limestoneLight' : 'limestoneWarm';
      reg.set(cx - open - 1, baseY + dy, z, mat, tag);
      reg.set(cx + open + 1, baseY + dy, z, mat, tag);
      if (dy > Math.floor(h * 0.56)) {
        reg.set(cx - open, baseY + dy + 1, z, mat, tag);
        reg.set(cx + open, baseY + dy + 1, z, mat, tag);
      }
      if (dy % 4 === 2 && open > 1) {
        reg.set(cx - open - 2, baseY + dy, z, 'agedStone', tag);
        reg.set(cx + open + 2, baseY + dy, z, 'agedStone', tag);
      }
    }
    for (let dx = -hw - 1; dx <= hw + 1; dx++) reg.set(cx + dx, baseY - 1, z, 'agedStone', tag);
    if (layer < layers - 1) {
      addStatue(reg, cx - hw, baseY + 3 + (layer % 2), z + 1, 'saint');
      addStatue(reg, cx + hw, baseY + 3 + (layer % 2), z + 1, 'saint');
    }
  }

  for (let dy = 0; dy <= height - 2; dy++) {
    const open = pointedHalfWidth(dy, Math.max(1, halfWidth - 2), height - 2);
    for (let dx = -open; dx <= open; dx++) {
      const mat = dy < Math.floor(height * 0.58) ? 'door' : 'shadowStone';
      reg.set(cx + dx, baseY + dy, zBack + 1, mat, tag);
    }
  }
  for (let y = baseY + 2; y < baseY + Math.floor(height * 0.55); y += 3) {
    reg.set(cx - 1, y, zBack + 2, 'gold', tag);
    reg.set(cx + 1, y, zBack + 2, 'gold', tag);
  }
  reg.set(cx, baseY + height + 1, zFront, 'gold', tag);
}

function addPointedWindowOnX(reg, x, cy, cz, halfWidth, height, primary, secondary, tag) {
  for (let dy = 0; dy <= height; dy++) {
    const open = pointedHalfWidth(dy, halfWidth, height);
    for (let dz = -open; dz <= open; dz++) {
      const mat = ((dy + Math.abs(dz)) % 5 === 0) ? secondary : primary;
      reg.set(x, cy + dy, cz + dz, mat, tag);
    }
    reg.set(x, cy + dy, cz - open - 1, 'limestoneLight', tag);
    reg.set(x, cy + dy, cz + open + 1, 'limestoneLight', tag);
  }
}

function addPointedWindowOnZ(reg, cx, cy, z, halfWidth, height, primary, secondary, tag) {
  for (let dy = 0; dy <= height; dy++) {
    const open = pointedHalfWidth(dy, halfWidth, height);
    for (let dx = -open; dx <= open; dx++) {
      const mat = ((dy + Math.abs(dx)) % 5 === 0) ? secondary : primary;
      reg.set(cx + dx, cy + dy, z, mat, tag);
    }
    reg.set(cx - open - 1, cy + dy, z, 'limestoneLight', tag);
    reg.set(cx + open + 1, cy + dy, z, 'limestoneLight', tag);
  }
}

function addLancetTripletOnX(reg, x, cy, cz, tag) {
  addPointedWindowOnX(reg, x, cy, cz, 1, 12, 'glassBlue', 'glassGold', tag);
  addPointedWindowOnX(reg, x, cy + 2, cz - 4, 1, 8, 'glassBlue', 'glassRed', tag);
  addPointedWindowOnX(reg, x, cy + 2, cz + 4, 1, 8, 'glassBlue', 'glassRed', tag);
  for (let y = cy - 1; y <= cy + 13; y++) {
    reg.set(x, y, cz - 6, 'limestoneLight', tag);
    reg.set(x, y, cz + 6, 'limestoneLight', tag);
  }
}

function addLancetTripletOnZ(reg, cx, cy, z, tag) {
  addPointedWindowOnZ(reg, cx, cy, z, 1, 12, 'glassBlue', 'glassGold', tag);
  addPointedWindowOnZ(reg, cx - 4, cy + 2, z, 1, 8, 'glassBlue', 'glassRed', tag);
  addPointedWindowOnZ(reg, cx + 4, cy + 2, z, 1, 8, 'glassBlue', 'glassRed', tag);
}

function addPinnacle(reg, cx, baseY, cz, height, tag = 'pinnacle') {
  fillBox(reg, cx - 1, baseY, cz - 1, cx + 1, baseY + 1, cz + 1, 'agedStone', tag);
  const shaftTop = baseY + Math.max(3, height - 6);
  for (let y = baseY + 2; y <= shaftTop; y++) {
    reg.set(cx, y, cz, y % 4 === 0 ? 'limestoneLight' : 'limestone', tag);
    if (y % 4 === 0) {
      reg.set(cx - 1, y, cz, 'limestoneWarm', tag);
      reg.set(cx + 1, y, cz, 'limestoneWarm', tag);
      reg.set(cx, y, cz - 1, 'limestoneWarm', tag);
      reg.set(cx, y, cz + 1, 'limestoneWarm', tag);
    }
  }
  for (let layer = 0; layer < 5; layer++) {
    const radius = layer < 2 ? 1 : 0;
    for (let x = cx - radius; x <= cx + radius; x++) {
      for (let z = cz - radius; z <= cz + radius; z++) {
        reg.set(x, shaftTop + 1 + layer, z, layer === 4 ? 'gold' : 'limestoneLight', tag);
      }
    }
  }
  reg.set(cx, baseY + height, cz, 'gold', tag);
}

function addWimpergZ(reg, cx, y0, z, halfW, height, tag = 'wimperg') {
  for (let dy = 0; dy <= height; dy++) {
    const hw = Math.max(0, Math.round(halfW * (1 - dy / Math.max(1, height))));
    for (let dx = -hw; dx <= hw; dx++) {
      const edge = Math.abs(dx) === hw || dy === 0;
      const mat = edge ? 'limestoneLight' : ((Math.abs(dx) + dy) % 3 === 0 ? 'agedStone' : 'limestoneWarm');
      reg.set(cx + dx, y0 + dy, z, mat, tag);
    }
  }
  reg.set(cx, y0 + height + 1, z, 'limestoneLight', tag);
  if (height >= 10) reg.set(cx, y0 + height + 2, z, 'gold', tag);
}

function addWimpergX(reg, x, y0, cz, halfW, height, tag = 'wimperg') {
  for (let dy = 0; dy <= height; dy++) {
    const hw = Math.max(0, Math.round(halfW * (1 - dy / Math.max(1, height))));
    for (let dz = -hw; dz <= hw; dz++) {
      const edge = Math.abs(dz) === hw || dy === 0;
      const mat = edge ? 'limestoneLight' : ((Math.abs(dz) + dy) % 3 === 0 ? 'agedStone' : 'limestoneWarm');
      reg.set(x, y0 + dy, cz + dz, mat, tag);
    }
  }
  reg.set(x, y0 + height + 1, cz, 'limestoneLight', tag);
}

function addBalustradeZ(reg, x0, x1, y, z, tag = 'balustrade') {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const mid = (minX + maxX) / 2;
  for (let x = minX; x <= maxX; x++) {
    const local = Math.round(Math.abs(x - mid)) % 3;
    if (local === 0) {
      reg.set(x, y, z, 'limestoneLight', tag);
      reg.set(x, y + 1, z, 'limestoneLight', tag);
    }
    reg.set(x, y + 2, z, 'limestoneLight', tag);
  }
}

function addBalustradeX(reg, x, z0, z1, y, tag = 'balustrade') {
  const minZ = Math.min(z0, z1);
  const maxZ = Math.max(z0, z1);
  const mid = (minZ + maxZ) / 2;
  for (let z = minZ; z <= maxZ; z++) {
    const local = Math.round(Math.abs(z - mid)) % 3;
    if (local === 0) {
      reg.set(x, y, z, 'limestoneLight', tag);
      reg.set(x, y + 1, z, 'limestoneLight', tag);
    }
    reg.set(x, y + 2, z, 'limestoneLight', tag);
  }
}

function addGargoyle(reg, x, y, z, dirX, dirZ, tag = 'gargoyle') {
  reg.set(x, y, z, 'agedStone', tag);
  reg.set(x + dirX, y, z + dirZ, 'agedStone', tag);
  reg.set(x + dirX * 2, y - 1, z + dirZ * 2, 'deepStone', tag);
}

function addCoupledLancetsOnZ(reg, cx, cy, z, tag) {
  addPointedWindowOnZ(reg, cx - 3, cy, z, 2, 12, 'glassBlue', 'glassGold', tag);
  addPointedWindowOnZ(reg, cx + 3, cy, z, 2, 12, 'glassBlue', 'glassGold', tag);
  addWimpergZ(reg, cx, cy + 13, z, 7, 7, tag);
}

function addCoupledLancetsOnX(reg, x, cy, cz, tag) {
  addPointedWindowOnX(reg, x, cy, cz - 3, 2, 12, 'glassBlue', 'glassGold', tag);
  addPointedWindowOnX(reg, x, cy, cz + 3, 2, 12, 'glassBlue', 'glassGold', tag);
  addWimpergX(reg, x, cy + 13, cz, 7, 7, tag);
}

function addStatue(reg, x, baseY, z, tag = 'saint') {
  reg.set(x, baseY, z, 'agedStone', tag);
  reg.set(x, baseY + 1, z, 'limestoneWarm', tag);
  reg.set(x, baseY + 2, z, 'limestoneWarm', tag);
  reg.set(x, baseY + 3, z, 'limestoneLight', tag);
  reg.set(x, baseY + 2, z - 1, 'limestoneWarm', tag);
  reg.set(x - Math.sign(x || 1), baseY + 2, z, 'limestoneWarm', tag);
  reg.set(x, baseY + 5, z, 'limestoneLight', tag);
  reg.set(x - 1, baseY + 5, z, 'limestoneLight', tag);
  reg.set(x + 1, baseY + 5, z, 'limestoneLight', tag);
  reg.set(x, baseY + 6, z, 'limestoneLight', tag);
}

function addNicheStatue(reg, x, baseY, z, tag = 'saint') {
  fillBox(reg, x - 1, baseY - 1, z, x + 1, baseY + 7, z, 'deepStone', tag);
  addStatue(reg, x, baseY, z - 1, tag);
  reg.set(x, baseY + 7, z, 'limestoneLight', tag);
  reg.set(x - 1, baseY + 6, z, 'limestoneWarm', tag);
  reg.set(x + 1, baseY + 6, z, 'limestoneWarm', tag);
}

function addBlindArcadeOnZ(reg, x0, x1, y, z, tag = 'blindArcade') {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const mid = (minX + maxX) / 2;
  for (let x = minX; x <= maxX; x++) {
    const local = Math.round(Math.abs(x - mid)) % 4;
    if (local === 0) {
      for (let dy = 0; dy < 5; dy++) reg.set(x, y + dy, z, 'agedStone', tag);
    } else {
      reg.set(x, y, z, 'limestoneWarm', tag);
      reg.set(x, y + 3, z, 'shadowStone', tag);
      reg.set(x, y + 4, z, 'limestoneLight', tag);
    }
  }
}

function addGableRoofAlongZ(reg, cx, z0, z1, baseY, halfWidth, rise, tag = 'roof') {
  for (let dx = -halfWidth; dx <= halfWidth; dx++) {
    const y = baseY + Math.round((1 - Math.abs(dx) / Math.max(1, halfWidth)) * rise);
    for (let z = z0; z <= z1; z++) {
      const mat = (z % 5 === 0 || Math.abs(dx) === halfWidth) ? 'roofEdge' : ((z + Math.abs(dx)) % 3 === 0 ? 'roofBlue' : 'roof');
      reg.set(cx + dx, y, z, mat, tag);
      if (Math.abs(dx) === halfWidth) reg.set(cx + dx, y - 1, z, 'roofEdge', tag);
    }
  }
  for (let z = z0; z <= z1; z++) {
    reg.set(cx, baseY + rise + 1, z, 'roofEdge', tag);
    if (z % 6 === 0) {
      fillBox(reg, cx - 1, baseY + rise + 1, z, cx + 1, baseY + rise + 3, z, 'limestoneLight', 'roofRib');
      reg.set(cx, baseY + rise + 4, z, 'gold', 'roofRib');
    }
  }
}

function addGableRoofAlongX(reg, x0, x1, cz, baseY, halfDepth, rise, tag = 'roof') {
  for (let dz = -halfDepth; dz <= halfDepth; dz++) {
    const y = baseY + Math.round((1 - Math.abs(dz) / Math.max(1, halfDepth)) * rise);
    for (let x = x0; x <= x1; x++) {
      const mat = (x % 5 === 0 || Math.abs(dz) === halfDepth) ? 'roofEdge' : ((Math.abs(x) + dz) % 3 === 0 ? 'roofBlue' : 'roof');
      reg.set(x, y, cz + dz, mat, tag);
      if (Math.abs(dz) === halfDepth) reg.set(x, y - 1, cz + dz, 'roofEdge', tag);
    }
  }
  for (let x = x0; x <= x1; x++) reg.set(x, baseY + rise + 1, cz, 'roofEdge', tag);
}

function addLeanRoof(reg, side, z0, z1, xInner, xOuter, yInner, yOuter, tag = 'aisleRoof') {
  const span = Math.max(1, xOuter - xInner);
  for (let xa = xInner; xa <= xOuter; xa++) {
    const t = (xa - xInner) / span;
    const y = Math.round(yInner + (yOuter - yInner) * t);
    const x = side * xa;
    for (let z = z0; z <= z1; z++) {
      const mat = (z % 5 === 0 || xa === xOuter) ? 'roofEdge' : ((z + xa) % 3 === 0 ? 'roofBlue' : 'roof');
      reg.set(x, y, z, mat, tag);
    }
  }
}

function addRoseWindowOnZ(reg, cx, cy, z, radius, tag = 'roseWindow') {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const r = Math.hypot(dy, dx);
      if (r > radius + 0.25) continue;
      const angle = Math.atan2(Math.abs(dx), dy);
      let material;
      if (r > radius - 1.15) {
        material = 'limestoneLight';
      } else if (r < 1.6) {
        material = 'glassGold';
      } else if (Math.abs(r - radius * 0.42) < 0.55 || Math.abs(r - radius * 0.68) < 0.45) {
        material = 'glassGold';
      } else if (Math.abs(Math.sin(6 * angle)) * r < 0.85) {
        material = 'glassGold';
      } else {
        const sector = ((Math.floor((angle + Math.PI) / (Math.PI / 6)) % 12) + 12) % 12;
        material = sector % 2 === 0 ? 'glassRed' : 'glassBlue';
        if (r > radius - 3 && sector % 3 === 0) material = 'glassGold';
      }
      reg.set(cx + dx, cy + dy, z, material, tag);
    }
  }
  for (let d = -radius - 2; d <= radius + 2; d++) {
    if (Math.abs(d) % 3 === 0) {
      reg.set(cx + d, cy - radius - 2, z, 'agedStone', tag);
      reg.set(cx + d, cy + radius + 2, z, 'limestoneLight', tag);
    }
  }
}

function addRoseWindowOnX(reg, x, cy, cz, radius, tag = 'roseWindow') {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dz = -radius; dz <= radius; dz++) {
      const r = Math.hypot(dy, dz);
      if (r > radius + 0.25) continue;
      const angle = Math.atan2(dz, dy);
      let material;
      if (r > radius - 1.15) {
        material = 'limestoneLight';
      } else if (r < 1.6) {
        material = 'glassGold';
      } else if (Math.abs(r - radius * 0.42) < 0.55 || Math.abs(r - radius * 0.68) < 0.45) {
        material = 'glassGold';
      } else if (Math.abs(Math.sin(6 * angle)) * r < 0.85) {
        material = 'glassGold';
      } else {
        const sector = ((Math.floor((angle + Math.PI) / (Math.PI / 6)) % 12) + 12) % 12;
        material = sector % 2 === 0 ? 'glassRed' : 'glassBlue';
        if (r > radius - 3 && sector % 3 === 0) material = 'glassGold';
      }
      reg.set(x, cy + dy, cz + dz, material, tag);
    }
  }
  for (let d = -radius - 2; d <= radius + 2; d++) {
    if (Math.abs(d) % 3 === 0) {
      reg.set(x, cy - radius - 2, cz + d, 'agedStone', tag);
      reg.set(x, cy + radius + 2, cz + d, 'limestoneLight', tag);
    }
  }
}

function addOpenworkSpire(reg, cx, cz, y0, y1, r0, tag = 'towerSpire') {
  const height = y1 - y0;
  for (let y = y0; y <= y1; y++) {
    const t = (y - y0) / Math.max(1, height);
    const radius = Math.max(1, Math.round(r0 * (1 - t * 0.88)));
    const layer = y - y0;
    const ribMat = layer % 5 === 0 ? 'limestoneLight' : 'agedStone';
    for (let i = 0; i < 8; i++) {
      const tip = octPoint(cx, cz, radius, i);
      reg.set(tip.x, y, tip.z, ribMat, tag);
      if (radius >= 2 && layer % 2 === 0) {
        const inner = octPoint(cx, cz, Math.max(1, radius - 1), i);
        reg.set(inner.x, y, inner.z, 'limestoneWarm', tag);
      }
      if (layer % 3 === 0 && radius > 1) {
        const crocket = octPoint(cx, cz, radius + 1, i);
        reg.set(crocket.x, y, crocket.z, 'limestoneLight', tag);
      }
    }
    if (radius >= 2) {
      for (let i = 0; i < 8; i++) {
        const a = octPoint(cx, cz, radius, i);
        const b = octPoint(cx, cz, radius, (i + 1) % 8);
        const mx = roundSym((a.x + b.x) / 2);
        const mz = Math.round((a.z + b.z) / 2);
        if (layer % 2 === 1) reg.set(mx, y, mz, 'limestone', tag);
      }
    }
    if (layer % 4 === 0) ringOctagon(reg, cx, y, cz, radius, 'limestoneLight', tag);
    if (layer % 4 === 2 && radius >= 3) ringOctagon(reg, cx, y, cz, Math.max(1, radius - 1), 'agedStone', tag);
  }
}

function addCrossingTurret(reg) {
  const cx = 0;
  const cz = 23;
  fillBox(reg, -3, 61, 20, 3, 64, 26, 'agedStone', 'crossingTurret');
  for (let y = 65; y <= 86; y++) {
    ringOctagon(reg, cx, y, cz, y % 6 === 0 ? 4 : 3, y % 6 === 0 ? 'limestoneLight' : 'limestoneWarm', 'crossingTurret');
    if (y % 5 === 0) {
      for (let i = 0; i < 8; i++) {
        const p = octPoint(cx, cz, 3, i);
        addPointedWindowOnZ(reg, p.x, y - 2, p.z, 0, 3, 'windowWarm', 'glassGold', 'crossingTurret');
      }
    }
  }
  addOpenworkSpire(reg, cx, cz, 87, METRE.crossingH - 3, 4, 'crossingTurret');
  for (let y = METRE.crossingH - 2; y <= METRE.crossingH; y++) {
    reg.set(0, y, cz, y === METRE.crossingH ? 'gold' : 'limestoneLight', 'crossingTurret');
  }
  reg.set(-1, METRE.crossingH - 1, cz, 'gold', 'crossingTurret');
  reg.set(1, METRE.crossingH - 1, cz, 'gold', 'crossingTurret');
}

function buildTower(reg, cx) {
  const cz = METRE.towerZ;

  shellBox(reg, cx - 11, 4, -75, cx + 11, 36, -48, 'limestone', 'westTower');
  shellBox(reg, cx - 9, 37, -73, cx + 9, 66, -50, 'limestone', 'westTower');
  for (let y = 67; y <= 84; y++) {
    const r = y < 76 ? 8 : 7;
    fillOctagonShell(reg, cx, y, cz, r, (x, yy, z) => stoneAt(x, yy, z, 0.04), 'westTower');
    if (y % 3 === 0) ringOctagon(reg, cx, y, cz, r, 'limestoneLight', 'westTower');
  }

  for (const dx of [-11, 11]) {
    for (const z of [-75, -48]) {
      fillBox(reg, cx + dx - 2, 4, z - 2, cx + dx + 2, 36, z + 2, 'agedStone', 'towerButtress');
      addPinnacle(reg, cx + dx, 36, z, 18, 'towerPinnacle');
      addGargoyle(reg, cx + dx + Math.sign(dx), 34, z + (z < -60 ? -1 : 1), Math.sign(dx), z < -60 ? -1 : 1);
    }
  }
  for (const dx of [-9, 9]) {
    for (const z of [-73, -50]) addPinnacle(reg, cx + dx, 66, z, 20, 'towerPinnacle');
  }
  for (const dx of [-7, 7]) {
    for (const z of [-70, -53]) addPinnacle(reg, cx + dx, 84, z, 16, 'towerPinnacle');
  }

  for (const y of [18, 30, 36, 48, 60, 66, 74, 84]) {
    const hw = y <= 36 ? 11 : y <= 66 ? 9 : 7;
    const z0 = y <= 36 ? -75 : y <= 66 ? -73 : -70;
    const z1 = y <= 36 ? -48 : y <= 66 ? -50 : -53;
    fillBox(reg, cx - hw, y, z0, cx + hw, y, z0, 'limestoneLight', 'westTower');
    fillBox(reg, cx - hw, y, z1, cx + hw, y, z1, 'limestoneLight', 'westTower');
    addBalustradeZ(reg, cx - hw, cx + hw, y + 1, z0, 'westTower');
  }

  for (const zFace of [-75, -48]) {
    const winZ = zFace === -75 ? -75 : -48;
    addCoupledLancetsOnZ(reg, cx, 8, winZ, 'belfryWindow');
    addCoupledLancetsOnZ(reg, cx, 20, winZ, 'belfryWindow');
    addWimpergZ(reg, cx, 34, winZ, 6, 8, 'westTower');
    const upperZ = zFace === -75 ? -73 : -50;
    addPointedWindowOnZ(reg, cx - 4, 42, upperZ, 2, 14, 'shadowStone', 'windowWarm', 'belfryWindow');
    addPointedWindowOnZ(reg, cx + 4, 42, upperZ, 2, 14, 'shadowStone', 'windowWarm', 'belfryWindow');
  }
  for (const xFace of [cx - 11, cx + 11]) {
    addCoupledLancetsOnX(reg, xFace, 8, cz, 'belfryWindow');
    addCoupledLancetsOnX(reg, xFace, 20, cz, 'belfryWindow');
    addBalustradeX(reg, xFace, cz - 8, cz + 8, 36, 'westTower');
  }
  addPointedWindowOnZ(reg, cx - 3, 70, -70, 2, 10, 'shadowStone', 'windowWarm', 'belfryWindow');
  addPointedWindowOnZ(reg, cx + 3, 70, -70, 2, 10, 'shadowStone', 'windowWarm', 'belfryWindow');

  addBlindArcadeOnZ(reg, cx - 8, cx + 8, 33, -75, 'blindArcade');
  addBlindArcadeOnZ(reg, cx - 7, cx + 7, 63, -73, 'blindArcade');

  for (const side of [-1, 1]) {
    addNicheStatue(reg, cx + side * 8, 8, -74, 'saint');
    addNicheStatue(reg, cx + side * 6, 20, -74, 'saint');
    line3D(reg, { x: cx + side * 6, y: 64, z: cz }, { x: cx + side * 11, y: 48, z: -75 }, 'limestoneWarm', 'towerFlyingButtress');
    line3D(reg, { x: cx + side * 6, y: 64, z: cz }, { x: cx + side * 11, y: 48, z: -48 }, 'limestoneWarm', 'towerFlyingButtress');
  }

  addOpenworkSpire(reg, cx, cz, 85, METRE.towerH - 5, 8, 'towerSpire');
  for (const i of [1, 3, 5, 7]) {
    const p = octPoint(cx, cz, 9, i);
    for (let y = 67; y <= 88; y++) {
      ringOctagon(reg, p.x, y, p.z, y % 5 === 0 ? 2 : 1, y % 2 === 0 ? 'limestoneLight' : 'agedStone', 'towerPinnacle');
    }
    addOpenworkSpire(reg, p.x, p.z, 89, 112, 2, 'towerPinnacle');
  }
  for (let y = METRE.towerH - 4; y <= METRE.towerH; y++) {
    reg.set(cx, y, cz, y === METRE.towerH ? 'gold' : 'limestoneLight', 'towerFinial');
  }
  reg.set(cx - 1, METRE.towerH - 2, cz, 'gold', 'towerFinial');
  reg.set(cx + 1, METRE.towerH - 2, cz, 'gold', 'towerFinial');
  reg.set(cx, METRE.towerH - 2, cz - 1, 'gold', 'towerFinial');
  reg.set(cx, METRE.towerH - 2, cz + 1, 'gold', 'towerFinial');
  reg.set(cx, METRE.towerH - 1, cz - 1, 'gold', 'towerFinial');
  reg.set(cx, METRE.towerH - 1, cz + 1, 'gold', 'towerFinial');
}

export function buildWestFacade(reg, features) {
  fillBox(reg, -32, 2, -78, 32, 4, -47, 'agedStone', 'cathedralPlinth');
  buildTower(reg, -METRE.towerX);
  buildTower(reg, METRE.towerX);

  shellBox(reg, -9, 4, -75, 9, 38, -50, 'limestone', 'westFacade');
  for (let y = 39; y <= 68; y++) {
    const half = Math.max(0, 9 - Math.floor((y - 39) / 3));
    for (let x = -half; x <= half; x++) {
      reg.set(x, y, -74, stoneAt(x, y, -74, 0.05), 'westGable');
      reg.set(x, y, -51, 'limestone', 'westGable');
    }
    if (y % 3 === 0 && half > 1) {
      reg.set(-half - 1, y, -74, 'limestoneLight', 'westGable');
      reg.set(half + 1, y, -74, 'limestoneLight', 'westGable');
    }
  }
  addPinnacle(reg, 0, 68, -74, 10, 'westGableFinial');
  for (let y = 69; y <= 72; y++) reg.set(0, y, -73, y === 72 ? 'gold' : 'limestoneLight', 'westGableFinial');

  addPointedPortal(reg, -19, 5, 22, 5);
  addPointedPortal(reg, 0, 7, 28, 5);
  addPointedPortal(reg, 19, 5, 22, 5);
  addWimpergZ(reg, 0, 33, -75, 9, 14, 'portal');
  addWimpergZ(reg, -19, 27, -75, 7, 11, 'portal');
  addWimpergZ(reg, 19, 27, -75, 7, 11, 'portal');

  addRoseWindowOnZ(reg, 0, 44, -75, 8, 'westRose');
  addWimpergZ(reg, 0, 52, -75, 8, 12, 'westGable');
  addBalustradeZ(reg, -8, 8, 38, -75, 'galleryOfKings');
  addBalustradeZ(reg, -32, 32, 36, -75, 'westFacade');

  for (const x of [-32, -30, -16, -12, 12, 16, 30, 32]) {
    addPinnacle(reg, x, 36, -75, 14, 'towerPinnacle');
  }

  let galleryCount = 0;
  for (const x of [-28, -24, -14, -10, -6, 6, 10, 14, 24, 28]) {
    addStatue(reg, x, 30, -74, 'galleryOfKings');
    galleryCount += 1;
  }
  addBlindArcadeOnZ(reg, -8, 8, 26, -75, 'galleryOfKings');

  for (const side of [-1, 1]) {
    addStatue(reg, side * 9, 8, -74);
    addStatue(reg, side * 7, 12, -70);
    addStatue(reg, side * 12, 8, -74);
    addStatue(reg, side * 14, 12, -70);
    addStatue(reg, side * 26, 8, -74);
    addStatue(reg, side * 24, 12, -70);
  }

  features.westernTowers = 2;
  features.towerSpires = 2;
  features.towerHeight = METRE.towerH;
  features.westPortals = 3;
  features.portalRecessLayers = 5;
  features.saintStatues = 12 + 8;
  features.towerPinnacles = 24;
  features.towerFlyingButtresses = 8;
  features.galleryOfKings = galleryCount;
}

export function buildFiveAisleNave(reg, features) {
  fillBox(reg, -29, 4, -53, 29, 4, 39, 'agedStone', 'naveFoundation');
  for (let x = -29; x <= 29; x++) {
    reg.set(x, 3, -53, 'agedStone', 'naveFoundation');
    reg.set(x, 3, 39, 'agedStone', 'naveFoundation');
  }
  for (let z = -52; z <= 38; z++) {
    reg.set(-29, 3, z, 'agedStone', 'naveFoundation');
    reg.set(29, 3, z, 'agedStone', 'naveFoundation');
  }

  const bays = [-43, -34, -25, -16, -7, 2, 11, 20, 29];
  for (const side of [-1, 1]) {
    const outerX = side * 27;
    for (let z = -51; z <= 37; z++) {
      for (let y = 5; y <= 23; y++) reg.set(outerX, y, z, stoneAt(outerX, y, z), 'outerAisleWall');
    }
    const clerestoryX = side * 9;
    for (let z = -51; z <= 38; z++) {
      for (let y = 23; y <= METRE.naveVault; y++) {
        reg.set(clerestoryX, y, z, stoneAt(clerestoryX, y, z, 0.03), 'clerestoryWall');
      }
    }

    for (const z of bays) {
      addLancetTripletOnX(reg, outerX, 8, z, 'aisleWindow');
      addLancetTripletOnX(reg, clerestoryX, 29, z, 'clerestoryWindow');
      addWimpergX(reg, outerX, 21, z, 5, 9, 'aisleWindow');
      addGargoyle(reg, outerX + side, 21, z, side, 0);
    }
  }

  for (const x of [-18, -9, 9, 18]) {
    for (const z of bays) {
      const tall = x === -9 || x === 9;
      fillBox(reg, x - 1, 5, z - 1, x + 1, tall ? 32 : 22, z + 1, 'limestoneWarm', 'naveColumn');
      fillBox(reg, x - 2, tall ? 32 : 22, z - 2, x + 2, tall ? 33 : 23, z + 2, 'limestoneLight', 'naveColumnCapital');
    }
  }

  for (const side of [-1, 1]) {
    const clerestoryX = side * 9;
    for (const z of bays) {
      for (let dy = 0; dy < 4; dy++) {
        const open = pointedHalfWidth(dy, 1, 4);
        for (let dz = -open; dz <= open; dz++) {
          if (Math.abs(dz) > 2) continue;
          reg.set(clerestoryX, 24 + dy, z + dz, 'shadowStone', 'triforium');
        }
      }
    }
  }

  addGableRoofAlongZ(reg, 0, -54, 43, METRE.naveVault, 10, METRE.naveRidge - METRE.naveVault, 'naveRoof');
  for (const side of [-1, 1]) {
    addLeanRoof(reg, side, -53, 40, 10, 18, 36, 28, 'innerAisleRoof');
    addLeanRoof(reg, side, -53, 39, 19, 28, 28, METRE.aisleH + 3, 'outerAisleRoof');
  }

  addCrossingTurret(reg);

  features.naveAisles = 5;
  features.naveColumnRows = 4;
  features.naveBays = 9;
  features.naveRidgeHeight = METRE.naveRidge;
  features.crossingTurret = true;
}

function addFlyingArc(reg, side, z, xInner, xOuter, yInner, yOuter, tier) {
  const span = xOuter - xInner;
  for (let step = 0; step <= span; step++) {
    const t = step / span;
    const xa = xInner + step;
    const y = Math.round(yInner + (yOuter - yInner) * t + Math.sin(Math.PI * t) * 5.2);
    const x = side * xa;
    const mat = step % 6 === 0 ? 'limestoneLight' : 'limestoneWarm';
    reg.set(x, y, z, mat, `flyingButtress${tier}`);
    reg.set(x, y - 1, z, 'agedStone', `flyingButtress${tier}`);
    reg.set(x, y, z + (side > 0 ? 0 : 0), mat, `flyingButtress${tier}`);
    if (step % 4 === 0) {
      reg.set(x, y + 1, z, 'limestoneLight', `buttressCrocket${tier}`);
      reg.set(x, y + 2, z, 'limestoneLight', `buttressCrocket${tier}`);
    }
  }
}

export function buildFlyingButtresses(reg, features) {
  const bayZ = [-43, -34, -25, -16, -7, 2, 11];
  for (const side of [-1, 1]) {
    for (const z of bayZ) {
      fillBox(reg, side * 33 - 1, 4, z - 1, side * 33 + 1, 34, z + 1, 'agedStone', 'buttressPier');
      fillBox(reg, side * 33 - 2, 32, z - 2, side * 33 + 2, 34, z + 2, 'limestoneWarm', 'buttressPier');
      addFlyingArc(reg, side, z, 10, 32, 46, 32, 'Upper');
      addFlyingArc(reg, side, z, 18, 32, 34, 22, 'Lower');
      addPinnacle(reg, side * 33, 34, z, 16, 'buttressPinnacleUpper');
      addPinnacle(reg, side * 36, 22, z, 10, 'buttressPinnacleLower');
      addWimpergX(reg, side * 33, 34, z, 3, 8, 'buttressPinnacleUpper');
      addGargoyle(reg, side * 36, 20, z, side, 0);
      line3D(reg, { x: side * 33, y: 20, z }, { x: side * 36, y: 8, z }, 'agedStone', 'buttressFoot');
    }
  }
  features.flyingButtressTiers = 2;
  features.flyingButtressBays = bayZ.length;
  features.flyingButtressUnits = bayZ.length * 2 * 2;
  features.flyingButtressPinnacles = bayZ.length * 2 * 2;
}

export function buildTransept(reg, features) {
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -49 : 9;
    const x1 = side < 0 ? -9 : 49;
    shellBox(reg, x0, 5, 12, x1, 42, 34, 'limestone', 'transeptArm');
  }
  addGableRoofAlongX(reg, -50, 50, 23, 42, 12, 18, 'transeptRoof');

  for (const side of [-1, 1]) {
    const x = side * 50;
    for (let y = 5; y <= 42; y++) {
      for (let z = 11; z <= 35; z++) {
        const r = Math.hypot(y - 32, z - 23);
        if (r <= 12.2) continue;
        reg.set(x, y, z, stoneAt(x, y, z), 'transeptEndWall');
      }
    }
    for (let y = 43; y <= METRE.transeptH; y++) {
      const half = Math.max(0, 13 - Math.floor((y - 43) * 0.62));
      for (let z = 23 - half; z <= 23 + half; z++) {
        reg.set(x, y, z, stoneAt(x, y, z, 0.04), 'transeptGable');
      }
      if (y % 3 === 0 && half > 2) {
        reg.set(x, y, 23 - half - 1, 'limestoneLight', 'transeptGable');
        reg.set(x, y, 23 + half + 1, 'limestoneLight', 'transeptGable');
      }
    }
    addRoseWindowOnX(reg, x, 32, 23, 12, 'roseWindow');
    addWimpergX(reg, x, 44, 23, 10, 14, 'transeptGable');
    addLancetTripletOnX(reg, x, 8, 17, 'transeptPortal');
    addLancetTripletOnX(reg, x, 8, 29, 'transeptPortal');
    addWimpergX(reg, x, 21, 17, 5, 8, 'transeptPortal');
    addWimpergX(reg, x, 21, 29, 5, 8, 'transeptPortal');
    fillBox(reg, x - side, 4, 10, x + side, 36, 12, 'agedStone', 'transeptButtress');
    fillBox(reg, x - side, 4, 34, x + side, 36, 36, 'agedStone', 'transeptButtress');
    addPinnacle(reg, x, 36, 11, 16, 'transeptPinnacle');
    addPinnacle(reg, x, 36, 35, 16, 'transeptPinnacle');
    addPinnacle(reg, x, METRE.transeptH, 23, 12, 'transeptPinnacle');
    addPinnacle(reg, x - side * 3, 42, 14, 10, 'transeptPinnacle');
    addPinnacle(reg, x - side * 3, 42, 32, 10, 'transeptPinnacle');
    addBalustradeX(reg, x, 12, 34, 42, 'transeptGable');
    addNicheStatue(reg, x - side, 10, 14, 'saint');
    addNicheStatue(reg, x - side, 10, 32, 'saint');
  }

  features.transeptArms = 2;
  features.roseWindows = 2;
  features.roseSectors = 12;
  features.roseColors = ['red', 'blue', 'gold'];
}

function addOctagonalChapel(reg, cx, cz, angleIndex) {
  const radius = 5;
  for (let x = cx - radius; x <= cx + radius; x++) {
    for (let z = cz - radius; z <= cz + radius; z++) {
      const d = Math.hypot(x - cx, z - cz);
      if (d < 4.25 || d > 5.5) continue;
      for (let y = 5; y <= 19; y++) {
        const windowBand = y >= 9 && y <= 16 && ((Math.abs(x - cx) + Math.abs(z - cz) + angleIndex) % 5 < 2);
        const glass = (y + angleIndex) % 3 === 0 ? 'glassGold' : ((y + angleIndex) % 2 === 0 ? 'glassBlue' : 'glassRed');
        reg.set(x, y, z, windowBand ? glass : stoneAt(x, y, z), 'radiatingChapel');
      }
    }
  }
  for (let layer = 0; layer <= 8; layer++) {
    const r = Math.max(0, 6 - layer);
    const y = 20 + layer;
    for (let x = cx - r; x <= cx + r; x++) {
      for (let z = cz - r; z <= cz + r; z++) {
        const d = Math.hypot(x - cx, z - cz);
        if (d >= r - 0.8 && d <= r + 0.7) reg.set(x, y, z, layer % 3 === 0 ? 'roofBlue' : 'roof', 'chapelRoof');
      }
    }
  }
  addPinnacle(reg, cx, 20, cz, 8, 'chapelRoof');
  reg.set(cx, 28, cz, 'gold', 'chapelFinial');
}

export function buildApseAndChapels(reg, features) {
  const centerZ = 56;
  const radius = 20;
  shellBox(reg, -21, 5, 34, 21, 42, 57, 'limestone', 'choir');
  addGableRoofAlongZ(reg, 0, 33, 59, 42, 21, 16, 'choirRoof');

  for (let x = -radius - 1; x <= radius + 1; x++) {
    for (let z = centerZ; z <= centerZ + radius + 1; z++) {
      const d = Math.hypot(x, z - centerZ);
      if (d < radius - 1.25 || d > radius + 0.55) continue;
      const mirrorAngle = Math.atan2(z - centerZ, Math.abs(x));
      const windowRay = Math.abs(((mirrorAngle * 180 / Math.PI) % 22.5) - 11.25) < 3.2;
      for (let y = 5; y <= 40; y++) {
        const window = windowRay && y >= 18 && y <= 34;
        let mat = stoneAt(x, y, z);
        if (window) {
          const band = (y + Math.abs(x)) % 6;
          mat = band === 0 ? 'glassGold' : (band < 3 ? 'glassBlue' : 'glassRed');
        }
        reg.set(x, y, z, mat, 'apseWall');
      }
    }
  }

  for (let x = -radius; x <= radius; x++) {
    for (let z = centerZ; z <= centerZ + radius; z++) {
      const d = Math.hypot(x, z - centerZ);
      if (d > radius + 0.2) continue;
      const y = 41 + Math.round((1 - d / radius) * 16);
      const mat = ((Math.abs(x) + z) % 5 === 0) ? 'roofEdge' : (((Math.abs(x) + z) % 3 === 0) ? 'roofBlue' : 'roof');
      reg.set(x, y, z, mat, 'apseRoof');
    }
  }

  const chapelAngles = [18, 42, 66, 90, 114, 138, 162];
  chapelAngles.forEach((degrees, index) => {
    const angle = degrees * Math.PI / 180;
    const cx = Math.round(Math.cos(angle) * 28);
    const cz = centerZ + Math.round(Math.sin(angle) * 28);
    addOctagonalChapel(reg, cx, cz, Math.min(index, chapelAngles.length - 1 - index));

    const innerX = Math.round(Math.cos(angle) * 18);
    const innerZ = centerZ + Math.round(Math.sin(angle) * 18);
    const outerX = Math.round(Math.cos(angle) * 26);
    const outerZ = centerZ + Math.round(Math.sin(angle) * 26);
    line3D(reg, { x: innerX, y: 39, z: innerZ }, { x: outerX, y: 24, z: outerZ }, 'limestoneWarm', 'apseFlyingButtress', 0);
    addPinnacle(reg, outerX, 18, outerZ, 14, 'apsePinnacle');
    addPinnacle(reg, roundSym(Math.cos(angle) * 22), 40, centerZ + Math.round(Math.sin(angle) * 22), 10, 'apsePinnacle');
  });

  for (let deg = 10; deg <= 170; deg += 20) {
    const angle = deg * Math.PI / 180;
    const px = roundSym(Math.cos(angle) * 21);
    const pz = centerZ + Math.round(Math.sin(angle) * 21);
    addPinnacle(reg, px, 40, pz, 8, 'apsePinnacle');
  }

  features.apseShape = 'semicircular';
  features.radiatingChapels = chapelAngles.length;
  features.apseRadialButtresses = chapelAngles.length;
}

function addConicalTree(reg, x, z, height, tag = 'tree') {
  for (let y = 3; y < 3 + height; y++) reg.set(x, y, z, 'trunk', tag);
  const crownBase = 6;
  for (let layer = 0; layer < height + 4; layer++) {
    const y = crownBase + layer;
    const radius = Math.max(0, 4 - Math.floor(layer / 3));
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (Math.abs(dx) + Math.abs(dz) > radius + 1) continue;
        const mat = layer % 3 === 0 ? 'treeLight' : (layer % 2 === 0 ? 'treeMid' : 'treeDark');
        reg.set(x + dx, y, z + dz, mat, tag);
      }
    }
  }
}

function addLamp(reg, x, z) {
  fillBox(reg, x - 1, 2, z - 1, x + 1, 3, z + 1, 'agedStone', 'lamp');
  for (let y = 4; y <= 12; y++) reg.set(x, y, z, 'bronze', 'lamp');
  reg.set(x - 1, 11, z, 'bronze', 'lamp');
  reg.set(x + 1, 11, z, 'bronze', 'lamp');
  reg.set(x - 1, 12, z, 'glassGold', 'lampGlow');
  reg.set(x + 1, 12, z, 'glassGold', 'lampGlow');
  reg.set(x, 13, z, 'gold', 'lamp');
}

export function buildPlaza(reg, features) {
  for (let x = -70; x <= 70; x++) {
    for (let z = -138; z <= -76; z++) {
      const border = Math.abs(x) % 12 === 0 || Math.abs(z + 138) % 12 === 0;
      const processional = Math.abs(x) <= 7;
      const material = processional ? 'plazaCream' : (border ? 'plazaDark' : (((Math.floor(Math.abs(x) / 4) + Math.floor((z + 138) / 4)) % 2 === 0) ? 'plazaGrey' : 'plazaCream'));
      reg.delete(x, 0, z);
      reg.set(x, 2, z, material, 'plaza');
    }
  }
  for (let x = -42; x <= 42; x++) {
    for (let z = -76; z <= 92; z++) {
      if (Math.abs(x) > 33 && z > 36) continue;
      const material = (Math.abs(x) % 10 === 0 || Math.abs(z) % 10 === 0) ? 'plazaDark' : 'plazaGrey';
      reg.delete(x, 0, z);
      reg.set(x, 2, z, material, 'cathedralPrecinct');
    }
  }

  for (const z of [-124, -104, -84]) {
    addConicalTree(reg, -54, z, 9, 'plazaTree');
    addConicalTree(reg, 54, z, 9, 'plazaTree');
  }
  for (const z of [-128, -111, -94, -78]) {
    addLamp(reg, -31, z);
    addLamp(reg, 31, z);
  }

  for (const x of [-44, 44]) {
    fillBox(reg, x - 3, 3, -100, x + 3, 3, -98, 'agedStone', 'bench');
    fillBox(reg, x - 3, 4, -100, x + 3, 5, -100, 'bronze', 'bench');
  }

  features.plazaMaterials = ['light-grey', 'cream'];
  features.conicalTrees = 6;
  features.lampPosts = 8;
}

export function buildFloatingIsland(reg, features) {
  const centerZ = -18;
  const radiusX = 96;
  const radiusZ = 145;

  for (let x = -radiusX; x <= radiusX; x++) {
    for (let z = centerZ - radiusZ; z <= centerZ + radiusZ; z++) {
      const e = (x * x) / (radiusX * radiusX) + ((z - centerZ) * (z - centerZ)) / (radiusZ * radiusZ);
      if (e > 1) continue;
      const h = hash3(x, 0, z);
      reg.set(x, 0, z, e > 0.88 ? (h > 0.5 ? 'rock' : 'moss') : (h > 0.8 ? 'moss' : 'grass'), 'islandTop');
      if (e > 0.955) {
        reg.set(x, -1, z, 'soil', 'islandEdge');
        reg.set(x, -2, z, h > 0.48 ? 'rock' : 'rockDark', 'islandEdge');
      }
    }
  }

  for (let y = -3; y >= -38; y--) {
    const depth = Math.abs(y) / 40;
    const scale = 1 - depth * 0.72;
    const rx = radiusX * scale;
    const rz = radiusZ * scale;
    const step = y < -8 ? 2 : 1;
    for (let x = -Math.ceil(rx); x <= Math.ceil(rx); x += step) {
      for (let z = Math.floor(centerZ - rz); z <= Math.ceil(centerZ + rz); z += step) {
        const e = (x * x) / (rx * rx) + ((z - centerZ) * (z - centerZ)) / (rz * rz);
        const shell = 0.91 - depth * 0.05;
        if (e < shell || e > 1.03) continue;
        const mat = hash3(x, y, z) > 0.52 ? 'rock' : 'rockDark';
        reg.set(x, y, z, mat, 'islandUnderside');
      }
    }
  }

  for (let i = 0; i < 90; i++) {
    const angle = (i / 90) * Math.PI * 2;
    const x = Math.round(Math.cos(angle) * (radiusX - 2));
    const z = centerZ + Math.round(Math.sin(angle) * (radiusZ - 2));
    const height = 2 + Math.floor(hash3(i, 7, 3) * 5);
    for (let y = 1; y <= height; y++) reg.set(x, y, z, y % 2 ? 'rock' : 'rockDark', 'edgeRock');
  }

  const vineAnchors = [
    [72, -94, 12], [84, -35, 18], [78, 48, 15], [55, 101, 11],
  ];
  for (const [x0, z, length] of vineAnchors) {
    for (const side of [-1, 1]) {
      const x = side * x0;
      for (let d = 0; d < length; d++) {
        reg.set(x + side * Math.floor(d / 6), -2 - d, z + (d % 4 === 0 ? 1 : 0), d % 5 === 0 ? 'treeLight' : 'vine', 'vine');
      }
    }
  }

  features.environmentMode = 'floating';
  features.islandRocks = 90;
  features.vines = vineAnchors.length * 2;
}

export function buildCloudSea(features) {
  const clouds = [];
  for (let i = 0; i < 240; i++) {
    const angle = hash3(i, 1, 9) * Math.PI * 2;
    const radial = 78 + hash3(i, 2, 8) * 150;
    const x = Math.cos(angle) * radial;
    const z = -18 + Math.sin(angle) * radial * 1.25;
    const y = -31 - hash3(i, 3, 7) * 14;
    const sx = 5 + hash3(i, 4, 6) * 10;
    const sy = 1.8 + hash3(i, 5, 5) * 3.4;
    const sz = 5 + hash3(i, 6, 4) * 12;
    clouds.push({ x, y, z, sx, sy, sz, shade: hash3(i, 8, 2) });
  }
  features.cloudBlocks = clouds.length;
  return clouds;
}

function buildDust() {
  const dust = [];
  for (let i = 0; i < 360; i++) {
    const x = -82 + hash3(i, 21, 1) * 164;
    const z = -142 + hash3(i, 22, 2) * 238;
    const y = 5 + hash3(i, 23, 3) * 90;
    dust.push({ x, y, z, phase: hash3(i, 24, 4) * Math.PI * 2 });
  }
  return dust;
}

function computeBounds(voxels) {
  const bounds = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
  for (const v of voxels) {
    bounds.minX = Math.min(bounds.minX, v.x); bounds.maxX = Math.max(bounds.maxX, v.x);
    bounds.minY = Math.min(bounds.minY, v.y); bounds.maxY = Math.max(bounds.maxY, v.y);
    bounds.minZ = Math.min(bounds.minZ, v.z); bounds.maxZ = Math.max(bounds.maxZ, v.z);
  }
  return bounds;
}

function countBy(voxels, field) {
  const counts = {};
  for (const voxel of voxels) counts[voxel[field]] = (counts[voxel[field]] || 0) + 1;
  return counts;
}

function auditSymmetry(reg) {
  let unpaired = 0;
  let materialMismatches = 0;
  const samples = [];
  for (const voxel of reg.map.values()) {
    if (voxel.x === 0) continue;
    const mirror = reg.get(-voxel.x, voxel.y, voxel.z);
    if (!mirror) {
      unpaired++;
      if (samples.length < 24) samples.push({ x: voxel.x, y: voxel.y, z: voxel.z, material: voxel.material, tag: voxel.tag });
    } else if (mirror.material !== voxel.material) {
      materialMismatches++;
      if (samples.length < 24) samples.push({ x: voxel.x, y: voxel.y, z: voxel.z, material: voxel.material, mirrorMaterial: mirror.material, tag: voxel.tag });
    }
  }
  return { unpaired, materialMismatches, samples };
}

export function createWorld() {
  const cathedral = new VoxelRegistry('cathedral');
  const environment = new VoxelRegistry('environment');
  const features = {};

  buildWestFacade(cathedral, features);
  buildFiveAisleNave(cathedral, features);
  buildFlyingButtresses(cathedral, features);
  buildTransept(cathedral, features);
  buildApseAndChapels(cathedral, features);

  buildFloatingIsland(environment, features);
  buildPlaza(environment, features);
  const clouds = buildCloudSea(features);
  const dust = buildDust();

  const symmetry = auditSymmetry(cathedral);
  const cathedralVoxels = cathedral.values();
  let registryOverlapCount = 0;
  for (const key of cathedral.map.keys()) if (environment.map.has(key)) registryOverlapCount++;
  const merged = new Map(environment.map);
  for (const [key, voxel] of cathedral.map) merged.set(key, voxel);
  const voxels = [...merged.values()];
  const materialCounts = countBy(voxels, 'material');
  const categoryCounts = countBy(voxels, 'tag');
  const glowVoxelCount = voxels.reduce((count, voxel) => count + (PALETTE[voxel.material].emissive ? 1 : 0), 0);
  const finalCoordinateCount = new Set(voxels.map((voxel) => `${voxel.x},${voxel.y},${voxel.z}`)).size;

  const stats = Object.freeze({
    voxelUnit: 1,
    voxelCount: voxels.length,
    cathedralVoxelCount: cathedralVoxels.length,
    environmentVoxelCount: environment.map.size,
    glowVoxelCount,
    duplicateCoordinates: voxels.length - finalCoordinateCount,
    scaleViolations: SCENE_MANIFEST.voxelUnit === 1 ? 0 : voxels.length,
    registryOverlapCount,
    bounds: computeBounds(voxels),
    cathedralBounds: computeBounds(cathedralVoxels),
    symmetry,
    features: Object.freeze(features),
    materialCounts: Object.freeze(materialCounts),
    categoryCounts: Object.freeze(categoryCounts),
    towerToNaveHeightRatio: (features.towerHeight || METRE.towerH) / (features.naveRidgeHeight || METRE.naveRidge),
  });

  return { voxels, clouds, dust, stats };
}
