/* rise.js
   Reads a Rise "Web" export and turns it into a course model (plus the media files it uses).
   Also knows how to open a course zip saved by this app. Needs render.js and JSZip loaded first. */

function basename(s){try{s=decodeURIComponent(s||'')}catch{}return String(s).split('/').pop()}
// Field names only (never student text), used for the diagnostic part of the report.
function keysOf(o){return o&&typeof o==='object'?Object.keys(o).sort().join(', '):''}
const strip=s=>clean(s).replace(/^<p>([\s\S]*)<\/p>$/i,'$1');

async function readRiseZip(z){
  const names=Object.keys(z.files);
  const d=names.find(n=>/(^|\/)runtime-data\.js$/i.test(n));
  if(!d)throw Error('No runtime-data.js found. This looks like a Storyline export or another format, which this version cannot read yet. Rise "Web" exports are supported.');
  const raw=await z.file(d).async('string');
  const match=raw.match(/__jsonp\(\s*["']runtime-data\.js["']\s*,\s*["']([A-Za-z0-9+/=]+)["']/);
  if(!match)throw Error('Unrecognized course data encoding.');
  const data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0))));
  const c=data.course;
  if(!c||!Array.isArray(c.lessons)||!c.lessons.length)throw Error('No supported lessons found.');

  const missing=new Map(),unsupported=[],changes=new Set(),used=new Set(),tally={};
  const assetPath=new Map();
  const dir=d.slice(0,d.lastIndexOf('/')+1);
  // Prefer files in the expected assets folder, but fall back to a basename match anywhere in the zip.
  for(const n of names){if(!z.files[n].dir){const b=basename(n);if(!assetPath.has(b))assetPath.set(b,n)}}
  for(const n of names){if(!z.files[n].dir&&n.startsWith(dir+'assets/'))assetPath.set(basename(n),n)}
  let blocks=0,links=0,ctx='';

  const safeOf=new Map(),pathOf=new Map();
  function asset(k,quiet){
    const b=basename(typeof k==='object'?k?.key:k);
    if(!b)return '';
    if(!assetPath.has(b)){if(!quiet&&!missing.has(b))missing.set(b,ctx);return ''}
    if(!safeOf.has(b)){
      let s=safeFileName(b),n=2;
      while(pathOf.has(s)){s=safeFileName(b).replace(/(\.[^.]*)?$/,'-'+n+'$1');n++}
      safeOf.set(b,s);pathOf.set(s,assetPath.get(b));
    }
    const s=safeOf.get(b);used.add(s);return s;
  }
  // Rise media object -> list of model media items
  function mediaItems(m){
    const out=[];
    for(const [t,v] of Object.entries(m||{})){
      if(!v||typeof v!=='object')continue;
      if(t==='image'){
        const src=asset(v.crushedKey,true)||asset(v.key);
        if(src)out.push({type:'image',src,alt:v.altText||v.alt||''});
        if(!v.altText&&!v.alt)changes.add('Some images lack source alt text; review accessibility.');
      }else if(t==='audio'){
        const src=asset(v.key);if(src)out.push({type:'audio',src,transcript:clean(v.transcript||'')});
      }else if(t==='video'){
        const src=asset(v.key);
        if(src)out.push({type:'video',src,poster:v.poster?asset(v.poster):'',captions:(Array.isArray(v.captions)?v.captions:[]).map(x=>{const a=asset(x.key);return a?{src:a,lang:x.language||'en',label:x.label||'Captions'}:null}).filter(Boolean)});
      }else changes.add('Review unsupported media type: '+t);
    }
    return out;
  }
  const withCaption=(items,cap)=>{if(cap&&items.length)items[items.length-1].caption=clean(cap);return items};
  const richOf=i=>(i.heading?'<h2>'+strip(i.heading)+'</h2>':'')+clean(i.paragraph||i.description||i.text||'');
  function flat(v){
    if(v==null)return '';
    if(typeof v==='string')return clean(v);
    if(typeof v==='object')return clean(v.heading||v.title||'')+clean(v.paragraph||v.description||v.text||'');
    return '';
  }
  // generic fallback: gather any readable text from an unfamiliar block
  function gather(i,depth=0){
    if(!i||typeof i!=='object')return '';
    let h='';
    const head=i.title||i.heading||(typeof i.front==='string'?i.front:'')||i.label||'';
    if(plain(head))h+='<h3>'+strip(head)+'</h3>';
    h+=['paragraph','description','text','back','caption','prompt'].map(k=>typeof i[k]==='string'?clean(i[k]):'').join('');
    if(depth<3)for(const k of ['items','steps','scenes','choices','options','slides','cards'])if(Array.isArray(i[k]))h+=i[k].map(x=>gather(x,depth+1)).join('');
    return h;
  }

  function quizBlock(i){
    const typ=i.type,a=Array.isArray(i.answers)?i.answers:[];
    const base={type:'quiz',question:clean(i.title),feedbackCorrect:clean(i.feedbackCorrect),feedbackIncorrect:clean(i.feedbackIncorrect)};
    if(typ==='FILL_IN_THE_BLANK'){
      const accepted=a.filter(x=>x&&x.correct!==false).map(x=>plain(x.title||x.text||x.answer||'')).filter(Boolean);
      if(!accepted.length)return null;
      changes.add('Fill-in-the-blank answers are matched ignoring upper/lower case; check them against the original.');
      return {...base,kind:'fill',accepted};
    }
    if(!['MATCHING','MULTIPLE_RESPONSE','MULTIPLE_CHOICE'].includes(typ)||!a.length)return null;
    if(typ==='MATCHING'){
      changes.add('Matching uses dropdowns.');
      return {...base,kind:'matching',pairs:a.map(x=>({left:clean(x.title),right:plain(x.matchTitle)}))};
    }
    return {...base,kind:typ==='MULTIPLE_RESPONSE'?'multiple':'single',options:a.map(x=>({text:clean(x.title),correct:!!x.correct,feedback:clean(x.feedback)}))};
  }

  const QTYPES=['MULTIPLE_CHOICE','MULTIPLE_RESPONSE','MATCHING','FILL_IN_THE_BLANK'];
  function convertBlock(b){
    blocks++;
    const t=b.type,v=b.variant,items=Array.isArray(b.items)?b.items:[],out=[];
    const label=t+(v?'/'+v:'');tally[label]=(tally[label]||0)+1;
    const note=lab=>unsupported.push(lab+' | block fields: '+keysOf(b)+(items[0]?' | item fields: '+keysOf(items[0]):''));
    const pushMedia=(m)=>mediaItems(m).forEach(x=>out.push(x));

    if(t==='image'||t==='multimedia'){
      for(const i of items)withCaption(mediaItems(i.media),i.caption).forEach(x=>out.push(x));
    }else if(t==='text'){
      for(const i of items){
        const html=richOf(i);
        if(plain(html))out.push({type:'text',html});
        pushMedia(i.media);
      }
    }else if(t==='list'){
      out.push({type:'list',style:v==='numbered'?'numbered':'bullet',items:items.map(i=>({html:richOf(i),media:mediaItems(i.media)}))});
    }else if(t==='divider'){
      out.push({type:'divider'});changes.add('Continue dividers are shown as plain lines.');
    }else if(t==='interactive'&&['accordion','tabs'].includes(v)){
      if(v!=='accordion')changes.add(v+' displayed as expandable panels.');
      out.push({type:'panels',style:v,items:items.map(i=>({title:strip(i.title||i.heading||i.front||'Reveal'),body:clean(i.description||i.paragraph||i.back||''),media:mediaItems(i.media)}))});
    }else if(t==='interactive'&&['flashcard','flashcards'].includes(v)){
      changes.add('Flashcards are shown as expandable panels (front is the heading, back is revealed).');
      out.push({type:'panels',style:'flashcards',items:items.map(i=>({title:strip(flat(i.front)||i.title||i.heading||'Reveal'),body:flat(i.back)||clean(i.description||i.paragraph||''),media:mediaItems(i.media)}))});
    }else if(t==='interactive'&&v==='process'){
      changes.add('Process blocks are shown as numbered steps.');
      out.push({type:'steps',items:items.map(i=>({title:strip(i.title||i.heading||''),body:clean(i.description||i.paragraph||i.text||''),media:mediaItems(i.media)}))});
    }else if(t==='interactive'&&v==='scenario'){
      changes.add('Scenario blocks are shown as expandable panels; branching is not preserved.');
      const p=items.map(i=>({title:strip(i.title||i.heading||'Scene'),body:gather({...i,title:'',heading:'',label:''}),media:[]})).filter(x=>plain(x.title)||plain(x.body));
      if(p.length)out.push({type:'panels',style:'accordion',items:p});else note('interactive / scenario (no readable text found)');
    }else if(t==='interactive'&&v==='button'){
      for(const i of items){const u=safeURL(i.destination);out.push({type:'button',label:i.label||'Open activity',url:u,description:clean(i.description)});if(u)links++}
    }else if(t==='knowledgeCheck'||QTYPES.includes(t)){
      // Knowledge checks wrap questions in items[]; quiz lessons put each question directly in the lesson.
      const list=t==='knowledgeCheck'?items:(b.answers?[b]:items.filter(x=>x&&x.answers));
      for(const i of list){
        const q=quizBlock(i.type?i:Object.assign({type:t},i));
        if(q)out.push(q);
        else{note('Question: '+(i.type||t));const h=clean(i.title)+(i.answers||[]).map(x=>'<p>'+clean(x.title)+'</p>').join('');if(plain(h))out.push({type:'text',html:h})}
      }
      if(!list.length)note('Question: '+t+' (no answers found)');
    }else{
      note(t+' / '+v);
      const h=items.map(i=>gather(i)).join('')||richOf(b);
      if(plain(h))out.push({type:'text',html:h});
    }
    pushMedia(b.media);
    if(!out.length)unsupported.push('Empty rendering: '+t+' / '+v+' | block fields: '+keysOf(b));
    return out;
  }

  ctx='Course cover';
  const model={version:1,title:c.title||'Recovered course',description:clean(c.description),color:/^#[0-9a-f]{6}$/i.test(c.color||'')?c.color:DEFAULT_COLOR,cover:mediaItems(c.coverImage?.media)[0]||null,lessons:[]};
  const lessonInfo=[];
  c.lessons.forEach((l,j)=>{
    ctx='Lesson '+(j+1);
    lessonInfo.push({lesson:j+1,type:l.type||'(none)',items:(l.items||[]).length});
    model.lessons.push({title:l.title||'Lesson '+(j+1),description:clean(l.description),blocks:(l.items||[]).flatMap(convertBlock)});
  });

  const assets=new Map();
  for(const b of used)assets.set(b,await z.file(pathOf.get(b)).async('uint8array'));
  const report={
    converterVersion:'2.1',
    title:c.title,lessons:c.lessons.length,blocks,quizzes:model.lessons.reduce((n,l)=>n+l.blocks.filter(b=>b.type==='quiz').length,0),assets:used.size,externalLinks:links,
    missing:[...missing].map(([n,w])=>n+(w?' ('+w+')':'')),
    unsupported,changes:[...changes],
    structure:{lessons:lessonInfo,blockTypes:tally},
    limitations:['External links not verified. No SCORM tracking. Visual reconstruction, not exact Rise appearance. Review all content and accessibility before publishing. The structure section lists field names and counts only, no course text, so it can be shared for troubleshooting.']
  };
  return {model,assets,report};
}

