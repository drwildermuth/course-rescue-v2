/* editor.js
   The course editor: open a Rise or EasyGenerator export (or a course saved here), make edits, preview, download.
   Everything runs in the browser; nothing is uploaded. Needs render.js, rise.js and JSZip. */

const S={model:null,assets:new Map(),report:null,sel:-1,dirty:false,urls:new Map(),source:''};

/* ---------- small helpers ---------- */
function h(tag,props,...kids){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(props||{})){
    if(v==null||v===false)continue;
    if(k==='class')e.className=v;
    else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k==='value')e.value=v;
    else if(k==='checked')e.checked=true;
    else if(k==='disabled')e.disabled=true;
    else e.setAttribute(k,v===true?'':v);
  }
  for(const k of kids.flat()){if(k==null||k===false)continue;e.append(k.nodeType?k:document.createTextNode(String(k)))}
  return e;
}
const $=(s,r=document)=>r.querySelector(s);
function touch(){S.dirty=true;const b=$('#saveState');if(b){b.textContent='Unsaved changes';b.classList.add('dirty')}}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show'),3800)}
function assetURL(name){
  if(!name)return '';
  if(!S.urls.has(name)){const d=S.assets.get(name);if(!d)return '';S.urls.set(name,URL.createObjectURL(new Blob([d],{type:mimeOf(name)})))}
  return S.urls.get(name);
}
async function addAsset(file){
  const data=new Uint8Array(await file.arrayBuffer());
  let name=safeFileName(file.name),n=2;
  const base=name.replace(/(\.[^.]*)?$/,''),ext=(name.match(/\.[^.]*$/)||[''])[0];
  while(S.assets.has(name)){name=base+'-'+n+ext;n++}
  S.assets.set(name,data);
  if(data.length>50*1024*1024)toast('That file is large ('+Math.round(data.length/1048576)+' MB). GitHub rejects single files over 100 MB.');
  return name;
}
function pickFile(accept,cb){
  const i=h('input',{type:'file',accept,style:'display:none'});
  i.addEventListener('change',()=>{const f=i.files[0];i.remove();if(f)cb(f)});
  document.body.append(i);i.click();
}
const titleText=s=>plain(s);
const asHtmlTitle=s=>E(s);

/* ---------- rich text box ---------- */
function rich(value,onChange,opts={}){
  const ed=h('div',{class:'red',contenteditable:'true',role:'textbox','aria-multiline':'true','aria-label':opts.label||'Text','data-placeholder':opts.placeholder||'Type here…'});
  ed.innerHTML=clean(value);
  ed.style.minHeight=(opts.min||70)+'px';
  ed.addEventListener('input',()=>{onChange(clean(ed.innerHTML));touch()});
  ed.addEventListener('paste',e=>{e.preventDefault();const t=(e.clipboardData||window.clipboardData).getData('text/plain');document.execCommand('insertText',false,t)});
  const cmd=(label,title,c,arg)=>h('button',{type:'button',class:'tb',title,'aria-label':title,onmousedown:e=>e.preventDefault(),onclick:()=>{ed.focus();document.execCommand(c,false,arg)}},label);
  const bar=h('div',{class:'rtb',role:'toolbar','aria-label':'Text formatting'},
    cmd('B','Bold','bold'),cmd('I','Italic','italic'),cmd('U','Underline','underline'),
    cmd('• List','Bulleted list','insertUnorderedList'),cmd('1. List','Numbered list','insertOrderedList'),
    h('button',{type:'button',class:'tb',title:'Heading',onmousedown:e=>e.preventDefault(),onclick:()=>{ed.focus();document.execCommand('formatBlock',false,'h2')}},'Heading'),
    h('button',{type:'button',class:'tb',title:'Normal text',onmousedown:e=>e.preventDefault(),onclick:()=>{ed.focus();document.execCommand('formatBlock',false,'p')}},'Normal'),
    h('button',{type:'button',class:'tb',title:'Link',onmousedown:e=>e.preventDefault(),onclick:()=>{
      ed.focus();
      const u=prompt('Web address (starting with https://)','https://');
      if(u&&safeURL(u))document.execCommand('createLink',false,u);
    }},'Link'));
  return h('div',{class:'rich'},bar,ed);
}
function field(label,control,hint){
  if(control&&/^(INPUT|TEXTAREA|SELECT)$/.test(control.tagName)&&!control.getAttribute('aria-label'))control.setAttribute('aria-label',label);
  return h('div',{class:'fld'},h('span',{class:'lbl'},label),control,hint?h('span',{class:'hint'},hint):null);
}
function textIn(value,onInput,opts={}){
  const i=h('input',{type:opts.type||'text',value:value||'',placeholder:opts.placeholder||'','aria-label':opts.label||null});
  i.addEventListener('input',()=>{onInput(i.value);touch()});return i;
}
function areaIn(value,onInput,rows=3,placeholder=''){
  const a=h('textarea',{rows,placeholder});a.value=value||'';
  a.addEventListener('input',()=>{onInput(a.value);touch()});return a;
}
function selectIn(value,options,onChange){
  const s=h('select',{},options.map(([v,l])=>h('option',{value:v},l)));
  s.value=value;s.addEventListener('change',()=>{onChange(s.value);touch()});return s;
}
const mini=(label,title,fn,extra)=>h('button',{type:'button',class:'mini '+(extra||''),title,'aria-label':title,onclick:e=>{e.stopPropagation();fn()}},label);

