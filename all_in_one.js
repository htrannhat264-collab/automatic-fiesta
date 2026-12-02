'use strict';

const path = require('path');
const os   = require('os');
const fs   = require('fs');

function loadMod(name) {
  try { return require(name); }
  catch (_) { console.error(`[BOOT] npm install express axios ws`); process.exit(1); }
}

const express   = loadMod('express');
const axios     = loadMod('axios');
const WebSocket = loadMod('ws');

const PORT        = Number(process.env.PORT) || 8080;
const HOST        = process.env.HOST || '0.0.0.0';
const MAX_HISTORY = 300;

function resolveDataDir() {
  for (const base of [process.cwd(), __dirname, os.tmpdir()]) {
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
const GLOBAL_STATE_FILE   = path.join(DATA_DIR, 'global_state.json');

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
// CONFIG
// ═══════════════════════════════════════════════════════════
const CFG = Object.freeze({
  MIN_HISTORY       : 20,
  FULL_HISTORY      : 50,
  MAX_CONSEC_LOSS   : 2,
  LOCK_DURATION     : 3,
  FORCE_CONF        : 85,
  MIN_CONF          : 50,
  MAX_CONF          : 92,
  WEAK_CONF         : 50,
  BOOK_MIN_SAMPLE   : 20,
  BOOK_MIN_CONF     : 58,
  DECAY_FACTOR      : 0.98,
  MIN_WEIGHT        : 0.3,
  MAX_WEIGHT        : 3.0,
  WEIGHT_BOOST      : 1.5,
  WEIGHT_PENALTY    : 0.7,
  MIN_SAMPLES       : 5,
  CONF_THRESHOLD    : 0.55,
  ENV_LOOKBACK      : 20,
  STREAK_MIN        : 4,
  TREND_MIN         : 0.65,
  ALT_MIN           : 0.70,
  ENTROPY_RANDOM    : 0.93,
  PATTERN_ORDERS    : [1,2,3,4,5,6,7,8,9],
});

// ═══════════════════════════════════════════════════════════
// STORES
// ═══════════════════════════════════════════════════════════
let CAU_MEMORY        = loadJson(CAU_MEMORY_FILE, {});
let SMART_LEARN_STORE = loadJson(SMART_LEARN_FILE, { patterns:{}, calibration:{}, totalLearned:0, lastDecay:Date.now() });
let PATTERN_10_STORE  = loadJson(PATTERN_10_FILE, { pattern_10:[] });
let HISTORY_DUDOAN_STORE = loadJson(HISTORY_DUDOAN_FILE, []);
let LEARNING_STORE    = loadJson(LEARNING_FILE, []);
let LC79_MD5_BOOK     = loadJson(LC79_MD5_FILE, null);
let LC79_HU_BOOK      = loadJson(LC79_HU_FILE, null);

function saveSmartLearn() { saveJson(SMART_LEARN_FILE, SMART_LEARN_STORE); }

// Global consecutive loss tracker across all games
const GLOBAL_LOSS_TRACKER = loadJson(GLOBAL_STATE_FILE, {});
function saveGlobalState() { saveJson(GLOBAL_STATE_FILE, GLOBAL_LOSS_TRACKER); }

// ═══════════════════════════════════════════════════════════
// GAME DATA STORE
// ═══════════════════════════════════════════════════════════
const GAME_STATUS = {
  '68gb':true,'789club':true,'b52':true,'betvip':true,
  'hitclub':true,'lc79':true,'luck8':true,'rikvip':true,
  'sumclub':true,'sunwin':true,
};

const DATA_STORE = {
  '68gb'   : { hu:[], md5:[] },
  '789club': { live:[], minigame:[] },
  'b52'    : { hu:[], md5:[] },
  'betvip' : { hu:[], md5:[] },
  'hitclub': { hu:[], md5:[] },
  'lc79'   : { hu:[], md5:[] },
  'luck8'  : { txhu:[], txmd5:[], tx3p:[] },
  'rikvip' : { hu:[], md5:[] },
  'sumclub': { hu:[], md5:[] },
  'sunwin' : { main:[] },
};

// ═══════════════════════════════════════════════════════════
// MIGRATION
// ═══════════════════════════════════════════════════════════
(function migrate() {
  for (const rec of HISTORY_DUDOAN_STORE) {
    if (!rec.phien_du_doan) rec.phien_du_doan = rec.Phien_nay ?? rec.phien_truoc ?? null;
    if (!rec.du_doan)       rec.du_doan       = rec.Du_doan ?? null;
    if (!rec.ket_qua_thuc)  rec.ket_qua_thuc  = rec.result ?? null;
    if (!rec.do_tin_cay)    rec.do_tin_cay    = rec.Do_tin_cay ?? 50;
    if (!rec.game)          rec.game          = 'unknown';
    if (!rec.dung_sai) {
      const r = rec.ket_qua_thuc, d = rec.du_doan;
      if (r && d) rec.dung_sai = r === d ? 'ĐÚNG' : 'SAI';
      else if (rec.Trang_thai?.includes('✅')) rec.dung_sai = 'ĐÚNG';
      else if (rec.Trang_thai?.includes('❌')) rec.dung_sai = 'SAI';
    }
  }
})();

// ═══════════════════════════════════════════════════════════
// SMART LEARN
// ═══════════════════════════════════════════════════════════
function applyDecay() {
  const days = (Date.now() - SMART_LEARN_STORE.lastDecay) / 86400000;
  if (days < 1) return;
  const decay = Math.pow(CFG.DECAY_FACTOR, days);
  for (const p of Object.values(SMART_LEARN_STORE.patterns)) {
    p.weight = Math.max(CFG.MIN_WEIGHT, p.weight * decay);
  }
  SMART_LEARN_STORE.lastDecay = Date.now();
}

function learnPatternsFromHistory(historyArr) {
  if (!historyArr || historyArr.length < 5) return;
  applyDecay();
  const rev = historyArr.slice().reverse();
  for (const order of CFG.PATTERN_ORDERS) {
    for (let i = 0; i < rev.length - order; i++) {
      const pattern = rev.slice(i, i + order).join('');
      const next = rev[i + order];
      if (!next) continue;
      if (!SMART_LEARN_STORE.patterns[pattern]) {
        SMART_LEARN_STORE.patterns[pattern] = { T:0, X:0, count:0, weight:1.0, lastUsed:Date.now(), createdAt:Date.now() };
      }
      const p = SMART_LEARN_STORE.patterns[pattern];
      p[next]++; p.count++; p.lastUsed = Date.now();
    }
  }
  const cutoff = Date.now() - 30 * 86400000;
  for (const [k, p] of Object.entries(SMART_LEARN_STORE.patterns)) {
    if (p.lastUsed < cutoff || p.count < 2) delete SMART_LEARN_STORE.patterns[k];
  }
  SMART_LEARN_STORE.totalLearned++;
  saveSmartLearn();
}

function predictFromSmartLearn(historyArr) {
  if (!historyArr || historyArr.length < 3) return { detected: false };
  let best = null, bestScore = 0;
  for (const order of CFG.PATTERN_ORDERS) {
    if (order > historyArr.length - 1) continue;
    const pattern = historyArr.slice(0, order).reverse().join('');
    const p = SMART_LEARN_STORE.patterns[pattern];
    if (!p || p.count < CFG.MIN_SAMPLES) continue;
    const tRate = p.T / p.count, xRate = p.X / p.count;
    const maxRate = Math.max(tRate, xRate);
    if (maxRate < CFG.CONF_THRESHOLD) continue;
    const score = maxRate * p.weight * order;
    if (score > bestScore) {
      bestScore = score;
      best = {
        detected:true, prediction: tRate >= xRate ? 'Tài' : 'Xỉu',
        confidence: clamp(Math.round(50 + maxRate * 45), 55, 92),
        priority:17, weight: p.weight,
        order, pattern, sampleSize: p.count,
        tRate: (tRate*100).toFixed(1), xRate: (xRate*100).toFixed(1),
        smartWeight: p.weight.toFixed(2),
        name: `SmartLearn bậc ${order} [${pattern}]`,
        patternId: 'smart_learn',
      };
    }
  }
  return best || { detected: false };
}

function updatePatternWeight(pattern, predicted, actual) {
  const p = SMART_LEARN_STORE.patterns[pattern];
  if (!p) return;
  if (predicted === actual) {
    p.weight = Math.min(CFG.MAX_WEIGHT, p.weight * CFG.WEIGHT_BOOST);
  } else {
    p.weight = Math.max(CFG.MIN_WEIGHT, p.weight * CFG.WEIGHT_PENALTY);
  }
  p.lastUsed = Date.now();
  saveSmartLearn();
}

function calibrateConfidence(cauType, baseConf) {
  if (!cauType) return baseConf;
  const cal = SMART_LEARN_STORE.calibration[cauType];
  if (!cal || cal.predicted < 20) return baseConf;
  const adj = (cal.correct / cal.predicted - 0.5) * 40;
  return clamp(Math.round(baseConf + adj), 50, 95);
}

function updateCalibration(cauType, isCorrect) {
  if (!cauType) return;
  if (!SMART_LEARN_STORE.calibration[cauType]) {
    SMART_LEARN_STORE.calibration[cauType] = { predicted:0, correct:0 };
  }
  const cal = SMART_LEARN_STORE.calibration[cauType];
  cal.predicted++;
  if (isCorrect) cal.correct++;
  saveSmartLearn();
}

// ═══════════════════════════════════════════════════════════
// ENVIRONMENT DETECTION (ENHANCED)
// ═══════════════════════════════════════════════════════════
function calcEntropy(results, windowSize = 20) {
  const w = results.slice(0, windowSize);
  if (!w.length) return 0;
  const nT = w.filter(r => r === 'Tài' || r === 'T').length;
  const p1 = nT / w.length, p2 = 1 - p1;
  if (p1 <= 0 || p2 <= 0) return 0;
  return -(p1 * Math.log2(p1) + p2 * Math.log2(p2));
}

function detectEnvironment(results) {
  if (!results || results.length < CFG.MIN_HISTORY) {
    return { type:'unknown', confidence:0, reason:`Chưa đủ ${CFG.MIN_HISTORY} cầu`, details:{}, advice:'' };
  }
  const lookback = Math.min(CFG.ENV_LOOKBACK, results.length);
  const window = results.slice(0, lookback);
  const entropy = calcEntropy(window, lookback);
  const tCount = window.filter(r => r === 'Tài').length;
  const tPct = tCount / window.length;

  let changes = 0;
  for (let i = 1; i < window.length; i++) if (window[i] !== window[i-1]) changes++;
  const altRate = window.length > 1 ? changes / (window.length - 1) : 0;

  let maxStreak = 1, cur = 1;
  for (let i = 1; i < window.length; i++) {
    if (window[i] === window[i-1]) { cur++; maxStreak = Math.max(maxStreak, cur); } else cur = 1;
  }

  // Phân tích cầu 2-2
  let pairs22 = 0, idx22 = 0;
  while (idx22 < window.length - 1) {
    if (window[idx22] === window[idx22+1]) { pairs22++; idx22 += 2; } else break;
  }

  // Phân tích cầu 3-3
  let triples33 = 0, idx33 = 0;
  while (idx33 < window.length - 2) {
    if (window[idx33] === window[idx33+1] && window[idx33+1] === window[idx33+2]) { triples33++; idx33 += 3; } else break;
  }

  if (entropy > CFG.ENTROPY_RANDOM) {
    return { type:'random', confidence:30, reason:`Entropy ${entropy.toFixed(3)} → random`, trustLevel:'low', details:{entropy,tCount,maxStreak,altRate}, advice:'Thận trọng - random' };
  }
  if (maxStreak >= CFG.STREAK_MIN) {
    const sc = window[0];
    return { type:'streak', confidence:70, reason:`Bệt ${maxStreak} ${sc}`, trustLevel:'high', streakLength:maxStreak, streakChar:sc, details:{entropy,tCount,maxStreak,altRate}, advice: maxStreak >= 6 ? '⚡ Bệt dài → BẺ' : '📈 Bệt ngắn → tiếp' };
  }
  if (altRate >= CFG.ALT_MIN) {
    return { type:'alternating', confidence:75, reason:`Đảo 1-1 ${(altRate*100).toFixed(1)}%`, trustLevel:'high', altRate:(altRate*100).toFixed(1), details:{entropy,tCount,maxStreak,altRate}, advice:'🔄 Đảo → đánh ngược' };
  }
  if (pairs22 >= 3) {
    return { type:'pattern22', confidence:72, reason:`Cầu 2-2 mạnh (${pairs22} cặp)`, trustLevel:'high', details:{entropy,tCount,maxStreak,altRate}, advice:'🎯 Cầu 2-2 → đánh theo' };
  }
  if (triples33 >= 2) {
    return { type:'pattern33', confidence:70, reason:`Cầu 3-3 (${triples33} bộ)`, trustLevel:'high', details:{entropy,tCount,maxStreak,altRate}, advice:'🎯 Cầu 3-3 → đánh theo' };
  }
  const maxPct = Math.max(tPct, 1 - tPct);
  if (maxPct >= CFG.TREND_MIN) {
    const side = tPct > 0.5 ? 'Tài' : 'Xỉu';
    return { type:'trend', confidence:65, reason:`Xu hướng ${side} ${(maxPct*100).toFixed(1)}%`, trustLevel:'medium-high', trendSide:side, trendPercent:(maxPct*100).toFixed(1), details:{entropy,tCount,maxStreak,altRate}, advice:`📊 Theo ${side}` };
  }
  return { type:'mixed', confidence:45, reason:`Hỗn hợp (ent=${entropy.toFixed(2)},T=${(tPct*100).toFixed(0)}%)`, trustLevel:'medium', details:{entropy,tCount,maxStreak,altRate}, advice:'⚖️ Chờ tín hiệu' };
}

// ═══════════════════════════════════════════════════════════
// CẦU MEMORY
// ═══════════════════════════════════════════════════════════
function makeCauSig(results, type) {
  return `${type}:${results.slice(0,6).map(r => r === 'Tài' ? 'T' : 'X').join('')}`;
}

function learnCau(sig, predicted, actual, cauInfo) {
  if (!sig) return;
  if (!CAU_MEMORY[sig]) {
    CAU_MEMORY[sig] = { type:cauInfo?.type||'unk', name:cauInfo?.name||'', correct:0, wrong:0, consecutiveWrong:0, lastUpdated:Date.now(), lastPredicted:null, lastActual:null };
  }
  const m = CAU_MEMORY[sig];
  if (predicted === actual) { m.correct++; m.consecutiveWrong = 0; }
  else { m.wrong++; m.consecutiveWrong = (m.consecutiveWrong||0) + 1; }
  m.lastPredicted = predicted; m.lastActual = actual; m.lastUpdated = Date.now();
  const keys = Object.keys(CAU_MEMORY);
  if (keys.length > 500) {
    const sorted = keys.sort((a,b) => (CAU_MEMORY[a].lastUpdated||0) - (CAU_MEMORY[b].lastUpdated||0));
    for (let i = 0; i < 100; i++) delete CAU_MEMORY[sorted[i]];
  }
  saveJson(CAU_MEMORY_FILE, CAU_MEMORY);
}

function checkCauMemory(sig) {
  const m = CAU_MEMORY[sig];
  if (!m) return { shouldReverse:false, reverseTo:null, reason:'Chưa có', stats:null, strength:0 };
  const total = m.correct + m.wrong;
  const winRate = total > 0 ? m.correct / total : 0;
  const cw = m.consecutiveWrong || 0;
  if (cw >= 2) {
    const rev = m.lastPredicted === 'Tài' ? 'Xỉu' : 'Tài';
    return { shouldReverse:true, reverseTo:rev, reason:`SAI ${cw} liên tiếp → ĐẢO ${rev}`, stats:{total,correct:m.correct,wrong:m.wrong,winRate:(winRate*100).toFixed(1),cw}, strength:3 };
  }
  if (m.lastPredicted && m.lastActual && m.lastPredicted !== m.lastActual) {
    const rev = m.lastPredicted === 'Tài' ? 'Xỉu' : 'Tài';
    return { shouldReverse:true, reverseTo:rev, reason:`Lần trước SAI → ĐẢO ${rev}`, stats:{total,correct:m.correct,wrong:m.wrong,winRate:(winRate*100).toFixed(1),cw}, strength:1 };
  }
  if (total >= 3 && winRate < 0.4) {
    const rev = m.lastPredicted === 'Tài' ? 'Xỉu' : 'Tài';
    return { shouldReverse:true, reverseTo:rev, reason:`WinRate ${(winRate*100).toFixed(1)}% → ĐẢO`, stats:{total,correct:m.correct,wrong:m.wrong,winRate:(winRate*100).toFixed(1),cw}, strength:2 };
  }
  return { shouldReverse:false, reverseTo:null, reason:`WinRate ${(winRate*100).toFixed(1)}% OK`, stats:{total,correct:m.correct,wrong:m.wrong,winRate:(winRate*100).toFixed(1),cw}, strength:0 };
}

// ═══════════════════════════════════════════════════════════
// DAILY TRACKER
// ═══════════════════════════════════════════════════════════
const DAILY_TRACKER = { date: new Date().toDateString(), totalWin:0, totalLoss:0 };
function checkDailyReset() {
  const today = new Date().toDateString();
  if (DAILY_TRACKER.date !== today) { DAILY_TRACKER.date = today; DAILY_TRACKER.totalWin = 0; DAILY_TRACKER.totalLoss = 0; }
}
function updateDailyTracker(isCorrect) { checkDailyReset(); if (isCorrect) DAILY_TRACKER.totalWin++; else DAILY_TRACKER.totalLoss++; }

// ═══════════════════════════════════════════════════════════
// ANTI-LOSS STATE
// ═══════════════════════════════════════════════════════════
const ANTI_LOSS_STATE = new Map();

function getState(key) {
  if (!ANTI_LOSS_STATE.has(key)) {
    ANTI_LOSS_STATE.set(key, {
      consecutiveLoss:0, consecutiveWin:0,
      forceReverseCooldown:0,
      hardStopActive:false,
      recoveryMode:false, recoveryWins:0,
      lastPrediction:null, lastActual:null,
      lastPhien:null,
      antiStreakLock:false, antiStreakCooldown:0,
      consecutiveCorrectAfterReverse:0,
      needsVerify:false,
      pendingSignature:null, pendingPattern:null,
      lastCauType:null,
      recentResults:[],
      // v14: adaptive threshold
      adaptiveThreshold:CFG.MAX_CONSEC_LOSS,
      successStreak:0,
      totalPredicted:0, totalCorrect:0,
    });
  }
  return ANTI_LOSS_STATE.get(key);
}

function updateState(key, predicted, actual, phien) {
  const s = getState(key);
  const isCorrect = predicted === actual;
  s.recentResults.push(isCorrect);
  if (s.recentResults.length > 50) s.recentResults.shift();
  s.lastPhien = phien;
  s.totalPredicted++;
  if (isCorrect) s.totalCorrect++;

  if (s.pendingSignature) {
    learnCau(s.pendingSignature, predicted, actual, s.lastCauType);
    s.pendingSignature = null;
  }
  if (s.pendingPattern) {
    updatePatternWeight(s.pendingPattern, predicted === 'Tài' ? 'T' : 'X', actual === 'Tài' ? 'T' : 'X');
    s.pendingPattern = null;
  }
  if (s.lastCauType?.type) updateCalibration(s.lastCauType.type, isCorrect);

  if (isCorrect) {
    s.consecutiveLoss = 0;
    s.consecutiveWin++;
    s.successStreak++;
    s.hardStopActive = false;
    s.forceReverseCooldown = Math.max(0, s.forceReverseCooldown - 1);
    s.consecutiveCorrectAfterReverse++;
    if (s.antiStreakLock) {
      s.antiStreakCooldown = Math.max(0, s.antiStreakCooldown - 1);
      if (s.antiStreakCooldown === 0) {
        s.antiStreakLock = false;
        s.consecutiveLoss = 0;
        s.needsVerify = true;
        log(`[STATE] ✅ UNLOCK ${key}`);
      }
    }
    if (s.recoveryMode) {
      s.recoveryWins++;
      if (s.recoveryWins >= 2) { s.recoveryMode = false; s.recoveryWins = 0; }
    }
    // Nếu thắng nhiều liên tiếp → thích nghi tăng ngưỡng
    if (s.successStreak >= 5) s.adaptiveThreshold = Math.min(3, CFG.MAX_CONSEC_LOSS + 1);
  } else {
    s.consecutiveWin = 0;
    s.successStreak = 0;
    s.consecutiveLoss++;
    s.consecutiveCorrectAfterReverse = 0;
    if (s.consecutiveLoss >= s.adaptiveThreshold) {
      s.hardStopActive = true;
      s.antiStreakLock = true;
      s.antiStreakCooldown = CFG.LOCK_DURATION;
      s.recoveryMode = true;
      s.recoveryWins = 0;
      s.adaptiveThreshold = CFG.MAX_CONSEC_LOSS; // Reset
      log(`[STATE] 🔒 LOCK ${key} — sai ${s.consecutiveLoss}`);
    }
  }
  s.lastPrediction = predicted;
  s.lastActual = actual;
  updateDailyTracker(isCorrect);

  // Global tracker
  if (!GLOBAL_LOSS_TRACKER[key]) GLOBAL_LOSS_TRACKER[key] = { total:0, correct:0 };
  GLOBAL_LOSS_TRACKER[key].total++;
  if (isCorrect) GLOBAL_LOSS_TRACKER[key].correct++;
  saveGlobalState();

  return isCorrect;
}

// ═══════════════════════════════════════════════════════════
// BOOK
// ═══════════════════════════════════════════════════════════
function buildBookFromHistory(historyArr, maxOrder = 9) {
  if (!historyArr || historyArr.length < 20) return null;
  const book = {};
  const rev = historyArr.slice().reverse();
  for (let order = 1; order <= maxOrder; order++) {
    for (let i = 0; i < rev.length - order; i++) {
      const pattern = rev.slice(i, i + order).join('');
      const next = rev[i + order];
      if (!book[pattern]) book[pattern] = { T:0, X:0, count:0 };
      book[pattern][next]++;
      book[pattern].count++;
    }
  }
  return book;
}

function loadBook(table) {
  const book = table === 'md5' ? LC79_MD5_BOOK : LC79_HU_BOOK;
  if (book?.book) return book;
  const arr = DATA_STORE['lc79']?.[table];
  if (arr && arr.length >= 30) {
    const ha = arr.map(d => {
      const kq = d.ket_qua || d.Ket_qua;
      return kq === 'Tài' ? 'T' : kq === 'Xỉu' ? 'X' : null;
    }).filter(Boolean);
    if (ha.length >= 20) {
      const b = buildBookFromHistory(ha, 9);
      if (b) return { book:b, history:ha, _auto:true };
    }
  }
  return book;
}

function reloadBooks() {
  LC79_MD5_BOOK = loadJson(LC79_MD5_FILE, null);
  LC79_HU_BOOK  = loadJson(LC79_HU_FILE, null);
}

function predictFromBook(historyArr, book) {
  if (!historyArr || historyArr.length < 3 || !book) return { detected:false };
  for (let order = Math.min(9, historyArr.length - 1); order >= 1; order--) {
    const pattern = historyArr.slice(0, order).reverse().join('');
    const e = book[pattern];
    if (!e || e.count < CFG.BOOK_MIN_SAMPLE) continue;
    const tC = e.T || 0, xC = e.X || 0, total = e.count;
    const prob = Math.max(tC, xC) / total;
    const pred = tC >= xC ? 'Tài' : 'Xỉu';
    const conf = Math.round(55 + prob * 40);
    if (conf < CFG.BOOK_MIN_CONF) continue;
    return { detected:true, prediction:pred, confidence:clamp(conf,55,92), order, pattern, sampleSize:total, name:`Book bậc ${order} [${pattern}]`, patternId:'book_markov' };
  }
  return { detected:false };
}

function detectLongStreak(historyArr, book) {
  if (!historyArr || historyArr.length < 5) return { detected:false };
  const first = historyArr[0];
  let streak = 1;
  for (let i = 1; i < historyArr.length; i++) { if (historyArr[i] === first) streak++; else break; }
  if (streak < 6) return { detected:false };
  const pattern = first.repeat(Math.min(streak, 5));
  const e = book?.[pattern];
  let breakProb = 0.5;
  if (e && e.count > 0) {
    const sameC = e[first === 'T' ? 'T' : 'X'] || 0;
    breakProb = 1 - sameC / e.count;
  }
  const boost = Math.min((streak - 5) * 0.08, 0.35);
  const finalProb = clamp(breakProb + boost, 0.5, 0.95);
  const forceBreak = streak >= 8;
  if (finalProb < 0.55 && !forceBreak) return { detected:false };
  const pred = first === 'T' ? 'Xỉu' : 'Tài';
  return { detected:true, prediction:pred, confidence:clamp(Math.round(55 + finalProb*35), 55, 92), streak, streakChar:first, breakProb:(finalProb*100).toFixed(1), forceBreak, name:`Bệt ${streak} ${first} → BẺ ${pred}`, patternId:'long_streak' };
}

function analyzeHistoryBias(historyArr) {
  if (!historyArr || historyArr.length < 20) return { detected:false };
  const tC = historyArr.filter(x => x === 'T').length;
  const pT = tC / historyArr.length;
  const maxP = Math.max(pT, 1 - pT);
  if (maxP < 0.58) return { detected:false };
  const side = pT > 0.5 ? 'Tài' : 'Xỉu';
  return { detected:true, prediction:side, confidence:clamp(Math.round(50 + maxP*40), 55, 78), name:`Bias ${side} ${(maxP*100).toFixed(1)}%`, patternId:'bias' };
}

// ═══════════════════════════════════════════════════════════
// CẦU DETECTION (ENHANCED v14)
// ═══════════════════════════════════════════════════════════
function detectCau(results) {
  if (!results || results.length < 4) {
    return { detected:false, type:null, length:0, predict:null, confidence:0, name:'Chưa đủ data', patternId:null, shouldBreak:false };
  }
  const r = results, N = r.length;

  // Cầu Rồng (bệt >= 6)
  let streak = 1;
  for (let i = 1; i < N; i++) { if (r[i] === r[0]) streak++; else break; }
  if (streak >= 6) {
    const pred = r[0] === 'Tài' ? 'Xỉu' : 'Tài';
    return { detected:true, type:'cau_rong', length:streak, predict:pred, confidence:clamp(75+streak,55,92), name:`Cầu Rồng ${streak} ${r[0]} → BẺ`, patternId:'cau_rong', shouldBreak:true, cauDirection:pred };
  }
  // Bệt 3-5
  if (streak >= 3) {
    const shouldBreak = streak >= 5;
    const pred = shouldBreak ? (r[0] === 'Tài' ? 'Xỉu' : 'Tài') : r[0];
    return { detected:true, type:'bet', length:streak, predict:pred, confidence:shouldBreak ? clamp(65+streak*3,55,90) : clamp(62+streak*2,55,88), name:`Cầu Bệt ${streak} ${r[0]} ${shouldBreak?'(BẺ)':'(TIẾP)'}`, patternId:'cau_bet', shouldBreak, cauDirection:pred };
  }

  // Cầu Đảo 1-1
  let alt = 1;
  for (let i = 1; i < N; i++) { if (r[i] !== r[i-1]) alt++; else break; }
  if (alt >= 4) {
    const shouldBreak = alt >= 6;
    const pred = shouldBreak ? r[0] : (r[0] === 'Tài' ? 'Xỉu' : 'Tài');
    return { detected:true, type:'dao11', length:alt, predict:pred, confidence:shouldBreak ? clamp(68+alt*2,55,88) : clamp(62+alt*2,55,82), name:`Cầu Đảo 1-1 ${alt} ${shouldBreak?'(BẺ)':'(TIẾP)'}`, patternId:'cau_dao_11', shouldBreak, cauDirection:pred };
  }

  // Cầu 2-2
  if (N >= 6) {
    let pairs = 0, i = 0;
    while (i < N - 1 && pairs < 5) { if (r[i] === r[i+1]) { pairs++; i += 2; } else break; }
    if (pairs >= 2) {
      const pred = r[0] === 'Tài' ? 'Xỉu' : 'Tài';
      return { detected:true, type:'cau22', length:pairs, predict:pred, confidence:clamp(65+pairs*3,55,80), name:`Cầu 2-2 (${pairs} cặp)`, patternId:'cau_22', shouldBreak:pairs >= 4, cauDirection:pred };
    }
  }

  // Cầu 3-3
  if (N >= 6) {
    let trips = 0, i = 0;
    while (i < N - 2 && trips < 4) { if (r[i] === r[i+1] && r[i+1] === r[i+2]) { trips++; i += 3; } else break; }
    if (trips >= 1) {
      const pred = r[0] === 'Tài' ? 'Xỉu' : 'Tài';
      return { detected:true, type:'cau33', length:trips, predict:pred, confidence:clamp(68+trips*4,55,82), name:`Cầu 3-3 (${trips} bộ)`, patternId:'cau_33', shouldBreak:trips >= 3, cauDirection:pred };
    }
  }

  // Cầu 1-2-1
  if (N >= 4 && r[0] !== r[1] && r[1] === r[2] && r[2] !== r[3] && r[0] === r[3]) {
    return { detected:true, type:'cau121', length:4, predict:r[1], confidence:72, name:'Cầu 1-2-1', patternId:'cau_121', shouldBreak:false, cauDirection:r[1] };
  }

  // Cầu 2-1-2
  if (N >= 5 && r[0] === r[1] && r[1] !== r[2] && r[2] !== r[3] && r[3] === r[4]) {
    return { detected:true, type:'cau212', length:5, predict:r[0], confidence:73, name:'Cầu 2-1-2', patternId:'cau_212', shouldBreak:false, cauDirection:r[0] };
  }

  // Cầu Nhảy Cóc
  if (N >= 6 && r[0] === r[2] && r[2] === r[4] && r[1] === r[3] && r[3] === r[5] && r[0] !== r[1]) {
    return { detected:true, type:'cau_nhay_coc', length:6, predict:r[4], confidence:76, name:'Cầu Nhảy Cóc', patternId:'cau_nhay_coc', shouldBreak:false, cauDirection:r[4] };
  }

  // Cầu 1-2-3
  if (N >= 6) {
    const p = r.slice(0,6).reverse();
    if (p[0] !== p[1] && p[1] === p[2] && p[2] === p[3] && p[3] !== p[4] && p[4] === p[5]) {
      const pred = p[0] === 'Tài' ? 'Xỉu' : 'Tài';
      return { detected:true, type:'cau123', length:6, predict:pred, confidence:74, name:'Cầu 1-2-3', patternId:'cau_123', shouldBreak:false, cauDirection:pred };
    }
  }

  // Cầu 3-2-1
  if (N >= 6) {
    const p = r.slice(0,6).reverse();
    if (p[0] === p[1] && p[1] === p[2] && p[3] === p[4] && p[2] !== p[3] && p[4] !== p[5]) {
      const pred = p[2] === 'Tài' ? 'Xỉu' : 'Tài';
      return { detected:true, type:'cau321', length:6, predict:pred, confidence:75, name:'Cầu 3-2-1', patternId:'cau_321', shouldBreak:false, cauDirection:pred };
    }
  }

  return { detected:false, type:null, length:0, predict:null, confidence:0, name:'Không có cầu', patternId:null, shouldBreak:false };
}

// ═══════════════════════════════════════════════════════════
// ANALYSIS SIGNALS
// ═══════════════════════════════════════════════════════════
function buildMarkov(results, maxOrder = 5) {
  const chain = Object.create(null);
  for (let order = 1; order <= maxOrder; order++) {
    for (let i = 0; i < results.length - order; i++) {
      const st = results.slice(i, i+order).join('');
      const nx = results[i+order];
      if (!chain[st]) chain[st] = { Tài:0, Xỉu:0, total:0 };
      chain[st][nx]++; chain[st].total++;
    }
  }
  return chain;
}

function predictMarkov(results, chain) {
  if (!results || results.length < 2) return { detected:false };
  for (let order = Math.min(5, results.length - 1); order >= 1; order--) {
    const st = results.slice(-order).join('');
    const c = chain[st];
    if (c && c.total >= 3) {
      const tC = c['Tài']||0, xC = c['Xỉu']||0;
      const prob = Math.max(tC, xC) / c.total;
      if (prob >= 0.55) {
        return { detected:true, prediction: tC >= xC ? 'Tài' : 'Xỉu', confidence:Math.round(55+prob*35), name:`Markov ${order}`, patternId:'markov' };
      }
    }
  }
  return { detected:false };
}

function analyzeEntropy(results) {
  if (results.length < 20) return { detected:false };
  const eNow = calcEntropy(results, 10), eBefore = calcEntropy(results.slice(10), 10);
  if (eNow < 0.7 && eBefore > 0.85) {
    const r5 = results.slice(0,5);
    if (r5.filter(r => r === r5[0]).length >= 4) {
      return { detected:true, prediction:r5[0], confidence:Math.round(72+(1-eNow)*15), name:`Entropy thấp → ${r5[0]}`, patternId:'entropy' };
    }
  }
  if (eNow > 0.95 && eBefore < 0.75) {
    const r3 = results.slice(0,3);
    const dom = r3.filter(r => r === r3[0]).length >= 2 ? r3[0] : null;
    if (dom) return { detected:true, prediction: dom === 'Tài' ? 'Xỉu' : 'Tài', confidence:68, name:'Entropy tăng → Đảo', patternId:'entropy' };
  }
  return { detected:false };
}

function analyzeMomentum(data) {
  if (data.length < 15) return { detected:false };
  const sums = data.slice(0,15).map(d => d.Tong ?? d.tong ?? 10.5);
  const weights = sums.map((_,i) => 15 - i);
  const wmaTai = sums.reduce((acc,s,i) => acc + (s > 10 ? weights[i] : 0), 0);
  const wmaXiu = sums.reduce((acc,s,i) => acc + (s <= 10 ? weights[i] : 0), 0);
  const totalW = weights.reduce((a,b) => a+b, 0);
  const diff = Math.abs(wmaTai/totalW - wmaXiu/totalW);
  if (diff > 0.15) {
    const dom = wmaTai > wmaXiu ? 'Tài' : 'Xỉu';
    const r3 = data.slice(0,3).map(d => d.Ket_qua ?? d.ket_qua);
    if (r3.filter(r => r === dom).length >= 2) {
      return { detected:true, prediction:dom, confidence:Math.round(66+diff*80), name:`Momentum → ${dom}`, patternId:'momentum' };
    }
  }
  return { detected:false };
}

function analyzeBayesian(results) {
  if (results.length < 15) return { detected:false };
  let logT = Math.log(0.5), logX = Math.log(0.5);
  const w = results.slice(0,15);
  for (let i = 0; i < w.length; i++) {
    const sens = i < 5 ? 0.65 : i < 10 ? 0.58 : 0.53;
    logT += Math.log(w[i] === 'Tài' ? sens : 1 - sens);
    logX += Math.log(w[i] === 'Xỉu' ? sens : 1 - sens);
  }
  const mx = Math.max(logT, logX);
  const eT = Math.exp(logT-mx), eX = Math.exp(logX-mx);
  const norm = eT + eX;
  const pT = eT/norm, pX = eX/norm;
  const diff = Math.abs(pT - pX);
  if (diff > 0.12) {
    const pred = pT > pX ? 'Xỉu' : 'Tài';
    return { detected:true, prediction:pred, confidence:Math.round(62+diff*120), name:`Bayesian → ${pred}`, patternId:'bayesian' };
  }
  return { detected:false };
}

function analyzeXuHuong(results) {
  if (results.length < 8) return { detected:false };
  const r8 = results.slice(0,8);
  const t = r8.filter(r => r === 'Tài').length;
  if (t >= 6) return { detected:true, prediction:'Xỉu', confidence:clamp(80+t*2,55,92), name:`Xu hướng ${t}/8 → Xỉu`, patternId:'xu_huong' };
  if (t <= 2) return { detected:true, prediction:'Tài', confidence:clamp(80+(8-t)*2,55,92), name:`Xu hướng ${8-t}/8 → Tài`, patternId:'xu_huong' };
  return { detected:false };
}

function analyzeKelly(results) {
  if (results.length < 20) return { detected:false };
  const r20 = results.slice(0,20);
  const pT = r20.filter(r => r === 'Tài').length / 20;
  const kelly = 2 * pT - 1;
  if (Math.abs(kelly) > 0.25) {
    const pred = kelly > 0 ? 'Tài' : 'Xỉu';
    return { detected:true, prediction:pred, confidence:Math.round(60+Math.abs(kelly)*60), name:`Kelly → ${pred}`, patternId:'kelly' };
  }
  return { detected:false };
}

// v14: Hồi quy tuyến tính ngắn hạn trên tổng xúc xắc
function analyzeRegressionTrend(data) {
  if (!data || data.length < 10) return { detected:false };
  const sums = data.slice(0,10).map(d => d.Tong ?? d.tong).filter(s => typeof s === 'number');
  if (sums.length < 8) return { detected:false };
  const n = sums.length;
  const xMean = (n - 1) / 2;
  const yMean = sums.reduce((a,b) => a+b,0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (i - xMean) * (sums[i] - yMean); den += (i - xMean) ** 2; }
  const slope = den !== 0 ? num / den : 0;
  if (Math.abs(slope) < 0.3) return { detected:false };
  // slope dương → tổng đang tăng → Tài; slope âm → Xỉu
  const pred = slope > 0 ? 'Tài' : 'Xỉu';
  const conf = clamp(Math.round(60 + Math.abs(slope) * 10), 55, 80);
  return { detected:true, prediction:pred, confidence:conf, name:`Trend Tổng slope=${slope.toFixed(2)} → ${pred}`, patternId:'regression' };
}

// v14: Phân tích chuỗi Fibonacci để phát hiện chu kỳ
function analyzeFiboCycle(results) {
  if (results.length < 13) return { detected:false };
  // Kiểm tra chu kỳ 8: nếu r[0]===r[8], r[1]===r[9]...
  let match8 = 0;
  for (let i = 0; i < 5; i++) { if (results[i] === results[i+8]) match8++; }
  if (match8 >= 4) {
    return { detected:true, prediction:results[8], confidence:70, name:`Chu kỳ 8 → ${results[8]}`, patternId:'fibo_cycle' };
  }
  // Kiểm tra chu kỳ 5
  let match5 = 0;
  for (let i = 0; i < 5; i++) { if (results[i] === results[i+5]) match5++; }
  if (match5 >= 4) {
    return { detected:true, prediction:results[5], confidence:68, name:`Chu kỳ 5 → ${results[5]}`, patternId:'fibo_cycle' };
  }
  return { detected:false };
}

// v14: Phân tích cân bằng động (mean reversion)
function analyzeMeanReversion(results) {
  if (results.length < 20) return { detected:false };
  const r20 = results.slice(0,20);
  const tCount = r20.filter(r => r === 'Tài').length;
  const imbalance = Math.abs(tCount - 10) / 20;
  if (imbalance < 0.2) return { detected:false };
  // Nếu quá lệch → đảo chiều
  const dominant = tCount > 10 ? 'Tài' : 'Xỉu';
  const revert = dominant === 'Tài' ? 'Xỉu' : 'Tài';
  const conf = clamp(Math.round(55 + imbalance * 80), 55, 80);
  return { detected:true, prediction:revert, confidence:conf, name:`Mean Revert: ${(tCount/20*100).toFixed(0)}% ${dominant} → ${revert}`, patternId:'mean_reversion' };
}

// v14: Phát hiện cầu Zigzag phức tạp
function analyzeZigzag(results) {
  if (results.length < 8) return { detected:false };
  // Zigzag 2-1 lặp: TTXTXTT..
  let zigScore = 0;
  for (let i = 0; i < Math.min(6, results.length - 2); i++) {
    if (i % 3 === 2 && results[i] !== results[i-1]) zigScore++;
    else if (i % 3 !== 2 && results[i] === results[i-1]) zigScore++;
  }
  if (zigScore >= 4) {
    const nextIdx = results.length % 3;
    const pred = nextIdx === 2 ? (results[0] === 'Tài' ? 'Xỉu' : 'Tài') : results[0];
    return { detected:true, prediction:pred, confidence:67, name:`Zigzag → ${pred}`, patternId:'zigzag' };
  }
  return { detected:false };
}

function isNoEdge(results, cauInfo) {
  if (!results || results.length < 10) return false;
  const e = calcEntropy(results, 20);
  if (e > CFG.ENTROPY_RANDOM && (!cauInfo.detected || cauInfo.length < 3)) return true;
  const r6 = results.slice(0,6);
  let chg = 0;
  for (let i = 1; i < r6.length; i++) if (r6[i] !== r6[i-1]) chg++;
  if (chg >= 4 && (!cauInfo.detected || cauInfo.confidence < 60)) return true;
  return false;
}

function evaluateGate3(data, prediction) {
  if (!data || data.length < 5) return { pass:true, score:0, reason:'No data' };
  const sums = data.slice(0,10).map(d => { const s = d.Tong??d.tong??d.point; return typeof s === 'number' ? s : null; }).filter(s => s !== null);
  if (!sums.length) return { pass:true, score:0, reason:'No sums' };
  const avg = sums.reduce((a,b) => a+b,0) / sums.length;
  if (prediction === 'Tài') {
    if (avg >= 13) return { pass:true, score:1, reason:`TB ${avg.toFixed(1)} ≥ 13 → Tài` };
    if (avg <= 11) return { pass:false, score:-1, reason:`TB ${avg.toFixed(1)} thấp` };
    return { pass:true, score:0, reason:`TB ${avg.toFixed(1)} trung tính` };
  } else {
    if (avg <= 8) return { pass:true, score:1, reason:`TB ${avg.toFixed(1)} ≤ 8 → Xỉu` };
    if (avg >= 10) return { pass:false, score:-1, reason:`TB ${avg.toFixed(1)} cao` };
    return { pass:true, score:0, reason:`TB ${avg.toFixed(1)} trung tính` };
  }
}

// ═══════════════════════════════════════════════════════════
// ANTI-STREAK v14 ENFORCE
// ═══════════════════════════════════════════════════════════
function enforceAntiStreak(prediction, state, factors) {
  if (state.antiStreakLock && state.antiStreakCooldown > 0) {
    const forced = prediction === 'Tài' ? 'Xỉu' : 'Tài';
    factors.unshift(`🔒 LOCK (sai ${state.consecutiveLoss}, còn ${state.antiStreakCooldown}p) → ${forced}`);
    return { prediction:forced, confidence:CFG.FORCE_CONF, forced:true };
  }
  if (state.consecutiveLoss >= state.adaptiveThreshold) {
    state.antiStreakLock = true;
    state.antiStreakCooldown = CFG.LOCK_DURATION;
    const forced = prediction === 'Tài' ? 'Xỉu' : 'Tài';
    factors.unshift(`🔒 KÍCH HOẠT LOCK sai ${state.consecutiveLoss} → ${forced}`);
    return { prediction:forced, confidence:CFG.FORCE_CONF, forced:true };
  }
  if (state.needsVerify) {
    state.needsVerify = false;
    factors.unshift('⚠ Verify sau unlock');
    return { prediction, confidence:Math.max(55, 70), forced:false, verifyMode:true };
  }
  return { prediction, confidence:null, forced:false };
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
function getTaiXiu(d1, d2, d3) { return (d1+d2+d3) <= 10 ? 'Xỉu' : 'Tài'; }

function addRecord(game, table, record) {
  if (!DATA_STORE[game]?.[table]) return;
  const arr = DATA_STORE[game][table];
  const idx = arr.findIndex(r => String(r.phien) === String(record.phien));
  if (idx !== -1) arr[idx] = record; else arr.unshift(record);
  if (arr.length > MAX_HISTORY) arr.pop();
}

function updatePattern10(ketQua) {
  const code = ketQua === 'Tài' ? 'T' : ketQua === 'Xỉu' ? 'X' : null;
  if (!code) return;
  PATTERN_10_STORE.pattern_10.unshift(code);
  if (PATTERN_10_STORE.pattern_10.length > 10) PATTERN_10_STORE.pattern_10.length = 10;
  saveJson(PATTERN_10_FILE, PATTERN_10_STORE);
}

function recordHistory(gameKey, phienTruoc, result, phienNay, duDoan, doTinCay, extra = {}) {
  try {
    const norm = s => (s === 'Tài'||s==='T') ? 'Tài' : (s === 'Xỉu'||s==='X') ? 'Xỉu' : String(s);
    const r = norm(result), d = norm(duDoan);
    const rec = {
      game:gameKey, phien_truoc:phienTruoc, phien_du_doan:phienNay,
      du_doan:d, ket_qua_thuc:r, dung_sai: r === d ? 'ĐÚNG' : 'SAI',
      do_tin_cay:doTinCay, ly_do:extra.ly_do||null,
      book_signal:extra.book_signal||null, cau_signal:extra.cau_signal||null,
      anti_streak:extra.anti_streak||null, smart_learn:extra.smart_learn||null,
      environment:extra.environment||null, timestamp:new Date().toISOString(),
      result:r, Phien_nay:phienNay, Du_doan:d, Do_tin_cay:doTinCay,
      Trang_thai: r === d ? '✅ ĐÚNG' : '❌ SAI',
    };
    const ei = HISTORY_DUDOAN_STORE.findIndex(h => h.game === gameKey && String(h.phien_du_doan) === String(phienNay));
    if (ei !== -1) HISTORY_DUDOAN_STORE[ei] = rec; else HISTORY_DUDOAN_STORE.unshift(rec);
    if (HISTORY_DUDOAN_STORE.length > 1000) HISTORY_DUDOAN_STORE.length = 1000;
    saveJson(HISTORY_DUDOAN_FILE, HISTORY_DUDOAN_STORE);
    LEARNING_STORE.unshift(rec);
    if (LEARNING_STORE.length > 5000) LEARNING_STORE.length = 5000;
    saveJson(LEARNING_FILE, LEARNING_STORE);
    log(`[HISTORY] ${gameKey} P${phienNay}: ${d}|${r}|${rec.dung_sai}|${doTinCay}%`);
  } catch(e) { logError('[recordHistory]', e); }
}

// ═══════════════════════════════════════════════════════════
// LEARNING STATUS
// ═══════════════════════════════════════════════════════════
function checkLearning(len) {
  if (len < CFG.MIN_HISTORY) return { canPredict:false, phase:'warmup', learned:len, needed:CFG.MIN_HISTORY, remaining:CFG.MIN_HISTORY-len, progress:Math.round(len/CFG.MIN_HISTORY*100) };
  if (len < CFG.FULL_HISTORY) return { canPredict:true, phase:'learning', learned:len, needed:CFG.MIN_HISTORY, remaining:0, progress:100, trustLevel:'medium' };
  return { canPredict:true, phase:'ready', learned:len, needed:CFG.MIN_HISTORY, remaining:0, progress:100, trustLevel:'high' };
}

// ═══════════════════════════════════════════════════════════
// MAIN PREDICTION ENGINE v14
// ═══════════════════════════════════════════════════════════
function calculatePrediction(data, type, antiLossKey) {
  if (!data || !data.length) {
    return { action:'BET', prediction:'Tài', confidence:50, phienPhanTich:null, phienDoan:null, factors:['Default'], cau:null, warning:null, noEdge:false, gates:{}, book:null, smartLearn:null, learning:null, environment:null, extra:{ ly_do:'Default', book_signal:null, cau_signal:null, anti_streak:{locked:false,consecutiveLoss:0,cooldown:0}, smart_learn:null } };
  }

  const last50 = data.slice(0, 50);
  const results = last50.map(d => d.Ket_qua ?? d.ket_qua).filter(Boolean);
  const state = getState(antiLossKey);
  const learningStatus = checkLearning(results.length);
  const environment = detectEnvironment(results);

  // PHASE: WARMUP
  if (!learningStatus.canPredict) {
    const ha = results.map(r => r === 'Tài' ? 'T' : 'X');
    if (ha.length >= 5) learnPatternsFromHistory(ha);
    const phienHT = data[0]?.Phien ?? data[0]?.phien ?? null;
    const phienDoan = phienHT != null ? (typeof phienHT === 'number' ? phienHT+1 : /^\d+$/.test(String(phienHT)) ? parseInt(phienHT,10)+1 : `${phienHT}_next`) : null;
    return {
      action:'LEARNING', prediction:results[0]||'Tài', confidence:50,
      phienPhanTich:phienHT, phienDoan,
      factors:[`🧠 HỌC ${learningStatus.learned}/${learningStatus.needed} cầu (còn ${learningStatus.remaining})`, environment.reason, `Cần thêm ${learningStatus.remaining} phiên`],
      learning:learningStatus, environment,
      extra:{ ly_do:`Warmup ${learningStatus.learned}/${learningStatus.needed}`, book_signal:null, cau_signal:null, anti_streak:{locked:false,consecutiveLoss:0,cooldown:0}, smart_learn:null, learning_phase:true, environment:environment.type },
      cau:null, warning:`🧠 Đang học (${learningStatus.learned}/${learningStatus.needed})`, noEdge:false, weakSignal:true,
      book:null, smartLearn:null, longStreak:null,
      gates:{ gate1:{pass:false,reason:'Warmup'}, gate2:{pass:true,lossStreak:0,antiStreakLock:false}, gate3:{pass:true,reason:'Warmup'} },
      antiStreak:{locked:false,cooldown:0,consecutiveLoss:0},
    };
  }

  const ha = results.map(r => r === 'Tài' ? 'T' : 'X');
  if (ha.length >= 10) learnPatternsFromHistory(ha);

  const signals = [];
  const factors = [];
  factors.push(`🌍 ${environment.type.toUpperCase()}: ${environment.advice||environment.reason}`);

  // Smart Learn
  const smartSig = predictFromSmartLearn(ha);
  let smartLearnInfo = null;
  if (smartSig.detected) {
    signals.push(smartSig);
    smartLearnInfo = { order:smartSig.order, pattern:smartSig.pattern, sampleSize:smartSig.sampleSize, prediction:smartSig.prediction, confidence:smartSig.confidence, weight:smartSig.smartWeight };
    factors.push(`🧠 ${smartSig.name}`);
  }

  // Book signals
  const bookData = loadBook(type);
  let bookSig = null, longStreakSig = null, biasSig = null;
  if (bookData?.book && bookData?.history?.length >= 3) {
    bookSig = predictFromBook(bookData.history, bookData.book);
    if (bookSig.detected) signals.push({ ...bookSig, priority:18, weight:2.2 });
    longStreakSig = detectLongStreak(bookData.history, bookData.book);
    if (longStreakSig.detected) signals.push({ ...longStreakSig, priority:16, weight:2.0 });
    biasSig = analyzeHistoryBias(bookData.history);
    if (biasSig.detected) signals.push({ ...biasSig, priority:8, weight:1.2 });
  }

  // Core signals
  const chain = buildMarkov(results, 5);
  const push = (res, priority, weight) => { if (res.detected) signals.push({ ...res, priority, weight }); };
  push(predictMarkov(results, chain), 16, 2.0);
  push(analyzeEntropy(results),       15, 1.6);
  push(analyzeMomentum(last50),       14, 1.4);
  push(analyzeBayesian(results),      13, 1.8);
  push(analyzeXuHuong(results),       10, 1.3);
  push(analyzeKelly(results),         11, 1.5);
  // v14 new signals
  push(analyzeRegressionTrend(last50), 12, 1.6);
  push(analyzeFiboCycle(results),      9,  1.2);
  push(analyzeMeanReversion(results),  10, 1.4);
  push(analyzeZigzag(results),         8,  1.1);

  // Fallback
  if (signals.length === 0) {
    const r = results;
    const fb = { prediction:r[0]||'Tài', confidence:55, priority:5, weight:1.0, name:'Fallback: theo kết quả gần nhất', patternId:'fallback' };
    signals.push(fb);
    factors.push(`Fallback: ${fb.name}`);
  }

  // Scoring
  let taiScore = 0, xiuScore = 0;
  for (const p of signals) {
    const score = (p.confidence||60) * (p.priority||5) * (p.weight||1.0);
    if (p.prediction === 'Tài') taiScore += score; else xiuScore += score;
  }
  let finalPred = taiScore >= xiuScore ? 'Tài' : 'Xỉu';

  const agreeT = signals.filter(p => p.prediction === 'Tài').length;
  const agreeX = signals.length - agreeT;
  let baseConf = Math.round(55 + (Math.max(agreeT,agreeX) / signals.length) * 30);

  // Book priority
  if (bookSig?.detected && bookSig.confidence >= 62) {
    const power = bookSig.sampleSize >= 30 ? 3 : bookSig.sampleSize >= 15 ? 2 : 1;
    if (bookSig.prediction !== finalPred || power >= 2) {
      finalPred = bookSig.prediction;
      baseConf = Math.max(baseConf, bookSig.confidence);
      factors.unshift(`📚 BOOK PRIORITY (n=${bookSig.sampleSize}): ${bookSig.name}`);
    }
  }

  // Long streak priority
  if (longStreakSig?.detected) {
    if (longStreakSig.prediction !== finalPred) {
      finalPred = longStreakSig.prediction;
      baseConf = Math.max(baseConf, longStreakSig.confidence);
    }
    if (longStreakSig.forceBreak) {
      finalPred = longStreakSig.prediction;
      baseConf = Math.max(baseConf, 75);
      factors.unshift(`⚡ FORCE BREAK streak ${longStreakSig.streak}`);
    }
  }

  // Cầu detection
  const cauInfo = detectCau(results);
  let cauResult = { action:'PASS', prediction:finalPred, cau:null, signature:null };

  if (cauInfo.detected) {
    const sig = makeCauSig(results, cauInfo.type);
    const mem = checkCauMemory(sig);
    let cauPred = finalPred;
    let cauReason = cauInfo.name;
    let reversed = false;

    if (mem.shouldReverse) {
      cauPred = mem.reverseTo;
      cauReason = mem.reason;
      reversed = true;
    } else if (cauInfo.shouldBreak) {
      cauPred = cauInfo.cauDirection || (cauInfo.predict === 'Tài' ? 'Xỉu' : 'Tài');
      cauReason = `${cauInfo.name} → BẺ`;
      reversed = true;
    } else {
      cauPred = cauInfo.predict;
    }

    state.lastCauType = { type:cauInfo.type, predicted:cauPred, detectedAt:Date.now() };
    state.pendingSignature = sig;

    if (cauInfo.confidence >= 60 || reversed) {
      finalPred = cauPred;
      baseConf = Math.max(baseConf, cauInfo.confidence);
      factors.unshift(cauReason);
    }

    cauResult = {
      action:'BET', prediction:cauPred, cau: {
        type:cauInfo.type, length:cauInfo.length, name:cauInfo.name,
        cauPrediction:cauInfo.predict, shouldBreak:cauInfo.shouldBreak||false,
        reversed, signature:sig, memoryStats:mem.stats, memoryReason:mem.reason, memoryStrength:mem.strength||0,
      },
      signature:sig,
    };

    if (mem.strength >= 2) { baseConf = Math.min(CFG.MAX_CONF, baseConf + 6); }
  }

  // Environment boosting
  if (environment.type === 'streak' && environment.streakLength >= 7) {
    const side = environment.streakChar === 'Tài' ? 'Xỉu' : 'Tài';
    if (finalPred !== side) { finalPred = side; factors.unshift(`🔥 ENV STREAK BẺ → ${side}`); }
    baseConf = Math.max(baseConf, 80);
  }
  if (environment.type === 'alternating') {
    const altPred = results[0] === 'Tài' ? 'Xỉu' : 'Tài';
    if (finalPred !== altPred) { finalPred = altPred; factors.unshift(`🔄 ENV ALT → ${altPred}`); }
    baseConf = Math.max(baseConf, 72);
  }

  // Gate 1: no edge
  const noEdge = isNoEdge(results, cauInfo);
  if (noEdge) { baseConf = Math.min(baseConf, CFG.WEAK_CONF); factors.push('Vùng nhiễu → 50%'); }

  // Gate 3: sum analysis
  const gate3 = evaluateGate3(data, finalPred);
  if (!gate3.pass && gate3.score < 0) { baseConf = Math.max(CFG.MIN_CONF, baseConf - 10); factors.push(`Gate3: ${gate3.reason}`); }
  else if (gate3.score > 0) { baseConf = Math.min(CFG.MAX_CONF, baseConf + 5); }

  // Confidence floor by loss streak
  const lossFloor = { 0:50, 1:58, 2:65, 3:72, 4:80 };
  const floor = lossFloor[Math.min(state.consecutiveLoss, 4)] || 50;
  if (baseConf < floor) baseConf = floor;

  if (cauInfo.type) baseConf = calibrateConfidence(cauInfo.type, baseConf);

  // Cross-check penalty
  if (signals.length >= 2) {
    const sorted = [...signals].sort((a,b) => (b.priority*b.weight) - (a.priority*a.weight));
    if (sorted[0].prediction !== sorted[1].prediction) baseConf = Math.max(CFG.MIN_CONF, baseConf - 12);
  }

  // Balance check
  const totalScore = taiScore + xiuScore;
  if (totalScore > 0 && Math.abs(taiScore-xiuScore)/totalScore < 0.05) baseConf = Math.max(CFG.MIN_CONF, baseConf - 8);

  let finalConf = clamp(Math.round(baseConf), CFG.MIN_CONF, CFG.MAX_CONF);

  // Anti-streak
  const asResult = enforceAntiStreak(finalPred, state, factors);
  if (asResult.forced) { finalPred = asResult.prediction; finalConf = asResult.confidence; }
  else if (asResult.verifyMode) finalConf = Math.min(finalConf, 70);

  // Weak signal
  let weakSignal = false;
  if (noEdge || finalConf < 55) { finalConf = CFG.WEAK_CONF; weakSignal = true; }

  if (smartSig.detected) state.pendingPattern = smartSig.pattern;

  const phienHT = data[0]?.Phien ?? data[0]?.phien ?? null;
  const phienDoan = phienHT != null ? (typeof phienHT === 'number' ? phienHT+1 : /^\d+$/.test(String(phienHT)) ? parseInt(phienHT,10)+1 : `${phienHT}_next`) : null;
  const warning = calcEntropy(results, 20) > 0.95 ? '⚠ Entropy cao → dữ liệu random' : null;

  return {
    action:'BET', prediction:finalPred, confidence:finalConf,
    phienPhanTich:phienHT, phienDoan,
    factors:factors.slice(0,8),
    learning:learningStatus, environment,
    extra:{
      ly_do:factors[0]||null,
      book_signal:bookSig?.detected ? { order:bookSig.order, pattern:bookSig.pattern, confidence:bookSig.confidence, sampleSize:bookSig.sampleSize } : null,
      cau_signal:cauInfo.detected ? { type:cauInfo.type, length:cauInfo.length, name:cauInfo.name } : null,
      anti_streak:{ locked:state.antiStreakLock, consecutiveLoss:state.consecutiveLoss, cooldown:state.antiStreakCooldown },
      smart_learn:smartLearnInfo, environment:environment.type, learning_phase:false,
    },
    cau:cauResult.cau, warning, noEdge, weakSignal,
    book:bookSig?.detected ? { pattern:bookSig.pattern, order:bookSig.order, sampleSize:bookSig.sampleSize, prediction:bookSig.prediction, confidence:bookSig.confidence } : null,
    smartLearn:smartLearnInfo,
    longStreak:longStreakSig?.detected ? { streak:longStreakSig.streak, streakChar:longStreakSig.streakChar, breakProb:longStreakSig.breakProb, forceBreak:longStreakSig.forceBreak } : null,
    gates:{
      gate1:{ pass:!noEdge, reason:noEdge?'Nhiễu':'OK' },
      gate2:{ pass:state.consecutiveLoss < 2, lossStreak:state.consecutiveLoss, antiStreakLock:state.antiStreakLock },
      gate3:gate3,
    },
    antiStreak:{ locked:state.antiStreakLock, cooldown:state.antiStreakCooldown, consecutiveLoss:state.consecutiveLoss },
  };
}

// ═══════════════════════════════════════════════════════════
// COMPACT RESPONSE
// ═══════════════════════════════════════════════════════════
function buildResponse(data, result) {
  const first = data?.[0] ?? {};
  const phienHT = first.Phien ?? first.phien ?? null;
  let phienDoan = result.phienDoan;
  if (!phienDoan && phienHT != null) {
    phienDoan = typeof phienHT === 'number' ? phienHT+1 : /^\d+$/.test(String(phienHT)) ? parseInt(phienHT,10)+1 : `${phienHT}_next`;
  }
  return {
    phien:phienHT, ketQua:first.Ket_qua??first.ket_qua??null,
    tong:typeof(first.Tong??first.tong)==='number'?(first.Tong??first.tong):null,
    phienDoan, duDoan:result.prediction??'Tài', tiLe:`${result.confidence??50}%`,
  };
}

// ═══════════════════════════════════════════════════════════
// LAST PREDICTION STORE
// ═══════════════════════════════════════════════════════════
const LAST_PREDICTION = new Map();
(function restore() {
  const saved = loadJson(LAST_PRED_FILE, {});
  if (saved && typeof saved === 'object') {
    let n = 0;
    for (const [k,v] of Object.entries(saved)) { LAST_PREDICTION.set(k,v); n++; }
    if (n > 0) log(`[RESTORE] ${n} pending`);
  }
})();
function saveLP() { try { saveJson(LAST_PRED_FILE, Object.fromEntries(LAST_PREDICTION)); } catch(_){} }
function setLP(k,d) { LAST_PREDICTION.set(k,d); saveLP(); }
function delLP(k) { LAST_PREDICTION.delete(k); saveLP(); }

// ═══════════════════════════════════════════════════════════
// PREDICT CACHE
// ═══════════════════════════════════════════════════════════
const PREDICT_CACHE = new Map();
function getCached(key) { const c = PREDICT_CACHE.get(key); if (c && Date.now()-c.ts < 2000) return c.data; return null; }
function setCache(key, data) {
  PREDICT_CACHE.set(key, { data, ts:Date.now() });
  if (PREDICT_CACHE.size > 100) { const now = Date.now(); for (const [k,v] of PREDICT_CACHE) if (now-v.ts > 4000) PREDICT_CACHE.delete(k); }
}

// ═══════════════════════════════════════════════════════════
// FETCH HELPERS
// ═══════════════════════════════════════════════════════════
function transformLC79(apiData) {
  if (!apiData?.list || !Array.isArray(apiData.list)) return null;
  return apiData.list.map(item => ({ Phien:item.id, Ket_qua:item.resultTruyenThong==='TAI'?'Tài':'Xỉu', Xuc_xac_1:item.dices[0], Xuc_xac_2:item.dices[1], Xuc_xac_3:item.dices[2], Tong:item.point }));
}
async function fetchLC79Hu() {
  try { return transformLC79((await axios.get('https://wtx.tele68.com/v1/tx/sessions', { timeout:10000 })).data); }
  catch(_) { return null; }
}
async function fetchLC79Md5() {
  try { return transformLC79((await axios.get('https://wtxmd52.tele68.com/v1/txmd5/sessions', { timeout:10000 })).data); }
  catch(_) { return null; }
}

async function fetchGeneric(game, table) {
  try {
    const API_MAP = {
      '68gb_hu'    :'http://160.250.5.186:3201/api/68/xanh',
      '68gb_md5'   :'http://160.250.5.186:3050/api/68/md5',
      'betvip_hu'  :'https://wtx.macminim6.online/v1/tx/sessions',
      'betvip_md5' :'https://wtxmd52.macminim6.online/v1/txmd5/sessions',
      'lc79_hu'    :'https://wtx.tele68.com/v1/tx/sessions',
      'lc79_md5'   :'https://wtxmd52.tele68.com/v1/txmd5/sessions',
      'luck8_txhu' :'https://luck8bot.com/api/GetNewLottery/Taixiu',
      'luck8_txmd5':'https://luck8bot.com/api/GetNewLottery/TaixiuMd5',
      'luck8_tx3p' :'https://luck8bot.com/api/GetNewLottery/TaixiuMd3',
    };
    const url = API_MAP[`${game}_${table}`];
    if (!url) return null;
    const data = (await axios.get(url, { headers:{'User-Agent':'Mozilla/5.0'}, timeout:8000 })).data;
    if (game === '68gb') {
      const sid = data.Phien; if (!sid) return null;
      const d = [data.Xuc_xac_1,data.Xuc_xac_2,data.Xuc_xac_3];
      return [{ phien:sid, ket_qua:getTaiXiu(d[0],d[1],d[2]), tong:d.reduce((a,b)=>a+b,0) }];
    }
    if (game === 'betvip' || game === 'lc79') {
      if (data?.list?.length > 0) return data.list.map(item => ({ phien:item.id, ket_qua:item.resultTruyenThong==='TAI'?'Tài':'Xỉu', tong:item.point }));
    }
    if (game === 'luck8') {
      if (data?.state === 1 && data.data) {
        const d = data.data; const codes = (d.OpenCode||'').split(',');
        if (codes.length === 3) { const dices = codes.map(Number); return [{ phien:d.ID, ket_qua:getTaiXiu(dices[0],dices[1],dices[2]), tong:dices.reduce((a,b)=>a+b,0) }]; }
      }
    }
    return null;
  } catch(_) { return null; }
}

// ═══════════════════════════════════════════════════════════
// AUTO VERIFY
// ═══════════════════════════════════════════════════════════
function autoVerifyLoop() {
  setInterval(async () => {
    try {
      const hu = await fetchLC79Hu();
      if (hu?.length > 0) {
        const p = LAST_PREDICTION.get('lc79_hu');
        if (p) {
          const actual = hu.find(d => String(d.Phien) === String(p.phien));
          if (actual) { updateState('lc79_hu', p.prediction, actual.Ket_qua, p.phien); recordHistory('lc79_hu', p.currentPhien, actual.Ket_qua, p.phien, p.prediction, p.confidence, p.extra||{}); updatePattern10(actual.Ket_qua); delLP('lc79_hu'); }
        }
      }
      const md5 = await fetchLC79Md5();
      if (md5?.length > 0) {
        const p = LAST_PREDICTION.get('lc79_md5');
        if (p) {
          const actual = md5.find(d => String(d.Phien) === String(p.phien));
          if (actual) { updateState('lc79_md5', p.prediction, actual.Ket_qua, p.phien); recordHistory('lc79_md5', p.currentPhien, actual.Ket_qua, p.phien, p.prediction, p.confidence, p.extra||{}); updatePattern10(actual.Ket_qua); delLP('lc79_md5'); }
        }
      }
      for (const [game, tables] of Object.entries(DATA_STORE)) {
        for (const [table, arr] of Object.entries(tables)) {
          const key = `${game}_${table}`;
          const p = LAST_PREDICTION.get(key);
          if (!p) continue;
          let sa = arr;
          if (!sa.length && game !== 'lc79') { const f = await fetchGeneric(game, table); if (f?.length) sa = f; }
          const actual = sa.find(d => String(d.phien) === String(p.phien));
          if (actual) {
            const kq = actual.ket_qua || actual.Ket_qua;
            if (!kq) continue;
            updateState(key, p.prediction, kq, p.phien);
            recordHistory(key, p.currentPhien, kq, p.phien, p.prediction, p.confidence, p.extra||{});
            updatePattern10(kq);
            delLP(key);
          }
        }
      }
    } catch(e) { logError('[AutoVerify]', e); }
  }, 5000);
}

// ═══════════════════════════════════════════════════════════
// WORKERS
// ═══════════════════════════════════════════════════════════
function workerGeightdors(gameId, platformId, table, gid, isMd5) {
  const url = `https://jakpotgwab.geightdors.net/glms/v1/notify/taixiu?platform_id=${platformId}&gid=${gid}`;
  let lastSid = null, sidForTx = null;
  const poll = async () => {
    if (!GAME_STATUS[gameId]) { setTimeout(poll, 2000); return; }
    try {
      const data = (await axios.get(url, { headers:{'User-Agent':'Mozilla/5.0'}, timeout:5000 })).data;
      if (data?.status === 'OK' && Array.isArray(data.data)) {
        if (!isMd5) for (const g of data.data) if (g.cmd === 1008) sidForTx = g.sid;
        for (const g of data.data) {
          if (isMd5 && g.cmd === 2006) { const {sid,d1,d2,d3} = g; if (sid && sid !== lastSid && d1 != null) { lastSid = sid; addRecord(gameId, table, { phien:sid, xuc_xac:[d1,d2,d3], tong:d1+d2+d3, ket_qua:getTaiXiu(d1,d2,d3) }); } }
          else if (!isMd5 && g.cmd === 1003) { const {d1,d2,d3} = g; if (sidForTx && sidForTx !== lastSid && d1 != null) { lastSid = sidForTx; addRecord(gameId, table, { phien:lastSid, xuc_xac:[d1,d2,d3], tong:d1+d2+d3, ket_qua:getTaiXiu(d1,d2,d3) }); sidForTx = null; } }
        }
      }
    } catch(_) {}
    setTimeout(poll, 3000);
  };
  poll();
}

function workerWtx(gameId, table, url) {
  let lastSid = null;
  const poll = async () => {
    if (!GAME_STATUS[gameId]) { setTimeout(poll, 2000); return; }
    try {
      const data = (await axios.get(url, { headers:{'User-Agent':'Mozilla/5.0'}, timeout:5000 })).data;
      if (data?.list?.length > 0) {
        const s = data.list[0]; const sid = s.id; const dices = s.dices||[];
        if (sid && sid !== lastSid && dices.length === 3) { lastSid = sid; addRecord(gameId, table, { phien:sid, xuc_xac:dices, tong:dices.reduce((a,b)=>a+b,0), ket_qua:getTaiXiu(dices[0],dices[1],dices[2]) }); }
      }
    } catch(_) {}
    setTimeout(poll, 3000);
  };
  poll();
}

function worker68gb(table, apiUrl) {
  let lastSid = null;
  const poll = async () => {
    if (!GAME_STATUS['68gb']) { setTimeout(poll, 2000); return; }
    try {
      const r = (await axios.get(apiUrl, { headers:{'User-Agent':'Mozilla/5.0'}, timeout:5000 })).data;
      const sid = r.Phien;
      if (sid && sid !== lastSid) { lastSid = sid; const d = [r.Xuc_xac_1,r.Xuc_xac_2,r.Xuc_xac_3]; addRecord('68gb', table, { phien:sid, xuc_xac:d, tong:d.reduce((a,b)=>a+b,0), ket_qua:getTaiXiu(d[0],d[1],d[2]) }); }
    } catch(_) {}
    setTimeout(poll, 2000);
  };
  poll();
}

function workerLuck8(table, apiUrl) {
  let lastSid = null;
  const poll = async () => {
    if (!GAME_STATUS['luck8']) { setTimeout(poll, 2000); return; }
    try {
      const r = (await axios.get(apiUrl, { headers:{'User-Agent':'Mozilla/5.0'}, timeout:5000 })).data;
      if (r?.state === 1 && r.data) {
        const d = r.data; const sid = d.ID; const codes = (d.OpenCode||'').split(',');
        if (sid && sid !== lastSid && codes.length === 3) { lastSid = sid; const dices = codes.map(Number); addRecord('luck8', table, { phien:sid, xuc_xac:dices, tong:dices.reduce((a,b)=>a+b,0), ket_qua:getTaiXiu(dices[0],dices[1],dices[2]) }); }
      }
    } catch(_) {}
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
            if (gd.sessionId && (gd.resultRaw||gd.aM)) {
              const ds = String(gd.resultRaw||gd.aM);
              if (ds.length === 3 && /^\d+$/.test(ds)) { const d = [+ds[0],+ds[1],+ds[2]]; addRecord('789club','live',{ phien:gd.sessionId, xuc_xac:d, tong:d.reduce((a,b)=>a+b,0), ket_qua:getTaiXiu(d[0],d[1],d[2]) }); }
            }
          }
        } catch(_) {}
      });
      ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 5000); });
      ws.on('error', () => { try { ws.close(); } catch(_) {} });
    } catch(_) { setTimeout(connect, 5000); }
  };
  connect();
}

