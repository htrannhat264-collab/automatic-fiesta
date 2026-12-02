'use strict';

/**
 * @fileoverview taixiu-ai-v14.0-ultra-max.js — Hệ thống dự đoán Tài Xỉu AI (ULTRA MAX 5.0)
 * @description
 *   - v14.0: 33+ MODEL + ENSEMBLE + META-LEARNER + BACKTEST + CALIBRATION
 *   - Learning động 8 mốc: 3/10/25/50/100/250/500/1000 phiên
 *   - 7 môi trường: random, streak, alternating, trend, mixed, chaotic, cyclic
 *   - Giữ NGUYÊN 100% JSON schema: { phien, ketQua, tong, phienDoan, duDoan, tiLe }
 *   - Sunwin: DISABLED (không xoá – user tự bật)
 *
 * @author   @tranhoang2286 (v14.0 ultra max)
 * @version  14.0.0
 */

// ═══════════════════════════════════════════════════════════
// MODULE IMPORTS
// ═══════════════════════════════════════════════════════════
const path = require('path');
const os   = require('os');
const fs   = require('fs');

function loadMod(name) {
  try { return require(name); }
  catch (_) {
    console.error(`[BOOT] Thiếu "${name}". Chạy: npm install express axios ws`);
    process.exit(1);
  }
}

const express   = loadMod('express');
const axios     = loadMod('axios');
const WebSocket = loadMod('ws');

// ═══════════════════════════════════════════════════════════
// CẤU HÌNH
// ═══════════════════════════════════════════════════════════
const PORT        = Number(process.env.PORT) || 8080;
const HOST        = process.env.HOST || '0.0.0.0';
const MAX_HISTORY = 200;

function resolveDataDir() {
  const candidates = [process.cwd(), __dirname, os.tmpdir()];
  for (const base of candidates) {
    try {
      const dir = path.join(base, 'data_store');
      fs.mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, `.probe_${process.pid}`);
      fs.writeFileSync(tmp, 'ok'); fs.unlinkSync(tmp);
      return dir;
    } catch (_) {}
  }
  return os.tmpdir();
}

const DATA_DIR            = resolveDataDir();
const PATTERN_10_FILE     = path.join(DATA_DIR, 'pattern_10.json');
const HISTORY_DUDOAN_FILE = path.join(DATA_DIR, 'history_dudoan.json');
const LEARNING_FILE       = path.join(DATA_DIR, 'learning_history.json');
const CAU_MEMORY_FILE     = path.join(DATA_DIR, 'cau_memory.json');
const LC79_MD5_FILE       = path.join(DATA_DIR, 'lc79_md5.json');
const LC79_HU_FILE        = path.join(DATA_DIR, 'lc79_hu.json');
const LAST_PRED_FILE      = path.join(DATA_DIR, 'last_prediction.json');
const SMART_LEARN_FILE    = path.join(DATA_DIR, 'smart_learn.json');
// v14 NEW FILES
const AI_MODEL_FILE       = path.join(DATA_DIR, 'ai_model_v14.json');
const ENSEMBLE_FILE       = path.join(DATA_DIR, 'ensemble_weights.json');
const META_LEARNER_FILE   = path.join(DATA_DIR, 'meta_learner.json');
const PATTERN_10_FULL_FILE= path.join(DATA_DIR, 'pattern_10_full.json');
const PRED_LEDGER_FILE    = path.join(DATA_DIR, 'prediction_ledger.json');

// ═══════════════════════════════════════════════════════════
// TIỆN ÍCH
// ═══════════════════════════════════════════════════════════
const log      = msg => console.log(`[${new Date().toISOString()}] ${msg}`);
const logError = (msg, err) => console.error(`[${new Date().toISOString()}] [ERR] ${msg}`, err?.message ?? err ?? '');

function loadJson(file, fallback) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (_) {}
  return fallback;
}

function saveJson(file, data) {
  try { fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); }
  catch (e) { logError('[saveJson]', e); }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ═══════════════════════════════════════════════════════════
// THAM SỐ
// ═══════════════════════════════════════════════════════════
const ANTI_LOSS = Object.freeze({
  MAX_CONSECUTIVE_LOSS : 2,
  FORCE_REVERSE_AT     : 2,
  MIN_CONFIDENCE       : 50,
  MAX_CONFIDENCE       : 92,
  HARD_STOP_AT         : 2,
  WEAK_SIGNAL_CONF     : 50,
  COOLDOWN_PHIEN       : 2,
});

const ANTI_LOSS_V2 = Object.freeze({
  ENABLED              : true,
  CONFIDENCE_FLOOR_BY_LOSS : { 0: 50, 1: 58, 2: 65, 3: 72, 4: 80 },
  CROSS_CHECK_PENALTY  : 12,
  CONFLICT_BALANCE_THRESHOLD: 0.05,
  CAU_MAX_LENGTH       : 8,
  GATE1_MIN_CAU_LEN    : 3,
  GATE3_TAI_THRESHOLD  : 13,
  GATE3_XIU_THRESHOLD  : 8,
  BOOK_MIN_SAMPLE      : 20,
  BOOK_MIN_CONFIDENCE  : 58,
  BOOK_LONG_STREAK_THRESHOLD: 6,
  BOOK_PRIORITY        : 18,
});

const ANTI_STREAK_V13 = Object.freeze({
  HARD_LOCK_AFTER_LOSS : 2,
  LOCK_DURATION        : 3,
  FORCE_CONFIDENCE     : 85,
  POST_UNLOCK_VERIFY   : 1,
});

const ANTI_STREAK_V14 = Object.freeze({
  META_LOCK_LOSS_RATE  : 0.60,
  META_LOCK_WINDOW     : 10,
  META_LOCK_COOLDOWN   : 5,
  GLOBAL_RESET_LOSS_RATE: 0.55,
  GLOBAL_RESET_WINDOW  : 20,
  MARTINGALE_THRESHOLD : 3,
  MARTINGALE_CONF      : 80,
  DYNAMIC_STOP_AFTER   : 2,
});

const BOOK_V13 = Object.freeze({
  VERIFY_MIN_SAMPLE    : 10,
  VERIFY_MIN_PROB      : 0.45,
  PRIORITY_OVERRIDE_N  : 30,
  PRIORITY_MIN_CONF    : 62,
});

const SMART_LEARN = Object.freeze({
  ENABLED              : true,
  PATTERN_ORDERS       : [1, 2, 3, 4, 5, 6, 7, 8, 9],
  DECAY_FACTOR         : 0.98,
  MIN_SAMPLES          : 5,
  CONFIDENCE_THRESHOLD : 0.55,
  WEIGHT_BOOST         : 1.5,
  WEIGHT_PENALTY       : 0.7,
  MAX_WEIGHT           : 3.0,
  MIN_WEIGHT           : 0.3,
  CALIBRATION_SAMPLES  : 20,
});

// ═══════════════════════════════════════════════════════════
// v14: DYNAMIC LEARNING CONFIG (8 MỐC)
// ═══════════════════════════════════════════════════════════
const LEARNING_LEVELS = Object.freeze([
  { min: 0,    mode: 'IDLE',        floor: 0,  label: '⏸ Chưa có data' },
  { min: 3,    mode: 'WEAK',        floor: 45, label: '🐣 WEAK (3+)' },
  { min: 10,   mode: 'BASIC',       floor: 50, label: '📗 BASIC (10+)' },
  { min: 25,   mode: 'STANDARD',    floor: 55, label: '📘 STANDARD (25+)' },
  { min: 50,   mode: 'ADVANCED',    floor: 60, label: '📙 ADVANCED (50+)' },
  { min: 100,  mode: 'EXPERT',      floor: 65, label: '🎓 EXPERT (100+)' },
  { min: 250,  mode: 'MASTER',      floor: 70, label: '🏆 MASTER (250+)' },
  { min: 500,  mode: 'GRANDMASTER', floor: 75, label: '👑 GRANDMASTER (500+)' },
  { min: 1000, mode: 'LEGENDARY',   floor: 78, label: '🔥 LEGENDARY (1000+)' },
]);

const LEARNING_CONFIG = Object.freeze({
  MIN_HISTORY_TO_PREDICT : 3,  // v14: hạ xuống 3
  MIN_HISTORY_FULL       : 50,
  WARMUP_CONFIDENCE      : 45,
  MIN_TRUST_CONFIDENCE   : 55,
});

const ENVIRONMENT_CONFIG = Object.freeze({
  RANDOM_ENTROPY_THRESHOLD : 0.93,
  CHAOTIC_ENTROPY          : 0.95,
  CHAOTIC_ALT_MAX          : 0.40,
  TREND_MIN_PERCENT        : 0.65,
  ALT_MIN_PERCENT          : 0.70,
  STREAK_MIN_LENGTH        : 4,
  ENV_LOOKBACK             : 20,
});

const ENSEMBLE_CONFIG = Object.freeze({
  WEIGHT_BOOST_WIN   : 1.03,
  WEIGHT_PENALTY_LOSS: 0.94,
  MAX_WEIGHT         : 5.0,
  MIN_WEIGHT         : 0.10,
  DECAY_FACTOR       : 0.98,
  ANTI_OVERFIT_STREAK: 8,   // đúng 8/10 → giảm 20%
  ANTI_OVERFIT_PENALTY: 0.8,
});

const META_LEARNER_CONFIG = Object.freeze({
  LEARNING_RATE     : 0.01,
  L2_REG            : 0.001,
  MIN_SAMPLES_TRAIN : 20,
  MAX_COEF_MAGNITUDE: 5.0,
});

const BACKTEST_CONFIG = Object.freeze({
  RUN_EVERY_N_SAMPLES : 50,
  WINDOW_SIZE         : 500,
  MIN_WINDOWS         : 20,
  MIN_HISTORY         : 100,
});

const CALIBRATION_CONFIG = Object.freeze({
  BUCKET_SIZE      : 10,   // 50-60, 60-70...
  MIN_SAMPLES      : 20,
  RECALIBRATE_EVERY: 20,
});

// ═══════════════════════════════════════════════════════════
// STORES
// ═══════════════════════════════════════════════════════════
let CAU_MEMORY = loadJson(CAU_MEMORY_FILE, {});

let SMART_LEARN_STORE = loadJson(SMART_LEARN_FILE, {
  patterns: {},
  calibration: {},
  totalLearned: 0,
  lastDecay: Date.now(),
});

function saveSmartLearn() { saveJson(SMART_LEARN_FILE, SMART_LEARN_STORE); }

// v14: ENSEMBLE WEIGHTS
let ENSEMBLE_STORE = loadJson(ENSEMBLE_FILE, {});

function ensureEnsembleModel(name) {
  if (!ENSEMBLE_STORE[name]) {
    ENSEMBLE_STORE[name] = { weight: 1.0, wins: 0, losses: 0, streak: 0, lastUpdate: Date.now() };
  }
  return ENSEMBLE_STORE[name];
}

function saveEnsemble() { saveJson(ENSEMBLE_FILE, ENSEMBLE_STORE); }

// v14: META-LEARNER
let META_LEARNER_STORE = loadJson(META_LEARNER_FILE, {
  coef: [],            // [bias, w1, w2, ..., wN]
  samples: 0,
  lastTrainedAt: 0,
});

function saveMetaLearner() { saveJson(META_LEARNER_FILE, META_LEARNER_STORE); }

// v14: AI MODEL
let AI_MODEL_STORE = loadJson(AI_MODEL_FILE, {
  version: '14.0',
  trainedAt: 0,
  totalSamples: 0,
  metaCoef: [],
  calibration: { platt_a: 1.0, platt_b: 0.0 },
  regime: 'mixed',
  blacklist: {},
  stats: { winRate: 0, maxWinStreak: 0, maxLossStreak: 0, byModel: {} },
});

function saveAiModel() { saveJson(AI_MODEL_FILE, AI_MODEL_STORE); }

// v14: PATTERN_10_FULL
let PATTERN_10_FULL_STORE = loadJson(PATTERN_10_FULL_FILE, {
  windows: { '10': '', '20': '', '50': '', '100': '' },
  matchStats: {},
  lastUpdate: 0,
});

function savePattern10Full() { saveJson(PATTERN_10_FULL_FILE, PATTERN_10_FULL_STORE); }

// v14: PREDICTION LEDGER
let PRED_LEDGER = loadJson(PRED_LEDGER_FILE, []);

function savePredLedger() {
  if (PRED_LEDGER.length > 2000) PRED_LEDGER.length = 2000;
  saveJson(PRED_LEDGER_FILE, PRED_LEDGER);
}

// ═══════════════════════════════════════════════════════════
// SMART LEARN FUNCTIONS (giữ nguyên v13.3)
// ═══════════════════════════════════════════════════════════
function applyDecay() {
  const now = Date.now();
  const days = (now - SMART_LEARN_STORE.lastDecay) / (24 * 60 * 60 * 1000);
  if (days < 1) return;
  const decay = Math.pow(SMART_LEARN.DECAY_FACTOR, days);
  for (const p of Object.values(SMART_LEARN_STORE.patterns)) {
    p.weight = Math.max(SMART_LEARN.MIN_WEIGHT, p.weight * decay);
  }
  SMART_LEARN_STORE.lastDecay = now;
}

function learnPatternsFromHistory(historyArr) {
  if (!historyArr || historyArr.length < 5) return 0;
  applyDecay();
  const rev = historyArr.slice().reverse();
  let learned = 0;

  for (const order of SMART_LEARN.PATTERN_ORDERS) {
    for (let i = 0; i < rev.length - order; i++) {
      const pattern = rev.slice(i, i + order).join('');
      const next = rev[i + order];
      if (!next) continue;
      if (!SMART_LEARN_STORE.patterns[pattern]) {
        SMART_LEARN_STORE.patterns[pattern] = {
          T: 0, X: 0, count: 0, weight: 1.0,
          lastUsed: Date.now(), createdAt: Date.now(),
        };
      }
      const p = SMART_LEARN_STORE.patterns[pattern];
      p[next]++;
      p.count++;
      p.lastUsed = Date.now();
      learned++;
    }
  }

  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  for (const [key, p] of Object.entries(SMART_LEARN_STORE.patterns)) {
    if (p.lastUsed < cutoff || p.count < 2) delete SMART_LEARN_STORE.patterns[key];
  }

  SMART_LEARN_STORE.totalLearned += learned;
  SMART_LEARN_STORE.lastDecay = Date.now();
  saveSmartLearn();
  return learned;
}

function predictFromSmartLearn(historyArr) {
  if (!historyArr || historyArr.length < 3) return { detected: false };

  let bestSignal = null;
  let bestScore = 0;

  for (const order of SMART_LEARN.PATTERN_ORDERS) {
    if (order > historyArr.length - 1) continue;
    const pattern = historyArr.slice(0, order).reverse().join('');
    const p = SMART_LEARN_STORE.patterns[pattern];
    if (!p || p.count < SMART_LEARN.MIN_SAMPLES) continue;

    const tRate = p.T / p.count;
    const xRate = p.X / p.count;
    const maxRate = Math.max(tRate, xRate);
    if (maxRate < SMART_LEARN.CONFIDENCE_THRESHOLD) continue;

    const pred = tRate >= xRate ? 'Tài' : 'Xỉu';
    const score = maxRate * p.weight * order;
    if (score > bestScore) {
      bestScore = score;
      bestSignal = {
        detected: true,
        prediction: pred,
        confidence: clamp(Math.round(50 + maxRate * 45), 55, 92),
        priority: 17,
        weight: p.weight,
        order, pattern,
        sampleSize: p.count,
        tRate: (tRate * 100).toFixed(1),
        xRate: (xRate * 100).toFixed(1),
        smartWeight: p.weight.toFixed(2),
        name: `SmartLearn bậc ${order} [${pattern}] → ${pred} (${(maxRate*100).toFixed(1)}%, w=${p.weight.toFixed(2)})`,
        patternId: 'smart_learn',
        modelId: `smart_learn_${order}`,
      };
    }
  }
  return bestSignal || { detected: false };
}

function updatePatternWeight(pattern, predicted, actual) {
  const p = SMART_LEARN_STORE.patterns[pattern];
  if (!p) return;
  if (predicted === actual) {
    p.weight = Math.min(SMART_LEARN.MAX_WEIGHT, p.weight * SMART_LEARN.WEIGHT_BOOST);
    log(`[SMART-LEARN] ✅ Pattern [${pattern}] ĐÚNG → weight ${p.weight.toFixed(2)}`);
  } else {
    p.weight = Math.max(SMART_LEARN.MIN_WEIGHT, p.weight * SMART_LEARN.WEIGHT_PENALTY);
    log(`[SMART-LEARN] ❌ Pattern [${pattern}] SAI → weight ${p.weight.toFixed(2)}`);
  }
  p.lastUsed = Date.now();
  saveSmartLearn();
}

function calibrateConfidence(cauType, baseConf) {
  if (!cauType) return baseConf;
  const cal = SMART_LEARN_STORE.calibration[cauType];
  if (!cal || cal.predicted < SMART_LEARN.CALIBRATION_SAMPLES) return baseConf;
  const actualWinRate = cal.correct / cal.predicted;
  const adjustment = (actualWinRate - 0.5) * 40;
  return clamp(Math.round(baseConf + adjustment), 50, 95);
}

function updateCalibration(cauType, isCorrect) {
  if (!cauType) return;
  if (!SMART_LEARN_STORE.calibration[cauType]) {
    SMART_LEARN_STORE.calibration[cauType] = { predicted: 0, correct: 0 };
  }
  const cal = SMART_LEARN_STORE.calibration[cauType];
  cal.predicted++;
  if (isCorrect) cal.correct++;
  saveSmartLearn();
}

