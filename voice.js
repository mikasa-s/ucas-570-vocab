'use strict';
window.LexVoice = (() => {
  const names = {female:'内置美式女声',male:'内置美式男声'};
  const data = window.LEX_AUDIO || {};
  const scope = new URL('./',document.baseURI).href;
  const cacheName = 'ucas-vocab-voices-1/'+scope;
  const synth = window.speechSynthesis;
  let media;
  let mediaUrl;
  let audioContext;
  let bufferSource;
  let utterance;
  let timer;
  let playback;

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
  function clipUrl(key,word,index) { return new URL('audio/'+key+'/'+word+'-'+index+'.mp3',scope).href; }
  function markerUrl(key,group) { return new URL('audio/ready-'+key+'-'+group,scope).href; }
  function packUrl(key,group,type) { return new URL('audio/packs/v1/'+key+'-'+group+'-'+type+'.bin',scope).href; }

  function packs(key) {
    const groups = Object.entries(data[key] || {}).map(([group,info])=>{
      const words = Object.values(info.clips).reduce((sum,lengths)=>sum+lengths[0],0);
      return {group,words,examples:info.size-words};
    });
    return ['words','examples'].flatMap(type=>groups.map(info=>({
      group:info.group,type,length:info[type],url:packUrl(key,info.group,type)
    })));
  }

  function size(selection,wordsOnly=false) {
    return packs(packKey(selection)).reduce((sum,pack)=>sum+((!wordsOnly || pack.type==='words') ? pack.length : 0),0);
  }

  async function getCache() {
    try { return await window.caches?.open(cacheName); } catch (_) { return undefined; }
  }

  async function installedPacks(cache,key,parts) {
    const groups = Object.keys(data[key]);
    const legacy = new Set((await Promise.all(groups.map(async group=>
      await cache.match(markerUrl(key,group)) ? group : null
    ))).filter(Boolean));
    const installed = await Promise.all(parts.map(async part=>legacy.has(part.group) || await cache.match(part.url)));
    return new Set(parts.filter((part,i)=>installed[i]).map(part=>part.url));
  }

  function readyCounts(parts,installed) {
    const counts = {words:0,examples:0,groups:parts.length/2};
    for (const part of parts) {
      if (installed.has(part.url)) counts[part.type]++;
    }
    return counts;
  }

  async function downloaded(selection) {
    const key = packKey(selection);
    const cache = await getCache();
    if (!key || !cache) return null;
    const parts = packs(key);
    return readyCounts(parts,await installedPacks(cache,key,parts));
  }

  async function fetchAudio(url,length,wait,signal) {
    const controller = new AbortController();
    const abort = ()=>controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort',abort,{once:true});
    const deadline = setTimeout(abort,wait);
    try {
      const response = await fetch(url,{signal:controller.signal});
      if (!response.ok) throw Error('音频暂时无法下载，请联网后重试。');
      const blob = await response.blob();
      if (blob.size!==length) throw Error('音频下载不完整，请重试。');
      return blob;
    } catch (error) {
      if (error.name==='AbortError' && !signal?.aborted) throw Error('音频加载超时，可继续下载。');
      throw error;
    } finally {
      clearTimeout(deadline);
      signal?.removeEventListener('abort',abort);
    }
  }

  async function download(selection,wordsOnly,progress) {
    const key = packKey(selection);
    const cache = await getCache();
    if (!key || !cache) throw Error('当前浏览器无法保存离线语音。');
    const parts = packs(key);
    const installed = await installedPacks(cache,key,parts);
    progress(readyCounts(parts,installed));
    for (const part of parts) {
      if (installed.has(part.url) || (wordsOnly && part.type==='examples')) continue;
      const blob = await fetchAudio(part.url,part.length,120000);
      try {
        await cache.put(part.url,new Response(blob));
      } catch (_) {
        throw Error('无法保存语音包，请检查浏览器的可用存储空间。');
      }
      installed.add(part.url);
      progress(readyCounts(parts,installed));
    }
  }

  function clearMedia() {
    if (!media) return;
    media.pause();
    media.removeAttribute('src');
    media.load();
    media = null;
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    mediaUrl = null;
  }

  function stop() {
    playback?.abort();
    clearTimeout(timer);
    utterance=null;
    try { synth?.cancel(); } catch (_) {}
    clearMedia();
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

  function startBefore(promise,wait) {
    let deadline;
    const timeout = new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('播放超时')),wait);});
    return Promise.race([promise,timeout]).finally(()=>clearTimeout(deadline));
  }

  async function playMedia(url,wait,objectUrl=false) {
    const player = new Audio(url);
    media = player;
    if (objectUrl) mediaUrl = url;
    const release = ()=>{if (media===player) clearMedia();};
    player.onended = release;
    try { await startBefore(player.play(),wait); }
    catch (error) { release();throw error; }
  }

  async function playBlob(blob,task) {
    if (task.signal.aborted) return;
    try {
      if (!await startBefore(task.awake,600)) throw Error('无法启动音频引擎');
      const bytes = await blob.arrayBuffer();
      const decoded = await startBefore(new Promise((resolve,reject)=>audioContext.decodeAudioData(bytes,resolve,reject)),1000);
      if (task.signal.aborted) return;
      const source = audioContext.createBufferSource();
      source.buffer = decoded;
      source.connect(audioContext.destination);
      source.onended = ()=>{
        source.disconnect();
        if (bufferSource===source) bufferSource=null;
      };
      source.start();
      bufferSource = source;
    } catch (_) {
      if (!task.signal.aborted) await playMedia(URL.createObjectURL(blob),2000,true);
    }
  }

  async function cachedClip(cache,key,word,clip) {
    if (!cache) return null;
    const individual = await cache.match(clipUrl(key,word.id,clip));
    if (individual) return individual.blob();
    const type = clip===0 ? 'words' : 'examples';
    const part = await cache.match(packUrl(key,word.group,type));
    if (!part) return null;
    let offset = 0;
    for (const [id,lengths] of Object.entries(data[key][word.group].clips)) {
      if (id===word.id) {
        if (clip>0) offset += lengths.slice(1,clip).reduce((sum,n)=>sum+n,0);
        return (await part.blob()).slice(offset,offset+lengths[clip],'audio/mpeg');
      }
      offset += clip===0 ? lengths[0] : lengths.slice(1).reduce((sum,n)=>sum+n,0);
    }
    return null;
  }

  async function playClip(key,word,clip,task,networkTime=0) {
    const length = data[key]?.[word.group]?.clips[word.id]?.[clip];
    if (!length) throw Error('音频不可用');
    if (task.signal.aborted) return;
    const url = clipUrl(key,word.id,clip);
    if (location.protocol==='file:' && networkTime) return playMedia(url,networkTime);
    const cache = await getCache();
    const cached = await cachedClip(cache,key,word,clip).catch(()=>null);
    if (cached) {
      try { return await playBlob(cached,task); }
      catch (_) {}
    }
    if (task.signal.aborted) return;
    if (!networkTime || !navigator.onLine) throw Error('音频不可用');
    const blob = await fetchAudio(url,length,networkTime,task.signal);
    const audio = blob.slice(0,blob.size,'audio/mpeg');
    await playBlob(audio,task);
    if (!task.signal.aborted && cache) cache.put(url,new Response(audio)).catch(()=>{});
  }

  function speakNative(text,selection,signal,onFailure) {
    if (!synth || typeof window.SpeechSynthesisUtterance!=='function') { onFailure();return; }
    const all=nativeVoices().filter(v=>navigator.onLine || v.localService);
    const preferred=all.find(v=>'system:'+v.voiceURI===selection);
    const queue=preferred ? [preferred,...all.filter(v=>v!==preferred)] : all;
    if (!queue.length && navigator.onLine) queue.push(null);
    let i=0;
    function next() {
      if (signal.aborted) return;
      clearTimeout(timer);
      if (i>=Math.min(queue.length,3)) { onFailure();return; }
      try { synth.cancel(); } catch (_) {}
      const voice=queue[i++];
      const attempt=new SpeechSynthesisUtterance(text);
      utterance=attempt;
      attempt.lang=voice?.lang || 'en-US';
      attempt.rate=.92;
      if (voice) attempt.voice=voice;
      const fail=()=>{ if (utterance===attempt && !signal.aborted) { utterance=null;next(); } };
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
    playback = new AbortController();
    const task = {signal:playback.signal,awake:wakeAudio()};
    const text=clip===0 ? word.us.replace('/',', ') : word.examples[clip-1][0];
    const key=packKey(selection);
    const networkTime=location.protocol==='file:' || !nativeVoices().some(voice=>voice.localService) ? 5000 : 1800;
    const failure=()=>{
      if (task.signal.aborted) return;
      notify(navigator.onLine ? '语音暂时无法播放。可在设置中切换声音或下载离线单词。' : '当前声音无法离线播放。联网后可在设置中下载。');
    };
    const systemFirst=selection==='device'||selection.startsWith('system:');
    if (systemFirst) {
      speakNative(text,selection,task.signal,()=>playClip(key,word,clip,task,networkTime).catch(failure));
    } else {
      playClip(key,word,clip,task,networkTime).catch(async ()=>{
        if (task.signal.aborted) return;
        const other=Object.keys(names).find(name=>name!==key && data[name]);
        if (other) {
          try { await playClip(other,word,clip,task);return; }
          catch (_) {}
        }
        if (!task.signal.aborted) speakNative(text,'device',task.signal,failure);
      }).catch(failure);
    }
  }

  function onChange(listener) {
    synth?.addEventListener?.('voiceschanged',listener);
    nativeVoices();
  }
  return {options,packKey,size,downloaded,download,play,stop,onChange};
})();
