/* ==========================================================
 * 가상 식물 관리기
 * - 물/햇빛/비료로 식물을 돌보면 성장 단계가 올라갑니다.
 * - 상태는 localStorage에 저장되어 새로고침해도 유지됩니다.
 * - 시간이 지나면 게이지가 서서히 줄어듭니다(접속하지 않은 시간 포함).
 * ========================================================== */

const STORAGE_KEY = "virtual-plant-v1";

// 성장 단계 정의: 필요한 성장 포인트와 라벨
const STAGES = [
  { key: "seed",   label: "씨앗",   minGrowth: 0 },
  { key: "sprout", label: "새싹",   minGrowth: 30 },
  { key: "leafy",  label: "잎줄기", minGrowth: 80 },
  { key: "bud",    label: "꽃봉오리", minGrowth: 150 },
  { key: "flower", label: "개화",   minGrowth: 240 },
];

// 게이지 감소 속도 (시간당 감소량)
const DECAY_PER_HOUR = { water: 6, sun: 5, nutrient: 3 };

// 게이지가 충분할 때 시간당 얻는 성장 포인트
const GROWTH_PER_HOUR = 4;

// 실시간 틱 간격 (ms)
const TICK_MS = 5000;

let state = null;
let tickTimer = null;

/* ---------- 상태 관리 ---------- */