/* ---------- list-of-items helper (panels, steps, list, options, pairs) ---------- */
function itemList(arr,renderItem,makeNew,addLabel,rerender,{min=0}={}){
  const wrap=h('div',{class:'items'});
  arr.forEach((it,i)=>{
    wrap.append(h('div',{class:'item'},
      h('div',{class:'itemBody'},renderItem(it,i)),
      h('div',{class:'itemTools'},
        mini('▲','Move up',()=>{if(i>0){[arr[i-1],arr[i]]=[arr[i],arr[i-1]];touch();rerender()}}),
        mini('▼','Move down',()=>{if(i<arr.length-1){[arr[i+1],arr[i]]=[arr[i],arr[i+1]];touch();rerender()}}),
        mini('✕','Remove',()=>{if(arr.length>min){arr.splice(i,1);touch();rerender()}else toast('Keep at least '+min+'.')},'danger'))));
  });
  wrap.append(h('button',{type:'button',class:'ghost',onclick:()=>{arr.push(makeNew());touch();rerender()}},'+ '+addLabel));
  return wrap;
}

/* ---------- problems shown on each block ---------- */
function blockProblem(b){
  if(b.type==='quiz'){
    const k=b.kind||'single';
    if(!plain(b.question))return 'Add the question text.';
    if(k==='single'||k==='multiple'){
      const o=b.options||[];
      if(o.length<2)return 'Add at least two answers.';
      if(o.some(x=>!plain(x.text)))return 'Fill in every answer, or remove the empty ones.';
      const c=o.filter(x=>x.correct).length;
      if(k==='single'&&c!==1)return 'Mark exactly one correct answer.';
      if(k==='multiple'&&c<1)return 'Mark at least one correct answer.';
    }
    if(k==='matching'){const p=b.pairs||[];if(p.length<2)return 'Add at least two pairs.';if(p.some(x=>!plain(x.left)||!plain(x.right)))return 'Fill in both sides of every pair.'}
    if(k==='fill'&&!(b.accepted||[]).some(x=>plain(x)))return 'Add at least one accepted answer.';
  }
  if(['image','audio','video'].includes(b.type)){
    if(!b.src)return 'Choose a file.';
    if(b.type==='image'&&!plain(b.alt))return 'Add a short description for screen readers.';
  }
  if(b.type==='embed'&&!embeddable(toEmbed(b.url)))return 'Paste a YouTube, Loom, Vimeo or ScreenPal address. For other sites, use a Link button.';
  if(b.type==='button'&&!safeURL(b.url))return 'Add a web address starting with https://';
  return '';
}

/* ---------- block editors ---------- */
const TYPE_LABEL={text:'Text',image:'Image',audio:'Audio',video:'Video',embed:'Online video',list:'List',panels:'Expandable sections',steps:'Steps',button:'Link button',divider:'Divider',quiz:'Question'};
const KIND_LABEL={single:'Multiple choice',multiple:'Multiple response',matching:'Matching',fill:'Fill in the blank',open:'Open-ended'};

