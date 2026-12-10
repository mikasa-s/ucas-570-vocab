'use strict';
window.LexVoice = (() => {
  const names = {female:'内置美式女声',male:'内置美式男声'};
  const data = window.LEX_AUDIO || {};
  const scope = new URL('./',document.baseURI).href;
  const cacheName = 'ucas-vocab-voices-1/'+scope;
  const synth = window.speechSynthesis;
  let media;
  let audioContext;
  let bufferSource;
  let utterance;
  let timer;
  let generation=0;

  function nativeVoices() {
    try {
      return (synth?.getVoices() || []).filter(v=>/^en([_-]|$)/i.test(v.lang)).sort((a,b)=>score(b)-score(a));
    } catch (_) { return []; }
  }

  function score(voice) {
    return (/^en[-_]us$/i.test(voice.lang)?4:0)+Number(voice.localService)*2+Number(voice.default);
  }

  function options() {
    return [['auto','自动 · 优先内置美式女声'],
      ...Object.entries(names).filter(([key])=>data[key]),
      ['device','系统英语 · 自动匹配'],
      ...nativeVoices().map(v=>['system:'+v.voiceURI,v.name+' · '+v.lang+(v.localService?' · 本机':'')])];
  }

  function packKey(selection) { return data[selection] ? selection : Object.keys(names).find(key=>data[key]); }
  function size(selection) { return Object.values(data[packKey(selection)] || {}).reduce((n,g)=>n+g.size,0); }
  function clipUrl(key,word,index) { return new URL('audio/'+key+'/'+word+'-'+index+'.mp3',scope).href; }
  function markerUrl(key,group) { return new URL('audio/ready-'+key+'-'+group,scope).href; }

  async function getCache() {
    try { return await window.caches?.open(cacheName); } catch (_) { return undefined; }
  }

  async function downloaded(selection) {
    const key=packKey(selection);
    const cache=await getCache();
    if (!cache || !key) return 0;
    const entries=await Promise.all(Object.keys(data[key]).map(group=>cache.match(markerUrl(key,group))));
    return entries.filter(Boolean).length;
  }

  async function download(selection,progress) {
    const key=packKey(selection);
    const cache=await getCache();
    if (!key || !cache) throw Error('当前浏览器无法保存离线语音。');
    const groups=Object.entries(data[key]);
    for (const [i,[group,info]] of groups.entries()) {
      const marker=markerUrl(key,group);
      if (!await cache.match(marker)) {
        const clips=Object.entries(info.clips).flatMap(([word,sizes])=>sizes.map((length,n)=>[clipUrl(key,word,n),length]));
        for (let j=0;j<clips.length;j+=6) {
          await Promise.all(clips.slice(j,j+6).map(async ([url,length])=>{
            if (await cache.match(url)) return;
            const response=await fetch(url);
            if (!response.ok) throw Error('部分音频下载失败，请联网后重试。');
            const bytes=await response.arrayBuffer();
            if (bytes.byteLength!==length) throw Error('音频下载不完整，请重试。');
            await cache.put(url,new Response(bytes,{headers:{'Content-Type':'audio/mpeg'}}));
          }));
        }
        await cache.put(marker,new Response('ready'));
      }
      progress(i+1,groups.length);
    }
  }

  function stop() {
    generation++;
    clearTimeout(timer);
    utterance=null;
    try { synth?.cancel(); } catch (_) {}
    media?.pause();
    media=null;
    if (bufferSource) {
      try { bufferSource.stop(); } catch (_) {}
      bufferSource=null;
    }
  }

  function wakeAudio() {
    try {
      const AudioEngine = window.AudioContext || window.webkitAudioContext;
      if (!AudioEngine) return Promise.resolve(false);
      audioContext ||= new AudioEngine();
      return audioContext.resume().then(()=>true,()=>false);
    } catch (_) { return Promise.resolve(false); }
  }

  async function playClip(key,word,clip,current,awake) {
    if (!data[key]?.[word.group]?.clips[word.id]?.[clip]) throw Error('音频不可用');
    const url=clipUrl(key,word.id,clip);
    media?.pause();
    media=new Audio(url);
    try { await media.play(); }
    catch (error) {
      if (current!==generation) return;
      const cached=await (await getCache())?.match(url);
      if (!cached || !await Promise.race([awake,new Promise(resolve=>setTimeout(()=>resolve(false),700))])) throw error;
      const bytes=await cached.arrayBuffer();
      const decoded=await new Promise((resolve,reject)=>audioContext.decodeAudioData(bytes,resolve,reject));
      if (current!==generation) return;
      bufferSource=audioContext.createBufferSource();
      bufferSource.buffer=decoded;
      bufferSource.connect(audioContext.destination);
      bufferSource.start();
    }
  }

  function speakNative(text,selection,current,onFailure) {
    if (!synth || typeof window.SpeechSynthesisUtterance!=='function') { onFailure();return; }
    const all=nativeVoices().filter(v=>navigator.onLine || v.localService);
    const preferred=all.find(v=>'system:'+v.voiceURI===selection);
    const queue=preferred ? [preferred,...all.filter(v=>v!==preferred)] : all;
    if (!queue.length && navigator.onLine) queue.push(null);
    let i=0;
    function next() {
      if (current!==generation) return;
      clearTimeout(timer);
      if (i>=Math.min(queue.length,3)) { onFailure();return; }
      try { synth.cancel(); } catch (_) {}
      const voice=queue[i++];
      const attempt=new SpeechSynthesisUtterance(text);
      utterance=attempt;
      attempt.lang=voice?.lang || 'en-US';
      attempt.rate=.92;
      if (voice) attempt.voice=voice;
      const fail=()=>{ if (utterance===attempt && current===generation) { utterance=null;next(); } };
      attempt.onstart=()=>{ if (utterance===attempt) clearTimeout(timer); };
      attempt.onend=()=>{ if (utterance===attempt) { clearTimeout(timer);utterance=null; } };
      attempt.onerror=fail;
      timer=setTimeout(fail,2000);
      try { synth.speak(attempt); } catch (_) { fail(); }
    }
    next();
  }

  function play(word,clip,selection,notify) {
    stop();
    const current=generation;
    const text=clip===0 ? word.us.replace('/',', ') : word.examples[clip-1][0];
    const key=packKey(selection);
    const awake=wakeAudio();
    const failure=()=>{
      if (current!==generation) return;
      notify(navigator.onLine ? '这次未能播放，可在设置里换一个声音。' : '此声音尚未离线下载。联网后可在设置下载。');
    };
    const systemFirst=selection==='device'||selection.startsWith('system:');
    if (systemFirst) {
      speakNative(text,selection,current,()=>playClip(key,word,clip,current,awake).catch(failure));
    } else {
      playClip(key,word,clip,current,awake).catch(async ()=>{
        const other=Object.keys(names).find(name=>name!==key && data[name]);
        const cache=await getCache();
        if (current!==generation) return;
        if (other && await cache?.match(clipUrl(other,word.id,clip)) && current===generation) {
          try { await playClip(other,word,clip,current,awake);return; }
          catch (_) {}
        }
        if(current===generation) speakNative(text,'device',current,failure);
      }).catch(failure);
    }
  }

  function onChange(listener) {
    synth?.addEventListener?.('voiceschanged',listener);
    nativeVoices();
  }
  return {options,packKey,size,downloaded,download,play,stop,onChange};
})();
