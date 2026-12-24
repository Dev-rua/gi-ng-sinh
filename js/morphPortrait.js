import * as THREE from 'three';
import { CONFIG } from './config.js';

// ============================================================================
// Phase 3: Tree-to-Portrait GPU Particle Morph + Transparent PNG Reveal + Card
// ============================================================================

const MORPH_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aStartLocal;    // Start offset inside tree volume
  attribute vec3 aTargetLocal;   // Normalized [-0.5..0.5] pixel coords in portrait
  attribute vec3 aStartColor;
  attribute vec3 aTargetColor;
  attribute float aDelay;        // Staggered stream launch (0..0.42)
  attribute float aSize;
  attribute float aPhase;
  attribute float aArcLift;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uProgress;       // 0 -> 1 overall morph timeline
  uniform float uParticleAlpha;  // 1 during morph -> subtle rim glow after reveal
  uniform float uMasterOpacity;  // 1 visible, 0 hidden during 3D heart
  uniform vec3 uTreeOrigin;      // Tree world anchor
  uniform vec2 uTargetCenter;    // Portrait world center (x, y)
  uniform vec2 uTargetScale;     // Portrait world width & height

  varying vec3 vColor;
  varying float vAlpha;
  varying float vFlight;

  void main() {
    // Per-particle staggered flight progress
    float span = max(0.001, 1.0 - 0.42);
    float t = clamp((uProgress - aDelay) / span, 0.0, 1.0);

    // Smooth cubic ease-in-out
    float ease = t < 0.5
      ? 4.0 * t * t * t
      : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;

    vec3 p0 = uTreeOrigin + aStartLocal;
    vec3 p2 = vec3(
      uTargetCenter.x + aTargetLocal.x * uTargetScale.x,
      uTargetCenter.y + aTargetLocal.y * uTargetScale.y,
      aTargetLocal.z
    );

    // Sweeping upper arc midpoint between tree (left) and portrait (upper-right)
    vec3 mid = mix(p0, p2, 0.5);
    mid.y += aArcLift;
    mid.z += 2.2 + sin(aPhase) * 1.1;

    // Quadratic Bezier curve
    float inv = 1.0 - ease;
    vec3 pos = inv * inv * p0 + 2.0 * inv * ease * mid + ease * ease * p2;

    // Swirling ribbon curl along the flight arc, decaying cleanly to 0 at arrival
    float flightEnvelope = sin(ease * 3.14159265);
    float swirlAngle = ease * 7.5 + aPhase;
    float swirlRadius = flightEnvelope * (0.55 + 0.35 * sin(aPhase * 2.0));
    pos.x += cos(swirlAngle) * swirlRadius;
    pos.y += sin(swirlAngle) * swirlRadius * 0.65;
    pos.z += sin(swirlAngle * 0.7) * swirlRadius * 0.8;

    // Tiny gentle crystalline shimmer once settled
    float settled = smoothstep(0.92, 1.0, ease);
    pos.x += cos(uTime * 1.4 + aPhase) * 0.014 * settled;
    pos.y += sin(uTime * 1.7 + aPhase) * 0.014 * settled;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

    // Appear as stream erupts, grow slightly mid-flight, tighten into crisp pixels on landing
    float emerge = smoothstep(0.0, 0.09, t);
    float flightBoost = 1.0 + flightEnvelope * 0.75;
    float sizeFactor = mix(flightBoost, 0.78, settled);

    gl_PointSize = clamp(
      aSize * sizeFactor * emerge * uPixelRatio * (18.0 / max(-mvPosition.z, 1.0)),
      0.0,
      36.0
    );
    gl_Position = projectionMatrix * mvPosition;

    // Shift color from glowing pink-white fairy dust to sampled portrait pixels
    float colorBlend = smoothstep(0.55, 0.98, ease);
    vColor = mix(aStartColor, aTargetColor, colorBlend);

    // Keep subtle sparkling rim particles alive after crisp PNG fades in
    float rimKeep = mix(1.0, 0.32 + 0.45 * fract(aPhase * 3.7), 1.0 - uParticleAlpha);
    float twinkle = 0.72 + 0.28 * sin(uTime * 2.8 + aPhase * 5.0);
    vAlpha = emerge * rimKeep * twinkle * uMasterOpacity;
    vFlight = flightEnvelope;
  }