function mediaEditor(b,rerender,kind){
  const accept={image:'image/*',audio:'audio/*',video:'video/*'}[kind];
  const out=[];
  if(b.src){
    if(kind==='image')out.push(h('img',{class:'thumb',src:assetURL(b.src),alt:b.alt||''}));
    if(kind==='audio')out.push(h('audio',{controls:true,src:assetURL(b.src)}));
    if(kind==='video')out.push(h('video',{class:'thumb',controls:true,preload:'metadata',src:assetURL(b.src)}));
  }
  out.push(h('div',{class:'row'},
    h('button',{type:'button',class:'ghost',onclick:()=>pickFile(accept,async f=>{b.src=await addAsset(f);touch();rerender()})},b.src?'Replace file':'Choose a '+kind+' file'),
    b.src?h('span',{class:'hint'},b.src):null));
  if(kind==='image')out.push(field('Description for screen readers',textIn(b.alt,v=>b.alt=v,{placeholder:'What does the picture show?'})));
  if(kind==='audio')out.push(field('Transcript (optional)',rich(b.transcript,v=>b.transcript=v,{min:60,label:'Transcript'})));
  if(kind!=='audio')out.push(field('Caption (optional)',textIn(plain(b.caption),v=>b.caption=E(v))));
  if(kind==='video'&&(b.captions||[]).length)out.push(h('p',{class:'hint'},(b.captions.length)+' caption track(s) kept from the original.'));
  return out;
}

function quizEditor(b,rerender){
  const k=b.kind||'single';
  const out=[field(k==='open'?'Question or prompt':'Question',rich(b.question,v=>b.question=v,{min:60,label:'Question'}))];
  if(k==='single'||k==='multiple'){
    b.options=b.options||[];
    out.push(field('Question type',selectIn(k,[['single','Multiple choice (one correct answer)'],['multiple','Multiple response (several correct answers)']],v=>{b.kind=v;if(v==='single'){let seen=false;b.options.forEach(o=>{if(o.correct&&seen)o.correct=false;if(o.correct)seen=true})}rerender()})));
    out.push(h('div',{class:'lbl'},'Answers (mark the correct one'+(k==='multiple'?'s':'')+')'));
    out.push(itemList(b.options,(o,i)=>{
      const mark=h('input',{type:k==='multiple'?'checkbox':'radio',name:'correct-'+(b._id||(b._id=Math.random().toString(36).slice(2))),checked:o.correct,'aria-label':'This answer is correct'});
      mark.addEventListener('change',()=>{if(k==='single')b.options.forEach(x=>x.correct=false);o.correct=mark.checked;touch()});
      return h('div',{class:'opt'},mark,h('div',{class:'optText'},
        textIn(titleText(o.text),v=>o.text=E(v),{placeholder:'Answer '+(i+1),label:'Answer '+(i+1)}),
        textIn(titleText(o.feedback),v=>o.feedback=E(v),{placeholder:'Feedback for this answer (optional)',label:'Feedback for answer '+(i+1)})));
    },()=>({text:'',correct:false,feedback:''}),'Add an answer',rerender,{min:2}));
  }
  if(k==='matching'){
    b.pairs=b.pairs||[];
    out.push(h('div',{class:'lbl'},'Pairs (the left item must be matched with the right item)'));
    out.push(itemList(b.pairs,(p,i)=>h('div',{class:'pair'},
      textIn(titleText(p.left),v=>p.left=E(v),{placeholder:'Left item',label:'Left item '+(i+1)}),
      h('span',{class:'arrow','aria-hidden':'true'},'↔'),
      textIn(titleText(p.right),v=>p.right=v,{placeholder:'Matching item',label:'Matching item '+(i+1)})),
      ()=>({left:'',right:''}),'Add a pair',rerender,{min:2}));
  }
  if(k==='fill'){
    out.push(field('Accepted answers (one per line)',areaIn((b.accepted||[]).join('\n'),v=>b.accepted=v.split('\n').map(x=>x.trim()).filter(Boolean),3,'empathy'),'Capital letters do not matter.'));
  }
  if(k==='open'){
    out.push(field('Sample answer (optional)',rich(b.modelAnswer,v=>b.modelAnswer=v,{min:60,label:'Sample answer'}),'Shown to the student after they save their answer. Leave empty to show nothing.'));
    out.push(h('p',{class:'hint'},'Students type an answer and can download all their written answers as a text file from the course menu.'));
  }else{
    out.push(h('div',{class:'two'},
      field('Message when correct (optional)',textIn(titleText(b.feedbackCorrect),v=>b.feedbackCorrect=E(v))),
      field('Message when not correct (optional)',textIn(titleText(b.feedbackIncorrect),v=>b.feedbackIncorrect=E(v)))));
  }
  return out;
}

