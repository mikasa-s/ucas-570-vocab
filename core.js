'use strict';
/* Scheduling and backup format are independent of the browser UI. */
const LexCore = (() => {
  const DAYS = 86400000;
  const qualities = [1, 2, 4, 5];
  const idPattern = /^[a-f0-9]{32}$/;

  function day(time = Date.now()) {
    const date = new Date(time);
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAYS);
  }

  function labelDay(number, full = false) {
    return new Intl.DateTimeFormat('zh-CN', {timeZone:'UTC', ...(full ? {year:'numeric'} : {}), month:'numeric', day:'numeric'}).format(number * DAYS);
  }

  function blank() {
    return {level:null, interval:0, ease:2.5, streak:0, due:null, pinned:false, wrong:false, misses:0};
  }

  function grade(state, level, date) {
    const quality = qualities[level];
    const delta = 5 - quality;
    const ease = Math.max(1.3, Math.round((state.ease + 0.1 - delta * (0.08 + delta * 0.02)) * 100) / 100);
    const streak = quality < 3 ? 0 : state.streak + 1;
    const interval = streak < 2 ? 1 : streak === 2 ? 6 : Math.ceil(state.interval * state.ease);
    return {...state, level, interval, ease, streak, due:date + interval};
  }

  function fold(events) {
    const state = new Map();
    for (const event of [...events].sort((a,b) => a.at - b.at || a.id.localeCompare(b.id))) {
      const current = state.get(event.word) || blank();
      let updated;
      if (event.type === 'grade') updated = grade(current, event.value, event.day);
      if (event.type === 'pin') updated = {...current, pinned:event.value};
      if (event.type === 'quiz') updated = {...current, wrong:!event.value, misses:current.misses + Number(!event.value)};
      state.set(event.word, updated);
    }
    return state;
  }

  function normalize(str) {
    return str.normalize('NFKC').trim().toLowerCase().replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,' ');
  }

  function shuffled(items, random = Math.random) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function makeEvent(word,type,value) {
    const at = Date.now();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('');
    return {id,word,type,value,at,day:day(at)};
  }

  function checkBackup(data, words) {
    if (!data || data.format !== 'academic-vocab-progress' || data.version !== 1 || !Array.isArray(data.events) || data.events.length > 300000) {
      throw Error('备份格式或版本不符。');
    }
    const ids = new Set();
    return data.events.map(e => {
      if (!e || typeof e.id !== 'string' || !idPattern.test(e.id) || ids.has(e.id) || !words.has(e.word) ||
          !Number.isSafeInteger(e.at) || e.at < 0 || e.at > 8640000000000000 ||
          !Number.isInteger(e.day) || Math.abs(e.day - Math.floor(e.at / DAYS)) > 1) throw Error('备份包含无效或重复记录。');
      const gradeOK = e.type === 'grade' && Number.isInteger(e.value) && e.value >= 0 && e.value <= 3;
      const toggleOK = ['pin','quiz'].includes(e.type) && typeof e.value === 'boolean';
      if (!gradeOK && !toggleOK) throw Error('备份包含无效的学习结果。');
      ids.add(e.id);
      return {id:e.id,word:e.word,type:e.type,value:e.value,at:e.at,day:e.day};
    });
  }

  return {day,labelDay,blank,grade,fold,normalize,shuffled,makeEvent,checkBackup};
})();
if (typeof module !== 'undefined') module.exports = LexCore;