`;

const MORPH_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFlight;

  void main() {
    if (vAlpha < 0.01) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 24.0);
    float halo = smoothstep(0.5, 0.0, d) * (0.48 + vFlight * 0.35);
    float lum = core + halo;

    vec3 col = mix(vColor, vec3(1.0, 0.96, 0.99), clamp(core * 0.45 + vFlight * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(lum, 0.0, 1.0) * vAlpha);
  }
`;

export class PortraitMorphController {
  constructor(app) {
    this.app = app;
    this.sceneManager = app.sceneManager;
    this.cardLayer = document.getElementById('card-layer');

    this.triggered = false;
    this.revealed = false;
    this.hiddenForHeart = false;
    this.morphActive = false;
    this.morphProgress = 0;
    this.morphDuration = CONFIG.timings.morphDuration;

    this.portraitCrossfade = 0;
    this.masterOpacity = 1.0;
    this.targetMasterOpacity = 1.0;

    this.imageAspect = 0.85;
    this.portraitDataUrl = null;
    this.samplesReady = false;
    this.pendingStart = false;

    this.typewriterTimers = [];
    this.typewriterStarted = false;
    this.audioFadeRaf = null;
    this.audioTriggeredOnce = false;

    this._tmpTreeAnchor = new THREE.Vector3();

    this._buildCardDOM();
    this._loadAndSamplePortrait();

    this._onUpdate = this._onUpdate.bind(this);
    this._onResize = this._onResize.bind(this);

    this.sceneManager.registerUpdatable(this._onUpdate);
    window.addEventListener('resize', this._onResize, { passive: true });
  }

  _buildCardDOM() {
    this.cardLayer.innerHTML = `
      <div class="card-stage">
        <div class="portrait-frame" id="portrait-frame">
          <img id="portrait-img" class="portrait-img" alt="Christmas portrait" />
        </div>
        <article class="greeting-card" id="greeting-card">
          <h2 id="card-heading" class="card-heading"></h2>
          <p id="card-greeting" class="card-greeting"></p>
          <p id="card-body-wrap" class="card-body">
            <span id="card-body-text"></span><span id="card-cursor" class="type-cursor" aria-hidden="true">|</span>
          </p>
          <p id="card-closing" class="card-closing"></p>
        </article>
      </div>
    `;

    this.els = {
      portraitFrame: document.getElementById('portrait-frame'),
      portraitImg: document.getElementById('portrait-img'),
      greetingCard: document.getElementById('greeting-card'),
      heading: document.getElementById('card-heading'),
      greeting: document.getElementById('card-greeting'),
      bodyWrap: document.getElementById('card-body-wrap'),
      bodyText: document.getElementById('card-body-text'),
      cursor: document.getElementById('card-cursor'),
      closing: document.getElementById('card-closing'),
    };

    this.els.heading.textContent = CONFIG.card.heading;
    this.els.greeting.textContent = CONFIG.card.greeting;
    this.els.closing.textContent = CONFIG.card.closing;
  }

