/* Rise Rescue converter, v2 (test). Independent renderer for user-authored course content. */
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeURL=s=>/^https?:\/\//i.test(String(s))?String(s):'';
// Preserve only a small set of rich-text tags; no original scripts or event handlers.
function clean(s){return String(s??'').replace(/<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').replace(/<[^>]*>/g,t=>{let m=t.match(/^<(\/?)([a-z0-9]+)\b/i);if(!m)return '';let n=m[2].toLowerCase();if(!['p','div','span','strong','b','em','i','u','s','br','ul','ol','li','h1','h2','h3','h4','blockquote','table','tbody','thead','tr','td','th','a','sub','sup','hr'].includes(n))return '';if(n==='a'&&!m[1]){let a=t.match(/\bhref\s*=\s*(["'])(.*?)\1/i);return '<a'+(a&&safeURL(a[2])?' href="'+E(a[2])+'" target="_blank" rel="noopener noreferrer"':'')+'>'}return '<'+m[1]+n+'>';});}
function plain(s){return String(s??'').replace(/<[^>]*>/g,'').trim()}
function basename(s){try{s=decodeURIComponent(s||'')}catch{}return String(s).split('/').pop()}
// Field names only (never student text), used for the diagnostic part of the report.
function keysOf(o){return o&&typeof o==='object'?Object.keys(o).sort().join(', '):''}

const QTYPES=['MULTIPLE_CHOICE','MULTIPLE_RESPONSE','MATCHING','FILL_IN_THE_BLANK'];

async function convert(input,Zip){
const z=await Zip.loadAsync(input);
const names=Object.keys(z.files);
const d=names.find(n=>/(^|\/)runtime-data\.js$/i.test(n));
if(!d)throw Error('No runtime-data.js found. This looks like a Storyline export or another format, which this version cannot read yet. Rise "Web" exports are supported.');
const raw=await z.file(d).async('string');
const match=raw.match(/__jsonp\(\s*["']runtime-data\.js["']\s*,\s*["']([A-Za-z0-9+/=]+)["']/);
if(!match)throw Error('Unrecognized course data encoding.');
const data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0))));
const c=data.course;
if(!c||!Array.isArray(c.lessons)||!c.lessons.length)throw Error('No supported lessons found.');

const out=new Zip();
const missing=new Map(),unsupported=[],changes=new Set(),used=new Set(),tally={};
const assets=new Map();
const dir=d.slice(0,d.lastIndexOf('/')+1);
// Prefer files in the expected assets folder, but fall back to a basename match anywhere in the zip.
for(const n of names){if(!z.files[n].dir){const b=basename(n);if(!assets.has(b))assets.set(b,n)}}
for(const n of names){if(!z.files[n].dir&&n.startsWith(dir+'assets/'))assets.set(basename(n),n)}
const qs=[];let blocks=0,links=0,ctx='';

function asset(k,quiet){
  let b=basename(typeof k==='object'?k?.key:k);
  if(!b)return '';
  if(!assets.has(b)){if(!quiet&&!missing.has(b))missing.set(b,ctx);return ''}
  used.add(b);return 'assets/'+encodeURIComponent(b)
}

function media(m={}){let r='';for(const [t,v] of Object.entries(m||{})){if(!v||typeof v!=='object')continue;
  if(t==='image'){let u=asset(v.crushedKey,true)||asset(v.key);if(u)r+=`<img src="${u}" alt="${E(v.altText||v.alt||'')}" loading="lazy">`;if(!v.altText&&!v.alt)changes.add('Some images lack source alt text; review accessibility.')}
  else if(t==='audio'){let u=asset(v.key);if(u)r+=`<audio controls preload="none" src="${u}"></audio>`;if(v.transcript)r+='<details><summary>Audio transcript</summary>'+clean(v.transcript)+'</details>'}
  else if(t==='video'){let u=asset(v.key),p=v.poster?asset(v.poster):'';let tr=(Array.isArray(v.captions)?v.captions:[]).map(x=>{let a=asset(x.key);return a?`<track kind="captions" srclang="${E(x.language||'en')}" label="${E(x.label||'Captions')}" src="${a}">`:''}).join('');if(u)r+=`<video controls preload="metadata" src="${u}" ${p?`poster="${p}"`:''}>${tr}</video>`}
  else changes.add('Review unsupported media type: '+t)}return r}

function content(i){return (i.heading?'<h2>'+clean(i.heading)+'</h2>':'')+clean(i.paragraph||i.description||i.text||'')+media(i.media)}

// Text of a field that may be a plain string or a small object (some Rise blocks nest front/back sides).
function flat(v){
  if(v==null)return '';
  if(typeof v==='string')return clean(v);
  if(typeof v==='object')return clean(v.heading||v.title||'')+clean(v.paragraph||v.description||v.text||'')+media(v.media);
  return '';
}

