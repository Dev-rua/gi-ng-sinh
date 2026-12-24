import { CONFIG } from './config.js';

// ============================================================================
// Phase 4: MediaPipe Hands Controller (Tier-Aware maxNumHands & Throttle)
// Gestures: OK Sign (👌), Peace Sign (✌️), Open Palm (✋), Two-Hand Heart (🫶)
// ============================================================================

const MEDIAPIPE_HANDS_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240';

function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    if (window.Hands) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

export class GestureController {
  constructor(app) {
    this.app = app;
    this.video = app.dom.webcamVideo;
    this.hands = null;
    this.running = false;
    this.processing = false;
    this.rafId = null;

    const isLowTier = CONFIG.perf.tier === 'ultra_low' || CONFIG.perf.tier === 'low';
    this.baseFrameIntervalMs = CONFIG.perf.handInferMs || (isLowTier ? 140 : 55);
    this.maxFrameIntervalMs = isLowTier ? 240 : 160;
    this.minFrameIntervalMs = this.baseFrameIntervalMs;
    this.maxHands = CONFIG.perf.maxHands || (CONFIG.perf.isMobile ? 1 : 2);
    this.lastSendMs = 0;
    this.appliedMaxHands = this.maxHands;

    this.okHoldStart = 0;
    this.okCooldownUntil = 0;
    this.peaceHoldStart = 0;
    this.peaceCooldownUntil = 0;
    this.heartHoldStart = 0;
    this.noHandSince = 0;
    this.heartEnteredByGesture = false;

    this.snowTrack = { active: false, x: 0, y: 0, rawX: 0.5, rawY: 0.5, lastSeenMs: 0 };
    this.heartTrack = { active: false, x: 0, y: 0, rawX: 0.5, rawY: 0.5, lastSeenMs: 0 };

    this._loop = this._loop.bind(this);
    this._onResults = this._onResults.bind(this);
  }

  async start() {
    if (this.running) return;
    this.app.setWebcamStatus(CONFIG.hud.webcamStatus.loading);

    try {
      await loadScriptOnce(`${MEDIAPIPE_HANDS_CDN}/hands.js`);
      if (typeof window.Hands !== 'function') {
        throw new Error('MediaPipe Hands failed to initialize');
      }

      this.hands = new window.Hands({
        locateFile: (file) => `${MEDIAPIPE_HANDS_CDN}/${file}`,
      });

      this.maxHands = CONFIG.perf.maxHands || (CONFIG.perf.isMobile ? 1 : 2);
      this.appliedMaxHands = this.maxHands;

      this.hands.setOptions({
        maxNumHands: this.maxHands,
        modelComplexity: 0,
        minDetectionConfidence: 0.62,
        minTrackingConfidence: 0.55,
      });

      this.hands.onResults(this._onResults);
      this.running = true;
      this._updateStatusForCurrentPhase();
      this._loop(performance.now());
    } catch {
      this.app.setWebcamStatus(CONFIG.hud.webcamStatus.denied);
      this.app.setFallbackVisible(true);
    }
  }