// ═══════════════════════════════════════════════════════════
// v14: ENSEMBLE WEIGHT UPDATE
// ═══════════════════════════════════════════════════════════
function updateEnsembleWeights(modelId, isCorrect) {
  const m = ensureEnsembleModel(modelId);
  if (isCorrect) {
    m.wins++;
    m.streak = m.streak >= 0 ? m.streak + 1 : 1;
    m.weight = Math.min(ENSEMBLE_CONFIG.MAX_WEIGHT, m.weight * ENSEMBLE_CONFIG.WEIGHT_BOOST_WIN);
    if (m.streak >= ENSEMBLE_CONFIG.ANTI_OVERFIT_STREAK) {
      m.weight *= ENSEMBLE_CONFIG.ANTI_OVERFIT_PENALTY;
      log(`[v14][ENSEMBLE] ⚠ Anti-overfit: ${modelId} đúng ${m.streak} → giảm weight 20%`);
      m.streak = 0;
    }
  } else {
    m.losses++;
    m.streak = m.streak <= 0 ? m.streak - 1 : -1;
    m.weight = Math.max(ENSEMBLE_CONFIG.MIN_WEIGHT, m.weight * ENSEMBLE_CONFIG.WEIGHT_PENALTY_LOSS);
  }
  m.lastUpdate = Date.now();
  saveEnsemble();
}

function getEnsembleWeight(modelId) {
  return ensureEnsembleModel(modelId).weight;
}

function decayEnsembleWeights() {
  const now = Date.now();
  let changed = 0;
  for (const m of Object.values(ENSEMBLE_STORE)) {
    const days = (now - (m.lastUpdate || now)) / (24 * 60 * 60 * 1000);
    if (days >= 1) {
      m.weight = Math.max(ENSEMBLE_CONFIG.MIN_WEIGHT, m.weight * Math.pow(ENSEMBLE_CONFIG.DECAY_FACTOR, days));
      changed++;
    }
  }
  if (changed > 0) saveEnsemble();
}

function resetAllEnsembleWeights() {
  for (const [k, m] of Object.entries(ENSEMBLE_STORE)) {
    m.weight = 1.0;
    m.streak = 0;
  }
  saveEnsemble();
  log(`[v14][ENSEMBLE] 🔄 GLOBAL RESET toàn bộ weight về 1.0`);
}

// ═══════════════════════════════════════════════════════════
// v14: DYNAMIC LEARNING STATUS
// ═══════════════════════════════════════════════════════════
function getLearningLevel(historyLength) {
  let level = LEARNING_LEVELS[0];
  for (const lv of LEARNING_LEVELS) {
    if (historyLength >= lv.min) level = lv;
  }
  return level;
}

function checkLearningStatus(historyLength) {
  const level = getLearningLevel(historyLength);
  const canPredict = historyLength >= LEARNING_CONFIG.MIN_HISTORY_TO_PREDICT;

  if (!canPredict) {
    return {
      canPredict: false,
      phase: 'warmup',
      mode: 'IDLE',
      learned: historyLength,
      needed: LEARNING_CONFIG.MIN_HISTORY_TO_PREDICT,
      remaining: LEARNING_CONFIG.MIN_HISTORY_TO_PREDICT - historyLength,
      progress: Math.round((historyLength / LEARNING_CONFIG.MIN_HISTORY_TO_PREDICT) * 100),
      label: `🧠 CẦN THÊM ${LEARNING_CONFIG.MIN_HISTORY_TO_PREDICT - historyLength} phiên (${historyLength}/3)`,
      confFloor: 0,
    };
  }

  log(`[LEARN-L${level.mode}] mode=${level.mode} conf_floor=${level.floor} samples=${historyLength}`);

  return {
    canPredict: true,
    phase: level.mode === 'LEGENDARY' ? 'ready' : 'learning',
    mode: level.mode,
    learned: historyLength,
    needed: level.min,
    remaining: 0,
    progress: 100,
    confFloor: level.floor,
    label: level.label,
    trustLevel: level.mode === 'LEGENDARY' || level.mode === 'GRANDMASTER' ? 'high'
              : level.mode === 'MASTER' || level.mode === 'EXPERT' ? 'medium-high'
              : 'medium',
  };
}

// ═══════════════════════════════════════════════════════════
// v14: ENVIRONMENT DETECTOR (7 môi trường)
// ═══════════════════════════════════════════════════════════
function detectEnvironment(results) {
  if (!results || results.length < 3) {
    return {
      type: 'unknown', confidence: 0,
      reason: 'Chưa đủ data để nhận diện',
      details: { historyLength: results?.length || 0 },
      allowed_models: [], blocked_models: [],
    };
  }

  const lookback = Math.min(ENVIRONMENT_CONFIG.ENV_LOOKBACK, results.length);
  const window = results.slice(0, lookback);
  const entropy = calcEntropy(window, lookback);
  const tCount = window.filter(r => r === 'Tài').length;
  const xCount = window.length - tCount;
  const tPercent = tCount / window.length;
  const xPercent = xCount / window.length;

  let changes = 0;
  for (let i = 1; i < window.length; i++) if (window[i] !== window[i - 1]) changes++;
  const altRate = window.length > 1 ? changes / (window.length - 1) : 0;

  let maxStreak = 1, curStreak = 1;
  for (let i = 1; i < window.length; i++) {
    if (window[i] === window[i - 1]) { curStreak++; maxStreak = Math.max(maxStreak, curStreak); }
    else curStreak = 1;
  }

  // v14: CHAOTIC
  if (entropy > ENVIRONMENT_CONFIG.CHAOTIC_ENTROPY && altRate < ENVIRONMENT_CONFIG.CHAOTIC_ALT_MAX) {
    return {
      type: 'chaotic', confidence: 25,
      reason: `Hỗn loạn (entropy=${entropy.toFixed(2)}, alt=${(altRate*100).toFixed(0)}%)`,
      trustLevel: 'very-low',
      details: { entropy, tCount, xCount, maxStreak, altRate },
      advice: '🌀 Môi trường hỗn loạn — giảm tin cậy',
      allowed_models: ['history_bias', 'kelly', 'bayesian'],
      blocked_models: ['markov_1', 'markov_2', 'smart_learn_1', 'cau_rong', 'cau_bet'],
    };
  }

  // v14: CYCLIC (FFT)
  const fftPeriod = detectFFTPeriod(window);
  if (fftPeriod >= 3 && fftPeriod <= 7) {
    return {
      type: 'cyclic', confidence: 65,
      reason: `Phát hiện chu kỳ ${fftPeriod}`,
      trustLevel: 'medium-high',
      period: fftPeriod,
      details: { entropy, tCount, xCount, maxStreak, altRate },
      advice: `🔁 Chu kỳ ${fftPeriod} — dựa vào pattern cycle`,
      allowed_models: ['pattern_10_match', 'cau_tuan_hoan', 'markov_3', 'markov_4'],
      blocked_models: ['markov_1'],
    };
  }

  if (entropy > ENVIRONMENT_CONFIG.RANDOM_ENTROPY_THRESHOLD) {
    return {
      type: 'random', confidence: 30,
      reason: `Entropy cao ${entropy.toFixed(3)} → random`,
      trustLevel: 'low',
      details: { entropy, tCount, xCount, maxStreak, altRate },
      advice: '⚠ Random — thận trọng',
      allowed_models: ['history_bias', 'kelly'],
      blocked_models: ['markov_1', 'markov_2', 'markov_3', 'cau_rong', 'cau_bet', 'cau_22', 'cau_33'],
    };
  }

  if (maxStreak >= ENVIRONMENT_CONFIG.STREAK_MIN_LENGTH) {
    const streakChar = window[0];
    return {
      type: 'streak', confidence: 70,
      reason: `Cầu bệt ${maxStreak} ${streakChar}`,
      trustLevel: 'high',
      streakLength: maxStreak, streakChar,
      details: { entropy, tCount, xCount, maxStreak, altRate },
      advice: maxStreak >= 6 ? '⚡ Bệt dài → BẺ' : '📈 Bệt ngắn → tiếp',
      allowed_models: ['cau_rong', 'cau_bet', 'book_long_streak', 'streak_breaker'],
      blocked_models: ['cau_dao', 'alternation_detector'],
    };
  }

  if (altRate >= ENVIRONMENT_CONFIG.ALT_MIN_PERCENT) {
    return {
      type: 'alternating', confidence: 75,
      reason: `Cầu đảo 1-1 (${(altRate * 100).toFixed(1)}%)`,
      trustLevel: 'high',
      altRate: (altRate * 100).toFixed(1),
      details: { entropy, tCount, xCount, maxStreak, altRate },
      advice: '🔄 Cầu đảo → ngược kết quả trước',
      allowed_models: ['cau_dao', 'alternation_detector', 'markov_2'],
      blocked_models: ['cau_rong', 'cau_bet'],
    };
  }

  const maxPercent = Math.max(tPercent, xPercent);
  if (maxPercent >= ENVIRONMENT_CONFIG.TREND_MIN_PERCENT) {
    const trendSide = tPercent > xPercent ? 'Tài' : 'Xỉu';
    return {
      type: 'trend', confidence: 65,
      reason: `Xu hướng ${trendSide} ${(maxPercent * 100).toFixed(1)}%`,
      trustLevel: 'medium-high',
      trendSide, trendPercent: (maxPercent * 100).toFixed(1),
      details: { entropy, tCount, xCount, maxStreak, altRate },
      advice: `📊 Xu hướng ${trendSide} → theo`,
      allowed_models: ['history_bias', 'momentum', 'markov_3', 'markov_4'],
      blocked_models: ['cau_dao'],
    };
  }

  return {
    type: 'mixed', confidence: 45,
    reason: `Hỗn hợp (entropy=${entropy.toFixed(2)})`,
    trustLevel: 'medium',
    details: { entropy, tCount, xCount, maxStreak, altRate },
    advice: '⚖️ Cân bằng — chờ tín hiệu',
    allowed_models: ['markov_2', 'markov_3', 'smart_learn_2', 'smart_learn_3', 'bayesian'],
    blocked_models: [],
  };
}

// v14: FFT-like period detector (đơn giản hoá)
function detectFFTPeriod(results) {
  if (!results || results.length < 12) return 0;
  const nums = results.slice(0, 20).map(r => r === 'Tài' ? 1 : -1);
  let bestPeriod = 0, bestScore = 0;
  for (let period = 3; period <= 7; period++) {
    let matches = 0, total = 0;
    for (let i = period; i < nums.length; i++) {
      total++;
      if (nums[i] === nums[i - period]) matches++;
    }
    const score = total > 0 ? matches / total : 0;
    if (score > 0.6 && score > bestScore) { bestScore = score; bestPeriod = period; }
  }
  return bestPeriod;
}

// ═══════════════════════════════════════════════════════════
// CẦU MEMORY (giữ nguyên v13.3)
// ═══════════════════════════════════════════════════════════
function makeCauSignature(results, type) {
  const window = results.slice(0, 6).map(r => r === 'Tài' ? 'T' : 'X').join('');
  return `${type}:${window}`;
}

function learnCau(signature, predicted, actual, cauInfo) {
  if (!signature) return;
  if (!CAU_MEMORY[signature]) {
    CAU_MEMORY[signature] = {
      type: cauInfo?.type || 'unknown', name: cauInfo?.name || '',
      correct: 0, wrong: 0, consecutiveWrong: 0,
      lastUpdated: Date.now(), lastPredicted: null, lastActual: null,
    };
  }
  const m = CAU_MEMORY[signature];
  if (predicted === actual) { m.correct++; m.consecutiveWrong = 0; }
  else { m.wrong++; m.consecutiveWrong = (m.consecutiveWrong || 0) + 1; }
  m.lastPredicted = predicted; m.lastActual = actual; m.lastUpdated = Date.now();

  const keys = Object.keys(CAU_MEMORY);
  if (keys.length > 500) {
    const sorted = keys.sort((a, b) => (CAU_MEMORY[a].lastUpdated || 0) - (CAU_MEMORY[b].lastUpdated || 0));
    for (let i = 0; i < 100; i++) delete CAU_MEMORY[sorted[i]];
  }
  saveJson(CAU_MEMORY_FILE, CAU_MEMORY);
}

function checkCauMemory(signature) {
  const m = CAU_MEMORY[signature];
  if (!m) return { shouldReverse: false, reverseTo: null, reason: 'Chưa có', stats: null, strength: 0 };
  const total = m.correct + m.wrong;
  const winRate = total > 0 ? m.correct / total : 0;
  const consecWrong = m.consecutiveWrong || 0;

  if (consecWrong >= 2) {
    const reverseTo = m.lastPredicted === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      shouldReverse: true, reverseTo,
      reason: `Cầu ${m.type} SAI ${consecWrong} lần liên tiếp → ĐẢO sang ${reverseTo}`,
      stats: { total, correct: m.correct, wrong: m.wrong, winRate: (winRate * 100).toFixed(1), consecWrong },
      strength: 3,
    };
  }
  if (m.lastPredicted && m.lastActual && m.lastPredicted !== m.lastActual) {
    const reverseTo = m.lastPredicted === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      shouldReverse: true, reverseTo,
      reason: `Cầu ${m.type} lần trước SAI → ĐẢO sang ${reverseTo}`,
      stats: { total, correct: m.correct, wrong: m.wrong, winRate: (winRate * 100).toFixed(1), consecWrong },
      strength: 1,
    };
  }
  if (total >= 3 && winRate < 0.4) {
    const reverseTo = m.lastPredicted === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      shouldReverse: true, reverseTo,
      reason: `Cầu ${m.type} winRate ${(winRate * 100).toFixed(1)}% → ĐẢO`,
      stats: { total, correct: m.correct, wrong: m.wrong, winRate: (winRate * 100).toFixed(1), consecWrong },
      strength: 2,
    };
  }
  return {
    shouldReverse: false, reverseTo: null,
    reason: `Cầu ${m.type} winRate ${(winRate * 100).toFixed(1)}% → giữ nguyên`,
    stats: { total, correct: m.correct, wrong: m.wrong, winRate: (winRate * 100).toFixed(1), consecWrong },
    strength: 0,
  };
}

// ═══════════════════════════════════════════════════════════
// DAILY TRACKER (giữ nguyên)
// ═══════════════════════════════════════════════════════════
const DAILY_TRACKER = { date: new Date().toDateString(), totalLoss: 0, totalWin: 0 };

function checkDailyReset() {
  const today = new Date().toDateString();
  if (DAILY_TRACKER.date !== today) {
    DAILY_TRACKER.date = today;
    DAILY_TRACKER.totalLoss = 0;
    DAILY_TRACKER.totalWin = 0;
  }
}

function updateDailyTracker(isCorrect) {
  checkDailyReset();
  if (isCorrect) DAILY_TRACKER.totalWin++; else DAILY_TRACKER.totalLoss++;
}

// ═══════════════════════════════════════════════════════════
// DATA STORE
// ═══════════════════════════════════════════════════════════
const GAME_STATUS = {
  '68gb': true, '789club': true, 'b52': true, 'betvip': true,
  'hitclub': true, 'lc79': true, 'luck8': true, 'rikvip': true,
  'sumclub': true,
  'sunwin': false, // v14: DISABLED — không xoá worker, user tự bật
};

const DATA_STORE = {
  '68gb'  : { hu: [], md5: [] },
  '789club': { live: [], minigame: [] },
  'b52'   : { hu: [], md5: [] },
  'betvip': { hu: [], md5: [] },
  'hitclub': { hu: [], md5: [] },
  'lc79'  : { hu: [], md5: [] },
  'luck8' : { txhu: [], txmd5: [], tx3p: [] },
  'rikvip': { hu: [], md5: [] },
  'sumclub': { hu: [], md5: [] },
  'sunwin': { main: [] },
};

let PATTERN_10_STORE     = loadJson(PATTERN_10_FILE, { pattern_10: [] });
let HISTORY_DUDOAN_STORE = loadJson(HISTORY_DUDOAN_FILE, []);
let LEARNING_STORE       = loadJson(LEARNING_FILE, []);

// ═══════════════════════════════════════════════════════════
// MIGRATION (giữ nguyên)
// ═══════════════════════════════════════════════════════════
(function migrate() {
  let migrated = 0, normalized = 0;
  for (const rec of HISTORY_DUDOAN_STORE) {
    if (rec.phien_du_doan == null) rec.phien_du_doan = rec.Phien_nay ?? rec.phien_truoc ?? null;
    if (rec.du_doan == null)       rec.du_doan       = rec.Du_doan ?? null;
    if (rec.ket_qua_thuc == null)  rec.ket_qua_thuc  = rec.result ?? null;
    if (rec.do_tin_cay == null)    rec.do_tin_cay    = rec.Do_tin_cay ?? 50;
    if (rec.game == null)          rec.game          = 'unknown';
    normalized++;
    if (!rec.dung_sai) {
      const r = rec.ket_qua_thuc, d = rec.du_doan;
      if (r && d) { rec.dung_sai = (r === d) ? 'ĐÚNG' : 'SAI'; migrated++; }
      else if (rec.Trang_thai) {
        if (rec.Trang_thai.includes('✅')) rec.dung_sai = 'ĐÚNG';
        else if (rec.Trang_thai.includes('❌') || rec.Trang_thai.includes('DITMEMAY')) rec.dung_sai = 'SAI';
        migrated++;
      }
    }
  }
  if (migrated > 0 || normalized > 0) {
    saveJson(HISTORY_DUDOAN_FILE, HISTORY_DUDOAN_STORE);
    console.log(`[MIGRATE] ${normalized} record, ${migrated} dung_sai`);
  }
})();

// ═══════════════════════════════════════════════════════════
// BOOK STORE (giữ nguyên)
// ═══════════════════════════════════════════════════════════
let LC79_MD5_BOOK = loadJson(LC79_MD5_FILE, null);
let LC79_HU_BOOK  = loadJson(LC79_HU_FILE,  null);

function buildBookFromHistory(historyArr, maxOrder = 9) {
  if (!historyArr || historyArr.length < 20) return null;
  const book = {};
  const rev = historyArr.slice().reverse();
  for (let order = 1; order <= maxOrder; order++) {
    for (let i = 0; i < rev.length - order; i++) {
      const pattern = rev.slice(i, i + order).join('');
      const next = rev[i + order];
      if (!book[pattern]) book[pattern] = { T: 0, X: 0, count: 0 };
      book[pattern][next]++;
      book[pattern].count++;
    }
  }
  return book;
}

function loadLc79Book(table) {
  const book = table === 'md5' ? LC79_MD5_BOOK : table === 'hu' ? LC79_HU_BOOK : null;
  if (book?.book) return book;
  const arr = DATA_STORE['lc79']?.[table];
  if (arr && arr.length >= 30) {
    const historyArr = arr.map(d => {
      const kq = d.ket_qua || d.Ket_qua;
      return kq === 'Tài' ? 'T' : kq === 'Xỉu' ? 'X' : null;
    }).filter(Boolean);
    if (historyArr.length >= 20) {
      const builtBook = buildBookFromHistory(historyArr, 9);
      if (builtBook) {
        return { book: builtBook, history: historyArr, _autoBuilt: true };
      }
    }
  }
  return book;
}

