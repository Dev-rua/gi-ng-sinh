import * as THREE from 'three';
import { CONFIG } from './config.js';

// ============================================================================
// Phase 4: Pink Butterfly Burst + Volumetric 3D Particle Heart + "I love you"
// ============================================================================

const HEART_PARTICLE_VERTEX = /* glsl */ `
  attribute vec3 aHeartPos;
  attribute vec3 aSnowOrigin;  // Vị trí xuất phát trong vùng tuyết rơi ở background
  attribute vec3 aColor;
  attribute float aReveal;     // Thứ tự hút về tụ thành trái tim (0..1)
  attribute float aSize;
  attribute float aPhase;
  attribute float aShell;      // 1 = vỏ ngoài trái tim, 0 = lõi trong
  attribute float aFallSpeed;  // Tốc độ rơi tuyết ban đầu

  uniform float uTime;
  uniform float uBurstTime;
  uniform float uPixelRatio;
  uniform float uForm;         // 0 -> 1 hút tuyết nền tụ thành trái tim
  uniform float uDisperse;     // 0 -> 1 tan ra thành tuyết rơi lại

  varying vec3 vColor;
  varying float vAlpha;
  varying float vCrystal;
  varying float vRot;
  varying float vForm;
  varying float vDetail;

  void main() {
    float localT = clamp((uForm * 1.48 - aReveal * 0.52), 0.0, 1.0);
    float ease = localT < 0.5
      ? 4.0 * localT * localT * localT
      : 1.0 - pow(-2.0 * localT + 2.0, 3.0) * 0.5;

    // Xuất phát từ tinh thể tuyết đang rơi lơ lửng ở background
    vec3 snowPos = aSnowOrigin;
    snowPos.x += sin(uTime * 0.55 + aPhase) * 0.72 * (1.0 - ease);
    snowPos.y -= min(uBurstTime, 2.5) * aFallSpeed * (1.0 - ease);

    // Đường cong xoáy nhẹ khi hút tinh thể tuyết về khối trái tim
    float flightEnv = sin(ease * 3.14159265);
    float swirlAng = (1.0 - ease) * 4.2 + aPhase;
    vec3 swirlOffset = vec3(
      cos(swirlAng) * flightEnv * 1.15,
      sin(swirlAng * 0.8) * flightEnv * 0.65,
      sin(swirlAng) * flightEnv * 1.15
    );

    float beat = 1.0 + (0.026 * sin(uTime * 2.5) + 0.012 * sin(uTime * 5.0)) * ease;
    vec3 targetPos = aHeartPos * beat;
    targetPos.x += cos(uTime * 1.5 + aPhase * 3.0) * 0.022 * ease;
    targetPos.y += sin(uTime * 1.8 + aPhase * 2.3) * 0.022 * ease;
    targetPos.z += sin(uTime * 1.3 + aPhase * 4.1) * 0.022 * ease;

    vec3 pos = mix(snowPos, targetPos, ease) + swirlOffset;

    // Khi thoát trái tim: tinh thể tản ra và rơi nhẹ như tuyết
    if (uDisperse > 0.001) {
      vec3 dir = normalize(aHeartPos + vec3(0.001, 0.2, 0.001));
      float dEase = uDisperse * uDisperse;
      pos += dir * (3.2 + fract(aPhase * 2.7) * 3.8) * dEase;
      pos.y -= (1.8 + aFallSpeed * 2.0) * dEase;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float twinkle = 0.64 + 0.36 * sin(uTime * (2.3 + fract(aPhase) * 2.4) + aPhase * 4.0);
    float enterFade = smoothstep(0.0, 0.14, uForm);
    float fadeOut = 1.0 - uDisperse;

    // Bay từ background giữ dáng bông tuyết to rõ, tụ vào tim co gọn sắc nét
    float sizeFactor = mix(1.38, 0.92, ease) * (0.88 + 0.22 * twinkle);
    gl_PointSize = clamp(
      aSize * sizeFactor * uPixelRatio * (18.0 / max(-mvPosition.z, 1.0)),
      0.0,
      48.0
    );
    gl_Position = projectionMatrix * mvPosition;

    // Chuyển màu từ trắng xanh băng của tuyết nền sang bảng màu trái tim
    vec3 snowIceCol = vec3(0.76, 0.92, 1.0);
    vColor = mix(snowIceCol, aColor, smoothstep(0.28, 0.94, ease));
    vCrystal = aShell * twinkle;
    float spinDir = fract(aPhase * 3.1) > 0.5 ? 1.0 : -1.0;
    vRot = aPhase + uTime * (0.45 + fract(aPhase) * 0.85) * spinDir;
    vForm = ease;
    vDetail = smoothstep(7.0, 18.0, gl_PointSize);
    vAlpha = enterFade * fadeOut * mix(0.72, (0.56 + 0.44 * twinkle) * mix(0.68, 1.0, aShell), ease);
  }
`;

