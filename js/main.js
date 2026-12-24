import { CONFIG } from './config.js';
import { SceneManager } from './scene.js';
import { PortraitMorphController } from './morphPortrait.js';
import { Heart3DController } from './heart3d.js';
import { GestureController } from './gestures.js';

// ============================================================================
// App State Machine & Phase 1 UI / HUD / Audio / Fallback Controller
// ============================================================================

export const APP_STATE = {
  INTRO: 'INTRO',
  SNOWFLAKE_WAIT: 'SNOWFLAKE_WAIT',
  TREE_BUILDING: 'TREE_BUILDING',
  TREE_READY: 'TREE_READY',
  CARD_SHOWN: 'CARD_SHOWN',
  HEART_3D: 'HEART_3D',
};

const state = {
  phase: APP_STATE.INTRO,
  cameraEnabled: true,
  musicEnabled: true,
  musicPlaying: false,
  musicStartedOnce: false,
  okReadyAfterMs: 0,
  helpOpen: false,
  fallbackVisible: false,
  webcamStream: null,
};

const dom = {
  canvas: document.getElementById('webgl-canvas'),
  introScreen: document.getElementById('intro-screen'),
  introTitle: document.getElementById('intro-title'),
  introNoticeText: document.getElementById('intro-notice-text'),
  labelCamera: document.getElementById('label-camera'),
  subCamera: document.getElementById('sub-camera'),
  labelMusic: document.getElementById('label-music'),
  subMusic: document.getElementById('sub-music'),
  introPrivacy: document.getElementById('intro-privacy'),
  toggleCamera: document.getElementById('toggle-camera'),
  toggleMusic: document.getElementById('toggle-music'),
  btnStart: document.getElementById('btn-start'),
  btnSkip: document.getElementById('btn-skip'),

  hud: document.getElementById('hud'),
  btnMusic: document.getElementById('btn-music'),
  musicIndicator: document.getElementById('music-indicator'),
  btnHelp: document.getElementById('btn-help'),
  webcamWrap: document.getElementById('webcam-wrap'),
  webcamBox: document.getElementById('webcam-box'),
  webcamVideo: document.getElementById('webcam-video'),
  webcamStatus: document.getElementById('webcam-status'),
  skipReminder: document.getElementById('skip-reminder'),
  skipReminderText: document.getElementById('skip-reminder-text'),
  btnDismissReminder: document.getElementById('btn-dismiss-reminder'),

  helpModal: document.getElementById('help-modal'),
  helpModalTitle: document.getElementById('help-modal-title'),
  helpList: document.getElementById('help-list'),
  btnCloseHelp: document.getElementById('btn-close-help'),

  fallbackToolbar: document.getElementById('fallback-toolbar'),
  fbOk: document.getElementById('fb-ok'),
  fbPeace: document.getElementById('fb-peace'),
  fbHeart: document.getElementById('fb-heart'),
  fbDragHint: document.getElementById('fb-drag-hint'),

  bgmAudio: document.getElementById('bgm-audio'),
};

const sceneManager = new SceneManager(dom.canvas);

export const app = {
  config: CONFIG,
  state,
  dom,
  sceneManager,
  portraitController: null,
  heartController: null,
  gestureController: null,
  setWebcamStatus,
  toggleMusic,
  setFallbackVisible,
};

const portraitController = new PortraitMorphController(app);
app.portraitController = portraitController;

const heartController = new Heart3DController(app);
app.heartController = heartController;

const gestureController = new GestureController(app);
app.gestureController = gestureController;

const preHeartTreePos = { x: 0, y: 0, z: 0 };