/* Open a Rise export, an EasyGenerator export, or a course zip saved by this app. */
async function openCourseZip(bytes,Zip){
  const z=await Zip.loadAsync(bytes);
  const own=Object.keys(z.files).find(n=>/(^|\/)course\.json$/i.test(n)&&!z.files[n].dir);
  if(own){
    const dir=own.slice(0,own.lastIndexOf('/')+1);
    const model=JSON.parse(await z.file(own).async('string'));
    if(!model||!Array.isArray(model.lessons))throw Error('course.json is not a course saved by this app.');
    const assets=new Map();
    for(const n of Object.keys(z.files)){
      if(!z.files[n].dir&&n.startsWith(dir+'assets/'))assets.set(basename(n),await z.file(n).async('uint8array'));
    }
    let report=null;
    const rp=z.file(dir+'recovery-report.json');
    if(rp){try{report=JSON.parse(await rp.async('string'))}catch(e){}}
    return {model,assets,report,source:'project'};
  }
  const eg=findEasyGenData(z);
  if(eg)return {...await readEasyGenZip(z,eg),source:'easygenerator'};
  const r=await readRiseZip(z);
  return {...r,source:'rise'};
}

/* Build the zip a student publishes: website + the editable file + media. */
async function buildCourseZip(model,assets,report,Zip){
  const out=new Zip();
  out.file('index.html',renderCourse(model));
  out.file('course.json',JSON.stringify(model,(k,v)=>k[0]==='_'?undefined:v,1));
  out.file('.nojekyll','');
  out.file('README.txt','This folder is a finished course.\n\nTo publish on GitHub Pages: upload the extracted contents (index.html, assets, .nojekyll) to a repository, then turn on Pages in the repository settings.\nTo keep editing: open this zip again in the course editor. course.json is the editable copy of the content.\n');
  if(report)out.file('recovery-report.json',JSON.stringify(report,null,2));
  for(const n of collectAssetNames(model)){
    const data=assets.get(n);
    if(data)out.file('assets/'+n,data,{compression:/\.(vtt|svg)$/i.test(n)?'DEFLATE':'STORE'});
  }
  return out.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