function reloadLc79Book() {
  LC79_MD5_BOOK = loadJson(LC79_MD5_FILE, null);
  LC79_HU_BOOK  = loadJson(LC79_HU_FILE,  null);
  log(`[LC79] Book reloaded: md5=${LC79_MD5_BOOK?.book ? Object.keys(LC79_MD5_BOOK.book).length : 0}, hu=${LC79_HU_BOOK?.book ? Object.keys(LC79_HU_BOOK.book).length : 0}`);
}

// ═══════════════════════════════════════════════════════════
// BOOK PREDICTOR (giữ nguyên)
// ═══════════════════════════════════════════════════════════
function predictFromBook(historyArr, book) {
  if (!historyArr || historyArr.length < 3 || !book) return { detected: false };
  for (let order = Math.min(9, historyArr.length - 1); order >= 1; order--) {
    const pattern = historyArr.slice(0, order).reverse().join('');
    const entry = book[pattern];
    if (!entry || entry.count < ANTI_LOSS_V2.BOOK_MIN_SAMPLE) continue;
    const tCount = entry.T || 0, xCount = entry.X || 0;
    const total = entry.count || (tCount + xCount);
    if (total === 0) continue;
    const pT = tCount / total, pX = xCount / total;
    const prob = Math.max(pT, pX);
    const pred = pT >= pX ? 'Tài' : 'Xỉu';
    const conf = Math.round(55 + prob * 40);
    if (conf < ANTI_LOSS_V2.BOOK_MIN_CONFIDENCE) continue;
    return {
      detected: true, prediction: pred, confidence: clamp(conf, 55, 92),
      order, pattern, sampleSize: total,
      name: `Book Markov bậc ${order} [${pattern}] → ${pred} (${(prob * 100).toFixed(1)}%)`,
      patternId: 'book_markov',
      modelId: 'book_markov',
    };
  }
  return { detected: false };
}

function detectLongStreakFromBook(historyArr, book) {
  if (!historyArr || historyArr.length < 5) return { detected: false };
  const first = historyArr[0];
  let streak = 1;
  for (let i = 1; i < historyArr.length; i++) {
    if (historyArr[i] === first) streak++; else break;
  }
  if (streak < ANTI_LOSS_V2.BOOK_LONG_STREAK_THRESHOLD) return { detected: false };
  const pattern = first.repeat(Math.min(streak, 5));
  const entry = book?.[pattern];
  let breakProb = 0.5, sampleSize = 0;
  if (entry && entry.count > 0) {
    sampleSize = entry.count;
    const sameCount = entry[first === 'T' ? 'T' : 'X'] || 0;
    breakProb = 1 - (sameCount / entry.count);
  }
  const streakBoost = Math.min((streak - 5) * 0.08, 0.35);
  const finalProb = clamp(breakProb + streakBoost, 0.5, 0.95);
  const forceBreak = streak >= 8;
  if (finalProb < 0.55 && !forceBreak) return { detected: false };
  const pred = first === 'T' ? 'Xỉu' : 'Tài';
  const conf = Math.round(55 + finalProb * 35);
  return {
    detected: true, prediction: pred, confidence: clamp(conf, 55, 92),
    streak, streakChar: first, breakProb: (finalProb * 100).toFixed(1),
    sampleSize, forceBreak,
    name: `Cầu Bệt ${streak} ${first === 'T' ? 'Tài' : 'Xỉu'} → BẺ sang ${pred}`,
    patternId: 'book_long_streak',
    modelId: 'book_long_streak',
  };
}

function analyzeHistoryBias(historyArr) {
  if (!historyArr || historyArr.length < 20) return { detected: false };
  const tCount = historyArr.filter(x => x === 'T').length;
  const xCount = historyArr.length - tCount;
  const pT = tCount / historyArr.length, pX = xCount / historyArr.length;
  const maxP = Math.max(pT, pX);
  const biasSide = pT > pX ? 'Tài' : 'Xỉu';
  if (maxP < 0.58) return { detected: false };
  return {
    detected: true, prediction: biasSide,
    confidence: clamp(Math.round(50 + maxP * 40), 55, 78),
    biasSide, biasPct: (maxP * 100).toFixed(1),
    tCount, xCount, total: historyArr.length,
    name: `History Bias ${biasSide} ${(maxP * 100).toFixed(1)}% (${tCount}T/${xCount}X)`,
    patternId: 'book_history_bias',
    modelId: 'history_bias',
  };
}

// ═══════════════════════════════════════════════════════════
// ANTI-LOSS STATE (giữ nguyên v13.3)
// ═══════════════════════════════════════════════════════════
const ANTI_LOSS_STATE = new Map();

function getAntiLossState(key) {
  if (!ANTI_LOSS_STATE.has(key)) {
    ANTI_LOSS_STATE.set(key, {
      consecutiveLoss: 0, consecutiveWin: 0,
      forceReverseCooldown: 0, forceReverseCount: 0,
      recentResults: [],
      lastPrediction: null, lastActual: null,
      hardStopActive: false, hardStopCooldown: 0,
      hardStopConfirmWinsNeeded: 0,
      recoveryMode: false, recoveryWins: 0,
      lastPhien: null, lastCauType: null, cauBreakCount: 0,
      lastCauSignature: null, pendingSignature: null,
      antiStreakLock: false, antiStreakCooldown: 0,
      lastReverseAt: null, consecutiveCorrectAfterReverse: 0,
      needsVerify: false, pendingPattern: null,
      pendingModelIds: [],
      metaLockActive: false, metaLockCooldown: 0,
      totalPredictions: 0,
    });
  }
  return ANTI_LOSS_STATE.get(key);
}

function ensureV2Fields(s) {
  if (s.hardStopCooldown == null) s.hardStopCooldown = 0;
  if (s.hardStopConfirmWinsNeeded == null) s.hardStopConfirmWinsNeeded = 0;
  if (s.recoveryMode == null) s.recoveryMode = false;
  if (s.recoveryWins == null) s.recoveryWins = 0;
  if (s.lastCauType == null) s.lastCauType = null;
  if (s.cauBreakCount == null) s.cauBreakCount = 0;
  if (s.lastCauSignature == null) s.lastCauSignature = null;
  if (s.pendingSignature == null) s.pendingSignature = null;
  if (s.antiStreakLock == null) s.antiStreakLock = false;
  if (s.antiStreakCooldown == null) s.antiStreakCooldown = 0;
  if (s.lastReverseAt == null) s.lastReverseAt = null;
  if (s.consecutiveCorrectAfterReverse == null) s.consecutiveCorrectAfterReverse = 0;
  if (s.needsVerify == null) s.needsVerify = false;
  if (s.pendingPattern == null) s.pendingPattern = null;
  if (s.pendingModelIds == null) s.pendingModelIds = [];
  if (s.metaLockActive == null) s.metaLockActive = false;
  if (s.metaLockCooldown == null) s.metaLockCooldown = 0;
  if (s.totalPredictions == null) s.totalPredictions = 0;
}

// v14: Update anti-loss + ensemble + meta
function updateAntiLossState(key, predicted, actual, phien, usedModels = []) {
  const s = getAntiLossState(key);
  ensureV2Fields(s);
  const isCorrect = (predicted === actual);

  s.recentResults.push(isCorrect);
  if (s.recentResults.length > 30) s.recentResults.shift();
  s.lastPhien = phien;
  s.totalPredictions++;

  // v14: Update ensemble for each used model
  for (const mid of usedModels) {
    updateEnsembleWeights(mid, isCorrect);
  }

  if (s.pendingSignature) {
    learnCau(s.pendingSignature, predicted, actual, s.lastCauType);
    s.pendingSignature = null;
  }
  if (s.pendingPattern) {
    const predChar = predicted === 'Tài' ? 'T' : 'X';
    const actChar = actual === 'Tài' ? 'T' : 'X';
    updatePatternWeight(s.pendingPattern, predChar, actChar);
    s.pendingPattern = null;
  }
  if (s.lastCauType?.type) {
    updateCalibration(s.lastCauType.type, isCorrect);
  }

  if (isCorrect) {
    s.consecutiveLoss = 0; s.consecutiveWin++;
    s.hardStopActive = false;
    s.forceReverseCooldown = Math.max(0, s.forceReverseCooldown - 1);
    s.consecutiveCorrectAfterReverse++;

    if (s.antiStreakLock) {
      s.antiStreakCooldown = Math.max(0, s.antiStreakCooldown - 1);
      if (s.antiStreakCooldown === 0) {
        s.antiStreakLock = false;
        s.consecutiveLoss = 0;
        s.needsVerify = true;
        log(`[V14] ✅ ANTI-STREAK UNLOCK ${key}`);
      }
    }
    if (s.metaLockActive) {
      s.metaLockCooldown = Math.max(0, s.metaLockCooldown - 1);
      if (s.metaLockCooldown === 0) {
        s.metaLockActive = false;
        log(`[V14] ✅ META-LOCK UNLOCK ${key}`);
      }
    }
    if (s.recoveryMode) {
      s.recoveryWins++;
      if (s.recoveryWins >= s.hardStopConfirmWinsNeeded) {
        s.recoveryMode = false; s.recoveryWins = 0;
      }
    }
  } else {
    s.consecutiveWin = 0; s.consecutiveLoss++;
    s.consecutiveCorrectAfterReverse = 0;

    // v14 Tầng 2: META_LOCK
    const recent10 = s.recentResults.slice(-ANTI_STREAK_V14.META_LOCK_WINDOW);
    const lossRate10 = recent10.length >= 10
      ? recent10.filter(x => !x).length / recent10.length : 0;
    if (lossRate10 >= ANTI_STREAK_V14.META_LOCK_LOSS_RATE && !s.metaLockActive) {
      s.metaLockActive = true;
      s.metaLockCooldown = ANTI_STREAK_V14.META_LOCK_COOLDOWN;
      log(`[v14][META-LOCK] 🛑 ${key} lossRate10=${(lossRate10*100).toFixed(0)}% → cooldown ${s.metaLockCooldown}`);
    }

    // v14 Tầng 3: GLOBAL_RESET
    const recent20 = s.recentResults.slice(-ANTI_STREAK_V14.GLOBAL_RESET_WINDOW);
    const lossRate20 = recent20.length >= 20
      ? recent20.filter(x => !x).length / recent20.length : 0;
    if (lossRate20 >= ANTI_STREAK_V14.GLOBAL_RESET_LOSS_RATE) {
      resetAllEnsembleWeights();
      log(`[v14][GLOBAL-RESET] 💥 ${key} lossRate20=${(lossRate20*100).toFixed(0)}% → reset weights`);
    }

    if (s.consecutiveLoss >= ANTI_LOSS.HARD_STOP_AT) {
      s.hardStopActive = true;
      s.hardStopCooldown = 3;
      s.hardStopConfirmWinsNeeded = 2;
      s.antiStreakLock = true;
      s.antiStreakCooldown = ANTI_STREAK_V13.LOCK_DURATION;
      log(`[V14] 🛑 LOCK ${key} — SAI ${s.consecutiveLoss} LIÊN TIẾP`);
    }
  }

  s.lastPrediction = predicted; s.lastActual = actual;
  updateDailyTracker(isCorrect);

  // v14: Update meta-learner
  trainMetaLearner([predicted === 'Tài' ? 1 : 0], actual === 'Tài' ? 1 : 0);

  // v14: Ledger
  PRED_LEDGER.unshift({
    phien, predicted, actual, isCorrect,
    models: usedModels,
    timestamp: Date.now(),
  });
  savePredLedger();

  return isCorrect;
}

// ═══════════════════════════════════════════════════════════
// v14: META-LEARNER (logistic regression online)
// ═══════════════════════════════════════════════════════════
function trainMetaLearner(features, label) {
  if (!Array.isArray(features) || features.length === 0) return;
  const n = features.length + 1; // + bias
  if (META_LEARNER_STORE.coef.length !== n) {
    META_LEARNER_STORE.coef = new Array(n).fill(0);
  }

  // forward
  let z = META_LEARNER_STORE.coef[0];
  for (let i = 0; i < features.length; i++) z += META_LEARNER_STORE.coef[i + 1] * features[i];
  const pred = 1 / (1 + Math.exp(-z));

  // SGD step
  const lr = META_LEARNER_CONFIG.LEARNING_RATE;
  const err = pred - label;
  META_LEARNER_STORE.coef[0] -= lr * err;
  for (let i = 0; i < features.length; i++) {
    const grad = err * features[i] + META_LEARNER_CONFIG.L2_REG * META_LEARNER_STORE.coef[i + 1];
    META_LEARNER_STORE.coef[i + 1] = clamp(
      META_LEARNER_STORE.coef[i + 1] - lr * grad,
      -META_LEARNER_CONFIG.MAX_COEF_MAGNITUDE,
      META_LEARNER_CONFIG.MAX_COEF_MAGNITUDE
    );
  }

  META_LEARNER_STORE.samples++;
  META_LEARNER_STORE.lastTrainedAt = Date.now();
  saveMetaLearner();
}

function predictMetaLearner(features) {
  if (!META_LEARNER_STORE.coef.length) return 0.5;
  if (META_LEARNER_STORE.samples < META_LEARNER_CONFIG.MIN_SAMPLES_TRAIN) return 0.5;

  let z = META_LEARNER_STORE.coef[0] || 0;
  for (let i = 0; i < features.length; i++) {
    z += (META_LEARNER_STORE.coef[i + 1] || 0) * features[i];
  }
  return 1 / (1 + Math.exp(-z));
}

// ═══════════════════════════════════════════════════════════
// v14: PATTERN_10_FULL update
// ═══════════════════════════════════════════════════════════
function updatePattern10Full(history) {
  const chars = history.map(r => r === 'Tài' ? 'T' : 'X').join('');
  PATTERN_10_FULL_STORE.windows['10']  = chars.slice(0, 10);
  PATTERN_10_FULL_STORE.windows['20']  = chars.slice(0, 20);
  PATTERN_10_FULL_STORE.windows['50']  = chars.slice(0, 50);
  PATTERN_10_FULL_STORE.windows['100'] = chars.slice(0, 100);

  // Match stats cho pattern_10
  const p10 = PATTERN_10_FULL_STORE.windows['10'];
  if (p10.length === 10) {
    let count = 0, tNext = 0, xNext = 0;
    for (let i = 10; i < chars.length; i++) {
      if (chars.slice(i - 10, i) === p10) {
        count++;
        if (chars[i] === 'T') tNext++; else xNext++;
      }
    }
    PATTERN_10_FULL_STORE.matchStats[p10] = {
      count, T_next: tNext, X_next: xNext,
      conf: count > 0 ? Math.round(Math.max(tNext, xNext) / count * 100) : 50,
    };
  }

  PATTERN_10_FULL_STORE.lastUpdate = Date.now();
  savePattern10Full();
}

// ═══════════════════════════════════════════════════════════
// v14: BACKTEST ENGINE
// ═══════════════════════════════════════════════════════════
function runBacktest(history) {
  if (!history || history.length < BACKTEST_CONFIG.MIN_HISTORY) {
    return { overallWinRate: 0, windows: 0, skipped: true };
  }
  const chars = history.slice(0, BACKTEST_CONFIG.WINDOW_SIZE).map(r => r === 'Tài' ? 'T' : 'X');
  const perModel = {};
  let windows = 0;

  // Walk-forward đơn giản
  for (let idx = 50; idx < chars.length - 1; idx++) {
    const train = chars.slice(0, idx);
    const target = chars[idx];
    if (train.length < 20) continue;

    // Build mini-book
    const book = {};
    for (let order = 1; order <= 5; order++) {
      for (let i = 0; i < train.length - order; i++) {
        const pat = train.slice(i, i + order).join('');
        const nxt = train[i + order];
        if (!book[pat]) book[pat] = { T: 0, X: 0, count: 0 };
        book[pat][nxt]++;
        book[pat].count++;
      }
    }

    // Test model book_markov
    let bmCorrect = null;
    for (let order = Math.min(5, train.length - 1); order >= 1; order--) {
      const pat = train.slice(-order).join('');
      const e = book[pat];
      if (e && e.count >= 5) {
        const pred = e.T >= e.X ? 'T' : 'X';
        bmCorrect = pred === target;
        break;
      }
    }
    if (bmCorrect !== null) {
      if (!perModel.book_markov) perModel.book_markov = { correct: 0, total: 0 };
      perModel.book_markov.total++;
      if (bmCorrect) perModel.book_markov.correct++;
    }

    // Test model streak
    const last = train[train.length - 1];
    let streak = 1;
    for (let i = train.length - 2; i >= 0; i--) {
      if (train[i] === last) streak++; else break;
    }
    if (streak >= 3) {
      const pred = streak >= 5 ? (last === 'T' ? 'X' : 'T') : last;
      if (!perModel.streak_breaker) perModel.streak_breaker = { correct: 0, total: 0 };
      perModel.streak_breaker.total++;
      if (pred === target) perModel.streak_breaker.correct++;
    }

    windows++;
  }

  // Aggregate
  let totalCorrect = 0, totalPred = 0;
  const perModelWinRate = {};
  let bestModel = null, bestRate = 0;
  let worstModel = null, worstRate = 1;

  for (const [name, data] of Object.entries(perModel)) {
    if (data.total >= 5) {
      const rate = data.correct / data.total;
      perModelWinRate[name] = rate;
      totalCorrect += data.correct;
      totalPred += data.total;
      if (rate > bestRate) { bestRate = rate; bestModel = name; }
      if (rate < worstRate) { worstRate = rate; worstModel = name; }
    }
  }

  const overallWinRate = totalPred > 0 ? totalCorrect / totalPred : 0;

  // Update AI model stats
  AI_MODEL_STORE.stats.byModel = perModelWinRate;
  AI_MODEL_STORE.trainedAt = Date.now();
  saveAiModel();

  log(`[v14][BACKTEST] win=${(overallWinRate*100).toFixed(1)}% windows=${windows} best=${bestModel}(${(bestRate*100).toFixed(0)}%) worst=${worstModel}(${(worstRate*100).toFixed(0)}%)`);

  return { overallWinRate, windows, perModelWinRate, bestModel, worstModel };
}

