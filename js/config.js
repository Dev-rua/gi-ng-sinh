// Single source of truth for all texts, asset paths, timings, particle counts, and colors.

const BASE_PARTICLE_COUNTS = {
  stars: 320,
  snowflakes: 220,
  tree: 9600,
  treeRibbon: 1550,
  portrait: 4200,
  heart: 6500,
  butterfliesWhite: 18,
  butterfliesPink: 34,
  butterfliesSwarm: 44,
};

const TIER_PROFILES = {
  ultra_low: {
    perfScale: 0.25,
    maxPixelRatio: 1.0,
    handInferMs: 180,
    maxHands: 1,
    snowflakeWall: false,
    antialias: false,
    minCounts: {
      stars: 60,
      snowflakes: 45,
      tree: 1800,
      treeRibbon: 320,
      portrait: 900,
      heart: 1200,
      butterfliesWhite: 6,
      butterfliesPink: 10,
      butterfliesSwarm: 12,
    },
  },
  low: {
    perfScale: 0.36,
    maxPixelRatio: 1.15,
    handInferMs: 130,
    maxHands: 1,
    snowflakeWall: false,
    antialias: false,
    minCounts: {
      stars: 90,
      snowflakes: 65,
      tree: 2600,
      treeRibbon: 450,
      portrait: 1300,
      heart: 1800,
      butterfliesWhite: 8,
      butterfliesPink: 14,
      butterfliesSwarm: 16,
    },
  },
  mid: {
    perfScale: 0.65,
    maxPixelRatio: 1.5,
    handInferMs: 85,
    maxHands: 2,
    snowflakeWall: true,
    antialias: true,
    minCounts: {
      stars: 140,
      snowflakes: 95,
      tree: 4800,
      treeRibbon: 780,
      portrait: 2200,
      heart: 3200,
      butterfliesWhite: 12,
      butterfliesPink: 20,
      butterfliesSwarm: 24,
    },
  },
  high: {
    perfScale: 1.0,
    maxPixelRatio: 2.0,
    handInferMs: 55,
    maxHands: 2,
    snowflakeWall: true,
    antialias: true,
    minCounts: {
      stars: 220,
      snowflakes: 140,
      tree: 7200,
      treeRibbon: 1200,
      portrait: 3200,
      heart: 4800,
      butterfliesWhite: 16,
      butterfliesPink: 28,
      butterfliesSwarm: 36,
    },
  },
};

function detectDeviceSignals() {
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  const uaMobile = hasNav && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const touchCapable = hasNav && navigator.maxTouchPoints > 0;
  const innerW = hasWindow ? window.innerWidth : 1280;
  const outerW = hasWindow ? window.outerWidth : innerW;
  const dockDiff = Math.max(0, outerW - innerW);
  const isDevToolsMobile = hasWindow && innerW <= 900 && (dockDiff >= 140 || touchCapable);
  const isMobile = innerW <= 900 || uaMobile || isDevToolsMobile;

  const cores = hasNav && typeof navigator.hardwareConcurrency === 'number'
    ? navigator.hardwareConcurrency
    : 8;
  const mem = hasNav && typeof navigator.deviceMemory === 'number'
    ? navigator.deviceMemory
    : 8;
  const isLowEnd = cores <= 4 || mem <= 4;

  const tier = isMobile && isLowEnd
    ? 'ultra_low'
    : isMobile
      ? 'low'
      : isLowEnd
        ? 'mid'
        : 'high';

  return { isMobile, isLowEnd, tier };
}

function buildParticleCounts(profile) {
  const out = {};
  for (const [key, base] of Object.entries(BASE_PARTICLE_COUNTS)) {
    out[key] = Math.max(profile.minCounts[key] || 20, Math.round(base * profile.perfScale));
  }
  return out;
}

const initialSignals = detectDeviceSignals();
const initialProfile = TIER_PROFILES[initialSignals.tier];

