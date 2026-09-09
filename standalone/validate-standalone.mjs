import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import postcss from 'postcss';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld, PALETTE, SCENE_MANIFEST } from '../src/world.js';
import { meshVoxels, packVoxel } from '../src/mesher.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outputPath = path.resolve(here, '..', '..', '科隆大教堂_体素黄昏_离线版.html');
const html = await readFile(outputPath, 'utf8');
const fileStat = await stat(outputPath);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
assert(scripts.length === 1, `Expected one inline script, found ${scripts.length}`);
assert(styles.length === 1, `Expected one inline style, found ${styles.length}`);
assert(!/\bsrc\s*=/i.test(scripts[0][1]), 'Inline script may not have src');
assert(!/<link\b[^>]*\bhref\s*=/i.test(html), 'External link resources are not allowed');

new vm.Script(scripts[0][2], { filename: '科隆大教堂.inline.js' });
postcss.parse(styles[0][1], { from: outputPath });
assert(!html.includes('/*__INLINE_JS__*/') && !html.includes('/*__INLINE_CSS__*/'), 'Unresolved build placeholder');
assert(!html.includes('\uFFFD'), 'Found Unicode replacement character');
assert(/<!doctype html>/i.test(html), 'Missing doctype');
assert(/<meta\s+charset=["']utf-8["']/i.test(html), 'Missing UTF-8 charset');
assert(/<meta\s+name=["']viewport["']/i.test(html), 'Missing viewport metadata');
assert(/<\/html>\s*$/i.test(html), 'HTML does not close cleanly');

const automaticRemote = [
  /<script\b[^>]*\bsrc\s*=\s*["']\s*(?:https?:)?\/\//i,
  /<link\b[^>]*\bhref\s*=\s*["']\s*(?:https?:)?\/\//i,
  /<(?:img|iframe|audio|video|source)\b[^>]*\bsrc\s*=\s*["']\s*(?:https?:)?\/\//i,
  /@import\s+(?:url\()?\s*["']?\s*(?:https?:)?\/\//i,
  /url\(\s*["']?\s*(?:https?:)?\/\//i,
].filter((pattern) => pattern.test(html));
assert(automaticRemote.length === 0, `Found ${automaticRemote.length} remote auto-resources`);

const networkCalls = [...scripts[0][2].matchAll(/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|WebTransport|importScripts)\s*\(|\.sendBeacon\s*\(|serviceWorker\s*\.\s*register\s*\(/g)];
assert(networkCalls.length === 0, `Found ${networkCalls.length} network API calls`);
assert(/connect-src\s+'none'/i.test(html), 'Offline CSP must block connections');

const requiredMarkers = [
  '科隆大教堂', 'KÖLNER DOM', '西立面', '五廊中殿', '南耳堂', '环形后殿',
  'buildWestFacade', 'buildFiveAisleNave', 'buildTransept', 'buildApseAndChapels',
  'buildFlyingButtresses', 'buildPlaza', 'buildFloatingIsland', 'buildCloudSea',
  '__CATHEDRAL_STATS__', 'VSMShadowMap', 'OrbitControls',
];
const missingMarkers = requiredMarkers.filter((marker) => !html.includes(marker));
assert(missingMarkers.length === 0, `Missing required markers: ${missingMarkers.join(', ')}`);

const viewCount = (html.match(/data-view=/g) || []).length;
assert(viewCount === 5, `Expected 5 architectural view buttons, found ${viewCount}`);
assert(html.includes('id="offline-error"'), 'Missing offline error fallback');
assert(html.includes('Content-Security-Policy'), 'Missing offline CSP');

const world = createWorld();
const stats = world.stats;
const features = stats.features;
assert(SCENE_MANIFEST.voxelUnit === 1 && stats.voxelUnit === 1, 'Voxel unit must equal 1');
assert(stats.voxelCount >= 120000 && stats.voxelCount <= 280000, `Unexpected voxel count: ${stats.voxelCount}`);
assert(stats.cathedralVoxelCount >= 50000 && stats.cathedralVoxelCount <= 170000, `Unexpected cathedral voxel count: ${stats.cathedralVoxelCount}`);
assert(stats.duplicateCoordinates === 0, 'Duplicate voxel coordinates reported');
assert(stats.scaleViolations === 0, 'Voxel scale violation reported');
assert(stats.symmetry.unpaired === 0, `Unpaired cathedral voxels: ${stats.symmetry.unpaired}`);
assert(stats.symmetry.materialMismatches === 0, `Mirrored material mismatches: ${stats.symmetry.materialMismatches}`);

const coordinateSet = new Set();
for (const voxel of world.voxels) {
  assert(Number.isInteger(voxel.x) && Number.isInteger(voxel.y) && Number.isInteger(voxel.z), 'Non-integer voxel coordinate');
  assert(Number.isFinite(voxel.x + voxel.y + voxel.z), 'Non-finite voxel coordinate');
  assert(PALETTE[voxel.material], `Unknown material: ${voxel.material}`);
  const key = `${voxel.x},${voxel.y},${voxel.z}`;
  assert(!coordinateSet.has(key), `Duplicate voxel: ${key}`);
  coordinateSet.add(key);
}

assert(features.westernTowers === 2 && features.towerSpires === 2, 'Western tower contract failed');
assert(features.towerHeight === 157 && features.naveRidgeHeight === 61, 'Published Cologne proportions failed');
assert(features.crossingTurret === true && features.galleryOfKings >= 8, 'Crossing fleche / gallery-of-kings contract failed');
assert(features.towerPinnacles >= 16 && features.towerFlyingButtresses >= 8, 'Tower ornament and flying-brace contract failed');
assert(features.naveAisles === 5 && features.naveColumnRows === 4 && features.naveBays === 9, 'Five-aisle nave contract failed');
assert(features.transeptArms === 2, 'Transept arm contract failed');
assert(features.roseWindows === 2 && features.roseSectors === 12, 'Rose-window contract failed');
assert(features.roseColors.join(',') === 'red,blue,gold', 'Rose-window palette contract failed');
assert((stats.materialCounts.glassRed || 0) > 100 && (stats.materialCounts.glassBlue || 0) > 100 && (stats.materialCounts.glassGold || 0) > 100, 'Rose-window colors are underrepresented');
assert(features.flyingButtressTiers === 2 && features.flyingButtressBays === 7 && features.flyingButtressUnits === 28, 'Double-tier flying-buttress contract failed');
assert(features.flyingButtressPinnacles === features.flyingButtressUnits, 'Every flying-buttress unit needs an associated pinnacle');
assert(features.westPortals === 3 && features.portalRecessLayers >= 4, 'West portal contract failed');
assert(features.saintStatues >= 8, 'Insufficient voxel saint statues');
assert(features.apseShape === 'semicircular' && features.radiatingChapels === 7, 'Apse and chapel contract failed');
assert(features.conicalTrees > 0 && features.conicalTrees % 2 === 0, 'Plaza tree symmetry contract failed');
assert(features.lampPosts > 0 && features.lampPosts % 2 === 0, 'Plaza lamp symmetry contract failed');
assert(features.environmentMode === 'floating' && features.islandRocks > 0 && features.vines > 0 && features.cloudBlocks > 0, 'Floating-island environment contract failed');
assert(stats.towerToNaveHeightRatio > 2.2, 'Tower-to-nave proportion is not sufficiently monumental');

const requiredGeneratedTags = [
  'westTower', 'towerSpire', 'towerFlyingButtress', 'portal', 'saint',
  'naveRoof', 'innerAisleRoof', 'outerAisleRoof', 'clerestoryWindow',
  'flyingButtressUpper', 'flyingButtressLower', 'buttressPinnacleUpper', 'buttressPinnacleLower',
  'transeptArm', 'roseWindow', 'apseWall', 'radiatingChapel', 'chapelFinial',
  'plaza', 'plazaTree', 'lamp', 'islandUnderside', 'vine',
  'crossingTurret', 'galleryOfKings', 'triforium', 'towerSpire',
];
const missingGeneratedTags = requiredGeneratedTags.filter((tag) => !stats.categoryCounts[tag]);
assert(missingGeneratedTags.length === 0, `Required geometry tags were not generated: ${missingGeneratedTags.join(', ')}`);
assert(stats.categoryCounts.chapelFinial === 7, `Expected 7 chapel finials, found ${stats.categoryCounts.chapelFinial}`);

for (const side of [-1, 1]) {
  const rose = world.voxels.filter((voxel) => voxel.tag === 'roseWindow' && Math.sign(voxel.x) === side);
  const colors = new Set(rose.map((voxel) => voxel.material));
  assert(rose.length > 250, `Rose window on side ${side} is too small`);
  assert(colors.has('glassRed') && colors.has('glassBlue') && colors.has('glassGold'), `Rose window on side ${side} is missing a required color`);
}

const portalDepths = new Set(world.voxels.filter((voxel) => voxel.tag === 'portal').map((voxel) => voxel.z));
assert(portalDepths.size >= 6, `Portal recess is too shallow: ${portalDepths.size} depth planes`);
const saintDepths = new Set(world.voxels.filter((voxel) => voxel.tag === 'saint').map((voxel) => voxel.z));
assert(saintDepths.size >= 4 && Math.max(...saintDepths) >= -70, 'Saint statues are not distributed through the recessed portals');

for (const mirroredTag of ['plazaTree', 'lamp', 'plaza']) {
  const tagMap = new Map(world.voxels.filter((voxel) => voxel.tag === mirroredTag).map((voxel) => [`${voxel.x},${voxel.y},${voxel.z}`, voxel.material]));
  for (const voxel of world.voxels.filter((item) => item.tag === mirroredTag && item.x !== 0)) {
    assert(tagMap.get(`${-voxel.x},${voxel.y},${voxel.z}`) === voxel.material, `${mirroredTag} is not mirrored at ${voxel.x},${voxel.y},${voxel.z}`);
  }
}

const mainSource = await readFile(path.resolve(here, '..', 'src', 'main.js'), 'utf8');
assert(/meshVoxels\(world\.voxels/.test(mainSource), 'Renderer must consume greedy-meshed voxels');
assert(/sparse-greedy-quads\+vertex-AO/.test(mainSource), 'Runtime stats must report the greedy+AO mesher');
assert(/MeshLambertMaterial/.test(mainSource), 'Solid voxels should use Lambert shading with baked AO');
assert(/shadowMap\.enabled\s*=\s*true/.test(mainSource), 'Renderer shadows must be enabled');
assert(/shadowMap\.autoUpdate\s*=\s*false/.test(mainSource) && /shadowMap\.needsUpdate\s*=\s*true/.test(mainSource), 'Static shadows must render once instead of every frame');
assert(/sun\.castShadow\s*=\s*true/.test(mainSource), 'Sun must cast shadows');
assert(/VSMShadowMap/.test(mainSource), 'Offline build must keep VSM shadows');

const solidMesh = meshVoxels(world.voxels, { emissive: false });
const glowMesh = meshVoxels(world.voxels, { emissive: true });
const totalTris = solidMesh.triangleCount + glowMesh.triangleCount;
assert(solidMesh.triangleCount > 10000, `Solid mesh is unexpectedly empty: ${solidMesh.triangleCount} triangles`);
assert(glowMesh.triangleCount > 100, `Glow mesh is unexpectedly empty: ${glowMesh.triangleCount} triangles`);
assert(totalTris < stats.voxelCount * 6, `Greedy mesh did not reduce triangles enough: ${totalTris}`);
assert(solidMesh.positions.every(Number.isFinite), 'Solid mesh contains non-finite positions');
assert(glowMesh.positions.every(Number.isFinite), 'Glow mesh contains non-finite positions');

const occupied = new Set(world.voxels.map((voxel) => packVoxel(voxel.x, voxel.y, voxel.z)));
const worldMins = [stats.bounds.minX - 0.5, stats.bounds.minY - 0.5, stats.bounds.minZ - 0.5];
const worldMaxs = [stats.bounds.maxX + 0.5, stats.bounds.maxY + 0.5, stats.bounds.maxZ + 0.5];

function validateMeshTopology(mesh, label) {
  assert(mesh.positions.length % 12 === 0, `${label} positions are not grouped into quads`);
  assert(mesh.normals.length === mesh.positions.length, `${label} normal count does not match positions`);
  assert(mesh.colors.length === mesh.positions.length, `${label} color count does not match positions`);
  assert(mesh.indices.length === mesh.quadCount * 6, `${label} index count does not match quads`);
  assert(mesh.positions.length / 12 === mesh.quadCount, `${label} vertex count does not match quads`);

  const vertexCount = mesh.positions.length / 3;
  let coveredFaceCells = 0;

  for (let indexOffset = 0; indexOffset < mesh.indices.length; indexOffset++) {
    assert(mesh.indices[indexOffset] < vertexCount, `${label} index ${mesh.indices[indexOffset]} exceeds ${vertexCount} vertices`);
  }

  for (let quad = 0; quad < mesh.quadCount; quad++) {
    const positionOffset = quad * 12;
    const normalOffset = quad * 12;
    const points = Array.from({ length: 4 }, (_, corner) => [
      mesh.positions[positionOffset + corner * 3],
      mesh.positions[positionOffset + corner * 3 + 1],
      mesh.positions[positionOffset + corner * 3 + 2],
    ]);
    const normal = [
      mesh.normals[normalOffset],
      mesh.normals[normalOffset + 1],
      mesh.normals[normalOffset + 2],
    ];
    const axis = normal.findIndex((value) => Math.abs(value) > 0.5);
    assert(axis >= 0 && normal.every((value, item) => item === axis || value === 0), `${label} quad ${quad} has a non-axis-aligned normal`);
    const sign = Math.sign(normal[axis]);
    assert(Math.abs(normal[axis]) === 1, `${label} quad ${quad} normal is not a unit vector`);

    for (const point of points) {
      for (let component = 0; component < 3; component++) {
        assert(
          point[component] >= worldMins[component] - 1e-6 && point[component] <= worldMaxs[component] + 1e-6,
          `${label} quad ${quad} escapes world bounds on axis ${component}: ${point[component]}`,
        );
      }
      assert(Math.abs(point[axis] - points[0][axis]) < 1e-6, `${label} quad ${quad} is not planar`);
    }

    const varyingAxes = [0, 1, 2].filter((component) => component !== axis);
    const [u, v] = varyingAxes;
    const minU = Math.min(...points.map((point) => point[u]));
    const maxU = Math.max(...points.map((point) => point[u]));
    const minV = Math.min(...points.map((point) => point[v]));
    const maxV = Math.max(...points.map((point) => point[v]));
    const width = maxU - minU;
    const height = maxV - minV;
    assert(Number.isInteger(width) && width >= 1, `${label} quad ${quad} has invalid width ${width}`);
    assert(Number.isInteger(height) && height >= 1, `${label} quad ${quad} has invalid height ${height}`);

    const triangle = [0, 1, 2].map((corner) => {
      const vertex = mesh.indices[quad * 6 + corner] * 3;
      return [mesh.positions[vertex], mesh.positions[vertex + 1], mesh.positions[vertex + 2]];
    });
    const edgeA = triangle[1].map((value, component) => value - triangle[0][component]);
    const edgeB = triangle[2].map((value, component) => value - triangle[0][component]);
    const cross = [
      edgeA[1] * edgeB[2] - edgeA[2] * edgeB[1],
      edgeA[2] * edgeB[0] - edgeA[0] * edgeB[2],
      edgeA[0] * edgeB[1] - edgeA[1] * edgeB[0],
    ];
    assert(cross[axis] * sign > 0, `${label} quad ${quad} winding opposes its normal`);

    const owner = [0, 0, 0];
    owner[axis] = points[0][axis] - sign * 0.5;
    assert(Number.isInteger(owner[axis]), `${label} quad ${quad} is not on a voxel boundary`);
    for (let iu = minU + 0.5; iu < maxU; iu += 1) {
      for (let iv = minV + 0.5; iv < maxV; iv += 1) {
        owner[u] = iu;
        owner[v] = iv;
        assert(Number.isInteger(iu) && Number.isInteger(iv), `${label} quad ${quad} has a non-voxel cell`);
        assert(occupied.has(packVoxel(owner[0], owner[1], owner[2])), `${label} quad ${quad} covers empty space at ${owner.join(',')}`);
        const neighbor = [...owner];
        neighbor[axis] += sign;
        assert(!occupied.has(packVoxel(neighbor[0], neighbor[1], neighbor[2])), `${label} quad ${quad} hides an internal face at ${owner.join(',')}`);
        coveredFaceCells += 1;
      }
    }
  }

  return coveredFaceCells;
}

const solidFaceCells = validateMeshTopology(solidMesh, 'Solid mesh');
const glowFaceCells = validateMeshTopology(glowMesh, 'Glow mesh');
const unitCube = meshVoxels([{ x: 0, y: 0, z: 0, material: 'limestone', tag: 'validate' }], { emissive: false });
assert(unitCube.quadCount === 6 && unitCube.triangleCount === 12, 'Unit cube must emit six faces');
const unitVerts = new Set();
for (let i = 0; i < unitCube.positions.length; i += 3) {
  unitVerts.add(`${unitCube.positions[i]},${unitCube.positions[i + 1]},${unitCube.positions[i + 2]}`);
}
assert(unitVerts.size === 8, `Unit cube must have 8 unique verts, found ${unitVerts.size}`);
for (const key of unitVerts) {
  const [x, y, z] = key.split(',').map(Number);
  assert(
    Math.abs(Math.abs(x) - 0.5) < 1e-6 && Math.abs(Math.abs(y) - 0.5) < 1e-6 && Math.abs(Math.abs(z) - 0.5) < 1e-6,
    `Unit-cube vertex ${key} is not on a ±0.5 corner`,
  );
}

const solidBlock = [];
for (let x = 0; x < 2; x++) {
  for (let y = 0; y < 2; y++) {
    for (let z = 0; z < 2; z++) solidBlock.push({ x, y, z, material: 'limestone', tag: 'validate' });
  }
}
const mergedBlock = meshVoxels(solidBlock, { emissive: false });
assert(mergedBlock.quadCount === 6, `2×2×2 same-material cube must greedy-merge to 6 quads, got ${mergedBlock.quadCount}`);
assert(mergedBlock.triangleCount === 12, `2×2×2 cube should stay 12 triangles after merge, got ${mergedBlock.triangleCount}`);

const hash = createHash('sha256').update(await readFile(outputPath)).digest('hex').toUpperCase();

console.log('STANDALONE_VALIDATION=OK');
console.log('CATHEDRAL_STRUCTURE=OK');
console.log('INLINE_JS_PARSE=OK');
console.log('INLINE_CSS_PARSE=OK');
console.log('REMOTE_AUTO_RESOURCES=0');
console.log('NETWORK_API_CALLS=0');
console.log(`ARCHITECTURAL_VIEWS=${viewCount}`);
console.log(`REQUIRED_MARKERS=${requiredMarkers.length}`);
console.log(`VOXELS=${stats.voxelCount}`);
console.log(`CATHEDRAL_VOXELS=${stats.cathedralVoxelCount}`);
console.log(`GREEDY_TRIS=${totalTris}`);
console.log(`GREEDY_REDUCTION=${(stats.voxelCount * 12 / totalTris).toFixed(2)}`);
console.log(`VISIBLE_FACE_CELLS=${solidFaceCells + glowFaceCells}`);
console.log('MESH_TOPOLOGY=OK');
console.log('VOXEL_SCALE_VIOLATIONS=0');
console.log('DUPLICATE_VOXELS=0');
console.log('SYMMETRY_UNPAIRED=0');
console.log('REQUIRED_FEATURES=ALL');
console.log(`BYTES=${fileStat.size}`);
console.log(`SHA256=${hash}`);
console.log(`OUTPUT=${outputPath}`);
