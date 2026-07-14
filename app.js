/* ==========================================================
 * 가상 식물 관리기
 * - 시작 화면에서 키울 식물 종류를 고릅니다 (6종).
 * - 물/햇빛/비료로 돌보면 성장 단계가 올라가고,
 *   다 자라면 고른 종류에 맞는 최종 모습이 나타납니다.
 * - 여러 식물을 동시에 키울 수 있습니다 (탭으로 전환).
 * - 날씨(맑음/흐림/비)와 계절, 낮/밤이 반영됩니다.
 * - 상태는 localStorage에 저장되어 새로고침해도 유지됩니다.
 * ========================================================== */

const STORAGE_KEY = "virtual-plant-v2";
const LEGACY_KEY = "virtual-plant-v1";

// 성장 단계: 필요한 성장 포인트 (라벨은 종류별로 다름)
const STAGES = [
  { key: "seed",   minGrowth: 0 },
  { key: "sprout", minGrowth: 30 },
  { key: "leafy",  minGrowth: 80 },
  { key: "mid",    minGrowth: 150 },
  { key: "final",  minGrowth: 240 },
];

// 게이지 감소 속도 (시간당 감소량)
const DECAY_PER_HOUR = { water: 6, sun: 5, nutrient: 3 };

// 게이지가 충분할 때 시간당 얻는 성장 포인트
const GROWTH_PER_HOUR = 4;

// 실시간 틱 간격 (ms)
const TICK_MS = 5000;

// db: 여러 식물을 담는 저장소
let db = { plants: [], activeIdx: 0 };
let tickTimer = null;
let selectedSpecies = "lettuce";

/* ---------- 날씨 / 계절 / 낮밤 ---------- */

const WEATHERS = {
  sunny:  { label: "맑음", emoji: "☀️", waterMul: 1.2, sunMul: 0.6 },
  cloudy: { label: "흐림", emoji: "☁️", waterMul: 1.0, sunMul: 1.4 },
  rainy:  { label: "비",   emoji: "🌧️", waterMul: 0.3, sunMul: 1.6 },
};

// 오늘 날짜로 결정되는 날씨 (하루 동안 유지)
function todayWeatherKey() {
  const d = new Date();
  const seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const h = (seed * 2654435761) >>> 0;
  const r = h % 10;
  if (r < 5) return "sunny";
  if (r < 8) return "cloudy";
  return "rainy";
}

function currentSeason() {
  const m = new Date().getMonth() + 1;
  if (m >= 3 && m <= 5) return { label: "봄", emoji: "🌸" };
  if (m >= 6 && m <= 8) return { label: "여름", emoji: "🌊" };
  if (m >= 9 && m <= 11) return { label: "가을", emoji: "🍂" };
  return { label: "겨울", emoji: "⛄" };
}

function isDaytime() {
  const h = new Date().getHours();
  return h >= 6 && h < 18;
}

/* ---------- 공용 SVG 파츠 ---------- */

const POT = `
  <path d="M60 200 L140 200 L128 250 L72 250 Z" fill="#c96f4a"/>
  <rect x="54" y="192" width="92" height="14" rx="6" fill="#b85c38"/>
`;
const SOIL = `<ellipse cx="100" cy="197" rx="38" ry="6" fill="#6d4c33"/>`;

const SEED = `
  <ellipse cx="100" cy="190" rx="10" ry="13" fill="#8d6e63"/>
  <path d="M100 178 Q104 172 108 176" stroke="#8d6e63" stroke-width="3" fill="none" stroke-linecap="round"/>
`;

const SPROUT = `
  <path d="M100 195 Q100 165 100 155" stroke="#66bb6a" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M100 160 Q80 150 78 132 Q98 138 100 158" fill="#81c784"/>
  <path d="M100 160 Q120 150 122 132 Q102 138 100 158" fill="#66bb6a"/>
`;

