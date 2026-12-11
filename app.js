'use strict';
(async () => {
  const C = LexCore;
  const Voice = window.LexVoice;
  const words = window.ACADEMIC_WORDS;
  const $ = selector => document.querySelector(selector);
  const main = $('#main');
  const dialog = $('#dialog');
  if (!Array.isArray(words) || words.length !== 570) {
    main.textContent = '词库缺失或不完整，请重新打开完整项目。';
    return;
  }
  const byId = new Map(words.map(w => [w.id,w]));
  const byGroup = new Map(Array.from({length:10}, (_,i) => [i+1,words.filter(w => w.group === i+1)]));
  const searchText = new Map(words.map(w => [w.id,C.normalize([w.word,w.us,w.original,w.zh,w.en,...w.forms].join(' '))]));
  const levels = ['陌生','模糊','熟悉','已掌握'];
  const tabs = ['study','review','library','stats'];
  const types = [['en-zh','英译中'],['zh-en','中译英'],['spell','拼写'],['cloze','例句填空']];
  const iconPaths = {
    book:'<path d="M3 5.5c4-1.6 6.7-.7 9 1.4 2.3-2.1 5-3 9-1.4v13c-4-1.5-6.7-.6-9 1.4-2.3-2-5-2.9-9-1.4z"/><path d="M12 7v12"/>',
    refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 9a7 7 0 0 1 12-3l3 3M19 15a7 7 0 0 1-12 3l-3-3"/>',
    grid:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
    bars:'<path d="M4 19h16M7 15v-4M12 15V6M17 15v-7"/>',
    sound:'<path d="M4 9h4l4-4v14l-4-4H4zM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
    bookmark:'<path d="M6 4h12v16l-6-4-6 4z"/>',
    previous:'<path d="m14 6-6 6 6 6"/>', next:'<path d="m10 6 6 6-6 6"/>'
  };
  const icon = name => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">'+iconPaths[name]+'</svg>';
  const esc = text => String(text).replace(/[&<>"']/g,ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
  const pref = {
    get(key) { try { return localStorage.getItem('awl:'+key); } catch (_) { return null; } },
    set(key,value) { try { localStorage.setItem('awl:'+key,value); } catch (_) {} }
  };
  let db = null;
  let storageKind = 'IndexedDB';
  let memory = [];
  let events = [];
  let states = new Map();
  let tab = 'study';
  let mode = pref.get('mode') || 'ordered';
  if (!['ordered','random','group'].includes(mode)) mode = 'ordered';
  let group = Number(pref.get('group')) || 1;
  if (!byGroup.has(group)) group = 1;
  let deck = [];
  let index = 0;
  let revealed = false;
  let deckKind = 'study';
  let priorIndex = null;
  let query = '';
  let groupFilter = 'all';
  let filter = 'all';
  let listLimit = 36;
  let historyLimit = 14;
  let quiz = null;
  let quizGroup = 'all';
  let toastTimer;
  let installing;
  let swReady = Boolean(navigator.serviceWorker?.controller);
  let busy = false;
  let downloadingVoice = false;
  const sync = typeof BroadcastChannel === 'function' ? new BroadcastChannel('academic-vocab-v1') : null;
  const state = w => states.get(w.id) || C.blank();
  const due = () => words.filter(w => state(w).due !== null && state(w).due <= C.day()).sort((a,b) => state(a).due - state(b).due);
  const newWords = () => words.filter(w => state(w).level === null);
  const pinWords = () => words.filter(w => state(w).pinned);
  const difficult = () => words.filter(w => state(w).level !== null && state(w).level < 2);
  const vocabWords = () => words.filter(w => state(w).pinned || (state(w).level !== null && state(w).level < 2));
  const wrongWords = () => words.filter(w => state(w).wrong);
  const studiedToday = () => new Set(events.filter(e => e.type === 'grade' && e.day === C.day()).map(e => e.word)).size;
  const percent = (n,total) => total ? Math.round(100*n/total) : 0;
  const pill = w => state(w).level === null ? '<span class="pill">未学</span>' : '<span class="pill level-'+state(w).level+'">'+levels[state(w).level]+'</span>';
  const button = (action,label,classes='',data='') => '<button type="button" class="btn '+classes+'" data-do="'+action+'" '+data+'>'+label+'</button>';
  const heading = (title,sub,extra='') => '<div class="page-head"><div><h1>'+title+'</h1><p class="muted">'+sub+'</p></div>'+extra+'</div>';
  const metric = (n,label) => '<div class="metric"><b>'+n+'</b><small>'+label+'</small></div>';

  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; },4200);
  }

  function openDb() {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('academic-vocab-progress-v1',1);
      request.onupgradeneeded = () => request.result.createObjectStore('events',{keyPath:'id'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('学习记录被其他窗口占用。'));
    });
  }

  async function readEvents() {
    if (!db) {
      if (storageKind === '此会话') return memory;
      try { return JSON.parse(localStorage.getItem('awl:fallback') || '[]'); } catch (_) { return memory; }
    }
    return new Promise((resolve,reject) => {
      const request = db.transaction('events').objectStore('events').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function persist(incoming) {
    if (db) {
      await new Promise((resolve,reject) => {
        const tx = db.transaction('events','readwrite');
        const store = tx.objectStore('events');
        for (const event of incoming) {
          const req = store.add(event);
          req.onerror = error => {
            if (req.error?.name === 'ConstraintError') {
              error.preventDefault();
              error.stopPropagation();
            }
          };
        }
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || Error('保存事务中止。'));
      });
    } else {
      const existing = new Map((await readEvents()).map(event => [event.id,event]));
      for (const event of incoming) if (!existing.has(event.id)) existing.set(event.id,event);
      const merged = [...existing.values()];
      if (storageKind !== '此会话') {
        try { localStorage.setItem('awl:fallback',JSON.stringify(merged)); }
        catch (_) { throw Error('本地存储空间不足，请先导出已有进度。'); }
      }
      memory = merged;
    }
    await reloadEvents();
    sync?.postMessage('changed');
  }

  async function reloadEvents() {
    events = await readEvents();
    states = C.fold(events);
  }

  function setTheme(theme) {
    if (!['light','dark','auto'].includes(theme)) theme = 'auto';
    if (theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    pref.set('theme',theme);
  }
  setTheme(pref.get('theme'));

  function connection() {
    $('#connection').textContent = swReady ? (navigator.onLine ? '离线包就绪' : '离线学习中') :
      location.protocol === 'file:' ? '本地文件' : navigator.onLine ? '正在准备离线包' : '当前离线';
  }

  function options(selected,all) {
    return (all ? '<option value="all" '+(selected === 'all' ? 'selected':'')+'>全部分组</option>' : '') +
      [...byGroup].map(([id,items]) => '<option value="'+id+'" '+(Number(selected) === id ? 'selected':'')+'>第 '+id+' 组 · '+items.length+' 词</option>').join('');
  }

  function makeStudyDeck(restore = true) {
    deck = mode === 'group' ? byGroup.get(group) : mode === 'random' ? C.shuffled(words) : words;
    const saved = restore ? pref.get('cursor:'+mode+':'+(mode === 'group' ? group : 'all')) : null;
    index = Math.max(0,deck.findIndex(w => w.id === saved));
    deckKind = 'study';
    revealed = false;
  }

  function move(delta) {
    if (tab !== 'study' || !deck.length || index + delta < 0 || index + delta >= deck.length) return;
    index += delta;
    revealed = false;
    speechCancel();
    if (deckKind === 'study') pref.set('cursor:'+mode+':'+(mode === 'group' ? group : 'all'),deck[index].id);
    draw();
    top();
  }

  function top() { window.scrollTo(0,0); }

  function startDeck(kind,items) {
    if (!items.length) { toast('这个词本暂时没有单词。'); return; }
    deckKind = kind;
    deck = [...items];
    index = 0;
    revealed = false;
    if (tab === 'study') { draw(); top(); } else location.hash = 'study';
  }

  function wordAudio(w,ex) {
    return button('speak',icon('sound')+(ex === undefined ? '朗读单词' : '朗读例句'),'',
      'data-id="'+esc(w.id)+'"'+(ex === undefined ? '' : ' data-example="'+ex+'"'));
  }

  const tags = list => '<div class="tokens">'+list.map(x => '<span class="tag" lang="en">'+esc(x)+'</span>').join('')+'</div>';
  function body(w) {
    const displayOrig = w.word !== w.us ? ' · 美式写法 '+esc(w.us) : '';
    return '<div class="card-body"><p class="meaning">'+esc(w.zh)+'</p><p class="english" lang="en">'+esc(w.en)+'</p>'+
      '<p class="origin muted">原 PDF 释义 '+esc(w.original)+displayOrig+'</p>'+
      '<details open><summary>双语例句</summary>'+w.examples.map(([en,zh],i) =>
        '<div class="example"><p lang="en">'+esc(en)+'</p><small>'+esc(zh)+'</small><div>'+wordAudio(w,i)+'</div></div>').join('')+'</details>'+
      '<details><summary>常见搭配</summary>'+tags(w.collocations)+'</details>'+
      '<details><summary>近义与易混词</summary><p>'+esc(w.contrast)+'</p></details>'+
      '<details><summary>派生与词形</summary>'+tags(w.forms)+'</details>'+
      '<details><summary>记忆提示</summary><p>'+esc(w.memory)+'</p></details></div>';
  }

  function bookmark(w) {
    const marked = state(w).pinned;
    return '<button type="button" class="icon-button '+(marked?'bookmarked':'')+'" data-do="pin" data-id="'+esc(w.id)+'" aria-label="'+(marked?'取消收藏':'加入生词本')+'" aria-pressed="'+marked+'">'+icon('bookmark')+'</button>';
  }

  function flashcard(w) {
    const href = w.word !== w.us && !w.word.includes('/') ? ' · 原表 '+esc(w.word) : '';
    return '<article class="card" id="flashcard"><div class="card-top between"><span class="card-meta">第 '+w.group+' 组 · '+(w.order)+' / '+byGroup.get(w.group).length+href+'</span>'+
      '<div class="row">'+pill(w)+bookmark(w)+'</div></div>'+
      '<div class="card-main"><div class="word" lang="en">'+esc(w.us)+'</div><div class="ipa" lang="en">'+esc(w.ipa)+'</div><div class="word-sound">'+wordAudio(w)+'</div></div>'+
      '<div class="card-face">'+(revealed ? body(w)+'<div class="rating"><div class="between"><small>这次回忆得怎么样？</small>'+button('flip','收起释义')+'</div><div class="grade-grid">'+
      levels.map((level,i) => button('grade',level,i>=2?'soft':'','data-value="'+i+'"')).join('')+'</div></div>' : button('flip','显示释义','primary reveal'))+'</div></article>';
  }

  function renderStudy() {
    const w = deck[index];
    const kind = {study:'翻卡学习',due:'到期复习',vocab:'生词专项',wrong:'错词专项',single:'词库浏览'}[deckKind];
    const completed = [...states.values()].filter(s => s.level !== null).length;
    const groups = mode === 'group' ? '<label class="stack">当前分组<select id="study-group" class="select">'+options(group,false)+'</select></label>' : '';
    return heading(kind,'570 词 · 10 个原始分组',deckKind === 'study' ? '' : button('resume','返回常规学习'))+
      '<div class="study-layout"><section class="stack" aria-label="词卡"><div class="panel"><div class="between"><strong>学习进度</strong><small>'+Math.min(index+1,deck.length)+' / '+deck.length+'</small></div>'+
      '<div class="progress" role="progressbar" aria-label="卡片位置" aria-valuenow="'+Math.min(index+1,deck.length)+'" aria-valuemax="'+Math.max(1,deck.length)+'"><i style="width:'+percent(index+1,deck.length)+'%"></i></div></div>'+
      (w ? flashcard(w)+'<div class="deck-nav">'+button('prev',icon('previous')+'上一词','',''+(index===0?'disabled':''))+'<small class="kbd">左右滑动 / ← → · 空格翻卡</small>'+button('next','下一词'+icon('next'),'',index===deck.length-1?'disabled':'')+'</div>' : '<p class="empty">本轮复习完成。'+button('resume','继续学习','soft')+'</p>')+
      '</section><aside class="stack"><section class="panel study-settings"><h2>学习顺序</h2><div class="wrap">'+
      [['ordered','顺序'],['random','随机'],['group','分组']].map(([id,label])=>'<button type="button" class="chip '+(mode===id&&deckKind==='study'?'active':'')+'" data-do="mode" data-value="'+id+'">'+label+'</button>').join('')+
      '</div>'+groups+'</section><section class="panel"><h2>今日概览</h2><div class="metrics">'+metric(studiedToday(),'今日评过')+metric(due().length,'待复习')+'</div>'+
      '<p class="muted subline">已学习 '+completed+' / '+words.length+' 词</p><a class="btn wide" href="#review">开始复习 '+icon('next')+'</a></section></aside></div>';
  }

  function cloze(w) {
    const answers = w.cloze.answers;
    return {prompt:w.cloze.before+'____'+w.cloze.after,hint:w.cloze.zh,answers};
  }

  function question() {
    const w = quiz.items[quiz.index];
    const base = {w,answers:[...new Set([...w.us.split('/'),...w.word.split('/')])],hint:w.zh};
    if (quiz.type === 'en-zh') {
      const alternatives = [...new Set(C.shuffled(words).filter(x=>x.zh!==w.zh).map(x=>x.zh))].slice(0,3);
      return {...base, prompt:w.us, hint:w.ipa, choices:C.shuffled([w.zh,...alternatives]),answers:[w.zh]};
    }
    if (quiz.type === 'zh-en') return {...base,prompt:w.zh,hint:'输入本词表对应的英文词形'};
    if (quiz.type === 'spell') return {...base,prompt:'听音拼写',hint:'先听词，再输入。需要时可查看中文提示。'};
    return {...base,...cloze(w)};
  }

  function renderQuiz() {
    if (quiz.index >= quiz.items.length) return '<section class="panel review-box"><h2>本轮完成</h2><p>答对 '+quiz.correct+' / '+quiz.items.length+' 题。答错的词已进入错词本。</p>'+
      button('endquiz','返回复习','primary wide')+'</section>';
    const q = quiz.question;
    const result = quiz.result;
    const choices = q.choices ? q.choices.map((choice,i) => '<button type="button" class="answer '+(result && choice===q.answers[0]?'correct':result?.input===choice?'incorrect':'')+'" data-do="answer" data-value="'+i+'" '+(result?'disabled':'')+'>'+esc(choice)+'</button>').join('') :
      '<form id="quiz-form" class="row"><input type="text" name="answer" aria-label="输入英文答案" spellcheck="false" autocapitalize="none" autocomplete="off" '+(result?'disabled value="'+esc(result.input)+'"':'required')+'><button class="btn primary" '+(result?'disabled':'')+'>提交</button></form>';
    return '<article class="card"><div class="quiz-title between"><strong>'+esc(quiz.label)+' · '+(quiz.index+1)+' / '+quiz.items.length+'</strong>'+button('endquiz','结束')+'</div>'+
      '<div class="quiz-body"><p class="question" lang="'+(['en-zh','cloze'].includes(quiz.type)?'en':'zh')+'">'+esc(q.prompt)+'</p><p class="muted">'+esc(q.hint)+'</p>'+
      (quiz.type === 'spell' ? '<div>'+wordAudio(q.w)+'<details><summary>中文提示</summary><p>'+esc(q.w.zh)+'</p></details></div>' : '')+choices+
      (result ? '<div class="feedback '+(result.correct?'correct':'incorrect')+'" role="status"><strong>'+(result.correct?'回答正确':'参考答案')+'</strong><p>'+esc(q.answers.join(' / '))+'</p><small>'+esc(q.w.en)+'</small></div>'+button('qnext','下一题'+icon('next'),'primary'):'')+'</div></article>';
  }

  function renderReview() {
    if (quiz) return heading('记忆测试','测试结果会自动记入学习历史与错词本。')+renderQuiz();
    return heading('复习','通过间隔重复巩固已学词汇。')+
      '<div class="stack"><div class="grid-2"><section class="panel review-box"><h2>到期复习</h2><p>今天有 <strong>'+due().length+'</strong> 词待复习</p>'+button('deck','复习到期词','primary wide','data-value="due" '+(!due().length?'disabled':''))+
      '</section><section class="panel"><h2>专项词本</h2><div class="wrap">'+button('deck','生词本 '+vocabWords().length,'','data-value="vocab" '+(!vocabWords().length?'disabled':''))+
      button('deck','错词本 '+wrongWords().length,'','data-value="wrong" '+(!wrongWords().length?'disabled':''))+ '</div><p class="muted subline">生词包含收藏或标记为陌生、模糊的词。</p></section></div>'+
      '<section class="panel"><div class="between wrap"><h2>10 题记忆测试</h2><label><span class="muted">范围 </span><select id="quiz-group" class="select">'+options(quizGroup,true)+'</select></label></div><div class="wrap">'+
      types.map(([id,label])=>button('quiz',label,'soft','data-value="'+id+'"')).join('')+'</div>'+
      (wrongWords().length?'<div>'+button('quiz','用填空测试错词','wide','data-value="cloze" data-wrong="1"')+'</div>':'')+'</section></div>';
  }

  function libraryRows() {
    const lists = {all:words,vocab:vocabWords,pin:pinWords,wrong:wrongWords,new:newWords};
    const pool = typeof lists[filter] === 'function' ? lists[filter]() : lists[filter];
    const key = C.normalize(query);
    const results = pool.filter(w => (groupFilter==='all' || w.group===Number(groupFilter)) && (!key || searchText.get(w.id).includes(key)));
    return '<p class="muted" role="status">'+results.length+' 个词条</p>'+
      (results.length ? '<div class="entries">'+results.slice(0,listLimit).map(w => '<button type="button" class="entry" data-do="entry" data-id="'+esc(w.id)+'"><div><b lang="en">'+esc(w.us)+'</b><small>'+esc(w.zh)+'</small></div>'+pill(w)+'</button>').join('')+'</div>'+
      (results.length>listLimit?button('more','加载更多','wide'):'') : '<p class="empty">没有匹配的单词。</p>');
  }

  function renderLibrary() {
    return heading('词库','可按英文、中文释义或分组查找。')+
      '<div class="search-row"><input type="search" id="query" placeholder="搜索英文或中文" aria-label="搜索英文或中文" value="'+esc(query)+'"><select id="library-group" class="select" aria-label="词库分组">'+options(groupFilter,true)+'</select></div>'+
      '<div class="filterbar">'+[['all','全部'],['vocab','生词'],['pin','收藏'],['wrong','错词'],['new','未学']].map(([id,label])=>
      '<button type="button" class="chip '+(filter===id?'active':'')+'" data-do="filter" data-value="'+id+'">'+label+'</button>').join('')+'</div><section id="library-results">'+libraryRows()+'</section>';
  }

  function chart(values) {
    const max = Math.max(1,...values.map(v => v.value));
    return '<div class="chart">'+values.map(v=>'<div class="barcol" aria-label="'+esc(v.label)+' '+v.value+' 词"><b>'+v.value+'</b><div class="barwell"><i style="height:'+percent(v.value,max)+'%"></i></div><small>'+esc(v.label)+'</small></div>').join('')+'</div>';
  }

  function renderStats() {
    const today = C.day();
    const recent = Array.from({length:7},(_,i)=>today-6+i).map(date=>({label:C.labelDay(date),value:new Set(events.filter(e=>e.type==='grade' && e.day===date).map(e=>e.word)).size}));
    const scheduled = Array.from({length:7},(_,i)=>today+i).map(date=>({label:C.labelDay(date),value:words.filter(w=>date===today?state(w).due!==null&&state(w).due<=date:state(w).due===date).length}));
    const grades = levels.map((label,i)=>metric(words.filter(w=>state(w).level===i).length,label));
    const past = events.filter(e=>e.type!=='pin').sort((a,b)=>b.at-a.at);
    const dateFmt = new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    return heading('学习统计','今天学习了 '+studiedToday()+' 词 · 还有 '+newWords().length+' 词未学',button('export','导出记录'))+
      '<div class="stat-cards">'+grades.join('')+'</div><div class="stack"><div class="grid-2"><section class="panel"><h2>过去 7 天学习量</h2><small>同一天重复评价只计一次</small>'+chart(recent)+'</section>'+
      '<section class="panel"><h2>未来 7 天复习计划</h2><small>今天的数量含已逾期词</small>'+chart(scheduled)+'</section></div>'+
      '<section class="panel"><h2>学习历史</h2>'+(past.length ? '<ul class="history">'+past.slice(0,historyLimit).map(e=>
      '<li><div><b lang="en">'+esc(byId.get(e.word).us)+'</b><small> · '+(e.type==='grade'?levels[e.value]:(e.value?'测试正确':'测试错误'))+'</small></div><small>'+dateFmt.format(e.at)+'</small></li>').join('')+
      '</ul>'+(past.length>historyLimit?button('history','查看更多','wide'):''):'<p class="empty">第一条学习记录将显示在这里。</p>')+'</section></div>';
  }

  function draw() {
    for (const item of document.querySelectorAll('[data-tab]')) {
      if (item.dataset.tab === tab) item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
    main.innerHTML = {study:renderStudy,review:renderReview,library:renderLibrary,stats:renderStats}[tab]();
  }
  function openDialog(label,content) {
    dialog.innerHTML = '<div class="dialog-head between"><h2>'+esc(label)+'</h2><form method="dialog"><button class="icon-button" aria-label="关闭">×</button></form></div><div class="dialog-body stack">'+content+'</div>';
    if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
    else if (!dialog.open) dialog.setAttribute('open','');
  }
  function settings() {
    openDialog('设置',
      '<section class="panel"><h2>界面主题</h2><label class="row"><span>显示</span><select id="theme" class="select">'+
      [['auto','跟随系统'],['light','浅色'],['dark','深色']].map(([id,label])=>'<option value="'+id+'" '+((pref.get('theme')||'auto')===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label></section>'+
      '<section class="panel"><h2>朗读声音</h2><label class="stack"><span class="muted">选择声音</span><select id="voice-choice" class="select"></select></label>'+
      '<div class="wrap subline">'+button('voice-preview','试听','soft')+button('voice-download-words','下载单词')+button('voice-download','下载单词和例句')+'</div>'+
      '<p id="voice-status" class="muted subline" role="status"></p></section>'+
      '<section class="panel"><h2>安装和离线</h2><p class="muted">iPhone / iPad 在 Safari 分享菜单选择「添加到主屏幕」。Android 或电脑在浏览器菜单查找「安装应用」。看到「离线包就绪」后可断网学习。</p>'+
      (installing?button('install','安装国科大-570词词卡','primary wide'):'')+'</section>'+
      '<section class="panel"><h2>学习进度备份</h2><p class="muted">当前存储 '+storageKind+'。导入只合并有效记录，重复导入不会重复计数。</p><div class="wrap subline">'+button('export','导出 JSON')+button('import','导入 JSON')+'</div></section>');
    updateVoiceSettings();
  }

  function route() {
    const next = location.hash.slice(1);
    tab = tabs.includes(next) ? next : 'study';
    speechCancel();
    draw();
    top();
  }

  function voiceChoice() { return pref.get('voice') || 'auto'; }
  function speechCancel() { Voice.stop(); }

  function voiceProgress({words,examples,groups}) {
    if (words===groups && examples===groups) return '单词和例句均可离线朗读。';
    const wordStatus = words===groups ? '单词已可离线朗读' : '单词 '+words+'/'+groups+' 组';
    return wordStatus+' · 例句 '+examples+'/'+groups+' 组';
  }

  async function updateVoiceStatus() {
    const status = $('#voice-status');
    const wordPack = $('[data-do="voice-download-words"]');
    const save = $('[data-do="voice-download"]');
    const select = $('#voice-choice');
    if (!status || !wordPack || !save || !select) return;
    const selection = voiceChoice();
    const bytes = Voice.size(selection);
    wordPack.hidden = save.hidden = !bytes || location.protocol === 'file:';
    select.disabled = wordPack.disabled = save.disabled = downloadingVoice;
    if (save.hidden) {
      status.textContent = '本地页面可直接播放随项目保存的语音。';
      return;
    }
    const mb = amount=>(amount/1024**2).toFixed(1)+' MB';
    wordPack.textContent = '下载单词 · '+mb(Voice.size(selection,true));
    save.textContent = '下载单词和例句 · '+mb(bytes);
    if (downloadingVoice) {
      status.textContent = '正在下载离线音频…';
      return;
    }
    const ready = await Voice.downloaded(selection).catch(()=>null);
    if (!status.isConnected || voiceChoice()!==selection || downloadingVoice) return;
    if (!ready) {
      wordPack.disabled = save.disabled = true;
      status.textContent = '当前浏览器无法保存离线音频，联网时仍可试听。';
      return;
    }
    wordPack.disabled = ready.words===ready.groups;
    save.disabled = wordPack.disabled && ready.examples===ready.groups;
    status.textContent = voiceProgress(ready);
  }

  function updateVoiceSettings() {
    const select = $('#voice-choice');
    if (!select) return;
    const current = voiceChoice();
    const options = Voice.options();
    select.innerHTML = options.map(([value,label])=>'<option value="'+esc(value)+'">'+esc(label)+'</option>').join('');
    select.value = options.some(([value])=>value===current) ? current : 'auto';
    updateVoiceStatus();
  }

  async function downloadVoice(wordsOnly) {
    if (downloadingVoice) return;
    const selection = voiceChoice();
    downloadingVoice=true;
    updateVoiceStatus();
    try {
      await Voice.download(selection,wordsOnly,ready=>{
        const status=$('#voice-status');
        if (status) status.textContent='正在下载 · '+voiceProgress(ready);
      });
      toast(wordsOnly ? '570 个单词已可离线朗读。' : '单词和例句均可离线朗读。');
    } catch (error) { toast(error.message || '下载未完成，可联网后重试。'); }
    finally { downloadingVoice=false;updateVoiceStatus(); }
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify({format:'academic-vocab-progress',version:1,created:new Date().toISOString(),events},null,2)],{type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href=url;
    a.download='academic-vocab-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }

  async function submit(input) {
    if (!quiz || quiz.result || !input.trim()) return;
    const q = quiz.question;
    const correct = q.answers.some(answer => C.normalize(answer) === C.normalize(input));
    await persist([C.makeEvent(q.w.id,'quiz',correct)]);
    quiz.correct += Number(correct);
    quiz.result = {correct,input};
    draw();
    main.querySelector('[data-do=qnext]')?.focus({preventScroll:true});
  }

  const actions = {
    settings,
    install:async () => { if (installing) { await installing.prompt(); installing = null; settings(); } },
    speak:el=>{const w=byId.get(el.dataset.id); Voice.play(w,(Number(el.dataset.example)+1)||0,voiceChoice(),toast);},
    'voice-preview':()=>Voice.play(words[0],1,voiceChoice(),toast),
    'voice-download-words':()=>{downloadVoice(true);},
    'voice-download':()=>{downloadVoice(false);},
    flip:()=>{revealed=!revealed;draw(); const target=main.querySelector('[data-do=flip]');if(!revealed) target?.focus({preventScroll:true});},
    prev:()=>move(-1),next:()=>move(1),
    resume:()=>{makeStudyDeck();draw();top();},
    mode:el=>{mode=el.dataset.value;pref.set('mode',mode);makeStudyDeck();draw();top();},
    grade:async el=>{
      const w=deck[index];
      await persist([C.makeEvent(w.id,'grade',Number(el.dataset.value))]);
      toast('已保存 · 下次复习 '+C.labelDay(state(w).due));
      if (index<deck.length-1) move(1);
      else if (deckKind!=='study') { index=deck.length; revealed=false;draw();top(); }
      else draw();
    },
    pin:async el=>{
      const w=byId.get(el.dataset.id);
      await persist([C.makeEvent(w.id,'pin',!state(w).pinned)]);
      el.classList.toggle('bookmarked',state(w).pinned);
      el.setAttribute('aria-pressed',String(state(w).pinned));
      el.setAttribute('aria-label',state(w).pinned?'取消收藏':'加入生词本');
      if (tab==='library') $('#library-results').innerHTML=libraryRows();
      toast(state(w).pinned?'已添加到生词本':'已取消收藏');
    },
    deck:el=>{const kind=el.dataset.value;startDeck(kind,{due,vocab:vocabWords,wrong:wrongWords}[kind]());},
    quiz:el=>{
      const pool = el.dataset.wrong ? wrongWords() : quizGroup==='all' ? words : byGroup.get(Number(quizGroup));
      if (!pool.length) {toast('没有可测试的单词。');return;}
      quiz={type:el.dataset.value,label:types.find(([key])=>key===el.dataset.value)[1],items:C.shuffled(pool).slice(0,10),index:0,correct:0,result:null};
      quiz.question=question();
      draw();top();
    },
    answer:el=>submit(quiz.question.choices[Number(el.dataset.value)]),
    qnext:()=>{quiz.index++;quiz.result=null;if(quiz.index<quiz.items.length)quiz.question=question();draw();top();},
    endquiz:()=>{quiz=null;draw();top();},
    entry:el=>{
      const w=byId.get(el.dataset.id);
      openDialog(w.us,'<div class="between"><div class="row"><small>'+esc(w.ipa)+'</small>'+wordAudio(w)+'</div>'+bookmark(w)+'</div>'+body(w));
    },
    filter:el=>{filter=el.dataset.value;listLimit=36;draw();},
    more:()=>{listLimit+=36;$('#library-results').innerHTML=libraryRows();},
    history:()=>{historyLimit+=28;draw();},
    export:exportBackup,import:()=>$('#import-file').click()
  };

  document.addEventListener('click', async event => {
    const el=event.target.closest('[data-do]');
    if(!el || el.disabled || busy) return;
    const action=actions[el.dataset.do];
    if (!action) return;
    busy=true;
    try { await action(el); } catch (e) { toast(e.message || '操作未完成。'); }
    finally { busy=false; }
  });
  document.addEventListener('change', async event => {
    const el=event.target;
    if (el.id==='theme') setTheme(el.value);
    if (el.id==='voice-choice') { speechCancel();pref.set('voice',el.value);updateVoiceStatus(); }
    if (el.id==='study-group') {
      group=Number(el.value);mode='group';pref.set('mode',mode);pref.set('group',String(group));makeStudyDeck();draw();top();
    }
    if (el.id==='library-group') {groupFilter=el.value;listLimit=36;$('#library-results').innerHTML=libraryRows();}
    if (el.id==='quiz-group') quizGroup=el.value;
    if (el.id==='import-file' && el.files?.length) {
      const file=el.files[0];
      el.value='';
      if (busy) {toast('请在当前操作完成后重试。');return;}
      busy=true;
      try {
        if (file.size>50*1024*1024) throw Error('备份文件过大。');
        const incoming=C.checkBackup(JSON.parse(await file.text()),byId);
        const prior=events.length;
        await persist(incoming);
        draw();
        toast('导入完成，新增 '+(events.length-prior)+' 条记录。');
      } catch(e) {toast('导入失败。'+(e instanceof SyntaxError?'文件内容不是合法 JSON。':e.message));}
      finally {busy=false;}
    }
  });
  document.addEventListener('input',event=>{
    if (event.target.id==='query') {query=event.target.value;listLimit=36;$('#library-results').innerHTML=libraryRows();}
  });
  document.addEventListener('submit',async event=>{
    if (event.target.id!=='quiz-form') return;
    event.preventDefault();
    if (busy) return;
    busy=true;
    try {await submit(String(new FormData(event.target).get('answer')));}
    catch(e){toast(e.message);}
    finally {busy=false;}
  });
  document.addEventListener('keydown',event=>{
    if (tab!=='study'||dialog.open||event.altKey||event.ctrlKey||event.metaKey||event.target.closest('input,select,textarea,[contenteditable]')) return;
    if (event.key==='ArrowLeft'||event.key==='ArrowRight') {event.preventDefault();move(event.key==='ArrowRight'?1:-1);}
    if (event.code==='Space' && deck[index] && !event.repeat && !event.target.closest('button,summary,a')) {event.preventDefault();actions.flip();}
  });
  let touchStart = null;
  main.addEventListener('touchstart',event=>{
    if(event.touches.length===1 && event.target.closest('#flashcard') && !event.target.closest('button,summary')) {
      touchStart={x:event.touches[0].clientX,y:event.touches[0].clientY};
    } else touchStart=null;
  },{passive:true});
  main.addEventListener('touchend',event=>{
    if(!touchStart) return;
    const x=event.changedTouches[0].clientX-touchStart.x;
    const y=event.changedTouches[0].clientY-touchStart.y;
    touchStart=null;
    if(Math.abs(x)>55 && Math.abs(x)>Math.abs(y)*1.6) move(x<0?1:-1);
  },{passive:true});
  main.addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
  dialog.addEventListener('close',speechCancel);
  Voice.onChange(updateVoiceSettings);
  window.addEventListener('hashchange',route);
  window.addEventListener('online',connection);
  window.addEventListener('offline',connection);
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installing=event;});
  if(sync) sync.onmessage=async()=>{try{await reloadEvents();if(!quiz && !dialog.open && document.activeElement?.id!=='query')draw();}catch(_){}};
  try {db=await openDb();}
  catch(_) {
    try {localStorage.setItem('awl:probe','1');localStorage.removeItem('awl:probe');storageKind='localStorage';}
    catch(_) {storageKind='此会话';toast('浏览器禁用了持久存储，请在关闭前导出进度。');}
  }
  try {await reloadEvents();} catch(e) {toast('暂无法读取学习记录。'+e.message);}
  makeStudyDeck();
  route();
  connection();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{
      swReady=true;connection();
    }).catch(()=>{ if (!swReady) $('#connection').textContent='离线包未安装'; });
  } else if(location.protocol!=='file:') $('#connection').textContent='需要 HTTPS';
})();