// Generic fallback: show whatever text an unfamiliar block carries, as expandable panels, with no visible warning.
function panel(i,depth=0){
  if(!i||typeof i!=='object')return '';
  const head=i.title||i.heading||(typeof i.front==='string'?i.front:'')||i.label||'';
  const body=['paragraph','description','text','back','caption','prompt'].map(k=>typeof i[k]==='string'?clean(i[k]):'').join('');
  let kids='';
  if(depth<3)for(const k of ['items','steps','scenes','choices','options','slides','cards'])if(Array.isArray(i[k]))kids+=i[k].map(x=>panel(x,depth+1)).join('');
  const m=media(i.media);
  if(!plain(head)&&!body&&!kids&&!m)return '';
  if(!plain(head))return body+m+kids;
  return '<details><summary>'+clean(head)+'</summary><div>'+m+body+kids+'</div></details>';
}

// One question -> form HTML, or null if its shape is not understood.
function quiz(i){
  const typ=i.type,a=Array.isArray(i.answers)?i.answers:[];
  if(typ==='FILL_IN_THE_BLANK'){
    const accepted=a.filter(x=>x&&x.correct!==false).map(x=>plain(x.title||x.text||x.answer||'').toLowerCase()).filter(Boolean);
    if(!accepted.length)return null;
    const q=qs.length;
    qs.push({type:typ,accepted,good:clean(i.feedbackCorrect),bad:clean(i.feedbackIncorrect)});
    changes.add('Fill-in-the-blank answers are matched ignoring upper/lower case; check them against the original.');
    return `<form class="quiz" data-q="${q}"><div class="eyebrow">Knowledge check</div>${clean(i.title)}<label class="match"><span>Your answer</span><input type="text" name="fill" autocomplete="off" aria-label="Your answer"></label><button type="submit">Check answer</button> <button type="reset" class="secondary">Try again</button><div class="feedback" role="status" aria-live="polite"></div></form>`;
  }
  if(!['MATCHING','MULTIPLE_RESPONSE','MULTIPLE_CHOICE'].includes(typ)||!a.length)return null;
  const q=qs.length;
  qs.push({type:typ,answers:a.map(x=>({correct:x.correct,feedback:clean(x.feedback)})),good:clean(i.feedbackCorrect),bad:clean(i.feedbackIncorrect)});
  let r=`<form class="quiz" data-q="${q}"><div class="eyebrow">Knowledge check</div>${clean(i.title)}`;
  if(typ==='MATCHING'){changes.add('Matching uses dropdowns.');a.forEach((x,j)=>r+=`<label class="match">${clean(x.title)}<select required name="m${j}"><option value="">Choose a match</option>${a.map((y,k)=>`<option value="${k}">${E(plain(y.matchTitle))}</option>`).reverse().join('')}</select></label>`)}
  else a.forEach((x,j)=>r+=`<label class="choice"><input type="${typ==='MULTIPLE_RESPONSE'?'checkbox':'radio'}" name="a" value="${j}"><span>${clean(x.title)}</span></label>`);
  return r+'<button type="submit">Check answer</button> <button type="reset" class="secondary">Try again</button><div class="feedback" role="status" aria-live="polite"></div></form>';
}