function hydrateTextFromConfig() {
  dom.introTitle.textContent = CONFIG.intro.title;
  dom.introNoticeText.textContent = CONFIG.intro.importantNotice.replace(/^⚠️\s*/, '');
  dom.labelCamera.textContent = CONFIG.intro.cameraLabel;
  dom.subCamera.textContent = CONFIG.intro.cameraSub;
  dom.labelMusic.textContent = CONFIG.intro.musicLabel;
  dom.subMusic.textContent = CONFIG.intro.musicSub;
  dom.introPrivacy.textContent = CONFIG.intro.privacyNote;
  dom.btnStart.textContent = CONFIG.intro.startBtn;
  dom.btnSkip.textContent = CONFIG.intro.skipBtn;
  dom.skipReminderText.textContent = CONFIG.intro.skipReminder;

  setWebcamStatus(CONFIG.hud.webcamStatus.waiting);
  dom.helpModalTitle.textContent = CONFIG.hud.helpTitle;

  dom.helpList.innerHTML = '';
  for (const item of CONFIG.hud.helpItems) {
    const li = document.createElement('li');
    li.className = 'help-item';
    li.innerHTML = `
      <span class="help-item-icon" aria-hidden="true">${item.icon}</span>
      <div class="help-item-body">
        <span class="help-item-title">${item.title}</span>
        <span class="help-item-desc">${item.desc}</span>
      </div>
    `;
    dom.helpList.appendChild(li);
  }

  dom.fbOk.textContent = CONFIG.hud.fallback.okBtnStage1;
  dom.fbPeace.textContent = CONFIG.hud.fallback.peaceBtn;
  dom.fbHeart.textContent = CONFIG.hud.fallback.heartBtn;
  dom.fbDragHint.textContent = CONFIG.hud.fallback.dragHint;

  dom.bgmAudio.src = CONFIG.assets.music;
  dom.bgmAudio.volume = 0.72;
  dom.bgmAudio.load();
}

function updateFallbackLabels() {
  if (state.phase === APP_STATE.SNOWFLAKE_WAIT || state.phase === APP_STATE.INTRO) {
    dom.fbOk.textContent = CONFIG.hud.fallback.okBtnStage1;
    dom.fbOk.classList.remove('active');
  } else if (state.phase === APP_STATE.TREE_BUILDING) {
    dom.fbOk.textContent = CONFIG.hud.fallback.okBtnStage1;
    dom.fbOk.classList.add('active');
  } else if (state.phase === APP_STATE.TREE_READY) {
    dom.fbOk.textContent = CONFIG.hud.fallback.okBtnStage2;
    dom.fbOk.classList.remove('active');
  } else {
    dom.fbOk.textContent = CONFIG.hud.fallback.okBtnStage2;
    dom.fbOk.classList.add('active');
  }
}

function startBgmFadeIn() {
  if (state.musicStartedOnce || !state.musicEnabled) return;
  state.musicStartedOnce = true;
  portraitController.audioTriggeredOnce = true;

  const audio = dom.bgmAudio;
  const targetVolume = 0.72;
  const fadeMs = CONFIG.timings.audioFadeInMs;

  audio.muted = false;
  audio.currentTime = 0;
  audio.volume = 0.01;

  const runFade = () => {
    state.musicPlaying = true;
    const startTime = performance.now();
    const step = (now) => {
      if (!state.musicEnabled || audio.paused) return;
      const t = Math.min(1, (now - startTime) / fadeMs);
      audio.volume = 0.01 + (targetVolume - 0.01) * (1 - Math.pow(1 - t, 2));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  if (!audio.paused) {
    runFade();
    return;
  }

  const playPromise = audio.play();
  if (!playPromise || typeof playPromise.then !== 'function') {
    runFade();
    return;
  }

  playPromise.then(runFade).catch(() => {
    audio.volume = targetVolume;
    state.musicStartedOnce = false;
    portraitController.audioTriggeredOnce = false;
  });
}

function setWebcamStatus(text) {
  const container = dom.webcamStatus;
  container.textContent = '';

  const lines = String(text || '').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const row = document.createElement('span');
    row.className = 'status-line';

    const spaceIdx = line.indexOf(' ');
    if (spaceIdx > 0) {
      const iconSpan = document.createElement('span');
      iconSpan.className = 'status-line-icon';
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.textContent = line.slice(0, spaceIdx);

      const textSpan = document.createElement('span');
      textSpan.textContent = line.slice(spaceIdx + 1);

      row.append(iconSpan, textSpan);
    } else {
      row.textContent = line;
    }

    container.appendChild(row);
  }
}

function updateMusicIndicator() {
  dom.musicIndicator.classList.toggle('active', state.musicEnabled);
  dom.btnMusic.setAttribute('aria-pressed', String(state.musicEnabled));
}

function toggleMusic() {
  state.musicEnabled = !state.musicEnabled;
  updateMusicIndicator();

  if (!state.musicEnabled) {
    dom.bgmAudio.pause();
    state.musicPlaying = false;
  } else if (state.phase !== APP_STATE.INTRO) {
    dom.bgmAudio.muted = false;
    dom.bgmAudio.volume = 0.72;
    dom.bgmAudio
      .play()
      .then(() => {
        state.musicPlaying = true;
        state.musicStartedOnce = true;
        portraitController.audioTriggeredOnce = true;
      })
      .catch(() => {});
  }
}

function setHelpOpen(open) {
  state.helpOpen = Boolean(open);
  dom.helpModal.classList.toggle('hidden', !state.helpOpen);
}

function setFallbackVisible(visible) {
  state.fallbackVisible = Boolean(visible);
  dom.fallbackToolbar.classList.toggle('hidden', !state.fallbackVisible);
}

async function initWebcamPreview() {
  dom.webcamWrap.classList.remove('hidden');
  setWebcamStatus(CONFIG.hud.webcamStatus.waiting);

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setWebcamStatus(CONFIG.hud.webcamStatus.denied);
    setFallbackVisible(true);
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 240 },
        height: { ideal: 180 },
        frameRate: { ideal: 15, max: 20 },
        facingMode: 'user',
      },
      audio: false,
    });
    state.webcamStream = stream;
    dom.webcamVideo.srcObject = stream;
    setWebcamStatus(CONFIG.hud.webcamStatus.loading);
    const startGestures = () => gestureController.start();
    if (dom.webcamVideo.readyState >= 2) {
      startGestures();
    } else {
      dom.webcamVideo.addEventListener('loadeddata', startGestures, { once: true });
    }
    dom.webcamVideo.play().catch(() => {});
  } catch {
    setWebcamStatus(CONFIG.hud.webcamStatus.denied);
    setFallbackVisible(true);
    dom.skipReminder.classList.remove('hidden');
  }
}