  stop() {
    this.running = false;
    this._resetSnowTrack(true);
    this._resetHeartTrack(true);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _resetSnowTrack(notifyScene = false) {
    this.snowTrack.active = false;
    this.snowTrack.x = 0;
    this.snowTrack.y = 0;
    this.snowTrack.lastSeenMs = 0;
    if (notifyScene && this.app.sceneManager) {
      this.app.sceneManager.clearSnowflakeHandTarget();
    }
  }

  _resetHeartTrack(notifyHeart = false) {
    this.heartTrack.active = false;
    this.heartTrack.x = 0;
    this.heartTrack.y = 0;
    this.heartTrack.lastSeenMs = 0;
    if (notifyHeart && this.app.heartController) {
      this.app.heartController.clearHandTilt();
    }
  }

  _smoothAxis(cur, target, maxStep = 0.16, deadzone = 0.015) {
    const clampedTarget = clamp(target, -1, 1);
    const diff = clampedTarget - cur;
    if (Math.abs(diff) < deadzone) return cur;
    const bounded = clamp(diff, -maxStep, maxStep);
    const speedRatio = Math.min(1, Math.abs(bounded) / maxStep);
    const alpha = 0.22 + speedRatio * 0.26;
    return clamp(cur + bounded * alpha, -1, 1);
  }

  _pickTrackedHand(candidates, track) {
    if (!candidates.length) return null;
    if (!track.active || candidates.length === 1) return candidates[0];
    let best = candidates[0];
    let bestDist = Infinity;
    for (const lm of candidates) {
      const mx = 1.0 - lm[9].x;
      const my = lm[9].y;
      const d = Math.hypot(mx - track.rawX, my - track.rawY);
      if (d < bestDist) {
        bestDist = d;
        best = lm;
      }
    }
    return best;
  }

  _updateStatusForCurrentPhase() {
    const phase = this.app.state.phase;
    if (phase === 'HEART_3D') {
      this.app.setWebcamStatus(CONFIG.hud.webcamStatus.rotateHeart);
    } else if (phase === 'CARD_SHOWN') {
      this.app.setWebcamStatus(CONFIG.hud.webcamStatus.readyHeart);
    } else if (phase === 'TREE_READY') {
      this.app.setWebcamStatus(CONFIG.hud.webcamStatus.readyOk2);
    } else if (phase === 'TREE_BUILDING') {
      this.app.setWebcamStatus(CONFIG.hud.webcamStatus.building);
    } else {
      this.app.setWebcamStatus(CONFIG.hud.webcamStatus.readyStart);
    }
  }

  _syncTierOptions(now) {
    const phase = this.app.state.phase;
    const isLowTier = CONFIG.perf.tier === 'ultra_low' || CONFIG.perf.tier === 'low';
    this.baseFrameIntervalMs = CONFIG.perf.handInferMs || (isLowTier ? 140 : 55);
    this.maxFrameIntervalMs = isLowTier ? 240 : 160;

    const needsTwoHandsForHeart = phase === 'CARD_SHOWN' || phase === 'HEART_3D';
    this.maxHands = needsTwoHandsForHeart
      ? 2
      : (CONFIG.perf.maxHands || (CONFIG.perf.isMobile ? 1 : 2));

    if (this.hands && this.maxHands !== this.appliedMaxHands) {
      this.appliedMaxHands = this.maxHands;
      this.hands.setOptions({
        maxNumHands: this.maxHands,
        modelComplexity: 0,
        minDetectionConfidence: 0.62,
        minTrackingConfidence: 0.55,
      });
    }

    const cooldownMs = CONFIG.perf.resizeCooldownMs || 600;
    const inResizeCooldown = now - (CONFIG.perf.lastResizeMs || 0) < cooldownMs;
    return { isLowTier, inResizeCooldown };
  }

  _loop(now) {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this._loop);

    const { isLowTier, inResizeCooldown } = this._syncTierOptions(now);
    const phase = this.app.state.phase;
    const pauseDuringBuild = isLowTier && phase === 'TREE_BUILDING';

    if (
      document.hidden ||
      inResizeCooldown ||
      pauseDuringBuild ||
      this.processing ||
      now - this.lastSendMs < this.minFrameIntervalMs ||
      !this.video ||
      this.video.readyState < 2
    ) {
      return;
    }

    this.processing = true;
    this.lastSendMs = now;
    const t0 = performance.now();

    this.hands
      .send({ image: this.video })
      .catch(() => {})
      .finally(() => {
        const inferCost = performance.now() - t0;
        const adaptive = Math.min(
          this.maxFrameIntervalMs,
          Math.max(this.baseFrameIntervalMs, inferCost * 1.8)
        );
        this.minFrameIntervalMs = this.minFrameIntervalMs * 0.65 + adaptive * 0.35;
        this.processing = false;
      });
  }

  _isOkSign(lm) {
    const wrist = lm[0];
    const handScale = dist2D(wrist, lm[9]);
    if (handScale < 0.04) return false;

    const pinchDist = dist2D(lm[4], lm[8]);
    if (pinchDist > handScale * 0.44) return false;

    const midExt = dist2D(lm[12], wrist) > dist2D(lm[10], wrist) * 1.12;
    const ringExt = dist2D(lm[16], wrist) > dist2D(lm[14], wrist) * 1.1;
    const pinkyExt = dist2D(lm[20], wrist) > dist2D(lm[18], wrist) * 1.08;
    const indexNotCollapsed = dist2D(lm[8], wrist) > handScale * 0.65;

    return midExt && ringExt && pinkyExt && indexNotCollapsed;
  }

  _isOpenPalm(lm, isKeeping = false) {
    const wrist = lm[0];
    const handScale = dist2D(wrist, lm[9]);
    if (handScale < 0.04) return false;

    const notPinched = dist2D(lm[4], lm[8]) > handScale * (isKeeping ? 0.44 : 0.54);
    if (!notPinched) return false;

    const extMul = isKeeping ? 1.02 : 1.12;
    const idxExt = dist2D(lm[8], wrist) > dist2D(lm[6], wrist) * extMul;
    const midExt = dist2D(lm[12], wrist) > dist2D(lm[10], wrist) * extMul;
    const ringExt = dist2D(lm[16], wrist) > dist2D(lm[14], wrist) * extMul;
    const pinkyExt = dist2D(lm[20], wrist) > dist2D(lm[18], wrist) * (isKeeping ? 1.0 : 1.08);

    if (isKeeping) {
      const extCount = (idxExt ? 1 : 0) + (midExt ? 1 : 0) + (ringExt ? 1 : 0) + (pinkyExt ? 1 : 0);
      return extCount >= 3;
    }

    if (!idxExt || !midExt || !ringExt || !pinkyExt) return false;
    const thumbAway = dist2D(lm[4], lm[17]) > dist2D(lm[3], lm[17]) * 1.08;
    const thumbSpread = dist2D(lm[4], lm[5]) > handScale * 0.38;
    return thumbAway && thumbSpread;
  }