function worker789clubMinigame() {
  const WS_URL = 'wss://websocket.atpman.net/websocket';
  const HEADERS = { 'Origin':'https://play.789club.wien','User-Agent':'Mozilla/5.0' };
  const LOGIN_MSG = [1,'MiniGame','wanglin2019aaand','WamgLin2091',{info:JSON.stringify({ipAddress:'113.185.45.88',wsToken:'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJnZW5kZXIiOjAsImNhblZpZXdTdGF0IjpmYWxzZSwiZGlzcGxheU5hbWUiOiJlbXlldTE3ODljbHVuIiwiYm90IjowLCJpc01lcmNoYW50IjpmYWxzZSwidmVyaWZpZWRCYW5rQWNjb3VudCI6ZmFsc2UsInBsYXlFdmVudExvYmJ5IjpmYWxzZSwiY3VzdG9tZXJJZCI6NjU3NjU3NjksImFmZklkIjoiNzg5IiwiYmFubmVkIjpmYWxzZSwiYnJhbmQiOiI3ODkuY2x1YiIsInRpbWVzdGFtcCI6MTc2NjQ3MDk1NTY4OCwibG9ja0dhbWVzIjpbXSwiYW1vdW50IjowLCJsb2NrQ2hhdCI6ZmFsc2UsInBob25lVmVyaWZpZWQiOmZhbHNlLCJpcEFkZHJlc3MiOiIxMTMuMTg1LjQ1Ljg4IiwibXV0ZSI6ZmFsc2UsImF2YXRhciI6Imh0dHBzOi8vYXBpLnhldWkuaW8vaW1hZ2VzL2F2YXRhci9hdmF0YXJfMjUucG5nIiwicGxhdGZvcm1JZCI6NSwidXNlcklkIjoiMjFkMTUxMjEtYjIzOC00ZDIyLTgzMTMtNGI3YjYwN2VhZjIxIiwicmVnVGltZSI6MTc2NjQ3MDkzMDEwNCwicGhvbmUiOiIiLCJkZXBvc2l0IjpmYWxzZSwidXNlcm5hbWUiOiJTOF93YW5nbGluMjAxOWFhYW5kIn0.F5jr6g1BPGMQ-5EPRdck-PDvVDXcahyGySOFSjyNEuE',locale:'vi',userId:'21d15121-b238-4d22-8313-4b7b607eaf21',username:'S8_wanglin2019aaand',timestamp:1766470955689,refreshToken:'34ed90232de44567aec7d4752b021717.e8cd9e15f74c42fb8bd491e395d73ab1'}),signature:'55A3202A0554F20C01D09CD018386265C93B292E843BE3722766912A8F01ACF50E9574D88D52FAFDABEBD4794D3306C87021EF3DD6B25DA102872D23C7C31A0F1D3EB99C0714968A64F6C40335726EB999F1CEAE49BC0954EABA48189E1BBE61BD40C898CA4D683DA76E24386F4431772D05BC8142DAEBFA90E27A9C250A5ED3'}];
  const SUBSCRIBE_TX = [6,'MiniGame','taixiuCommonPlugin',{cmd:2100}];
  const SUBSCRIBE_LOBBY = [6,'MiniGame','lobbyPlugin',{cmd:10001}];
  let ws, ka = null;
  const connect = () => {
    if (!GAME_STATUS['789club']) { setTimeout(connect, 2000); return; }
    try {
      ws = new WebSocket(WS_URL, { headers:HEADERS });
      ws.on('open', () => {
        ws.send(JSON.stringify(LOGIN_MSG));
        setTimeout(() => { if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(SUBSCRIBE_TX)); ws.send(JSON.stringify(SUBSCRIBE_LOBBY)); } }, 1000);
        ka = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) { ws.send('2'); ws.send(JSON.stringify(SUBSCRIBE_TX)); } else { clearInterval(ka); ka = null; } }, 10000);
      });
      ws.on('message', msg => {
        try {
          const data = JSON.parse(msg);
          if (Array.isArray(data) && data.length >= 2 && typeof data[1] === 'object' && data[1].cmd === 2106) {
            const {sid,d1,d2,d3} = data[1];
            if (sid && d1 && d2 && d3) addRecord('789club','minigame',{ phien:sid, xuc_xac:[d1,d2,d3], tong:d1+d2+d3, ket_qua:getTaiXiu(d1,d2,d3) });
          }
        } catch(_) {}
      });
      ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 5000); });
      ws.on('error', () => { try { ws.close(); } catch(_) {} });
    } catch(_) { setTimeout(connect, 5000); }
  };
  connect();
}