function blockBody(b,rerender){
  switch(b.type){
    case 'text':return [rich(b.html,v=>b.html=v,{min:90,label:'Text',placeholder:'Write your text here…'})];
    case 'image':return mediaEditor(b,rerender,'image');
    case 'audio':return mediaEditor(b,rerender,'audio');
    case 'video':return mediaEditor(b,rerender,'video');
    case 'embed':return [
      field('Video address (YouTube, Loom, Vimeo or ScreenPal)',textIn(b.url,v=>b.url=v.trim(),{placeholder:'https://www.youtube.com/watch?v=…'})),
      field('Caption (optional)',textIn(plain(b.caption),v=>b.caption=E(v)))];
    case 'divider':return [h('p',{class:'hint'},'A horizontal line between sections.')];
    case 'button':return [
      field('Button label',textIn(b.label,v=>b.label=v)),
      field('Web address',textIn(b.url,v=>b.url=v,{placeholder:'https://'})),
      field('Text above the button (optional)',rich(b.description,v=>b.description=v,{min:50,label:'Text above the button'}))];
    case 'list':return [
      field('Style',selectIn(b.style||'bullet',[['bullet','Bulleted'],['numbered','Numbered']],v=>b.style=v)),
      itemList(b.items,(i)=>[rich(i.html,v=>i.html=v,{min:50,label:'List item'}),(i.media||[]).length?h('p',{class:'hint'},(i.media.length)+' picture/media item(s) kept.'):null],()=>({html:'',media:[]}),'Add an item',rerender,{min:1})];
    case 'panels':{
      const fl=b.style==='flashcards';
      return [
        field('Style',selectIn(b.style||'accordion',[['accordion','Expandable sections'],['tabs','Tabs (shown as expandable sections)'],['flashcards','Flashcards (front and back)']],v=>{b.style=v;rerender()})),
        itemList(b.items,(i)=>[
          field(fl?'Front':'Heading',textIn(titleText(i.title),v=>i.title=E(v))),
          field(fl?'Back':'Content',rich(i.body,v=>i.body=v,{min:60,label:fl?'Back':'Content'})),
          (i.media||[]).length?h('p',{class:'hint'},(i.media.length)+' picture/media item(s) kept.'):null],
          ()=>({title:'',body:'',media:[]}),fl?'Add a card':'Add a section',rerender,{min:1})];}
    case 'steps':return [
      itemList(b.items,(i,n)=>[
        field('Step '+(n+1)+' heading',textIn(titleText(i.title),v=>i.title=E(v))),
        field('Step '+(n+1)+' details',rich(i.body,v=>i.body=v,{min:50,label:'Step details'})),
        (i.media||[]).length?h('p',{class:'hint'},(i.media.length)+' picture/media item(s) kept.'):null],
        ()=>({title:'',body:'',media:[]}),'Add a step',rerender,{min:1})];
    case 'quiz':return quizEditor(b,rerender);
  }
  return [h('p',{class:'hint'},'This block type cannot be edited.')];
}