const LEAFY = `
  <path d="M100 195 Q100 140 100 110" stroke="#4caf50" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M100 170 Q70 160 62 132 Q95 142 100 165" fill="#81c784"/>
  <path d="M100 170 Q130 160 138 132 Q105 142 100 165" fill="#66bb6a"/>
  <path d="M100 135 Q75 128 70 105 Q98 112 100 130" fill="#66bb6a"/>
  <path d="M100 135 Q125 128 130 105 Q102 112 100 130" fill="#81c784"/>
`;

/* ---------- 종류별 SVG 그리기 도우미 ---------- */

// 로즈마리 바늘잎: 줄기 (x1,y1)→(x2,y2) 를 따라 잎을 그립니다
function needles(x1, y1, x2, y2, count, len) {
  let s = "";
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    s += `<line x1="${x}" y1="${y}" x2="${x - len * 0.7}" y2="${y - len}" stroke="#558b2f" stroke-width="2.5" stroke-linecap="round"/>`;
    s += `<line x1="${x}" y1="${y}" x2="${x + len * 0.7}" y2="${y - len}" stroke="#33691e" stroke-width="2.5" stroke-linecap="round"/>`;
  }
  return s;
}

// 방울토마토 열매
function tomatoFruit(x, y, r, color = "#e53935") {
  return `
    <circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>
    <circle cx="${x - r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.28}" fill="#ffffff" opacity="0.45"/>
    <path d="M${x - 4} ${y - r} Q${x} ${y - r - 6} ${x + 4} ${y - r}" stroke="#43a047" stroke-width="3" fill="none" stroke-linecap="round"/>
  `;
}

// 해바라기 꽃잎: (cx,cy) 둘레에 꽃잎을 회전 배치
function sunflowerPetals(cx, cy, count, rx, ry, dist) {
  let s = "";
  for (let i = 0; i < count; i++) {
    const a = (360 / count) * i;
    s += `<ellipse cx="${cx}" cy="${cy - dist}" rx="${rx}" ry="${ry}" fill="#ffca28" transform="rotate(${a} ${cx} ${cy})"/>`;
  }
  return s;
}

// 선인장 가시
function spines(cx, y1, y2, count) {
  let s = "";
  for (let i = 0; i < count; i++) {
    const y = y1 + ((y2 - y1) / (count - 1)) * i;
    s += `<line x1="${cx - 4}" y1="${y}" x2="${cx - 9}" y2="${y - 4}" stroke="#e8f5e9" stroke-width="1.5" stroke-linecap="round"/>`;
    s += `<line x1="${cx + 4}" y1="${y}" x2="${cx + 9}" y2="${y - 4}" stroke="#e8f5e9" stroke-width="1.5" stroke-linecap="round"/>`;
  }
  return s;
}

/* ---------- 식물 종류 정의 ---------- */

