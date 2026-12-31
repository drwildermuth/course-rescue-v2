/* render.js
   Turns a course model (the content of course.json) into a finished website.
   Used by the Rise reader, the editor preview and the download, so all three always agree. */

const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeURL=s=>/^https?:\/\//i.test(String(s))?String(s):'';
// Keep only a small set of rich-text tags. Attributes are dropped, except safe links.
function clean(s){return String(s??'').replace(/<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').replace(/<[^>]*>/g,t=>{let m=t.match(/^<(\/?)([a-z0-9]+)\b/i);if(!m)return '';let n=m[2].toLowerCase();if(!['p','div','span','strong','b','em','i','u','s','br','ul','ol','li','h1','h2','h3','h4','blockquote','table','tbody','thead','tr','td','th','a','sub','sup','hr'].includes(n))return '';if(n==='a'&&!m[1]){let a=t.match(/\bhref\s*=\s*(["'])(.*?)\1/i);return '<a'+(a&&safeURL(a[2])?' href="'+E(a[2])+'" target="_blank" rel="noopener noreferrer"':'')+'>'}return '<'+m[1]+n+'>';});}
const ENTITIES={quot:'"','#39':"'",lt:'<',gt:'>',amp:'&',nbsp:' '};
// Text without tags, with codes such as &#39; turned back into the characters they stand for.
function plain(s){return String(s??'').replace(/<[^>]*>/g,'').replace(/&(quot|#39|lt|gt|amp|nbsp);/g,(m,c)=>ENTITIES[c]).trim()}

const MIME={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',mp4:'video/mp4',webm:'video/webm',vtt:'text/vtt'};
function mimeOf(name){const m=String(name).toLowerCase().match(/\.([a-z0-9]+)$/);return (m&&MIME[m[1]])||'application/octet-stream'}

// Plain, portable file names for media (no dashes of other kinds, accents or symbols that break on some systems).
function safeFileName(name){
  const s=String(name||'file').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9._ -]+/g,'-').replace(/-{2,}/g,'-').replace(/^[-. ]+/,'');
  return s||'file';
}
const DEFAULT_COLOR='#a92420';
function blankCourse(){return {version:1,title:'Untitled course',description:'<p>Welcome to the course.</p>',color:'#17675f',cover:null,lessons:[{title:'Lesson 1',description:'',blocks:[]}]}}

// Videos that may be shown inside the course.
const embeddable=u=>/^https:\/\/(www\.)?(youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|loom\.com\/embed\/|player\.vimeo\.com\/video\/|(go\.screenpal\.com|screenpal\.com|[a-z0-9-]+\.screencasthost\.com)\/player\/)/i.test(String(u));
// Turns an ordinary YouTube, Loom, Vimeo or ScreenPal address (or ScreenPal embed code) into the version that can be embedded.
function toEmbed(u){
  u=String(u||'').trim();
  // A pasted ScreenPal embed code: keep the address inside its iframe.
  const f=u.match(/<iframe[^>]*\ssrc="([^"]+)"/i);if(f)u=f[1].replace(/&amp;/g,'&');
  // A ScreenPal share link. Captions stay in ScreenPal's player.
  const sp=u.match(/^https:\/\/(go\.screenpal\.com|screenpal\.com|[a-z0-9-]+\.screencasthost\.com)\/watch\/([\w-]+)/i);
  if(sp)return 'https://'+sp[1]+'/player/'+sp[2]+'?ff=1&ahc=1&dcc=1&tl=1&bg=transparent&embed=1&cl=1';
  let m=u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/))([\w-]{11})/i);
  if(m){const t=u.match(/[?&](?:t|start)=(\d+)/);return 'https://www.youtube.com/embed/'+m[1]+(t?'?start='+t[1]:'')}
  m=u.match(/loom\.com\/share\/([\w-]+)/i);if(m)return 'https://www.loom.com/embed/'+m[1];
  m=u.match(/^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/i);if(m)return 'https://player.vimeo.com/video/'+m[1];
  return u;
}