function beginExperience({ skipped = false } = {}) {
  if (state.phase !== APP_STATE.INTRO) return;

  state.cameraEnabled = skipped ? false : dom.toggleCamera.checked;
  state.musicEnabled = skipped ? false : dom.toggleMusic.checked;
  state.phase = APP_STATE.SNOWFLAKE_WAIT;

  updateMusicIndicator();
  updateFallbackLabels();

  if (state.musicEnabled) {
    const audio = dom.bgmAudio;
    audio.muted = false;
    audio.volume = 0;
    const unlock = audio.play();
    if (unlock && typeof unlock.then === 'function') {
      unlock
        .then(() => {
          if (audio.volume > 0 && !state.musicStartedOnce) {
            audio.pause();
            audio.currentTime = 0;
          }
        })
        .catch(() => {});
    }
  }

  dom.introScreen.classList.add('fading-out');
  window.setTimeout(() => {
    dom.introScreen.classList.add('hidden');
  }, 660);

  dom.hud.classList.remove('hidden');
  sceneManager.centerHeroSnowflake();

  if (state.cameraEnabled) {
    initWebcamPreview();
  } else {
    dom.webcamWrap.classList.add('hidden');
    setFallbackVisible(true);
  }

  if (skipped || !state.cameraEnabled || !state.musicEnabled) {
    dom.skipReminder.classList.remove('hidden');
  }
}