  _loadAndSamplePortrait() {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this._initParticlesFromSource(img, img.src);
    };
    img.onerror = () => {
      // Clean fallback transparent holiday cameo portrait if user hasn't supplied assets/portrait.png yet
      const fallbackCanvas = this._createFallbackPortraitCanvas();
      this._initParticlesFromSource(fallbackCanvas, fallbackCanvas.toDataURL('image/png'));
    };
    img.src = CONFIG.assets.portrait;
  }

  _createFallbackPortraitCanvas() {
    const w = 360;
    const h = 420;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    const cx = w * 0.5;
    const cy = h * 0.48;

    // Soft pastel aurora glow halo
    const aura = ctx.createRadialGradient(cx, cy, 18, cx, cy, 155);
    aura.addColorStop(0, 'rgba(255, 224, 242, 0.92)');
    aura.addColorStop(0.45, 'rgba(255, 166, 214, 0.58)');
    aura.addColorStop(0.8, 'rgba(154, 212, 255, 0.24)');
    aura.addColorStop(1, 'rgba(154, 212, 255, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, 155, 0, Math.PI * 2);
    ctx.fill();

    // Glowing crystalline outer wreath ring
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 244, 252, 0.9)';
    ctx.lineWidth = 4;
    ctx.shadowColor = '#ff9ecf';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, 126, 0, Math.PI * 2);
    ctx.stroke();

    // Inner romantic glowing heart emblem
    ctx.translate(cx, cy + 8);
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(a), 3) * 4.4;
      const hy =
        -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 4.4;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    const heartGrad = ctx.createLinearGradient(0, -68, 0, 74);
    heartGrad.addColorStop(0, '#fff7fc');
    heartGrad.addColorStop(0.48, '#ffb0dc');
    heartGrad.addColorStop(1, '#c89eff');
    ctx.fillStyle = heartGrad;
    ctx.fill();

    // Delicate snow-star sparkles around the wreath
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const rr = 126 + (i % 2 === 0 ? 8 : -8);
      const sx = Math.cos(ang) * rr;
      const sy = Math.sin(ang) * rr - 8;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 2 === 0 ? 4.2 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    return canvas;
  }

  _initParticlesFromSource(source, displaySrc) {
    const srcW = source.naturalWidth || source.width || 360;
    const srcH = source.naturalHeight || source.height || 420;
    this.imageAspect = srcW / Math.max(srcH, 1);

    this.portraitDataUrl = displaySrc;
    this.els.portraitImg.src = displaySrc;

    // Sample non-transparent pixels once via lightweight offscreen canvas
    const maxDim = 220;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const sw = Math.max(32, Math.round(srcW * scale));
    const sh = Math.max(32, Math.round(srcH * scale));

    const off = document.createElement('canvas');
    off.width = sw;
    off.height = sh;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;

    const validPixels = [];
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const idx = (y * sw + x) * 4;
        if (data[idx + 3] > 42) {
          validPixels.push(x, y, data[idx] / 255, data[idx + 1] / 255, data[idx + 2] / 255);
        }
      }
    }

    const count = CONFIG.particleCounts.portrait;
    const startLocal = new Float32Array(count * 3);
    const targetLocal = new Float32Array(count * 3);
    const startColor = new Float32Array(count * 3);
    const targetColor = new Float32Array(count * 3);
    const delays = new Float32Array(count);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const arcLifts = new Float32Array(count);

    // Dummy position attribute required by Three.js Points geometry
    const positions = new Float32Array(count * 3);

    const cPink = new THREE.Color(CONFIG.colors.treePink);
    const cBlush = new THREE.Color(CONFIG.colors.treeBlush);
    const cWhite = new THREE.Color('#ffffff');
    const cLav = new THREE.Color(CONFIG.colors.treeLavender);
    const tmpCol = new THREE.Color();

    const pixelCount = Math.floor(validPixels.length / 5);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;

      // Sample start position from conical Christmas tree volume
      const h = Math.random();
      const treeY = -3.8 + h * 8.2;
      const treeR = (1.0 - h) * 2.9 * Math.sqrt(Math.random());
      const theta = Math.random() * Math.PI * 2;
      startLocal[i3] = Math.cos(theta) * treeR;
      startLocal[i3 + 1] = treeY;
      startLocal[i3 + 2] = Math.sin(theta) * treeR;

      // Sample target pixel from transparent cutout portrait
      if (pixelCount > 0) {
        const pIdx = Math.floor(Math.random() * pixelCount) * 5;
        const px = validPixels[pIdx];
        const py = validPixels[pIdx + 1];
        targetLocal[i3] = px / sw - 0.5;
        targetLocal[i3 + 1] = 0.5 - py / sh;
        targetLocal[i3 + 2] = (Math.random() - 0.5) * 0.25;

        // Slightly brighten sampled pixel colors for luminous glow
        targetColor[i3] = Math.min(1, validPixels[pIdx + 2] * 1.08 + 0.06);
        targetColor[i3 + 1] = Math.min(1, validPixels[pIdx + 3] * 1.08 + 0.05);
        targetColor[i3 + 2] = Math.min(1, validPixels[pIdx + 4] * 1.08 + 0.07);
      } else {
        targetLocal[i3] = (Math.random() - 0.5) * 0.7;
        targetLocal[i3 + 1] = (Math.random() - 0.5) * 0.7;
        targetLocal[i3 + 2] = 0;
        targetColor[i3] = 1;
        targetColor[i3 + 1] = 0.85;
        targetColor[i3 + 2] = 0.95;
      }

      // Pink-white-lavender fairy dust eruption color
      const roll = Math.random();
      if (roll < 0.48) tmpCol.copy(cPink).lerp(cBlush, Math.random());
      else if (roll < 0.82) tmpCol.copy(cBlush).lerp(cWhite, 0.5 + Math.random() * 0.5);
      else tmpCol.copy(cLav).lerp(cWhite, 0.4);

      startColor[i3] = tmpCol.r;
      startColor[i3 + 1] = tmpCol.g;
      startColor[i3 + 2] = tmpCol.b;

      // Stagger stream from lower/outer tree first so it arcs like a flowing ribbon
      delays[i] = Math.min(0.42, (1.0 - h) * 0.22 + Math.random() * 0.2);
      sizes[i] = 2.6 + Math.random() * 3.6;
      phases[i] = Math.random() * Math.PI * 2;
      arcLifts[i] = 1.6 + Math.random() * 3.4;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aStartLocal', new THREE.BufferAttribute(startLocal, 3));
    geometry.setAttribute('aTargetLocal', new THREE.BufferAttribute(targetLocal, 3));
    geometry.setAttribute('aStartColor', new THREE.BufferAttribute(startColor, 3));
    geometry.setAttribute('aTargetColor', new THREE.BufferAttribute(targetColor, 3));
    geometry.setAttribute('aDelay', new THREE.BufferAttribute(delays, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aArcLift', new THREE.BufferAttribute(arcLifts, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: this.sceneManager.renderer.getPixelRatio() },
      uProgress: { value: 0 },
      uParticleAlpha: { value: 1.0 },
      uMasterOpacity: { value: 1.0 },
      uTreeOrigin: { value: new THREE.Vector3(0, 0, 0) },
      uTargetCenter: { value: new THREE.Vector2(4.5, 2.0) },
      uTargetScale: { value: new THREE.Vector2(4.0, 4.8) },
    };

    this.material = new THREE.ShaderMaterial({
      vertexShader: MORPH_VERTEX_SHADER,
      fragmentShader: MORPH_FRAGMENT_SHADER,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 26;
    this.sceneManager.scene.add(this.points);

    this.samplesReady = true;
    if (this.pendingStart) {
      this.pendingStart = false;
      this._beginMorphStream();
    }
  }

  _computeTreeLeftOffset() {
    const cam = this.sceneManager.camera;
    const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5)) * cam.position.z;
    const halfW = halfH * cam.aspect;

    // Desktop / landscape: glide tree + snowman cleanly to ~30% viewport X (NDC -0.40)
    if (cam.aspect >= 0.95) {
      const targetX = -Math.min(halfW * 0.42, 6.4);
      return { x: targetX, y: -0.15, z: 0 };
    }
    // Portrait mobile: gently shift left-back so portrait & card have crisp space
    return { x: -halfW * 0.26, y: 0.45, z: -3.2 };
  }

  _syncPortraitWorldBounds() {
    if (!this.uniforms || !this.els.portraitFrame) return;

    const rect = this.els.portraitFrame.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return;

    const cam = this.sceneManager.camera;
    const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5)) * cam.position.z;
    const halfW = halfH * cam.aspect;
    const worldPerPx = (halfH * 2) / Math.max(window.innerHeight, 1);

    // Match object-fit: contain dimensions inside portrait-frame
    const frameAspect = rect.width / rect.height;
    let drawW = rect.width;
    let drawH = rect.height;
    if (this.imageAspect > frameAspect) {
      drawH = rect.width / this.imageAspect;
    } else {
      drawW = rect.height * this.imageAspect;
    }

    const centerX = ((rect.left + rect.width * 0.5) / window.innerWidth - 0.5) * 2 * halfW;
    const centerY = (0.5 - (rect.top + rect.height * 0.5) / window.innerHeight) * 2 * halfH;

    this.uniforms.uTargetCenter.value.set(centerX, centerY);
    this.uniforms.uTargetScale.value.set(drawW * worldPerPx, drawH * worldPerPx);
  }

  _startAudioFadeIn() {
    if (this.audioTriggeredOnce || !this.app.state.musicEnabled) return;
    this.audioTriggeredOnce = true;

    const audio = this.app.dom.bgmAudio;
    const targetVolume = 0.72;
    const fadeMs = CONFIG.timings.audioFadeInMs;

    audio.volume = 0.001;
    const playPromise = audio.play();
    if (!playPromise || typeof playPromise.then !== 'function') return;

    playPromise
      .then(() => {
        this.app.state.musicPlaying = true;
        const startTime = performance.now();

        const step = (now) => {
          if (!this.app.state.musicEnabled || audio.paused) {
            this.audioFadeRaf = null;
            return;
          }
          const t = Math.min(1, (now - startTime) / fadeMs);
          // Smooth ease-out volume ramp
          audio.volume = targetVolume * (1 - Math.pow(1 - t, 2));
          if (t < 1) {
            this.audioFadeRaf = requestAnimationFrame(step);
          } else {
            this.audioFadeRaf = null;
          }
        };
        this.audioFadeRaf = requestAnimationFrame(step);
      })
      .catch(() => {
        // Ignore gracefully if assets/bgm.mp3 is not yet present or autoplay blocked
        this.audioTriggeredOnce = false;
      });
  }

  trigger() {
    if (this.triggered) return false;
    this.triggered = true;

    // 1. Start looping BGM with smooth fade-in on first OK trigger
    this._startAudioFadeIn();

    // 2. Glide tree + snowman smoothly to left (~30% viewport X)
    const offset = this._computeTreeLeftOffset();
    this.sceneManager.setTreeTransformTarget(offset.x, offset.y, offset.z);

    // 3. Reveal card layer container (elements inside animate sequentially)
    this.cardLayer.classList.remove('hidden');
    this.cardLayer.classList.remove('card-dimmed');

    // Sync exact portrait DOM box into WebGL world coordinates
    requestAnimationFrame(() => {
      this._syncPortraitWorldBounds();
      if (this.samplesReady) {
        this._beginMorphStream();
      } else {
        this.pendingStart = true;
      }
    });

    return true;
  }

  _beginMorphStream() {
    this._syncPortraitWorldBounds();
    this.points.visible = true;
    this.morphActive = true;
    this.morphProgress = 0;
    this.uniforms.uProgress.value = 0;
    this.uniforms.uParticleAlpha.value = 1.0;
  }

  _startTypewriterSequence() {
    if (this.typewriterStarted) return;
    this.typewriterStarted = true;

    const schedule = (fn, ms) => {
      const id = window.setTimeout(fn, ms);
      this.typewriterTimers.push(id);
    };

    // 1. Large glowing italic serif "Merry Christmas"
    this.els.heading.classList.add('is-visible');

    // 2. Crisp white subtitle "Gửi em xa nhỏ,"
    schedule(() => {
      this.els.greeting.classList.add('is-visible');
    }, 480);

    // 3. Body paragraph typed smoothly char-by-char with blinking cursor |
    schedule(() => {
      this.els.bodyWrap.classList.add('is-visible');
      const fullBody = CONFIG.card.body;
      const charDelay = CONFIG.timings.typewriterCharMs;
      let idx = 0;

      const typeNext = () => {
        if (idx < fullBody.length) {
          idx += 1;
          this.els.bodyText.textContent = fullBody.slice(0, idx);
          schedule(typeNext, charDelay);
        } else {
          // 4. Centered finale "Anh nhớ em!"
          schedule(() => {
            this.els.cursor.classList.add('is-done');
            this.els.closing.classList.add('is-visible');
          }, 360);
        }
      };

      typeNext();
    }, 920);
  }

  // Hook for Phase 4 (3D Heart enters -> fade out portrait & card; exits -> restore)
  setHiddenForHeart(hidden) {
    this.hiddenForHeart = Boolean(hidden);
    if (!this.triggered) return;

    this.targetMasterOpacity = this.hiddenForHeart ? 0.0 : 1.0;
    this.cardLayer.classList.toggle('card-dimmed', this.hiddenForHeart);
  }

  _onUpdate(delta, elapsedTime) {
    if (!this.samplesReady || !this.points || !this.points.visible) return;

    this.uniforms.uTime.value = elapsedTime;

    // Keep particle eruption origin coupled to the gliding tree
    this.sceneManager.getTreeAnchorWorldPos(this._tmpTreeAnchor);
    this.uniforms.uTreeOrigin.value.copy(this._tmpTreeAnchor);

    // Smooth master opacity transition (Phase 4 hide/restore)
    const opLerp = 1.0 - Math.exp(-delta * 4.5);
    this.masterOpacity += (this.targetMasterOpacity - this.masterOpacity) * opLerp;
    this.uniforms.uMasterOpacity.value = this.masterOpacity;

    if (this.morphActive) {
      this.morphProgress = Math.min(1.0, this.morphProgress + delta / this.morphDuration);
      this.uniforms.uProgress.value = this.morphProgress;

      // Crossfade crisp transparent portrait PNG seamlessly near landing (0.76 -> 1.0)
      if (this.morphProgress >= 0.76) {
        const cf = Math.min(1.0, (this.morphProgress - 0.76) / 0.24);
        this.portraitCrossfade = cf;
        this.els.portraitImg.style.opacity = String(cf);
        this.els.portraitImg.style.transform = `scale(${0.96 + cf * 0.04})`;
        this.uniforms.uParticleAlpha.value = 1.0 - cf;
      }

      // Kick off sequential card reveal right as portrait crystallizes
      if (this.morphProgress >= 0.84 && !this.typewriterStarted) {
        this._startTypewriterSequence();
      }

      if (this.morphProgress >= 1.0) {
        this.morphActive = false;
        this.revealed = true;
        this.els.portraitImg.style.opacity = '1';
        this.els.portraitImg.style.transform = 'scale(1)';
        this.els.portraitFrame.classList.add('is-revealed');
        this.uniforms.uParticleAlpha.value = 0.0;
      }
    }
  }

  _onResize() {
    if (this.uniforms) {
      this.uniforms.uPixelRatio.value = this.sceneManager.renderer.getPixelRatio();
    }
    if (this.triggered && !this.hiddenForHeart) {
      const offset = this._computeTreeLeftOffset();
      this.sceneManager.setTreeTransformTarget(offset.x, offset.y, offset.z);
    }
    if (this.triggered) {
      this._syncPortraitWorldBounds();
    }
  }
}