/* ---------- course look (student view) ---------- */
const courseCSS="*{box-sizing:border-box}body{margin:0;font:17px/1.65 system-ui,sans-serif;color:#20272b;background:#f4f5f5}header{background:#20272b;color:white;padding:16px 24px;font-size:14px;font-weight:700;letter-spacing:.08em}aside{position:fixed;top:55px;bottom:0;width:270px;background:white;padding:24px 16px;overflow:auto;border-right:1px solid #ddd}aside a{display:block;padding:12px;color:#30383d;text-decoration:none;border-radius:6px;font-size:15px}aside a.active{background:#f8e8e7;color:#9e221d;font-weight:700}main{margin-left:270px;padding:40px 5vw 70px;max-width:1200px}.page{max-width:850px;margin:auto}h1{font-size:clamp(30px,4vw,48px);line-height:1.15;margin:12px 0 30px}h2{font-size:25px;line-height:1.3;margin:10px 0}h2 p,h2 h2{margin:0}.eyebrow{color:#a12621;font-weight:750;text-transform:uppercase;font-size:13px;letter-spacing:.09em}.block{margin:26px 0;background:white;padding:24px;border-radius:12px;border:1px solid #e1e3e3}.block:has(figure){padding:0;overflow:hidden}figure{margin:0}img,video{max-width:100%;width:100%;display:block;border-radius:8px}figcaption{padding:8px 18px;font-size:14px;color:#565e62}audio{width:100%;margin-top:15px}details{border:1px solid #d6d9d9;border-radius:8px;margin:10px 0;background:white}summary{cursor:pointer;padding:14px;font-weight:700}summary p,summary div{display:inline;margin:0}details>div{padding:0 16px 16px}button,.btn{display:inline-block;border:0;border-radius:7px;background:#a92420;color:white;padding:12px 19px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}button.secondary{background:#e9ebeb;color:#30383d}.choice,.match{display:flex;gap:12px;padding:13px;border:1px solid #dadede;border-radius:7px;margin:10px 0;align-items:center}.choice span{flex:1}.choice p{margin:0}.choice input{width:19px;height:19px;accent-color:#a92420}.match{flex-wrap:wrap;justify-content:space-between}select,input[type=text],textarea{max-width:100%;font:inherit;padding:8px;border:1px solid #b9bfc2;border-radius:6px}textarea{width:100%;display:block;margin:12px 0;min-height:120px;resize:vertical}hr{border:0;border-top:2px solid #d6d9d9;margin:8px 0}.feedback:not(:empty){margin-top:16px;padding:16px;background:#eef2ef;border-radius:7px}.end{display:flex;justify-content:space-between;gap:12px}small{display:block;color:#555}.intro{font-size:20px}progress{width:100%;accent-color:#a92420}footer{font-size:12px;color:#555;margin-top:32px}.answers{margin-top:22px;padding-top:16px;border-top:1px solid #ddd}.answers label{display:block;font-size:14px;margin-bottom:8px}.answers input{width:100%;margin-top:4px}.answers button{width:100%;font-size:14px;padding:10px}.embed{position:relative;padding-top:56.25%}.embed iframe{position:absolute;inset:0;width:100%;height:100%;border:0}.divider{margin:34px 8px}.logo img{width:240px;margin-bottom:18px}.banner img{width:auto;max-height:240px;margin:auto;padding:16px 0}.pdfBox label{display:block;margin-bottom:12px}.pdfBox input{display:block;width:100%;max-width:360px;margin-top:4px}.pdfNote:not(:empty){font-weight:700;margin-top:10px}[hidden]{display:none!important}blockquote{margin:12px 0;padding:10px 16px;border-left:4px solid #a92420;background:#f4f5f5}#home{max-width:760px;margin:4vh auto;background:white;border:1px solid #e1e3e3;border-radius:14px;padding:36px}#home h1{font-family:'Bebas Neue',Impact,system-ui,sans-serif;font-size:clamp(44px,7vw,72px);letter-spacing:.01em;line-height:1.05;margin:10px 0 18px}#home button{display:block;margin:0 0 24px;font-size:20px;padding:15px 34px}button:focus-visible,a:focus-visible,summary:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #006bb3;outline-offset:3px}@media(max-width:720px){aside{position:static;width:auto;border:0}main{margin:0;padding:22px 15px}.block{padding:16px}header{padding:12px}aside a{padding:6px}}";