  _isPeaceSign(lm) {
    const wrist = lm[0];
    const handScale = dist2D(wrist, lm[9]);
    if (handScale < 0.04) return false;

    const idxExt = dist2D(lm[8], wrist) > dist2D(lm[6], wrist) * 1.15;
    const midExt = dist2D(lm[12], wrist) > dist2D(lm[10], wrist) * 1.15;
    if (!idxExt || !midExt) return false;

    const ringCurled = dist2D(lm[16], wrist) < dist2D(lm[14], wrist) * 1.06;
    const pinkyCurled = dist2D(lm[20], wrist) < dist2D(lm[18], wrist) * 1.06;
    if (!ringCurled || !pinkyCurled) return false;

    const notOkPinch = dist2D(lm[4], lm[8]) > handScale * 0.50;
    const vSpread = dist2D(lm[8], lm[12]) > handScale * 0.22;
    return notOkPinch && vSpread;
  }

  _isTwoHandHeart(allLandmarks) {
    if (allLandmarks.length < 2) return false;
    const h0 = allLandmarks[0];
    const h1 = allLandmarks[1];

    const s0 = dist2D(h0[0], h0[9]);
    const s1 = dist2D(h1[0], h1[9]);
    const avgScale = (s0 + s1) * 0.5;
    if (avgScale < 0.04) return false;

    const thumbGap = dist2D(h0[4], h1[4]);
    const indexGap = dist2D(h0[8], h1[8]);
    if (thumbGap > avgScale * 0.92 || indexGap > avgScale * 0.92) return false;

    const avgThumbY = (h0[4].y + h1[4].y) * 0.5;
    const avgIndexY = (h0[8].y + h1[8].y) * 0.5;
    return avgThumbY > avgIndexY - 0.04;
  }