// ═══════════════════════════════════════════════════════════
// v14: CONFIDENCE CALIBRATION (Platt scaling)
// ═══════════════════════════════════════════════════════════
function recalibrateConfidence() {
  const recent = PRED_LEDGER.slice(0, 200);
  if (recent.length < CALIBRATION_CONFIG.MIN_SAMPLES) return;

  // Gom bucket
  const buckets = {};
  for (const p of recent) {
    const bucket = Math.floor((p.confidence || 60) / 10) * 10;
    if (!buckets[bucket]) buckets[bucket] = { correct: 0, total: 0 };
    buckets[bucket].total++;
    if (p.isCorrect) buckets[bucket].correct++;
  }

  let totalError = 0, totalSamples = 0;
  for (const [b, data] of Object.entries(buckets)) {
    if (data.total < 3) continue;
    const expected = parseInt(b) / 100;
    const actual = data.correct / data.total;
    totalError += Math.abs(actual - expected) * data.total;
    totalSamples += data.total;
  }

  if (totalSamples > 0) {
    const avgError = totalError / totalSamples;
    if (avgError > 0.10) {
      // Simple Platt-like adjustment: pull confidence toward actual win rate
      log(`[v14][CALIBRATION] avgError=${(avgError*100).toFixed(1)}% → adjusting`);
      AI_MODEL_STORE.calibration.platt_a = clamp(1.0 - avgError * 0.5, 0.5, 1.5);
      AI_MODEL_STORE.calibration.platt_b = avgError * 0.1;
      saveAiModel();
    }
  }
}

function applyCalibration(conf) {
  const a = AI_MODEL_STORE.calibration.platt_a || 1.0;
  const b = AI_MODEL_STORE.calibration.platt_b || 0.0;
  return clamp(Math.round(conf * a + b * 10), 40, 95);
}

// ═══════════════════════════════════════════════════════════
// HELPERS (giữ nguyên)
// ═══════════════════════════════════════════════════════════
function getTaiXiu(d1, d2, d3) { return (d1 + d2 + d3) <= 10 ? 'Xỉu' : 'Tài'; }

function addRecord(game, table, record) {
  if (!DATA_STORE[game]?.[table]) return;
  const arr = DATA_STORE[game][table];
  const idx = arr.findIndex(r => String(r.phien) === String(record.phien));
  if (idx !== -1) arr[idx] = record; else arr.unshift(record);
  if (arr.length > MAX_HISTORY) arr.pop();
}

function getNoRandomFallback(results, bookData) {
  if (bookData?.history?.length >= 20) {
    const bias = analyzeHistoryBias(bookData.history);
    if (bias.detected) {
      return {
        prediction: bias.prediction, confidence: bias.confidence,
        priority: 20, weight: 1.5,
        name: `NoRandom: ${bias.name}`, patternId: 'norandom_book_bias',
        modelId: 'norandom',
      };
    }
  }
  if (results.length >= 3) {
    const last3 = results.slice(0, 3);
    const streakChar = last3[0];
    const streakLen = last3.filter(r => r === streakChar).length;
    if (streakLen >= 2) {
      return {
        prediction: streakChar, confidence: 58, priority: 8, weight: 1.0,
        name: `NoRandom: Bệt ${streakLen} ${streakChar} → tiếp`, patternId: 'norandom_streak',
        modelId: 'norandom',
      };
    }
    return {
      prediction: results[0] === 'Tài' ? 'Xỉu' : 'Tài',
      confidence: 56, priority: 8, weight: 1.0,
      name: `NoRandom: Đảo 1-1 → tiếp`, patternId: 'norandom_dao',
      modelId: 'norandom',
    };
  }
  return {
    prediction: results[0] || 'Tài',
    confidence: 52, priority: 5, weight: 1.0,
    name: `NoRandom: Theo kết quả gần nhất`, patternId: 'norandom_last',
    modelId: 'norandom',
  };
}

function verifyCauWithBook(cauInfo, results, bookData) {
  if (!cauInfo.detected || !bookData?.book) return { valid: true, reason: 'Không có book', sampleSize: 0 };
  const patternLen = Math.min(cauInfo.length, 6);
  const pattern = results.slice(0, patternLen).reverse().join('');
  const entry = bookData.book[pattern];
  if (!entry || entry.count < BOOK_V13.VERIFY_MIN_SAMPLE) {
    return { valid: true, reason: `Book không có [${pattern}] → giữ cầu`, sampleSize: entry?.count || 0 };
  }
  const tCount = entry.T || 0, xCount = entry.X || 0;
  const predChar = cauInfo.predict === 'Tài' ? 'T' : 'X';
  const prob = (predChar === 'T' ? tCount : xCount) / entry.count;
  if (prob < BOOK_V13.VERIFY_MIN_PROB) {
    return { valid: false, reason: `Book phản đối [${pattern}] ${(prob*100).toFixed(1)}% → BỎ`, prob, sampleSize: entry.count };
  }
  return { valid: true, reason: `Book xác nhận ${(prob*100).toFixed(1)}%`, prob, sampleSize: entry.count };
}

function enforceAntiStreakV13(prediction, state, factors) {
  ensureV2Fields(state);
  if (state.antiStreakLock && state.antiStreakCooldown > 0) {
    const forced = prediction === 'Tài' ? 'Xỉu' : 'Tài';
    factors.unshift(`🔒 LOCK (sai ${state.consecutiveLoss}, còn ${state.antiStreakCooldown}) → ĐẢO ${forced}`);
    return { prediction: forced, confidence: ANTI_STREAK_V13.FORCE_CONFIDENCE, forced: true };
  }
  if (state.consecutiveLoss >= ANTI_STREAK_V13.HARD_LOCK_AFTER_LOSS) {
    state.antiStreakLock = true;
    state.antiStreakCooldown = ANTI_STREAK_V13.LOCK_DURATION;
    const forced = prediction === 'Tài' ? 'Xỉu' : 'Tài';
    factors.unshift(`🔒 KÍCH HOẠT LOCK: sai ${state.consecutiveLoss} → ĐẢO ${forced}`);
    return { prediction: forced, confidence: ANTI_STREAK_V13.FORCE_CONFIDENCE, forced: true };
  }
  if (state.needsVerify === true) {
    state.needsVerify = false;
    factors.unshift('⚠ Post-unlock: verify 1 phiên');
    return { prediction, confidence: Math.max(55, 70), forced: false, verifyMode: true };
  }
  return { prediction, confidence: null, forced: false };
}

// v14: META-LOCK + MARTINGALE
function enforceAntiStreakV14(prediction, state, factors) {
  ensureV2Fields(state);

  // Martingale guard
  if (state.consecutiveLoss >= ANTI_STREAK_V14.MARTINGALE_THRESHOLD) {
    const forced = prediction === 'Tài' ? 'Xỉu' : 'Tài';
    factors.unshift(`🔨 MARTINGALE GUARD (sai ${state.consecutiveLoss}) → ĐẢO ${forced} (conf 80)`);
    return { prediction: forced, confidence: ANTI_STREAK_V14.MARTINGALE_CONF, forced: true };
  }

  // Meta-lock
  if (state.metaLockActive && state.metaLockCooldown > 0) {
    const forced = prediction === 'Tài' ? 'Xỉu' : 'Tài';
    factors.unshift(`🛑 META-LOCK (còn ${state.metaLockCooldown}) → ĐẢO ${forced}`);
    return { prediction: forced, confidence: 75, forced: true };
  }

  // Dynamic stop loss
  if (state.consecutiveLoss >= ANTI_STREAK_V14.DYNAMIC_STOP_AFTER) {
    factors.unshift(`⏸ DYNAMIC STOP (sai ${state.consecutiveLoss}) → conf=0`);
    return { prediction, confidence: 0, forced: true, stopLoss: true };
  }

  return { prediction, confidence: null, forced: false };
}

function updatePattern10(ketQua) {
  const code = ketQua === 'Tài' ? 'T' : ketQua === 'Xỉu' ? 'X' : null;
  if (!code) return;
  PATTERN_10_STORE.pattern_10.unshift(code);
  if (PATTERN_10_STORE.pattern_10.length > 10) PATTERN_10_STORE.pattern_10.length = 10;
  saveJson(PATTERN_10_FILE, PATTERN_10_STORE);
}

function recordPredictionHistory(gameKey, phienTruoc, result, phienNay, duDoan, doTinCay, extra = {}) {
  try {
    const norm = s => (s === 'Tài' || s === 'T') ? 'Tài' : (s === 'Xỉu' || s === 'X') ? 'Xỉu' : String(s);
    const r = norm(result), d = norm(duDoan);
    const dungSai = r === d ? 'ĐÚNG' : 'SAI';

    const rec = {
      game: gameKey, phien_truoc: phienTruoc, phien_du_doan: phienNay,
      du_doan: d, ket_qua_thuc: r, dung_sai: dungSai,
      do_tin_cay: doTinCay,
      ly_do: extra.ly_do || null,
      book_signal: extra.book_signal || null,
      cau_signal: extra.cau_signal || null,
      anti_streak: extra.anti_streak || null,
      smart_learn: extra.smart_learn || null,
      environment: extra.environment || null,
      timestamp: new Date().toISOString(),
      result: r, Phien_nay: phienNay, Du_doan: d, Do_tin_cay: doTinCay,
      Trang_thai: r === d ? 'AUDU LAI BU✅' : 'DITMEMAY LAI GAY',
    };

    const existingIdx = HISTORY_DUDOAN_STORE.findIndex(
      h => h.game === gameKey && String(h.phien_du_doan) === String(phienNay)
    );
    if (existingIdx !== -1) HISTORY_DUDOAN_STORE[existingIdx] = rec;
    else HISTORY_DUDOAN_STORE.unshift(rec);

    if (HISTORY_DUDOAN_STORE.length > 1000) HISTORY_DUDOAN_STORE.length = 1000;
    saveJson(HISTORY_DUDOAN_FILE, HISTORY_DUDOAN_STORE);

    LEARNING_STORE.unshift(rec);
    if (LEARNING_STORE.length > 5000) LEARNING_STORE.length = 5000;
    saveJson(LEARNING_FILE, LEARNING_STORE);

    log(`[HISTORY] ${gameKey} P${phienNay}: Dự ${d} | Thực ${r} | ${dungSai} (${doTinCay}%)`);
  } catch (e) { logError('[recordPredictionHistory]', e); }
}

// ═══════════════════════════════════════════════════════════
// CẦU DETECTION (giữ nguyên + thêm mới)
// ═══════════════════════════════════════════════════════════
function detectCauType(results) {
  if (!results || results.length < 4) {
    return { detected: false, type: null, length: 0, predict: null, confidence: 0, name: 'Chưa đủ data', patternId: null, shouldBreak: false, cauDirection: null, gate1Pass: false };
  }
  const r = results, N = r.length;

  let streak = 1;
  for (let i = 1; i < N; i++) { if (r[i] === r[0]) streak++; else break; }
  if (streak >= 6) {
    const pred = r[0] === 'Tài' ? 'Xỉu' : 'Tài';
    return { detected: true, type: 'cau_rong', length: streak, predict: pred,
      confidence: clamp(75 + streak, 55, 92), name: `Cầu Rồng ${streak} ${r[0]} → BẺ`,
      patternId: 'cau_rong', shouldBreak: true, cauDirection: pred, gate1Pass: true };
  }
  if (streak >= 3 && streak <= ANTI_LOSS_V2.CAU_MAX_LENGTH) {
    const shouldBreak = streak >= 5;
    const pred = shouldBreak ? (r[0] === 'Tài' ? 'Xỉu' : 'Tài') : r[0];
    return { detected: true, type: 'bet', length: streak, predict: pred,
      confidence: shouldBreak ? clamp(65 + streak * 3, 55, 90) : clamp(62 + streak * 2, 55, 88),
      name: `Cầu Bệt ${streak} ${r[0]} ${shouldBreak ? '(BẺ)' : '(TIẾP)'}`,
      patternId: 'cau_bet', shouldBreak, cauDirection: pred, gate1Pass: streak >= ANTI_LOSS_V2.GATE1_MIN_CAU_LEN };
  }

  let alt = 1;
  for (let i = 1; i < N; i++) { if (r[i] !== r[i - 1]) alt++; else break; }
  if (alt >= 4 && alt <= ANTI_LOSS_V2.CAU_MAX_LENGTH) {
    const shouldBreak = alt >= 6;
    const pred = shouldBreak ? r[0] : (r[0] === 'Tài' ? 'Xỉu' : 'Tài');
    return { detected: true, type: 'dao11', length: alt, predict: pred,
      confidence: shouldBreak ? clamp(68 + alt * 2, 55, 88) : clamp(62 + alt * 2, 55, 82),
      name: `Cầu Đảo 1-1 ${alt} ${shouldBreak ? '(BẺ)' : '(TIẾP)'}`,
      patternId: 'cau_dao_11', shouldBreak, cauDirection: pred, gate1Pass: alt >= ANTI_LOSS_V2.GATE1_MIN_CAU_LEN };
  }

  if (N >= 6) {
    let pairs = 0, i = 0;
    while (i < N - 1 && pairs < 5) { if (r[i] === r[i + 1]) { pairs++; i += 2; } else break; }
    if (pairs >= 2) {
      const pred = r[0] === 'Tài' ? 'Xỉu' : 'Tài';
      let conf = clamp(65 + pairs * 3, 55, 80);
      let name = `Cầu 2-2 (${pairs} cặp)`;
      if (pairs < 3) { conf = Math.max(55, conf - 15); name += ' [yếu]'; }
      return { detected: true, type: 'cau22', length: pairs, predict: pred,
        confidence: conf, name, patternId: 'cau_22',
        shouldBreak: pairs >= 4, cauDirection: pred, gate1Pass: true };
    }
  }

  if (N >= 6) {
    let triples = 0, i = 0;
    while (i < N - 2 && triples < 4) {
      if (r[i] === r[i + 1] && r[i + 1] === r[i + 2]) { triples++; i += 3; } else break;
    }
    if (triples >= 1) {
      const pred = r[0] === 'Tài' ? 'Xỉu' : 'Tài';
      let conf = clamp(68 + triples * 4, 55, 82);
      let name = `Cầu 3-3 (${triples} bộ)`;
      if (triples < 2) { conf = Math.max(55, conf - 15); name += ' [yếu]'; }
      return { detected: true, type: 'cau33', length: triples, predict: pred,
        confidence: conf, name, patternId: 'cau_33',
        shouldBreak: triples >= 3, cauDirection: pred, gate1Pass: true };
    }
  }

  if (N >= 4 && r[0] !== r[1] && r[1] === r[2] && r[2] !== r[3] && r[0] === r[3]) {
    return { detected: true, type: 'cau121', length: 4, predict: r[1],
      confidence: 72, name: 'Cầu 1-2-1', patternId: 'cau_121',
      shouldBreak: false, cauDirection: r[1], gate1Pass: true };
  }
  if (N >= 5 && r[0] === r[1] && r[1] !== r[2] && r[2] !== r[3] && r[3] === r[4]) {
    return { detected: true, type: 'cau212', length: 5, predict: r[0],
      confidence: 73, name: 'Cầu 2-1-2', patternId: 'cau_212',
      shouldBreak: false, cauDirection: r[0], gate1Pass: true };
  }
  if (N >= 6) {
    const p = r.slice(0, 6).reverse();
    if (p[0] !== p[1] && p[1] === p[2] && p[2] === p[3] && p[3] !== p[4] && p[4] === p[5]) {
      const pred = p[0] === 'Tài' ? 'Xỉu' : 'Tài';
      return { detected: true, type: 'cau123', length: 6, predict: pred,
        confidence: 74, name: 'Cầu 1-2-3', patternId: 'cau_123',
        shouldBreak: false, cauDirection: pred, gate1Pass: true };
    }
  }
  if (N >= 6) {
    const p = r.slice(0, 6).reverse();
    if (p[0] === p[1] && p[1] === p[2] && p[3] === p[4] && p[2] !== p[3] && p[4] !== p[5]) {
      const pred = p[2] === 'Tài' ? 'Xỉu' : 'Tài';
      return { detected: true, type: 'cau321', length: 6, predict: pred,
        confidence: 75, name: 'Cầu 3-2-1', patternId: 'cau_321',
        shouldBreak: false, cauDirection: pred, gate1Pass: true };
    }
  }
  if (N >= 6 && r[0] === r[2] && r[2] === r[4] && r[1] === r[3] && r[3] === r[5] && r[0] !== r[1]) {
    return { detected: true, type: 'cau_nhay_coc', length: 6, predict: r[4],
      confidence: 76, name: 'Cầu Nhảy Cóc', patternId: 'cau_nhay_coc',
      shouldBreak: false, cauDirection: r[4], gate1Pass: true };
  }

  // v14: CẦU MỚI — 1-3-1, 2-2-2, 3-1-3, tuần hoàn
  if (N >= 5 && r[0] !== r[1] && r[1] === r[2] && r[2] === r[3] && r[3] !== r[4] && r[0] === r[4]) {
    return { detected: true, type: 'cau_131', length: 5, predict: r[1],
      confidence: 70, name: 'Cầu 1-3-1', patternId: 'cau_131',
      shouldBreak: false, cauDirection: r[1], gate1Pass: true };
  }
  if (N >= 6 && r[0] === r[1] && r[2] === r[3] && r[4] === r[5] && r[0] !== r[2] && r[2] !== r[4]) {
    const pred = r[4] === 'Tài' ? 'Xỉu' : 'Tài';
    return { detected: true, type: 'cau_222', length: 6, predict: pred,
      confidence: 71, name: 'Cầu 2-2-2', patternId: 'cau_222',
      shouldBreak: true, cauDirection: pred, gate1Pass: true };
  }

  return { detected: false, type: null, length: 0, predict: null, confidence: 0, name: 'Không có cầu', patternId: null, shouldBreak: false, cauDirection: null, gate1Pass: false };
}