/* ---------- student-side behavior (embedded into every course page) ---------- */
function learnerRuntime(C){
  const pages=[...document.querySelectorAll('.page')];
  const done=new Set(),answers={},openForms=[];
  let who='';
  const store={
    get(k){try{return localStorage.getItem(C.key+who+k)}catch(e){return null}},
    set(k,v){try{localStorage.setItem(C.key+who+k,v)}catch(e){}}
  };
  // Inside Canvas (SCORM): find the gradebook connection, restore progress, report the score.
  let api=null,finished=false;const right=new Set();
  if(C.scorm){
    let w=window;
    for(let i=0;i<12&&w&&!api;i++){
      try{if(w.API)api=w.API;else if(w.opener&&w.opener.API)api=w.opener.API}catch(e){}
      if(w.parent===w)break;w=w.parent;
    }
  }
  const graded=C.questions.map((q,i)=>q.type==='open'?-1:i).filter(i=>i>=0);
  const byScore=C.scorm&&C.scorm.grading==='score'&&graded.length>0;
  function report(){
    if(!api)return;
    const complete=done.size>=C.count;
    // Keep typed answers in Canvas too, when they fit.
    const state={d:[...done],r:[...right]},full=JSON.stringify({...state,a:answers});
    if(full.length>60000||String(api.LMSSetValue('cmi.suspend_data',full))==='false')api.LMSSetValue('cmi.suspend_data',JSON.stringify(state));
    api.LMSSetValue('cmi.core.score.min','0');api.LMSSetValue('cmi.core.score.max','100');
    const score=byScore?Math.round(100*right.size/graded.length):(complete?100:Math.round(100*done.size/C.count));
    api.LMSSetValue('cmi.core.score.raw',String(score));
    api.LMSSetValue('cmi.core.lesson_status',complete?'completed':'incomplete');
    api.LMSSetValue('cmi.core.exit',complete?'':'suspend');
    api.LMSCommit('');
  }
  function leave(){if(api&&!finished){finished=true;report();api.LMSFinish('')}}
  function scoreLine(){
    const el=document.getElementById('scoreText');
    if(el)el.textContent=byScore?right.size+' of '+graded.length+' questions correct':'';
  }
  function show(n){
    pages.forEach((p,i)=>p.hidden=i!==n);
    document.querySelectorAll('aside a').forEach(a=>a.classList.toggle('active',Number(a.dataset.page)===n));
    try{history.replaceState(null,'',n?'#lesson-'+n:'#home')}catch(e){}
    window.scrollTo(0,0);
  }
  function progress(){
    const p=document.querySelector('progress');
    p.value=done.size;scoreLine();
    document.getElementById('progressText').textContent=done.size+' of '+C.count+' lessons completed';
  }
  window.go=show;
  window.complete=function(n){
    done.add(n);progress();store.set('done',JSON.stringify([...done]));report();
    if(n<C.count)show(n+1);
    else{const f=document.getElementById('finish');f.hidden=false;f.scrollIntoView()}
  };
  document.querySelectorAll('aside a').forEach(a=>a.onclick=e=>{e.preventDefault();show(Number(a.dataset.page))});

  document.querySelectorAll('form.quiz').forEach(f=>{
    const idx=Number(f.dataset.q),q=C.questions[idx],fb=f.querySelector('.feedback');
    if(q.type==='open'){
      openForms.push([idx,f]);
      f.elements.resp.addEventListener('input',()=>{answers[idx]=f.elements.resp.value;store.set('open'+idx,answers[idx]);pdfNote('')});
      f.onsubmit=e=>{
        e.preventDefault();
        const v=f.elements.resp.value.trim();
        if(!v){fb.textContent='Write your answer first.';return}
        answers[idx]=v;store.set('open'+idx,v);report();
        fb.innerHTML='<strong>Answer saved.</strong> Download your PDF at the end of the course.'+(q.model?'<hr><strong>Sample answer</strong><div>'+q.model+'</div>':'');
      };
      return;
    }
    f.onsubmit=e=>{
      e.preventDefault();
      let correct=false,extra='';
      if(q.type==='matching'){
        correct=q.pairs.every((_,i)=>f.elements['m'+i].value===String(i));
      }else if(q.type==='fill'){
        const v=f.elements.fill.value.trim().toLowerCase();
        if(!v){fb.textContent='Type an answer first.';return}
        correct=q.accepted.includes(v);
      }else{
        const sel=[...f.querySelectorAll('input:checked')].map(x=>Number(x.value));
        if(!sel.length){fb.textContent='Select an answer first.';return}
        correct=q.options.every((o,i)=>Boolean(o.correct)===sel.includes(i));
        extra=sel.map(i=>q.options[i].feedback).filter(Boolean).join('<hr>');
      }
      if(correct){right.add(idx);scoreLine();store.set('right',JSON.stringify([...right]));report()}
      fb.innerHTML='<strong>'+(correct?'Correct!':'Not quite. Try again.')+'</strong><div>'+(extra||(correct?q.good:q.bad)||'')+'</div>';
    };
    f.onreset=()=>{fb.textContent=''};
  });

  function pdfNote(t){document.querySelectorAll('.pdfNote').forEach(n=>n.textContent=t)}
  function answerParts(who){
    const parts=[{text:C.title,bold:true,size:18},{text:'My answers to the open-ended questions',size:13},{text:'Name: '+who+'\nDate: '+new Date().toLocaleDateString(),gap:8}];
    let n=0;
    C.questions.forEach((q,i)=>{
      if(q.type!=='open')return;
      parts.push({text:'Question '+(++n),bold:true,size:13,gap:18},{text:q.prompt,bold:true,gap:2},{text:(answers[i]||'').trim()||'(no answer)',gap:8});
    });
    return parts;
  }
  const names=[...document.querySelectorAll('input.who')];
  names.forEach(x=>x.addEventListener('input',()=>{names.forEach(y=>{if(y!==x)y.value=x.value});pdfNote('')}));
  document.querySelectorAll('button.dlAnswers').forEach(btn=>btn.onclick=()=>{
    const who=(names[0]?names[0].value:'').trim();
    if(!who){pdfNote('Type your name first.');return}
    const blank=C.questions.filter((q,i)=>q.type==='open'&&!(answers[i]||'').trim()).length;
    const url=URL.createObjectURL(new Blob([makePDF(answerParts(who))],{type:'application/pdf'}));
    const a=document.createElement('a');
    a.href=url;a.download=(who+' - '+C.title+' answers').replace(/[^\p{L}\p{N} _-]+/gu,'').replace(/\s+/g,' ')+'.pdf';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    pdfNote((blank?'Note: '+blank+' question(s) are still blank. ':'')+'Your PDF is in your Downloads folder. Now upload it to Canvas.');
  });
  document.querySelectorAll('button.copyAnswers').forEach(btn=>btn.onclick=()=>{
    const text=answerParts((names[0]?names[0].value:'').trim()).map(p=>p.text).join('\n\n');
    const ok=()=>pdfNote('Copied. You can paste your answers into Canvas.');
    const old=()=>{const t=document.createElement('textarea');t.value=text;document.body.appendChild(t);t.select();const done=document.execCommand('copy');t.remove();done?ok():pdfNote('Copying did not work here.')};
    navigator.clipboard?navigator.clipboard.writeText(text).then(ok,old):old();
  });

  let saved=null;
  if(api){
    api.LMSInitialize('');
    who=String(api.LMSGetValue('cmi.core.student_id')||'')+':';
    const full=String(api.LMSGetValue('cmi.core.student_name')||'').split(',').map(x=>x.trim()).reverse().join(' ').trim();
    document.querySelectorAll('input.who').forEach(x=>x.value=full);
    try{saved=JSON.parse(api.LMSGetValue('cmi.suspend_data')||'null')}catch(e){}
    window.addEventListener('pagehide',leave);window.addEventListener('beforeunload',leave);
  }else{
    try{saved={d:JSON.parse(store.get('done')||'[]'),r:JSON.parse(store.get('right')||'[]')}}catch(e){}
  }
  openForms.forEach(([i,f])=>{const v=store.get('open'+i)||saved?.a?.[i]||'';f.elements.resp.value=v;if(v)answers[i]=v});
  if(saved){(saved.d||[]).forEach(n=>done.add(n));(saved.r||[]).forEach(n=>right.add(n))}
  if(C.scorm&&!api)document.getElementById('noLms').hidden=false;
  if(api&&api.LMSGetValue('cmi.core.lesson_status')==='not attempted'){api.LMSSetValue('cmi.core.lesson_status','incomplete');api.LMSCommit('')}
  progress();
  const m=location.hash.match(/^#lesson-(\d+)$/);
  show(m&&Number(m[1])<=C.count?Number(m[1]):0);
}

/* ---------- answers as a PDF (copied into each course page, so it must stand alone) ---------- */
function makePDF(parts){
  const W=612,H=792,M=56,room=W-2*M,ctx=document.createElement('canvas').getContext('2d');
  const win={'\u20ac':128,'\u201a':130,'\u201e':132,'\u2026':133,'\u2018':145,'\u2019':146,'\u201c':147,'\u201d':148,'\u2022':149,'\u2013':150,'\u2014':151,'\u2122':153};
  const enc=s=>Array.from(String(s).normalize('NFC'),c=>{const n=c.charCodeAt(0);if(win[c])return String.fromCharCode(win[c]);if(c==='\t')return ' ';return (n>=32&&n<127)||(n>=160&&n<256)?c:'?'}).join('').replace(/[\\()]/g,'\\$&');
  const pages=[];let out='',y=H-M;
  parts.forEach(p=>{
    const size=p.size||11,lead=size*1.45;
    ctx.font=(p.bold?'bold ':'')+size+'px Helvetica, Arial, sans-serif';
    const wide=s=>ctx.measureText(s).width*1.02;
    y-=p.gap||0;
    String(p.text).split(/\r?\n/).forEach(par=>{
      const lines=[];let line='';
      par.split(/\s+/).forEach(word=>{
        const t=line?line+' '+word:word;
        if(wide(t)<=room){line=t;return}
        if(line)lines.push(line);
        while(wide(word)>room){let n=word.length-1;while(n>1&&wide(word.slice(0,n))>room)n--;lines.push(word.slice(0,n));word=word.slice(n)}
        line=word;
      });
      lines.push(line);
      lines.forEach(l=>{
        if(y-lead<M){pages.push(out);out='';y=H-M}
        y-=lead;
        if(l)out+='BT /'+(p.bold?'F2':'F1')+' '+size+' Tf '+M+' '+y.toFixed(1)+' Td ('+enc(l)+') Tj ET\n';
      });
    });
  });
  pages.push(out);
  const obj=['<< /Type /Catalog /Pages 2 0 R >>','',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids=[];
  pages.forEach(c=>{
    const n=obj.length+1;kids.push(n+' 0 R');
    obj.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(n+1)+' 0 R >>');
    obj.push('<< /Length '+c.length+' >>\nstream\n'+c+'endstream');
  });
  obj[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+kids.length+' >>';
  let pdf='%PDF-1.4\n';const at=[];
  obj.forEach((o,i)=>{at.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});
  const x=pdf.length;
  pdf+='xref\n0 '+(obj.length+1)+'\n0000000000 65535 f \n'+at.map(a=>String(a).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(obj.length+1)+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF';
  return Uint8Array.from(pdf,c=>c.charCodeAt(0)&255);
}
// Question text for the PDF, keeping paragraphs and list items on their own lines.
const lineText=s=>plain(String(s??'').replace(/<li\b[^>]*>/gi,'\n\u2022 ').replace(/<\/(p|div|h\d|ol|ul|blockquote)>|<br\s*\/?>/gi,'\n')).replace(/\n\s*\n+/g,'\n');

/* ---------- model -> HTML ---------- */
function renderMediaItem(m,url){
  if(!m||!m.src)return '';
  const u=E(url(m.src));
  if(m.type==='image')return `<img src="${u}" alt="${E(m.alt||'')}" loading="lazy">`;
  if(m.type==='audio')return `<audio controls preload="none" src="${u}"></audio>`+(plain(m.transcript)?'<details><summary>Audio transcript</summary>'+clean(m.transcript)+'</details>':'');
  if(m.type==='video'){
    const tr=(m.captions||[]).map(x=>x&&x.src?`<track kind="captions" srclang="${E(x.lang||'en')}" label="${E(x.label||'Captions')}" src="${E(url(x.src))}">`:'').join('');
    return `<video controls preload="metadata" src="${u}" ${m.poster?`poster="${E(url(m.poster))}"`:''}>${tr}</video>`;
  }
  return '';
}

function renderQuiz(b,ctx){
  const q=ctx.qs.length,kind=b.kind||'single',opts=b.options||[];
  const buttons='<button type="submit">Check answer</button> <button type="reset" class="secondary">Try again</button><div class="feedback" role="status" aria-live="polite"></div>';
  if(kind==='open'){
    ctx.hasOpen=true;
    ctx.qs.push({type:'open',prompt:lineText(b.question),model:plainish(b.modelAnswer)?clean(b.modelAnswer):''});
    return `<form class="quiz" data-q="${q}"><div class="eyebrow">Reflection question</div>${clean(b.question)}<textarea name="resp" aria-label="Your answer" placeholder="Type your answer here"></textarea><button type="submit">Save my answer</button> <small>Saved as you type. Download your PDF at the end of the course.</small><div class="feedback" role="status" aria-live="polite"></div></form>`;
  }
  if(kind==='fill'){
    ctx.qs.push({type:'fill',accepted:(b.accepted||[]).map(x=>plain(x).toLowerCase()).filter(Boolean),good:clean(b.feedbackCorrect),bad:clean(b.feedbackIncorrect)});
    return `<form class="quiz" data-q="${q}"><div class="eyebrow">Knowledge check</div>${clean(b.question)}<label class="match"><span>Your answer</span><input type="text" name="fill" autocomplete="off"></label>${buttons}</form>`;
  }
  if(kind==='matching'){
    const pairs=b.pairs||[];
    ctx.qs.push({type:'matching',pairs:pairs.map(()=>0),good:clean(b.feedbackCorrect),bad:clean(b.feedbackIncorrect)});
    const choices=pairs.map((p,k)=>`<option value="${k}">${E(plain(p.right))}</option>`).reverse().join('');
    return `<form class="quiz" data-q="${q}"><div class="eyebrow">Knowledge check</div>${clean(b.question)}${pairs.map((p,j)=>`<label class="match">${clean(p.left)}<select required name="m${j}"><option value="">Choose a match</option>${choices}</select></label>`).join('')}${buttons}</form>`;
  }
  ctx.qs.push({type:kind,options:opts.map(o=>({correct:!!o.correct,feedback:clean(o.feedback)})),good:clean(b.feedbackCorrect),bad:clean(b.feedbackIncorrect)});
  return `<form class="quiz" data-q="${q}"><div class="eyebrow">Knowledge check</div>${clean(b.question)}${opts.map((o,j)=>`<label class="choice"><input type="${kind==='multiple'?'checkbox':'radio'}" name="a" value="${j}"><span>${clean(o.text)}</span></label>`).join('')}${buttons}</form>`;
}
function plainish(s){return plain(s)}

function renderBlock(b,ctx){
  const url=ctx.url;let r='';
  switch(b.type){
    case 'text':r=clean(b.html);break;
    case 'image':case 'video':{
      const m=renderMediaItem(b,url);if(!m)return '';
      r='<figure'+(b.banner?' class="banner"':'')+'>'+m+(plain(b.caption)?'<figcaption>'+clean(b.caption)+'</figcaption>':'')+'</figure>';break}
    case 'embed':{
      const u=toEmbed(b.url);if(!embeddable(u))return '';
      r='<figure><div class="embed"><iframe src="'+E(u)+'" title="'+E(plain(b.caption)||'Video')+'" allow="fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div><figcaption>'+(plain(b.caption)?clean(b.caption)+' · ':'')+'<a href="'+E(u)+'" target="_blank" rel="noopener noreferrer">Open video in a new tab</a></figcaption></figure>';break}
    case 'audio':r=renderMediaItem(b,url);if(!r)return '';break;
    case 'list':{const tag=b.style==='numbered'?'ol':'ul';r='<'+tag+'>'+(b.items||[]).map(i=>'<li>'+clean(i.html)+(i.media||[]).map(m=>renderMediaItem(m,url)).join('')+'</li>').join('')+'</'+tag+'>';break}
    case 'panels':r=(b.items||[]).map(i=>'<details><summary>'+clean(i.title||'Reveal')+'</summary><div>'+(i.media||[]).map(m=>renderMediaItem(m,url)).join('')+clean(i.body)+'</div></details>').join('');break;
    case 'steps':r='<ol>'+(b.items||[]).map(i=>'<li>'+(plain(i.title)?'<strong>'+clean(i.title)+'</strong>':'')+clean(i.body)+(i.media||[]).map(m=>renderMediaItem(m,url)).join('')+'</li>').join('')+'</ol>';break;
    case 'button':{const u=safeURL(b.url);r=clean(b.description)+(u?`<a class="btn" target="_blank" rel="noopener noreferrer" href="${E(u)}">${E(b.label||'Open activity')}</a>`:'<p>(Add a web address starting with https:// for this button.)</p>');break}
    case 'divider':return '<div class="divider"><hr></div>';
    case 'quiz':r=renderQuiz(b,ctx);break;
    default:return '';
  }
  return '<div class="block">'+r+'</div>';
}

function renderCourse(model,opts={}){
  const url=opts.assetUrl||(n=>'assets/'+encodeURIComponent(n));
  const ctx={url,qs:[],hasOpen:false};
  const lessons=model.lessons||[],count=lessons.length;
  const title=E(plain(model.title)||'Course');
  let nav='',body='<section class="page" id="home">'+(model.logo?'<div class="logo">'+renderMediaItem(model.logo,url)+'</div>':'')+'<h1>'+title+'</h1>'+(count?'<button onclick="go(1)">Start course →</button>':'')+(model.cover?renderMediaItem(model.cover,url):'')+'<div class="intro">'+clean(model.description)+'</div></section>';
  lessons.forEach((l,j)=>{
    nav+=`<a href="#lesson-${j+1}" data-page="${j+1}">${j+1}. ${E(plain(l.title))}</a>`;
    body+=`<section class="page" id="lesson-${j+1}" hidden><div class="eyebrow">Lesson ${j+1} of ${count}</div><h1>${E(plain(l.title))}</h1>${clean(l.description)}${(l.blocks||[]).map(b=>renderBlock(b,ctx)).join('')}<div class="end"><button class="secondary" onclick="go(${j})">← Back</button><button onclick="complete(${j+1})">${j+1===count?'Complete course':'Complete & continue →'}</button></div></section>`;
  });
  const pick='<label>Your name<input type="text" class="who" autocomplete="name"></label><button type="button" class="dlAnswers">Download my answers (PDF)</button>';
  body+='<div id="finish" hidden class="block"><h2>Course complete</h2>'+(ctx.hasOpen?'<p><strong>One last step:</strong> download your answers as a PDF and upload that file to Canvas.</p><div class="pdfBox">'+pick+' <button type="button" class="secondary copyAnswers">Copy my answers instead</button></div><p class="pdfNote" role="status"></p>':'<p>Review any lesson using the menu.</p>')+'</div>';
  const answers=ctx.hasOpen?'<div class="answers">'+pick+'<p class="pdfNote" role="status"></p></div>':'';
  const color=/^#[0-9a-f]{6}$/i.test(model.color||'')?model.color:DEFAULT_COLOR;
  const css=courseCSS.replaceAll(DEFAULT_COLOR,color);
  const C={scorm:opts.scorm||null,questions:ctx.qs,count,key:'course:'+plain(model.title)+':',title:plain(model.title),hasOpen:ctx.hasOpen};
  const data=JSON.stringify(C).replace(/</g,'\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap"><style>${css}</style></head><body><header>${title}</header><aside aria-label="Course navigation"><a href="#home" data-page="0">Course overview</a>${nav}<progress max="${count}" value="0" aria-label="Lesson completion"></progress><small id="progressText">0 of ${count} lessons completed</small><small id="scoreText"></small>${opts.scorm?'<small id="noLms" hidden>Not connected to Canvas, so no score is being recorded.</small>':''}${answers}</aside><main>${body}${opts.scorm?'':'<footer>Independent reconstruction. External activities require their original services.</footer>'}</main><script>const makePDF=${makePDF.toString()};(${learnerRuntime.toString()})(${data});</script></body></html>`;
}

/* every file name the model points to (used to decide which assets to ship) */
function collectAssetNames(model){
  const s=new Set();
  const add=m=>{if(!m)return;if(m.src)s.add(m.src);if(m.poster)s.add(m.poster);(m.captions||[]).forEach(c=>c&&c.src&&s.add(c.src))};
  add(model.cover);add(model.logo);
  (model.lessons||[]).forEach(l=>(l.blocks||[]).forEach(b=>{
    add(b);(b.items||[]).forEach(i=>(i.media||[]).forEach(add));
  }));
  return s;
}