const SPECIES = {
  lettuce: {
    name: "상추",
    emoji: "🥬",
    stageLabels: ["씨앗", "새싹", "잎줄기", "속 차는 중", "수확기"],
    doneMessage: "🥬 아삭아삭! 수확해도 될 만큼 자랐어요!",
    mid: `
      <path d="M100 192 Q70 182 66 148 Q90 154 98 184 Z" fill="#8bc34a"/>
      <path d="M100 192 Q130 182 134 148 Q110 154 102 184 Z" fill="#7cb342"/>
      <path d="M100 190 Q88 160 96 134 Q106 158 100 186 Z" fill="#aed581"/>
    `,
    final: `
      <path d="M100 192 Q52 182 46 130 Q82 140 96 180 Z" fill="#7cb342"/>
      <path d="M100 192 Q148 182 154 130 Q118 140 104 180 Z" fill="#689f38"/>
      <path d="M100 190 Q66 172 64 112 Q94 126 100 178 Z" fill="#8bc34a"/>
      <path d="M100 190 Q134 172 136 112 Q106 126 100 178 Z" fill="#7cb342"/>
      <path d="M100 188 Q80 150 88 104 Q102 130 102 172 Z" fill="#aed581"/>
      <path d="M100 188 Q120 150 112 104 Q98 130 98 172 Z" fill="#9ccc65"/>
      <path d="M100 185 Q92 140 100 112 Q108 140 100 185 Z" fill="#c5e1a5"/>
    `,
  },

  rosemary: {
    name: "로즈마리",
    emoji: "🌿",
    stageLabels: ["씨앗", "새싹", "잎줄기", "가지 뻗는 중", "만개"],
    doneMessage: "🌿 향긋한 로즈마리가 무성하게 자랐어요!",
    mid: `
      <line x1="100" y1="195" x2="100" y2="135" stroke="#8d6e63" stroke-width="4" stroke-linecap="round"/>
      <line x1="98" y1="188" x2="80" y2="142" stroke="#8d6e63" stroke-width="3" stroke-linecap="round"/>
      ${needles(100, 190, 100, 137, 4, 11)}
      ${needles(98, 184, 80, 144, 3, 10)}
    `,
    final: `
      <line x1="100" y1="195" x2="100" y2="98" stroke="#8d6e63" stroke-width="4" stroke-linecap="round"/>
      <line x1="98" y1="190" x2="68" y2="112" stroke="#8d6e63" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="102" y1="190" x2="134" y2="117" stroke="#8d6e63" stroke-width="3.5" stroke-linecap="round"/>
      ${needles(100, 190, 100, 100, 8, 12)}
      ${needles(98, 185, 68, 114, 7, 11)}
      ${needles(102, 185, 134, 119, 7, 11)}
      <circle cx="100" cy="96" r="3.5" fill="#9575cd"/>
      <circle cx="95" cy="106" r="3" fill="#b39ddb"/>
      <circle cx="68" cy="110" r="3.5" fill="#9575cd"/>
      <circle cx="74" cy="120" r="3" fill="#b39ddb"/>
      <circle cx="134" cy="115" r="3.5" fill="#9575cd"/>
      <circle cx="128" cy="125" r="3" fill="#b39ddb"/>
    `,
  },

  tomato: {
    name: "방울토마토",
    emoji: "🍅",
    stageLabels: ["씨앗", "새싹", "잎줄기", "꽃 피는 중", "수확기"],
    doneMessage: "🍅 방울토마토가 주렁주렁 열렸어요!",
    mid: `
      <path d="M100 195 Q96 145 100 105" stroke="#558b2f" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M100 165 Q76 156 68 136" stroke="#558b2f" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M100 172 Q74 164 68 144 Q94 152 100 168 Z" fill="#66bb6a"/>
      <path d="M100 138 Q124 130 130 112 Q104 120 100 134 Z" fill="#81c784"/>
      <circle cx="100" cy="102" r="5" fill="#fdd835"/>
      <circle cx="90" cy="112" r="4" fill="#fff176"/>
      ${tomatoFruit(68, 138, 7, "#8bc34a")}
    `,
    final: `
      <path d="M100 195 Q96 140 100 88" stroke="#558b2f" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M100 160 Q76 150 64 130" stroke="#558b2f" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M100 140 Q124 132 138 114" stroke="#558b2f" stroke-width="4" fill="none" stroke-linecap="round"/>
      <path d="M100 170 Q72 162 66 140 Q94 148 100 166 Z" fill="#66bb6a"/>
      <path d="M100 125 Q126 118 132 98 Q104 106 100 122 Z" fill="#81c784"/>
      <path d="M100 150 Q126 144 134 128 Q106 134 100 146 Z" fill="#66bb6a"/>
      ${tomatoFruit(64, 134, 11)}
      ${tomatoFruit(138, 118, 10)}
      ${tomatoFruit(100, 92, 12)}
      ${tomatoFruit(82, 108, 7, "#8bc34a")}
    `,
  },

  flower: {
    name: "꽃",
    emoji: "🌸",
    stageLabels: ["씨앗", "새싹", "잎줄기", "꽃봉오리", "개화"],
    doneMessage: "🌸 활짝 피었어요! 정말 고마워요!",
    mid: `
      <path d="M100 195 Q100 130 100 90" stroke="#43a047" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M100 170 Q68 158 60 128 Q96 140 100 164" fill="#81c784"/>
      <path d="M100 170 Q132 158 140 128 Q104 140 100 164" fill="#66bb6a"/>
      <path d="M100 130 Q76 122 72 100 Q98 108 100 126" fill="#66bb6a"/>
      <path d="M100 130 Q124 122 128 100 Q102 108 100 126" fill="#81c784"/>
      <ellipse cx="100" cy="80" rx="14" ry="18" fill="#f48fb1"/>
      <path d="M100 62 Q100 70 100 78" stroke="#43a047" stroke-width="3" fill="none"/>
      <path d="M88 84 Q100 96 112 84" fill="none" stroke="#66bb6a" stroke-width="5" stroke-linecap="round"/>
    `,
    final: `
      <path d="M100 195 Q100 130 100 85" stroke="#43a047" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M100 170 Q66 158 58 126 Q96 140 100 164" fill="#81c784"/>
      <path d="M100 170 Q134 158 142 126 Q104 140 100 164" fill="#66bb6a"/>
      <path d="M100 132 Q74 124 70 100 Q98 108 100 128" fill="#66bb6a"/>
      <path d="M100 132 Q126 124 130 100 Q102 108 100 128" fill="#81c784"/>
      <g>
        <circle cx="100" cy="52" r="13" fill="#f06292"/>
        <circle cx="82"  cy="62" r="13" fill="#f48fb1"/>
        <circle cx="118" cy="62" r="13" fill="#f48fb1"/>
        <circle cx="88"  cy="80" r="13" fill="#f06292"/>
        <circle cx="112" cy="80" r="13" fill="#f06292"/>
        <circle cx="100" cy="67" r="11" fill="#ffd54f"/>
      </g>
    `,
  },

  cactus: {
    name: "선인장",
    emoji: "🌵",
    stageLabels: ["씨앗", "새싹", "잎줄기", "몸집 키우는 중", "꽃 핀 선인장"],
    doneMessage: "🌵 가시 사이로 예쁜 꽃이 피었어요!",
    mid: `
      <rect x="90" y="150" width="20" height="47" rx="10" fill="#66bb6a"/>
      <line x1="96" y1="158" x2="96" y2="190" stroke="#4caf50" stroke-width="2"/>
      <line x1="104" y1="158" x2="104" y2="190" stroke="#4caf50" stroke-width="2"/>
      ${spines(100, 160, 188, 3)}
    `,
    final: `
      <rect x="88" y="115" width="24" height="82" rx="12" fill="#66bb6a"/>
      <line x1="95" y1="125" x2="95" y2="190" stroke="#4caf50" stroke-width="2"/>
      <line x1="105" y1="125" x2="105" y2="190" stroke="#4caf50" stroke-width="2"/>
      <rect x="70" y="150" width="22" height="12" rx="6" fill="#66bb6a"/>
      <rect x="64" y="126" width="14" height="36" rx="7" fill="#66bb6a"/>
      <rect x="108" y="136" width="22" height="12" rx="6" fill="#66bb6a"/>
      <rect x="122" y="114" width="14" height="34" rx="7" fill="#66bb6a"/>
      ${spines(100, 125, 190, 5)}
      ${spines(71, 132, 156, 2)}
      ${spines(129, 120, 142, 2)}
      <circle cx="96" cy="112" r="6" fill="#f06292"/>
      <circle cx="104" cy="112" r="6" fill="#f06292"/>
      <circle cx="100" cy="106" r="6" fill="#f48fb1"/>
      <circle cx="100" cy="111" r="4" fill="#ffd54f"/>
    `,
  },

  sunflower: {
    name: "해바라기",
    emoji: "🌻",
    stageLabels: ["씨앗", "새싹", "잎줄기", "봉오리 맺는 중", "활짝 핀 해바라기"],
    doneMessage: "🌻 해님을 닮은 해바라기가 활짝 피었어요!",
    mid: `
      <path d="M100 195 Q98 150 100 112" stroke="#558b2f" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M100 168 Q74 160 68 140 Q94 148 100 164 Z" fill="#66bb6a"/>
      <path d="M100 148 Q126 140 132 120 Q104 128 100 144 Z" fill="#81c784"/>
      <ellipse cx="94" cy="104" rx="6" ry="10" fill="#ffca28" transform="rotate(-30 100 108)"/>
      <ellipse cx="106" cy="104" rx="6" ry="10" fill="#ffca28" transform="rotate(30 100 108)"/>
      <circle cx="100" cy="106" r="10" fill="#7cb342"/>
    `,
    final: `
      <path d="M100 195 Q98 140 100 96" stroke="#558b2f" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M100 170 Q70 162 62 138 Q94 148 100 166 Z" fill="#66bb6a"/>
      <path d="M100 145 Q130 137 138 114 Q106 124 100 141 Z" fill="#81c784"/>
      ${sunflowerPetals(100, 68, 12, 7, 17, 25)}
      <circle cx="100" cy="68" r="15" fill="#6d4c33"/>
      <circle cx="100" cy="68" r="9" fill="#5d4037"/>
    `,
  },
};

