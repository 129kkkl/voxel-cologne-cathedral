import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld, ENVIRONMENT, SCENE_MANIFEST } from './world.js';
import { meshVoxels } from './mesher.js';

const app = document.getElementById('app');
const sceneHost = document.getElementById('scene');
const errorPanel = document.getElementById('offline-error');

function showFatalError(error) {
  console.error('[Kölner Dom voxel scene]', error);
  document.getElementById('loading')?.setAttribute('hidden', '');
  if (errorPanel) errorPanel.hidden = false;
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function geometryFromMesh(data) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

function applyVoxelGrout(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVoxelWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvVoxelWorld = worldPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVoxelWorld;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 grid = abs(fract(vVoxelWorld + vec3(0.5)) - vec3(0.5));
        vec3 fw = max(fwidth(vVoxelWorld), vec3(1e-5));
        vec3 edge = smoothstep(vec3(0.0), fw * 1.35, grid);
        float ax = abs(vNormal.x);
        float ay = abs(vNormal.y);
        float az = abs(vNormal.z);
        float grout = ax > ay && ax > az ? edge.y * edge.z : ay > az ? edge.x * edge.z : edge.x * edge.y;
        diffuseColor.rgb *= mix(0.62, 1.0, grout);`,
      );
  };
  material.customProgramCacheKey = () => 'voxel-grout-v1';
}

function makeGreedyVoxelMesh(data, { emissive, name }) {
  const material = emissive
    ? new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      fog: true,
    })
    : new THREE.MeshLambertMaterial({
      vertexColors: true,
      fog: true,
    });
  if (!emissive) applyVoxelGrout(material);
  const mesh = new THREE.Mesh(geometryFromMesh(data), material);
  mesh.castShadow = !emissive;
  mesh.receiveShadow = !emissive;
  mesh.frustumCulled = true;
  mesh.name = name;
  return mesh;
}

function buildGradientSky() {
  const sunDirection = new THREE.Vector3().fromArray(ENVIRONMENT.sunPosition).normalize();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(ENVIRONMENT.skyTop) },
      midColor: { value: new THREE.Color('#5a3d72') },
      lowerMidColor: { value: new THREE.Color('#a8606e') },
      horizonColor: { value: new THREE.Color(ENVIRONMENT.skyHorizon) },
      sunDirection: { value: sunDirection },
      sunColor: { value: new THREE.Color('#ff9050') },
      nightFactor: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDirection;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldDirection = normalize(worldPosition.xyz - cameraPosition);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 lowerMidColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDirection;
      uniform vec3 sunColor;
      uniform float nightFactor;
      varying vec3 vWorldDirection;
      void main() {
        float h = normalize(vWorldDirection).y;
        vec3 color = mix(horizonColor, lowerMidColor, smoothstep(-0.06, 0.18, h));
        color = mix(color, midColor, smoothstep(0.14, 0.42, h));
        color = mix(color, topColor, smoothstep(0.36, 0.88, h));
        float sunDot = max(dot(normalize(vWorldDirection), normalize(sunDirection)), 0.0);
        color += sunColor * pow(sunDot, 14.0) * 0.75;
        color += vec3(1.0, 0.62, 0.32) * pow(sunDot, 3.5) * 0.28;
        float band = exp(-pow((h - 0.04) * 6.5, 2.0)) * 0.06;
        color += vec3(1.0, 0.55, 0.35) * band * (1.0 - nightFactor);
        float haze = 1.0 - smoothstep(-0.02, 0.20, abs(h));
        color = mix(color, horizonColor * 1.12, haze * 0.20);
        vec3 night = mix(vec3(0.10, 0.08, 0.20), vec3(0.025, 0.035, 0.09), smoothstep(-0.1, 0.6, h));
        color = mix(color, night, nightFactor * 0.88);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 18), material);
  sky.name = 'Purple to orange dusk sky';
  return sky;
}

function makeCloudSea(clouds) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    vertexColors: true,
    fog: true,
    toneMapped: true,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, clouds.length);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  clouds.forEach((cloud, index) => {
    dummy.position.set(cloud.x, cloud.y, cloud.z);
    dummy.scale.set(cloud.sx, cloud.sy, cloud.sz);
    dummy.rotation.y = cloud.shade * Math.PI;
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    color.set(cloud.shade > 0.55 ? '#f7ebe8' : '#ddd6ea').multiplyScalar(0.9 + cloud.shade * 0.12);
    mesh.setColorAt(index, color);
  });
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = -1;
  mesh.computeBoundingSphere();
  mesh.name = 'Voxel cloud sea';
  return mesh;
}

function makeDust(dust) {
  const positions = new Float32Array(dust.length * 3);
  dust.forEach((particle, index) => {
    positions[index * 3] = particle.x;
    positions[index * 3 + 1] = particle.y;
    positions[index * 3 + 2] = particle.z;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: '#f5d28b',
    size: 0.62,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Golden dusk motes';
  return points;
}

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,225,160,1)');
  gradient.addColorStop(0.2, 'rgba(255,190,90,.5)');
  gradient.addColorStop(0.5, 'rgba(255,150,50,.16)');
  gradient.addColorStop(1, 'rgba(255,100,30,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildGlowSprites(texture) {
  const group = new THREE.Group();
  group.name = 'Window glow sprites';
  const points = [
    { x: 0, y: 44, z: -76, s: 22 },
    { x: -19, y: 16, z: -65, s: 11 },
    { x: 0, y: 20, z: -65, s: 14 },
    { x: 19, y: 16, z: -65, s: 11 },
    { x: -19, y: 48, z: -73, s: 8 },
    { x: 19, y: 48, z: -73, s: 8 },
    { x: -50, y: 32, z: 23, s: 22 },
    { x: 50, y: 32, z: 23, s: 22 },
    { x: -50, y: 12, z: 17, s: 7 },
    { x: 50, y: 12, z: 17, s: 7 },
    { x: -50, y: 12, z: 29, s: 7 },
    { x: 50, y: 12, z: 29, s: 7 },
    { x: 0, y: 80, z: 23, s: 10 },
    { x: 0, y: 22, z: 84, s: 8 },
    { x: 12, y: 21, z: 82, s: 6 },
    { x: -12, y: 21, z: 82, s: 6 },
  ];
  for (const point of points) {
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: new THREE.Color('#ffb060'),
      opacity: 0.65,
      fog: true,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const sprite = new THREE.Mesh(new THREE.PlaneGeometry(point.s, point.s), material);
    sprite.position.set(point.x, point.y, point.z);
    sprite.renderOrder = 3;
    sprite.userData.baseOpacity = 0.65;
    group.add(sprite);
  }
  return group;
}

function buildStars() {
  const count = 900;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const radius = 360 + Math.random() * 100;
    positions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    positions[i * 3 + 1] = Math.abs(Math.cos(phi)) * radius * 0.8 + 40;
    positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: '#c8d0f0',
    size: 1.35,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
  });
  const stars = new THREE.Points(geometry, material);
  stars.name = 'Night stars';
  stars.frustumCulled = false;
  return stars;
}

async function startScene() {
  if (!sceneHost) throw new Error('Scene host is missing.');
  await nextFrame();

  const isMobile = window.innerWidth < 700;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
    preserveDrawingBuffer: false,
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  const initialDpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.75);
  renderer.setPixelRatio(initialDpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.domElement.setAttribute('aria-label', '可拖拽旋转的科隆大教堂三维体素场景');
  renderer.domElement.tabIndex = 0;
  sceneHost.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(ENVIRONMENT.skyTop);
  scene.fog = new THREE.FogExp2(ENVIRONMENT.fog, ENVIRONMENT.fogDensity);
  const duskFog = scene.fog;
  const sky = buildGradientSky();
  scene.add(sky);

  const camera = new THREE.PerspectiveCamera(43, window.innerWidth / window.innerHeight, 0.2, 850);
  camera.position.set(124, 86, -208);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 42, -8);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.enablePan = false;
  controls.minDistance = 52;
  controls.maxDistance = 390;
  controls.minPolarAngle = 0.18;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.rotateSpeed = 0.58;
  controls.zoomSpeed = 0.72;
  controls.autoRotate = false;

  const hemisphere = new THREE.HemisphereLight('#baa6d0', '#2a252c', 1.58);
  scene.add(hemisphere);
  const ambient = new THREE.AmbientLight('#7d688e', 0.36);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(ENVIRONMENT.sunColor, 4.65);
  sun.position.fromArray(ENVIRONMENT.sunPosition);
  sun.target.position.set(0, 24, -8);
  sun.castShadow = true;
  const shadowSize = isMobile ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 430;
  sun.shadow.camera.left = -140;
  sun.shadow.camera.right = 140;
  sun.shadow.camera.top = 190;
  sun.shadow.camera.bottom = -120;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 1.2;
  scene.add(sun, sun.target);

  const rim = new THREE.DirectionalLight('#9b91dc', 1.8);
  rim.position.set(105, 76, 102);
  rim.target.position.set(0, 24, 15);
  scene.add(rim, rim.target);

  const fill = new THREE.DirectionalLight('#ffd9c2', 1.1);
  fill.position.set(55, 22, -130);
  fill.target.position.set(0, 25, -25);
  scene.add(fill, fill.target);

  for (const side of [-1, 1]) {
    const roseLight = new THREE.PointLight(side < 0 ? '#d7555a' : '#4e73d5', 18, 32, 2);
    roseLight.position.set(side * 47, 30, 23);
    scene.add(roseLight);
  }

  const sunDiscMaterial = new THREE.MeshBasicMaterial({
    color: '#ffb464',
    fog: false,
    toneMapped: false,
    transparent: true,
    depthWrite: false,
  });
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(9, 18, 12), sunDiscMaterial);
  sunDisc.position.copy(new THREE.Vector3().fromArray(ENVIRONMENT.sunPosition).normalize().multiplyScalar(220));
  sunDisc.name = 'Dusk sun disc';
  scene.add(sunDisc);

  const world = createWorld();
  await nextFrame();
  const meshStarted = performance.now();
  const solidData = meshVoxels(world.voxels, { emissive: false });
  const glowData = meshVoxels(world.voxels, { emissive: true });
  const meshMs = performance.now() - meshStarted;
  const solidVoxels = makeGreedyVoxelMesh(solidData, {
    emissive: false,
    name: 'Cathedral and island voxels',
  });
  const glowVoxels = makeGreedyVoxelMesh(glowData, {
    emissive: true,
    name: 'Cathedral glow voxels',
  });
  scene.add(solidVoxels, glowVoxels);

  const cloudSea = makeCloudSea(world.clouds);
  scene.add(cloudSea);
  const dust = makeDust(world.dust);
  scene.add(dust);
  const glows = buildGlowSprites(makeGlowTexture());
  scene.add(glows);
  const stars = buildStars();
  scene.add(stars);

  const countElement = document.getElementById('voxel-count');
  if (countElement) countElement.textContent = world.stats.voxelCount.toLocaleString('zh-CN');

  const runtimeStats = Object.freeze({
    ...world.stats,
    sceneManifest: SCENE_MANIFEST,
    meshing: Object.freeze({
      algorithm: 'sparse-greedy-quads+vertex-AO',
      solidQuads: solidData.quadCount,
      glowQuads: glowData.quadCount,
      triangleCount: solidData.triangleCount + glowData.triangleCount,
      naiveTriangleCount: world.stats.voxelCount * 12,
      reduction: Number(((world.stats.voxelCount * 12) / Math.max(1, solidData.triangleCount + glowData.triangleCount)).toFixed(2)),
      meshMs: Number(meshMs.toFixed(1)),
    }),
    rendering: Object.freeze({
      renderer: 'Three.js WebGLRenderer',
      controls: 'OrbitControls',
      shadowType: 'VSMShadowMap',
      shadowEnabled: true,
      warmKeyLightFromLeft: true,
      fog: 'FogExp2',
      skyGradient: [ENVIRONMENT.skyTop, ENVIRONMENT.skyMid, ENVIRONMENT.skyHorizon],
    }),
  });
  window.__CATHEDRAL_STATS__ = runtimeStats;

  const viewPresets = {
    west: { position: [124, 86, -208], target: [0, 42, -8], duration: 1800 },
    nave: { position: [-122, 62, -6], target: [0, 34, -2], duration: 1800 },
    rose: { position: [132, 52, 26], target: [48, 32, 23], duration: 1600 },
    apse: { position: [104, 76, 148], target: [0, 32, 58], duration: 1900 },
    aerial: { position: [156, 178, -138], target: [0, 28, -8], duration: 2200 },
  };
  const viewOrder = Object.keys(viewPresets);
  let activeView = 'west';
  let transition = null;
  let tourEnabled = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastTourAt = performance.now();
  let fogOn = true;
  let nightFactor = 0;
  let nightTarget = 0;

  function updateActiveButton(name) {
    document.querySelectorAll('[data-view]').forEach((button) => {
      button.classList.toggle('active', button.dataset.view === name);
    });
  }

  function goToView(name, durationOverride) {
    const preset = viewPresets[name];
    if (!preset) return;
    activeView = name;
    updateActiveButton(name);
    transition = {
      startedAt: performance.now(),
      duration: durationOverride ?? preset.duration,
      startPosition: camera.position.clone(),
      startTarget: controls.target.clone(),
      endPosition: new THREE.Vector3().fromArray(preset.position),
      endTarget: new THREE.Vector3().fromArray(preset.target),
    };
    lastTourAt = performance.now();
  }

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => goToView(button.dataset.view));
  });

  const tourButton = document.getElementById('tour-toggle');
  function syncTourButton() {
    tourButton?.setAttribute('aria-pressed', String(tourEnabled));
  }
  syncTourButton();
  tourButton?.addEventListener('click', () => {
    tourEnabled = !tourEnabled;
    lastTourAt = performance.now();
    syncTourButton();
  });

  const fogButton = document.getElementById('fog-toggle');
  fogButton?.addEventListener('click', () => {
    fogOn = !fogOn;
    scene.fog = fogOn ? duskFog : null;
    applyNight(nightFactor);
    fogButton.setAttribute('aria-pressed', String(fogOn));
  });

  document.getElementById('reset-view')?.addEventListener('click', () => goToView('west'));
  renderer.domElement.addEventListener('dblclick', () => goToView('west'));
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    showFatalError(new Error('WebGL context lost'));
  });

  const nightButton = document.getElementById('night-toggle');
  function applyNight(factor) {
    sky.material.uniforms.nightFactor.value = factor;
    const top = new THREE.Color().lerpColors(
      new THREE.Color(ENVIRONMENT.skyTop),
      new THREE.Color(ENVIRONMENT.nightSkyTop),
      factor,
    );
    scene.background = top;
    if (fogOn) {
      if (!scene.fog) scene.fog = duskFog;
      scene.fog.color.lerpColors(new THREE.Color(ENVIRONMENT.fog), new THREE.Color(ENVIRONMENT.nightFog), factor);
      scene.fog.density = ENVIRONMENT.fogDensity + (ENVIRONMENT.nightFogDensity - ENVIRONMENT.fogDensity) * factor;
    }
    sun.intensity = 4.65 * (1 - factor) + 0.28 * factor;
    sun.color.set(ENVIRONMENT.sunColor).lerp(new THREE.Color(ENVIRONMENT.moonColor), factor);
    rim.intensity = 1.8 * (1 - factor) + 0.45 * factor;
    fill.intensity = 1.1 * (1 - factor) + 0.22 * factor;
    hemisphere.intensity = 1.58 * (1 - factor) + 0.32 * factor;
    ambient.intensity = 0.36 * (1 - factor) + 0.1 * factor;
    renderer.toneMappingExposure = 1.08 - factor * 0.16;
    stars.material.opacity = factor * 0.85;
    sunDiscMaterial.opacity = 1 - factor * 0.85;
    sunDiscMaterial.color.set('#ffb464').lerp(new THREE.Color('#d8dff5'), factor);
    glows.children.forEach((sprite) => {
      sprite.material.opacity = sprite.userData.baseOpacity * (1 + factor * 1.35);
    });
  }
  function toggleNight() {
    nightTarget = nightTarget > 0.5 ? 0 : 1;
    nightButton?.setAttribute('aria-pressed', String(nightTarget > 0.5));
  }
  nightButton?.addEventListener('click', toggleNight);

  const fullscreenButton = document.getElementById('fullscreen-btn');
  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  }
  fullscreenButton?.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    fullscreenButton?.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
  });

  controls.addEventListener('start', () => {
    transition = null;
    lastTourAt = performance.now();
  });

  window.addEventListener('keydown', (event) => {
    if (event.key >= '1' && event.key <= '5') goToView(viewOrder[Number(event.key) - 1]);
    const key = event.key.toLowerCase();
    if (key === 't') {
      tourEnabled = !tourEnabled;
      syncTourButton();
    }
    if (key === 'n') toggleNight();
    if (key === 'f') toggleFullscreen();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let previousTime = performance.now();
  let elapsed = 0;
  let frameSampleTotal = 0;
  let frameSampleCount = 0;
  let dprAdjusted = false;

  function animate(now) {
    requestAnimationFrame(animate);
    const delta = Math.min(50, now - previousTime);
    previousTime = now;
    elapsed += delta * 0.001;

    if (transition) {
      const raw = Math.min(1, (now - transition.startedAt) / transition.duration);
      const eased = raw < 0.5 ? 4 * raw * raw * raw : 1 - ((-2 * raw + 2) ** 3) / 2;
      camera.position.lerpVectors(transition.startPosition, transition.endPosition, eased);
      controls.target.lerpVectors(transition.startTarget, transition.endTarget, eased);
      if (raw >= 1) transition = null;
    }

    if (tourEnabled && !transition && now - lastTourAt > 12500) {
      const next = (viewOrder.indexOf(activeView) + 1) % viewOrder.length;
      goToView(viewOrder[next], 2400);
    }

    if (Math.abs(nightFactor - nightTarget) > 0.001) {
      nightFactor += (nightTarget - nightFactor) * Math.min(1, delta * 0.003);
      applyNight(nightFactor);
    }

    cloudSea.position.x = Math.sin(elapsed * 0.035) * 7;
    cloudSea.position.z = Math.cos(elapsed * 0.028) * 5;
    dust.rotation.y = elapsed * 0.006;
    dust.material.opacity = 0.36 + Math.sin(elapsed * 0.7) * 0.08;
    glows.children.forEach((sprite) => sprite.quaternion.copy(camera.quaternion));
    stars.rotation.y = elapsed * 0.006;

    controls.update();
    renderer.render(scene, camera);

    if (!dprAdjusted && frameSampleCount < 150) {
      frameSampleTotal += delta;
      frameSampleCount += 1;
      if (frameSampleCount === 150) {
        const averageFrameMs = frameSampleTotal / frameSampleCount;
        if (averageFrameMs > 27 && renderer.getPixelRatio() > 1.05) {
          renderer.setPixelRatio(1);
          renderer.setSize(window.innerWidth, window.innerHeight);
        }
        dprAdjusted = true;
      }
    }
  }

  renderer.render(scene, camera);
  requestAnimationFrame(() => {
    app?.classList.add('is-ready');
    requestAnimationFrame(animate);
  });
}

startScene().catch(showFatalError);
