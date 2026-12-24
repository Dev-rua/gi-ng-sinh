import * as THREE from 'three';
import { CONFIG, refreshPerfConfig } from './config.js';

// ============================================================================
// GLSL Shaders (Tier-Aware Stars, Falling Crystalline Snow, & Hero Flare)
// ============================================================================

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    float twinkle = 0.45 + 0.55 * sin(uTime * aSpeed + aPhase);
    vAlpha = 0.25 + 0.75 * twinkle * twinkle;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (18.0 / max(-mvPosition.z, 1.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 28.0);
    float halo = smoothstep(0.5, 0.0, d) * 0.45;
    float intensity = core + halo;

    gl_FragColor = vec4(vColor, intensity * vAlpha);
  }
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aFallSpeed;
  attribute float aDrift;
  attribute float aRotSpeed;
  attribute float aOpacity;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uBounds;

  varying float vRot;
  varying float vOpacity;
  varying float vDetail;
  varying float vSparkle;
  varying float vSeed;

  void main() {
    vec3 pos = position;

    float spanY = uBounds.y * 2.0;
    float y = mod(pos.y - uTime * aFallSpeed + uBounds.y, spanY) - uBounds.y;
    float x = pos.x + sin(uTime * 0.52 + aPhase) * aDrift + cos(uTime * 0.28 + aPhase * 1.7) * (aDrift * 0.35);
    float spanX = uBounds.x * 2.0;
    x = mod(x + uBounds.x, spanX) - uBounds.x;

    vec4 mvPosition = modelViewMatrix * vec4(x, y, pos.z, 1.0);
    float depthScale = 16.0 / max(-mvPosition.z, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * depthScale, 5.0, 64.0);
    gl_Position = projectionMatrix * mvPosition;

    vRot = aPhase + uTime * aRotSpeed;
    float edgeFade = smoothstep(uBounds.y, uBounds.y * 0.78, abs(y));
    vSparkle = 0.72 + 0.28 * sin(uTime * 2.4 + aPhase * 3.7);
    vOpacity = aOpacity * edgeFade * vSparkle;
    vDetail = smoothstep(7.5, 19.0, gl_PointSize);
    vSeed = fract(aPhase * 13.37);
  }
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
  varying float vRot;
  varying float vOpacity;
  varying float vDetail;
  varying float vSparkle;
  varying float vSeed;

  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float c = cos(vRot);
    float s = sin(vRot);
    p = mat2(c, -s, s, c) * p;

    float angle = atan(p.y, p.x);
    float sector = 1.04719755;
    float a = abs(mod(angle + sector * 0.5, sector) - sector * 0.5);
    vec2 q = vec2(cos(a), sin(a)) * r;

    float d = sdSegment(q, vec2(0.0, 0.0), vec2(0.88, 0.0));
    d = min(d, sdSegment(q, vec2(0.24, 0.0), vec2(0.208, 0.12)));
    d = min(d, sdSegment(q, vec2(0.40, 0.0), vec2(0.56, 0.24)));
    d = min(d, sdSegment(q, vec2(0.60, 0.0), vec2(0.75, 0.21)));
    d = min(d, sdSegment(q, vec2(0.76, 0.0), vec2(0.86, 0.085)));

    if (vSeed > 0.5) {
      d = min(d, sdSegment(q, vec2(0.42, 0.0), vec2(0.36, 0.208)));
    }

    float sharp = smoothstep(0.052, 0.012, d);
    float crystalGlow = exp(-d * 14.0) * 0.42;
    float centerGem = exp(-r * r * 24.0) * 0.85;
    float tipNode = exp(-length(q - vec2(0.88, 0.0)) * 18.0) * 0.55;
    float crystal = clamp(sharp * 1.05 + crystalGlow + centerGem + tipNode, 0.0, 1.35);

    float softBokeh = smoothstep(1.0, 0.0, r) * 0.44 + exp(-r * r * 11.0) * 0.40;
    float shape = mix(softBokeh, crystal, vDetail);

    vec3 iceBlue = vec3(0.54, 0.82, 1.0);
    vec3 frostWhite = vec3(0.96, 0.99, 1.0);
    vec3 col = mix(iceBlue, frostWhite, clamp(sharp * 0.78 + centerGem * 0.65, 0.0, 1.0));
    col += vec3(0.85, 0.96, 1.0) * (sharp * vSparkle * 0.18);

    gl_FragColor = vec4(col, shape * vOpacity);
  }
`;

const HERO_SNOWFLAKE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const HERO_SNOWFLAKE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uCenter;
  uniform float uScale;
  uniform float uRotation;
  uniform float uSnowAlpha;
  uniform float uFlarePower;
  uniform float uRingExpand;

  varying vec2 vUv;

  void main() {
    if (uFlarePower <= 0.001) discard;

    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = vUv - uCenter;
    p.x *= aspect;

    float fp = uFlarePower;

    float rayH = exp(-abs(p.y) * (36.0 - fp * 22.0)) * exp(-abs(p.x) * (1.8 - fp * 1.15));
    float rayV = exp(-abs(p.x) * (36.0 - fp * 22.0)) * exp(-abs(p.y) * (1.8 - fp * 1.15));
    float coreH = exp(-abs(p.y) * 95.0) * exp(-abs(p.x) * 1.2);
    float coreV = exp(-abs(p.x) * 95.0) * exp(-abs(p.y) * 1.2);

    vec2 dCoord = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p;
    float diag = (
      exp(-abs(dCoord.y) * 58.0) * exp(-abs(dCoord.x) * 4.8) +
      exp(-abs(dCoord.x) * 58.0) * exp(-abs(dCoord.y) * 4.8)
    ) * 0.48;

    float dist = length(p);
    float coreBloom = exp(-dist * dist * (14.0 - fp * 10.5)) * 1.85;
    float wideGlow = exp(-dist * 2.2) * 0.75;

    float ringR = uRingExpand * 1.15;
    float ring = exp(-pow((dist - ringR) * 18.0, 2.0)) * (1.0 - uRingExpand) * 0.65;

    float flareLum = (rayH + rayV) * 0.95 + (coreH + coreV) * 1.1 + diag + coreBloom + wideGlow + ring;
    vec3 cyanTint = vec3(0.46, 0.85, 1.0);
    vec3 flareCol = mix(cyanTint, vec3(1.0), clamp(coreBloom * 0.65 + (coreH + coreV) * 0.5, 0.0, 1.0));

    float totalAlpha = clamp(flareLum * fp, 0.0, 1.0);
    if (totalAlpha < 0.002) discard;
    gl_FragColor = vec4(flareCol * flareLum * fp, totalAlpha);
  }
`;

const COMET_HEAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const COMET_HEAD_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = exp(-r * r * 18.0) * 1.65;
    float halo = exp(-r * 3.4) * 0.85;
    float rayH = exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 2.4) * 0.9;
    float rayV = exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 2.4) * 0.9;
    float pulse = 0.92 + 0.08 * sin(uTime * 14.0);

    float lum = (core + halo + rayH + rayV) * pulse;
    vec3 col = mix(vec3(1.0, 0.62, 0.84), vec3(1.0, 0.97, 1.0), clamp(core * 0.72, 0.0, 1.0));
    gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 1.0) * uOpacity);
  }
`;

const COMET_TRAIL_VERTEX = /* glsl */ `
  attribute float aAge;
  attribute float aSize;
  attribute float aSeed;

  uniform float uPixelRatio;

  varying float vLife;
  varying float vSeed;

  void main() {
    vLife = clamp(1.0 - aAge, 0.0, 1.0);
    vSeed = aSeed;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (0.25 + 0.95 * vLife) * (18.0 / max(-mvPosition.z, 1.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const COMET_TRAIL_FRAGMENT = /* glsl */ `
  varying float vLife;
  varying float vSeed;

  void main() {
    if (vLife <= 0.01) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float spark = exp(-d * d * 24.0) + smoothstep(0.5, 0.0, d) * 0.4;
    vec3 pink = vec3(1.0, 0.65, 0.86);
    vec3 lav = vec3(0.86, 0.74, 1.0);
    vec3 baseCol = mix(pink, lav, step(0.68, vSeed));
    vec3 col = mix(baseCol, vec3(1.0, 0.98, 1.0), clamp(vLife * 0.85, 0.0, 1.0));

    gl_FragColor = vec4(col, spark * vLife * vLife);
  }
`;

const TREE_PARTICLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aReveal;
  attribute float aStage;
  attribute float aPhase;
  attribute vec3 aColor;
  attribute vec3 aBirthOffset;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMoundProgress;
  uniform float uTreeProgress;
  uniform float uGlobalOpacity;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vCoreTight;
  varying float vStage;

  void main() {
    float prog = aStage < 0.5 ? uMoundProgress : uTreeProgress;
    float localT = clamp((prog - aReveal) / 0.13, 0.0, 1.0);
    float ease = 1.0 - pow(1.0 - localT, 3.0);

    vec3 pos = position + aBirthOffset * (1.0 - ease);

    float swayAmp = (aStage > 0.15 && aStage < 0.5) ? 0.004 : 0.024;
    pos.y += sin(uTime * 1.35 + aPhase) * swayAmp * ease;
    pos.x += cos(uTime * 1.0 + aPhase) * (swayAmp * 0.6) * ease;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

    float twinkle = 0.52 + 0.48 * sin(uTime * (2.0 + fract(aPhase) * 2.2) + aPhase * 3.1);
    float ribbonWave = aStage > 1.7
      ? (0.82 + 0.45 * sin(aReveal * 24.0 - uTime * 3.2))
      : 1.0;

    float popScale = ease * (1.0 + 0.26 * sin(localT * 3.14159));
    gl_PointSize = clamp(
      aSize * popScale * ribbonWave * uPixelRatio * (18.0 / max(-mvPosition.z, 1.0)),
      0.0,
      54.0
    );
    gl_Position = projectionMatrix * mvPosition;

    float stageAlpha;
    float coreTight = 0.0;
    if (aStage < 0.12) {
      stageAlpha = mix(0.42, 0.60, twinkle);
    } else if (aStage < 0.5) {
      stageAlpha = mix(0.68, 0.88, twinkle);
      coreTight = 1.0;
    } else if (aStage < 1.2) {
      stageAlpha = mix(0.50, 0.74, twinkle);
    } else if (aStage < 1.7) {
      stageAlpha = mix(0.84, 1.0, twinkle);
      coreTight = 0.5;
    } else {
      stageAlpha = clamp(mix(0.88, 1.0, twinkle) * ribbonWave, 0.0, 1.0);
    }

    vColor = aColor;
    vSparkle = twinkle * ribbonWave;
    vCoreTight = coreTight;
    vStage = aStage;
    vAlpha = ease * stageAlpha * uGlobalOpacity;
  }
`;

const TREE_PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vCoreTight;
  varying float vStage;

  void main() {
    if (vAlpha < 0.008) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 24.0) * 1.05;
    float halo = smoothstep(0.5, 0.0, d) * 0.46;
    float starCross =
      (exp(-abs(uv.y) * 24.0) * exp(-abs(uv.x) * 6.0) +
       exp(-abs(uv.x) * 24.0) * exp(-abs(uv.y) * 6.0)) * 0.30 * vSparkle * (1.0 - vCoreTight * 0.75);

    float whiteMixFactor = 0.50;
    if (vStage > 0.12 && vStage < 0.5) {
      whiteMixFactor = 0.22;
    } else if (vStage >= 0.5 && vStage < 1.2) {
      whiteMixFactor = 0.32;
    } else if (vStage >= 1.7) {
      whiteMixFactor = 0.72;
    }

    float intensity = core + halo + starCross;
    vec3 col = mix(vColor, vec3(1.0, 0.99, 1.0), clamp(core * whiteMixFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, clamp(intensity, 0.0, 1.15) * vAlpha);
  }
`;

const APEX_STAR_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const APEX_STAR_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uReveal;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    if (uReveal <= 0.005 || uOpacity <= 0.005) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float pulse = 0.92 + 0.08 * sin(uTime * 2.8);
    float core = exp(-r * r * 44.0) * 1.35;
    float glow = exp(-r * 5.0) * 0.55;

    float rayH = exp(-abs(p.y) * 38.0) * exp(-abs(p.x) * 2.1) * 1.25;
    float rayV = exp(-abs(p.x) * 38.0) * exp(-abs(p.y) * 2.1) * 1.25;

    float ang = 0.785398 + sin(uTime * 0.65) * 0.04;
    float c = cos(ang);
    float s = sin(ang);
    vec2 dp = mat2(c, -s, s, c) * p;
    float diag = (
      exp(-abs(dp.y) * 44.0) * exp(-abs(dp.x) * 4.4) +
      exp(-abs(dp.x) * 44.0) * exp(-abs(dp.y) * 4.4)
    ) * 0.78;

    float diamond = exp(-(abs(p.x) + abs(p.y)) * 13.0) * 1.05;

    float lum = (core + glow + rayH + rayV + diag + diamond) * pulse;
    vec3 roseGold = vec3(1.0, 0.76, 0.72);
    vec3 blushWhite = vec3(1.0, 0.95, 0.97);
    vec3 col = mix(roseGold, blushWhite, clamp(core * 0.55 + (rayH + rayV) * 0.38, 0.0, 1.0));
    col = mix(col, vec3(1.0), clamp(core * 0.65, 0.0, 1.0));

    gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 1.0) * uReveal * uOpacity);
  }
`;

const SNOWMAN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SNOWMAN_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.02) discard;

    vec3 tint = mix(tex.rgb, tex.rgb * vec3(1.03, 0.98, 1.05), 0.28);
    gl_FragColor = vec4(tint, tex.a * uOpacity);
  }
`;