function blockCard(blocks,i,rerender){
  const b=blocks[i];
  const label=b.type==='quiz'?KIND_LABEL[b.kind||'single']+' question':TYPE_LABEL[b.type]||b.type;
  const warn=h('span',{class:'warn',role:'status'},blockProblem(b));
  const card=h('section',{class:'card t-'+(b.type==='quiz'?'quiz':'content'),'aria-label':label+' block'},
    h('header',{class:'cardHead'},
      h('span',{class:'tag'},label),warn,
      h('span',{class:'tools'},
        mini('▲','Move block up',()=>{if(i>0){[blocks[i-1],blocks[i]]=[blocks[i],blocks[i-1]];touch();rerender()}}),
        mini('▼','Move block down',()=>{if(i<blocks.length-1){[blocks[i+1],blocks[i]]=[blocks[i],blocks[i+1]];touch();rerender()}}),
        mini('⧉','Duplicate block',()=>{const c=JSON.parse(JSON.stringify(b));delete c._id;blocks.splice(i+1,0,c);touch();rerender()}),
        mini('Delete','Delete block',()=>{if(confirm('Delete this block?')){blocks.splice(i,1);touch();rerender()}},'danger'))),
    h('div',{class:'cardBody'},blockBody(b,rerender)));
  const upd=()=>{warn.textContent=blockProblem(b)};
  card.addEventListener('input',upd);card.addEventListener('change',upd);
  return card;
}

/* ---------- adding blocks ---------- */
const NEW_BLOCK={
  text:()=>({type:'text',html:''}),
  image:()=>({type:'image',src:'',alt:'',caption:''}),
  audio:()=>({type:'audio',src:'',transcript:''}),
  video:()=>({type:'video',src:'',caption:'',captions:[]}),
  list:()=>({type:'list',style:'bullet',items:[{html:'',media:[]},{html:'',media:[]}]}),
  panels:()=>({type:'panels',style:'accordion',items:[{title:'',body:'',media:[]},{title:'',body:'',media:[]}]}),
  steps:()=>({type:'steps',items:[{title:'',body:'',media:[]},{title:'',body:'',media:[]}]}),
  embed:()=>({type:'embed',url:'',caption:''}),
  button:()=>({type:'button',label:'Open activity',url:'',description:''}),
  divider:()=>({type:'divider'}),
  single:()=>({type:'quiz',kind:'single',question:'',options:[{text:'',correct:false,feedback:''},{text:'',correct:false,feedback:''},{text:'',correct:false,feedback:''}],feedbackCorrect:'',feedbackIncorrect:''}),
  multiple:()=>({type:'quiz',kind:'multiple',question:'',options:[{text:'',correct:false,feedback:''},{text:'',correct:false,feedback:''},{text:'',correct:false,feedback:''}],feedbackCorrect:'',feedbackIncorrect:''}),
  matching:()=>({type:'quiz',kind:'matching',question:'',pairs:[{left:'',right:''},{left:'',right:''}],feedbackCorrect:'',feedbackIncorrect:''}),
  fill:()=>({type:'quiz',kind:'fill',question:'',accepted:[],feedbackCorrect:'',feedbackIncorrect:''}),
  open:()=>({type:'quiz',kind:'open',question:'',modelAnswer:''})
};
const CONTENT_CHIPS=[['text','Text'],['image','Image'],['audio','Audio'],['video','Video'],['embed','Online video'],['list','List'],['panels','Expandable sections'],['steps','Steps'],['button','Link button'],['divider','Divider']];
const QUESTION_CHIPS=[['single','Multiple choice'],['multiple','Multiple response'],['matching','Matching'],['fill','Fill in the blank'],['open','Open-ended']];

function addRow(blocks,at,rerender,first){
  const menu=h('div',{class:'menu',hidden:true},
    h('div',{class:'menuGroup'},h('span',{class:'lbl'},'Content'),CONTENT_CHIPS.map(([k,l])=>h('button',{type:'button',class:'chip',onclick:()=>{blocks.splice(at,0,NEW_BLOCK[k]());touch();rerender()}},l))),
    h('div',{class:'menuGroup'},h('span',{class:'lbl'},'Questions'),QUESTION_CHIPS.map(([k,l])=>h('button',{type:'button',class:'chip q',onclick:()=>{blocks.splice(at,0,NEW_BLOCK[k]());touch();rerender()}},l))));
  const btn=h('button',{type:'button',class:first?'addMain':'addThin','aria-expanded':'false',onclick:()=>{const open=menu.hidden;menu.hidden=!open;btn.setAttribute('aria-expanded',String(open))}},first?'+ Add a block or question':'+');
  if(!first)btn.setAttribute('aria-label','Add a block here');
  return h('div',{class:'addRow'+(first?' big':'')},btn,menu);
}