function bindEvents() {
  dom.btnStart.addEventListener('click', () => beginExperience({ skipped: false }));
  dom.btnSkip.addEventListener('click', () => beginExperience({ skipped: true }));

  dom.btnMusic.addEventListener('click', toggleMusic);
  dom.btnHelp.addEventListener('click', () => setHelpOpen(!state.helpOpen));
  dom.btnCloseHelp.addEventListener('click', () => setHelpOpen(false));
  dom.helpModal.addEventListener('click', (e) => {
    if (e.target === dom.helpModal) setHelpOpen(false);
  });

  dom.btnDismissReminder.addEventListener('click', () => {
    dom.skipReminder.classList.add('hidden');
  });

  dom.fbOk.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('xmas:gesture-ok', { detail: { source: 'fallback' } }));
  });
  dom.fbPeace.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('xmas:gesture-peace', { detail: { source: 'fallback' } }));
  });
  dom.fbHeart.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('xmas:gesture-heart-toggle', { detail: { source: 'fallback' } }));
  });

  window.addEventListener('xmas:gesture-peace', () => {
    if (state.phase === APP_STATE.CARD_SHOWN || state.phase === APP_STATE.TREE_READY) {
      sceneManager.triggerPinkButterflySwarm();
    }
  });

  window.addEventListener('xmas:gesture-ok', () => {
    if (state.phase === APP_STATE.SNOWFLAKE_WAIT) {
      state.phase = APP_STATE.TREE_BUILDING;
      updateFallbackLabels();
      startBgmFadeIn();

      if (state.cameraEnabled) {
        setWebcamStatus(CONFIG.hud.webcamStatus.building);
      }

      sceneManager.triggerSnowflakeBurst(() => {
        window.dispatchEvent(new CustomEvent('xmas:flare-complete', { detail: app }));

        sceneManager.startTreeSequence(() => {
          state.phase = APP_STATE.TREE_READY;
          state.okReadyAfterMs = performance.now() + 800;
          updateFallbackLabels();
          if (state.cameraEnabled) {
            setWebcamStatus(CONFIG.hud.webcamStatus.readyOk2);
          }
          window.dispatchEvent(new CustomEvent('xmas:tree-complete', { detail: app }));
        });
      });
      return;
    }

    if (state.phase === APP_STATE.TREE_READY) {
      if (performance.now() < state.okReadyAfterMs) return;

      const didTrigger = portraitController.trigger();
      if (didTrigger) {
        state.phase = APP_STATE.CARD_SHOWN;
        updateFallbackLabels();
        if (state.cameraEnabled) {
          setWebcamStatus(CONFIG.hud.webcamStatus.readyHeart);
        }
        window.dispatchEvent(new CustomEvent('xmas:card-revealed', { detail: app }));
      }
    }
  });

  function enterHeart3D() {
    if (state.phase !== APP_STATE.CARD_SHOWN) return;

    const tp = sceneManager.treeTransform.targetPos;
    preHeartTreePos.x = tp.x;
    preHeartTreePos.y = tp.y;
    preHeartTreePos.z = tp.z;

    state.phase = APP_STATE.HEART_3D;
    dom.fbHeart.classList.add('active');

    sceneManager.fadeOutPinkButterflySwarm();
    sceneManager.setTreeOpacityTarget(0.28);
    sceneManager.setTreeTransformTarget(preHeartTreePos.x * 0.72, preHeartTreePos.y, -4.4);
    portraitController.setHiddenForHeart(true);
    sceneManager.setSkyMood('heart');

    heartController.enter();

    if (state.cameraEnabled) {
      setWebcamStatus(CONFIG.hud.webcamStatus.rotateHeart);
    }
  }

  function exitHeart3D() {
    if (state.phase !== APP_STATE.HEART_3D) return;

    heartController.exit();
    gestureController.heartEnteredByGesture = false;
    dom.fbHeart.classList.remove('active');

    sceneManager.setSkyMood('midnight');
    sceneManager.setTreeOpacityTarget(1.0);
    sceneManager.setTreeTransformTarget(preHeartTreePos.x, preHeartTreePos.y, preHeartTreePos.z);
    portraitController.setHiddenForHeart(false);

    state.phase = APP_STATE.CARD_SHOWN;

    if (state.cameraEnabled) {
      setWebcamStatus(CONFIG.hud.webcamStatus.readyHeart);
    }
  }

  window.addEventListener('xmas:gesture-heart-enter', enterHeart3D);
  window.addEventListener('xmas:gesture-heart-exit', exitHeart3D);
  window.addEventListener('xmas:gesture-heart-toggle', () => {
    if (state.phase === APP_STATE.HEART_3D) {
      exitHeart3D();
    } else {
      enterHeart3D();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const key = e.key.toLowerCase();

    if (key === 'escape') {
      if (state.helpOpen) {
        setHelpOpen(false);
      } else {
        window.dispatchEvent(new CustomEvent('xmas:gesture-heart-exit', { detail: { source: 'keyboard' } }));
      }
      return;
    }

    if (state.phase === APP_STATE.INTRO) return;

    if (key === 'm') {
      toggleMusic();
    } else if (key === 'h') {
      setHelpOpen(!state.helpOpen);
    } else if (key === 'f') {
      setFallbackVisible(!state.fallbackVisible);
    } else if (key === '1') {
      window.dispatchEvent(new CustomEvent('xmas:gesture-ok', { detail: { source: 'keyboard' } }));
    } else if (key === '2') {
      window.dispatchEvent(new CustomEvent('xmas:gesture-heart-toggle', { detail: { source: 'keyboard' } }));
    } else if (key === '3') {
      window.dispatchEvent(new CustomEvent('xmas:gesture-peace', { detail: { source: 'keyboard' } }));
    }
  });
}

hydrateTextFromConfig();
bindEvents();
sceneManager.start();