function workerSunwin() {
  const WS_URL = 'wss://websocket.azhkthg1.net/websocket?token=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJhbW91bnQiOjAsInVzZXJuYW1lIjoiU0NfYXBpc3Vud2luMTIzIn0.hgrRbSV6vnBwJMg9ZFtbx3rRu9mX_hZMZ_m5gMNhkw0';
  const HEADERS = { 'Origin':'https://play.sun.win' };
  const INIT_MSGS = [
    [1,'MiniGame','GM_apivopnhaan','WangLin',{info:JSON.stringify({ipAddress:'113.185.45.88',wsToken:'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJnZW5kZXIiOjAsImNhblZpZXdTdGF0IjpmYWxzZSwiZGlzcGxheU5hbWUiOiJwbGFtYW1hIiwiYm90IjowLCJpc01lcmNoYW50IjpmYWxzZSwidmVyaWZpZWRCYW5rQWNjb3VudCI6ZmFsc2UsInBsYXlFdmVudExvYmJ5IjpmYWxzZSwiY3VzdG9tZXJJZCI6MzMxNDgxMTYyLCJhZmZJZCI6IkdFTVdJTiIsImJhbm5lZCI6ZmFsc2UsImJyYW5kIjoiZ2VtIiwidGltZXN0YW1wIjoxNzY2NDc0NzgwMDA2LCJsb2NrR2FtZXMiOltdLCJhbW91bnQiOjAsImxvY2tDaGF0IjpmYWxzZSwicGhvbmVWZXJpZmllZCI6ZmFsc2UsImlwQWRkcmVzcyI6IjExMy4xODUuNDUuODgiLCJtdXRlIjpmYWxzZSwiYXZhdGFyIjoiaHR0cHM6Ly9pbWFnZXMuc3dpbnNob3AubmV0L2ltYWdlcy9hdmF0YXIvYXZhdGFyXzE4LnBuZyIsInBsYXRmb3JtSWQiOjUsInVzZXJJZCI6IjZhOGI0ZDM4LTFlYzEtNDUxYi1hYTA1LWYyZDkwYWFhNGM1MCIsInJlZ1RpbWUiOjE3NjY0NzQ3NTEzOTEsInBob25lIjoiIiwiZGVwb3NpdCI6ZmFsc2UsInVzZXJuYW1lIjoiR01fYXBpdm9wbmhhYW4ifQ.YFOscbeojWNlRo7490BtlzkDGYmwVpnlgOoh04oCJy4',locale:'vi',userId:'6a8b4d38-1ec1-451b-aa05-f2d90aaa4c50',username:'GM_apivopnhaan',timestamp:1766474780007,refreshToken:'63d5c9be0c494b74b53ba150d69039fd.7592f06d63974473b4aaa1ea849b2940'}),signature:'66772A1641AA8B18BD99207CE448EA00ECA6D8A4D457C1FF13AB092C22C8DECF0C0014971639A0FBA9984701A91FCCBE3056ABC1BE1541D1C198AA18AF3C45595AF6601F8B048947ADF8F48A9E3E074162F9BA3E6C0F7543D38BD54FD4C0A2C56D19716CC5353BBC73D12C3A92F78C833F4EFFDC4AB99E55C77AD2CDFA91E296'}],
    [6,'MiniGame','taixiuPlugin',{cmd:1005}],
    [6,'MiniGame','lobbyPlugin',{cmd:10001}],
  ];
  let ws, curSid = null, ka = null;
  const connect = () => {
    if (!GAME_STATUS['sunwin']) { setTimeout(connect, 2000); return; }
    try {
      ws = new WebSocket(WS_URL, { headers:HEADERS });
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
            const {d1,d2,d3} = payload;
            if (d1 != null && d2 != null && d3 != null) { addRecord('sunwin','main',{ phien:curSid||payload.sid, xuc_xac:[d1,d2,d3], tong:d1+d2+d3, ket_qua:getTaiXiu(d1,d2,d3) }); curSid = null; }
          }
        } catch(_) {}
      });
      ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 3000); });
      ws.on('error', () => { try { ws.close(); } catch(_) {} });
    } catch(_) { setTimeout(connect, 3000); }
  };
  connect();
}

