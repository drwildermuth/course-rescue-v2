/* easygen.js
   Reads an EasyGenerator export (HTML or SCORM zip) and turns it into the app's course model.
   Needs render.js loaded first. Uses the browser's DOMParser. */

const EG_TYPES={singleSelectText:1,multipleSelect:1,openQuestion:1,textMatching:1,statement:1};

function findEasyGenData(z){return Object.keys(z.files).find(n=>/(^|\/)content\/data\.js$/i.test(n)&&!z.files[n].dir)}

async function readEasyGenZip(z,dataName){
  const root=dataName.slice(0,dataName.length-'content/data.js'.length);
  let data;
  try{const raw=await z.file(dataName).async('string');data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1))}
  catch(e){throw Error('This looks like an EasyGenerator export, but its content file could not be read.')}
  if(!data.sections||!data.sections.length)throw Error('No sections found in this EasyGenerator course.');

  const used=new Map(),assets=new Map(),missing=new Set(),changes=new Set(),unsupported=[];
  const txt=v=>v&&typeof v==='object'?(v.en??Object.values(v)[0]??''):(v??'');
  const same=s=>String(s).replace(/[^a-z0-9]/gi,'').toLowerCase();

  function asset(path){
    const p=String(path||'').split(/[?#]/)[0].replace(/^(\.\.?\/)+/,'');
    if(!p||/^https?:/i.test(p))return '';
    const full=root+p;
    if(!z.file(full)){missing.add(p);return ''}
    if(!used.has(full)){
      let s=safeFileName(p.split('/').pop()),n=2;
      while([...used.values()].includes(s))s=(n++)+'-'+s;
      used.set(full,s);
    }
    return used.get(full);
  }
  const embedURL=u=>{u=String(u||'').trim();if(u.startsWith('//'))u='https:'+u;return embeddable(u)?u:''};

  async function localVideo(src){
    const id=(src.match(/[?&]source=([\w-]+)/)||[])[1];if(!id)return null;
    let info={};const j=z.file(root+'media/'+id+'.json');
    if(j){try{info=JSON.parse(await j.async('string'))}catch(e){}}
    const file=asset('media/'+id+'.mp4');if(!file)return null;
    const captions=(info.subtitles||[]).map(x=>{const a=asset('media/'+String(x.url||x.sourceUrl||'').split('/').pop());return a?{src:a,lang:x.language||'en',label:x.label||'Captions'}:null}).filter(Boolean);
    return {type:'video',src:file,poster:info.thumbnail?asset(info.thumbnail):'',caption:'',captions};
  }

  // One content file -> blocks. A question placeholder is replaced by the question itself.
  async function contentBlocks(id,questions){
    const f=z.file(root+'content/en/'+id+'.html');
    if(!f){missing.add('content/en/'+id+'.html');return []}
    const doc=new DOMParser().parseFromString(await f.async('string'),'text/html');
    const el=doc.body.firstElementChild;if(!el)return [];
    const type=el.getAttribute('data-type')||'';
    if(EG_TYPES[type]){
      const key=same(el.getAttribute('data-question-id'));
      const i=questions.findIndex(q=>same(q.id)===key);
      // EasyGenerator sometimes changes the placeholder id, so fall back to the next question of the same type.
      const at=i>=0?i:questions.findIndex(q=>q.type===type);
      return at>=0?[{question:questions.splice(at,1)[0]}]:[];
    }
    if(type==='singleVideo'){
      const src=el.querySelector('iframe,video')?.getAttribute('src')||'';
      const u=embedURL(src);if(u)return [{type:'embed',url:u,caption:''}];
      const v=await localVideo(src);if(v)return [v];
      unsupported.push('A video could not be brought over: '+src);return [];
    }
    if(type==='linkCuration'){
      const out=[],desc=el.querySelector('.custom-description'),a=el.querySelector('a[href]');
      const img=el.querySelector('img');
      const note=el.querySelector('.link-content.parsed'),name=el.querySelector('.link-title');
      if(desc&&plain(desc.innerHTML))out.push({type:'text',html:clean(desc.innerHTML)});
      const pic=img&&asset(img.getAttribute('src'));
      if(pic)out.push({type:'image',src:pic,alt:name?name.textContent.trim():'Link preview picture',caption:''});
      if(a)out.push({type:'button',url:safeURL(a.getAttribute('href')),label:'Visit '+((name&&name.textContent.trim())||'the page'),description:note?'<p>'+E(note.textContent.trim())+'</p>':''});
      return out;
    }
    if(type==='oneImage'){
      const img=el.querySelector('img');const pic=img&&asset(img.getAttribute('src'));
      if(img)changes.add('Cropped pictures are shown whole.');
      return pic?[{type:'image',src:pic,alt:img.getAttribute('alt')||'',caption:''}]:[];
    }
    // Text, with any pictures and videos pulled out into their own blocks.
    const out=[];
    for(const frame of el.querySelectorAll('iframe,video')){
      const src=frame.getAttribute('src')||'';const u=embedURL(src);
      if(u)out.push({type:'embed',url:u,caption:''});
      else{const v=await localVideo(src);if(v)out.push(v);else unsupported.push('Embedded item not brought over: '+src)}
      frame.remove();
    }
    const pics=[];
    for(const img of el.querySelectorAll('img')){
      const p=asset(img.getAttribute('src'));
      if(p)pics.push({type:'image',src:p,alt:img.getAttribute('alt')||'',caption:''});
      img.remove();
    }
    const html=clean(el.innerHTML).trim();
    return [...(plain(html)?[{type:'text',html}]:[]),...pics,...out];
  }

  async function quizBlocks(q){
    let intro='';
    for(const c of q.questionInstructions||[]){
      for(const b of await contentBlocks(c.id,[])){if(b.type==='text')intro+=b.html;else if(b.type)unsupported.push('A picture or video inside a question’s instructions was skipped: '+txt(q.title))}
    }
    const title=txt(q.title).trim();
    const question=(title?'<p><strong>'+E(title)+'</strong></p>':'')+intro;
    const fb=async list=>{let s='';for(const c of list||[])for(const b of await contentBlocks(c.id,[]))if(b.type==='text')s+=b.html;return s};
    const base={type:'quiz',question,feedbackCorrect:await fb(q.questionCorrectFeedbacks),feedbackIncorrect:await fb(q.questionIncorrectFeedbacks)};
    if(q.type==='openQuestion')return [{type:'quiz',kind:'open',question,modelAnswer:''}];
    if(q.type==='textMatching'){
      // Long definition on the left, short term in the drop-down.
      return [{...base,kind:'matching',pairs:(q.answers||[]).map(a=>({left:E(txt(a.value)),right:txt(a.key)}))}];
    }
    if(q.type==='statement'){
      changes.add('“Statement” questions are now True/False questions.');
      return (q.answers||[]).map(a=>({...base,kind:'single',question:question+'<blockquote>'+E(txt(a.text))+'</blockquote>',options:[{text:'True',correct:!!a.isCorrect,feedback:''},{text:'False',correct:!a.isCorrect,feedback:''}]}));
    }
    const options=(q.answers||[]).map(a=>({text:E(txt(a.text)),correct:!!a.isCorrect,feedback:''}));
    const right=options.filter(o=>o.correct).length;
    return [{...base,kind:q.type==='multipleSelect'||right>1?'multiple':'single',options}];
  }

  async function screenBlocks(s){
    const blocks=[],left=[...(s.embeddedQuestions||[])];
    if(EG_TYPES[s.type])return quizBlocks(s);
    for(const c of s.learningContents||[]){
      for(const b of await contentBlocks(c.id,left)){
        if(b.question)blocks.push(...await quizBlocks(b.question));else blocks.push(b);
      }
    }
    for(const q of left)blocks.push(...await quizBlocks(q));
    // A screen that is only a question already shows its title inside the question.
    const onlyQuestion=blocks.length&&blocks.every(b=>b.type==='quiz');
    const title=txt(s.title).trim();
    if(title&&!onlyQuestion)blocks.unshift({type:'text',html:'<h2>'+E(title)+'</h2>'});
    return blocks;
  }

  // Look of the original: logo, cover picture and main color.
  let logo=null,cover=null,color='#a92420';
  const theme=z.file(root+'themeSettings.js');
  if(theme){
    try{
      const raw=await theme.async('string');
      const br=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)).branding||{};
      const picture=(path,alt)=>{const s=path?asset(path):'';return s?{type:'image',src:s,alt}:null};
      if(br.logo&&br.logo.allowToShowLogo!==false)logo=picture(br.logo.url,'Logo');
      cover=picture(br.background?.header?.image?.url,'Cover picture');
      const main=(br.colors||[]).find(c=>c.key==='main-color');
      if(main&&/^#[0-9a-f]{6}$/i.test(main.value))color=main.value;
    }catch(e){unsupported.push('The logo and cover picture could not be read.')}
  }

  let description='';
  for(const c of data.introductions||[])for(const b of await contentBlocks(c.id,[]))if(b.type==='text')description+=b.html;
  const lessons=[];
  for(const sec of data.sections){
    const blocks=[];
    const banner=sec.imageUrl?asset(txt(sec.imageUrl)):'';
    for(const s of sec.questions||[]){
      const b=await screenBlocks(s);
      if(b.length&&blocks.length)blocks.push({type:'divider'});
      blocks.push(...b);
    }
    if(banner)blocks.unshift({type:'image',src:banner,alt:'Section picture: '+txt(sec.title),caption:'',banner:true});
    lessons.push({title:txt(sec.title)||'Lesson '+(lessons.length+1),description:'',blocks});
  }
  const model={version:1,title:txt(data.title)||'Recovered course',description,color,cover,logo,lessons};
  for(const [full,name] of used)assets.set(name,await z.file(full).async('uint8array'));
  const report={
    source:'EasyGenerator',title:model.title,lessons:lessons.length,
    quizzes:lessons.reduce((n,l)=>n+l.blocks.filter(b=>b.type==='quiz').length,0),assets:assets.size,
    missing:[...missing],unsupported,changes:[...changes],
    limitations:['External links and videos not checked. The look differs from EasyGenerator. Review the course before giving it to students.']
  };
  return {model,assets,report};
}