const BUTTERFLY_VERTEX = /* glsl */ `
  attribute float aWingSide;
  attribute vec4 aOrbitParams;
  attribute vec4 aFlyParams;

  uniform float uTime;
  uniform float uReveal;

  varying vec2 vUv;
  varying float vGlow;

  void main() {
    vUv = uv;

    float radius = aOrbitParams.x;
    float baseY = aOrbitParams.y;
    float angSpeed = aOrbitParams.z;
    float phase = aOrbitParams.w;

    float bobAmp = aFlyParams.x;
    float flapSpeed = aFlyParams.y;
    float scale = aFlyParams.z * uReveal;
    float wobble = aFlyParams.w;

    float t = uTime * angSpeed + phase;
    float rNow = radius + sin(t * 2.3 + phase) * wobble;

    vec3 center = vec3(
      cos(t) * rNow,
      baseY + sin(uTime * 1.15 + phase * 1.7) * bobAmp,
      sin(t) * rNow
    );

    vec3 forward = normalize(vec3(
      -sin(t) * angSpeed,
      cos(uTime * 1.15 + phase * 1.7) * bobAmp * 0.25,
      cos(t) * angSpeed
    ));
    vec3 worldUp = vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(worldUp, forward));
    vec3 up = normalize(cross(forward, right));

    float flap = sin(uTime * flapSpeed + phase * 4.3) * 1.02 + 0.14;
    float cs = cos(flap);
    float sn = sin(flap);

    vec3 local = position * scale;
    vec3 flapped = vec3(
      local.x * cs,
      abs(local.x) * sn + local.y * 0.12,
      local.y
    );

    vec3 worldPos = center + right * flapped.x + up * flapped.y + forward * flapped.z;
    vGlow = 0.72 + 0.28 * sin(uTime * 3.0 + phase * 2.0);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const BUTTERFLY_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vGlow;

  void main() {
    if (uOpacity < 0.008) discard;
    vec2 p = vUv;

    vec2 foreCenter = vec2(0.46, 0.66);
    vec2 foreD = (p - foreCenter) / vec2(0.50, 0.30);
    float fore = smoothstep(1.0, 0.32, length(foreD));

    vec2 hindCenter = vec2(0.34, 0.29);
    vec2 hindD = (p - hindCenter) / vec2(0.35, 0.25);
    float hind = smoothstep(1.0, 0.28, length(hindD));

    float wing = max(fore, hind);
    if (wing < 0.03) discard;

    float rim = smoothstep(0.18, 0.55, wing) * (1.0 - smoothstep(0.62, 0.98, wing));
    float hinge = exp(-p.x * 9.0) * smoothstep(0.14, 0.5, p.y) * smoothstep(0.92, 0.55, p.y);
    float alpha = clamp(wing * 0.62 + rim * 0.55 + hinge * 0.85, 0.0, 1.0) * uOpacity * vGlow;

    vec3 col = mix(vec3(0.84, 0.94, 1.0), vec3(1.0, 0.95, 0.99), clamp(rim + hinge, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

const SWARM_EVAL_POS_GLSL = /* glsl */ `
  vec3 evalStreamRibbon(float s, vec3 origin) {
    float spiralAngle = s * 5.2 - 1.2;
    float spiralR = mix(0.55, 2.75, smoothstep(0.0, 0.52, s)) * (1.0 - smoothstep(0.52, 1.0, s));
    vec3 p0 = origin + vec3(0.0, -1.1, 0.5);
    vec3 p1 = origin + vec3(2.8, 1.8, 3.6);
    vec3 p2 = vec3(-origin.x * 0.35 + 1.5, 0.7, 2.4);
    float inv = 1.0 - s;
    vec3 curve = inv * inv * p0 + 2.0 * inv * s * p1 + s * s * p2;
    curve.x += cos(spiralAngle) * spiralR;
    curve.y += sin(s * 3.14159265) * 1.05;
    curve.z += sin(spiralAngle) * spiralR * 0.75;
    return curve;
  }

  vec3 evalSwarmPos(float localT, vec3 origin, vec3 spawnOff, vec3 roamCenter, vec4 roamFreq, float phase) {
    float streamT = clamp(localT / 2.7, 0.0, 1.0);
    float streamEase = streamT * streamT * (3.0 - 2.0 * streamT);
    vec3 ribbonCore = evalStreamRibbon(streamEase, origin);
    vec3 streamPos = ribbonCore + spawnOff * (0.18 + 0.42 * streamEase);
    streamPos.y += sin(localT * 2.6 + phase) * 0.20 * streamEase;

    float spreadRaw = clamp((localT - 2.1) / 2.5, 0.0, 1.0);
    float spreadEase = spreadRaw * spreadRaw * (3.0 - 2.0 * spreadRaw);

    float rt = max(0.0, localT - 2.1);
    vec3 roamPos = roamCenter;
    roamPos.x += sin(rt * roamFreq.x * 0.8 + phase) * 2.0;
    roamPos.y += cos(rt * roamFreq.y * 0.8 + phase * 1.37) * 1.35
               + sin(rt * (roamFreq.x * 0.45) + phase * 2.1) * 0.38;
    roamPos.z += sin(rt * roamFreq.z * 0.8 + phase * 0.83) * 1.0;

    return mix(streamPos, roamPos, spreadEase);
  }