function workerSumclub() {
  const SERVERS = [
    { base:'https://taixiu.apisum.pro', hub:'luckydiceHub', tid:1, table:'hu' },
    { base:'https://taixiu1.apisum.pro', hub:'luckydice1Hub', tid:2, table:'md5' },
  ];
  const HEADERS = { 'User-Agent':'Mozilla/5.0','Origin':'https://play.sum.vin' };
  SERVERS.forEach(sv => {
    const connect = async () => {
      if (!GAME_STATUS['sumclub']) { setTimeout(connect, 2000); return; }
      try {
        const neg = await axios.get(`${sv.base}/signalr/negotiate?clientProtocol=1.5`, { headers:HEADERS, timeout:5000 });
        const token = neg.data.ConnectionToken;
        if (!token) { setTimeout(connect, 3000); return; }
        const wsUrl = `${sv.base.replace('https','wss')}/signalr/connect?transport=webSockets&connectionToken=${encodeURIComponent(token)}&connectionData=${encodeURIComponent(JSON.stringify([{name:sv.hub}]))}&clientProtocol=1.5&tid=${sv.tid}`;
        const ws = new WebSocket(wsUrl, { headers:HEADERS });
        let ka = null;
        ws.on('open', () => {
          ws.send(JSON.stringify([1,'MiniGame','GM_apivopnha','tiendat',{info:'{}',signature:''}]));
          ws.send(JSON.stringify([6,'MiniGame','taixiuPlugin',{cmd:1005}]));
          ka = setInterval(() => { if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({M:'PingPong',H:sv.hub,I:Date.now()})); ws.send('{"type":6}'); } else { clearInterval(ka); ka = null; } }, 5000);
        });
        ws.on('message', msg => {
          try {
            const data = JSON.parse(msg);
            for (const m of data.M||[]) {
              if (m.M === 'sessionInfo' && m.A) {
                const res = m.A[0]?.Result||{};
                const d1 = res.Dice1||0, d2 = res.Dice2||0, d3 = res.Dice3||0;
                if (d1 > 0 && d2 > 0 && d3 > 0) addRecord('sumclub', sv.table, { phien:m.A[0].SessionID, xuc_xac:[d1,d2,d3], tong:d1+d2+d3, ket_qua:getTaiXiu(d1,d2,d3) });
              }
            }
          } catch(_) {}
        });
        ws.on('close', () => { if (ka) { clearInterval(ka); ka = null; } setTimeout(connect, 3000); });
        ws.on('error', () => { try { ws.close(); } catch(_) {} });
      } catch(_) { setTimeout(connect, 3000); }
    };
    connect();
  });
}

