// Sparse greedy mesher + vertex AO. No DOM / Three.js dependency.

import { PALETTE } from './world.js';

const AO_CURVE = [0.52, 0.7, 0.86, 1];
const PACK_STRIDE_Y = 1024;
const PACK_STRIDE_Z = 1024 * 1024;
const PACK_BIAS = 512;

export function packVoxel(x, y, z) {
  return (x + PACK_BIAS) + (y + PACK_BIAS) * PACK_STRIDE_Y + (z + PACK_BIAS) * PACK_STRIDE_Z;
}

function srgbToLinear(channel) {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function unpackColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [
    srgbToLinear((n >> 16 & 255) / 255),
    srgbToLinear((n >> 8 & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ];
}

const PALETTE_RGB = Object.fromEntries(
  Object.entries(PALETTE).map(([name, config]) => [name, unpackColor(config.color)]),
);

function hashVariation(x, y, z, amount) {
  const n = Math.sin(Math.abs(x) * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  const unit = n - Math.floor(n);
  return 1 - amount * 0.46 + unit * amount;
}

function vertexAO(occupied, ox, oy, oz, ndx, ndy, ndz, nux, nuy, nuz, nvx, nvy, nvz, uSign, vSign) {
  const s1 = occupied.has(packVoxel(
    ox + ndx + nux * uSign,
    oy + ndy + nuy * uSign,
    oz + ndz + nuz * uSign,
  ));
  const s2 = occupied.has(packVoxel(
    ox + ndx + nvx * vSign,
    oy + ndy + nvy * vSign,
    oz + ndz + nvz * vSign,
  ));
  const corner = occupied.has(packVoxel(
    ox + ndx + nux * uSign + nvx * vSign,
    oy + ndy + nuy * uSign + nvy * vSign,
    oz + ndz + nuz * uSign + nvz * vSign,
  ));
  if (s1 && s2) return 0;
  return 3 - (s1 + s2 + corner);
}

function emptyMesh() {
  return {
    positions: new Float32Array(0),
    normals: new Float32Array(0),
    colors: new Float32Array(0),
    indices: new Uint32Array(0),
    triangleCount: 0,
    quadCount: 0,
    voxelCount: 0,
  };
}

function sliceKey(axis, slice, sign) {
  return axis + ((slice + 512) << 2) + ((sign > 0 ? 1 : 0) << 20);
}

function cellKey(i, j) {
  return i + 512 + (j + 512) * 2048;
}

/**
 * Merge visible faces of one emissive/solid layer into quads.
 * Walks existing voxels only — never scans empty bounding-box cells.
 */
export function meshVoxels(voxels, { emissive = false } = {}) {
  const occupied = new Set();
  const layer = [];

  for (const voxel of voxels) {
    occupied.add(packVoxel(voxel.x, voxel.y, voxel.z));
    if (Boolean(PALETTE[voxel.material].emissive) === emissive) layer.push(voxel);
  }

  if (layer.length === 0) return emptyMesh();

  const axes = [
    { d: 0, u: 1, v: 2 },
    // Keep (u × v) aligned with +d for every axis.  The Y slice used to be
    // encoded as X/Z but decoded as Z/X below, which transposed every
    // horizontal face and produced the long, floating "pixel spikes".
    { d: 1, u: 2, v: 0 },
    { d: 2, u: 0, v: 1 },
  ];

  const slices = new Map();

  for (const voxel of layer) {
    const pos = [voxel.x, voxel.y, voxel.z];
    for (const { d, u, v } of axes) {
      for (const sign of [1, -1]) {
        const nx = voxel.x + (d === 0 ? sign : 0);
        const ny = voxel.y + (d === 1 ? sign : 0);
        const nz = voxel.z + (d === 2 ? sign : 0);
        if (occupied.has(packVoxel(nx, ny, nz))) continue;

        const slice = sign > 0 ? pos[d] : pos[d] - 1;
        const key = sliceKey(d, slice, sign);
        let map = slices.get(key);
        if (!map) {
          map = new Map();
          slices.set(key, map);
        }
        map.set(cellKey(pos[u], pos[v]), voxel);
      }
    }
  }

  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  let quadCount = 0;

  for (const [key, cells] of slices) {
    const axis = key & 3;
    const slice = ((key >> 2) & 0x3ffff) - 512;
    const sign = (key >> 20) & 1 ? 1 : -1;
    const { u, v } = axes[axis];
    const nu = [0, 0, 0];
    const nv = [0, 0, 0];
    const nd = [0, 0, 0];
    nu[u] = 1;
    nv[v] = 1;
    nd[axis] = sign;

    const remaining = new Set(cells.keys());
    const ordered = [...remaining].sort((a, b) => a - b);

    for (const startKey of ordered) {
      if (!remaining.has(startKey)) continue;

      const start = cells.get(startKey);
      const i0 = (startKey & 2047) - 512;
      const j0 = (startKey / 2048 | 0) - 512;
      const material = start.material;

      let width = 1;
      while (remaining.has(cellKey(i0 + width, j0))) {
        const next = cells.get(cellKey(i0 + width, j0));
        if (!next || next.material !== material) break;
        width += 1;
      }

      let height = 1;
      growHeight: for (;;) {
        for (let du = 0; du < width; du++) {
          const nextKey = cellKey(i0 + du, j0 + height);
          if (!remaining.has(nextKey)) break growHeight;
          const next = cells.get(nextKey);
          if (!next || next.material !== material) break growHeight;
        }
        height += 1;
      }

      for (let dv = 0; dv < height; dv++) {
        for (let du = 0; du < width; du++) remaining.delete(cellKey(i0 + du, j0 + dv));
      }

      const origin = [0, 0, 0];
      origin[axis] = slice + 0.5;
      origin[u] = i0 - 0.5;
      origin[v] = j0 - 0.5;

      const rgb = PALETTE_RGB[material];
      const variationAmount = PALETTE[material].variation || 0;
      const corners = [
        { eu: 0, ev: 0 },
        { eu: 1, ev: 0 },
        { eu: 1, ev: 1 },
        { eu: 0, ev: 1 },
      ];

      const base = positions.length / 3;
      for (const { eu, ev } of corners) {
        const owner = [0, 0, 0];
        owner[axis] = sign > 0 ? slice : slice + 1;
        owner[u] = i0 + (eu === 0 ? 0 : width - 1);
        owner[v] = j0 + (ev === 0 ? 0 : height - 1);

        const uSign = eu === 0 ? -1 : 1;
        const vSign = ev === 0 ? -1 : 1;
        const ao = vertexAO(
          occupied,
          owner[0], owner[1], owner[2],
          nd[0], nd[1], nd[2],
          nu[0], nu[1], nu[2],
          nv[0], nv[1], nv[2],
          uSign, vSign,
        );
        const shade = AO_CURVE[ao] * hashVariation(owner[0], owner[1], owner[2], variationAmount);
        const cx = origin[0] + eu * width * nu[0] + ev * height * nv[0];
        const cy = origin[1] + eu * width * nu[1] + ev * height * nv[1];
        const cz = origin[2] + eu * width * nu[2] + ev * height * nv[2];
        positions.push(cx, cy, cz);
        normals.push(nd[0], nd[1], nd[2]);
        colors.push(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade);
      }

      if (sign > 0) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else indices.push(base, base + 3, base + 2, base, base + 2, base + 1);
      quadCount += 1;
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
    triangleCount: indices.length / 3,
    quadCount,
    voxelCount: layer.length,
  };
}
