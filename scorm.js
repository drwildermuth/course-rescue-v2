/* scorm.js
   Builds a SCORM 1.2 package for Canvas. The same zip can be opened again in the editor.
   Needs render.js, rise.js and JSZip loaded first. */

async function buildScormZip(model,assets,report,Zip,{grading='score',openInCanvas=false}={}){
  const out=new Zip();
  const title=plain(model.title)||'Course';
  // Students see a note in place of the typing box; the editable copy keeps the questions.
  const shown=!openInCanvas?model:{...model,lessons:model.lessons.map(l=>({...l,blocks:l.blocks.map(b=>b.type==='quiz'&&b.kind==='open'?{type:'text',html:'<blockquote>'+clean(b.question)+'<p><em>Type your answer to this question in Canvas.</em></p></blockquote>'}:b)}))};
  out.file('index.html',renderCourse(shown,{scorm:{grading}}));
  out.file('course.json',JSON.stringify(model,(k,v)=>k[0]==='_'?undefined:v,1));
  const files=['index.html'];
  for(const n of collectAssetNames(model)){
    const data=assets.get(n);
    if(data){out.file('assets/'+n,data,{compression:'STORE'});files.push('assets/'+encodeURIComponent(n))}
  }
  const id='course-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  out.file('imsmanifest.xml',`<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${E(id)}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
<metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
<organizations default="org"><organization identifier="org"><title>${E(title)}</title><item identifier="item1" identifierref="res1"><title>${E(title)}</title></item></organization></organizations>
<resources><resource identifier="res1" type="webcontent" adlcp:scormtype="sco" href="index.html">${files.map(f=>'<file href="'+E(f)+'"/>').join('')}</resource></resources>
</manifest>`);
  return out.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