function startAllWorkers() {
  log('Starting workers...');
  workerGeightdors('b52','b5','hu','vgmn_100',false);
  workerGeightdors('b52','b5','md5','vgmn_101',true);
  workerGeightdors('hitclub','g8','hu','vgmn_100',false);
  workerGeightdors('hitclub','g8','md5','vgmn_101',true);
  workerGeightdors('rikvip','rik','hu','vgmn_100',false);
  workerGeightdors('rikvip','rik','md5','vgmn_101',true);
  workerWtx('betvip','hu','https://wtx.macminim6.online/v1/tx/sessions');
  workerWtx('betvip','md5','https://wtxmd52.macminim6.online/v1/txmd5/sessions');
  workerWtx('lc79','hu','https://wtx.tele68.com/v1/tx/sessions');
  workerWtx('lc79','md5','https://wtxmd52.tele68.com/v1/txmd5/sessions');
  worker68gb('hu','http://160.250.5.186:3201/api/68/xanh');
  worker68gb('md5','http://160.250.5.186:3050/api/68/md5');
  workerLuck8('txhu','https://luck8bot.com/api/GetNewLottery/Taixiu');
  workerLuck8('txmd5','https://luck8bot.com/api/GetNewLottery/TaixiuMd5');
  workerLuck8('tx3p','https://luck8bot.com/api/GetNewLottery/TaixiuMd3');
  worker789clubLive();
  worker789clubMinigame();
  workerSunwin();
  workerSumclub();
  log('All workers started.');
}