  _onResults(results) {
    if (!this.running) return;
    const now = performance.now();
    const handsList = results && results.multiHandLandmarks ? results.multiHandLandmarks : [];
    const phase = this.app.state.phase;
    const debounceMs = CONFIG.timings.gestureDebounceMs;

    if (phase !== 'SNOWFLAKE_WAIT' && this.snowTrack.active) {
      this._resetSnowTrack(true);
    }
    if (phase !== 'HEART_3D' && this.heartTrack.active) {
      this._resetHeartTrack(false);
    }

    if (phase === 'INTRO' || phase === 'TREE_BUILDING') {
      this.okHoldStart = 0;
      this.peaceHoldStart = 0;
      this.heartHoldStart = 0;
      return;
    }

    if (phase === 'HEART_3D') {
      this.peaceHoldStart = 0;
      const lm = this._pickTrackedHand(handsList, this.heartTrack);
      if (lm) {
        this.noHandSince = 0;
        const mx = 1.0 - lm[9].x;
        const my = lm[9].y;

        const rawNx = clamp((mx - 0.5) / 0.38, -1, 1);
        const rawNy = clamp((my - 0.5) / 0.38, -1, 1);

        this.heartTrack.x = this._smoothAxis(this.heartTrack.x, rawNx, 0.16, 0.015);
        this.heartTrack.y = this._smoothAxis(this.heartTrack.y, rawNy, 0.16, 0.015);
        this.heartTrack.rawX = mx;
        this.heartTrack.rawY = my;
        this.heartTrack.lastSeenMs = now;
        this.heartTrack.active = true;

        if (this.app.heartController) {
          this.app.heartController.setHandTilt(this.heartTrack.x, this.heartTrack.y);
        }
      } else {
        if (this.heartTrack.active && now - this.heartTrack.lastSeenMs > 260) {
          this._resetHeartTrack(true);
        }

        if (this.heartEnteredByGesture) {
          if (this.noHandSince === 0) {
            this.noHandSince = now;
          } else if (now - this.noHandSince >= 750) {
            this.heartEnteredByGesture = false;
            this.noHandSince = 0;
            this._resetHeartTrack(true);
            window.dispatchEvent(new CustomEvent('xmas:gesture-heart-exit', { detail: { source: 'gesture' } }));
          }
        }
      }
      return;
    }

    if (phase === 'CARD_SHOWN') {
      this.okHoldStart = 0;
      const heartDetected = this._isTwoHandHeart(handsList);
      if (heartDetected) {
        this.peaceHoldStart = 0;
        if (this.heartHoldStart === 0) {
          this.heartHoldStart = now;
        } else if (now - this.heartHoldStart >= debounceMs) {
          this.heartHoldStart = 0;
          this.noHandSince = 0;
          this.heartEnteredByGesture = true;
          this._resetHeartTrack(false);
          window.dispatchEvent(new CustomEvent('xmas:gesture-heart-enter', { detail: { source: 'gesture' } }));
        }
      } else {
        this.heartHoldStart = 0;
        let peaceDetected = false;
        for (const lm of handsList) {
          if (this._isPeaceSign(lm)) {
            peaceDetected = true;
            break;
          }
        }
        if (peaceDetected && now >= this.peaceCooldownUntil) {
          if (this.peaceHoldStart === 0) {
            this.peaceHoldStart = now;
          } else if (now - this.peaceHoldStart >= 300) {
            this.peaceHoldStart = 0;
            this.peaceCooldownUntil = now + 2500;
            window.dispatchEvent(new CustomEvent('xmas:gesture-peace', { detail: { source: 'gesture' } }));
          }
        } else {
          this.peaceHoldStart = 0;
        }
      }
      return;
    }

    this.heartHoldStart = 0;
    if (phase !== 'SNOWFLAKE_WAIT' && phase !== 'TREE_READY') {
      this.peaceHoldStart = 0;
      return;
    }
    if (phase === 'TREE_READY' && now < (this.app.state.okReadyAfterMs || 0)) {
      this.okHoldStart = 0;
      this.peaceHoldStart = 0;
      return;
    }

    let okDetected = false;
    for (const lm of handsList) {
      if (this._isOkSign(lm)) {
        okDetected = true;
        break;
      }
    }

    if (okDetected && now >= this.okCooldownUntil) {
      this.peaceHoldStart = 0;
      if (phase === 'SNOWFLAKE_WAIT') {
        this._resetSnowTrack(true);
      }
      if (this.okHoldStart === 0) {
        this.okHoldStart = now;
      } else if (now - this.okHoldStart >= debounceMs) {
        this.okHoldStart = 0;
        this.okCooldownUntil = now + 1000;
        window.dispatchEvent(new CustomEvent('xmas:gesture-ok', { detail: { source: 'gesture' } }));
      }
    } else {
      this.okHoldStart = 0;

      if (phase === 'SNOWFLAKE_WAIT' && this.app.sceneManager) {
        this.peaceHoldStart = 0;
        const openCandidates = [];
        for (const lm of handsList) {
          if (this._isOpenPalm(lm, this.snowTrack.active)) {
            openCandidates.push(lm);
          }
        }
        const openLm = this._pickTrackedHand(openCandidates, this.snowTrack);
        if (openLm) {
          const mx = 1.0 - openLm[9].x;
          const my = openLm[9].y;
          const rawNx = clamp((mx - 0.5) / 0.38, -1, 1);
          const rawNy = clamp((my - 0.5) / 0.38, -1, 1);

          this.snowTrack.x = this._smoothAxis(this.snowTrack.x, rawNx, 0.15, 0.014);
          this.snowTrack.y = this._smoothAxis(this.snowTrack.y, rawNy, 0.15, 0.014);
          this.snowTrack.rawX = mx;
          this.snowTrack.rawY = my;
          this.snowTrack.lastSeenMs = now;
          this.snowTrack.active = true;

          this.app.sceneManager.setSnowflakeHandTarget(this.snowTrack.x, this.snowTrack.y);
        } else if (this.snowTrack.active && now - this.snowTrack.lastSeenMs > 320) {
          this._resetSnowTrack(true);
        }
      } else if (phase === 'TREE_READY') {
        let peaceDetected = false;
        for (const lm of handsList) {
          if (this._isPeaceSign(lm)) {
            peaceDetected = true;
            break;
          }
        }
        if (peaceDetected && now >= this.peaceCooldownUntil) {
          if (this.peaceHoldStart === 0) {
            this.peaceHoldStart = now;
          } else if (now - this.peaceHoldStart >= 300) {
            this.peaceHoldStart = 0;
            this.peaceCooldownUntil = now + 2500;
            window.dispatchEvent(new CustomEvent('xmas:gesture-peace', { detail: { source: 'gesture' } }));
          }
        } else {
          this.peaceHoldStart = 0;
        }
      }
    }
  }
}