/* ---------- main panes ---------- */
function renderAll(){
  const main=$('#main'),sc=main.scrollTop;
  renderSidebar();renderMain();
  main.scrollTop=sc;
}

function renderSidebar(){
  const side=$('#side');side.textContent='';
  side.append(h('button',{type:'button',class:'navItem'+(S.sel===-1?' active':''),onclick:()=>{S.sel=-1;renderAll()}},h('span',{class:'navTitle'},'Course overview')));
  side.append(h('div',{class:'navHead'},'Lessons'));
  const L=S.model.lessons;
  L.forEach((l,i)=>{
    side.append(h('div',{class:'navRow'+(S.sel===i?' active':'')},
      h('button',{type:'button',class:'navItem',onclick:()=>{S.sel=i;renderAll()}},h('span',{class:'navNum'},i+1),h('span',{class:'navTitle'},plain(l.title)||'Untitled lesson')),
      h('span',{class:'navTools'},
        mini('▲','Move lesson up',()=>{if(i>0){[L[i-1],L[i]]=[L[i],L[i-1]];if(S.sel===i)S.sel=i-1;else if(S.sel===i-1)S.sel=i;touch();renderAll()}}),
        mini('▼','Move lesson down',()=>{if(i<L.length-1){[L[i+1],L[i]]=[L[i],L[i+1]];if(S.sel===i)S.sel=i+1;else if(S.sel===i+1)S.sel=i;touch();renderAll()}}),
        mini('✕','Delete lesson',()=>{
          if(L.length<2){toast('A course needs at least one lesson.');return}
          if(confirm('Delete the lesson "'+(plain(l.title)||'Untitled')+'" and everything in it?')){L.splice(i,1);S.sel=Math.min(S.sel,L.length-1);touch();renderAll()}
        },'danger'))));
  });
  side.append(h('button',{type:'button',class:'ghost wide',onclick:()=>{L.push({title:'New lesson',description:'',blocks:[]});S.sel=L.length-1;touch();renderAll()}},'+ Add a lesson'));
}