function block(b){
  blocks++;
  let t=b.type,v=b.variant,items=Array.isArray(b.items)?b.items:[],r='';
  tally[t+(v?'/'+v:'')]=(tally[t+(v?'/'+v:'')]||0)+1;
  const note=(label)=>unsupported.push(label+' | block fields: '+keysOf(b)+(items[0]?' | item fields: '+keysOf(items[0]):''));

  if(t==='image'||t==='multimedia'){for(const i of items)r+='<figure>'+media(i.media)+'<figcaption>'+clean(i.caption)+'</figcaption></figure>'}
  else if(t==='text'){r=items.map(content).join('')}
  else if(t==='list'){let tag=v==='numbered'?'ol':'ul';r='<'+tag+'>'+items.map(i=>'<li>'+content(i)+'</li>').join('')+'</'+tag+'>'}
  else if(t==='divider'){r='<hr>';changes.add('Continue dividers are shown as plain lines.')}
  else if(t==='interactive'&&['accordion','tabs'].includes(v)){
    if(v!=='accordion')changes.add(v+' displayed as expandable panels.');
    r=items.map(i=>'<details><summary>'+clean(i.title||i.heading||i.front||'Reveal')+'</summary><div>'+media(i.media)+clean(i.description||i.paragraph||i.back||'')+'</div></details>').join('')}
  else if(t==='interactive'&&['flashcard','flashcards'].includes(v)){
    changes.add('Flashcards are shown as expandable panels (front is the heading, back is revealed).');
    r=items.map(i=>'<details><summary>'+(flat(i.front)||clean(i.title||i.heading||'Reveal'))+'</summary><div>'+media(i.media)+(flat(i.back)||clean(i.description||i.paragraph||''))+'</div></details>').join('')}
  else if(t==='interactive'&&v==='process'){
    changes.add('Process blocks are shown as numbered steps.');
    r='<ol>'+items.map(i=>'<li>'+(plain(i.title||i.heading)?'<strong>'+clean(i.title||i.heading)+'</strong>':'')+clean(i.description||i.paragraph||i.text||'')+media(i.media)+'</li>').join('')+'</ol>';
    if(!plain(r.replace(/<[^>]*>/g,'')))r=''}
  else if(t==='interactive'&&v==='scenario'){
    changes.add('Scenario blocks are shown as expandable panels; branching is not preserved.');
    r=items.map(i=>panel(i)).join('');
    if(!r)note('interactive / scenario (no readable text found)')}
  else if(t==='interactive'&&v==='button'){for(const i of items){let u=safeURL(i.destination);r+=clean(i.description)+(u?`<a class="btn" target="_blank" rel="noopener noreferrer" href="${E(u)}">${E(i.label||'Open activity')}</a>`:'<p>External destination unavailable.</p>');if(u)links++}}
  else if(t==='knowledgeCheck'||QTYPES.includes(t)){
    // Knowledge checks wrap questions in items[]; quiz lessons put each question directly in the lesson.
    const list=t==='knowledgeCheck'?items:(b.answers?[b]:items.filter(x=>x&&x.answers));
    for(const i of list){
      const f=quiz(i.type?i:Object.assign({type:t},i));
      if(f)r+=f;
      else{note('Question: '+(i.type||t));r+=content(i)+clean(i.title)+(i.answers||[]).map(x=>'<p>'+clean(x.title)+'</p>').join('')}
    }
    if(!list.length)note('Question: '+t+' (no answers found)');
  }
  else{
    note(t+' / '+v);
    r=items.map(i=>panel(i)).join('')||content(b);
  }

  if(!plain(r.replace(/<(img|audio|video|hr|source|track)\b[^>]*>/gi,'x'))&&!/<(img|audio|video|hr|form)\b/i.test(r)){
    unsupported.push('Empty rendering: '+t+' / '+v+' | block fields: '+keysOf(b));
    return '';
  }
  return '<div class="block">'+r+media(b.media)+'</div>';
}

let title=E(c.title||'Recovered course'),count=c.lessons.length;
ctx='Course cover';
let body='<section class="page" id="home"><h1>'+title+'</h1>'+media(c.coverImage?.media)+ '<div class="intro">'+clean(c.description)+'</div><button onclick="go(1)">Start course →</button></section>';
let nav='';
const lessonInfo=[];
c.lessons.forEach((l,j)=>{
  ctx='Lesson '+(j+1);
  lessonInfo.push({lesson:j+1,type:l.type||'(none)',items:(l.items||[]).length});
  nav+=`<a href="#lesson-${j+1}" data-page="${j+1}">${j+1}. ${E(l.title)}</a>`;
  body+=`<section class="page" id="lesson-${j+1}" hidden><div class="eyebrow">Lesson ${j+1} of ${count}</div><h1>${E(l.title)}</h1>${clean(l.description)}${(l.items||[]).map(block).join('')}<div class="end"><button class="secondary" onclick="go(${j})">← Back</button><button onclick="complete(${j+1})">${j+1===count?'Complete course':'Complete & continue →'}</button></div></section>`});
body+='<div id="finish" hidden class="block"><h2>Course complete</h2><p>Review any lesson using the menu.</p></div>';

let js=courseJS.replaceAll('COUNT',String(count)).replace('QUESTIONS',()=>JSON.stringify(qs).replace(/</g,'\\u003c'));
let color=/^#[0-9a-f]{6}$/i.test(c.color||'')?c.color:'#a92420';
let css=courseCSS.replaceAll('#a92420',color);
let page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${css}</style></head><body><header>${title}</header><aside aria-label="Course navigation"><a href="#home" data-page="0">Course overview</a>${nav}<progress max="${count}" value="0" aria-label="Lesson completion"></progress><small id="progressText">0 of ${count} lessons completed</small></aside><main>${body}<footer>Independent reconstruction. External activities require their original services.</footer></main><script>${js}</script></body></html>`;
out.file('index.html',page);out.file('.nojekyll','');
for(const b of used)out.file('assets/'+b,await z.file(assets.get(b)).async('uint8array'));
let report={
  converterVersion:'2.0-test',
  title:c.title,lessons:count,blocks,quizzes:qs.length,assets:used.size,externalLinks:links,
  missing:[...missing].map(([n,w])=>n+(w?' ('+w+')':'')),
  unsupported,
  changes:[...changes],
  structure:{lessons:lessonInfo,blockTypes:tally},
  limitations:['External links not verified. No SCORM tracking. Session-only progress. Visual reconstruction, not exact Rise appearance. Review all content and accessibility before publishing. The structure section lists field names and counts only, no course text, so it can be shared for troubleshooting.']
};
out.file('recovery-report.json',JSON.stringify(report,null,2));
out.file('README.txt','Extract all files and open index.html. For GitHub Pages, upload the extracted contents at the repository root, including .nojekyll and assets. Review recovery-report.json and obtain permission before publishing.');
return {out,report};}