// ═══════════════════════════════════════════════════════════
// HTML UI v14
// ═══════════════════════════════════════════════════════════
const TOOL_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">
<meta name="theme-color" content="#0a0e27">
<title>Tài Xỉu AI v14</title>
<style>
*{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:linear-gradient(135deg,#0a0e27 0%,#1a1f3a 100%);color:#fff;min-height:100vh;padding:12px;padding-bottom:80px}
.hdr{text-align:center;padding:16px 0;border-bottom:1px solid #2a3050;margin-bottom:16px}
.hdr h1{font-size:22px;background:linear-gradient(90deg,#00ff88,#00ccff);-webkit-background-clip:text;-webkit-text-fill-color:transparent;font-weight:800}
.hdr .sub{font-size:11px;color:#8892b0;margin-top:4px}
.card{background:rgba(30,35,60,.85);border:1px solid #2a3050;border-radius:14px;padding:16px;margin-bottom:12px;backdrop-filter:blur(10px)}
.gi{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
.gn{font-size:15px;font-weight:700;color:#00ff88}.pi{font-size:12px;color:#8892b0}
.kqd{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}
.kqi{background:rgba(0,0,0,.3);border-radius:10px;padding:10px 8px;text-align:center}
.kqi .lbl{font-size:10px;color:#8892b0;margin-bottom:4px;text-transform:uppercase}
.kqi .val{font-size:15px;font-weight:700;color:#fff}
.val.tai{color:#00ff88}.val.xiu{color:#ff5577}
.pb{background:linear-gradient(135deg,rgba(0,255,136,.1),rgba(0,204,255,.1));border:2px solid #00ff88;border-radius:14px;padding:20px;text-align:center;margin:12px 0}
.pb.xiu{background:linear-gradient(135deg,rgba(255,85,119,.1),rgba(255,0,100,.1));border-color:#ff5577}
.pb.weak{border-color:#ffc800;background:linear-gradient(135deg,rgba(255,200,0,.1),rgba(255,150,0,.1))}
.pl{font-size:12px;color:#8892b0;margin-bottom:8px}
.pv{font-size:42px;font-weight:900;letter-spacing:2px;margin-bottom:8px}
.pv.tai{color:#00ff88;text-shadow:0 0 30px rgba(0,255,136,.5)}
.pv.xiu{color:#ff5577;text-shadow:0 0 30px rgba(255,85,119,.5)}
.pr{font-size:16px;color:#00ccff;font-weight:700}
.btn{background:linear-gradient(135deg,#00ff88,#00ccff);border:none;border-radius:12px;color:#0a0e27;font-weight:800;padding:14px;width:100%;font-size:15px;cursor:pointer;margin-top:8px;transition:transform .1s}
.btn:active{transform:scale(.97)}.btn:disabled{opacity:.5;cursor:not-allowed}
.sbar{position:fixed;bottom:0;left:0;right:0;background:rgba(10,14,39,.95);border-top:1px solid #2a3050;padding:8px 12px;font-size:11px;color:#8892b0;text-align:center;backdrop-filter:blur(10px);z-index:100}
.sdot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ff5577;margin-right:6px}
.sdot.on{background:#00ff88;box-shadow:0 0 10px #00ff88}
.ld{display:inline-block;width:16px;height:16px;border:2px solid #2a3050;border-top-color:#00ff88;border-radius:50%;animation:spin .8s linear infinite;vertical-align:middle}
@keyframes spin{to{transform:rotate(360deg)}}
.toast{position:fixed;top:20px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.9);color:#fff;padding:10px 20px;border-radius:20px;font-size:13px;z-index:1000;opacity:0;transition:opacity .3s;pointer-events:none}
.toast.show{opacity:1}
.hist{display:flex;gap:4px;flex-wrap:wrap;margin-top:8px}
.hi{padding:4px 8px;border-radius:6px;font-size:11px;font-weight:700}
.hi.tai{background:rgba(0,255,136,.2);color:#00ff88}.hi.xiu{background:rgba(255,85,119,.2);color:#ff5577}
.wb{background:rgba(255,200,0,.1);border:1px solid #ffc800;border-radius:8px;padding:8px 12px;font-size:11px;color:#ffc800;margin-top:8px}
.cb{background:rgba(0,204,255,.1);border:1px solid #00ccff;border-radius:8px;padding:8px 12px;font-size:11px;color:#00ccff;margin-top:8px}
.bb{background:rgba(0,255,136,.1);border:1px solid #00ff88;border-radius:8px;padding:8px 12px;font-size:11px;color:#00ff88;margin-top:8px}
.smb{background:rgba(255,0,255,.1);border:1px solid #ff00ff;border-radius:8px;padding:8px 12px;font-size:11px;color:#ff66ff;margin-top:8px}
.eb{background:rgba(255,255,255,.03);border-radius:8px;padding:8px 12px;font-size:11px;margin-top:8px}
.stb{background:rgba(255,0,100,.15);border:1px solid #ff0064;border-radius:8px;padding:8px 12px;font-size:11px;color:#ff0064;margin-top:8px;font-weight:700}
.lb{background:rgba(255,85,119,.15);border:1px solid #ff5577;border-radius:8px;padding:8px 12px;font-size:11px;color:#ff5577;margin-top:8px;font-weight:700}
.statb{background:rgba(0,204,255,.08);border:1px solid #00ccff;border-radius:8px;padding:8px 12px;font-size:11px;color:#00ccff;margin-top:8px}
.fb{background:rgba(0,204,255,.05);border:1px solid #2a3050;border-radius:8px;padding:8px 12px;font-size:10px;color:#8892b0;margin-top:8px}
.lbar{background:rgba(0,0,0,.3);border-radius:8px;height:8px;margin-top:8px;overflow:hidden}
.lfill{height:100%;background:linear-gradient(90deg,#ffc800,#00ff88);transition:width .3s}
</style>
</head>
<body>
<div class="hdr"><h1>🎲 TÀI XỈU AI v14</h1><div class="sub">SMART LEARN · MULTI-SIGNAL · ANTI-LOSS · ENV DETECT</div></div>
<div class="card">
<div class="gi"><div class="gn" id="gameName">LC79 HŨ</div><div class="pi" id="phienInfo">Phiên: ---</div></div>
<div class="kqd">
<div class="kqi"><div class="lbl">Phiên</div><div class="val" id="vPhien">---</div></div>
<div class="kqi"><div class="lbl">Kết quả</div><div class="val" id="vKQ">---</div></div>
<div class="kqi"><div class="lbl">Tổng</div><div class="val" id="vTong">---</div></div>
<div class="kqi"><div class="lbl">Phiên đoán</div><div class="val" id="vPD">---</div></div>
</div>
<div class="pb" id="pBox">
<div class="pl">DỰ ĐOÁN PHIÊN TỚI</div>
<div class="pv" id="pVal">---</div>
<div class="pr" id="pRate">0%</div>
<div id="lProg" style="display:none;margin-top:8px"></div>
</div>
<div id="envBox"></div>
<div id="smBox"></div>
<div id="bookBox"></div>
<div id="stBox"></div>
<div id="cauBox"></div>
<div id="lockBox"></div>
<div id="facBox"></div>
<div id="statBox"></div>
<div id="warnBox"></div>
<button class="btn" id="btnP" onclick="doPredict()">🚀 DỰ ĐOÁN NGAY</button>
<div style="margin-top:12px;font-size:11px;color:#8892b0;text-align:center">
<div id="ldg" style="display:none"><span class="ld"></span> Đang phân tích...</div>
<div id="histBox" style="margin-top:8px"></div>
</div>
</div>
<div class="card">
<div style="font-size:13px;font-weight:700;color:#00ccff;margin-bottom:8px">⚙️ Chọn Game</div>
<select id="gSel" onchange="switchGame()" style="width:100%;background:rgba(0,0,0,.3);border:1px solid #2a3050;border-radius:10px;padding:12px;color:#fff;font-size:14px">
<option value="lc79/hu">LC79 HŨ</option><option value="lc79/md5">LC79 MD5</option>
<option value="b52/hu">B52 HŨ</option><option value="b52/md5">B52 MD5</option>
<option value="hitclub/hu">HITCLUB HŨ</option><option value="hitclub/md5">HITCLUB MD5</option>
<option value="betvip/hu">BETVIP HŨ</option><option value="betvip/md5">BETVIP MD5</option>
<option value="rikvip/hu">RIKVIP HŨ</option><option value="sunwin/main">SUNWIN</option>
<option value="68gb/hu">68GB HŨ</option><option value="68gb/md5">68GB MD5</option>
<option value="luck8/txhu">LUCK8 HŨ</option><option value="luck8/txmd5">LUCK8 MD5</option>
<option value="sumclub/hu">SUMCLUB HŨ</option>
<option value="789club/live">789CLUB LIVE</option><option value="789club/minigame">789CLUB MINI</option>
</select>
</div>
<div class="sbar"><span class="sdot" id="sDot"></span><span id="sTxt">Đang kết nối...</span></div>
<div class="toast" id="toast"></div>
<script>
const AB = window.location.origin;
let cGame = 'lc79/hu', isOn = false;
const NAMES = {'lc79/hu':'LC79 HŨ','lc79/md5':'LC79 MD5','b52/hu':'B52 HŨ','b52/md5':'B52 MD5','hitclub/hu':'HITCLUB HŨ','hitclub/md5':'HITCLUB MD5','betvip/hu':'BETVIP HŨ','betvip/md5':'BETVIP MD5','rikvip/hu':'RIKVIP HŨ','sunwin/main':'SUNWIN','68gb/hu':'68GB HŨ','68gb/md5':'68GB MD5','luck8/txhu':'LUCK8 HŨ','luck8/txmd5':'LUCK8 MD5','sumclub/hu':'SUMCLUB HŨ','789club/live':'789CLUB LIVE','789club/minigame':'789CLUB MINI'};
function toast(m){const t=document.getElementById('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2000);}
function switchGame(){cGame=document.getElementById('gSel').value;document.getElementById('gameName').textContent=NAMES[cGame]||cGame;doPredict();}
function setStatus(on){const d=document.getElementById('sDot'),t=document.getElementById('sTxt');if(on){d.classList.add('on');t.textContent='Online OK';}else{d.classList.remove('on');t.textContent='Offline';}}
async function fetchStat(game){
try{const r=await fetch(AB+'/api/history/dung-sai?limit=100&game='+game);const d=await r.json();
const sb=document.getElementById('statBox');
if(d.total>0){sb.innerHTML='<div class="statb">📊 '+d.total+' phiên | ✅'+d.dung+' | ❌'+d.sai+' | Win:'+d.winRate+' | MaxLoss:'+d.maxConsecWrong+' ('+(d.achieved?'✅ĐẠT':'❌KO')+')</div>';}
else sb.innerHTML='';
}catch(_){}}
async function doPredict(){
const btn=document.getElementById('btnP'),ldg=document.getElementById('ldg');
btn.disabled=true;ldg.style.display='block';
try{
const pts=cGame.split('/');const game=pts[0],table=pts[1];
const res=await fetch(AB+'/api/predict/'+game+'/'+table,{cache:'no-store'});
const d=await res.json();
document.getElementById('vPhien').textContent=d.phien||'---';
document.getElementById('vPD').textContent=d.phienDoan||'---';
document.getElementById('vTong').textContent=d.tong!=null?d.tong:'---';
document.getElementById('phienInfo').textContent='Phiên: '+(d.phien||'---');
const ke=document.getElementById('vKQ');ke.textContent=d.ketQua||'---';ke.className='val '+(d.ketQua==='Tài'?'tai':d.ketQua==='Xỉu'?'xiu':'');
const pb=document.getElementById('pBox'),pv=document.getElementById('pVal'),pr=document.getElementById('pRate'),lp=document.getElementById('lProg');
if(d.learning&&d.learning.phase==='warmup'){
  pv.textContent='HỌC';pv.className='pv';pb.className='pb weak';pr.textContent=d.learning.progress+'%';
  lp.style.display='block';lp.innerHTML='<div style="font-size:11px;color:#ffc800">🧠 '+d.learning.learned+'/'+d.learning.needed+' (còn '+d.learning.remaining+')</div><div class="lbar"><div class="lfill" style="width:'+d.learning.progress+'%"></div></div>';
}else if(d.duDoan==='Tài'||d.duDoan==='Xỉu'){
  pv.textContent=d.duDoan;pv.className='pv '+(d.duDoan==='Tài'?'tai':'xiu');
  pb.className='pb '+(d.duDoan==='Xỉu'?'xiu':'')+(d.tiLe==='50%'?' weak':'');
  pr.textContent=d.tiLe||'0%';lp.style.display='none';
  const hs=JSON.parse(localStorage.getItem('h_'+cGame)||'[]');
  hs.unshift({phien:d.phienDoan,duDoan:d.duDoan,tiLe:d.tiLe,ds:null});
  if(hs.length>10)hs.length=10;localStorage.setItem('h_'+cGame,JSON.stringify(hs));
}else{pv.textContent='---';pv.className='pv';pr.textContent='0%';lp.style.display='none';}
const eb=document.getElementById('envBox');
if(d.environment?.type){
  const ic={random:'🎲',streak:'🔥',alternating:'🔄',trend:'📊',mixed:'⚖️',pattern22:'🎯',pattern33:'🎯',unknown:'❓'};
  const cl={random:'#ff5577',streak:'#ff0064',alternating:'#00ccff',trend:'#00ff88',mixed:'#8892b0',pattern22:'#ffc800',pattern33:'#ffc800',unknown:'#8892b0'};
  const icon=ic[d.environment.type]||'❓',color=cl[d.environment.type]||'#8892b0';
  eb.innerHTML='<div class="eb" style="border:1px solid '+color+';color:'+color+'">'+icon+' '+d.environment.type.toUpperCase()+': '+d.environment.reason+(d.environment.advice?'<br><span style="font-size:10px;opacity:.8">'+d.environment.advice+'</span>':'')+'</div>';
}else eb.innerHTML='';
const smb=document.getElementById('smBox');
if(d.smartLearn){smb.innerHTML='<div class="smb">🧠 SmartLearn bậc '+d.smartLearn.order+' ['+d.smartLearn.pattern+'] n='+d.smartLearn.sampleSize+' w='+d.smartLearn.weight+' → '+d.smartLearn.prediction+' ('+d.smartLearn.confidence+'%)</div>';}
else smb.innerHTML='';
const bbx=document.getElementById('bookBox');
if(d.book){bbx.innerHTML='<div class="bb">📚 Book bậc '+d.book.order+' ['+d.book.pattern+'] n='+d.book.sampleSize+' → '+d.book.prediction+' ('+d.book.confidence+'%)</div>';}
else bbx.innerHTML='';
const stb=document.getElementById('stBox');
if(d.longStreak){stb.innerHTML='<div class="stb">🔥 Bệt '+d.longStreak.streak+' '+d.longStreak.streakChar+(d.longStreak.forceBreak?' [FORCE]':'')+' breakProb='+d.longStreak.breakProb+'%</div>';}
else stb.innerHTML='';
const cab=document.getElementById('cauBox');
if(d.cau?.name){let txt='🎯 '+d.cau.name;if(d.cau.reversed)txt+=' [ĐẢO]';if(d.cau.memoryStats)txt+=' Mem:'+d.cau.memoryStats.correct+'/'+d.cau.memoryStats.total+' ('+d.cau.memoryStats.winRate+'%)';cab.innerHTML='<div class="cb">'+txt+'</div>';}
else cab.innerHTML='';
const lkb=document.getElementById('lockBox');
if(d.antiStreak?.locked){lkb.innerHTML='<div class="lb">🔒 LOCK: sai '+d.antiStreak.consecutiveLoss+' → ĐẢO (còn '+d.antiStreak.cooldown+'p)</div>';}
else lkb.innerHTML='';
const fab=document.getElementById('facBox');
if(d.factors?.length){fab.innerHTML='<div class="fb">'+d.factors.map(f=>'• '+f).join('<br>')+'</div>';}
else fab.innerHTML='';
const wb=document.getElementById('warnBox');
let wh='';if(d.warning)wh+='<div class="wb">'+d.warning+'</div>';if(d.tiLe==='50%'&&!d.learningPhase)wh+='<div class="wb">⚠ Tín hiệu yếu → 50%</div>';wb.innerHTML=wh;
await fetchStat(game);isOn=true;setStatus(true);renderHist();
}catch(err){toast('Lỗi: '+err.message);isOn=false;setStatus(false);}
finally{btn.disabled=false;ldg.style.display='none';}
}
async function renderHist(){
const hs=JSON.parse(localStorage.getItem('h_'+cGame)||'[]');
const hb=document.getElementById('histBox');
if(!hs.length){hb.innerHTML='';return;}
try{const pts=cGame.split('/');const r=await fetch(AB+'/api/history/dung-sai?limit=20&game='+pts[0]+'&table='+pts[1]);const d=await r.json();if(d.history?.length){const m={};for(const x of d.history)m[x.phien]=x.dung_sai;for(const h of hs)if(m[h.phien])h.ds=m[h.phien];localStorage.setItem('h_'+cGame,JSON.stringify(hs));}}catch(_){}
let html='<div style="font-size:10px;color:#8892b0;margin-bottom:4px">Lịch sử:</div><div class="hist">';
for(const h of hs){const cls=h.duDoan==='Tài'?'tai':'xiu';const st=h.ds==='ĐÚNG'?'✅':h.ds==='SAI'?'❌':'⏳';html+='<div class="hi '+cls+'">'+st+' '+h.phien+': '+h.duDoan+' ('+h.tiLe+')</div>';}
html+='</div>';hb.innerHTML=html;
}
setInterval(()=>{if(!document.getElementById('btnP').disabled)doPredict();},30000);
window.addEventListener('load',()=>{switchGame();setStatus(false);});
</script>
</body>
</html>`;

// ═══════════════════════════════════════════════════════════
// EXPRESS APP
// ═══════════════════════════════════════════════════════════
const app = express();
app.use(express.json({ limit:'10mb' }));
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin','*');
  res.header('Access-Control-Allow-Methods','GET,POST,PUT,DELETE,OPTIONS,HEAD');
  res.header('Access-Control-Allow-Headers','*');
  if (req.method === 'OPTIONS') return res.status(200).end();
  next();
});

app.get('/', (_,res) => res.type('html').send(TOOL_HTML));
app.get('/tool', (_,res) => res.type('html').send(TOOL_HTML));
app.get('/index.html', (_,res) => res.type('html').send(TOOL_HTML));
app.get('/health', (_,res) => res.json({ status:'ok', service:'taixiu-ai-v14', uptime:process.uptime(), port:PORT }));

app.get('/api/info', (_,res) => {
  const ips = [];
  for (const nets of Object.values(os.networkInterfaces())) for (const net of nets) if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
  res.json({ status:'ok', port:PORT, host:HOST, localIPs:ips, version:'14.0.0' });
});

app.get('/api/games', (_,res) => {
  const games = [];
  for (const [game, tables] of Object.entries(DATA_STORE)) {
    for (const [table, arr] of Object.entries(tables)) {
      if (arr.length > 0) games.push({ game, table, count:arr.length, latest:arr[0]?{phien:arr[0].phien,ketQua:arr[0].ket_qua,tong:arr[0].tong}:null });
    }
  }
  res.json({ total:games.length, games });
});

app.get('/api/pattern10', (_,res) => res.json({ pattern_10:PATTERN_10_STORE.pattern_10, total:PATTERN_10_STORE.pattern_10.length }));

app.get('/api/history/dung-sai', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit)||100, 1000);
  const game = req.query.game, table = req.query.table;
  let list = HISTORY_DUDOAN_STORE.filter(h => h.dung_sai);
  if (game && table) list = list.filter(h => h.game === `${game}_${table}`);
  else if (game) list = list.filter(h => h.game === game || String(h.game).startsWith(game+'_'));
  const total = list.length, dung = list.filter(h => h.dung_sai === 'ĐÚNG').length;
  const sai = total - dung, winRate = total > 0 ? ((dung/total)*100).toFixed(1) : '0.0';
  let maxCW = 0, cur = 0;
  for (const h of list.slice().reverse()) { if (h.dung_sai === 'SAI') { cur++; maxCW = Math.max(maxCW, cur); } else cur = 0; }
  res.json({ total, dung, sai, winRate:`${winRate}%`, maxConsecWrong:maxCW, target:'≤2 phiên sai', achieved:maxCW <= 2, history:list.slice(0,limit).map(h => ({ phien:h.phien_du_doan, du_doan:h.du_doan, ket_qua:h.ket_qua_thuc, dung_sai:h.dung_sai, ti_le:`${h.do_tin_cay}%`, ly_do:h.ly_do, timestamp:h.timestamp })) });
});

app.get('/api/history/dudoan', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit)||1000, 1000);
  let list = HISTORY_DUDOAN_STORE;
  if (req.query.game) list = list.filter(h => h.game === req.query.game);
  res.json({ total:list.length, showing:Math.min(limit,list.length), history:list.slice(0,limit) });
});

app.get('/api/cau/memory', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit)||100, 500);
  const list = Object.entries(CAU_MEMORY).map(([sig,m]) => ({ signature:sig, ...m })).sort((a,b) => (b.correct+b.wrong)-(a.correct+a.wrong)).slice(0,limit);
  res.json({ total:Object.keys(CAU_MEMORY).length, memory:list });
});

app.post('/api/cau/memory/reset', (_,res) => { CAU_MEMORY = {}; saveJson(CAU_MEMORY_FILE, CAU_MEMORY); res.json({ status:'ok' }); });

app.get('/api/smart-learn', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit)||50, 500);
  const top = Object.entries(SMART_LEARN_STORE.patterns).sort((a,b) => b[1].weight*b[1].count - a[1].weight*a[1].count).slice(0,limit).map(([pattern,v]) => ({ pattern, T:v.T, X:v.X, count:v.count, weight:parseFloat(v.weight.toFixed(3)), tRate:v.count>0?((v.T/v.count)*100).toFixed(1)+'%':'0%', xRate:v.count>0?((v.X/v.count)*100).toFixed(1)+'%':'0%', lastUsed:new Date(v.lastUsed).toISOString() }));
  res.json({ totalPatterns:Object.keys(SMART_LEARN_STORE.patterns).length, totalLearned:SMART_LEARN_STORE.totalLearned, lastDecay:new Date(SMART_LEARN_STORE.lastDecay).toISOString(), calibration:SMART_LEARN_STORE.calibration, topPatterns:top });
});

app.post('/api/smart-learn/reset', (_,res) => { SMART_LEARN_STORE = { patterns:{}, calibration:{}, totalLearned:0, lastDecay:Date.now() }; saveSmartLearn(); res.json({ status:'ok' }); });

app.get('/api/book/:table', (req, res) => {
  const bookData = loadBook(req.params.table);
  if (!bookData?.book) return res.status(404).json({ error:'NO_BOOK' });
  res.json({ table:req.params.table, historyLen:bookData.history?.length||0, bookKeys:Object.keys(bookData.book).length, autoBuilt:bookData._auto||false });
});

app.post('/api/book/reload', (_,res) => { reloadBooks(); res.json({ status:'ok' }); });

app.post('/api/book/upload/:table', (req, res) => {
  try {
    const { table } = req.params;
    if (table !== 'md5' && table !== 'hu') return res.status(400).json({ error:'INVALID_TABLE' });
    const body = req.body;
    if (!body?.history || !body?.book) return res.status(400).json({ error:'INVALID_FORMAT' });
    saveJson(table === 'md5' ? LC79_MD5_FILE : LC79_HU_FILE, body);
    reloadBooks();
    res.json({ status:'ok', table, historyLen:body.history.length, bookKeys:Object.keys(body.book).length });
  } catch(e) { res.status(500).json({ error:e.message }); }
});

// MAIN PREDICT
app.get('/api/predict/:game/:table', async (req, res) => {
  try {
    const { game, table } = req.params;
    const cacheKey = `${game}_${table}`;
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    let data = DATA_STORE[game]?.[table];
    if (game === 'lc79') {
      const fetched = table === 'hu' ? await fetchLC79Hu() : await fetchLC79Md5();
      if (fetched?.length > 0) data = fetched;
    }

    if (!data || !data.length) return res.json({ phien:null, ketQua:null, tong:null, phienDoan:null, duDoan:'Tài', tiLe:'50%' });

    const key = `${game}_${table}`;
    const result = calculatePrediction(data, table, key);

    if (result.phienDoan != null && result.action === 'BET') {
      setLP(key, { phien:result.phienDoan, currentPhien:result.phienPhanTich, prediction:result.prediction, confidence:result.confidence, extra:result.extra||{} });
    }

    const resp = buildResponse(data, result);
    if (result.warning)     resp.warning     = result.warning;
    if (result.cau)         resp.cau         = result.cau;
    if (result.book)        resp.book        = result.book;
    if (result.smartLearn)  resp.smartLearn  = result.smartLearn;
    if (result.longStreak)  resp.longStreak  = result.longStreak;
    if (result.noEdge)      resp.noEdge      = true;
    if (result.weakSignal)  resp.weakSignal  = true;
    if (result.antiStreak)  resp.antiStreak  = result.antiStreak;
    if (result.gates)       resp.gates       = result.gates;
    if (result.factors)     resp.factors     = result.factors;
    if (result.learning)    resp.learning    = result.learning;
    if (result.environment) resp.environment = result.environment;
    if (result.action === 'LEARNING') resp.learningPhase = true;

    setCache(cacheKey, resp);
    res.json(resp);
  } catch(e) {
    logError('[predict]', e);
    res.json({ phien:null, ketQua:null, tong:null, phienDoan:null, duDoan:'Tài', tiLe:'50%' });
  }
});

// COMPAT LC79
app.get('/predict/:type', async (req, res) => {
  try {
    const type = req.params.type;
    if (type !== 'hu' && type !== 'md5') return res.json({ phien:null, ketQua:null, tong:null, phienDoan:null, duDoan:'Tài', tiLe:'50%' });
    const data = type === 'hu' ? await fetchLC79Hu() : await fetchLC79Md5();
    if (!data?.length) return res.json({ phien:null, ketQua:null, tong:null, phienDoan:null, duDoan:'Tài', tiLe:'50%' });
    const key = `lc79_${type}`;
    const result = calculatePrediction(data, type, key);
    if (result.phienDoan != null && result.action === 'BET') {
      setLP(key, { phien:result.phienDoan, currentPhien:result.phienPhanTich, prediction:result.prediction, confidence:result.confidence, extra:result.extra||{} });
    }
    const resp = buildResponse(data, result);
    if (result.cau)         resp.cau         = result.cau;
    if (result.book)        resp.book        = result.book;
    if (result.smartLearn)  resp.smartLearn  = result.smartLearn;
    if (result.longStreak)  resp.longStreak  = result.longStreak;
    if (result.antiStreak)  resp.antiStreak  = result.antiStreak;
    if (result.learning)    resp.learning    = result.learning;
    if (result.environment) resp.environment = result.environment;
    if (result.action === 'LEARNING') resp.learningPhase = true;
    res.json(resp);
  } catch(e) { logError('[predict type]', e); res.json({ phien:null, ketQua:null, tong:null, phienDoan:null, duDoan:'Tài', tiLe:'50%' }); }
});

app.get('/api/jsonp/:game/:table', async (req, res) => {
  const cb = req.query.callback || 'callback';
  try {
    const { game, table } = req.params;
    let data = DATA_STORE[game]?.[table];
    if (game === 'lc79') { const f = table === 'hu' ? await fetchLC79Hu() : await fetchLC79Md5(); if (f?.length) data = f; }
    if (!data?.length) return res.type('js').send(`${cb}(${JSON.stringify({phien:null,ketQua:null,tong:null,phienDoan:null,duDoan:'Tài',tiLe:'50%'})});`);
    const result = calculatePrediction(data, table, `${game}_${table}`);
    res.type('js').send(`${cb}(${JSON.stringify(buildResponse(data,result))});`);
  } catch(_) { res.type('js').send(`${cb}(${JSON.stringify({phien:null,ketQua:null,tong:null,phienDoan:null,duDoan:'Tài',tiLe:'50%'})});`); }
});

app.get('/api/state/:key', (req, res) => {
  const s = getState(req.params.key);
  res.json({ consecutiveLoss:s.consecutiveLoss, consecutiveWin:s.consecutiveWin, hardStopActive:s.hardStopActive, antiStreakLock:s.antiStreakLock, antiStreakCooldown:s.antiStreakCooldown, adaptiveThreshold:s.adaptiveThreshold, totalPredicted:s.totalPredicted, totalCorrect:s.totalCorrect, winRate:s.totalPredicted>0?((s.totalCorrect/s.totalPredicted)*100).toFixed(1)+'%':'0%' });
});

app.post('/api/reset-state/:key', (req, res) => { ANTI_LOSS_STATE.delete(req.params.key); res.json({ status:'ok' }); });

app.get('/api/daily', (_,res) => { checkDailyReset(); res.json(DAILY_TRACKER); });

app.get('/api/health/deep', (_,res) => {
  const games = Object.keys(DATA_STORE).map(g => ({ game:g, tables:Object.keys(DATA_STORE[g]).map(t => ({ table:t, count:DATA_STORE[g][t].length, latest:DATA_STORE[g][t][0]?.phien||null })) }));
  res.json({ status:'ok', version:'14.0.0', uptime:process.uptime(), memory:process.memoryUsage(), dataDir:DATA_DIR, books:{ md5:LC79_MD5_BOOK?.book?{keys:Object.keys(LC79_MD5_BOOK.book).length}:null, hu:LC79_HU_BOOK?.book?{keys:Object.keys(LC79_HU_BOOK.book).length}:null }, smartLearn:{ totalPatterns:Object.keys(SMART_LEARN_STORE.patterns).length, totalLearned:SMART_LEARN_STORE.totalLearned }, games, pendingPredictions:Array.from(LAST_PREDICTION.keys()), historySize:HISTORY_DUDOAN_STORE.length });
});

app.get('/api/report', (req, res) => {
  checkDailyReset();
  const total = HISTORY_DUDOAN_STORE.length;
  const dung = HISTORY_DUDOAN_STORE.filter(h => h.dung_sai === 'ĐÚNG').length;
  const sai = total - dung;
  const winRate = total > 0 ? ((dung/total)*100).toFixed(1) : '0.0';
  let maxCW = 0, cur = 0;
  for (const h of HISTORY_DUDOAN_STORE.slice().reverse()) { if (h.dung_sai === 'SAI') { cur++; maxCW = Math.max(maxCW, cur); } else cur = 0; }
  res.json({ generated:new Date().toISOString(), total, dung, sai, winRate:`${winRate}%`, maxConsecWrong:maxCW, achieved:maxCW<=2, daily:DAILY_TRACKER, smartLearn:{ totalPatterns:Object.keys(SMART_LEARN_STORE.patterns).length, totalLearned:SMART_LEARN_STORE.totalLearned }, history:HISTORY_DUDOAN_STORE.slice(0,100) });
});

app.post('/api/reset/all', (_,res) => {
  ANTI_LOSS_STATE.clear(); CAU_MEMORY = {}; HISTORY_DUDOAN_STORE = []; LEARNING_STORE = [];
  PATTERN_10_STORE = { pattern_10:[] }; SMART_LEARN_STORE = { patterns:{}, calibration:{}, totalLearned:0, lastDecay:Date.now() };
  LAST_PREDICTION.clear(); PREDICT_CACHE.clear(); DAILY_TRACKER.totalWin = 0; DAILY_TRACKER.totalLoss = 0;
  saveJson(CAU_MEMORY_FILE,{}); saveJson(HISTORY_DUDOAN_FILE,[]); saveJson(LEARNING_FILE,[]);
  saveJson(PATTERN_10_FILE,{pattern_10:[]}); saveSmartLearn(); saveLP();
  res.json({ status:'ok' });
});

app.post('/api/reset/history', (_,res) => {
  HISTORY_DUDOAN_STORE = []; PATTERN_10_STORE = { pattern_10:[] };
  saveJson(HISTORY_DUDOAN_FILE,[]); saveJson(PATTERN_10_FILE,{pattern_10:[]});
  res.json({ status:'ok' });
});

app.use((req,res) => res.status(404).json({ error:'NOT_FOUND', path:req.path }));

// ═══════════════════════════════════════════════════════════
// STARTUP
// ═══════════════════════════════════════════════════════════
function startServer() {
  log('══════════════════════════════════════════════');
  log('🚀 TAIXIU-AI v14 — MULTI-SIGNAL + ANTI-LOSS');
  log(`📁 Data: ${DATA_DIR}`);
  log(`🧠 SmartLearn: ${Object.keys(SMART_LEARN_STORE.patterns).length} patterns`);
  log(`📜 History: ${HISTORY_DUDOAN_STORE.length} records`);
  log(`⚙️ MinHistory: ${CFG.MIN_HISTORY} | MaxLoss: ${CFG.MAX_CONSEC_LOSS}`);

  startAllWorkers();
  autoVerifyLoop();

  const ips = [];
  for (const nets of Object.values(os.networkInterfaces())) for (const net of nets) if (net.family === 'IPv4' && !net.internal) ips.push(net.address);

  app.listen(PORT, HOST, () => {
    log(`✅ http://localhost:${PORT}/`);
    for (const ip of ips) log(`   http://${ip}:${PORT}/`);
    log('══════════════════════════════════════════════');
  });
}

startServer();
process.on('uncaughtException', e => logError('[UNCAUGHT]', e));
process.on('unhandledRejection', e => logError('[UNHANDLED]', e));
