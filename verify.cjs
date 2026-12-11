const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const C = require('./core.js');

const text = fs.readFileSync(path.join(__dirname,'words.js'),'utf8');
assert.ok(text.startsWith('window.ACADEMIC_WORDS = ['));
const words = JSON.parse(text.slice(text.indexOf('['),text.lastIndexOf(']')+1));
assert.equal(words.length,570);
assert.equal(new Set(words.map(w=>w.word)).size,570);
assert.equal(new Set(words.map(w=>w.id)).size,570);
for (let group=1;group<=10;group++) {
  const rows=words.filter(w=>w.group===group);
  assert.equal(rows.length,group===10?30:60);
  rows.forEach((w,i)=>{
    assert.equal(w.order,i+1);
    assert.equal(w.id,group+'-'+(i+1));
    for(const field of ['word','original','us','ipa','zh','en','contrast','memory']) assert.ok(w[field],w.id+' '+field);
    assert.ok(w.forms.length);
    assert.ok(w.collocations.length>=2);
    assert.ok(w.examples.length===2 || w.examples.length===3);
    assert.equal(new Set(w.examples.map(ex=>ex[0])).size,w.examples.length);
    assert.ok(w.examples.every(ex=>ex.length===2&&ex[0]&&/[\u3400-\u9fff]/.test(ex[1])));
    assert.ok(w.cloze.answers.every(a=>typeof a==='string'&&a));
    assert.ok(w.examples.some(([en,zh])=>zh===w.cloze.zh && en.toLowerCase()===(w.cloze.before+w.cloze.answers[0]+w.cloze.after).toLowerCase()));
  });
}
const source = words.map(w=>[w.id,w.word,w.original].join('|')).join('\n');
assert.equal(createHash('sha256').update(source).digest('hex'),'a1bbb027b74ae2abe520ed5093e7a051beba2a8044f4766e786fe6fe4a746506');
let state=C.grade(C.blank(),2,30);
assert.equal(state.due,31);
state=C.grade(state,2,31);
assert.equal(state.due,37);
state=C.grade(state,3,37);
assert.equal(state.interval,15);
state=C.grade(state,0,52);
assert.equal(state.streak,0);
assert.equal(state.due,53);
for(let i=0;i<20;i++) state=C.grade(state,0,53+i);
assert.equal(state.ease,1.3);
assert.equal(C.normalize(' ＳＯ–ＣＡＬＬＥＤ  '),'so-called');
const e = {id:'a'.repeat(32),word:'1-1',type:'grade',value:2,at:86400000,day:1};
const backup = {format:'academic-vocab-progress',version:1,events:[e]};
assert.deepEqual(C.checkBackup(backup,new Set(['1-1'])),[e]);
assert.throws(()=>C.checkBackup({...backup,events:[e,e]},new Set(['1-1'])));
assert.throws(()=>C.checkBackup({...backup,events:[{...e,value:-1}]},new Set(['1-1'])));
console.log('Verified 10 original sublists, 570 source rows, '+words.reduce((n,w)=>n+w.examples.length,0)+' bilingual examples, cloze answers, SM-2 intervals and backup format.');


const audioRoot=path.join(__dirname,'audio');
const audioText=fs.readFileSync(path.join(audioRoot,'index.js'),'utf8');
const audio=JSON.parse(audioText.slice(audioText.indexOf('{'),audioText.lastIndexOf('}')+1));
const packDir=path.join(audioRoot,'packs','v1');
const buildPacks=process.argv.includes('--build-audio-packs');
if (buildPacks) fs.mkdirSync(packDir,{recursive:true});
assert.deepEqual(Object.keys(audio).sort(),['female','male']);
let clipCount=0;
let packCount=0;
for(const [voice,groups] of Object.entries(audio)){
  assert.equal(Object.keys(groups).length,10);
  for(const [group,meta] of Object.entries(groups)){
    const expected=words.filter(w=>w.group===Number(group));
    assert.deepEqual(Object.keys(meta.clips),expected.map(w=>w.id));
    let total=0;
    const parts={words:[],examples:[]};
    for(const w of expected){
      assert.equal(meta.clips[w.id].length,1+w.examples.length);
      for(const [i,length] of meta.clips[w.id].entries()){
        const bytes=fs.readFileSync(path.join(audioRoot,voice,w.id+'-'+i+'.mp3'));
        assert.equal(bytes.length,length);
        assert.ok(bytes[0]===0xff&&(bytes[1]&0xe0)===0xe0,w.id+' missing MP3 frame');
        parts[i===0?'words':'examples'].push(bytes);
        total+=length;
        clipCount++;
      }
    }
    assert.equal(total,meta.size);
    for (const [type,clips] of Object.entries(parts)) {
      const name=voice+'-'+group+'-'+type+'.bin';
      const target=path.join(packDir,name);
      const packed=Buffer.concat(clips);
      if (buildPacks) fs.writeFileSync(target,packed);
      assert.ok(fs.readFileSync(target).equals(packed),name+' differs from its source clips');
      packCount++;
    }
  }
}
assert.equal(clipCount,3420);
assert.equal(packCount,40);
console.log('Verified '+clipCount+' MP3 clips and '+packCount+' offline audio packs across both voices.');