`;

const SWARM_BUTTERFLY_VERTEX = /* glsl */ `
  attribute vec3 aSpawnOffset;
  attribute vec3 aRoamCenter;
  attribute vec4 aParams;
  attribute vec4 aRoamFreq;

  uniform float uTime;
  uniform float uSwarmTime;
  uniform float uRoamDuration;
  uniform vec3 uOrigin;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vFlash;
  varying float vPhase;

  ${SWARM_EVAL_POS_GLSL}

  void main() {
    vUv = uv;
    vPhase = aParams.w;
    float localT = uSwarmTime - aParams.x;
    float dissolveStart = uRoamDuration + aRoamFreq.w;
    float dissolveDur = 0.75;

    if (localT <= 0.0 || localT >= dissolveStart + dissolveDur || uOpacity <= 0.005) {
      vAlpha = 0.0;
      vFlash = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    vec3 pos = evalSwarmPos(localT, uOrigin, aSpawnOffset, aRoamCenter, aRoamFreq, aParams.w);
    vec3 nextPos = evalSwarmPos(localT + 0.03, uOrigin, aSpawnOffset, aRoamCenter, aRoamFreq, aParams.w);

    vec3 dir = normalize(nextPos - pos + vec3(0.0001, 0.0001, 0.0));
    vec3 forward = normalize(vec3(dir.x, dir.y, dir.z * 0.35) + vec3(0.0, 0.001, 0.0));
    vec3 camBias = normalize(vec3(0.0, 0.16, 0.98));
    if (abs(dot(forward, camBias)) > 0.94) {
      camBias = vec3(0.0, 1.0, 0.0);
    }
    vec3 right = normalize(cross(forward, camBias));
    vec3 wingUp = normalize(cross(right, forward));

    float appearScale = smoothstep(0.0, 0.65, localT);
    float dT = clamp((localT - dissolveStart) / dissolveDur, 0.0, 1.0);
    float dissolveScale = mix(1.0, 0.55, dT);
    float scale = aParams.z * appearScale * dissolveScale;

    float flap = sin(uTime * aParams.y * 0.85 + aParams.w * 4.3) * 0.58 + 0.16;
    float cs = cos(flap);
    float sn = sin(flap);

    vec3 local = position * scale;
    vec3 flapped = vec3(
      local.x * cs,
      abs(local.x) * sn,
      local.y
    );

    vec3 worldPos = pos + right * flapped.x + wingUp * flapped.y + forward * flapped.z;

    vAlpha = smoothstep(0.0, 0.28, localT) * (1.0 - dT);
    vFlash = sin(dT * 3.14159265) * 0.95;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const SWARM_BUTTERFLY_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vFlash;
  varying float vPhase;

  void main() {
    float alphaMul = uOpacity * vAlpha;
    if (alphaMul < 0.008) discard;

    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.04) discard;

    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float shimmerA = 0.5 + 0.5 * sin(vUv.x * 26.0 + uTime * 3.2 + vPhase) * cos(vUv.y * 26.0 - uTime * 2.5);
    float shimmerB = 0.5 + 0.5 * sin((vUv.x - vUv.y) * 34.0 + uTime * 4.0 + vPhase * 2.3);
    float sparkle = pow(shimmerA, 5.0) * 0.62 + pow(shimmerB, 8.0) * 0.48;
    float rimGlow = smoothstep(0.76, 0.04, tex.a) * 0.62;
    float veinGlow = smoothstep(0.52, 0.94, lum) * 0.28;

    vec3 col = tex.rgb * (1.26 + vFlash * 0.78)
      + vec3(1.0, 0.66, 0.94) * (rimGlow + veinGlow)
      + vec3(1.0, 0.95, 1.0) * (sparkle + vFlash * 0.58);

    gl_FragColor = vec4(col, tex.a * alphaMul);
  }
`;

const SWARM_DOT_VERTEX = /* glsl */ `
  attribute vec3 aSpawnOffset;
  attribute vec3 aRoamCenter;
  attribute vec4 aParams;
  attribute vec4 aRoamFreq;
  attribute vec3 aBurstJitter;
  attribute vec3 aReturnTarget;
  attribute vec4 aDotProps;

  uniform float uTime;
  uniform float uSwarmTime;
  uniform float uRoamDuration;
  uniform vec3 uOrigin;
  uniform vec3 uTreeNow;
  uniform float uPixelRatio;
  uniform float uOpacity;

  varying float vAlpha;
  varying float vSeed;
  varying float vPop;

  ${SWARM_EVAL_POS_GLSL}

  void main() {
    float localT = uSwarmTime - aParams.x;
    float dissolveStart = uRoamDuration + aRoamFreq.w;
    float dotT = localT - (dissolveStart + aDotProps.x);
    float returnDur = 2.4;

    if (localT <= 0.05 || dotT >= returnDur || uOpacity <= 0.005) {
      vAlpha = 0.0;
      vSeed = aDotProps.w;
      vPop = 0.0;
      gl_PointSize = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    if (dotT <= 0.0) {
      if (aDotProps.w >= 0.60 || localT >= dissolveStart) {
        vAlpha = 0.0;
        vSeed = aDotProps.w;
        vPop = 0.0;
        gl_PointSize = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }

      float cycle = mod(localT * 1.15 + aDotProps.x * 4.5 + aDotProps.w * 7.3, 1.0);
      float emitT = max(0.0, localT - cycle * 0.95);
      vec3 trailPos = evalSwarmPos(emitT, uOrigin, aSpawnOffset, aRoamCenter, aRoamFreq, aParams.w)
                    + aBurstJitter * (0.28 + cycle * 0.95);
      trailPos.y -= cycle * 0.45;

      vec4 mvPos = modelViewMatrix * vec4(trailPos, 1.0);
      float lifeAlpha = smoothstep(0.0, 0.14, cycle) * (1.0 - smoothstep(0.40, 1.0, cycle));
      float fadeEnd = 1.0 - smoothstep(dissolveStart - 0.5, dissolveStart, localT);
      float twinkle = 0.68 + 0.32 * sin(uTime * 8.5 + aDotProps.w * 30.0);

      gl_PointSize = clamp(
        aDotProps.y * 0.96 * (1.0 - cycle * 0.42) * uPixelRatio * (18.0 / max(-mvPos.z, 1.0)),
        0.0,
        30.0
      );
      gl_Position = projectionMatrix * mvPos;

      vSeed = fract(aDotProps.w * 1.85);
      vPop = 0.52;
      vAlpha = lifeAlpha * fadeEnd * twinkle * 0.96 * uOpacity;
      return;
    }

    float u = dotT / returnDur;
    float ease = u < 0.5
      ? 2.0 * u * u
      : 1.0 - pow(-2.0 * u + 2.0, 2.0) * 0.5;

    vec3 p0 = evalSwarmPos(dissolveStart, uOrigin, aSpawnOffset, aRoamCenter, aRoamFreq, aParams.w)
            + aBurstJitter * (0.45 + 0.55 * smoothstep(0.0, 0.16, u));
    vec3 p2 = uTreeNow + aReturnTarget;

    vec3 mid = mix(p0, p2, 0.5);
    mid.y += 1.25 + fract(aParams.w * 2.1 + aDotProps.w) * 1.45;
    mid.z += 1.45;

    float inv = 1.0 - ease;
    vec3 pos = inv * inv * p0 + 2.0 * inv * ease * mid + ease * ease * p2;

    float env = sin(u * 3.14159265);
    float swirlAngle = u * 6.5 * aDotProps.z + aParams.w * 3.0 + aDotProps.w * 6.2831;
    float swirlR = env * (0.48 + 0.36 * aDotProps.w);
    pos.x += cos(swirlAngle) * swirlR;
    pos.y += sin(swirlAngle) * swirlR * 0.65;
    pos.z += sin(swirlAngle * 0.8) * swirlR;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);

    float popIn = smoothstep(0.0, 0.12, u);
    float fadeOut = 1.0 - smoothstep(0.82, 1.0, u);
    float twinkle = 0.65 + 0.35 * sin(uTime * 7.0 + aDotProps.w * 25.0 + aParams.w);
    float sizeScale = (1.0 + 0.45 * sin(min(1.0, u / 0.18) * 3.14159)) * mix(1.0, 0.35, smoothstep(0.75, 1.0, u));

    gl_PointSize = clamp(
      aDotProps.y * sizeScale * popIn * uPixelRatio * (18.0 / max(-mvPosition.z, 1.0)),
      0.0,
      36.0
    );
    gl_Position = projectionMatrix * mvPosition;

    vSeed = aDotProps.w;
    vPop = 1.0 - smoothstep(0.0, 0.25, u);
    vAlpha = popIn * fadeOut * twinkle * uOpacity;
  }
`;

const SWARM_DOT_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying float vSeed;
  varying float vPop;

  void main() {
    if (vAlpha < 0.008) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 24.0);
    float halo = smoothstep(0.5, 0.0, d) * 0.58;
    float crossSpark = (
      exp(-abs(uv.y) * 22.0) * exp(-abs(uv.x) * 5.5) +
      exp(-abs(uv.x) * 22.0) * exp(-abs(uv.y) * 5.5)
    ) * 0.48;

    vec3 cPink = vec3(1.0, 0.52, 0.82);
    vec3 cLav = vec3(0.87, 0.68, 1.0);
    vec3 cPearl = vec3(1.0, 0.96, 0.99);

    vec3 baseCol = vSeed < 0.50
      ? mix(cPink, cLav, vSeed * 2.0)
      : mix(cLav, cPearl, (vSeed - 0.50) * 2.0);
    vec3 col = mix(baseCol, cPearl, clamp(core * 0.58 + vPop * 0.45, 0.0, 1.0));

    float intensity = core * 1.28 + halo + crossSpark;
    gl_FragColor = vec4(col, clamp(intensity, 0.0, 1.2) * vAlpha);
  }
`;

// ============================================================================
// SceneManager Class
// ============================================================================

export class SceneManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();

    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(50, this.width / this.height, 0.1, 120);
    this.camera.position.set(0, 0, 18);

    this.runtimePixelRatioCap = CONFIG.perf.maxPixelRatio;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: Boolean(CONFIG.perf.antialias),
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.runtimePixelRatioCap));
    this.renderer.setSize(this.width, this.height, false);

    this.clock = new THREE.Clock();
    this.elapsedTime = 0;
    this.updatables = new Set();
    this.rafId = null;

    this.perfWatch = {
      slowFrames: 0,
      fastFrames: 0,
      downgradeStage: 0,
      frameAccumulator: 0,
    };

    this.flareState = {
      centered: false,
      centerProgress: 0,
      currentY: 0.825,
      burstStartX: 0,
      burstStartY: 0.5,
      burstStartTiltX: 0,
      burstStartTiltY: 0,
      active: false,
      done: false,
      progress: 0,
      duration: CONFIG.timings.flareDuration,
      rotation: 0,
      onComplete: null,
    };

    this.snowHand = {
      active: false,
      nx: 0,
      ny: 0,
      curX: 0,
      curY: 0,
      curTiltX: 0,
      curTiltY: 0,
    };

    this.treeGroup = new THREE.Group();
    this.treeGroup.visible = false;
    this.scene.add(this.treeGroup);

    this.treeTransform = {
      targetPos: new THREE.Vector3(0, 0, 0),
      targetOpacity: 1.0,
      currentOpacity: 1.0,
      rotationY: 0,
    };

    this.treeSeq = {
      active: false,
      done: false,
      elapsed: 0,
      totalDuration: 9.4,
      moundProgress: 0,
      treeProgress: 0,
      starReveal: 0,
      snowmanReveal: 0,
      butterflyReveal: 0,
      onComplete: null,
    };

    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();

    this._initStars();
    this._initSnowflakes();
    this._initHeroSnowflake();
    this._initComet();
    this._initChristmasTree();
    this._initApexStar();
    this._initSnowman();
    this._initWhiteButterflies();
    this._initPinkButterflySwarm();

    this._onResize = this._onResize.bind(this);
    this._animate = this._animate.bind(this);

    window.addEventListener('resize', this._onResize, { passive: true });
    this._syncDevToolsClass();
    this._syncDrawRanges();
    this._updateSnowflakeLayout();
  }

  _syncDevToolsClass() {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('devtools-mobile', Boolean(CONFIG.perf.isMobile));
  }

  _syncDrawRanges() {
    const profile = CONFIG.perf.tiers?.[CONFIG.perf.tier] || CONFIG.perf.tiers?.high;
    const scale = profile ? profile.perfScale : 1.0;

    if (this.starPoints) {
      const total = this.starPoints.geometry.attributes.position.count;
      this.starPoints.geometry.setDrawRange(0, Math.min(total, Math.max(60, Math.round(total * scale))));
    }
    if (this.snowPoints) {
      const total = this.snowPoints.geometry.attributes.position.count;
      this.snowPoints.geometry.setDrawRange(0, Math.min(total, Math.max(45, Math.round(total * scale))));
    }
    if (this.treePoints) {
      const total = this.treePoints.geometry.attributes.position.count;
      // Giữ toàn bộ buffer cây thông (bao gồm cả ribbon ở cuối buffer) để không mất dải đèn trên mobile
      this.treePoints.geometry.setDrawRange(0, total);
    }
    if (this.snowflakeWallMesh) {
      this.snowflakeWallMesh.visible = Boolean(CONFIG.perf.snowflakeWall) && this.perfWatch.downgradeStage < 2;
    }
  }

  _initStars() {
    const count = CONFIG.particleCounts.stars;
    const geometry = new THREE.BufferGeometry();

    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#d6f0ff'),
      new THREE.Color('#9ad4ff'),
      new THREE.Color('#ffe8f5'),
    ];

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * 44;
      positions[i3 + 1] = (Math.random() - 0.5) * 28;
      positions[i3 + 2] = -6 - Math.random() * 24;

      sizes[i] = 1.6 + Math.random() * 3.4;
      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 0.7 + Math.random() * 2.2;

      const c = palette[Math.floor(Math.random() * palette.length)];
      colors[i3] = c.r;
      colors[i3 + 1] = c.g;
      colors[i3 + 2] = c.b;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    this.starMaterial = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.starPoints = new THREE.Points(geometry, this.starMaterial);
    this.starPoints.frustumCulled = false;
    this.scene.add(this.starPoints);
  }

  _initSnowflakes() {
    const count = CONFIG.particleCounts.snowflakes;
    const geometry = new THREE.BufferGeometry();

    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const fallSpeeds = new Float32Array(count);
    const drifts = new Float32Array(count);
    const rotSpeeds = new Float32Array(count);
    const opacities = new Float32Array(count);

    const halfW = 16;
    const halfH = 11;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * halfW * 2;
      positions[i3 + 1] = (Math.random() - 0.5) * halfH * 2;
      positions[i3 + 2] = -6 + Math.random() * 14;

      sizes[i] = 9.0 + Math.random() * 17.0;
      phases[i] = Math.random() * Math.PI * 2;
      fallSpeeds[i] = 0.42 + Math.random() * 0.95;
      drifts[i] = 0.35 + Math.random() * 0.95;
      rotSpeeds[i] = (Math.random() - 0.5) * 1.1;
      opacities[i] = 0.38 + Math.random() * 0.50;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aFallSpeed', new THREE.BufferAttribute(fallSpeeds, 1));
    geometry.setAttribute('aDrift', new THREE.BufferAttribute(drifts, 1));
    geometry.setAttribute('aRotSpeed', new THREE.BufferAttribute(rotSpeeds, 1));
    geometry.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));

    this.snowMaterial = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERTEX_SHADER,
      fragmentShader: SNOW_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uBounds: { value: new THREE.Vector2(halfW, halfH) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.snowPoints = new THREE.Points(geometry, this.snowMaterial);
    this.snowPoints.frustumCulled = false;
    this.scene.add(this.snowPoints);
  }

  _initHeroSnowflake() {
    const geometry = new THREE.PlaneGeometry(2, 2);

    this.heroUniforms = {
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(this.width, this.height) },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uScale: { value: 0.115 },
      uRotation: { value: 0 },
      uSnowAlpha: { value: 0.0 },
      uFlarePower: { value: 0.0 },
      uRingExpand: { value: 0.0 },
    };

    this.heroMaterial = new THREE.ShaderMaterial({
      vertexShader: HERO_SNOWFLAKE_VERTEX,
      fragmentShader: HERO_SNOWFLAKE_FRAGMENT,
      uniforms: this.heroUniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.heroMesh = new THREE.Mesh(geometry, this.heroMaterial);
    this.heroMesh.frustumCulled = false;
    this.heroMesh.renderOrder = 999;
    this.heroMesh.visible = false;
    this.scene.add(this.heroMesh);

    this.snowflakeZ = 2.0;
    this.snowflakeFlatHalfZ = 0.024;
    this.snowflakeBevelR = 0.018;
    this.snowflakeHalfDepth = this.snowflakeFlatHalfZ + this.snowflakeBevelR;
    this.snowflakeGroup = new THREE.Group();
    this.snowflakeGroup.position.set(0, 4.5, this.snowflakeZ);
    this.scene.add(this.snowflakeGroup);

    this.snowflakeLayerGroup = new THREE.Group();
    this.snowflakeLayerGroup.visible = false;
    this.snowflakeGroup.add(this.snowflakeLayerGroup);

    this.snowflakeSharedUniforms = {
      uMap: { value: null },
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uTilt: { value: new THREE.Vector2(0, 0) },
      uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
    };

    const faceVertex = /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vTangentView;
      varying vec3 vBitangentView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vTangentView = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
        vBitangentView = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `;

    const faceFragment = /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec2 uTilt;
      uniform vec2 uTexelSize;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vTangentView;
      varying vec3 vBitangentView;
      varying vec3 vViewDir;

      float sampleRidge(vec2 uv) {
        vec4 s = texture2D(uMap, uv);
        return dot(s.rgb, vec3(0.299, 0.587, 0.114)) * s.a;
      }

      void main() {
        if (uOpacity < 0.005) discard;
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.43) discard;

        vec2 ts = uTexelSize;
        float tl = sampleRidge(vUv + vec2(-ts.x,  ts.y));
        float tc = sampleRidge(vUv + vec2( 0.0,   ts.y));
        float tr = sampleRidge(vUv + vec2( ts.x,  ts.y));
        float ml = sampleRidge(vUv + vec2(-ts.x,  0.0 ));
        float mr = sampleRidge(vUv + vec2( ts.x,  0.0 ));
        float bl = sampleRidge(vUv + vec2(-ts.x, -ts.y));
        float bc = sampleRidge(vUv + vec2( 0.0,  -ts.y));
        float br = sampleRidge(vUv + vec2( ts.x, -ts.y));

        float gx = (tl + 2.0 * ml + bl) - (tr + 2.0 * mr + br);
        float gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);

        vec3 Nbase = normalize(gl_FrontFacing ? vNormalView : -vNormalView);
        vec3 N = normalize(Nbase + normalize(vTangentView) * (gx * 0.85) + normalize(vBitangentView) * (gy * 0.85));
        vec3 V = normalize(vViewDir);

        vec3 L1 = normalize(vec3(0.42 + sin(uTime * 0.85) * 0.28 - uTilt.y * 0.65, 0.52 + uTilt.x * 0.55, 0.82));
        vec3 L2 = normalize(vec3(-0.56, -0.34, 0.78));
        vec3 H1 = normalize(L1 + V);
        vec3 H2 = normalize(L2 + V);

        float spec1 = pow(max(dot(N, H1), 0.0), 34.0) * 0.56;
        float spec2 = pow(max(dot(N, H2), 0.0), 22.0) * 0.24;
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.3) * 0.34;
        float ridgeLift = max(dot(N, L1), 0.0) * 0.14;
        float innerRim = smoothstep(0.95, 0.43, tex.a) * (0.24 + fresnel * 0.55);

        vec3 col = tex.rgb * (0.93 + ridgeLift)
          + vec3(0.88, 0.97, 1.0) * spec1
          + vec3(0.56, 0.88, 1.0) * (spec2 + fresnel + innerRim);

        gl_FragColor = vec4(col, tex.a * uOpacity);
      }
    `;

    const wallVertex = /* glsl */ `
      attribute vec3 aColor;
      varying vec3 vColor;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vLocalZ;
      varying float vAbsNormalZ;

      void main() {
        vColor = aColor;
        vLocalZ = position.z;
        vAbsNormalZ = abs(normal.z);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `;

    const wallFragment = /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uHalfDepth;
      uniform vec2 uTilt;

      varying vec3 vColor;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vLocalZ;
      varying float vAbsNormalZ;

      void main() {
        if (uOpacity < 0.005) discard;

        vec3 N = normalize(gl_FrontFacing ? vNormalView : -vNormalView);
        vec3 V = normalize(vViewDir);

        vec3 L1 = normalize(vec3(0.46 + sin(uTime * 0.85) * 0.24 - uTilt.y * 0.65, 0.56 + uTilt.x * 0.55, 0.78));
        vec3 L2 = normalize(vec3(-0.58, -0.34, 0.74));
        vec3 H1 = normalize(L1 + V);
        vec3 H2 = normalize(L2 + V);

        float diff = 0.48 + 0.52 * max(dot(N, L1), 0.0);
        float spec1 = pow(max(dot(N, H1), 0.0), 44.0) * 1.05;
        float spec2 = pow(max(dot(N, H2), 0.0), 26.0) * 0.45;
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.0) * 0.62;

        float zNorm = clamp(abs(vLocalZ) / max(uHalfDepth, 0.001), 0.0, 1.0);
        float groove = 0.74 + 0.26 * zNorm;
        vec3 sideSapphire = vColor * vec3(0.42, 0.70, 1.08) * groove;
        vec3 bevelFaceCol = vColor * vec3(0.92, 0.97, 1.05);
        vec3 baseCol = mix(sideSapphire, bevelFaceCol, smoothstep(0.15, 0.95, vAbsNormalZ)) * diff;

        vec3 col = baseCol
          + vec3(0.54, 0.88, 1.0) * fresnel
          + vec3(0.95, 0.99, 1.0) * (spec1 + spec2);

        gl_FragColor = vec4(col, 0.96 * uOpacity);
      }
    `;

    this.snowflakeFaceMat = new THREE.ShaderMaterial({
      vertexShader: faceVertex,
      fragmentShader: faceFragment,
      uniforms: this.snowflakeSharedUniforms,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    this.snowflakeWallMat = new THREE.ShaderMaterial({
      vertexShader: wallVertex,
      fragmentShader: wallFragment,
      uniforms: {
        uTime: this.snowflakeSharedUniforms.uTime,
        uOpacity: this.snowflakeSharedUniforms.uOpacity,
        uTilt: this.snowflakeSharedUniforms.uTilt,
        uHalfDepth: { value: this.snowflakeHalfDepth },
      },
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const faceGeo = new THREE.PlaneGeometry(2.0, 2.0);
    const frontFace = new THREE.Mesh(faceGeo, this.snowflakeFaceMat);
    frontFace.position.z = this.snowflakeHalfDepth;
    const backFace = new THREE.Mesh(faceGeo, this.snowflakeFaceMat);
    backFace.position.z = -this.snowflakeHalfDepth;
    this.snowflakeLayerGroup.add(frontFace, backFace);

    const sfImg = new Image();
    sfImg.crossOrigin = 'anonymous';
    sfImg.onload = () => {
      const { textureCanvas, wallGeometry } = this._buildWatertightSnowflakeAssets(
        sfImg,
        this.snowflakeFlatHalfZ,
        this.snowflakeBevelR
      );
      const tex = new THREE.CanvasTexture(textureCanvas);
      tex.needsUpdate = true;
      this.snowflakeSharedUniforms.uMap.value = tex;
      this.snowflakeSharedUniforms.uTexelSize.value.set(
        1.5 / Math.max(textureCanvas.width, 1),
        1.5 / Math.max(textureCanvas.height, 1)
      );

      if (wallGeometry && CONFIG.perf.snowflakeWall) {
        this.snowflakeWallMesh = new THREE.Mesh(wallGeometry, this.snowflakeWallMat);
        this.snowflakeLayerGroup.add(this.snowflakeWallMesh);
      }
      this.snowflakeLayerGroup.visible = true;
    };
    sfImg.src = CONFIG.assets.snowflake;

    const sparkleZ = this.snowflakeHalfDepth + 0.025;
    const coreTex = this._createCoreStarburstTexture();
    this.coreGlowMaterial = new THREE.SpriteMaterial({
      map: coreTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.coreGlowSprite = new THREE.Sprite(this.coreGlowMaterial);
    this.coreGlowSprite.position.set(0, 0, sparkleZ);
    this.coreGlowSprite.scale.set(0.34, 0.34, 1);
    this.coreGlowSprite.renderOrder = 40;
    this.snowflakeGroup.add(this.coreGlowSprite);

    const blingTex = this._createDiamondBlingTexture();
    this.blingPoints = [];
    this._blingScratch = new THREE.Vector3();
    this._blingLightDir = new THREE.Vector3(0.32, 0.44, 0.84).normalize();

    const isLowTier = CONFIG.perf.tier === 'ultra_low' || CONFIG.perf.tier === 'low';
    const landmarkCoords = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 2;
      landmarkCoords.push({ x: Math.cos(a) * 0.90, y: Math.sin(a) * 0.90, baseScale: 0.25 });
    }
    if (!isLowTier) {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6 + Math.PI / 2;
        landmarkCoords.push({ x: Math.cos(a) * 0.36, y: Math.sin(a) * 0.36, baseScale: 0.17 });
      }
      for (let i = 0; i < 6; i++) {
        const armA = (i * Math.PI) / 3 + Math.PI / 2;
        const side = i % 2 === 0 ? 1 : -1;
        const a = armA + side * 0.35;
        landmarkCoords.push({ x: Math.cos(a) * 0.72, y: Math.sin(a) * 0.72, baseScale: 0.20 });
      }
    }

    for (let i = 0; i < landmarkCoords.length; i++) {
      const pt = landmarkCoords[i];
      const mat = new THREE.SpriteMaterial({
        map: blingTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(pt.x, pt.y, sparkleZ);
      sprite.scale.setScalar(0.001);
      sprite.renderOrder = 45;
      this.snowflakeGroup.add(sprite);

      const localNormal = new THREE.Vector3(pt.x * 0.65, pt.y * 0.65, 0.78).normalize();
      this.blingPoints.push({
        sprite,
        mat,
        localNormal,
        baseScale: pt.baseScale,
        phase: (i * 2.399963) % (Math.PI * 2),
        twinklePhase: (i * 1.618034) % (Math.PI * 2),
      });
    }
  }

  _buildWatertightSnowflakeAssets(img, flatHalfZ, bevelR) {
    const fullCanvas = this._prepareCleanSnowflakeCanvas(img);
    if (!CONFIG.perf.snowflakeWall) {
      return { textureCanvas: fullCanvas, wallGeometry: null };
    }

    const fullW = fullCanvas.width;
    const fullH = fullCanvas.height;

    const W = CONFIG.perf.tier === 'mid' ? 112 : 160;
    const H = W;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = W;
    sampleCanvas.height = H;
    const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    sCtx.drawImage(fullCanvas, 0, 0, W, H);
    const sData = sCtx.getImageData(0, 0, W, H).data;

    const total = W * H;
    const alphaMask = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (sData[i * 4 + 3] >= 110) alphaMask[i] = 1;
    }

    const labels = new Int32Array(total);
    const queue = new Int32Array(total);
    let currentLabel = 0;
    let bestLabel = 0;
    let bestSize = 0;

    for (let i = 0; i < total; i++) {
      if (alphaMask[i] === 0 || labels[i] !== 0) continue;
      currentLabel += 1;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      labels[i] = currentLabel;

      while (head < tail) {
        const p = queue[head++];
        const x = p % W;
        const y = (p - x) / W;
        if (x > 0 && alphaMask[p - 1] && labels[p - 1] === 0) {
          labels[p - 1] = currentLabel;
          queue[tail++] = p - 1;
        }
        if (x < W - 1 && alphaMask[p + 1] && labels[p + 1] === 0) {
          labels[p + 1] = currentLabel;
          queue[tail++] = p + 1;
        }
        if (y > 0 && alphaMask[p - W] && labels[p - W] === 0) {
          labels[p - W] = currentLabel;
          queue[tail++] = p - W;
        }
        if (y < H - 1 && alphaMask[p + W] && labels[p + W] === 0) {
          labels[p + W] = currentLabel;
          queue[tail++] = p + W;
        }
      }

      if (tail > bestSize) {
        bestSize = tail;
        bestLabel = currentLabel;
      }
    }

    const keptMask = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (labels[i] === bestLabel) keptMask[i] = 1;
    }

    const dilatedMask = new Uint8Array(total);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (!keptMask[idx]) continue;
        dilatedMask[idx] = 1;
        if (x > 0) dilatedMask[idx - 1] = 1;
        if (x < W - 1) dilatedMask[idx + 1] = 1;
        if (y > 0) dilatedMask[idx - W] = 1;
        if (y < H - 1) dilatedMask[idx + W] = 1;
      }
    }

    const fCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
    const fImgData = fCtx.getImageData(0, 0, fullW, fullH);
    const fData = fImgData.data;
    for (let fy = 0; fy < fullH; fy++) {
      const my = Math.min(H - 1, Math.floor((fy * H) / fullH));
      const rowOffset = my * W;
      for (let fx = 0; fx < fullW; fx++) {
        const mx = Math.min(W - 1, Math.floor((fx * W) / fullW));
        if (dilatedMask[rowOffset + mx] === 0) {
          fData[(fy * fullW + fx) * 4 + 3] = 0;
        }
      }
    }
    fCtx.putImageData(fImgData, 0, 0);

    const positions = [];
    const normals = [];
    const colors = [];

    const S = Math.SQRT1_2;
    const totalHalfZ = flatHalfZ + bevelR;
    const rings = [
      [0,             totalHalfZ,                0, 1],
      [bevelR * S,    flatHalfZ + bevelR * S,    S, S],
      [bevelR,        flatHalfZ,                 1, 0],
      [bevelR,       -flatHalfZ,                 1, 0],
      [bevelR * S,  -(flatHalfZ + bevelR * S),   S,-S],
      [0,            -totalHalfZ,                0,-1],
    ];

    const sampleAlpha = (px, py) => {
      const cx = px < 0 ? 0 : px >= W ? W - 1 : px;
      const cy = py < 0 ? 0 : py >= H ? H - 1 : py;
      const idx = cy * W + cx;
      return keptMask[idx] ? sData[idx * 4 + 3] / 255 : 0;
    };

    const pushBevelRibbon = (px0, py0, px1, py1, nx, ny, r, g, b) => {
      const bx0 = (px0 / W - 0.5) * 2.0;
      const by0 = (0.5 - py0 / H) * 2.0;
      const bx1 = (px1 / W - 0.5) * 2.0;
      const by1 = (0.5 - py1 / H) * 2.0;

      for (let k = 0; k < 5; k++) {
        const rA = rings[k];
        const rB = rings[k + 1];

        const ax0 = bx0 + nx * rA[0];
        const ay0 = by0 + ny * rA[0];
        const ax1 = bx1 + nx * rA[0];
        const ay1 = by1 + ny * rA[0];
        const az = rA[1];
        const anx = nx * rA[2];
        const any = ny * rA[2];
        const anz = rA[3];

        const cx0 = bx0 + nx * rB[0];
        const cy0 = by0 + ny * rB[0];
        const cx1 = bx1 + nx * rB[0];
        const cy1 = by1 + ny * rB[0];
        const cz = rB[1];
        const cnx = nx * rB[2];
        const cny = ny * rB[2];
        const cnz = rB[3];

        positions.push(
          ax0, ay0, az,
          ax1, ay1, az,
          cx1, cy1, cz,
          ax0, ay0, az,
          cx1, cy1, cz,
          cx0, cy0, cz
        );
        normals.push(
          anx, any, anz,
          anx, any, anz,
          cnx, cny, cnz,
          anx, any, anz,
          cnx, cny, cnz,
          cnx, cny, cnz
        );
        for (let v = 0; v < 6; v++) {
          colors.push(r, g, b);
        }
      }
    };

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (!keptMask[idx]) continue;

        const rightOpen = x === W - 1 || !keptMask[idx + 1];
        const leftOpen = x === 0 || !keptMask[idx - 1];
        const bottomOpen = y === H - 1 || !keptMask[idx + W];
        const topOpen = y === 0 || !keptMask[idx - W];

        if (!rightOpen && !leftOpen && !bottomOpen && !topOpen) continue;

        const tl = sampleAlpha(x - 1, y - 1);
        const tc = sampleAlpha(x,     y - 1);
        const tr = sampleAlpha(x + 1, y - 1);
        const ml = sampleAlpha(x - 1, y    );
        const mr = sampleAlpha(x + 1, y    );
        const bl = sampleAlpha(x - 1, y + 1);
        const bc = sampleAlpha(x,     y + 1);
        const br = sampleAlpha(x + 1, y + 1);

        const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
        const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

        let nx = -gx;
        let ny = gy;
        const nLen = Math.hypot(nx, ny);
        if (nLen > 1e-4) {
          nx /= nLen;
          ny /= nLen;
        } else {
          nx = (rightOpen ? 1 : 0) - (leftOpen ? 1 : 0);
          ny = (topOpen ? 1 : 0) - (bottomOpen ? 1 : 0);
          const fLen = Math.hypot(nx, ny) || 1;
          nx /= fLen;
          ny /= fLen;
        }

        const off = idx * 4;
        const r = sData[off] / 255;
        const g = sData[off + 1] / 255;
        const b = sData[off + 2] / 255;

        if (rightOpen)  pushBevelRibbon(x + 1, y,     x + 1, y + 1, nx, ny, r, g, b);
        if (leftOpen)   pushBevelRibbon(x,     y + 1, x,     y,     nx, ny, r, g, b);
        if (bottomOpen) pushBevelRibbon(x + 1, y + 1, x,     y + 1, nx, ny, r, g, b);
        if (topOpen)    pushBevelRibbon(x,     y,     x + 1, y,     nx, ny, r, g, b);
      }
    }

    let wallGeometry = null;
    if (positions.length > 0) {
      wallGeometry = new THREE.BufferGeometry();
      wallGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      wallGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      wallGeometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
    }

    return { textureCanvas: fullCanvas, wallGeometry };
  }

  _prepareCleanSnowflakeCanvas(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    if (data[3] < 15) return canvas;

    const isDarkCorner = data[0] < 38 && data[1] < 38 && data[2] < 38;
    const isWhiteCorner = data[0] > 240 && data[1] > 240 && data[2] > 240;

    if (isDarkCorner || isWhiteCorner) {
      const visited = new Uint8Array(w * h);
      const stack = [0, w - 1, (h - 1) * w, w * h - 1];

      while (stack.length > 0) {
        const p = stack.pop();
        if (visited[p]) continue;
        visited[p] = 1;
        const off = p * 4;
        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];

        const match = isDarkCorner
          ? r < 38 && g < 38 && b < 38
          : r > 240 && g > 240 && b > 240;

        if (match) {
          data[off + 3] = 0;
          const x = p % w;
          const y = (p - x) / w;
          if (x > 0 && !visited[p - 1]) stack.push(p - 1);
          if (x < w - 1 && !visited[p + 1]) stack.push(p + 1);
          if (y > 0 && !visited[p - w]) stack.push(p - w);
          if (y < h - 1 && !visited[p + w]) stack.push(p + w);
        } else if (isWhiteCorner) {
          const minC = Math.min(r, g, b);
          if (minC > 212) {
            const fade = Math.max(0, (242 - minC) / 30);
            data[off + 3] = Math.round(data[off + 3] * fade);
          }
        }
      }

      if (isDarkCorner) {
        const cutX = Math.floor(w * 0.88);
        const cutY = Math.floor(h * 0.88);
        for (let y = cutY; y < h; y++) {
          for (let x = cutX; x < w; x++) {
            data[(y * w + x) * 4 + 3] = 0;
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return canvas;
  }

  _createCoreStarburstTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size * 0.5;

    const aura = ctx.createRadialGradient(c, c, 1, c, c, c * 0.56);
    aura.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    aura.addColorStop(0.16, 'rgba(206, 244, 255, 0.82)');
    aura.addColorStop(0.42, 'rgba(56, 189, 248, 0.30)');
    aura.addColorStop(0.75, 'rgba(56, 189, 248, 0.06)');
    aura.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(c, c);
    const drawSpike = (angle, len, width, alpha) => {
      ctx.save();
      ctx.rotate(angle);
      const grad = ctx.createLinearGradient(-len, 0, len, 0);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(0.40, `rgba(170, 235, 255, ${alpha * 0.65})`);
      grad.addColorStop(0.5, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.60, `rgba(170, 235, 255, ${alpha * 0.65})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.quadraticCurveTo(0, -width, len, 0);
      ctx.quadraticCurveTo(0, width, -len, 0);
      ctx.fill();
      ctx.restore();
    };

    drawSpike(0, c * 0.90, 3.2, 0.92);
    drawSpike(Math.PI / 3, c * 0.72, 2.4, 0.78);
    drawSpike((Math.PI * 2) / 3, c * 0.72, 2.4, 0.78);
    drawSpike(Math.PI * 0.5, c * 0.62, 2.2, 0.70);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  _createDiamondBlingTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size * 0.5;

    const glow = ctx.createRadialGradient(c, c, 1, c, c, c * 0.38);
    glow.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    glow.addColorStop(0.24, 'rgba(220, 248, 255, 0.72)');
    glow.addColorStop(0.62, 'rgba(84, 198, 255, 0.14)');
    glow.addColorStop(1.0, 'rgba(84, 198, 255, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(c, c);
    const drawRay = (angle, len, width, alpha) => {
      ctx.save();
      ctx.rotate(angle);
      const grad = ctx.createLinearGradient(-len, 0, len, 0);
      grad.addColorStop(0, 'rgba(126, 200, 255, 0)');
      grad.addColorStop(0.45, `rgba(218, 246, 255, ${alpha * 0.85})`);
      grad.addColorStop(0.5, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.55, `rgba(218, 246, 255, ${alpha * 0.85})`);
      grad.addColorStop(1, 'rgba(126, 200, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(0, -width);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, width);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    drawRay(0, c * 0.94, 2.2, 1.0);
    drawRay(Math.PI * 0.5, c * 0.94, 2.2, 1.0);
    drawRay(Math.PI * 0.25, c * 0.34, 1.4, 0.58);
    drawRay(Math.PI * 0.75, c * 0.34, 1.4, 0.58);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  _normYToSnowflakeWorldY(normY) {
    const dist = this.camera.position.z - this.snowflakeZ;
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist;
    return (normY - 0.5) * 2.0 * halfH;
  }

  _updateSnowflakeLayout() {
    const dist = this.camera.position.z - this.snowflakeZ;
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist;
    const halfW = halfH * this.camera.aspect;

    const isShort = this.height < 700;
    this.introSnowY = isShort ? 0.855 : 0.825;

    this.introSnowWorldScale = Math.min(halfH * 0.24, halfW * 0.36);
    this.centerSnowWorldScale = Math.min(halfH * 0.64, halfW * 0.60);

    if (!this.flareState.active && !this.flareState.done) {
      if (this.flareState.centered) {
        this.heroUniforms.uCenter.value.set(0.5, 0.5);
        this.snowflakeGroup.position.set(0, 0, this.snowflakeZ);
        this.snowflakeGroup.scale.setScalar(this.centerSnowWorldScale);
      } else {
        this.flareState.currentY = this.introSnowY;
        this.heroUniforms.uCenter.value.set(0.5, this.introSnowY);
        this.snowflakeGroup.position.set(0, this._normYToSnowflakeWorldY(this.introSnowY), this.snowflakeZ);
        this.snowflakeGroup.scale.setScalar(this.introSnowWorldScale);
      }
    }
  }

  setSnowflakeHandTarget(nx, ny) {
    this.snowHand.active = true;
    this.snowHand.nx = Math.max(-1, Math.min(1, nx));
    this.snowHand.ny = Math.max(-1, Math.min(1, ny));
  }

  clearSnowflakeHandTarget() {
    this.snowHand.active = false;
  }

  centerHeroSnowflake() {
    if (this.flareState.done || this.flareState.active) return;
    this.flareState.centered = true;
    this.flareState.centerProgress = 0;
  }

  triggerSnowflakeBurst(onComplete = null) {
    if (this.flareState.active || this.flareState.done) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    this.flareState.burstStartX = this.snowflakeGroup.position.x;
    this.flareState.burstStartY = this.flareState.currentY;
    this.flareState.burstStartTiltX = this.snowHand.curTiltX;
    this.flareState.burstStartTiltY = this.snowHand.curTiltY;
    this.clearSnowflakeHandTarget();
    this.flareState.active = true;
    this.flareState.progress = 0;
    this.flareState.onComplete = onComplete;
  }

  setSkyMood(mood = 'midnight') {
    document.body.classList.toggle('sky-heart', mood === 'heart');
  }

  registerUpdatable(fn) {
    if (typeof fn === 'function') this.updatables.add(fn);
  }

  unregisterUpdatable(fn) {
    this.updatables.delete(fn);
  }

  start() {
    if (this.rafId !== null) return;
    this.clock.start();
    this._animate();
  }

  _updateBlingSparkles(rotAngle, masterFade) {
    const t = this.elapsedTime;
    const q = this.snowflakeGroup.quaternion;

    for (let i = 0; i < this.blingPoints.length; i++) {
      const bp = this.blingPoints[i];

      this._blingScratch.copy(bp.localNormal).applyQuaternion(q);
      const specAlign = Math.max(0, this._blingScratch.dot(this._blingLightDir));
      const specGlint = Math.pow(specAlign, 11);

      const rotPulse = Math.pow(Math.max(0, Math.sin(rotAngle * 1.6 + bp.phase)), 16);
      const twinklePulse = Math.pow(Math.max(0, Math.sin(t * 1.15 + bp.twinklePhase * 2.9)), 20) * 0.85;
      const glint = Math.min(1.0, rotPulse * (0.42 + specGlint * 1.0) + twinklePulse) * masterFade;

      if (glint > 0.03) {
        bp.sprite.visible = true;
        bp.mat.opacity = glint;
        bp.mat.rotation = rotAngle * 0.55 + bp.phase + glint * 0.45;
        const s = bp.baseScale * (0.30 + glint * 1.25);
        bp.sprite.scale.set(s, s, 1);
      } else {
        bp.sprite.visible = false;
      }
    }
  }

  _updateHeroFlare(delta) {
    if (this.flareState.done) return;

    this.snowflakeSharedUniforms.uTime.value = this.elapsedTime;
    const dist = this.camera.position.z - this.snowflakeZ;
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist;
    const halfW = halfH * this.camera.aspect;

    if (!this.flareState.active) {
      const t = this.elapsedTime;
      const trackDamp = 1.0 - Math.exp(-delta * 5.0);
      const idleDamp = 1.0 - Math.exp(-delta * 2.2);
      const clampStep = (cur, target, alpha, maxRate) => {
        const step = (target - cur) * alpha;
        const lim = maxRate * delta;
        return cur + Math.max(-lim, Math.min(lim, step));
      };

      let activeScale = this.introSnowWorldScale;
      let worldX = 0;
      let worldY = this._normYToSnowflakeWorldY(this.introSnowY);

      if (this.flareState.centered) {
        if (this.flareState.centerProgress < 1) {
          this.flareState.centerProgress = Math.min(1, this.flareState.centerProgress + delta / 0.95);
        }
        const ease = 1.0 - Math.pow(1.0 - this.flareState.centerProgress, 3);
        const baseY = this._normYToSnowflakeWorldY(this.introSnowY) * (1.0 - ease);
        activeScale = this.introSnowWorldScale + (this.centerSnowWorldScale - this.introSnowWorldScale) * ease;

        if (this.snowHand.active) {
          const targetX = this.snowHand.nx * Math.min(halfW * 0.42, 4.2);
          const targetY = -this.snowHand.ny * Math.min(halfH * 0.28, 2.4);
          const targetTiltY = this.snowHand.nx * 0.44;
          const targetTiltX = this.snowHand.ny * 0.32;

          this.snowHand.curX = clampStep(this.snowHand.curX, targetX, trackDamp, 7.2);
          this.snowHand.curY = clampStep(this.snowHand.curY, targetY, trackDamp, 5.2);
          this.snowHand.curTiltX = clampStep(this.snowHand.curTiltX, targetTiltX, trackDamp, 1.5);
          this.snowHand.curTiltY = clampStep(this.snowHand.curTiltY, targetTiltY, trackDamp, 1.8);
          this.flareState.rotation += delta * 0.08;
        } else {
          const targetX = Math.sin(t * 0.22) * 0.18 * ease;
          const targetY = Math.sin(t * 0.40) * 0.09 * ease;
          const targetTiltX = Math.sin(t * 0.30) * 0.16;
          const targetTiltY = Math.cos(t * 0.24) * 0.18;

          this.snowHand.curX = clampStep(this.snowHand.curX, targetX, idleDamp, 4.0);
          this.snowHand.curY = clampStep(this.snowHand.curY, targetY, idleDamp, 3.0);
          this.snowHand.curTiltX = clampStep(this.snowHand.curTiltX, targetTiltX, idleDamp, 1.1);
          this.snowHand.curTiltY = clampStep(this.snowHand.curTiltY, targetTiltY, idleDamp, 1.1);
          this.flareState.rotation += delta * 0.075;
        }

        worldX = this.snowHand.curX;
        worldY = baseY + this.snowHand.curY;
        this.flareState.currentY = 0.5 + worldY / (2.0 * halfH);
      } else {
        this.flareState.rotation += delta * 0.055;
        this.snowHand.curX = 0;
        this.snowHand.curY = 0;
        this.snowHand.curTiltX = Math.sin(t * 0.30) * 0.16;
        this.snowHand.curTiltY = Math.cos(t * 0.24) * 0.18;
        this.flareState.currentY = this.introSnowY;
      }

      const rotZ = this.flareState.rotation;
      this.snowflakeGroup.rotation.set(this.snowHand.curTiltX, this.snowHand.curTiltY, rotZ);
      this.snowflakeSharedUniforms.uTilt.value.set(this.snowHand.curTiltX, this.snowHand.curTiltY);

      const breath = 1.0 + 0.022 * Math.sin(t * 1.8);
      this.snowflakeGroup.position.set(worldX, worldY, this.snowflakeZ);
      this.snowflakeGroup.scale.setScalar(activeScale * breath);

      const corePulse = 0.34 + 0.03 * Math.sin(t * 2.5);
      this.coreGlowSprite.scale.set(corePulse, corePulse, 1);
      this.coreGlowMaterial.opacity = 0.55 + 0.06 * Math.sin(t * 3.0);
      this._updateBlingSparkles(rotZ + this.snowHand.curTiltY * 0.9, 1.0);
      return;
    }

    this.flareState.progress = Math.min(
      1,
      this.flareState.progress + delta / this.flareState.duration
    );
    const t = this.flareState.progress;

    const moveT = Math.min(1, t / 0.42);
    const easeMove = 1 - Math.pow(1 - moveT, 3);
    const curX = this.flareState.burstStartX * (1.0 - easeMove);
    const curY = this.flareState.burstStartY + (0.5 - this.flareState.burstStartY) * easeMove;
    const normX = 0.5 + curX / (2.0 * halfW);
    this.heroUniforms.uCenter.value.set(normX, curY);

    const spinSpeed = 0.28 + Math.pow(moveT, 2.2) * 9.2;
    this.flareState.rotation += delta * spinSpeed;

    const flatten = 1.0 - easeMove;
    const tiltX = this.flareState.burstStartTiltX * flatten;
    const tiltY = this.flareState.burstStartTiltY * flatten;
    this.snowflakeGroup.rotation.set(tiltX, tiltY, this.flareState.rotation);
    this.snowflakeSharedUniforms.uTilt.value.set(tiltX, tiltY);
    this.snowflakeGroup.position.set(curX, this._normYToSnowflakeWorldY(curY), this.snowflakeZ);

    const baseScale = this.flareState.centered ? this.centerSnowWorldScale : this.introSnowWorldScale;
    const scaleBoost =
      t < 0.34
        ? 1.0 + Math.sin((t / 0.34) * Math.PI) * 0.18
        : Math.max(0.08, 1.0 - ((t - 0.34) / 0.22) * 0.92);
    this.snowflakeGroup.scale.setScalar(baseScale * scaleBoost);

    const snowFade = t < 0.36 ? 1.0 : Math.max(0, 1.0 - (t - 0.36) / 0.18);
    this.snowflakeSharedUniforms.uOpacity.value = snowFade;
    this.coreGlowMaterial.opacity = Math.min(1.0, (0.55 + moveT * 0.65) * snowFade);
    this.coreGlowSprite.scale.setScalar(0.34 + moveT * 0.52);
    this._updateBlingSparkles(this.flareState.rotation, snowFade);

    if (snowFade <= 0.005 && this.snowflakeGroup.visible) {
      this.snowflakeGroup.visible = false;
    }

    let flarePower = 0;
    if (t >= 0.28 && t < 0.5) {
      const ramp = (t - 0.28) / 0.22;
      flarePower = Math.pow(ramp, 1.8);
    } else if (t >= 0.5) {
      const decay = (t - 0.5) / 0.5;
      flarePower = Math.pow(1.0 - decay, 2.1);
    }
    this.heroUniforms.uFlarePower.value = flarePower;
    this.heroMesh.visible = flarePower > 0.002;

    const ringT = t < 0.42 ? 0 : Math.min(1, (t - 0.42) / 0.58);
    this.heroUniforms.uRingExpand.value = ringT;

    if (t >= 1) {
      this.flareState.active = false;
      this.flareState.done = true;
      this.snowflakeGroup.visible = false;
      this.heroMesh.visible = false;
      if (typeof this.flareState.onComplete === 'function') {
        const cb = this.flareState.onComplete;
        this.flareState.onComplete = null;
        cb();
      }
    }
  }

  _initComet() {
    const headGeo = new THREE.PlaneGeometry(1.75, 1.75);
    this.cometHeadUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    };
    this.cometHeadMat = new THREE.ShaderMaterial({
      vertexShader: COMET_HEAD_VERTEX,
      fragmentShader: COMET_HEAD_FRAGMENT,
      uniforms: this.cometHeadUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.cometHead = new THREE.Mesh(headGeo, this.cometHeadMat);
    this.cometHead.visible = false;
    this.cometHead.renderOrder = 30;
    this.treeGroup.add(this.cometHead);

    const maxTrail = CONFIG.perf.tier === 'ultra_low' ? 160 : CONFIG.perf.tier === 'low' ? 240 : 380;
    this.cometTrailData = {
      max: maxTrail,
      cursor: 0,
      positions: new Float32Array(maxTrail * 3),
      velocities: new Float32Array(maxTrail * 3),
      ages: new Float32Array(maxTrail),
      sizes: new Float32Array(maxTrail),
      seeds: new Float32Array(maxTrail),
    };
    this.cometTrailData.ages.fill(1.0);

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.cometTrailData.positions, 3));
    trailGeo.setAttribute('aAge', new THREE.BufferAttribute(this.cometTrailData.ages, 1));
    trailGeo.setAttribute('aSize', new THREE.BufferAttribute(this.cometTrailData.sizes, 1));
    trailGeo.setAttribute('aSeed', new THREE.BufferAttribute(this.cometTrailData.seeds, 1));

    this.cometTrailMat = new THREE.ShaderMaterial({
      vertexShader: COMET_TRAIL_VERTEX,
      fragmentShader: COMET_TRAIL_FRAGMENT,
      uniforms: {
        uPixelRatio: { value: this.renderer.getPixelRatio() },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.cometTrail = new THREE.Points(trailGeo, this.cometTrailMat);
    this.cometTrail.frustumCulled = false;
    this.cometTrail.visible = false;
    this.treeGroup.add(this.cometTrail);

    this.cometSwoopCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-5.8, 7.8, 2.0),
      new THREE.Vector3(3.8, 3.9, 2.6),
      new THREE.Vector3(-3.2, -0.4, 2.4),
      new THREE.Vector3(1.6, -3.2, 1.9),
      new THREE.Vector3(0.0, -4.45, 0.35),
    ]);
  }

  _initChristmasTree() {
    const treeCount = CONFIG.particleCounts.tree;
    const ribbonCount = CONFIG.particleCounts.treeRibbon;
    const moundCount = Math.round(treeCount * 0.12);
    const trunkCount = Math.round(treeCount * 0.08);
    const foliageCount = treeCount - moundCount - trunkCount;
    const totalCount = treeCount + ribbonCount;

    const positions = new Float32Array(totalCount * 3);
    const sizes = new Float32Array(totalCount);
    const reveals = new Float32Array(totalCount);
    const stages = new Float32Array(totalCount);
    const phases = new Float32Array(totalCount);
    const colors = new Float32Array(totalCount * 3);
    const birthOffsets = new Float32Array(totalCount * 3);

    const cPearlSnow = new THREE.Color('#f4f9ff');
    const cBlushSnow = new THREE.Color('#ffd6eb');
    const cTrunkDeep = new THREE.Color('#b46b78');
    const cTrunkWarm = new THREE.Color('#e5a68e');
    const cTrunkGold = new THREE.Color('#ffe0a8');
    const cBerry = new THREE.Color('#c24486');
    const cRose = new THREE.Color('#e56aa8');
    const cSakura = new THREE.Color('#ff8ec8');
    const cPastel = new THREE.Color('#ffb8df');
    const cRimPink = new THREE.Color('#ffd8ef');
    const cRimLav = new THREE.Color('#f5dcff');
    const cBaubleGold = new THREE.Color('#ffe399');
    const cBaublePearl = new THREE.Color('#fff3fa');
    const cRibbonGoldA = new THREE.Color('#ffdf8a');
    const cRibbonGoldB = new THREE.Color('#fff6cf');
    const cRibbonIceA = new THREE.Color('#eaf7ff');
    const cRibbonIceB = new THREE.Color('#ffffff');
    const tmpColor = new THREE.Color();

    let idx = 0;

    for (let i = 0; i < moundCount; i++, idx++) {
      const i3 = idx * 3;
      const theta = Math.random() * Math.PI * 2;
      let r;
      let ringBoost = 0;

      const ringRoll = Math.random();
      if (ringRoll < 0.12) {
        r = 2.1 + (Math.random() - 0.5) * 0.24;
        ringBoost = 1;
      } else if (ringRoll < 0.24) {
        r = 3.4 + (Math.random() - 0.5) * 0.26;
        ringBoost = 1;
      } else {
        const u = Math.pow(Math.random(), 0.78);
        r = u * 3.65;
      }

      const rNorm = Math.min(1.0, r / 3.65);
      const domeY = -4.62 + (1.0 - rNorm * rNorm) * 0.32 + (Math.random() - 0.5) * 0.05;

      positions[i3] = Math.cos(theta) * r;
      positions[i3 + 1] = Math.min(-4.28, domeY);
      positions[i3 + 2] = Math.sin(theta) * r * 0.88;

      reveals[idx] = Math.min(0.68, rNorm * 0.62 + Math.random() * 0.06);
      stages[idx] = 0.0;
      sizes[idx] = ringBoost ? 2.65 + Math.random() * 2.65 : 2.3 + Math.random() * 3.1;
      phases[idx] = Math.random() * Math.PI * 2;

      tmpColor.copy(cPearlSnow).lerp(cBlushSnow, ringBoost ? 0.45 + Math.random() * 0.4 : Math.random() * 0.55);
      colors[i3] = tmpColor.r;
      colors[i3 + 1] = tmpColor.g;
      colors[i3 + 2] = tmpColor.b;

      birthOffsets[i3] = Math.cos(theta) * 0.35;
      birthOffsets[i3 + 1] = 0.42 + Math.random() * 0.3;
      birthOffsets[i3 + 2] = Math.sin(theta) * 0.35;
    }

    for (let i = 0; i < trunkCount; i++, idx++) {
      const i3 = idx * 3;
      const h = Math.random();
      const y = -4.35 + h * 1.60;
      const theta = Math.random() * Math.PI * 2;
      const baseR = 0.34 * (1.0 - h) + 0.21 * h;
      const barkRidge = 1.0 + 0.09 * Math.cos(theta * 14.0);
      const shell = Math.random() < 0.82 ? 0.78 + Math.random() * 0.22 : Math.sqrt(Math.random()) * 0.78;
      const r = baseR * barkRidge * shell;

      positions[i3] = Math.cos(theta) * r;
      positions[i3 + 1] = y;
      positions[i3 + 2] = Math.sin(theta) * r;

      reveals[idx] = 0.68 + h * 0.28;
      stages[idx] = 0.25;
      sizes[idx] = 2.4 + Math.random() * 2.2;
      phases[idx] = Math.random() * Math.PI * 2;

      const highlightRoll = Math.random();
      if (highlightRoll < 0.16) {
        tmpColor.copy(cTrunkWarm).lerp(cTrunkGold, 0.55 + Math.random() * 0.45);
      } else {
        tmpColor.copy(cTrunkDeep).lerp(cTrunkWarm, 0.2 + shell * 0.75);
      }
      colors[i3] = tmpColor.r;
      colors[i3 + 1] = tmpColor.g;
      colors[i3 + 2] = tmpColor.b;

      birthOffsets[i3] = Math.cos(theta) * 0.14;
      birthOffsets[i3 + 1] = -0.25;
      birthOffsets[i3 + 2] = Math.sin(theta) * 0.14;
    }

    const baseTreeY = -2.88;
    const treeHeight = 7.75;
    const baseRadius = 3.10;
    const numTiers = 7;

    const tierWeights = [1.55, 1.38, 1.22, 1.05, 0.88, 0.68, 0.46];
    const weightSum = tierWeights.reduce((a, b) => a + b, 0);
    const tierCdf = [];
    let acc = 0;
    for (let k = 0; k < numTiers; k++) {
      acc += tierWeights[k] / weightSum;
      tierCdf.push(acc);
    }

    const tierStepY = treeHeight / numTiers;
    for (let i = 0; i < foliageCount; i++, idx++) {
      const i3 = idx * 3;

      const pick = Math.random();
      let k = numTiers - 1;
      for (let j = 0; j < numTiers; j++) {
        if (pick <= tierCdf[j]) {
          k = j;
          break;
        }
      }

      const tierBotY = baseTreeY + k * tierStepY;
      const tierSpan = tierStepY * (k === numTiers - 1 ? 1.0 : 0.88);
      const isOrnament = Math.random() < 0.06;

      const u = isOrnament ? Math.random() * 0.28 : Math.pow(Math.random(), 1.18);
      const yBase = tierBotY + u * tierSpan;
      const h = THREE.MathUtils.clamp((yBase - baseTreeY) / treeHeight, 0, 1);

      const tierMaxR = Math.max(0.26, baseRadius * Math.pow(1.0 - k / (numTiers + 0.15), 0.92));
      const contourR = tierMaxR * (0.20 + 0.80 * Math.pow(1.0 - u, 0.72));

      const theta = Math.random() * Math.PI * 2;
      const lobeCount = 11 - Math.floor(k * 0.7);
      const lobeFactor = 0.80 + 0.20 * Math.pow(0.5 + 0.5 * Math.cos(theta * lobeCount + k * 1.15), 1.4);

      const rNorm = isOrnament
        ? 0.95 + Math.random() * 0.07
        : Math.random() < 0.74
          ? 0.62 + Math.random() * 0.38
          : Math.sqrt(Math.random()) * 0.65;

      const r = contourR * lobeFactor * rNorm;
      const droop = (r / Math.max(tierMaxR, 0.1)) * 0.28 * (1.0 - h * 0.55);
      const finalY = Math.max(-2.85, yBase - droop + (Math.random() - 0.5) * 0.06);

      positions[i3] = Math.cos(theta) * r;
      positions[i3 + 1] = finalY;
      positions[i3 + 2] = Math.sin(theta) * r;

      reveals[idx] = Math.min(0.96, h * 0.92 + Math.random() * 0.05);
      phases[idx] = Math.random() * Math.PI * 2;

      if (isOrnament) {
        stages[idx] = 1.35;
        tmpColor.copy(Math.random() < 0.58 ? cBaubleGold : cBaublePearl);
        sizes[idx] = 5.0 + Math.random() * 2.2;
      } else {
        stages[idx] = 1.0;
        if (rNorm < 0.65) {
          tmpColor.copy(cBerry).lerp(cRose, Math.random());
          sizes[idx] = 2.8 + Math.random() * 1.6;
        } else if (rNorm <= 0.88) {
          tmpColor.copy(cSakura).lerp(cPastel, Math.random());
          sizes[idx] = 2.6 + Math.random() * 1.6;
        } else {
          tmpColor.copy(cRimPink).lerp(cRimLav, Math.random());
          sizes[idx] = 2.8 + Math.random() * 1.6;
        }
      }

      colors[i3] = tmpColor.r;
      colors[i3 + 1] = tmpColor.g;
      colors[i3 + 2] = tmpColor.b;

      birthOffsets[i3] = Math.cos(theta) * (0.35 + Math.random() * 0.55);
      birthOffsets[i3 + 1] = -0.22 + Math.random() * 0.4;
      birthOffsets[i3 + 2] = Math.sin(theta) * (0.35 + Math.random() * 0.55);
    }

    const turns = 5.0;
    for (let i = 0; i < ribbonCount; i++, idx++) {
      const i3 = idx * 3;
      const strand = i % 2;
      const t = i / ribbonCount;
      const angle = t * Math.PI * 2 * turns + strand * Math.PI;

      const k = Math.min(numTiers - 1, Math.floor(t * numTiers));
      const tierMaxR = Math.max(0.26, baseRadius * Math.pow(1.0 - k / (numTiers + 0.15), 0.92));
      const smoothConeR = Math.max(0.16, (1.0 - t) * baseRadius);
      const outerSurfaceR = Math.max(smoothConeR, tierMaxR * 0.96);
      const r = outerSurfaceR + 0.10 + (Math.random() - 0.5) * 0.06;
      const y = baseTreeY + t * treeHeight + (Math.random() - 0.5) * 0.06;

      positions[i3] = Math.cos(angle) * r;
      positions[i3 + 1] = y;
      positions[i3 + 2] = Math.sin(angle) * r;

      reveals[idx] = Math.min(0.95, t * 0.93);
      stages[idx] = 2.0;
      sizes[idx] = 4.8 + Math.random() * 1.8;
      phases[idx] = Math.random() * Math.PI * 2;

      if (strand === 0) {
        tmpColor.copy(cRibbonGoldA).lerp(cRibbonGoldB, Math.random());
      } else {
        tmpColor.copy(cRibbonIceA).lerp(cRibbonIceB, Math.random());
      }
      colors[i3] = tmpColor.r;
      colors[i3 + 1] = tmpColor.g;
      colors[i3 + 2] = tmpColor.b;

      birthOffsets[i3] = Math.cos(angle) * 0.42;
      birthOffsets[i3 + 1] = 0.18;
      birthOffsets[i3 + 2] = Math.sin(angle) * 0.42;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aReveal', new THREE.BufferAttribute(reveals, 1));
    geometry.setAttribute('aStage', new THREE.BufferAttribute(stages, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aBirthOffset', new THREE.BufferAttribute(birthOffsets, 3));

    this.treeMaterial = new THREE.ShaderMaterial({
      vertexShader: TREE_PARTICLE_VERTEX,
      fragmentShader: TREE_PARTICLE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uMoundProgress: { value: 0 },
        uTreeProgress: { value: 0 },
        uGlobalOpacity: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treePoints = new THREE.Points(geometry, this.treeMaterial);
    this.treePoints.frustumCulled = false;
    this.treeGroup.add(this.treePoints);
  }

  _initApexStar() {
    const geo = new THREE.PlaneGeometry(2.45, 2.45);
    this.apexStarUniforms = {
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uOpacity: { value: 1.0 },
    };
    this.apexStarMat = new THREE.ShaderMaterial({
      vertexShader: APEX_STAR_VERTEX,
      fragmentShader: APEX_STAR_FRAGMENT,
      uniforms: this.apexStarUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.apexStar = new THREE.Mesh(geo, this.apexStarMat);
    this.apexStar.position.set(0, 5.02, 0);
    this.apexStar.renderOrder = 25;
    this.treeGroup.add(this.apexStar);
  }

  _initSnowman() {
    const geo = new THREE.PlaneGeometry(2.65, 2.65);
    this.snowmanUniforms = {
      uMap: { value: null },
      uOpacity: { value: 0.0 },
    };
    this.snowmanMat = new THREE.ShaderMaterial({
      vertexShader: SNOWMAN_VERTEX,
      fragmentShader: SNOWMAN_FRAGMENT,
      uniforms: this.snowmanUniforms,
      transparent: true,
      depthWrite: false,
    });

    this.snowmanMesh = new THREE.Mesh(geo, this.snowmanMat);
    this.snowmanBasePos = new THREE.Vector3(2.55, -3.55, 1.35);
    this.snowmanMesh.position.copy(this.snowmanBasePos);
    this.snowmanMesh.scale.setScalar(0.001);
    this.snowmanMesh.visible = false;
    this.snowmanMesh.renderOrder = 20;
    this.treeGroup.add(this.snowmanMesh);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const cleanedCanvas = this._prepareCleanSnowmanCanvas(img);
      const texture = new THREE.CanvasTexture(cleanedCanvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      this.snowmanUniforms.uMap.value = texture;
      this.snowmanMesh.visible = true;
    };
    img.src = CONFIG.assets.snowman;
  }

  _prepareCleanSnowmanCanvas(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const cornerOpaqueDark = data[3] > 200 && data[0] < 32 && data[1] < 32 && data[2] < 32;
    if (cornerOpaqueDark) {
      const visited = new Uint8Array(w * h);
      const stack = [0, w - 1, (h - 1) * w, w * h - 1];
      while (stack.length > 0) {
        const p = stack.pop();
        if (visited[p]) continue;
        visited[p] = 1;
        const off = p * 4;
        if (data[off] < 38 && data[off + 1] < 38 && data[off + 2] < 38) {
          data[off + 3] = 0;
          const x = p % w;
          const y = (p - x) / w;
          if (x > 0 && !visited[p - 1]) stack.push(p - 1);
          if (x < w - 1 && !visited[p + 1]) stack.push(p + 1);
          if (y > 0 && !visited[p - w]) stack.push(p - w);
          if (y < h - 1 && !visited[p + w]) stack.push(p + w);
        }
      }
      const cutX = Math.floor(w * 0.85);
      const cutY = Math.floor(h * 0.85);
      for (let y = cutY; y < h; y++) {
        for (let x = cutX; x < w; x++) {
          data[(y * w + x) * 4 + 3] = 0;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return canvas;
  }

  _initWhiteButterflies() {
    const count = CONFIG.particleCounts.butterfliesWhite;
    const vertsPerButterfly = 12;
    const totalVerts = count * vertsPerButterfly;

    const positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const wingSides = new Float32Array(totalVerts);
    const orbitParams = new Float32Array(totalVerts * 4);
    const flyParams = new Float32Array(totalVerts * 4);

    const rightQuadPos = [
      0, -0.5, 0,   1, -0.5, 0,   1, 0.5, 0,
      0, -0.5, 0,   1, 0.5, 0,    0, 0.5, 0,
    ];
    const leftQuadPos = [
      0, -0.5, 0,   -1, 0.5, 0,   -1, -0.5, 0,
      0, -0.5, 0,   0, 0.5, 0,    -1, 0.5, 0,
    ];
    const wingUv = [
      0, 0,   1, 0,   1, 1,
      0, 0,   1, 1,   0, 1,
    ];
    const leftUv = [
      0, 0,   1, 1,   1, 0,
      0, 0,   0, 1,   1, 1,
    ];

    for (let b = 0; b < count; b++) {
      const hNorm = Math.random();
      const baseY = -3.4 + hNorm * 7.8;
      const radius = (1.0 - hNorm * 0.55) * 3.8 + 0.75 + Math.random() * 1.4;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const angSpeed = dir * (0.28 + Math.random() * 0.34);
      const phase = Math.random() * Math.PI * 2;

      const bobAmp = 0.25 + Math.random() * 0.42;
      const flapSpeed = 7.5 + Math.random() * 4.5;
      const scale = 0.26 + Math.random() * 0.22;
      const radialWobble = 0.22 + Math.random() * 0.38;

      const vBase = b * vertsPerButterfly;

      for (let v = 0; v < 6; v++) {
        const rv = vBase + v;
        positions[rv * 3] = rightQuadPos[v * 3];
        positions[rv * 3 + 1] = rightQuadPos[v * 3 + 1];
        positions[rv * 3 + 2] = rightQuadPos[v * 3 + 2];
        uvs[rv * 2] = wingUv[v * 2];
        uvs[rv * 2 + 1] = wingUv[v * 2 + 1];
        wingSides[rv] = 1.0;

        orbitParams[rv * 4] = radius;
        orbitParams[rv * 4 + 1] = baseY;
        orbitParams[rv * 4 + 2] = angSpeed;
        orbitParams[rv * 4 + 3] = phase;
        flyParams[rv * 4] = bobAmp;
        flyParams[rv * 4 + 1] = flapSpeed;
        flyParams[rv * 4 + 2] = scale;
        flyParams[rv * 4 + 3] = radialWobble;

        const lv = vBase + 6 + v;
        positions[lv * 3] = leftQuadPos[v * 3];
        positions[lv * 3 + 1] = leftQuadPos[v * 3 + 1];
        positions[lv * 3 + 2] = leftQuadPos[v * 3 + 2];
        uvs[lv * 2] = leftUv[v * 2];
        uvs[lv * 2 + 1] = leftUv[v * 2 + 1];
        wingSides[lv] = -1.0;

        orbitParams[lv * 4] = radius;
        orbitParams[lv * 4 + 1] = baseY;
        orbitParams[lv * 4 + 2] = angSpeed;
        orbitParams[lv * 4 + 3] = phase;
        flyParams[lv * 4] = bobAmp;
        flyParams[lv * 4 + 1] = flapSpeed;
        flyParams[lv * 4 + 2] = scale;
        flyParams[lv * 4 + 3] = radialWobble;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('aWingSide', new THREE.BufferAttribute(wingSides, 1));
    geometry.setAttribute('aOrbitParams', new THREE.BufferAttribute(orbitParams, 4));
    geometry.setAttribute('aFlyParams', new THREE.BufferAttribute(flyParams, 4));

    this.whiteButterflyUniforms = {
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uOpacity: { value: 0 },
    };

    this.whiteButterflyMat = new THREE.ShaderMaterial({
      vertexShader: BUTTERFLY_VERTEX,
      fragmentShader: BUTTERFLY_FRAGMENT,
      uniforms: this.whiteButterflyUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.whiteButterflies = new THREE.Mesh(geometry, this.whiteButterflyMat);
    this.whiteButterflies.frustumCulled = false;
    this.treeGroup.add(this.whiteButterflies);
  }

  _prepareButterflyTexture(img) {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    const work = document.createElement('canvas');
    work.width = srcW;
    work.height = srcH;
    const wCtx = work.getContext('2d', { willReadFrequently: true });
    wCtx.drawImage(img, 0, 0, srcW, srcH);

    const imgData = wCtx.getImageData(0, 0, srcW, srcH);
    const data = imgData.data;

    if (data[3] < 15) return work;

    const isWhiteBg = data[0] > 232 && data[1] > 232 && data[2] > 232;
    const isBlackBg = data[0] < 30 && data[1] < 30 && data[2] < 30;

    if (isWhiteBg || isBlackBg) {
      const visited = new Uint8Array(srcW * srcH);
      const stack = [0, srcW - 1, (srcH - 1) * srcW, srcW * srcH - 1];

      while (stack.length > 0) {
        const p = stack.pop();
        if (visited[p]) continue;
        visited[p] = 1;
        const off = p * 4;
        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];

        const match = isWhiteBg
          ? r > 232 && g > 232 && b > 232
          : r < 30 && g < 30 && b < 30;

        if (match) {
          data[off + 3] = 0;
          const x = p % srcW;
          const y = (p - x) / srcW;
          if (x > 0 && !visited[p - 1]) stack.push(p - 1);
          if (x < srcW - 1 && !visited[p + 1]) stack.push(p + 1);
          if (y > 0 && !visited[p - srcW]) stack.push(p - srcW);
          if (y < srcH - 1 && !visited[p + srcW]) stack.push(p + srcW);
        } else if (isWhiteBg) {
          const minC = Math.min(r, g, b);
          if (minC > 195) {
            const fade = Math.max(0, (236 - minC) / 41);
            data[off + 3] = Math.round(data[off + 3] * fade);
            data[off] = Math.min(255, Math.round(r * 0.92 + 255 * 0.08));
            data[off + 1] = Math.round(g * 0.72 + 130 * 0.28);
            data[off + 2] = Math.round(b * 0.85 + 215 * 0.15);
          }
        } else {
          const maxC = Math.max(r, g, b);
          if (maxC < 64) {
            data[off + 3] = Math.round(data[off + 3] * Math.max(0, (maxC - 16) / 48));
          }
        }
      }

      if (isBlackBg) {
        const cutX = Math.floor(srcW * 0.82);
        const cutY = Math.floor(srcH * 0.82);
        for (let y = cutY; y < srcH; y++) {
          for (let x = cutX; x < srcW; x++) {
            data[(y * srcW + x) * 4 + 3] = 0;
          }
        }
      }
      wCtx.putImageData(imgData, 0, 0);
    }

    const outSize = CONFIG.perf.tier === 'ultra_low' || CONFIG.perf.tier === 'low' ? 256 : 384;
    const out = document.createElement('canvas');
    out.width = outSize;
    out.height = outSize;
    const oCtx = out.getContext('2d');
    oCtx.drawImage(work, 0, 0, outSize, outSize);
    return out;
  }

  _initPinkButterflySwarm() {
    const count = CONFIG.particleCounts.butterfliesSwarm;
    const dotsPerButterfly = CONFIG.perf.tier === 'ultra_low' ? 8 : CONFIG.perf.tier === 'low' ? 12 : 18;
    const vertsPerButterfly = 12;
    const totalBVerts = count * vertsPerButterfly;
    const totalDots = count * dotsPerButterfly;

    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * this.camera.position.z;
    const halfW = halfH * this.camera.aspect;

    const bPos = new Float32Array(totalBVerts * 3);
    const bUv = new Float32Array(totalBVerts * 2);
    const bSpawn = new Float32Array(totalBVerts * 3);
    const bRoam = new Float32Array(totalBVerts * 3);
    const bParams = new Float32Array(totalBVerts * 4);
    const bFreq = new Float32Array(totalBVerts * 4);

    const dPos = new Float32Array(totalDots * 3);
    const dSpawn = new Float32Array(totalDots * 3);
    const dRoam = new Float32Array(totalDots * 3);
    const dParams = new Float32Array(totalDots * 4);
    const dFreq = new Float32Array(totalDots * 4);
    const dJitter = new Float32Array(totalDots * 3);
    const dTarget = new Float32Array(totalDots * 3);
    const dProps = new Float32Array(totalDots * 4);

    const rightPos = [
      0, -0.5, 0,   0.5, -0.5, 0,   0.5, 0.5, 0,
      0, -0.5, 0,   0.5, 0.5, 0,    0, 0.5, 0,
    ];
    const rightUv = [
      0.5, 0,   1.0, 0,   1.0, 1,
      0.5, 0,   1.0, 1,   0.5, 1,
    ];
    const leftPos = [
      0, -0.5, 0,   -0.5, 0.5, 0,   -0.5, -0.5, 0,
      0, -0.5, 0,   0, 0.5, 0,      -0.5, 0.5, 0,
    ];
    const leftUv = [
      0.5, 0,   0.0, 1,   0.0, 0,
      0.5, 0,   0.5, 1,   0.0, 1,
    ];

    const cols = Math.ceil(Math.sqrt(count * this.camera.aspect));
    const rows = Math.ceil(count / cols);
    const cellOrder = Array.from({ length: count }, (_, idx) => idx);
    for (let i = cellOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = cellOrder[i];
      cellOrder[i] = cellOrder[j];
      cellOrder[j] = tmp;
    }

    const heroIndices = new Set([0, 2, Math.floor(count * 0.25), Math.floor(count * 0.52), Math.floor(count * 0.76)]);

    for (let b = 0; b < count; b++) {
      const isHero = heroIndices.has(b);
      const seq = b / Math.max(1, count - 1);

      const th = Math.random() * Math.PI * 2;
      const tubeR = isHero ? 0.35 + Math.random() * 0.45 : 0.4 + Math.random() * 1.45;
      const sx = Math.cos(th) * tubeR;
      const sy = (Math.random() - 0.5) * 2.4;
      const sz = Math.sin(th) * tubeR;

      const cellIdx = cellOrder[b];
      const col = cellIdx % cols;
      const row = Math.floor(cellIdx / cols);
      const uCell = (col + 0.15 + Math.random() * 0.7) / cols;
      const vCell = (row + 0.15 + Math.random() * 0.7) / rows;
      const rx = (uCell * 2.0 - 1.0) * halfW * (isHero ? 0.62 : 0.88);
      const ry = (vCell * 2.0 - 1.0) * halfH * (isHero ? 0.58 : 0.82);
      const rz = isHero ? 4.2 + Math.random() * 2.6 : -1.2 + Math.random() * 4.2;

      const scale = isHero ? 1.75 + Math.random() * 0.70 : Math.random() < 0.52 ? 0.72 + Math.random() * 0.46 : 0.34 + Math.random() * 0.24;
      const delay = Math.max(0, seq * 2.15 + (Math.random() - 0.5) * 0.14);
      const flapSpeed = isHero ? 7.2 + Math.random() * 2.4 : 9.2 + Math.random() * 5.2;
      const phase = Math.random() * Math.PI * 2;
      const freqX = 0.50 + Math.random() * 0.55;
      const freqY = 0.55 + Math.random() * 0.60;
      const freqZ = 0.42 + Math.random() * 0.50;
      const lifeOffset = (Math.random() - 0.5) * 1.4;

      const vBase = b * vertsPerButterfly;
      for (let v = 0; v < 6; v++) {
        const rv = vBase + v;
        bPos[rv * 3] = rightPos[v * 3];
        bPos[rv * 3 + 1] = rightPos[v * 3 + 1];
        bPos[rv * 3 + 2] = rightPos[v * 3 + 2];
        bUv[rv * 2] = rightUv[v * 2];
        bUv[rv * 2 + 1] = rightUv[v * 2 + 1];

        bSpawn[rv * 3] = sx; bSpawn[rv * 3 + 1] = sy; bSpawn[rv * 3 + 2] = sz;
        bRoam[rv * 3] = rx; bRoam[rv * 3 + 1] = ry; bRoam[rv * 3 + 2] = rz;
        bParams[rv * 4] = delay; bParams[rv * 4 + 1] = flapSpeed; bParams[rv * 4 + 2] = scale; bParams[rv * 4 + 3] = phase;
        bFreq[rv * 4] = freqX; bFreq[rv * 4 + 1] = freqY; bFreq[rv * 4 + 2] = freqZ; bFreq[rv * 4 + 3] = lifeOffset;

        const lv = vBase + 6 + v;
        bPos[lv * 3] = leftPos[v * 3];
        bPos[lv * 3 + 1] = leftPos[v * 3 + 1];
        bPos[lv * 3 + 2] = leftPos[v * 3 + 2];
        bUv[lv * 2] = leftUv[v * 2];
        bUv[lv * 2 + 1] = leftUv[v * 2 + 1];

        bSpawn[lv * 3] = sx; bSpawn[lv * 3 + 1] = sy; bSpawn[lv * 3 + 2] = sz;
        bRoam[lv * 3] = rx; bRoam[lv * 3 + 1] = ry; bRoam[lv * 3 + 2] = rz;
        bParams[lv * 4] = delay; bParams[lv * 4 + 1] = flapSpeed; bParams[lv * 4 + 2] = scale; bParams[lv * 4 + 3] = phase;
        bFreq[lv * 4] = freqX; bFreq[lv * 4 + 1] = freqY; bFreq[lv * 4 + 2] = freqZ; bFreq[lv * 4 + 3] = lifeOffset;
      }

      const dBase = b * dotsPerButterfly;
      for (let d = 0; d < dotsPerButterfly; d++) {
        const di = dBase + d;
        const di3 = di * 3;
        const di4 = di * 4;

        dSpawn[di3] = sx; dSpawn[di3 + 1] = sy; dSpawn[di3 + 2] = sz;
        dRoam[di3] = rx; dRoam[di3 + 1] = ry; dRoam[di3 + 2] = rz;
        dParams[di4] = delay; dParams[di4 + 1] = flapSpeed; dParams[di4 + 2] = scale; dParams[di4 + 3] = phase;
        dFreq[di4] = freqX; dFreq[di4 + 1] = freqY; dFreq[di4 + 2] = freqZ; dFreq[di4 + 3] = lifeOffset;

        const jitterAmp = isHero ? 1.15 : 0.65;
        dJitter[di3] = (Math.random() - 0.5) * jitterAmp;
        dJitter[di3 + 1] = (Math.random() - 0.5) * jitterAmp;
        dJitter[di3 + 2] = (Math.random() - 0.5) * 0.7;

        const th2 = Math.random() * Math.PI * 2;
        const h2 = Math.random();
        const r2 = (1.0 - h2 * 0.78) * 2.2 * Math.sqrt(Math.random());
        dTarget[di3] = Math.cos(th2) * r2;
        dTarget[di3 + 1] = -2.6 + h2 * 7.0;
        dTarget[di3 + 2] = -1.4 + Math.random() * 2.8;

        dProps[di4] = Math.random() * 0.35;
        dProps[di4 + 1] = isHero ? 3.8 + Math.random() * 3.4 : 2.8 + Math.random() * 3.0;
        dProps[di4 + 2] = Math.random() < 0.5 ? -1.0 : 1.0;
        dProps[di4 + 3] = Math.random();
      }
    }

    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bGeo.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
    bGeo.setAttribute('aSpawnOffset', new THREE.BufferAttribute(bSpawn, 3));
    bGeo.setAttribute('aRoamCenter', new THREE.BufferAttribute(bRoam, 3));
    bGeo.setAttribute('aParams', new THREE.BufferAttribute(bParams, 4));
    bGeo.setAttribute('aRoamFreq', new THREE.BufferAttribute(bFreq, 4));

    const sharedOrigin = new THREE.Vector3(0, 0, 0);
    const sharedTreeNow = new THREE.Vector3(0, 0, 0);
    const roamDur = CONFIG.timings.swarmRoamDuration;

    this.pinkSwarmState = {
      active: false,
      fadingOut: false,
      swarmTime: 0,
      roamDuration: roamDur,
      opacity: 0,
    };

    this.pinkSwarmButterfliesUniforms = {
      uMap: { value: null },
      uTime: { value: 0 },
      uSwarmTime: { value: 0 },
      uRoamDuration: { value: roamDur },
      uOrigin: { value: sharedOrigin },
      uOpacity: { value: 0 },
    };

    const bMat = new THREE.ShaderMaterial({
      vertexShader: SWARM_BUTTERFLY_VERTEX,
      fragmentShader: SWARM_BUTTERFLY_FRAGMENT,
      uniforms: this.pinkSwarmButterfliesUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.pinkSwarmButterflies = new THREE.Mesh(bGeo, bMat);
    this.pinkSwarmButterflies.frustumCulled = false;
    this.pinkSwarmButterflies.visible = false;
    this.pinkSwarmButterflies.renderOrder = 28;
    this.scene.add(this.pinkSwarmButterflies);

    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    dGeo.setAttribute('aSpawnOffset', new THREE.BufferAttribute(dSpawn, 3));
    dGeo.setAttribute('aRoamCenter', new THREE.BufferAttribute(dRoam, 3));
    dGeo.setAttribute('aParams', new THREE.BufferAttribute(dParams, 4));
    dGeo.setAttribute('aRoamFreq', new THREE.BufferAttribute(dFreq, 4));
    dGeo.setAttribute('aBurstJitter', new THREE.BufferAttribute(dJitter, 3));
    dGeo.setAttribute('aReturnTarget', new THREE.BufferAttribute(dTarget, 3));
    dGeo.setAttribute('aDotProps', new THREE.BufferAttribute(dProps, 4));

    this.pinkSwarmDotsUniforms = {
      uTime: { value: 0 },
      uSwarmTime: { value: 0 },
      uRoamDuration: { value: roamDur },
      uOrigin: { value: sharedOrigin },
      uTreeNow: { value: sharedTreeNow },
      uPixelRatio: { value: this.renderer.getPixelRatio() },
      uOpacity: { value: 0 },
    };

    const dMat = new THREE.ShaderMaterial({
      vertexShader: SWARM_DOT_VERTEX,
      fragmentShader: SWARM_DOT_FRAGMENT,
      uniforms: this.pinkSwarmDotsUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.pinkSwarmReturnDots = new THREE.Points(dGeo, dMat);
    this.pinkSwarmReturnDots.frustumCulled = false;
    this.pinkSwarmReturnDots.visible = false;
    this.pinkSwarmReturnDots.renderOrder = 29;
    this.scene.add(this.pinkSwarmReturnDots);

    const bImg = new Image();
    bImg.crossOrigin = 'anonymous';
    bImg.onload = () => {
      const prepared = this._prepareButterflyTexture(bImg);
      const tex = new THREE.CanvasTexture(prepared);
      tex.needsUpdate = true;
      this.pinkSwarmButterfliesUniforms.uMap.value = tex;
      if (this.pinkSwarmState.active) {
        this.pinkSwarmButterflies.visible = true;
      }
    };
    bImg.src = CONFIG.assets.butterfly;
  }

  triggerPinkButterflySwarm() {
    this.pinkSwarmButterfliesUniforms.uOrigin.value.copy(this.treeGroup.position);
    this.pinkSwarmDotsUniforms.uTreeNow.value.copy(this.treeGroup.position);
    this.pinkSwarmState.active = true;
    this.pinkSwarmState.fadingOut = false;
    this.pinkSwarmState.swarmTime = 0;
    this.pinkSwarmState.opacity = 1.0;

    this.pinkSwarmButterfliesUniforms.uSwarmTime.value = 0;
    this.pinkSwarmDotsUniforms.uSwarmTime.value = 0;
    this.pinkSwarmButterfliesUniforms.uOpacity.value = 1.0;
    this.pinkSwarmDotsUniforms.uOpacity.value = 1.0;

    this.pinkSwarmButterflies.visible = Boolean(this.pinkSwarmButterfliesUniforms.uMap.value);
    this.pinkSwarmReturnDots.visible = true;
  }

  fadeOutPinkButterflySwarm() {
    if (!this.pinkSwarmState.active) return;
    this.pinkSwarmState.fadingOut = true;
  }

  _updatePinkButterflySwarm(delta) {
    if (!this.pinkSwarmState.active) return;

    this.pinkSwarmState.swarmTime += delta;
    const st = this.pinkSwarmState.swarmTime;

    if (this.pinkSwarmState.fadingOut) {
      this.pinkSwarmState.opacity = Math.max(0, this.pinkSwarmState.opacity - delta * 2.6);
    }

    this.pinkSwarmButterfliesUniforms.uTime.value = this.elapsedTime;
    this.pinkSwarmButterfliesUniforms.uSwarmTime.value = st;
    this.pinkSwarmButterfliesUniforms.uOpacity.value = this.pinkSwarmState.opacity;

    this.pinkSwarmDotsUniforms.uTime.value = this.elapsedTime;
    this.pinkSwarmDotsUniforms.uSwarmTime.value = st;
    this.pinkSwarmDotsUniforms.uOpacity.value = this.pinkSwarmState.opacity;
    this.pinkSwarmDotsUniforms.uTreeNow.value.copy(this.treeGroup.position);

    if (st >= this.pinkSwarmState.roamDuration + 6.0 || this.pinkSwarmState.opacity <= 0.005) {
      this.pinkSwarmState.active = false;
      this.pinkSwarmState.fadingOut = false;
      this.pinkSwarmButterflies.visible = false;
      this.pinkSwarmReturnDots.visible = false;
    }
  }

  _spawnCometTrail(pos, count = 5) {
    const td = this.cometTrailData;
    const actualCount = CONFIG.perf.tier === 'ultra_low' ? Math.max(2, Math.floor(count * 0.5)) : count;
    for (let i = 0; i < actualCount; i++) {
      const idx = td.cursor;
      td.cursor = (td.cursor + 1) % td.max;
      const i3 = idx * 3;

      td.positions[i3] = pos.x + (Math.random() - 0.5) * 0.22;
      td.positions[i3 + 1] = pos.y + (Math.random() - 0.5) * 0.22;
      td.positions[i3 + 2] = pos.z + (Math.random() - 0.5) * 0.22;

      td.velocities[i3] = (Math.random() - 0.5) * 0.65;
      td.velocities[i3 + 1] = (Math.random() - 0.35) * 0.65;
      td.velocities[i3 + 2] = (Math.random() - 0.5) * 0.65;

      td.ages[idx] = 0.0;
      td.sizes[idx] = 2.8 + Math.random() * 5.2;
      td.seeds[idx] = Math.random();
    }
  }

  _updateCometTrail(delta, spawning) {
    const td = this.cometTrailData;
    let alive = spawning;

    for (let i = 0; i < td.max; i++) {
      if (td.ages[i] >= 1.0) continue;
      td.ages[i] = Math.min(1.0, td.ages[i] + delta * 1.15);
      if (td.ages[i] < 1.0) {
        alive = true;
        const i3 = i * 3;
        td.positions[i3] += td.velocities[i3] * delta;
        td.positions[i3 + 1] += td.velocities[i3 + 1] * delta;
        td.positions[i3 + 2] += td.velocities[i3 + 2] * delta;
      }
    }

    if (alive) {
      this.cometTrail.geometry.attributes.position.needsUpdate = true;
      this.cometTrail.geometry.attributes.aAge.needsUpdate = true;
      this.cometTrail.geometry.attributes.aSize.needsUpdate = true;
      this.cometTrail.geometry.attributes.aSeed.needsUpdate = true;
    } else if (this.cometTrail.visible) {
      this.cometTrail.visible = false;
    }
  }

  startTreeSequence(onComplete = null) {
    if (this.treeSeq.active || this.treeSeq.done) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    this.treeGroup.visible = true;
    this.cometHead.visible = true;
    this.cometTrail.visible = true;
    this.treeSeq.active = true;
    this.treeSeq.elapsed = 0;
    this.treeSeq.onComplete = onComplete;
  }

  setTreeTransformTarget(x = 0, y = 0, z = 0) {
    this.treeTransform.targetPos.set(x, y, z);
  }

  setTreeOpacityTarget(opacity = 1.0) {
    this.treeTransform.targetOpacity = opacity;
  }

  getTreeAnchorWorldPos(out = new THREE.Vector3()) {
    return out.copy(this.treeGroup.position).add(this._tmpVecB.set(0, 0.35, 0));
  }

  _updateTreeSequence(delta) {
    if (!this.treeGroup.visible) return;

    const lerpFactor = 1.0 - Math.exp(-delta * 3.8);
    this.treeGroup.position.lerp(this.treeTransform.targetPos, lerpFactor);
    this.treeTransform.currentOpacity +=
      (this.treeTransform.targetOpacity - this.treeTransform.currentOpacity) * lerpFactor;
    const gOp = this.treeTransform.currentOpacity;

    this.treeTransform.rotationY += delta * 0.14;
    this.treePoints.rotation.y = this.treeTransform.rotationY;

    this.apexStar.quaternion.copy(this.camera.quaternion);
    this.cometHead.quaternion.copy(this.camera.quaternion);

    let cometActive = false;

    if (this.treeSeq.active) {
      this.treeSeq.elapsed += delta;
      const t = Math.min(1.0, this.treeSeq.elapsed / this.treeSeq.totalDuration);

      if (t < 0.22) {
        cometActive = true;
        const p = t / 0.22;
        const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        this.cometSwoopCurve.getPoint(eased, this._tmpVecA);
        this.cometHead.position.copy(this._tmpVecA);
        this.cometHeadUniforms.uOpacity.value = Math.min(1.0, p * 4.5);
        this._spawnCometTrail(this._tmpVecA, 5);
      } else if (t < 0.36) {
        cometActive = true;
        const p = (t - 0.22) / 0.14;
        this.treeSeq.moundProgress = p;
        if (p < 0.72) {
          const mp = p / 0.72;
          const angle = mp * Math.PI * 4.5;
          const radius = Math.sin(mp * Math.PI) * 3.55;
          this._tmpVecA.set(Math.cos(angle) * radius, -4.48 + mp * 0.14, Math.sin(angle) * radius * 0.88);
        } else {
          const tp = (p - 0.72) / 0.28;
          this._tmpVecA.set(Math.cos(tp * Math.PI * 2) * 0.16 * (1 - tp), -4.35 + tp * 1.60, Math.sin(tp * Math.PI * 2) * 0.16 * (1 - tp));
        }
        this.cometHead.position.copy(this._tmpVecA);
        this.cometHeadUniforms.uOpacity.value = 1.0;
        this._spawnCometTrail(this._tmpVecA, 6);
      } else if (t < 0.92) {
        cometActive = true;
        this.treeSeq.moundProgress = 1.0;
        const p = (t - 0.36) / 0.56;
        this.treeSeq.treeProgress = p;

        const turns = 5.5;
        const angle = p * Math.PI * 2 * turns;
        const radius = Math.max(0.06, (1.0 - p) * 3.22);
        const y = -2.88 + p * 7.78;
        this._tmpVecA.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        this.cometHead.position.copy(this._tmpVecA);
        this.cometHeadUniforms.uOpacity.value = p > 0.9 ? (1.0 - p) * 10.0 : 1.0;
        this._spawnCometTrail(this._tmpVecA, 6);
      } else {
        this.treeSeq.moundProgress = 1.0;
        this.treeSeq.treeProgress = 1.0;
        this.cometHeadUniforms.uOpacity.value = 0.0;
        this.cometHead.visible = false;
      }

      if (t >= 0.88) {
        const sp = Math.min(1.0, (t - 0.88) / 0.12);
        this.treeSeq.starReveal = sp;
      }

      if (t >= 0.78) {
        const sm = Math.min(1.0, (t - 0.78) / 0.18);
        this.treeSeq.snowmanReveal = sm;
      }

      if (t >= 0.72) {
        const bf = Math.min(1.0, (t - 0.72) / 0.24);
        this.treeSeq.butterflyReveal = bf;
      }

      if (t >= 1.0) {
        this.treeSeq.active = false;
        this.treeSeq.done = true;
        this.treeSeq.moundProgress = 1.0;
        this.treeSeq.treeProgress = 1.0;
        this.treeSeq.starReveal = 1.0;
        this.treeSeq.snowmanReveal = 1.0;
        this.treeSeq.butterflyReveal = 1.0;
        this.cometHead.visible = false;
        if (typeof this.treeSeq.onComplete === 'function') {
          const cb = this.treeSeq.onComplete;
          this.treeSeq.onComplete = null;
          cb();
        }
      }
    }

    this._updateCometTrail(delta, cometActive);

    this.cometHeadUniforms.uTime.value = this.elapsedTime;
    this.treeMaterial.uniforms.uTime.value = this.elapsedTime;
    this.treeMaterial.uniforms.uMoundProgress.value = this.treeSeq.moundProgress;
    this.treeMaterial.uniforms.uTreeProgress.value = this.treeSeq.treeProgress;
    this.treeMaterial.uniforms.uGlobalOpacity.value = gOp;

    const sr = this.treeSeq.starReveal;
    const starScale = sr < 1.0 ? sr * (1.0 + Math.sin(sr * Math.PI) * 0.35) : 1.0;
    this.apexStar.scale.setScalar(Math.max(0.001, starScale));
    this.apexStarUniforms.uTime.value = this.elapsedTime;
    this.apexStarUniforms.uReveal.value = sr;
    this.apexStarUniforms.uOpacity.value = gOp;

    const smr = this.treeSeq.snowmanReveal;
    if (smr > 0.001 && this.snowmanUniforms.uMap.value) {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const pop = 1 + c3 * Math.pow(smr - 1, 3) + c1 * Math.pow(smr - 1, 2);
      const mobileScale = this.width < 560 ? 0.82 : 1.0;
      this.snowmanMesh.scale.setScalar(Math.max(0.001, pop * mobileScale));

      const bob = Math.sin(this.elapsedTime * 2.15) * 0.085;
      const sway = Math.sin(this.elapsedTime * 1.45) * 0.042;
      this.snowmanMesh.position.set(
        this.snowmanBasePos.x * (this.width < 560 ? 0.78 : 1.0),
        this.snowmanBasePos.y + bob,
        this.snowmanBasePos.z
      );
      this.snowmanMesh.rotation.z = sway;
      this.snowmanUniforms.uOpacity.value = Math.min(1.0, smr * 1.4) * gOp;
    }

    const bfr = this.treeSeq.butterflyReveal;
    this.whiteButterflyUniforms.uTime.value = this.elapsedTime;
    this.whiteButterflyUniforms.uReveal.value = bfr;
    this.whiteButterflyUniforms.uOpacity.value = bfr * 0.92 * gOp;
  }

  _applyAdaptiveDowngrade() {
    this.perfWatch.downgradeStage += 1;
    if (this.perfWatch.downgradeStage === 1) {
      this.runtimePixelRatioCap = Math.min(this.runtimePixelRatioCap, 1.0);
    } else if (this.perfWatch.downgradeStage >= 2) {
      this.runtimePixelRatioCap = 0.85;
      if (this.snowflakeWallMesh) {
        this.snowflakeWallMesh.visible = false;
      }
    }
    this._onResize(false);
  }

  _animate() {
    this.rafId = requestAnimationFrame(this._animate);
    if (document.hidden) return;

    const rawDelta = this.clock.getDelta();
    const delta = Math.min(rawDelta, CONFIG.perf.maxDelta);
    this.elapsedTime += delta;

    if (rawDelta > 0.042) {
      this.perfWatch.slowFrames += 1;
      this.perfWatch.fastFrames = 0;
      if (this.perfWatch.slowFrames > 32 && this.perfWatch.downgradeStage < 2) {
        this.perfWatch.slowFrames = 0;
        this._applyAdaptiveDowngrade();
      }
    } else if (rawDelta < 0.02) {
      this.perfWatch.fastFrames += 1;
      this.perfWatch.slowFrames = Math.max(0, this.perfWatch.slowFrames - 1);
    } else {
      this.perfWatch.slowFrames = Math.max(0, this.perfWatch.slowFrames - 1);
    }

    this.starMaterial.uniforms.uTime.value = this.elapsedTime;
    this.snowMaterial.uniforms.uTime.value = this.elapsedTime;
    this.heroUniforms.uTime.value = this.elapsedTime;

    this._updateHeroFlare(delta);
    this._updateTreeSequence(delta);
    this._updatePinkButterflySwarm(delta);

    for (const fn of this.updatables) {
      fn(delta, this.elapsedTime);
    }

    this.renderer.render(this.scene, this.camera);
  }

  _onResize(shouldRefreshPerf = true) {
    if (shouldRefreshPerf) {
      refreshPerfConfig();
    }

    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    if (CONFIG.perf.isMobile) {
      this.runtimePixelRatioCap = Math.min(this.runtimePixelRatioCap, CONFIG.perf.maxPixelRatio, 1.0);
    } else if (this.perfWatch.downgradeStage === 0) {
      this.runtimePixelRatioCap = CONFIG.perf.maxPixelRatio;
    }

    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      CONFIG.perf.maxPixelRatio,
      this.runtimePixelRatioCap
    );
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.width, this.height, false);

    this.starMaterial.uniforms.uPixelRatio.value = pixelRatio;
    this.snowMaterial.uniforms.uPixelRatio.value = pixelRatio;
    this.cometTrailMat.uniforms.uPixelRatio.value = pixelRatio;
    this.treeMaterial.uniforms.uPixelRatio.value = pixelRatio;
    this.pinkSwarmDotsUniforms.uPixelRatio.value = pixelRatio;
    this.heroUniforms.uResolution.value.set(this.width, this.height);

    this._syncDevToolsClass();
    this._syncDrawRanges();
    this._updateSnowflakeLayout();
  }
}