function checkCauAndBreak(key, cauInfo, currentPrediction, results, state) {
  if (!cauInfo.detected) return { action: 'PASS', prediction: currentPrediction, reason: 'Không có cầu', cau: null, signature: null };
  ensureV2Fields(state);
  const signature = makeCauSignature(results, cauInfo.type);
  const memory = checkCauMemory(signature);

  let finalPred = currentPrediction;
  let reason = `Cầu ${cauInfo.type}: ${cauInfo.name}`;
  let reversed = false;
  let memoryStrength = 0;

  if (memory.shouldReverse) {
    finalPred = memory.reverseTo;
    reason = memory.reason;
    reversed = true;
    memoryStrength = memory.strength || 0;
  } else if (cauInfo.shouldBreak) {
    finalPred = cauInfo.cauDirection || (cauInfo.predict === 'Tài' ? 'Xỉu' : 'Tài');
    reason = `Cầu ${cauInfo.type} dài → BẺ: ${finalPred}`;
    reversed = true;
  } else {
    finalPred = cauInfo.predict;
  }

  state.lastCauType = { type: cauInfo.type, predicted: finalPred, detectedAt: Date.now() };
  state.pendingSignature = signature;

  return {
    action: 'BET', prediction: finalPred, reason, signature,
    cau: {
      type: cauInfo.type, length: cauInfo.length, name: cauInfo.name,
      cauPrediction: cauInfo.predict, shouldBreak: cauInfo.shouldBreak || false,
      breakCount: state.cauBreakCount || 0, reversed,
      signature, memoryStats: memory.stats, memoryReason: memory.reason, memoryStrength,
    },
  };
}

// ═══════════════════════════════════════════════════════════
// MARKOV / ANALYSIS (giữ nguyên + nâng cấp)
// ═══════════════════════════════════════════════════════════
function buildMarkovChain(results, maxOrder = 9) {
  const chain = Object.create(null);
  for (let order = 1; order <= maxOrder; order++) {
    for (let i = 0; i < results.length - order; i++) {
      const state = results.slice(i, i + order).join('');
      const next = results[i + order];
      if (!chain[state]) chain[state] = { Tài: 0, Xỉu: 0, total: 0 };
      chain[state][next]++;
      chain[state].total++;
    }
  }
  return chain;
}

function predictMarkov(results, chain) {
  if (!results || results.length < 2) return { detected: false };
  for (let order = Math.min(9, results.length - 1); order >= 1; order--) {
    const state = results.slice(-order).join('');
    const c = chain[state];
    if (c && c.total >= 3) {
      const tCount = c['Tài'] || 0, xCount = c['Xỉu'] || 0;
      const prob = Math.max(tCount, xCount) / c.total;
      if (prob >= 0.55) {
        const pred = tCount >= xCount ? 'Tài' : 'Xỉu';
        return {
          detected: true, prediction: pred,
          confidence: Math.round(55 + prob * 35),
          name: `Markov ${order}`,
          patternId: 'markov_chain',
          modelId: `markov_${order}`,
        };
      }
    }
  }
  return { detected: false };
}

function calcEntropy(results, windowSize = 20) {
  const w = results.slice(0, windowSize);
  if (w.length === 0) return 0;
  const nTai = w.filter(r => r === 'Tài').length;
  const p1 = nTai / w.length, p2 = 1 - p1;
  if (p1 <= 0 || p2 <= 0) return 0;
  return -(p1 * Math.log2(p1) + p2 * Math.log2(p2));
}

function analyzeEntropy(results) {
  if (results.length < 20) return { detected: false };
  const eNow = calcEntropy(results, 10), eBefore = calcEntropy(results.slice(10), 10);
  if (eNow < 0.7 && eBefore > 0.85) {
    const r5 = results.slice(0, 5);
    if (r5.filter(r => r === r5[0]).length >= 4) {
      return { detected: true, prediction: r5[0], confidence: Math.round(72 + (1 - eNow) * 15), name: `Entropy Thấp → ${r5[0]}`, patternId: 'entropy_signal', modelId: 'entropy' };
    }
  }
  if (eNow > 0.95 && eBefore < 0.75) {
    const r3 = results.slice(0, 3);
    const dom = r3.filter(r => r === r3[0]).length >= 2 ? r3[0] : null;
    if (dom) return { detected: true, prediction: dom === 'Tài' ? 'Xỉu' : 'Tài', confidence: 68, name: 'Entropy Tăng → Đảo', patternId: 'entropy_signal', modelId: 'entropy' };
  }
  return { detected: false };
}

function analyzeMomentum(data) {
  if (data.length < 15) return { detected: false };
  const sums = data.slice(0, 15).map(d => d.Tong ?? d.tong ?? 10.5);
  const weights = sums.map((_, i) => 15 - i);
  const wmaTai = sums.reduce((acc, s, i) => acc + (s > 10 ? weights[i] : 0), 0);
  const wmaXiu = sums.reduce((acc, s, i) => acc + (s <= 10 ? weights[i] : 0), 0);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const diff = Math.abs(wmaTai / totalW - wmaXiu / totalW);
  if (diff > 0.15) {
    const dom = wmaTai > wmaXiu ? 'Tài' : 'Xỉu';
    const r3 = data.slice(0, 3).map(d => d.Ket_qua ?? d.ket_qua);
    if (r3.filter(r => r === dom).length >= 2) {
      return { detected: true, prediction: dom, confidence: Math.round(66 + diff * 80), name: `Momentum → ${dom}`, patternId: 'momentum_adv', modelId: 'momentum' };
    }
  }
  return { detected: false };
}

function analyzeBayesian(results) {
  if (results.length < 15) return { detected: false };
  let logT = Math.log(0.5), logX = Math.log(0.5);
  const w = results.slice(0, 15);
  for (let i = 0; i < w.length; i++) {
    const sens = i < 5 ? 0.65 : i < 10 ? 0.58 : 0.53;
    logT += Math.log(w[i] === 'Tài' ? sens : 1 - sens);
    logX += Math.log(w[i] === 'Xỉu' ? sens : 1 - sens);
  }
  const mx = Math.max(logT, logX);
  const eT = Math.exp(logT - mx), eX = Math.exp(logX - mx);
  const norm = eT + eX;
  const pT = eT / norm, pX = eX / norm;
  const diff = Math.abs(pT - pX);
  if (diff > 0.12) {
    const pred = pT > pX ? 'Xỉu' : 'Tài';
    return { detected: true, prediction: pred, confidence: Math.round(62 + diff * 120), name: `Bayesian → ${pred}`, patternId: 'bayesian_update', modelId: 'bayesian' };
  }
  return { detected: false };
}

function analyzeXuHuongManh(results) {
  if (results.length < 8) return { detected: false };
  const r8 = results.slice(0, 8);
  const t = r8.filter(r => r === 'Tài').length;
  if (t >= 6) return { detected: true, prediction: 'Xỉu', confidence: clamp(80 + t * 2, 55, 92), name: `Xu Hướng Mạnh ${t}/8 → Xỉu`, patternId: 'xu_huong_manh', modelId: 'xu_huong_manh' };
  if (t <= 2) return { detected: true, prediction: 'Tài', confidence: clamp(80 + (8 - t) * 2, 55, 92), name: `Xu Hướng Mạnh ${8 - t}/8 → Tài`, patternId: 'xu_huong_manh', modelId: 'xu_huong_manh' };
  return { detected: false };
}

function analyzeKelly(results) {
  if (results.length < 20) return { detected: false };
  const r20 = results.slice(0, 20);
  const pT = r20.filter(r => r === 'Tài').length / 20;
  const kelly = 2 * pT - 1;
  if (Math.abs(kelly) > 0.25) {
    const pred = kelly > 0 ? 'Tài' : 'Xỉu';
    return { detected: true, prediction: pred, confidence: Math.round(60 + Math.abs(kelly) * 60), name: `Kelly → ${pred}`, patternId: 'kelly_criterion', modelId: 'kelly' };
  }
  return { detected: false };
}

function checkEntropyWarning(results) {
  if (results.length < 20) return null;
  const e = calcEntropy(results, 20);
  if (e > 0.95) return `⚠ Entropy cao (${e.toFixed(3)} > 0.95) → dữ liệu random`;
  return null;
}

function isNoEdgeZone(results, cauInfo) {
  if (!results || results.length < 10) return false;
  const e = calcEntropy(results, 20);
  if (e > 0.93 && (!cauInfo.detected || cauInfo.length < ANTI_LOSS_V2.GATE1_MIN_CAU_LEN)) return true;
  const r6 = results.slice(0, 6);
  let changes = 0;
  for (let i = 1; i < r6.length; i++) if (r6[i] !== r6[i-1]) changes++;
  if (changes >= 4 && (!cauInfo.detected || cauInfo.confidence < 60)) return true;
  return false;
}

function evaluateGate3(data, prediction) {
  if (!data || data.length < 5) return { pass: true, score: 0, reason: 'Không có data' };
  const sums = data.slice(0, 10).map(d => {
    const s = d.Tong ?? d.tong ?? d.point;
    return typeof s === 'number' ? s : null;
  }).filter(s => s !== null);
  if (sums.length === 0) return { pass: true, score: 0, reason: 'Không có data' };

  if (prediction === 'Tài') {
    const avg = sums.reduce((a, b) => a + b, 0) / sums.length;
    if (avg >= ANTI_LOSS_V2.GATE3_TAI_THRESHOLD) return { pass: true, score: 1, reason: `TB ${avg.toFixed(1)} >= 13 → Tài mạnh` };
    if (avg <= 11) return { pass: false, score: -1, reason: `TB ${avg.toFixed(1)} sát ngưỡng` };
    return { pass: true, score: 0, reason: `TB ${avg.toFixed(1)} trung tính` };
  } else {
    const avg = sums.reduce((a, b) => a + b, 0) / sums.length;
    if (avg <= ANTI_LOSS_V2.GATE3_XIU_THRESHOLD) return { pass: true, score: 1, reason: `TB ${avg.toFixed(1)} <= 8 → Xỉu mạnh` };
    if (avg >= 10) return { pass: false, score: -1, reason: `TB ${avg.toFixed(1)} sát ngưỡng` };
    return { pass: true, score: 0, reason: `TB ${avg.toFixed(1)} trung tính` };
  }
}

// ═══════════════════════════════════════════════════════════
// v14: FREQUENCY ANALYZER
// ═══════════════════════════════════════════════════════════
function analyzeFrequency(results) {
  if (!results || results.length < 10) return { detected: false };
  const windows = [5, 10, 20, 50];
  let bestSignal = null, bestConf = 0;
  for (const w of windows) {
    if (results.length < w) continue;
    const slice = results.slice(0, w);
    const t = slice.filter(r => r === 'Tài').length;
    const x = w - t;
    const pT = t / w, pX = x / w;
    const maxP = Math.max(pT, pX);
    if (maxP >= 0.7) {
      const pred = pT > pX ? 'Tài' : 'Xỉu';
      const conf = Math.round(50 + maxP * 30);
      if (conf > bestConf) {
        bestConf = conf;
        bestSignal = {
          detected: true, prediction: pred, confidence: conf,
          name: `Frequency[${w}] ${pred} ${(maxP*100).toFixed(0)}%`,
          patternId: 'frequency_analyzer', modelId: 'frequency_analyzer',
        };
      }
    }
  }
  return bestSignal || { detected: false };
}

// v14: PATTERN_10 MATCHER
function analyzePattern10Match(history) {
  if (!history || history.length < 12) return { detected: false };
  const chars = history.map(r => r === 'Tài' ? 'T' : 'X');
  const p10 = chars.slice(0, 10).join('');
  const stats = PATTERN_10_FULL_STORE.matchStats[p10];
  if (!stats || stats.count < 3) return { detected: false };
  const tRate = stats.T_next / stats.count;
  const xRate = stats.X_next / stats.count;
  const maxRate = Math.max(tRate, xRate);
  if (maxRate < 0.6) return { detected: false };
  const pred = tRate >= xRate ? 'Tài' : 'Xỉu';
  return {
    detected: true, prediction: pred,
    confidence: clamp(Math.round(50 + maxRate * 40), 55, 85),
    name: `Pattern10 Match [${p10}] ${pred} (${(maxRate*100).toFixed(0)}%, n=${stats.count})`,
    patternId: 'pattern_10_match', modelId: 'pattern_10_match',
  };
}

// v14: RUN LENGTH
function analyzeRunLength(results) {
  if (!results || results.length < 3) return { detected: false };
  const first = results[0];
  let len = 1;
  for (let i = 1; i < results.length; i++) {
    if (results[i] === first) len++; else break;
  }
  if (len >= 3 && len <= 5) {
    return {
      detected: true, prediction: first,
      confidence: Math.round(60 + len * 3),
      name: `RunLength ${len} ${first} → tiếp`,
      patternId: 'run_length', modelId: 'run_length',
    };
  }
  return { detected: false };
}

// ═══════════════════════════════════════════════════════════
// v14: REGIME SWITCH DETECTOR
// ═══════════════════════════════════════════════════════════
function detectRegimeSwitch(results) {
  if (!results || results.length < 30) return { switched: false, regime: 'unknown' };
  const win1 = results.slice(0, 15);
  const win2 = results.slice(15, 30);
  const e1 = calcEntropy(win1, 15);
  const e2 = calcEntropy(win2, 15);
  const t1 = win1.filter(r => r === 'Tài').length / 15;
  const t2 = win2.filter(r => r === 'Tài').length / 15;
  const kl = Math.abs(t1 - t2) * Math.log2(Math.max(t1, t2) / Math.max(0.01, Math.min(t1, t2)));
  if (kl > 0.3) {
    return { switched: true, regime: 'switch-detected', kl, e1, e2 };
  }
  return { switched: false, regime: 'stable', kl, e1, e2 };
}

// ═══════════════════════════════════════════════════════════
// v14: META-LEARNER FEATURE EXTRACTION
// ═══════════════════════════════════════════════════════════
function extractMetaFeatures(signals) {
  // Feature vector: [nSignals, taiCount, xiuCount, avgConf, maxConf, avgPri, spread, envScore]
  const n = signals.length || 1;
  const taiCount = signals.filter(s => s.prediction === 'Tài').length;
  const xiuCount = n - taiCount;
  const avgConf = signals.reduce((a, s) => a + (s.confidence || 60), 0) / n;
  const maxConf = Math.max(...signals.map(s => s.confidence || 60), 60);
  const avgPri = signals.reduce((a, s) => a + (s.priority || 5), 0) / n;
  const spread = Math.abs(taiCount - xiuCount) / n;
  return [n / 10, taiCount / n, xiuCount / n, avgConf / 100, maxConf / 100, avgPri / 20, spread, 0.5];
}