export const CONFIG = {
  assets: {
    snowflake: './assets/snowflake.png',
    snowman: './assets/snowman.png',
    butterfly: './assets/butterfly.png',
    portrait: './assets/portrait.png',
    music: './assets/bgm.m4a',
  },

  intro: {
    title: '✦ Đêm Giáng sinh ✦',
    importantNotice:
      '⚠️ LƯU Ý: Nên bật Camera và bật Nhạc để có trải nghiệm tốt nhất!',
    cameraLabel: 'Cho phép dùng camera',
    cameraSub: 'Điều khiển bằng cử chỉ tay',
    musicLabel: 'Cho phép phát nhạc',
    musicSub: 'Nhạc bắt đầu từ bạn làm dấu OK lần đầu',
    privacyNote: 'Camera chỉ xử lý trên thiết bị, không ghi lại hay lưu trữ.',
    startBtn: 'Đồng ý và bắt đầu →',
    skipBtn: 'Bỏ qua',
    skipReminder: '💡 Bật Camera & Nhạc để trải nghiệm trọn vẹn bằng cử chỉ tay!',
  },

  hud: {
    webcamStatus: {
      waiting: '⏳ Chờ cấp quyền camera...',
      loading: '🔄 Đang tải nhận diện cử chỉ tay...',
      readyStart: '✋ Xòe 5 ngón: Di chuyển bông tuyết\n👌 Dấu OK: Nổ tuyết & tạo cây thông',
      building: '✨ Đang tạo cây thông Noel...',
      readyOk2: '👌 Dấu OK lần 2: Mở ảnh & lời chúc\n✌️ Giơ 2 ngón tay: Thả đàn bướm hồng',
      readyHeart: '✌️ Giơ 2 ngón tay: Thả đàn bướm hồng\n🫶 Ghép 2 tay trái tim: Hiện trái tim 3D',
      rotateHeart: '✋ Di chuyển tay: Xoay trái tim 3D\n🙌 Thả tay: Quay lại thiệp',
      denied: '⚠️ Không có quyền camera (dùng nút bên dưới)',
    },
    helpTitle: 'Hướng dẫn cử chỉ tay',
    helpItems: [
      { icon: '👌', title: 'OK lần 1', desc: 'Nổ bông tuyết, bật nhạc & tạo cây thông Noel.' },
      { icon: '👌', title: 'OK lần 2', desc: 'Mở ảnh & lời chúc Giáng sinh.' },
      { icon: '✌️', title: 'Giơ 2 ngón tay', desc: 'Đàn bướm hồng bay từ cây thông ra khắp màn hình rồi hóa hạt sáng bay về cây.' },
      { icon: '🫶', title: 'Ghép 2 tay trái tim', desc: 'Bùng nổ bướm hồng & hiện trái tim 3D "I love you".' },
      { icon: '✋', title: 'Di chuyển tay', desc: 'Nghiêng / xoay trái tim 3D (thả tay để quay lại thiệp).' },
      { icon: '⌨️', title: 'Điều khiển khi tắt camera', desc: 'Phím 1 (OK lần 1 / lần 2), phím 3 (Bướm hồng), phím 2 (Trái tim 3D), M (Nhạc), H (Hướng dẫn), F (Thanh công cụ), kéo chuột để xoay tim 3D.' },
    ],
    fallback: {
      okBtnStage1: '[1] 👌 OK lần 1 (Tạo cây thông)',
      okBtnStage2: '[1] 👌 OK lần 2 (Mở thiệp)',
      peaceBtn: '[3] ✌️ Giơ 2 ngón (Bướm hồng)',
      heartBtn: '[2] 🫶 Trái tim 3D',
      dragHint: 'Kéo chuột để xoay tim 3D',
    },
  },

  card: {
    heading: 'Merry Christmas',
    greeting: 'Gửi em bé nhỏ ở xa ,',
    body: 'Giáng Sinh này không thể ở bên cạnh nhau huhu... Nhưng anh mong là món quà bé bé này sẽ giúp cho Giáng Sinh của em thêm ấm áp và ngọt ngào hơn.',
    closing: 'Anh nhớ em!',
    heartText: 'I love you',
  },

  timings: {
    flareDuration: 2.35,
    cometIntroDuration: 2.8,
    treeBuildDuration: 8.5,
    morphDuration: 2.6,
    typewriterCharMs: 42,
    gestureDebounceMs: 350,
    audioFadeInMs: 1800,
    swarmRoamDuration: 8.4,
  },

  particleCounts: buildParticleCounts(initialProfile),

  colors: {
    skyTop: '#02040a',
    skyBottom: '#050a18',
    skyHeartTop: '#090418',
    skyHeartBottom: '#1a0b2e',
    iceBlue: '#7ec8ff',
    iceWhite: '#d6f0ff',
    flareCore: '#ffffff',
    flareCyan: '#84d8ff',
    treePink: '#ff9ecf',
    treeBlush: '#ffd6eb',
    treeLavender: '#d6b4ff',
    treeGold: '#ffe7a3',
    heartBlue: '#88d8ff',
    heartViolet: '#b88cff',
    heartPink: '#ff7ec3',
  },

  perf: {
    tier: initialSignals.tier,
    tiers: TIER_PROFILES,
    isMobile: initialSignals.isMobile,
    isLowEnd: initialSignals.isLowEnd,
    maxPixelRatio: initialProfile.maxPixelRatio,
    maxDelta: 0.05,
    handInferMs: initialProfile.handInferMs,
    maxHands: initialProfile.maxHands,
    snowflakeWall: initialProfile.snowflakeWall,
    antialias: initialProfile.antialias,
    resizeCooldownMs: 600,
    lastResizeMs: 0,
    // Giữ tối thiểu số hạt dải đèn xoắn khi tính toán lại theo tier
    minRibbonRatio: 0.16,
  },
};

export function refreshPerfConfig() {
  const signals = detectDeviceSignals();
  const profile = TIER_PROFILES[signals.tier];
  const nextCounts = buildParticleCounts(profile);

  Object.assign(CONFIG.particleCounts, nextCounts);
  CONFIG.perf.tier = signals.tier;
  CONFIG.perf.isMobile = signals.isMobile;
  CONFIG.perf.isLowEnd = signals.isLowEnd;
  CONFIG.perf.maxPixelRatio = profile.maxPixelRatio;
  CONFIG.perf.handInferMs = profile.handInferMs;
  CONFIG.perf.maxHands = profile.maxHands;
  CONFIG.perf.snowflakeWall = profile.snowflakeWall;
  CONFIG.perf.antialias = profile.antialias;
  CONFIG.perf.lastResizeMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return CONFIG.perf;
}