function newPlant(name) {
  return {
    name,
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
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clamp(v, min = 0, max = 100) {
  return Math.max(min, Math.min(max, v));
}

/* ---------- 시간 경과 시뮬레이션 ---------- */

function applyElapsedTime() {
  const now = Date.now();
  const hours = (now - state.lastUpdate) / 3600000;
  if (hours <= 0) return;

  state.water = clamp(state.water - DECAY_PER_HOUR.water * hours);
  state.sun = clamp(state.sun - DECAY_PER_HOUR.sun * hours);
  state.nutrient = clamp(state.nutrient - DECAY_PER_HOUR.nutrient * hours);

  // 게이지 평균이 40 이상이면 성장, 부족한 게이지가 있으면 건강 감소
  const avg = (state.water + state.sun + state.nutrient) / 3;
  if (avg >= 40) {
    state.growth += GROWTH_PER_HOUR * hours * (avg / 100);
    state.health = clamp(state.health + 2 * hours);
  }

  const lowCount = [state.water, state.sun, state.nutrient].filter((v) => v < 20).length;
  if (lowCount > 0) {
    state.health = clamp(state.health - 4 * hours * lowCount);
  }

  state.lastUpdate = now;
  save();
}

function currentStage() {
  let stage = STAGES[0];
  for (const s of STAGES) {
    if (state.growth >= s.minGrowth) stage = s;
  }
  return stage;
}

/* ---------- 식물 SVG 렌더링 ---------- */

function plantSVG(stageKey) {
  const pot = `
    <path d="M60 200 L140 200 L128 250 L72 250 Z" fill="#c96f4a"/>
    <rect x="54" y="192" width="92" height="14" rx="6" fill="#b85c38"/>
  `;
  const soil = `<ellipse cx="100" cy="197" rx="38" ry="6" fill="#6d4c33"/>`;

  const bodies = {
    seed: `
      <ellipse cx="100" cy="190" rx="10" ry="13" fill="#8d6e63"/>
      <path d="M100 178 Q104 172 108 176" stroke="#8d6e63" stroke-width="3" fill="none" stroke-linecap="round"/>
    `,
    sprout: `
      <path d="M100 195 Q100 165 100 155" stroke="#66bb6a" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M100 160 Q80 150 78 132 Q98 138 100 158" fill="#81c784"/>
      <path d="M100 160 Q120 150 122 132 Q102 138 100 158" fill="#66bb6a"/>
    `,
    leafy: `
      <path d="M100 195 Q100 140 100 110" stroke="#4caf50" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M100 170 Q70 160 62 132 Q95 142 100 165" fill="#81c784"/>
      <path d="M100 170 Q130 160 138 132 Q105 142 100 165" fill="#66bb6a"/>
      <path d="M100 135 Q75 128 70 105 Q98 112 100 130" fill="#66bb6a"/>
      <path d="M100 135 Q125 128 130 105 Q102 112 100 130" fill="#81c784"/>
    `,
    bud: `
      <path d="M100 195 Q100 130 100 90" stroke="#43a047" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M100 170 Q68 158 60 128 Q96 140 100 164" fill="#81c784"/>
      <path d="M100 170 Q132 158 140 128 Q104 140 100 164" fill="#66bb6a"/>
      <path d="M100 130 Q76 122 72 100 Q98 108 100 126" fill="#66bb6a"/>
      <path d="M100 130 Q124 122 128 100 Q102 108 100 126" fill="#81c784"/>
      <ellipse cx="100" cy="80" rx="14" ry="18" fill="#f48fb1"/>
      <path d="M100 62 Q100 70 100 78" stroke="#43a047" stroke-width="3" fill="none"/>
      <path d="M88 84 Q100 96 112 84" fill="none" stroke="#66bb6a" stroke-width="5" stroke-linecap="round"/>
    `,
    flower: `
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
  };

  // 건강이 낮으면 시들시들한 색으로
  const wilted = state.health < 30;
  const filter = wilted ? `filter="grayscale(0.6) brightness(0.9)"` : "";

  return `
    <svg viewBox="0 0 200 260" xmlns="http://www.w3.org/2000/svg" ${filter}>
      ${soil}
      ${bodies[stageKey] || bodies.seed}
      ${pot}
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
  "조금만 기다려요, 곧 꽃이 필 거예요!",
];

function statusMessage() {
  if (state.health < 30) return "😢 시들고 있어요... 돌봐주세요!";
  if (state.water < 20) return "💧 목이 말라요...";
  if (state.sun < 20) return "☀️ 햇빛이 그리워요...";
  if (state.nutrient < 20) return "🌾 영양이 부족해요...";
  const stage = currentStage();
  if (stage.key === "flower") return "🌸 활짝 피었어요! 정말 고마워요!";
  return "기분이 좋아요! 무럭무럭 자라는 중 🌱";
}

/* ---------- 렌더링 ---------- */

const $ = (id) => document.getElementById(id);

function render() {
  const stage = currentStage();

  $("plant-name").textContent = state.name;
  $("plant-stage-label").textContent = stage.label;
  $("plant-view").innerHTML = plantSVG(stage.key);
  $("plant-message").textContent = statusMessage();

  const days = Math.floor((Date.now() - state.bornAt) / 86400000);
  $("plant-age").textContent = `심은 지 ${days}일째 · 성장 포인트 ${Math.floor(state.growth)}`;

  setGauge("water", state.water);
  setGauge("sun", state.sun);
  setGauge("nutrient", state.nutrient);
  setGauge("health", state.health);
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

/* ---------- 행동 ---------- */

function act(kind) {
  applyElapsedTime();

  if (kind === "water") {
    state.water = clamp(state.water + 25);
    state.growth += 2;
  } else if (kind === "sun") {
    state.sun = clamp(state.sun + 25);
    state.growth += 2;
  } else if (kind === "fertilize") {
    state.nutrient = clamp(state.nutrient + 25);
    state.growth += 3;
  } else if (kind === "talk") {
    state.health = clamp(state.health + 3);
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
  $("naming-screen").classList.remove("hidden");
  $("main-screen").classList.add("hidden");
  $("plant-name-input").value = "";
  $("plant-name-input").focus();
}

function showMain() {
  $("naming-screen").classList.add("hidden");
  $("main-screen").classList.remove("hidden");
  render();
}

function startTick() {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(() => {
    if (!state) return;
    applyElapsedTime();
    render();
  }, TICK_MS);
}

/* ---------- 초기화 ---------- */

function init() {
  $("plant-seed-btn").addEventListener("click", () => {
    const name = $("plant-name-input").value.trim() || "초록이";
    state = newPlant(name);
    save();
    showMain();
    startTick();
  });

  $("plant-name-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("plant-seed-btn").click();
  });

  $("water-btn").addEventListener("click", () => act("water"));
  $("sun-btn").addEventListener("click", () => act("sun"));
  $("fertilize-btn").addEventListener("click", () => act("fertilize"));
  $("talk-btn").addEventListener("click", () => act("talk"));

  $("reset-btn").addEventListener("click", () => {
    if (confirm("정말 새 식물을 심을까요? 지금 식물은 사라져요.")) {
      localStorage.removeItem(STORAGE_KEY);
      state = null;
      if (tickTimer) clearInterval(tickTimer);
      showNaming();
    }
  });

  state = load();
  if (state) {
    applyElapsedTime();
    showMain();
    startTick();
  } else {
    showNaming();
  }
}

init();