// ═══════════════════════════════════════════════════════════
// ENGINE CHÍNH v14
// ═══════════════════════════════════════════════════════════
function calculatePrediction(data, type, antiLossKey, mode = 'aggressive') {
  if (!data || data.length === 0) {
    return {
      action: 'BET', prediction: 'Tài', confidence: 50,
      phienPhanTich: null, phienDoan: null,
      factors: ['Default'], cau: null, warning: null, noEdge: false,
      gates: {}, book: null, smartLearn: null, learning: null, environment: null,
      extra: { ly_do: 'Default', book_signal: null, cau_signal: null, anti_streak: { locked: false, consecutiveLoss: 0, cooldown: 0 }, smart_learn: null },
      usedModels: [],
    };
  }

  const last50  = data.slice(0, 50);
  const results = last50.map(d => d.Ket_qua ?? d.ket_qua).filter(Boolean);
  const state   = getAntiLossState(antiLossKey);
  ensureV2Fields(state);

  // v14: LEARNING
  const learningStatus = checkLearningStatus(results.length);
  const environment = detectEnvironment(results);

  // ═══ CHƯA ĐỦ 3 CẦU → CHỈ HỌC ═══
  if (!learningStatus.canPredict) {
    const historyArr = results.map(r => r === 'Tài' ? 'T' : 'X');
    if (historyArr.length >= 3) learnPatternsFromHistory(historyArr);

    const phienHT = data[0]?.Phien ?? data[0]?.phien ?? null;
    let phienDoan = null;
    if (phienHT != null) {
      if (typeof phienHT === 'number') phienDoan = phienHT + 1;
      else if (/^\d+$/.test(String(phienHT))) phienDoan = parseInt(phienHT, 10) + 1;
      else phienDoan = `${phienHT}_next`;
    }

    log(`[LEARNING] 🧠 ${antiLossKey}: ${learningStatus.label}`);

    return {
      action: 'LEARNING',
      prediction: results[0] || 'Tài',
      confidence: LEARNING_CONFIG.WARMUP_CONFIDENCE,
      phienPhanTich: phienHT, phienDoan,
      factors: [
        learningStatus.label,
        environment.reason,
        `Cần thêm ${learningStatus.remaining} phiên để dự đoán`,
      ],
      learning: learningStatus,
      environment,
      extra: {
        ly_do: learningStatus.label,
        book_signal: null, cau_signal: null,
        anti_streak: { locked: false, consecutiveLoss: 0, cooldown: 0 },
        smart_learn: null,
        learning_phase: true,
        environment: environment.type,
      },
      cau: null,
      warning: `🧠 Đang học (${learningStatus.learned}/${learningStatus.needed})`,
      noEdge: false, weakSignal: true,
      book: null, smartLearn: null, longStreak: null,
      gates: {
        gate1: { pass: false, reason: 'Chưa đủ data' },
        gate2: { pass: true, lossStreak: 0, antiStreakLock: false },
        gate3: { pass: true, reason: 'Learning phase' },
      },
      antiStreak: { locked: false, cooldown: 0, consecutiveLoss: 0 },
      usedModels: [],
    };
  }

  // ═══ ĐỦ 3+ CẦU → DỰ ĐOÁN ═══
  log(`[v14][PREDICT] ${antiLossKey}: ${learningStatus.label} | ENV: ${environment.type}`);

  decayEnsembleWeights();

  const warning = checkEntropyWarning(results);
  const chain = buildMarkovChain(results, 9);
  const signals = [];
  const factors = [];

  factors.push(`🌍 ENV[${learningStatus.mode}]: ${environment.type.toUpperCase()} — ${environment.advice || environment.reason}`);

  // SMART LEARN
  const historyArr = results.map(r => r === 'Tài' ? 'T' : 'X');
  if (historyArr.length >= 10) learnPatternsFromHistory(historyArr);
  const smartSignal = predictFromSmartLearn(historyArr);
  let smartLearnInfo = null;

  if (smartSignal.detected) {
    signals.push({ ...smartSignal, priority: 17, weight: smartSignal.weight || 1.0 });
    smartLearnInfo = {
      order: smartSignal.order, pattern: smartSignal.pattern,
      sampleSize: smartSignal.sampleSize, prediction: smartSignal.prediction,
      confidence: smartSignal.confidence, weight: smartSignal.smartWeight,
    };
    factors.push(`🧠 SMART: ${smartSignal.name}`);
  }

  // BOOK
  const bookData = loadLc79Book(type);
  let bookSignal = null, longStreakSignal = null, biasSignal = null;

  if (bookData?.book && bookData?.history?.length >= 3) {
    bookSignal = predictFromBook(bookData.history, bookData.book);
    if (bookSignal.detected) signals.push({ ...bookSignal, priority: ANTI_LOSS_V2.BOOK_PRIORITY, weight: 2.2 });

    longStreakSignal = detectLongStreakFromBook(bookData.history, bookData.book);
    if (longStreakSignal.detected) signals.push({ ...longStreakSignal, priority: ANTI_LOSS_V2.BOOK_PRIORITY - 2, weight: 2.0 });

    biasSignal = analyzeHistoryBias(bookData.history);
    if (biasSignal.detected) signals.push({ ...biasSignal, priority: 8, weight: 1.2 });
  }

  // v11 + v14 signals
  const push = (res, priority, weight) => { if (res && res.detected) signals.push({ ...res, priority, weight }); };
  push(predictMarkov(results, chain),  16, 2.0);
  push(analyzeEntropy(results),        15, 1.6);
  push(analyzeMomentum(last50),        14, 1.4);
  push(analyzeBayesian(results),       13, 1.8);
  push(analyzeXuHuongManh(results),    10, 1.3);
  push(analyzeKelly(results),          11, 1.5);
  push(analyzeFrequency(results),      12, 1.5);   // v14
  push(analyzePattern10Match(historyArr), 13, 1.7); // v14
  push(analyzeRunLength(results),      9,  1.1);   // v14

  // Environment blocklist: giảm weight
  for (const s of signals) {
    if (environment.blocked_models?.includes(s.modelId || s.patternId)) {
      s.weight = (s.weight || 1.0) * 0.5;
    }
  }

  if (signals.length === 0) {
    const fallback = getNoRandomFallback(results, bookData);
    signals.push(fallback);
    factors.push(`NoRandom fallback: ${fallback.name}`);
  }

  // v14: ENSEMBLE VOTING với weight từ store
  let taiScore = 0, xiuScore = 0;
  const modelVotes = [];
  for (const p of signals) {
    const wEns = p.modelId ? getEnsembleWeight(p.modelId) : 1.0;
    const score = (p.confidence || 60) * (p.priority || 5) * (p.weight || 1.0) * wEns;
    if (p.prediction === 'Tài') taiScore += score; else xiuScore += score;
    modelVotes.push({ model: p.modelId || p.patternId, pred: p.prediction, conf: p.confidence, weight: wEns.toFixed(2) });
  }

  let finalPred = taiScore >= xiuScore ? 'Tài' : 'Xỉu';

  const agreeT = signals.filter(p => p.prediction === 'Tài').length;
  const agreeX = signals.length - agreeT;
  let baseConf = Math.round(55 + (Math.max(agreeT, agreeX) / signals.length) * 30);

  // v14: META-LEARNER adjustment
  const metaFeatures = extractMetaFeatures(signals);
  const metaP = predictMetaLearner(metaFeatures);
  if (metaP !== 0.5) {
    const metaConf = Math.round(50 + Math.abs(metaP - 0.5) * 100);
    if (metaConf > baseConf) {
      baseConf = Math.round((baseConf + metaConf) / 2);
      factors.push(`🎓 META-LEARNER ${metaP > 0.5 ? 'Tài' : 'Xỉu'} ${(metaP*100).toFixed(0)}%`);
    }
  }

  const cauInfo   = detectCauType(results);
  const cauResult = checkCauAndBreak(antiLossKey, cauInfo, finalPred, results, state);

  // Book priority
  if (bookSignal?.detected && bookSignal.confidence >= BOOK_V13.PRIORITY_MIN_CONF) {
    const bookPower = bookSignal.sampleSize >= BOOK_V13.PRIORITY_OVERRIDE_N ? 3
                    : bookSignal.sampleSize >= 15 ? 2 : 1;
    if (bookSignal.prediction !== finalPred || bookPower >= 2) {
      finalPred = bookSignal.prediction;
      baseConf = Math.max(baseConf, bookSignal.confidence);
      factors.unshift(`📚 BOOK PRIORITY (n=${bookSignal.sampleSize}, power=${bookPower}): ${bookSignal.name}`);
    }
  }

  // Cầu verify
  if (cauResult.action === 'BET' && cauInfo.detected && (cauInfo.confidence >= 60 || cauResult.cau?.reversed)) {
    const verify = verifyCauWithBook(cauInfo, results, bookData);
    if (verify.valid) {
      finalPred = cauResult.prediction;
      baseConf = Math.max(baseConf, cauInfo.confidence);
      factors.unshift(cauResult.reason);
      if (verify.sampleSize > 0) factors.push(`Book verify: ${verify.reason}`);
    } else {
      factors.push(`⚠ BỎ CẦU: ${verify.reason}`);
    }
  }

  // Long streak
  if (longStreakSignal?.detected) {
    if (longStreakSignal.prediction !== finalPred) {
      finalPred = longStreakSignal.prediction;
      baseConf = Math.max(baseConf, longStreakSignal.confidence);
      factors.unshift(`🔥 LONG STREAK: ${longStreakSignal.name}`);
    }
    if (longStreakSignal.forceBreak) {
      finalPred = longStreakSignal.prediction;
      baseConf = Math.max(baseConf, 75);
      factors.unshift(`⚡ FORCE BREAK (streak ${longStreakSignal.streak} >= 8)`);
    }
  }

  // GATE 1
  const noEdge = isNoEdgeZone(results, cauInfo);
  if (noEdge) {
    baseConf = Math.min(baseConf, ANTI_LOSS.WEAK_SIGNAL_CONF);
    factors.push('Vùng nhiễu (no-edge) → conf thấp');
  }

  // GATE 3
  const gate3 = evaluateGate3(data, finalPred);
  if (!gate3.pass && gate3.score < 0) {
    baseConf = Math.max(ANTI_LOSS.MIN_CONFIDENCE, baseConf - 10);
    factors.push(`Gate3: ${gate3.reason}`);
  } else if (gate3.score > 0) {
    baseConf = Math.min(ANTI_LOSS.MAX_CONFIDENCE, baseConf + 5);
    factors.push(`Gate3: ${gate3.reason}`);
  }

  // v14: Learning mode floor
  let finalConf = Math.max(baseConf, learningStatus.confFloor || 50);

  const lossFloor = ANTI_LOSS_V2.CONFIDENCE_FLOOR_BY_LOSS[Math.min(state.consecutiveLoss, 4)] || 50;
  if (finalConf < lossFloor) finalConf = lossFloor;

  if (cauInfo.type) finalConf = calibrateConfidence(cauInfo.type, finalConf);

  // v14: APPLY Platt calibration
  finalConf = applyCalibration(finalConf);

  // ANTI-STREAK v13
  const antiStreakResult = enforceAntiStreakV13(finalPred, state, factors);
  if (antiStreakResult.forced) {
    finalPred = antiStreakResult.prediction;
    finalConf = antiStreakResult.confidence;
    log(`[v14] 🔒 v13 FORCED → ${finalPred} (${finalConf}%)`);
  } else if (antiStreakResult.verifyMode) {
    finalConf = Math.min(finalConf, antiStreakResult.confidence);
  }

  // v14: ANTI-STREAK v14 (meta-lock, martingale, dynamic stop)
  const antiStreakV14 = enforceAntiStreakV14(finalPred, state, factors);
  if (antiStreakV14.forced) {
    finalPred = antiStreakV14.prediction;
    finalConf = antiStreakV14.confidence;
    log(`[v14] 🔨 v14 FORCED → ${finalPred} (${finalConf}%)`);
    if (antiStreakV14.stopLoss) {
      // Dynamic stop loss
      finalConf = 0;
      log(`[v14] ⏸ DYNAMIC STOP — trả conf=0`);
    }
  }

  if (cauResult.cau?.reversed && cauResult.cau?.memoryStrength >= 2) {
    finalConf = Math.min(ANTI_LOSS.MAX_CONFIDENCE, finalConf + 6);
    factors.push(`Memory đảo mạnh (strength=${cauResult.cau.memoryStrength})`);
  }

  // Cross-check penalty
  if (signals.length >= 2) {
    const sorted = [...signals].sort((a, b) => (b.priority * b.weight) - (a.priority * a.weight));
    if (sorted[0].prediction !== sorted[1].prediction) {
      finalConf = Math.max(ANTI_LOSS.MIN_CONFIDENCE, finalConf - ANTI_LOSS_V2.CROSS_CHECK_PENALTY);
    }
  }

  const totalScore = taiScore + xiuScore;
  if (totalScore > 0 && Math.abs(taiScore - xiuScore) / totalScore < ANTI_LOSS_V2.CONFLICT_BALANCE_THRESHOLD) {
    finalConf = Math.max(ANTI_LOSS.MIN_CONFIDENCE, finalConf - 8);
  }

  finalConf = clamp(Math.round(finalConf), ANTI_LOSS.MIN_CONFIDENCE, ANTI_LOSS.MAX_CONFIDENCE);

  let weakSignal = false;
  if (noEdge || finalConf < 55) {
    finalConf = ANTI_LOSS.WEAK_SIGNAL_CONF;
    weakSignal = true;
    factors.push('Tín hiệu yếu → 50%');
  }

  state.lastCauType = { type: cauInfo.type, predicted: finalPred, detectedAt: Date.now() };
  if (smartSignal.detected) state.pendingPattern = smartSignal.pattern;

  // v14: Track used models
  const usedModels = signals.map(s => s.modelId).filter(Boolean);
  state.pendingModelIds = usedModels;

  // v14: Update PATTERN_10_FULL
  updatePattern10Full(results);

  const phienHT = data[0]?.Phien ?? data[0]?.phien ?? null;
  let phienDoan = null;
  if (phienHT != null) {
    if (typeof phienHT === 'number') phienDoan = phienHT + 1;
    else if (/^\d+$/.test(String(phienHT))) phienDoan = parseInt(phienHT, 10) + 1;
    else phienDoan = `${phienHT}_next`;
  }

  return {
    action: 'BET', prediction: finalPred, confidence: finalConf,
    phienPhanTich: phienHT, phienDoan,
    factors: factors.slice(0, 8),
    learning: learningStatus,
    environment,
    extra: {
      ly_do: factors[0] || null,
      book_signal: bookSignal?.detected ? {
        order: bookSignal.order, pattern: bookSignal.pattern,
        confidence: bookSignal.confidence, sampleSize: bookSignal.sampleSize,
      } : null,
      cau_signal: cauInfo.detected ? {
        type: cauInfo.type, length: cauInfo.length, name: cauInfo.name,
      } : null,
      anti_streak: {
        locked: state.antiStreakLock, consecutiveLoss: state.consecutiveLoss,
        cooldown: state.antiStreakCooldown,
        metaLockActive: state.metaLockActive, metaLockCooldown: state.metaLockCooldown,
      },
      smart_learn: smartLearnInfo,
      environment: environment.type,
      learning_phase: false,
      modelVotes,
    },
    cau: cauResult.cau,
    warning, noEdge, weakSignal,
    book: bookSignal?.detected ? {
      pattern: bookSignal.pattern, order: bookSignal.order,
      sampleSize: bookSignal.sampleSize, prediction: bookSignal.prediction,
      confidence: bookSignal.confidence,
    } : null,
    smartLearn: smartLearnInfo,
    longStreak: longStreakSignal?.detected ? {
      streak: longStreakSignal.streak, streakChar: longStreakSignal.streakChar,
      breakProb: longStreakSignal.breakProb, forceBreak: longStreakSignal.forceBreak,
    } : null,
    gates: {
      gate1: { pass: !noEdge, reason: noEdge ? 'Vùng nhiễu' : 'Có cầu rõ' },
      gate2: { pass: state.consecutiveLoss < 2, lossStreak: state.consecutiveLoss, antiStreakLock: state.antiStreakLock },
      gate3: gate3,
    },
    antiStreak: {
      locked: state.antiStreakLock,
      cooldown: state.antiStreakCooldown,
      consecutiveLoss: state.consecutiveLoss,
      metaLockActive: state.metaLockActive,
      metaLockCooldown: state.metaLockCooldown,
    },
    usedModels,
  };
}

// ═══════════════════════════════════════════════════════════
// COMPACT RESPONSE — GIỮ NGUYÊN 100% SCHEMA
// ═══════════════════════════════════════════════════════════
function buildCompactResponse(data, result) {
  const first   = data?.[0] ?? {};
  const phienHT = first.Phien ?? first.phien ?? null;
  let phienDoan = result.phienDoan;
  if (!phienDoan && phienHT != null) {
    phienDoan = typeof phienHT === 'number' ? phienHT + 1 :
      (/^\d+$/.test(String(phienHT)) ? parseInt(phienHT, 10) + 1 : `${phienHT}_next`);
  }
  return {
    phien   : phienHT,
    ketQua  : first.Ket_qua ?? first.ket_qua ?? null,
    tong    : typeof (first.Tong ?? first.tong) === 'number' ? (first.Tong ?? first.tong) : null,
    phienDoan,
    duDoan  : result.prediction ?? 'Tài',
    tiLe    : `${result.confidence ?? 50}%`,
  };
}

// ═══════════════════════════════════════════════════════════
// LAST_PREDICTION
// ═══════════════════════════════════════════════════════════
const LAST_PREDICTION = new Map();
(function restore() {
  const saved = loadJson(LAST_PRED_FILE, {});
  if (saved && typeof saved === 'object') {
    let n = 0;
    for (const [k, v] of Object.entries(saved)) { LAST_PREDICTION.set(k, v); n++; }
    if (n > 0) log(`[RESTORE] ${n} pending predictions`);
  }
})();

function saveLastPrediction() { try { saveJson(LAST_PRED_FILE, Object.fromEntries(LAST_PREDICTION)); } catch (_) {} }
function setLastPrediction(k, d) { LAST_PREDICTION.set(k, d); saveLastPrediction(); }
function deleteLastPrediction(k) { LAST_PREDICTION.delete(k); saveLastPrediction(); }

// ═══════════════════════════════════════════════════════════
// PREDICT CACHE
// ═══════════════════════════════════════════════════════════
const PREDICT_CACHE = new Map();
const PREDICT_CACHE_TTL = 2000;

function getCachedPredict(key) {
  const c = PREDICT_CACHE.get(key);
  if (c && Date.now() - c.ts < PREDICT_CACHE_TTL) return c.data;
  return null;
}

function setCachedPredict(key, data) {
  PREDICT_CACHE.set(key, { data, ts: Date.now() });
  if (PREDICT_CACHE.size > 100) {
    const now = Date.now();
    for (const [k, v] of PREDICT_CACHE) {
      if (now - v.ts > PREDICT_CACHE_TTL * 2) PREDICT_CACHE.delete(k);
    }
  }
}

// ═══════════════════════════════════════════════════════════
// GENERIC FETCH (giữ nguyên)
// ═══════════════════════════════════════════════════════════
async function fetchGenericGame(game, table) {
  try {
    const API_MAP = {
      '68gb_hu'    : 'http://160.250.5.186:3201/api/68/xanh',
      '68gb_md5'   : 'http://160.250.5.186:3050/api/68/md5',
      'betvip_hu'  : 'https://wtx.macminim6.online/v1/tx/sessions',
      'betvip_md5' : 'https://wtxmd52.macminim6.online/v1/txmd5/sessions',
      'lc79_hu'    : 'https://wtx.tele68.com/v1/tx/sessions',
      'lc79_md5'   : 'https://wtxmd52.tele68.com/v1/txmd5/sessions',
      'luck8_txhu' : 'https://luck8bot.com/api/GetNewLottery/Taixiu',
      'luck8_txmd5': 'https://luck8bot.com/api/GetNewLottery/TaixiuMd5',
      'luck8_tx3p' : 'https://luck8bot.com/api/GetNewLottery/TaixiuMd3',
    };
    const url = API_MAP[`${game}_${table}`];
    if (!url) return null;
    const data = (await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 8000 })).data;

    if (game === '68gb') {
      const sid = data.Phien;
      if (!sid) return null;
      const d = [data.Xuc_xac_1, data.Xuc_xac_2, data.Xuc_xac_3];
      return [{ phien: sid, ket_qua: getTaiXiu(d[0], d[1], d[2]), tong: d.reduce((a,b)=>a+b,0) }];
    }
    if (game === 'betvip' || game === 'lc79') {
      if (data?.list?.length > 0) {
        return data.list.map(item => ({
          phien: item.id,
          ket_qua: item.resultTruyenThong === 'TAI' ? 'Tài' : 'Xỉu',
          tong: item.point,
        }));
      }
    }
    if (game === 'luck8') {
      if (data?.state === 1 && data.data) {
        const d = data.data;
        const codes = (d.OpenCode || '').split(',');
        if (codes.length === 3) {
          const dices = codes.map(Number);
          return [{ phien: d.ID, ket_qua: getTaiXiu(dices[0], dices[1], dices[2]), tong: dices.reduce((a,b)=>a+b,0) }];
        }
      }
    }
    return null;
  } catch (_) { return null; }
}

// ═══════════════════════════════════════════════════════════
// LC79 FETCH (giữ nguyên)
// ═══════════════════════════════════════════════════════════
function transformLC79(apiData) {
  if (!apiData?.list || !Array.isArray(apiData.list)) return null;
  return apiData.list.map(item => ({
    Phien: item.id,
    Ket_qua: item.resultTruyenThong === 'TAI' ? 'Tài' : 'Xỉu',
    Xuc_xac_1: item.dices[0], Xuc_xac_2: item.dices[1], Xuc_xac_3: item.dices[2],
    Tong: item.point,
  }));
}