const HEART_PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vCrystal;
  varying float vRot;
  varying float vForm;
  varying float vDetail;

  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    if (vAlpha < 0.01) discard;
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float c = cos(vRot);
    float s = sin(vRot);
    vec2 rp = mat2(c, -s, s, c) * p;

    // Tinh thể bông tuyết 6 cánh sắc nét
    float angle = atan(rp.y, rp.x);
    float sector = 1.04719755;
    float a = abs(mod(angle + sector * 0.5, sector) - sector * 0.5);
    vec2 q = vec2(cos(a), sin(a)) * r;

    float d = sdSegment(q, vec2(0.0, 0.0), vec2(0.86, 0.0));
    d = min(d, sdSegment(q, vec2(0.24, 0.0), vec2(0.208, 0.12)));
    d = min(d, sdSegment(q, vec2(0.44, 0.0), vec2(0.62, 0.22)));
    d = min(d, sdSegment(q, vec2(0.68, 0.0), vec2(0.82, 0.12)));

    float flakeSharp = smoothstep(0.068, 0.014, d);
    float flakeGlow = exp(-d * 12.0) * 0.36;
    float core = exp(-r * r * 14.0);
    float halo = smoothstep(1.0, 0.0, r) * (0.34 + 0.18 * vForm);

    float crystalShape = clamp(flakeSharp * 1.05 + flakeGlow + core * 0.85, 0.0, 1.3);
    float softDot = core * 0.95 + halo;
    float intensity = mix(softDot, crystalShape + halo * 0.35, vDetail);

    vec3 col = mix(vColor, vec3(1.0, 0.98, 1.0), clamp(flakeSharp * 0.55 + core * 0.45 + vCrystal * 0.2, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(intensity, 0.0, 1.18) * vAlpha);
  }