function renderMain(){
  const main=$('#main');main.textContent='';
  const m=S.model;
  if(S.report&&rescued(S.source)&&!renderMain.dismissed){
    const from=S.source==='rise'?'Rise':'EasyGenerator';
    const n=(S.report.unsupported||[]).length+(S.report.missing||[]).length;
    main.append(h('div',{class:'banner'},
      h('span',{},n?`Rescued from ${from}. ${n} item${n>1?'s':''} could not be fully rebuilt, so please check the report.`:`Rescued from ${from}. Everything was rebuilt. Please still read through each lesson.`),
      h('span',{class:'bannerBtns'},
        h('button',{type:'button',class:'ghost',onclick:showReport},'View report'),
        h('button',{type:'button',class:'ghost',onclick:()=>{renderMain.dismissed=true;renderMain()}},'Dismiss'))));
  }
  if(S.sel===-1){
    main.append(h('h2',{class:'pane'},'Course overview'),
      h('div',{class:'panel'},
        field('Course title',textIn(m.title,v=>{m.title=v;$('#courseName').textContent=v||'Untitled course'})),
        field('Introduction (shown on the first page)',rich(m.description,v=>m.description=v,{min:90,label:'Introduction'})),
        h('div',{class:'two'},
          field('Course color',(()=>{const c=h('input',{type:'color',value:/^#[0-9a-f]{6}$/i.test(m.color||'')?m.color:'#17675f','aria-label':'Course color'});c.addEventListener('input',()=>{m.color=c.value;touch()});return c})()),
          h('div',{},h('span',{class:'lbl'},'Cover picture'),
            (()=>{
              const c=m.cover||{type:'image',src:'',alt:''};
              const rr=()=>renderMain();
              return h('div',{},
                c.src?h('img',{class:'thumb',src:assetURL(c.src),alt:c.alt||''}):null,
                h('div',{class:'row'},
                  h('button',{type:'button',class:'ghost',onclick:()=>pickFile('image/*',async f=>{m.cover={type:'image',src:await addAsset(f),alt:c.alt||''};touch();rr()})},c.src?'Replace picture':'Choose a picture'),
                  c.src?h('button',{type:'button',class:'ghost danger',onclick:()=>{m.cover=null;touch();rr()}},'Remove'):null),
                c.src?field('Description for screen readers',textIn(c.alt,v=>m.cover.alt=v)):null);
            })())),
        m.logo?h('div',{},h('span',{class:'lbl'},'Logo'),h('img',{class:'thumb',src:assetURL(m.logo.src),alt:m.logo.alt||'',style:'max-width:240px'}),
          h('div',{class:'row'},h('button',{type:'button',class:'ghost danger',onclick:()=>{m.logo=null;touch();renderMain()}},'Remove logo'))):null));
    return;
  }
  const l=m.lessons[S.sel];
  main.append(h('h2',{class:'pane'},'Lesson '+(S.sel+1)),
    h('div',{class:'panel'},
      field('Lesson title',textIn(l.title,v=>{l.title=v;const t=$('.navRow.active .navTitle');if(t)t.textContent=v||'Untitled lesson'})),
      field('Introduction (optional)',rich(l.description,v=>l.description=v,{min:60,label:'Lesson introduction'}))));
  const rerender=()=>renderAll();
  if(!l.blocks.length)main.append(addRow(l.blocks,0,rerender,true));
  l.blocks.forEach((b,i)=>{
    main.append(blockCard(l.blocks,i,rerender));
    main.append(addRow(l.blocks,i+1,rerender,false));
  });
}

/* ---------- preview, report, download ---------- */
function openModal(title,body,wide){
  const m=$('#modal');m.textContent='';
  m.append(h('div',{class:'modalBox'+(wide?' wide':'')},
    h('div',{class:'modalHead'},h('strong',{},title),h('button',{type:'button',class:'ghost',onclick:closeModal},'Close')),
    h('div',{class:'modalBody'},body)));
  m.hidden=false;
}
function closeModal(){const m=$('#modal');m.hidden=true;m.textContent=''}
function showPreview(){
  const html=renderCourse(S.model,{assetUrl:assetURL});
  const f=h('iframe',{class:'previewFrame',title:'Course preview'});
  f.srcdoc=html;
  openModal('Preview: this is how students will see the course',f,true);
}
function showReport(){
  const r=S.report||{};
  const list=(a)=>a&&a.length?h('ul',{},a.map(x=>h('li',{},String(x).split(' | ')[0]))):h('p',{class:'hint'},'None.');
  openModal('Rescue report',h('div',{class:'report'},
    h('p',{},`${r.lessons||0} lessons, ${r.quizzes||0} questions, ${r.assets||0} media files rebuilt.`),
    h('h3',{},'Needs your attention'),
    h('p',{class:'hint'},'Blocks that could not be rebuilt automatically. Their text is kept where it could be read.'),list(r.unsupported),
    h('h3',{},'Files that could not be found'),list(r.missing),
    h('h3',{},'Changes from the original'),list(r.changes),
    h('h3',{},'External links'),h('p',{},(r.externalLinks!=null?r.externalLinks+' link(s) to outside activities. ':'Outside links and videos ')+'are kept but not checked.')));
}
function allProblems(){
  const out=[];
  S.model.lessons.forEach((l,i)=>l.blocks.forEach((b,j)=>{const p=blockProblem(b);if(p)out.push(`Lesson ${i+1}, block ${j+1}: ${p}`)}));
  return out;
}
const rescued=s=>s==='rise'||s==='easygenerator';
function okWithProblems(){
  const probs=allProblems();
  return !probs.length||confirm(probs.length+' thing(s) still need attention, for example:\n\n'+probs.slice(0,4).join('\n')+'\n\nDownload anyway?');
}
async function saveZip(btn,build,ending,message){
  const label=btn.textContent;btn.disabled=true;btn.textContent='Preparing…';
  try{
    const bytes=await build();
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
    const name=safeFileName(plain(S.model.title)).replace(/\s+/g,'-').replace(/-{2,}/g,'-').replace(/[-.]+$/,'').slice(0,60)||'course';
    const a=h('a',{href:url,download:name+ending+'.zip'});
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
    S.dirty=false;$('#saveState').textContent='Downloaded';$('#saveState').classList.remove('dirty');
    toast(message);
  }catch(e){toast('Could not build the download: '+e.message)}
  finally{btn.disabled=false;btn.textContent=label}
}
function download(){
  if(!okWithProblems())return;
  saveZip($('#dl'),()=>buildCourseZip(S.model,S.assets,S.report,JSZip),'','Downloaded. Unzip it to publish the website, or open the zip here again to keep editing.');
}
function canvasDialog(){
  const quizzes=S.model.lessons.flatMap(l=>l.blocks.filter(b=>b.type==='quiz'));
  const open=quizzes.filter(b=>b.kind==='open').length,graded=quizzes.length-open;
  const radio=(name,value,label,on)=>h('label',{class:'pick'},h('input',{type:'radio',name,value,checked:on}),h('span',{},label));
  const box=h('div',{class:'report'},
    h('h3',{},'What should Canvas grade?'),
    graded?radio('grading','score',`The score on the ${graded} question(s) with a right answer. Students may try again.`,true):null,
    radio('grading','completion','Completion only: finishing every lesson earns full points.',!graded));
  if(open)box.append(
    h('h3',{},`Your ${open} open-ended question(s)`),
    h('p',{class:'hint'},'Canvas does not receive what students type inside the course.'),
    radio('open','pdf','Students type in the course, then download a PDF and upload it to Canvas.',true),
    radio('open','canvas','Show each question and ask students to answer it in Canvas.',false));
  const go=h('button',{type:'button',class:'primary',onclick:()=>{
    if(!okWithProblems())return;
    const val=n=>box.querySelector(`input[name="${n}"]:checked`)?.value;
    const opts={grading:val('grading'),openInCanvas:val('open')==='canvas'};
    saveZip(go,()=>buildScormZip(S.model,S.assets,S.report,JSZip,opts),'-Canvas-SCORM','Downloaded. Upload this zip to Canvas as is. Do not unzip it.').then(closeModal);
  }},'Download SCORM file');
  box.append(h('p',{class:'hint'},'In Canvas, upload the zip through SCORM as a graded assignment, then try it in Student View. Keep the zip: you can open it here again to edit.'),go);
  openModal('Download for Canvas',box);
}

/* ---------- start / open ---------- */
function enterEditor(res){
  S.model=res.model;S.assets=res.assets;S.report=res.report;S.source=res.source;S.sel=-1;S.dirty=false;S.urls.clear();
  renderMain.dismissed=false;
  $('#start').hidden=true;$('#editor').hidden=false;
  $('#courseName').textContent=plain(S.model.title)||'Untitled course';
  $('#saveState').textContent=rescued(res.source)?'Rescued, not yet downloaded':'Opened';$('#saveState').classList.toggle('dirty',rescued(res.source));
  $('#reportBtn').hidden=!S.report;
  if(rescued(res.source))S.dirty=true;
  renderAll();
}
async function openFile(file){
  const st=$('#status');
  if(!file)return;
  st.className='status';st.textContent='Reading '+file.name+'…';
  try{
    const res=await openCourseZip(new Uint8Array(await file.arrayBuffer()),JSZip);
    st.textContent='';enterEditor(res);
  }catch(e){st.className='status err';st.textContent='Could not open this file: '+e.message}
}
function leave(){
  if(S.dirty&&!confirm('You have changes that are not downloaded yet. Close this course anyway?'))return;
  S.dirty=false;$('#editor').hidden=true;$('#start').hidden=false;$('#status').textContent='';$('#file').value='';
}
function init(){
  $('#file').addEventListener('change',e=>openFile(e.target.files[0]));
  const drop=$('#drop');
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over')});
  drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');openFile(e.dataTransfer.files[0])});
  $('#newBtn').addEventListener('click',()=>enterEditor({model:blankCourse(),assets:new Map(),report:null,source:'new'}));
  $('#closeBtn').addEventListener('click',leave);
  $('#previewBtn').addEventListener('click',showPreview);
  $('#reportBtn').addEventListener('click',showReport);
  $('#dl').addEventListener('click',download);
  $('#canvasBtn').addEventListener('click',canvasDialog);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#modal').hidden)closeModal()});
  window.addEventListener('beforeunload',e=>{if(S.dirty){e.preventDefault();e.returnValue=''}});
}
document.addEventListener('DOMContentLoaded',init);