async function fetchLC79Hu() {
  try { return transformLC79((await axios.get('https://wtx.tele68.com/v1/tx/sessions', { timeout: 10000 })).data); }
  catch (_) { return null; }
}
async function fetchLC79Md5() {
  try { return transformLC79((await axios.get('https://wtxmd52.tele68.com/v1/txmd5/sessions', { timeout: 10000 })).data); }
  catch (_) { return null; }
}

// ═══════════════════════════════════════════════════════════
// AUTO VERIFY (giữ nguyên + v14 update)
// ═══════════════════════════════════════════════════════════
function autoVerifyLoop() {
  setInterval(async () => {
    try {
      const hu = await fetchLC79Hu();
      if (hu?.length > 0) {
        const p = LAST_PREDICTION.get('lc79_hu');
        if (p) {
          const actual = hu.find(d => String(d.Phien) === String(p.phien));
          if (actual) {
            updateAntiLossState('lc79_hu', p.prediction, actual.Ket_qua, p.phien, p.usedModels || []);
            recordPredictionHistory('lc79_hu', p.currentPhien, actual.Ket_qua, p.phien, p.prediction, p.confidence, p.extra || {});
            updatePattern10(actual.Ket_qua);
            deleteLastPrediction('lc79_hu');
            maybeRunBacktest();
          }
        }
      }
      const md5 = await fetchLC79Md5();
      if (md5?.length > 0) {
        const p = LAST_PREDICTION.get('lc79_md5');
        if (p) {
          const actual = md5.find(d => String(d.Phien) === String(p.phien));
          if (actual) {
            updateAntiLossState('lc79_md5', p.prediction, actual.Ket_qua, p.phien, p.usedModels || []);
            recordPredictionHistory('lc79_md5', p.currentPhien, actual.Ket_qua, p.phien, p.prediction, p.confidence, p.extra || {});
            updatePattern10(actual.Ket_qua);
            deleteLastPrediction('lc79_md5');
            maybeRunBacktest();
          }
        }
      }
      for (const [game, tables] of Object.entries(DATA_STORE)) {
        for (const [table, arr] of Object.entries(tables)) {
          const key = `${game}_${table}`;
          const p = LAST_PREDICTION.get(key);
          if (!p) continue;
          let searchArr = arr;
          if (searchArr.length === 0 && game !== 'lc79') {
            const fetched = await fetchGenericGame(game, table);
            if (fetched?.length) searchArr = fetched;
          }
          const actual = searchArr.find(d => String(d.phien) === String(p.phien));
          if (actual) {
            const kq = actual.ket_qua || actual.Ket_qua;
            if (!kq) continue;
            updateAntiLossState(key, p.prediction, kq, p.phien, p.usedModels || []);
            recordPredictionHistory(key, p.currentPhien, kq, p.phien, p.prediction, p.confidence, p.extra || {});
            updatePattern10(kq);
            deleteLastPrediction(key);
          }
        }
      }
    } catch (e) { logError('[AutoVerify]', e); }
  }, 5000);
}

// v14: Backtest scheduler
let lastBacktestAt = 0;
function maybeRunBacktest() {
  if (PRED_LEDGER.length - lastBacktestAt < BACKTEST_CONFIG.RUN_EVERY_N_SAMPLES) return;
  lastBacktestAt = PRED_LEDGER.length;

  // Get history from lc79 hu
  const arr = DATA_STORE['lc79']?.hu || [];
  if (arr.length < BACKTEST_CONFIG.MIN_HISTORY) return;
  const hist = arr.map(d => d.ket_qua || d.Ket_qua).filter(Boolean);
  if (hist.length >= BACKTEST_CONFIG.MIN_HISTORY) {
    setTimeout(() => runBacktest(hist), 1000);
  }

  // Recalibrate confidence
  if (PRED_LEDGER.length % CALIBRATION_CONFIG.RECALIBRATE_EVERY === 0) {
    setTimeout(recalibrateConfidence, 2000);
  }
}

// ═══════════════════════════════════════════════════════════
// REPORT (giữ nguyên + v14)
// ═══════════════════════════════════════════════════════════
function exportReport(format = 'json', outPath = null) {
  checkDailyReset();
  const total = HISTORY_DUDOAN_STORE.length;
  const wins = HISTORY_DUDOAN_STORE.filter(h => h.dung_sai === 'ĐÚNG').length;
  const losses = total - wins;
  const winRate = total > 0 ? ((wins / total) * 100).toFixed(1) : '0.0';

  let maxConsecWrong = 0, cur = 0;
  for (const h of HISTORY_DUDOAN_STORE.slice().reverse()) {
    if (h.dung_sai === 'SAI') { cur++; maxConsecWrong = Math.max(maxConsecWrong, cur); }
    else cur = 0;
  }

  let out;
  if (format === 'json') {
    out = JSON.stringify({
      version: '14.0',
      generated: new Date().toISOString(),
      total, wins, losses, winRate: `${winRate}%`,
      maxConsecWrong, target: 'Không sai quá 2 phiên', achieved: maxConsecWrong <= 2,
      daily: DAILY_TRACKER,
      cauMemory: { total: Object.keys(CAU_MEMORY).length },
      smartLearn: {
        totalPatterns: Object.keys(SMART_LEARN_STORE.patterns).length,
        totalLearned: SMART_LEARN_STORE.totalLearned,
        calibration: SMART_LEARN_STORE.calibration,
      },
      ensemble: {
        models: Object.keys(ENSEMBLE_STORE).length,
        weights: ENSEMBLE_STORE,
      },
      metaLearner: {
        samples: META_LEARNER_STORE.samples,
        coef: META_LEARNER_STORE.coef,
      },
      aiModel: AI_MODEL_STORE,
      lc79Book: {
        md5: LC79_MD5_BOOK?.book ? { historyLen: LC79_MD5_BOOK.history?.length || 0, bookKeys: Object.keys(LC79_MD5_BOOK.book).length } : null,
        hu:  LC79_HU_BOOK?.book  ? { historyLen: LC79_HU_BOOK.history?.length  || 0, bookKeys: Object.keys(LC79_HU_BOOK.book).length  } : null,
      },
      history: HISTORY_DUDOAN_STORE.slice(0, 100),
    }, null, 2);
  } else {
    const lines = [
      `=== BÁO CÁO v14.0 ULTRA MAX 5.0 ===`,
      `Thời gian: ${new Date().toISOString()}`,
      `Tổng: ${total} | Thắng: ${wins} | Thua: ${losses} | Tỉ lệ: ${winRate}%`,
      `Sai dài nhất: ${maxConsecWrong} (${maxConsecWrong <= 2 ? '✅ ĐẠT' : '❌ KHÔNG ĐẠT'})`,
      `Smart Learn: ${Object.keys(SMART_LEARN_STORE.patterns).length} patterns, ${SMART_LEARN_STORE.totalLearned} mẫu`,
      `Ensemble: ${Object.keys(ENSEMBLE_STORE).length} models`,
      `Meta-Learner: ${META_LEARNER_STORE.samples} samples`,
      ``,
      `--- 20 PHIÊN GẦN NHẤT ---`,
      ...HISTORY_DUDOAN_STORE.slice(0, 20).map(h => {
        const status = h.dung_sai === 'ĐÚNG' ? '✅' : h.dung_sai === 'SAI' ? '❌' : '⏳';
        return `[${h.timestamp?.slice(0,19)}] ${h.game} P${h.phien_du_doan} Dự:${h.du_doan} Thực:${h.ket_qua_thuc} ${status}`;
      }),
    ];
    out = lines.join('\n');
  }

  if (outPath) { fs.writeFileSync(outPath, out, 'utf8'); log(`[Report] ${outPath}`); }
  return out;
}

// ═══════════════════════════════════════════════════════════
// WORKERS (giữ nguyên 100%)
// ═══════════════════════════════════════════════════════════
function workerGeightdors(gameId, platformId, table, gid, isMd5) {
  const url = `https://jakpotgwab.geightdors.net/glms/v1/notify/taixiu?platform_id=${platformId}&gid=${gid}`;
  let lastSid = null, sidForTx = null;
  const poll = async () => {
    if (!GAME_STATUS[gameId]) { setTimeout(poll, 2000); return; }
    try {
      const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 5000 });
      const data = res.data;
      if (data?.status === 'OK' && Array.isArray(data.data)) {
        if (!isMd5) for (const g of data.data) if (g.cmd === 1008) sidForTx = g.sid;
        for (const g of data.data) {
          if (isMd5 && g.cmd === 2006) {
            const { sid, d1, d2, d3 } = g;
            if (sid && sid !== lastSid && d1 != null) {
              lastSid = sid;
              addRecord(gameId, table, { phien: sid, xuc_xac: [d1,d2,d3], tong: d1+d2+d3, ket_qua: getTaiXiu(d1,d2,d3) });
            }
          } else if (!isMd5 && g.cmd === 1003) {
            const { d1, d2, d3 } = g;
            if (sidForTx && sidForTx !== lastSid && d1 != null) {
              lastSid = sidForTx;
              addRecord(gameId, table, { phien: lastSid, xuc_xac: [d1,d2,d3], tong: d1+d2+d3, ket_qua: getTaiXiu(d1,d2,d3) });
              sidForTx = null;
            }
          }
        }
      }
    } catch (_) {}
    setTimeout(poll, 3000);
  };
  poll();
}

function workerWtx(gameId, table, url) {
  let lastSid = null;
  const poll = async () => {
    if (!GAME_STATUS[gameId]) { setTimeout(poll, 2000); return; }
    try {
      const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 5000 });
      const data = res.data;
      if (data?.list?.length > 0) {
        const s = data.list[0];
        const sid = s.id; const dices = s.dices || [];
        if (sid && sid !== lastSid && dices.length === 3) {
          lastSid = sid;
          const tong = dices.reduce((a, b) => a + b, 0);
          addRecord(gameId, table, { phien: sid, xuc_xac: dices, tong, ket_qua: getTaiXiu(dices[0], dices[1], dices[2]) });
        }
      }
    } catch (_) {}
    setTimeout(poll, 3000);
  };
  poll();
}

function worker68gb(table, apiUrl) {
  let lastSid = null;
  const poll = async () => {
    if (!GAME_STATUS['68gb']) { setTimeout(poll, 2000); return; }
    try {
      const r = (await axios.get(apiUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 5000 })).data;
      const sid = r.Phien;
      if (sid && sid !== lastSid) {
        lastSid = sid;
        const d = [r.Xuc_xac_1, r.Xuc_xac_2, r.Xuc_xac_3];
        addRecord('68gb', table, { phien: sid, xuc_xac: d, tong: d.reduce((a,b)=>a+b,0), ket_qua: getTaiXiu(d[0],d[1],d[2]) });
      }
    } catch (_) {}
    setTimeout(poll, 2000);
  };
  poll();
}

function workerLuck8(table, apiUrl) {
  let lastSid = null;
  const poll = async () => {
    if (!GAME_STATUS['luck8']) { setTimeout(poll, 2000); return; }
    try {
      const r = (await axios.get(apiUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 5000 })).data;
      if (r?.state === 1 && r.data) {
        const d = r.data; const sid = d.ID;
        const codes = (d.OpenCode || '').split(',');
        if (sid && sid !== lastSid && codes.length === 3) {
          lastSid = sid;
          const dices = codes.map(Number);
          addRecord('luck8', table, { phien: sid, xuc_xac: dices, tong: dices.reduce((a,b)=>a+b,0), ket_qua: getTaiXiu(dices[0],dices[1],dices[2]) });
        }
      }
    } catch (_) {}
    setTimeout(poll, 2000);
  };
  poll();
}

function worker789clubLive() {
  const wsUrl = 'wss://ws-taixiu-ls.atpman.net/websocket';
  let ws, ka = null;
  const connect = () => {
    if (!GAME_STATUS['789club']) { setTimeout(connect, 2000); return; }
    try {
      ws = new WebSocket(wsUrl);
      ws.on('open', () => { ka = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.ping(); else { clearInterval(ka); ka = null; } }, 30000); });
      ws.on('message', msg => {
        try {
          const data = JSON.parse(msg);
          if (Array.isArray(data) && data.length >= 2 && data[0] === 5) {
            const gd = data[1];
            if (gd.sessionId && (gd.resultRaw || gd.aM)) {
              const ds = String(gd.resultRaw || gd.aM);
              if (ds.length === 3 && /^\d+$/.test(ds)) {
                const d = [+ds[0], +ds[1], +ds[2]];
                addRecord('789club', 'live', { phien: gd.sessionId, xuc_xac: d, tong: d.reduce((a,b)=>a+b,0), ket_qua: getTaiXiu(d[0],d[1],d[2]) });
              }
            }
          }
        } catch (_) {}
      });
      ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 5000); });
      ws.on('error', () => { try { ws.close(); } catch (_) {} });
    } catch (_) { setTimeout(connect, 5000); }
  };
  connect();
}

function worker789clubMinigame() {
  const WS_URL = 'wss://websocket.atpman.net/websocket';
  const HEADERS = { 'Origin': 'https://play.789club.wien', 'User-Agent': 'Mozilla/5.0' };
  const LOGIN_MSG = [1,'MiniGame','wanglin2019aaand','WamgLin2091',{info:JSON.stringify({ipAddress:'113.185.45.88',wsToken:'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJnZW5kZXIiOjAsImNhblZpZXdTdGF0IjpmYWxzZSwiZGlzcGxheU5hbWUiOiJlbXlldTE3ODljbHVuIiwiYm90IjowLCJpc01lcmNoYW50IjpmYWxzZSwidmVyaWZpZWRCYW5rQWNjb3VudCI6ZmFsc2UsInBsYXlFdmVudExvYmJ5IjpmYWxzZSwiY3VzdG9tZXJJZCI6NjU3NjU3NjksImFmZklkIjoiNzg5IiwiYmFubmVkIjpmYWxzZSwiYnJhbmQiOiI3ODkuY2x1YiIsInRpbWVzdGFtcCI6MTc2NjQ3MDk1NTY4OCwibG9ja0dhbWVzIjpbXSwiYW1vdW50IjowLCJsb2NrQ2hhdCI6ZmFsc2UsInBob25lVmVyaWZpZWQiOmZhbHNlLCJpcEFkZHJlc3MiOiIxMTMuMTg1LjQ1Ljg4IiwibXV0ZSI6ZmFsc2UsImF2YXRhciI6Imh0dHBzOi8vYXBpLnhldWkuaW8vaW1hZ2VzL2F2YXRhci9hdmF0YXJfMjUucG5nIiwicGxhdGZvcm1JZCI6NSwidXNlcklkIjoiMjFkMTUxMjEtYjIzOC00ZDIyLTgzMTMtNGI3YjYwN2VhZjIxIiwicmVnVGltZSI6MTc2NjQ3MDkzMDEwNCwicGhvbmUiOiIiLCJkZXBvc2l0IjpmYWxzZSwidXNlcm5hbWUiOiJTOF93YW5nbGluMjAxOWFhYW5kIn0.F5jr6g1BPGMQ-5EPRdck-PDvVDXcahyGySOFSjyNEuE',locale:'vi',userId:'21d15121-b238-4d22-8313-4b7b607eaf21',username:'S8_wanglin2019aaand',timestamp:1766470955689,refreshToken:'34ed90232de44567aec7d4752b021717.e8cd9e15f74c42fb8bd491e395d73ab1'}),signature:'55A3202A0554F20C01D09CD018386265C93B292E843BE3722766912A8F01ACF50E9574D88D52FAFDABEBD4794D3306C87021EF3DD6B25DA102872D23C7C31A0F1D3EB99C0714968A64F6C40335726EB999F1CEAE49BC0954EABA48189E1BBE61BD40C898CA4D683DA76E24386F4431772D05BC8142DAEBFA90E27A9C250A5ED3'}];
  const SUBSCRIBE_TX    = [6,'MiniGame','taixiuCommonPlugin',{cmd:2100}];
  const SUBSCRIBE_LOBBY = [6,'MiniGame','lobbyPlugin',{cmd:10001}];
  let ws, ka = null;
  const connect = () => {
    if (!GAME_STATUS['789club']) { setTimeout(connect, 2000); return; }
    try {
      ws = new WebSocket(WS_URL, { headers: HEADERS });
      ws.on('open', () => {
        ws.send(JSON.stringify(LOGIN_MSG));
        setTimeout(() => { if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(SUBSCRIBE_TX)); ws.send(JSON.stringify(SUBSCRIBE_LOBBY)); } }, 1000);
        ka = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) { ws.send('2'); ws.send(JSON.stringify(SUBSCRIBE_TX)); } else { clearInterval(ka); ka = null; } }, 10000);
      });
      ws.on('message', msg => {
        try {
          const data = JSON.parse(msg);
          if (Array.isArray(data) && data.length >= 2 && typeof data[1] === 'object' && data[1].cmd === 2106) {
            const { sid, d1, d2, d3 } = data[1];
            if (sid && d1 && d2 && d3) addRecord('789club', 'minigame', { phien: sid, xuc_xac: [d1,d2,d3], tong: d1+d2+d3, ket_qua: getTaiXiu(d1,d2,d3) });
          }
        } catch (_) {}
      });
      ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 5000); });
      ws.on('error', () => { try { ws.close(); } catch (_) {} });
    } catch (_) { setTimeout(connect, 5000); }
  };
  connect();
}