`;

const PINK_BUTTERFLY_VERTEX = /* glsl */ `
  attribute vec3 aBurstDir;     // Outward burst velocity direction
  attribute vec4 aFlightParams; // x: burstDist, y: flapSpeed, z: scale, w: phase
  attribute vec3 aColorTint;

  uniform float uTime;
  uniform float uBurstTime;     // Seconds elapsed since burst triggered
  uniform float uOpacity;

  varying vec2 vUv;
  varying vec3 vTint;
  varying float vPhase;
  varying float vAlpha;

  vec3 evalHeartButterflyPos(float bt, vec3 dir, float dist, float phase) {
    float burstEase = 1.0 - exp(-bt * 1.35);
    float driftT = bt * 0.48 + phase;
    vec3 c = dir * dist * burstEase;
    c.x += sin(driftT * 1.25 + phase) * 1.45 * burstEase;
    c.y += cos(driftT * 0.95 + phase * 1.7) * 1.05 * burstEase + sin(bt * 0.45 + phase) * 0.35;
    c.z += sin(driftT * 0.85 + phase * 2.3) * 1.15 * burstEase;
    return c;
  }

  void main() {
    vUv = uv;
    vTint = aColorTint;
    vPhase = aFlightParams.w;

    if (uOpacity <= 0.008) {
      vAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float burstDist = aFlightParams.x;
    float flapSpeed = aFlightParams.y;
    float scale = aFlightParams.z;
    float phase = aFlightParams.w;

    vec3 center = evalHeartButterflyPos(uBurstTime, aBurstDir, burstDist, phase);
    vec3 nextCenter = evalHeartButterflyPos(uBurstTime + 0.03, aBurstDir, burstDist, phase);

    // Giữ cánh mở đẹp hướng về camera (+Z) trong khi đầu vẫn xoay theo hướng bay
    vec3 vel = normalize(nextCenter - center + vec3(0.0001, 0.0001, 0.0));
    vec3 forward = normalize(vec3(vel.x, vel.y, vel.z * 0.32) + vec3(0.0, 0.001, 0.0));
    vec3 camBias = normalize(vec3(0.0, 0.16, 0.98));
    if (abs(dot(forward, camBias)) > 0.94) {
      camBias = vec3(0.0, 1.0, 0.0);
    }
    vec3 right = normalize(cross(forward, camBias));
    vec3 wingUp = normalize(cross(right, forward));

    // Nhịp đập cánh mềm mại quanh trục thân (local x = 0)
    float flap = sin(uTime * flapSpeed * 0.82 + phase * 5.0) * 0.60 + 0.16;
    float cs = cos(flap);
    float sn = sin(flap);

    float popScale = scale * smoothstep(0.0, 0.38, uBurstTime);
    vec3 local = position * popScale;
    vec3 flapped = vec3(
      local.x * cs,
      abs(local.x) * sn,
      local.y
    );

    vec3 worldPos = center + right * flapped.x + wingUp * flapped.y + forward * flapped.z;
    vAlpha = smoothstep(0.0, 0.25, uBurstTime) * uOpacity;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const PINK_BUTTERFLY_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vTint;
  varying float vPhase;
  varying float vAlpha;

  void main() {
    if (vAlpha < 0.008) discard;

    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.04) discard;

    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float shimmerA = 0.5 + 0.5 * sin(vUv.x * 26.0 + uTime * 3.0 + vPhase) * cos(vUv.y * 26.0 - uTime * 2.4);
    float shimmerB = 0.5 + 0.5 * sin((vUv.x + vUv.y) * 34.0 - uTime * 3.8 + vPhase * 2.0);
    float sparkle = pow(shimmerA, 5.0) * 0.58 + pow(shimmerB, 8.0) * 0.45;
    float rimGlow = smoothstep(0.76, 0.05, tex.a) * 0.58;
    float veinGlow = smoothstep(0.54, 0.94, lum) * 0.24;

    vec3 baseCol = mix(tex.rgb, tex.rgb * vTint, 0.22) * 1.24;
    vec3 col = baseCol
      + vec3(1.0, 0.66, 0.94) * (rimGlow + veinGlow)
      + vec3(1.0, 0.95, 1.0) * sparkle;

    gl_FragColor = vec4(col, tex.a * vAlpha);
  }
`;

export class Heart3DController {
  constructor(app) {
    this.app = app;
    this.sceneManager = app.sceneManager;
    this.textLayer = document.getElementById('heart-text-layer');

    this.active = false;
    this.mode = 'idle'; // 'idle' | 'entering' | 'active' | 'exiting'
    this.formProgress = 0;
    this.disperseProgress = 0;
    this.burstTime = 0;
    this.butterflyOpacity = 0;

    // 3D tilt state with clamped smooth damping
    this.tilt = {
      curX: 0,
      curY: 0,
      targetX: 0,
      targetY: 0,
      velX: 0,
      velY: 0,
      dragging: false,
      lastPtrX: 0,
      lastPtrY: 0,
      hasHandControl: false,
    };

    this.heartGroup = new THREE.Group();
    this.heartGroup.visible = false;
    this.sceneManager.scene.add(this.heartGroup);

    this._buildTextDOM();
    this._initHeartParticles();
    this._initPinkButterflies();
    this._bindPointerDrag();

    this._onUpdate = this._onUpdate.bind(this);
    this._onResize = this._onResize.bind(this);

    this.sceneManager.registerUpdatable(this._onUpdate);
    window.addEventListener('resize', this._onResize, { passive: true });
    this._updateResponsiveScale();
  }

  _buildTextDOM() {
    this.textLayer.innerHTML = `
      <div class="heart-text-stage">
        <span id="heart-love-text" class="heart-love-text"></span>
      </div>
    `;
    this.loveTextEl = document.getElementById('heart-love-text');
    this.loveTextEl.textContent = CONFIG.card.heartText;
  }

  _initHeartParticles() {
    const count = CONFIG.particleCounts.heart;
    const positions = new Float32Array(count * 3);
    const heartPos = new Float32Array(count * 3);
    const snowOrigin = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const reveals = new Float32Array(count);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const shells = new Float32Array(count);
    const fallSpeeds = new Float32Array(count);

    const cBlue = new THREE.Color(CONFIG.colors.heartBlue);
    const cViolet = new THREE.Color(CONFIG.colors.heartViolet);
    const cLavender = new THREE.Color(CONFIG.colors.treeLavender);
    const cPink = new THREE.Color(CONFIG.colors.heartPink);
    const cWhite = new THREE.Color('#ffffff');
    const tmpCol = new THREE.Color();

    const scaleXY = 0.255;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;

      const t = Math.random() * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy =
        13 * Math.cos(t) -
        5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) -
        Math.cos(4 * t);

      const isShell = Math.random() < 0.72;
      const radial = isShell
        ? 0.82 + Math.random() * 0.2
        : Math.pow(Math.random(), 0.55) * 0.84;

      const edgeFactor = Math.sqrt(Math.max(0.02, 1.0 - Math.min(0.98, radial * radial * 0.85)));
      const tipPinch = THREE.MathUtils.clamp((hy + 17) / 26, 0.15, 1.0);
      const maxDepth = 2.05 * edgeFactor * tipPinch;

      let z;
      if (isShell) {
        const sign = Math.random() < 0.5 ? 1 : -1;
        z = sign * maxDepth * (0.55 + Math.random() * 0.45);
      } else {
        z = (Math.random() - 0.5) * 2 * maxDepth;
      }

      const x = hx * scaleXY * radial;
      const y = (hy + 1.8) * scaleXY * radial;

      heartPos[i3] = x;
      heartPos[i3 + 1] = y;
      heartPos[i3 + 2] = z;

      // Vị trí xuất phát rải khắp vùng tuyết rơi ở background
      const ox = (Math.random() - 0.5) * 34;
      const oy = (Math.random() - 0.5) * 22;
      const oz = -7 + Math.random() * 14;
      snowOrigin[i3] = ox;
      snowOrigin[i3 + 1] = oy;
      snowOrigin[i3 + 2] = oz;

      // Tinh thể ở gần tim tụ trước, tinh thể xa kéo luồng về sau
      const distNorm = THREE.MathUtils.clamp(Math.hypot(ox, oy) / 18.0, 0, 1);
      reveals[i] = Math.min(0.98, distNorm * 0.65 + Math.random() * 0.35);
      shells[i] = isShell ? 1.0 : 0.0;
      phases[i] = Math.random() * Math.PI * 2;
      fallSpeeds[i] = 0.45 + Math.random() * 0.90;

      const roll = Math.random();
      if (roll < 0.28) {
        tmpCol.copy(cBlue).lerp(cWhite, Math.random() * 0.35);
      } else if (roll < 0.56) {
        tmpCol.copy(cViolet).lerp(cLavender, Math.random() * 0.6);
      } else if (roll < 0.86) {
        tmpCol.copy(cPink).lerp(cLavender, Math.random() * 0.35);
      } else {
        tmpCol.copy(cWhite).lerp(cBlue, 0.3);
      }

      colors[i3] = tmpCol.r;
      colors[i3 + 1] = tmpCol.g;
      colors[i3 + 2] = tmpCol.b;

      sizes[i] = isShell ? 4.6 + Math.random() * 5.2 : 3.2 + Math.random() * 3.8;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aHeartPos', new THREE.BufferAttribute(heartPos, 3));
    geometry.setAttribute('aSnowOrigin', new THREE.BufferAttribute(snowOrigin, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aReveal', new THREE.BufferAttribute(reveals, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aShell', new THREE.BufferAttribute(shells, 1));
    geometry.setAttribute('aFallSpeed', new THREE.BufferAttribute(fallSpeeds, 1));

    this.heartUniforms = {
      uTime: { value: 0 },
      uBurstTime: { value: 0 },
      uPixelRatio: { value: this.sceneManager.renderer.getPixelRatio() },
      uForm: { value: 0 },
      uDisperse: { value: 0 },
    };

    this.heartMaterial = new THREE.ShaderMaterial({
      vertexShader: HEART_PARTICLE_VERTEX,
      fragmentShader: HEART_PARTICLE_FRAGMENT,
      uniforms: this.heartUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.heartPoints = new THREE.Points(geometry, this.heartMaterial);
    this.heartPoints.frustumCulled = false;
    this.heartPoints.renderOrder = 32;
    this.heartGroup.add(this.heartPoints);
  }

  _initPinkButterflies() {
    const count = CONFIG.particleCounts.butterfliesPink;
    const vertsPerButterfly = 12;
    const totalVerts = count * vertsPerButterfly;

    const positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const burstDirs = new Float32Array(totalVerts * 3);
    const flightParams = new Float32Array(totalVerts * 4);
    const colorTints = new Float32Array(totalVerts * 3);

    // Đúng tỷ lệ vuông 1:1 khớp ảnh assets/butterfly.png
    const rightQuadPos = [
      0, -0.5, 0,   0.5, -0.5, 0,   0.5, 0.5, 0,
      0, -0.5, 0,   0.5, 0.5, 0,    0, 0.5, 0,
    ];
    const leftQuadPos = [
      0, -0.5, 0,   -0.5, 0.5, 0,   -0.5, -0.5, 0,
      0, -0.5, 0,   0, 0.5, 0,      -0.5, 0.5, 0,
    ];
    const rightUv = [
      0.5, 0,   1.0, 0,   1.0, 1,
      0.5, 0,   1.0, 1,   0.5, 1,
    ];
    const leftUv = [
      0.5, 0,   0.0, 1,   0.0, 0,
      0.5, 0,   0.5, 1,   0.0, 1,
    ];

    const palette = [
      new THREE.Color('#ff8cd6'),
      new THREE.Color('#ffb5eb'),
      new THREE.Color('#df9cff'),
      new THREE.Color('#ffc4e6'),
    ];
    const tmpDir = new THREE.Vector3();

    // Chọn 4 con nổi bật to hơn xung quanh trái tim
    const heroSet = new Set([0, Math.floor(count * 0.28), Math.floor(count * 0.56), Math.floor(count * 0.82)]);

    for (let b = 0; b < count; b++) {
      const isHero = heroSet.has(b);
      const az = (b / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const el = (Math.random() - 0.46) * 1.15;
      tmpDir.set(Math.cos(az) * 1.45, Math.sin(el) * 1.05, (isHero ? 0.42 : (Math.random() - 0.3)) * 0.85).normalize();

      const burstDist = isHero ? 4.8 + Math.random() * 2.4 : 3.6 + Math.random() * 5.8;
      const flapSpeed = isHero ? 7.2 + Math.random() * 2.2 : 8.5 + Math.random() * 4.5;
      let scale;
      if (isHero) scale = 1.45 + Math.random() * 0.55;
      else if (Math.random() < 0.5) scale = 0.78 + Math.random() * 0.36;
      else scale = 0.42 + Math.random() * 0.28;

      const phase = Math.random() * Math.PI * 2;
      const tint = palette[b % palette.length];

      const vBase = b * vertsPerButterfly;
      for (let v = 0; v < 6; v++) {
        const rv = vBase + v;
        positions[rv * 3] = rightQuadPos[v * 3];
        positions[rv * 3 + 1] = rightQuadPos[v * 3 + 1];
        positions[rv * 3 + 2] = rightQuadPos[v * 3 + 2];
        uvs[rv * 2] = rightUv[v * 2];
        uvs[rv * 2 + 1] = rightUv[v * 2 + 1];

        burstDirs[rv * 3] = tmpDir.x;
        burstDirs[rv * 3 + 1] = tmpDir.y;
        burstDirs[rv * 3 + 2] = tmpDir.z;
        flightParams[rv * 4] = burstDist;
        flightParams[rv * 4 + 1] = flapSpeed;
        flightParams[rv * 4 + 2] = scale;
        flightParams[rv * 4 + 3] = phase;
        colorTints[rv * 3] = tint.r;
        colorTints[rv * 3 + 1] = tint.g;
        colorTints[rv * 3 + 2] = tint.b;

        const lv = vBase + 6 + v;
        positions[lv * 3] = leftQuadPos[v * 3];
        positions[lv * 3 + 1] = leftQuadPos[v * 3 + 1];
        positions[lv * 3 + 2] = leftQuadPos[v * 3 + 2];
        uvs[lv * 2] = leftUv[v * 2];
        uvs[lv * 2 + 1] = leftUv[v * 2 + 1];

        burstDirs[lv * 3] = tmpDir.x;
        burstDirs[lv * 3 + 1] = tmpDir.y;
        burstDirs[lv * 3 + 2] = tmpDir.z;
        flightParams[lv * 4] = burstDist;
        flightParams[lv * 4 + 1] = flapSpeed;
        flightParams[lv * 4 + 2] = scale;
        flightParams[lv * 4 + 3] = phase;
        colorTints[lv * 3] = tint.r;
        colorTints[lv * 3 + 1] = tint.g;
        colorTints[lv * 3 + 2] = tint.b;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('aBurstDir', new THREE.BufferAttribute(burstDirs, 3));
    geometry.setAttribute('aFlightParams', new THREE.BufferAttribute(flightParams, 4));
    geometry.setAttribute('aColorTint', new THREE.BufferAttribute(colorTints, 3));

    this.butterflyUniforms = {
      uMap: { value: null },
      uTime: { value: 0 },
      uBurstTime: { value: 0 },
      uOpacity: { value: 0 },
    };

    this.butterflyMaterial = new THREE.ShaderMaterial({
      vertexShader: PINK_BUTTERFLY_VERTEX,
      fragmentShader: PINK_BUTTERFLY_FRAGMENT,
      uniforms: this.butterflyUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.pinkButterflies = new THREE.Mesh(geometry, this.butterflyMaterial);
    this.pinkButterflies.frustumCulled = false;
    this.pinkButterflies.visible = false;
    this.pinkButterflies.renderOrder = 34;
    this.sceneManager.scene.add(this.pinkButterflies);

    // Dùng trực tiếp ảnh assets/butterfly.png (không dùng SRGBColorSpace để giữ đúng sắc hồng phấn sáng)
    const bImg = new Image();
    bImg.crossOrigin = 'anonymous';
    bImg.onload = () => {
      const prepared =
        typeof this.sceneManager._prepareButterflyTexture === 'function'
          ? this.sceneManager._prepareButterflyTexture(bImg)
          : bImg;
      const tex = new THREE.CanvasTexture(prepared);
      tex.needsUpdate = true;
      this.butterflyUniforms.uMap.value = tex;
      if (this.active) {
        this.pinkButterflies.visible = true;
      }
    };
    bImg.src = CONFIG.assets.butterfly;
  }

  _bindPointerDrag() {
    const onDown = (e) => {
      if (!this.active) return;
      if (e.target && e.target.closest && e.target.closest('button, .hud, .fallback-toolbar, .help-card')) {
        return;
      }
      this.tilt.dragging = true;
      this.tilt.hasHandControl = false;
      this.tilt.lastPtrX = e.clientX;
      this.tilt.lastPtrY = e.clientY;
      document.body.classList.add('heart-dragging');
    };

    const onMove = (e) => {
      if (!this.tilt.dragging || !this.active) return;
      const dx = e.clientX - this.tilt.lastPtrX;
      const dy = e.clientY - this.tilt.lastPtrY;
      this.tilt.lastPtrX = e.clientX;
      this.tilt.lastPtrY = e.clientY;

      this.tilt.targetY = THREE.MathUtils.clamp(this.tilt.targetY + dx * 0.0075, -0.95, 0.95);
      this.tilt.targetX = THREE.MathUtils.clamp(this.tilt.targetX + dy * 0.0065, -0.62, 0.62);
    };

    const onUp = () => {
      if (!this.tilt.dragging) return;
      this.tilt.dragging = false;
      document.body.classList.remove('heart-dragging');
    };

    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
  }

  // Called by gestures.js with normalized hand offset nx, ny in [-1, 1]
  setHandTilt(nx, ny) {
    if (!this.active || this.tilt.dragging) return;
    this.tilt.hasHandControl = true;
    this.tilt.targetY = THREE.MathUtils.clamp(nx * 0.82, -0.85, 0.85);
    this.tilt.targetX = THREE.MathUtils.clamp(ny * 0.50, -0.52, 0.52);
  }

  clearHandTilt() {
    this.tilt.hasHandControl = false;
  }

  enter() {
    if (this.active) return;
    this.active = true;
    this.mode = 'entering';
    this.formProgress = 0;
    this.disperseProgress = 0;
    this.burstTime = 0;
    this.heartUniforms.uBurstTime.value = 0;
    this.butterflyOpacity = 1.0;

    this.tilt.curX = 0;
    this.tilt.curY = 0;
    this.tilt.targetX = 0;
    this.tilt.targetY = 0;
    this.tilt.velX = 0;
    this.tilt.velY = 0;
    this.tilt.hasHandControl = false;

    this.heartGroup.visible = true;
    this.pinkButterflies.visible = Boolean(this.butterflyUniforms.uMap.value);
    this.textLayer.classList.remove('hidden');
    this.loveTextEl.classList.remove('is-visible');
    document.body.classList.add('heart-interactive');
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    this.mode = 'exiting';
    this.disperseProgress = 0;
    this.tilt.dragging = false;
    this.tilt.hasHandControl = false;

    this.loveTextEl.classList.remove('is-visible');
    document.body.classList.remove('heart-interactive', 'heart-dragging');
  }

  _updateResponsiveScale() {
    const mobileScale = window.innerWidth < 560 ? 0.72 : window.innerWidth < 900 ? 0.86 : 1.0;
    this.heartGroup.scale.setScalar(mobileScale);
  }

  _onUpdate(delta, elapsedTime) {
    if (this.mode === 'idle') return;

    this.heartUniforms.uTime.value = elapsedTime;
    this.butterflyUniforms.uTime.value = elapsedTime;

    if (this.mode === 'entering' || this.mode === 'active') {
      this.burstTime += delta;
      this.butterflyUniforms.uBurstTime.value = this.burstTime;
      this.heartUniforms.uBurstTime.value = this.burstTime;

      const bFade = this.burstTime < 0.35 ? this.burstTime / 0.35 : 0.98;
      this.butterflyOpacity = bFade;
      this.butterflyUniforms.uOpacity.value = this.butterflyOpacity;

      if (this.mode === 'entering') {
        this.formProgress = Math.min(1.0, this.formProgress + delta / 2.25);
        this.heartUniforms.uForm.value = this.formProgress;
        this.heartUniforms.uDisperse.value = 0;

        if (this.formProgress >= 0.68) {
          this.loveTextEl.classList.add('is-visible');
        }
        if (this.formProgress >= 1.0) {
          this.mode = 'active';
        }
      }

      if (!this.tilt.dragging && !this.tilt.hasHandControl) {
        const idleAlpha = 1.0 - Math.exp(-delta * 1.6);
        this.tilt.targetY += (Math.sin(elapsedTime * 0.65) * 0.16 - this.tilt.targetY) * idleAlpha;
        this.tilt.targetX += (Math.cos(elapsedTime * 0.5) * 0.06 - this.tilt.targetX) * idleAlpha;
      }

      const rotRate = this.tilt.dragging ? 12.0 : this.tilt.hasHandControl ? 5.0 : 2.4;
      const rotAlpha = 1.0 - Math.exp(-delta * rotRate);
      const maxRotStep = (this.tilt.dragging ? 3.5 : 1.55) * delta;

      const stepX = (this.tilt.targetX - this.tilt.curX) * rotAlpha;
      const stepY = (this.tilt.targetY - this.tilt.curY) * rotAlpha;
      this.tilt.curX += THREE.MathUtils.clamp(stepX, -maxRotStep, maxRotStep);
      this.tilt.curY += THREE.MathUtils.clamp(stepY, -maxRotStep, maxRotStep);

      this.heartGroup.rotation.x = this.tilt.curX;
      this.heartGroup.rotation.y = this.tilt.curY;

      const degX = (-this.tilt.curX * 180) / Math.PI;
      const degY = (this.tilt.curY * 180) / Math.PI;
      this.loveTextEl.style.transform = `perspective(900px) rotateX(${degX.toFixed(2)}deg) rotateY(${degY.toFixed(2)}deg)`;
    } else if (this.mode === 'exiting') {
      this.burstTime += delta;
      this.butterflyUniforms.uBurstTime.value = this.burstTime;
      this.heartUniforms.uBurstTime.value = this.burstTime;

      this.disperseProgress = Math.min(1.0, this.disperseProgress + delta / 1.05);
      this.heartUniforms.uDisperse.value = this.disperseProgress;
      this.butterflyUniforms.uOpacity.value = Math.max(0, 1.0 - this.disperseProgress * 1.35) * this.butterflyOpacity;

      if (this.disperseProgress >= 1.0) {
        this.mode = 'idle';
        this.heartGroup.visible = false;
        this.pinkButterflies.visible = false;
        this.textLayer.classList.add('hidden');
        this.heartUniforms.uForm.value = 0;
        this.heartUniforms.uDisperse.value = 0;
      }
    }
  }

  _onResize() {
    this.heartUniforms.uPixelRatio.value = this.sceneManager.renderer.getPixelRatio();
    this._updateResponsiveScale();
  }
}