/* ---------- 상태 관리 ---------- */

function newPlant(name, species) {
  return {
    name,
    species,
    water: 70,
    sun: 70,
    nutrient: 70,
    health: 100,
    growth: 0,
    bornAt: Date.now(),
    lastUpdate: Date.now(),
  };
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function load() {
  try {
    const raw2 = localStorage.getItem(STORAGE_KEY);
    if (raw2) return JSON.parse(raw2);

    // 예전 버전(식물 1개) 데이터 마이그레이션
    const raw1 = localStorage.getItem(LEGACY_KEY);
    if (raw1) {
      const p = JSON.parse(raw1);
      if (!p.species) p.species = "flower";
      const migrated = { plants: [p], activeIdx: 0 };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      localStorage.removeItem(LEGACY_KEY);
      return migrated;
    }
    return null;
  } catch {
    return null;
  }
}

function clamp(v, min = 0, max = 100) {
  return Math.max(min, Math.min(max, v));
}

function active() {
  return db.plants[db.activeIdx];
}

function speciesOf(p) {
  return SPECIES[p.species] || SPECIES.flower;
}

/* ---------- 시간 경과 시뮬레이션 ---------- */

function applyElapsed(p) {
  const now = Date.now();
  const hours = (now - p.lastUpdate) / 3600000;
  if (hours <= 0) return;

  // 날씨에 따라 감소 속도가 달라집니다 (비 오면 수분 유지, 흐리면 햇빛 부족)
  const w = WEATHERS[todayWeatherKey()];
  p.water = clamp(p.water - DECAY_PER_HOUR.water * w.waterMul * hours);
  p.sun = clamp(p.sun - DECAY_PER_HOUR.sun * w.sunMul * hours);
  p.nutrient = clamp(p.nutrient - DECAY_PER_HOUR.nutrient * hours);

  // 게이지 평균이 40 이상이면 성장, 부족한 게이지가 있으면 건강 감소
  const avg = (p.water + p.sun + p.nutrient) / 3;
  if (avg >= 40) {
    p.growth += GROWTH_PER_HOUR * hours * (avg / 100);
    p.health = clamp(p.health + 2 * hours);
  }

  const lowCount = [p.water, p.sun, p.nutrient].filter((v) => v < 20).length;
  if (lowCount > 0) {
    p.health = clamp(p.health - 4 * hours * lowCount);
  }

  p.lastUpdate = now;
}

function applyElapsedAll() {
  db.plants.forEach(applyElapsed);
  save();
}

function stageIndexOf(p) {
  let idx = 0;
  STAGES.forEach((s, i) => {
    if (p.growth >= s.minGrowth) idx = i;
  });
  return idx;
}

/* ---------- 식물 SVG 렌더링 ---------- */

function plantSVG(stageIndex, speciesKey, { wilted = false } = {}) {
  const sp = SPECIES[speciesKey] || SPECIES.flower;
  const bodies = [SEED, SPROUT, LEAFY, sp.mid, sp.final];
  const filter = wilted ? `filter="grayscale(0.6) brightness(0.9)"` : "";

  return `
    <svg viewBox="0 0 200 260" xmlns="http://www.w3.org/2000/svg" ${filter}>
      ${SOIL}
      ${bodies[stageIndex] || SEED}
      ${POT}
    </svg>
  `;
}

/* ---------- 메시지 ---------- */

const TALK_MESSAGES = [
  "오늘도 와줘서 고마워요! 🌿",
  "햇살이 참 좋네요~",
  "무럭무럭 자랄게요!",
  "물 마시고 싶을 땐 잎이 처져요.",
  "당신 덕분에 행복해요 💚",
  "조금만 기다려요, 곧 다 자랄 거예요!",
];

function statusMessage(p) {
  if (p.health < 30) return "😢 시들고 있어요... 돌봐주세요!";
  if (p.water < 20) return "💧 목이 말라요...";
  if (p.sun < 20) return "☀️ 햇빛이 그리워요...";
  if (p.nutrient < 20) return "🌾 영양이 부족해요...";
  if (stageIndexOf(p) === STAGES.length - 1) return speciesOf(p).doneMessage;
  return "기분이 좋아요! 무럭무럭 자라는 중 🌱";
}

/* ---------- 렌더링 ---------- */

const $ = (id) => document.getElementById(id);

function renderEnv() {
  const w = WEATHERS[todayWeatherKey()];
  const se = currentSeason();
  const day = isDaytime();
  $("env-bar").textContent = `${w.emoji} ${w.label} · ${se.emoji} ${se.label} · ${day ? "🌞 낮" : "🌙 밤"}`;
  document.body.classList.toggle("night", !day);
}

function render() {
  const p = active();
  if (!p) return;

  const stageIdx = stageIndexOf(p);
  const sp = speciesOf(p);

  renderEnv();
  $("plant-name").textContent = `${sp.emoji} ${p.name}`;
  $("plant-stage-label").textContent = sp.stageLabels[stageIdx];
  $("plant-view").innerHTML = plantSVG(stageIdx, p.species, { wilted: p.health < 30 });
  $("plant-message").textContent = statusMessage(p);

  const days = Math.floor((Date.now() - p.bornAt) / 86400000);
  $("plant-age").textContent = `심은 지 ${days}일째 · 성장 포인트 ${Math.floor(p.growth)}`;

  setGauge("water", p.water);
  setGauge("sun", p.sun);
  setGauge("nutrient", p.nutrient);
  setGauge("health", p.health);
}

function setGauge(name, value) {
  const bar = $(`${name}-bar`);
  bar.style.width = `${value}%`;
  bar.classList.toggle("low", value < 20);
  $(`${name}-val`).textContent = `${Math.round(value)}%`;
}

function wigglePlant() {
  const svg = document.querySelector("#plant-view svg");
  if (!svg) return;
  svg.classList.remove("wiggle");
  // reflow로 애니메이션 재시작
  void svg.getBoundingClientRect();
  svg.classList.add("wiggle");
}

/* ---------- 식물 탭 (여러 식물) ---------- */

function buildTabs() {
  const tabs = $("plant-tabs");
  tabs.innerHTML = "";

  db.plants.forEach((p, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "plant-tab" + (i === db.activeIdx ? " active" : "");
    btn.textContent = `${speciesOf(p).emoji} ${p.name}`;
    btn.addEventListener("click", () => {
      db.activeIdx = i;
      save();
      buildTabs();
      render();
    });
    tabs.appendChild(btn);
  });

  const add = document.createElement("button");
  add.type = "button";
  add.className = "plant-tab add";
  add.textContent = "＋ 새 식물";
  add.addEventListener("click", () => showNaming());
  tabs.appendChild(add);
}

/* ---------- 식물 종류 선택 화면 ---------- */

function buildSpeciesGrid() {
  const grid = $("species-grid");
  grid.innerHTML = "";

  for (const [key, sp] of Object.entries(SPECIES)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "species-card" + (key === selectedSpecies ? " selected" : "");
    btn.innerHTML = `
      <div class="species-preview">${plantSVG(4, key)}</div>
      <span>${sp.emoji} ${sp.name}</span>
      <span class="species-hint">다 자란 모습</span>
    `;
    btn.addEventListener("click", () => {
      selectedSpecies = key;
      grid.querySelectorAll(".species-card").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
    });
    grid.appendChild(btn);
  }
}

/* ---------- 행동 ---------- */

function act(kind) {
  const p = active();
  if (!p) return;
  applyElapsedAll();

  if (kind === "water") {
    p.water = clamp(p.water + 25);
    p.growth += 2;
  } else if (kind === "sun") {
    p.sun = clamp(p.sun + 25);
    p.growth += 2;
  } else if (kind === "fertilize") {
    p.nutrient = clamp(p.nutrient + 25);
    p.growth += 3;
  } else if (kind === "talk") {
    p.health = clamp(p.health + 3);
    const msg = TALK_MESSAGES[Math.floor(Math.random() * TALK_MESSAGES.length)];
    save();
    render();
    $("plant-message").textContent = msg;
    wigglePlant();
    return;
  }

  save();
  render();
  wigglePlant();
}

/* ---------- 화면 전환 ---------- */

function showNaming() {
  buildSpeciesGrid();
  $("naming-screen").classList.remove("hidden");
  $("main-screen").classList.add("hidden");
  $("naming-cancel-btn").classList.toggle("hidden", db.plants.length === 0);
  $("plant-name-input").value = "";
  $("plant-name-input").focus();
}

function showMain() {
  $("naming-screen").classList.add("hidden");
  $("main-screen").classList.remove("hidden");
  buildTabs();
  render();
}

function startTick() {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(() => {
    if (!db.plants.length) return;
    applyElapsedAll();
    render();
  }, TICK_MS);
}

/* ---------- 초기화 ---------- */

function init() {
  $("plant-seed-btn").addEventListener("click", () => {
    const name = $("plant-name-input").value.trim() || SPECIES[selectedSpecies].name;
    db.plants.push(newPlant(name, selectedSpecies));
    db.activeIdx = db.plants.length - 1;
    save();
    showMain();
  });

  $("plant-name-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("plant-seed-btn").click();
  });

  $("naming-cancel-btn").addEventListener("click", () => {
    if (db.plants.length) showMain();
  });

  $("water-btn").addEventListener("click", () => act("water"));
  $("sun-btn").addEventListener("click", () => act("sun"));
  $("fertilize-btn").addEventListener("click", () => act("fertilize"));
  $("talk-btn").addEventListener("click", () => act("talk"));

  $("reset-btn").addEventListener("click", () => {
    const p = active();
    if (!p) return;
    if (confirm(`정말 "${p.name}"를 보내줄까요?`)) {
      db.plants.splice(db.activeIdx, 1);
      db.activeIdx = 0;
      save();
      if (db.plants.length) showMain();
      else showNaming();
    }
  });

  const loaded = load();
  if (loaded && loaded.plants && loaded.plants.length) {
    db = loaded;
    if (db.activeIdx >= db.plants.length) db.activeIdx = 0;
    applyElapsedAll();
    showMain();
  } else {
    showNaming();
  }
  startTick();
}

init();