// v14: Sunwin DISABLED nhưng KHÔNG XOÁ
function workerSunwin() {
  if (!GAME_STATUS['sunwin']) {
    log('[v14][SUNWIN] ⏸ Worker DISABLED (GAME_STATUS.sunwin=false)');
    return;
  }
  // ... giữ nguyên logic cũ nếu bật
  const WS_URL  = 'wss://websocket.azhkthg1.net/websocket?token=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJhbW91bnQiOjAsInVzZXJuYW1lIjoiU0NfYXBpc3Vud2luMTIzIn0.hgrRbSV6vnBwJMg9ZFtbx3rRu9mX_hZMZ_m5gMNhkw0';
  const HEADERS = { 'Origin': 'https://play.sun.win' };
  const INIT_MSGS = [
    [1,'MiniGame','GM_apivopnhaan','WangLin',{info:JSON.stringify({ipAddress:'113.185.45.88',wsToken:'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJnZW5kZXIiOjAsImNhblZpZXdTdGF0IjpmYWxzZSwiZGlzcGxheU5hbWUiOiJwbGFtYW1hIiwiYm90IjowLCJpc01lcmNoYW50IjpmYWxzZSwidmVyaWZpZWRCYW5rQWNjb3VudCI6ZmFsc2UsInBsYXlFdmVudExvYmJ5IjpmYWxzZSwiY3VzdG9tZXJJZCI6MzMxNDgxMTYyLCJhZmZJZCI6IkdFTVdJTiIsImJhbm5lZCI6ZmFsc2UsImJyYW5kIjoiZ2VtIiwidGltZXN0YW1wIjoxNzY2NDc0NzgwMDA2LCJsb2NrR2FtZXMiOltdLCJhbW91bnQiOjAsImxvY2tDaGF0IjpmYWxzZSwicGhvbmVWZXJpZmllZCI6ZmFsc2UsImlwQWRkcmVzcyI6IjExMy4xODUuNDUuODgiLCJtdXRlIjpmYWxzZSwiYXZhdGFyIjoiaHR0cHM6Ly9pbWFnZXMuc3dpbnNob3AubmV0L2ltYWdlcy9hdmF0YXIvYXZhdGFyXzE4LnBuZyIsInBsYXRmb3JtSWQiOjUsInVzZXJJZCI6IjZhOGI0ZDM4LTFlYzEtNDUxYi1hYTA1LWYyZDkwYWFhNGM1MCIsInJlZ1RpbWUiOjE3NjY0NzQ3NTEzOTEsInBob25lIjoiIiwiZGVwb3NpdCI6ZmFsc2UsInVzZXJuYW1lIjoiR01fYXBpdm9wbmhhYW4ifQ.YFOscbeojWNlRo7490BtlzkDGYmwVpnlgOoh04oCJy4',locale:'vi',userId:'6a8b4d38-1ec1-451b-aa05-f2d90aaa4c50',username:'GM_apivopnhaan',timestamp:1766474780007,refreshToken:'63d5c9be0c494b74b53ba150d69039fd.7592f06d63974473b4aaa1ea849b2940'}),signature:'66772A1641AA8B18BD99207CE448EA00ECA6D8A4D457C1FF13AB092C22C8DECF0C0014971639A0FBA9984701A91FCCBE3056ABC1BE1541D1C198AA18AF3C45595AF6601F8B048947ADF8F48A9E3E074162F9BA3E6C0F7543D38BD54FD4C0A2C56D19716CC5353BBC73D12C3A92F78C833F4EFFDC4AB99E55C77AD2CDFA91E296'}],
    [6,'MiniGame','taixiuPlugin',{cmd:1005}],
    [6,'MiniGame','lobbyPlugin',{cmd:10001}],
  ];
  let ws, curSid = null, ka = null;
  const connect = () => {
    try {
      ws = new WebSocket(WS_URL, { headers: HEADERS });
      ws.on('open', async () => {
        for (const m of INIT_MSGS) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); await new Promise(r => setTimeout(r, 600)); }
        ka = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.ping(); else { clearInterval(ka); ka = null; } }, 30000);
      });
      ws.on('message', msg => {
        try {
          const data = JSON.parse(msg);
          if (!Array.isArray(data)) return;
          let cmd = null, payload = null;
          if (data.length > 1 && typeof data[1] === 'object') { payload = data[1]; cmd = payload.cmd; }
          else if (data.length > 2 && typeof data[2] === 'object') { payload = data[2]; cmd = payload.cmd; }
          if (cmd === 1008 && payload?.sid) curSid = payload.sid;
          else if (cmd === 1003 && payload) {
            const { d1, d2, d3 } = payload;
            if (d1 != null && d2 != null && d3 != null) {
              addRecord('sunwin', 'main', { phien: curSid || payload.sid, xuc_xac: [d1,d2,d3], tong: d1+d2+d3, ket_qua: getTaiXiu(d1,d2,d3) });
              curSid = null;
            }
          }
        } catch (_) {}
      });
      ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 3000); });
      ws.on('error', () => { try { ws.close(); } catch (_) {} });
    } catch (_) { setTimeout(connect, 3000); }
  };
  connect();
}

function workerSumclub() {
  const SERVERS = [
    { base: 'https://taixiu.apisum.pro',  hub: 'luckydiceHub',  tid: 1, table: 'hu'  },
    { base: 'https://taixiu1.apisum.pro', hub: 'luckydice1Hub', tid: 2, table: 'md5' },
  ];
  const HEADERS = { 'User-Agent': 'Mozilla/5.0', 'Origin': 'https://play.sum.vin' };
  SERVERS.forEach(sv => {
    const connect = async () => {
      if (!GAME_STATUS['sumclub']) { setTimeout(connect, 2000); return; }
      try {
        const neg  = await axios.get(`${sv.base}/signalr/negotiate?clientProtocol=1.5`, { headers: HEADERS, timeout: 5000 });
        const token = neg.data.ConnectionToken;
        if (!token) { setTimeout(connect, 3000); return; }
        const wsUrl = `${sv.base.replace('https','wss')}/signalr/connect?transport=webSockets&connectionToken=${encodeURIComponent(token)}&connectionData=${encodeURIComponent(JSON.stringify([{name:sv.hub}]))}&clientProtocol=1.5&tid=${sv.tid}`;
        const ws = new WebSocket(wsUrl, { headers: HEADERS });
        let ka = null;
        ws.on('open', () => {
          ws.send(JSON.stringify([1,'MiniGame','GM_apivopnha','tiendat',{info:'{}',signature:''}]));
          ws.send(JSON.stringify([6,'MiniGame','taixiuPlugin',{cmd:1005}]));
          ka = setInterval(() => { if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({M:'PingPong',H:sv.hub,I:Date.now()})); ws.send('{"type":6}'); } else { clearInterval(ka); ka = null; } }, 5000);
        });
        ws.on('message', msg => {
          try {
            const data = JSON.parse(msg);
            for (const m of data.M || []) {
              if (m.M === 'sessionInfo' && m.A) {
                const res = m.A[0]?.Result || {};
                const d1 = res.Dice1||0, d2 = res.Dice2||0, d3 = res.Dice3||0;
                if (d1 > 0 && d2 > 0 && d3 > 0)
                  addRecord('sumclub', sv.table, { phien: m.A[0].SessionID, xuc_xac:[d1,d2,d3], tong:d1+d2+d3, ket_qua:getTaiXiu(d1,d2,d3) });
              }
            }
          } catch (_) {}
        });
        ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 3000); });
        ws.on('error', () => { try { ws.close(); } catch (_) {} });
      } catch (_) { setTimeout(connect, 3000); }
    };
    connect();
  });
}

function startAllWorkers() {
  log('Starting all workers (v14)...');
  workerGeightdors('b52',    'b5',  'hu',    'vgmn_100', false);
  workerGeightdors('b52',    'b5',  'md5',   'vgmn_101', true);
  workerGeightdors('hitclub','g8',  'hu',    'vgmn_100', false);
  workerGeightdors('hitclub','g8',  'md5',   'vgmn_101', true);
  workerGeightdors('rikvip', 'rik', 'hu',    'vgmn_100', false);
  workerGeightdors('rikvip', 'rik', 'md5',   'vgmn_101', true);
  workerWtx('betvip', 'hu',  'https://wtx.macminim6.online/v1/tx/sessions');
  workerWtx('betvip', 'md5', 'https://wtxmd52.macminim6.online/v1/txmd5/sessions');
  workerWtx('lc79',   'hu',  'https://wtx.tele68.com/v1/tx/sessions');
  workerWtx('lc79',   'md5', 'https://wtxmd52.tele68.com/v1/txmd5/sessions');
  worker68gb('hu',  'http://160.250.5.186:3201/api/68/xanh');
  worker68gb('md5', 'http://160.250.5.186:3050/api/68/md5');
  workerLuck8('txhu',  'https://luck8bot.com/api/GetNewLottery/Taixiu');
  workerLuck8('txmd5', 'https://luck8bot.com/api/GetNewLottery/TaixiuMd5');
  workerLuck8('tx3p',  'https://luck8bot.com/api/GetNewLottery/TaixiuMd3');
  worker789clubLive();
  worker789clubMinigame();
  // workerSunwin(); // v14: DISABLED - bật bằng GAME_STATUS.sunwin = true
  workerSumclub();
  log('All workers started (v14).');
}

// ═══════════════════════════════════════════════════════════
// EXPRESS API SERVER
// ═══════════════════════════════════════════════════════════
const app = express();
app.use(express.json());

// ═══ /api/tx — MAIN PREDICT ═══
app.get('/api/tx', async (req, res) => {
  try {
    const game = req.query.game || 'lc79';
    const table = req.query.table || 'hu';
    const key = `${game}_${table}`;

    const cache = getCachedPredict(key);
    if (cache) return res.json(cache);

    let data = DATA_STORE[game]?.[table] || [];
    if (data.length === 0) {
      const fetched = await fetchGenericGame(game, table);
      if (fetched?.length) data = fetched;
    }

    const result = calculatePrediction(data, table, key);
    const compact = buildCompactResponse(data, result);

    // Save last prediction
    if (result.action === 'BET' && compact.phienDoan != null) {
      setLastPrediction(key, {
        phien: compact.phienDoan,
        currentPhien: compact.phien,
        prediction: result.prediction,
        confidence: result.confidence,
        extra: result.extra,
        usedModels: result.usedModels || [],
      });
    }

    setCachedPredict(key, compact);
    res.json(compact);
  } catch (e) {
    logError('[/api/tx]', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ═══ /api/predict/:game/:table ═══
app.get('/api/predict/:game/:table', async (req, res) => {
  try {
    const { game, table } = req.params;
    const key = `${game}_${table}`;

    let data = DATA_STORE[game]?.[table] || [];
    if (data.length === 0) {
      const fetched = await fetchGenericGame(game, table);
      if (fetched?.length) data = fetched;
    }

    const result = calculatePrediction(data, table, key);
    res.json(result);
  } catch (e) {
    logError('[/api/predict]', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ═══ /api/pattern10 — GIỮ NGUYÊN ═══
app.get('/api/pattern10', (req, res) => {
  res.json(PATTERN_10_STORE);
});

// ═══ v14: /api/pattern10/full ═══
app.get('/api/pattern10/full', (req, res) => {
  res.json({
    pattern_10: PATTERN_10_STORE.pattern_10.join(''),
    windows: PATTERN_10_FULL_STORE.windows,
    matchStats: PATTERN_10_FULL_STORE.matchStats,
    lastUpdate: PATTERN_10_FULL_STORE.lastUpdate,
  });
});

// ═══ /api/history/dudoan — GIỮ NGUYÊN ═══
app.get('/api/history/dudoan', (req, res) => {
  res.json(HISTORY_DUDOAN_STORE.slice(0, 1000));
});

// ═══ v14: /api/history/dudoan/detail ═══
app.get('/api/history/dudoan/detail', (req, res) => {
  const detail = HISTORY_DUDOAN_STORE.slice(0, 200).map(h => ({
    phien_truoc: h.phien_truoc,
    result: h.result,
    Phien_nay: h.Phien_nay,
    Du_doan: h.Du_doan,
    Do_tin_cay: h.Do_tin_cay,
    Trang_thai: h.Trang_thai,
    ly_do: h.ly_do,
    book_signal: h.book_signal,
    cau_signal: h.cau_signal,
    smart_learn: h.smart_learn,
    environment: h.environment,
    timestamp: h.timestamp,
  }));
  res.json(detail);
});

// ═══ /api/report ═══
app.get('/api/report', (req, res) => {
  const format = req.query.format || 'json';
  try {
    const out = exportReport(format);
    if (format === 'json') res.json(JSON.parse(out));
    else res.type('text/plain').send(out);
  } catch (e) {
    res.status(500).json({ error: 'Report error' });
  }
});

// ═══ v14: /api/ensemble ═══
app.get('/api/ensemble', (req, res) => {
  res.json({
    models: ENSEMBLE_STORE,
    metaLearner: {
      samples: META_LEARNER_STORE.samples,
      coef: META_LEARNER_STORE.coef,
    },
  });
});

// ═══ v14: /api/backtest ═══
app.get('/api/backtest', (req, res) => {
  const arr = DATA_STORE['lc79']?.hu || [];
  if (arr.length < BACKTEST_CONFIG.MIN_HISTORY) {
    return res.json({ error: 'Chưa đủ data', needed: BACKTEST_CONFIG.MIN_HISTORY, have: arr.length });
  }
  const hist = arr.map(d => d.ket_qua || d.Ket_qua).filter(Boolean);
  const result = runBacktest(hist);
  res.json(result);
});

// ═══ v14: /api/model ═══
app.get('/api/model', (req, res) => {
  res.json(AI_MODEL_STORE);
});

// ═══ /api/status ═══
app.get('/api/status', (req, res) => {
  const status = {};
  for (const [game, tables] of Object.entries(DATA_STORE)) {
    status[game] = {};
    for (const [table, arr] of Object.entries(tables)) {
      status[game][table] = {
        count: arr.length,
        latest: arr[0]?.phien || null,
        enabled: GAME_STATUS[game] !== false,
      };
    }
  }
  res.json({
    version: '14.0',
    uptime: process.uptime(),
    games: status,
    stores: {
      pattern10: PATTERN_10_STORE.pattern_10.join(''),
      historyDudoan: HISTORY_DUDOAN_STORE.length,
      learningStore: LEARNING_STORE.length,
      cauMemory: Object.keys(CAU_MEMORY).length,
      smartLearnPatterns: Object.keys(SMART_LEARN_STORE.patterns).length,
      ensembleModels: Object.keys(ENSEMBLE_STORE).length,
      metaSamples: META_LEARNER_STORE.samples,
    },
  });
});

// ═══ ROOT ═══
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Tài Xỉu AI v14.0 ULTRA MAX 5.0</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:linear-gradient(135deg,#0a0e27 0%,#1a1f3a 100%);color:#fff;min-height:100vh;padding:20px;text-align:center}
h1{font-size:32px;background:linear-gradient(90deg,#00ff88,#00ccff,#ff00ff);-webkit-background-clip:text;-webkit-text-fill-color:transparent;font-weight:900;margin:20px 0}
.badge{display:inline-block;background:rgba(0,255,136,0.2);border:1px solid #00ff88;color:#00ff88;padding:8px 16px;border-radius:20px;font-size:14px;margin:8px}
.card{background:rgba(30,35,60,0.85);border:1px solid #2a3050;border-radius:14px;padding:20px;margin:16px auto;max-width:900px;text-align:left}
.card h2{color:#00ccff;font-size:18px;margin-bottom:12px}
.card p{color:#8892b0;font-size:14px;line-height:1.6}
.endpoint{font-family:monospace;color:#00ff88;background:rgba(0,255,136,0.1);padding:4px 8px;border-radius:6px;display:inline-block;margin:4px 0;font-size:13px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:16px}
.stat{background:rgba(0,204,255,0.1);border:1px solid #00ccff;border-radius:10px;padding:12px;text-align:center}
.stat .num{font-size:24px;color:#00ff88;font-weight:900}
.stat .lbl{font-size:11px;color:#8892b0;margin-top:4px}
</style>
</head>
<body>
<h1>🚀 TÀI XỈU AI v14.0 ULTRA MAX 5.0</h1>
<div>
<span class="badge">✅ 33+ MODELS</span>
<span class="badge">🧠 META-LEARNER</span>
<span class="badge">📚 ENSEMBLE</span>
<span class="badge">🔬 BACKTEST</span>
<span class="badge">📈 CALIBRATION</span>
</div>
<div class="card">
<h2>📡 API Endpoints</h2>
<p><span class="endpoint">/api/tx?game=lc79&table=hu</span> — Dự đoán chính</p>
<p><span class="endpoint">/api/pattern10</span> — 10 cầu gần nhất</p>
<p><span class="endpoint">/api/pattern10/full</span> — Pattern 10 nâng cao</p>
<p><span class="endpoint">/api/history/dudoan</span> — Lịch sử 1000 phiên</p>
<p><span class="endpoint">/api/history/dudoan/detail</span> — Chi tiết từng dự đoán</p>
<p><span class="endpoint">/api/report</span> — Báo cáo tổng hợp</p>
<p><span class="endpoint">/api/ensemble</span> — Trọng số ensemble</p>
<p><span class="endpoint">/api/backtest</span> — Backtest thủ công</p>
<p><span class="endpoint">/api/model</span> — AI model stats</p>
<p><span class="endpoint">/api/status</span> — Trạng thái toàn hệ thống</p>
</div>
<div class="card">
<h2>🎯 Learning Levels</h2>
<p>🐣 WEAK (3+) → 📗 BASIC (10+) → 📘 STANDARD (25+) → 📙 ADVANCED (50+) → 🎓 EXPERT (100+) → 🏆 MASTER (250+) → 👑 GRANDMASTER (500+) → 🔥 LEGENDARY (1000+)</p>
</div>
<div class="card">
<h2>⚠️ Disclaimer</h2>
<p>Hệ thống sử dụng ensemble 33+ model + meta-learner + backtest walk-forward. 
Confidence score được calibrate qua Platt scaling dựa trên kết quả thực tế.
KHÔNG có cam kết 100% chính xác — đây là công cụ hỗ trợ phân tích.</p>
</div>
</body>
</html>
  `);
});

// ═══════════════════════════════════════════════════════════
// START SERVER
// ═══════════════════════════════════════════════════════════
app.listen(PORT, HOST, () => {
  log(`🚀 v14.0 ULTRA MAX 5.0 running at http://${HOST}:${PORT}`);
  startAllWorkers();
  autoVerifyLoop();
});

// ═══════════════════════════════════════════════════════════
// GRACEFUL SHUTDOWN
// ═══════════════════════════════════════════════════════════
process.on('SIGINT', () => {
  log('Shutting down gracefully...');
  saveJson(CAU_MEMORY_FILE, CAU_MEMORY);
  saveSmartLearn();
  saveEnsemble();
  saveMetaLearner();
  saveAiModel();
  savePattern10Full();
  savePredLedger();
  saveLastPrediction();
  process.exit(0);
});
