"use strict";
const BACKEND_URL = 'http://127.0.0.1:5000';
const SS=sessionStorage;
const LOG=function(tag,msg){try{console.log("["+tag+"]",msg)}catch(e){}};

const STORAGE_KEYS = {messages:'aichat_messages',settings:'aichat_settings'};
const DEFAULTS = {apiEndpoint:'https://api.openai.com/v1/chat/completions',apiKey:'',model:'gpt-3.5-turbo'};
let messages=[],pendingFiles=[],isStreaming=false,settings={};

function byId(id){return document.getElementById(id)}
const chatArea=byId('chatArea'),msgInput=byId('msgInput'),sendBtn=byId('sendBtn'),attachBtn=byId('attachBtn'),fileInput=byId('fileInput'),settingsBtn=byId('settingsBtn'),clearBtn=byId('clearBtn'),settingsOverlay=byId('settingsOverlay'),epInput=byId('apiEndpoint'),akInput=byId('apiKey'),mdInput=byId('modelSelect'),canBtn=byId('cancelSettings'),savBtn=byId('saveSettings'),pendingBar=byId('pendingFilesBar'),resetBtn=byId('resetBtn');

function loadState(){
 try{
  let m=SS.getItem(STORAGE_KEYS.messages);if(m)messages=JSON.parse(m);
  let s=localStorage.getItem(STORAGE_KEYS.settings);if(s)settings=JSON.parse(s);
 }catch(e){console.error(e)}
 for(let k in DEFAULTS){if(settings[k]===undefined)settings[k]=DEFAULTS[k]}
}
function saveMessages(){
 if(messages.length>100)messages=messages.slice(-100);
 SS.setItem(STORAGE_KEYS.messages,JSON.stringify(messages))
}
function saveSettings(){localStorage.setItem(STORAGE_KEYS.settings,JSON.stringify(settings))}
function esc(t){let d=document.createElement('div');d.textContent=t;return d.innerHTML}

function renderMessages(){
 chatArea.innerHTML='';
 for(let i=0;i<messages.length;i++){renderBubble(messages[i],false)}
 scrollToBottom();
}
function renderBubble(msg,animate){
 let div=document.createElement('div');
 div.className='msg '+msg.role;
 if(!animate)div.style.animation='none';
 let label=(msg.role==='user')?'U':'AI';
 div.innerHTML='<div class="avatar">'+label+'</div><div class="bubble">'+esc(msg.content)+'</div>';
 chatArea.appendChild(div);
 scrollToBottom();
 return div;
}
function scrollToBottom(){chatArea.scrollTop=chatArea.scrollHeight}
function showThinking(){
 let el=document.createElement('div');el.className='thinking';el.id='thinkingIndicator';
 el.innerHTML='<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
 chatArea.appendChild(el);scrollToBottom();
}
function removeThinking(){let el=document.getElementById('thinkingIndicator');if(el)el.remove()}
function setLoading(v){isStreaming=v;sendBtn.disabled=v;msgInput.disabled=v}

function handleFiles(files){
 if(isStreaming)return;
 for(let i=0;i<files.length;i++){
  if(pendingFiles.length>=10)break;
  let idx=pendingFiles.length;
  pendingFiles.push({name:files[i].name,size:files[i].size,type:files[i].type,text:null});
  let reader=new FileReader();
  reader.onload=function(index,fr){
   return function(){pendingFiles[index].text=fr.result;updatePendingUI()};
  }(idx,reader);
  reader.readAsText(files[i]);
 }
 updatePendingUI();
}
function removePending(idx){pendingFiles.splice(idx,1);updatePendingUI()}
function updatePendingUI(){
 if(pendingFiles.length===0){pendingBar.style.display='none';pendingBar.innerHTML='';return}
 pendingBar.style.display='flex';
 let h='';
 for(let i=0;i<pendingFiles.length;i++){
  let f=pendingFiles[i];
  h+='<div class="file-card"><div class="fi-info"><div class="fi-name">'+esc(f.name)+'</div><div class="fi-size">'+(f.size<1024?f.size+' B':(f.size<1048576?(f.size/1024).toFixed(1)+' KB':(f.size/1048576).toFixed(1)+' MB'))+'</div></div><button class="fi-remove" data-idx="'+i+'">X</button></div>';
 }
 pendingBar.innerHTML=h;
 let btns=pendingBar.querySelectorAll('.fi-remove');
 for(let j=0;j<btns.length;j++){
  btns[j].onclick=function(){removePending(parseInt(this.getAttribute('data-idx')))};
 }
}

function sendMessage(content){
 if(!content.trim()||isStreaming)return;
 let userMsg={role:'user',content:content.trim()};
 if(pendingFiles.length>0){
  userMsg.type='file';userMsg.files=[];
  for(let i=0;i<pendingFiles.length;i++){userMsg.files.push({name:pendingFiles[i].name,size:pendingFiles[i].size,text:pendingFiles[i].text})}
  messages.push(userMsg);renderBubble(userMsg,true);
  pendingFiles=[];updatePendingUI();
 }else{
  messages.push(userMsg);renderBubble(userMsg,true);
 }
 saveMessages();msgInput.value='';msgInput.style.height='auto';
 setLoading(true);showThinking();

 let apiHistory=[];
 for(let mi=Math.max(0,messages.length-50);mi<messages.length;mi++){
  let m=messages[mi];
  if(m.type==='file'){
   let parts=[];
   for(let pj=0;pj<m.files.length;pj++){let f=m.files[pj];if(f.text)parts.push('=== '+f.name+' ===\n'+f.text)}
   apiHistory.push({role:m.role,content:parts.join('\n\n')+(m.content?'\n\n'+m.content:'')});
  }else{apiHistory.push({role:m.role,content:m.content})}
 }

  let xhr=new XMLHttpRequest();
  LOG("chat","-> POST /api/chat mode=chat");
  xhr.open('POST',BACKEND_URL+'/api/chat',true);
  xhr.setRequestHeader('Content-Type','application/json');
  xhr.responseType='text';
  let currentContent='';
  let lastProcessedLen=0;

  xhr.onprogress=function(){
   if(!xhr.responseText)return;
   let newData=xhr.responseText.slice(lastProcessedLen);
  lastProcessedLen=xhr.responseText.length;
  let lines=newData.split('\n');
  for(let li=0;li<lines.length;li++){
   let t=lines[li].trim();
   if(!t||t.indexOf('data: ')!==0)continue;
   let payload=t.slice(6).trim();
   if(payload==='[DONE]')continue;
    try{
     let j=JSON.parse(payload);
     let d=j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content||'';
     if(!d)continue;
     currentContent+=d;
     let lastMsg=messages[messages.length-1];
     if(lastMsg.role!=='assistant'){
      messages.push({role:'assistant',content:currentContent});
      renderBubble({role:'assistant',content:currentContent},false);
     }else{
      lastMsg.content=currentContent;
      let bubbles=chatArea.querySelectorAll('.msg.assistant');
      if(bubbles.length>0){
       bubbles[bubbles.length-1].querySelector('.bubble').textContent=currentContent;
      }
     }
     scrollToBottom();
   }catch(e){console.error(e)}
  }
 };

 xhr.onload=function(){
  removeThinking();
  LOG("chat","<- status="+xhr.status);
  if(xhr.status>=400){messages.push({role:'assistant',content:'请求失败('+xhr.status+')'});renderBubble({role:'assistant',content:'请求失败('+xhr.status+')'},true);}
  setLoading(false);saveMessages();
 };

 xhr.onerror=function(){
  LOG("chat","!! network error");
  removeThinking();
  messages.push({role:'assistant',content:'Network error'});
  renderBubble({role:'assistant',content:'Network error'},true);
  saveMessages();setLoading(false);
 };

 xhr.send(JSON.stringify({
  message:content.trim(),
  api_config:{endpoint:settings.apiEndpoint,key:settings.apiKey,model:settings.model},
  history:apiHistory,
  mode:'chat'
 }));
}


function openSettings(){epInput.value=settings.apiEndpoint||'';akInput.value=settings.apiKey||'';mdInput.value=settings.model||'';settingsOverlay.classList.add('active')}
function closeSettings(){settingsOverlay.classList.remove('active')}
function applySettings(){settings.apiEndpoint=epInput.value.trim()||DEFAULTS.apiEndpoint;settings.apiKey=akInput.value.trim();settings.model=mdInput.value.trim()||DEFAULTS.model;saveSettings();closeSettings()}

msgInput.addEventListener('input',function(){msgInput.style.height='auto';msgInput.style.height=Math.min(msgInput.scrollHeight,120)+'px'});
msgInput.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage(msgInput.value)}});
sendBtn.onclick=function(){sendMessage(msgInput.value)};
attachBtn.onclick=function(){fileInput.click()};
fileInput.onchange=function(){if(fileInput.files.length){handleFiles(fileInput.files);fileInput.value=''}};
settingsBtn.onclick=openSettings;
canBtn.onclick=closeSettings;
if(resetBtn)resetBtn.onclick=resetAllData;
savBtn.onclick=applySettings;
settingsOverlay.onclick=function(e){if(e.target===settingsOverlay)closeSettings()};
clearBtn.onclick=function(){if(messages.length===0)return;if(confirm('确认清空？')){messages=[];pendingFiles=[];updatePendingUI();saveMessages();renderMessages()}};

const sidebar=byId('sidebar'),collapseBtn2=byId('collapseSidebar'),expandBtn2=byId('expandSidebar'),panelArea=byId('panelArea');
let sidebarCol=(localStorage.getItem('aichat_sidebar')==='true');
function applySB(){if(!sidebar)return;if(sidebarCol)sidebar.classList.add('collapsed');else sidebar.classList.remove('collapsed')}
function toggleSB(){sidebarCol=!sidebarCol;localStorage.setItem('aichat_sidebar',sidebarCol);applySB()}
if(collapseBtn2)collapseBtn2.onclick=toggleSB;
if(expandBtn2)expandBtn2.onclick=toggleSB;
applySB();

let md2={map:[],character:[],items:[],events:[],records:[]};
const STORAGE_MOD='aichat_modules';
function loadMD(){try{let d=SS.getItem(STORAGE_MOD);if(d){let p=JSON.parse(d);for(let k in p){if(md2[k]&&Array.isArray(p[k]))md2[k]=p[k]}}}catch(e){console.error(e)}}
function saveMD(){SS.setItem(STORAGE_MOD,JSON.stringify(md2))}
loadMD();

const panelI={map:'🗺',character:'👤',items:'📦',events:'⭐',records:'📄'};
const panelN={map:'地点',character:'角色',items:'物品',events:'事件',records:'记录'};

function showPanel(p){
 if(!p||!panelArea)return;
 let btns=document.querySelectorAll('.sidebar-btn[data-panel]');
 for(let bi=0;bi<btns.length;bi++)btns[bi].classList.remove('active');
 let btn=document.querySelector('.sidebar-btn[data-panel="'+p+'"]');
 if(btn)btn.classList.add('active');
 if(p==='play'){showPlayPanel();return}
 let icon=panelI[p]||'',name=panelN[p]||p,entries=md2[p]||[];
 if(entries.length===0){panelArea.innerHTML='<div class="panel-placeholder"><div style="font-size:48px;line-height:1;margin-bottom:4px">'+icon+'</div><div class="pp-title">'+esc(name)+'</div><div class="pp-desc">暂无内容</div></div>';return}
 let total=entries.length,unlocked=0;
 for(let ei=0;ei<total;ei++){if(!entries[ei].locked)unlocked++}
 let h='<div class="module-list-header"><h2 style="font-size:16px;font-weight:600">'+icon+' '+esc(name)+'</h2><span style="font-size:12px;color:var(--text-secondary)">共'+total+'条，已解锁'+unlocked+'条</span></div><div class="module-list">';
 for(let i=0;i<total;i++){
  let e=entries[i];
  if(e.locked){h+='<div class="module-entry locked" data-panel="'+p+'" data-idx="'+i+'"><div class="me-locked"><span class="lock-icon">🔒</span> ???</div></div>'}
  else{h+='<div class="module-entry"><div class="me-title">'+esc(e.name||'')+'</div><div class="me-desc">'+esc(e.description||'')+'</div></div>'}
 }
 h+='</div>';panelArea.innerHTML=h;
 let le=panelArea.querySelectorAll('.module-entry.locked');
 for(let li=0;li<le.length;li++){
  (function(el){el.onclick=function(){let p2=this.getAttribute('data-panel');let idx=parseInt(this.getAttribute('data-idx'));if(md2[p2]&&md2[p2][idx]){md2[p2][idx].locked=false;saveMD();showPanel(p2)}}})(le[li])
 }
}

const navB=document.querySelectorAll('.sidebar-btn[data-panel]');
for(let ni=0;ni<navB.length;ni++){navB[ni].onclick=function(){showPanel(this.getAttribute('data-panel'))}}

const impBtn=byId('importBtn');
if(impBtn){
 impBtn.onclick=function(){
  if(!settings.apiKey){panelArea.innerHTML='<div class="panel-placeholder"><div class="pp-title">请先配置API</div><div class="pp-desc">点击右上角齿轮</div></div>';return}
  let inp=document.createElement('input');inp.type='file';inp.accept='.txt';
  inp.onchange=function(){
   let file=inp.files[0];if(!file)return;
   let reader=new FileReader();
   reader.onload=function(e){
    let text=e.target.result;
    if(!text.trim()){panelArea.innerHTML='<div class="panel-placeholder"><div class="pp-title">文件为空</div></div>';return}
    panelArea.innerHTML='<div class="panel-placeholder"><div class="pp-title">正在分析...</div></div>';
    let msgs=[{role:'system',content:'将文本分类到五个类别：地点(map)、角色(character)、物品(items)、事件(events)、记录(records)。返回JSON：{"map":[],"character":[],"items":[],"events":[],"records":[]}，每个条目有name和description字段。用中文。'},{role:'user',content:text}];
    fetch(settings.apiEndpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+settings.apiKey},body:JSON.stringify({model:settings.model,messages:msgs,stream:false,temperature:0.3})})
    .then(function(r){return r.json()})
    .then(function(data){
     let resp=data.choices[0].message.content||'';let parsed=null;
     try{parsed=JSON.parse(resp)}catch(e){console.error(e)}
     if(!parsed){let m=resp.match(/```(?:json)?\s*([\s\S]*?)```/);if(m){try{parsed=JSON.parse(m[1].trim())}catch(e){console.error(e)}}}
     if(!parsed){let st=resp.indexOf('{');let en=resp.lastIndexOf('}');if(st>=0&&en>st){try{parsed=JSON.parse(resp.slice(st,en+1))}catch(e){console.error(e)}}}
     if(!parsed){throw new Error('JSON parse failed')}
     let total=0;
     for(let ck in parsed){if(md2[ck]&&Array.isArray(parsed[ck])&&parsed[ck].length>0){for(let ci=0;ci<parsed[ck].length;ci++){let entry=parsed[ck][ci];entry.locked=true;md2[ck].push(entry);total++}}}
      CAMPAIGN.title=file.name.replace(/\.[^/.]+$/,'');CAMPAIGN.overview=text.substring(0,Math.min(500,text.length))+(text.length>500?'...':'');saveCampaign();updateChapterDisplay();saveMD();
      panelArea.innerHTML='<div class="panel-placeholder"><div class="pp-title">导入完成</div><div class="pp-desc">共记录'+total+'条</div></div>';
     })
    .catch(function(err){panelArea.innerHTML='<div class="panel-placeholder"><div class="pp-title">失败</div><div class="pp-desc">'+err.message+'</div></div>'});
   };
   reader.readAsText(file);
  };
  inp.click();
 }
}

const CAMPAIGN={title:'',overview:'',scenes:[]};
const STORAGE_CAMPAIGN='aichat_campaign';
function loadCampaign(){
 try{let d=SS.getItem(STORAGE_CAMPAIGN);if(d){let p=JSON.parse(d);CAMPAIGN.title=p.title||'';CAMPAIGN.overview=p.overview||'';CAMPAIGN.scenes=p.scenes||[]}}catch(e){console.error(e)}
}
function saveCampaign(){SS.setItem(STORAGE_CAMPAIGN,JSON.stringify(CAMPAIGN))}
loadCampaign();

const STORAGE_STORY='aichat_story';
let storyProgress={chapter:0};
function loadStory(){
 try{
  let d=SS.getItem(STORAGE_STORY);
  if(d){storyProgress=JSON.parse(d)}
 }catch(e){console.error(e)}
 if(typeof storyProgress.chapter!=='number'){storyProgress.chapter=0}
}
function saveStory(){SS.setItem(STORAGE_STORY,JSON.stringify(storyProgress))}
loadStory();
updateChapterDisplay();

function advanceChapter(){
 storyProgress.chapter++;
 let unlocked=[];
 let cats=['map','character','items','events','records'];
 for(let ci=0;ci<cats.length;ci++){
  let entries=md2[cats[ci]]||[];
  for(let ei=0;ei<entries.length;ei++){
   if(entries[ei].locked){
    entries[ei].locked=false;
    unlocked.push({panel:cats[ci],name:entries[ei].name,description:entries[ei].description});
    break;
   }
  }
 }
 if(unlocked.length>0){
   let panelNames={map:'地点',character:'角色',items:'物品',events:'事件',records:'记录'};
  let descs=unlocked.map(function(u){return '['+(panelNames[u.panel]||u.panel)+'] '+u.name}).join('、');
  let note='🔓 解锁：'+descs;
  playMessages.push({role:'assistant',content:note});
  renderPlayBubble(playMessages[playMessages.length-1],true);
  saveMD();
 }
 saveStory();
 updateChapterDisplay();
}

function updateChapterDisplay(){
 if(CAMPAIGN.title){
  document.title=CAMPAIGN.title+' - 第'+(storyProgress.chapter+1)+'章';
 }
}

 function resetAllData(){
 if(!confirm('确定重置对话、模块和剧本？API配置将保留。'))return;
 try{
  SS.removeItem('aichat_messages');
  SS.removeItem('aichat_modules');
  SS.removeItem('aichat_story');
  localStorage.removeItem('aichat_sidebar');
  SS.removeItem('aichat_play_messages');
  SS.removeItem('aichat_story_nodes');
  SS.removeItem('aichat_campaign');
 }catch(e){console.error(e)}
 messages=[];
 pendingFiles=[];
 md2={map:[],character:[],items:[],events:[],records:[]};
 storyProgress={chapter:0};
 playMessages=[];
 storyNodes=[];
 currentNodeId=-1;
 CAMPAIGN.title='';CAMPAIGN.overview='';CAMPAIGN.scenes=[];
 updatePendingUI();
 renderMessages();
 showPanel(null);
 updateChapterDisplay();
 closeSettings();
}

let storyNodes=[];
const STORAGE_NODES='aichat_story_nodes';
let currentNodeId=-1;
let nodeIdCounter=0;

function loadStoryNodes(){
 try{
  let d=SS.getItem(STORAGE_NODES);
  if(d){storyNodes=JSON.parse(d)}
 }catch(e){console.error(e)}
 if(storyNodes.length>0){
  currentNodeId=storyNodes[storyNodes.length-1].id;
 }
}
function saveStoryNodes(){
 // Keep last 100 nodes to avoid storage quota issues
 if(storyNodes.length>100)storyNodes=storyNodes.slice(-100);
 SS.setItem(STORAGE_NODES,JSON.stringify(storyNodes))
}
loadStoryNodes();

function renderStoryChoices(options,nodeId){
 if(!options||!options.length)return;
 let bar=document.getElementById('playChoicesBar');
 if(!bar){
  let pca=document.getElementById('playChatArea');
  if(!pca)return;
  bar=document.createElement('div');
  bar.id='playChoicesBar';
  bar.className='choices-bar';
  pca.parentNode.insertBefore(bar,pca.nextSibling);
 }
 bar.innerHTML='';bar.style.display='block';
 let div=document.createElement('div');
 div.className='story-choices';
 for(let i=0;i<options.length;i++){
  let opt=options[i];
  if(!opt)continue;
  let btn=document.createElement('button');
  btn.className='story-choice-btn';
  btn.innerHTML='<span class="choice-num">'+(i+1)+'</span>'+esc(opt);
  btn.onclick=function(optText,nid){
   return function(){
    for(let si=0;si<storyNodes.length;si++){
     if(storyNodes[si].id===nid&&storyNodes[si].chosen<0){
      storyNodes[si].chosen=optText;
      saveStoryNodes();
      break;
     }
    }
    sendPlayMessage(optText);
   };
  }(opt,nodeId);
  div.appendChild(btn);
 }
 bar.appendChild(div);
 for(let si=storyNodes.length-1;si>=0;si--){
  if(storyNodes[si].id<nodeId&&storyNodes[si].options&&storyNodes[si].options.length>0){
   let btBtn=document.createElement('button');
   btBtn.className='story-choice-btn backtrack-btn';
   btBtn.textContent='↩ 回到上一步';
   btBtn.onclick=function(nid){return function(){backtrackPlayToNode(nid)}}(storyNodes[si].id);
   bar.appendChild(btBtn);
   break;
  }
 }
 // Ensure choices bar is visible by scrolling it into view
 setTimeout(function(){
  let cb=document.getElementById('playChoicesBar');
  if(cb)cb.scrollIntoView({behavior:'smooth',block:'nearest'});
 },50);
}

function renderDeadEndBacktrack(currentNodeId){
 let bar=document.getElementById('playChoicesBar');
 if(!bar)return;
 for(let si=storyNodes.length-2;si>=0;si--){
  if(storyNodes[si].options&&storyNodes[si].options.length>0){
 bar.innerHTML='';bar.style.display='block';
   let msg=document.createElement('div');
   msg.style.cssText='text-align:center;color:var(--text-secondary);font-size:13px;margin-bottom:8px';
   msg.textContent='此路不通，请选择其他方向';
   bar.appendChild(msg);
   let btn=document.createElement('button');
   btn.className='story-choice-btn backtrack-btn';
   btn.textContent='↩ 回到上一步';
   btn.onclick=function(nid){return function(){backtrackPlayToNode(nid)}}(storyNodes[si].id);
   bar.appendChild(btn);
   return;
  }
 }
}

function backtrackPlayToNode(nid){
 let targetNode=null;
 for(let bi=0;bi<storyNodes.length;bi++){
  if(storyNodes[bi].id===nid){targetNode=storyNodes[bi];break}
 }
 if(!targetNode){
  renderPlayBubble({role:'assistant',content:'⚠️ 无法回溯：该节点已超出记录范围'},true);
  return;
 }
 let foundIdx=-1;
 for(let mi=0;mi<playMessages.length;mi++){
  if(playMessages[mi]._nodeId===nid){foundIdx=mi;break}
 }
 if(foundIdx>=0){
  playMessages=playMessages.slice(0,foundIdx+1);
  currentNodeId=nid;
  storyNodes=storyNodes.filter(function(n){return n.id<=nid});
  targetNode.chosen=-1;
  saveStoryNodes();
  savePlayMessages();
  let pca=document.getElementById('playChatArea');
  if(pca){
   pca.innerHTML='';
   for(let pi=0;pi<playMessages.length;pi++){renderPlayBubble(playMessages[pi],false)}
   if(targetNode.options&&targetNode.options.length>0){
    renderStoryChoices(targetNode.options,targetNode.id);
   }
   }
  }
 }

// ========== Play Mode (Story-driven) ==========
let playMessages=[];
let playIsStreaming=false;

function loadPlayMessages(){
 try{let d=SS.getItem('aichat_play_messages');if(d)playMessages=JSON.parse(d)}catch(e){console.error(e)}
}
function savePlayMessages(){
 // Keep last 100 messages to avoid storage quota issues
 if(playMessages.length>100)playMessages=playMessages.slice(-100);
 try{SS.setItem('aichat_play_messages',JSON.stringify(playMessages))}catch(e){console.error(e)}
}
loadPlayMessages();

function renderPlayBubble(msg,animate){
 let pca=document.getElementById('playChatArea');
 if(!pca)return;
 let div=document.createElement('div');
 div.className='msg '+msg.role;
 if(!animate)div.style.animation='none';
 let label=(msg.role==='user')?'U':'AI';
 div.innerHTML='<div class="avatar">'+label+'</div><div class="bubble">'+esc(msg.content)+'</div>';
 pca.appendChild(div);
 pca.scrollTop=pca.scrollHeight;
}

function showPlayThinking(){
 let pca=document.getElementById('playChatArea');
 if(!pca)return;
 let el=document.createElement('div');el.className='thinking';el.id='playThinking';
 el.innerHTML='<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
 pca.appendChild(el);pca.scrollTop=pca.scrollHeight;
}
function removePlayThinking(){
 let el=document.getElementById('playThinking');if(el)el.remove()
}

function showPlayPanel(){
 if(!panelArea)return;
 panelArea.innerHTML=
  '<div class="play-container">'+
   '<div class="play-header"><h2>Play</h2>'+(CAMPAIGN.title?'<span style="font-size:13px;color:var(--text-secondary)">'+esc(CAMPAIGN.title)+'</span>':'')+'</div>'+
   '<div class="play-chat" id="playChatArea"></div>'+
   '<div id="playChoicesBar" class="choices-bar" style="display:none"></div>'+
   '<div id="playStartArea" class="play-start-area" style="display:none"><button id="playStartBtn" class="start-btn">开始冒险</button></div>'+
   '<div class="play-input-bar">'+
    '<textarea id="playInput" rows="1" placeholder="输入行动..." aria-label="输入行动"></textarea>'+
    '<button class="send-btn" id="playSendBtn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg></button>'+
   '</div>'+
  '</div>';
 let pca=document.getElementById('playChatArea');
 for(let pi=0;pi<playMessages.length;pi++){renderPlayBubble(playMessages[pi],false)}
 let sa=document.getElementById('playStartArea');if(sa)sa.style.display=playMessages.length?'none':'';
 let pi2=document.getElementById('playInput');
 let psb=document.getElementById('playSendBtn');
 if(pi2&&psb){
  pi2.addEventListener('input',function(){this.style.height='auto';this.style.height=Math.min(this.scrollHeight,120)+'px'});
  pi2.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendPlayMessage(this.value)}});
  psb.onclick=function(){sendPlayMessage(pi2.value)};
 }
  let psb2=document.getElementById('playStartBtn');
  if(psb2){
   psb2.onclick=function(){
    document.getElementById('playStartArea').style.display='none';
    sendPlayMessage('开始冒险');
   };
  }
  // Re-render options if current node has un-chosen choices
  if(currentNodeId>=0){
   let curNode=null;
   for(let ni=0;ni<storyNodes.length;ni++){
    if(storyNodes[ni].id===currentNodeId){curNode=storyNodes[ni];break}
   }
   if(curNode&&curNode.options&&curNode.options.length>0&&curNode.chosen<0){
    renderStoryChoices(curNode.options,curNode.id);
   }
  }
}

function sendPlayMessage(content){
 if(!content.trim()||playIsStreaming)return;
 if(!settings.apiKey){
  renderPlayBubble({role:'assistant',content:'⚠️ 请先点击右上角齿轮配置API'},true);
  return;
 }
 let choicesBar=document.getElementById('playChoicesBar');
 if(choicesBar){choicesBar.style.display='none';choicesBar.innerHTML=''}
 playMessages.push({role:'user',content:content.trim()});
 renderPlayBubble(playMessages[playMessages.length-1],true);
 savePlayMessages();
 let playInput=document.getElementById('playInput');
 let playSendBtn=document.getElementById('playSendBtn');
 if(playInput)playInput.value='';if(playInput)playInput.style.height='auto';
 playIsStreaming=true;
 if(playSendBtn)playSendBtn.disabled=true;
 if(playInput)playInput.disabled=true;
 showPlayThinking();

 let apiHistory=[];
 for(let mi=Math.max(0,playMessages.length-50);mi<playMessages.length;mi++){
  apiHistory.push({role:playMessages[mi].role,content:playMessages[mi]._raw||playMessages[mi].content})
 }

 let xhr=new XMLHttpRequest();
 LOG("play","-> POST /api/chat mode=play");
 xhr.open('POST',BACKEND_URL+'/api/chat',true);
 xhr.setRequestHeader('Content-Type','application/json');
 xhr.responseType='text';
  let currentContent='';
  let metadataProcessed=false;
  let lastProcessedLen=0;

  xhr.onprogress=function(){
   if(!xhr.responseText)return;
   let newData=xhr.responseText.slice(lastProcessedLen);
   lastProcessedLen=xhr.responseText.length;
   let lines=newData.split('\n');
  for(let li=0;li<lines.length;li++){
   let t=lines[li].trim();
   if(!t||t.indexOf('data: ')!==0)continue;
   let payload=t.slice(6).trim();
   if(payload==='[DONE]')continue;
   try{
    let j=JSON.parse(payload);
     if(j.type==='metadata'){
      LOG("play","metadata options="+(j.options?j.options.length:0));
      if(!metadataProcessed){
      metadataProcessed=true;
      handlePlayMetadata(j);
     }
     continue;
    }
    if(j.type==='error'){
     metadataProcessed=true;
     removePlayThinking();
     playMessages.push({role:'assistant',content:j.message||'请求失败'});
     renderPlayBubble(playMessages[playMessages.length-1],true);
     savePlayMessages();
     playIsStreaming=false;
     let pe=document.getElementById('playInput');let pb=document.getElementById('playSendBtn');
     if(pe)pe.disabled=false;if(pb)pb.disabled=false;
     return;
    }
     let d=j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content||'';
     if(!d)continue;
     currentContent+=d;
     let cleanContent=currentContent.replace(/【STORY】/g,'').replace(/【\/STORY】/g,'').replace(/【OPTIONS】/g,'').replace(/【\/OPTIONS】/g,'').replace(/\[ADVANCE\]/g,'').trim();
      let pca=document.getElementById('playChatArea');
      if(!pca)continue;
      let lastMsg=playMessages[playMessages.length-1];
      if(lastMsg.role!=='assistant'){
       playMessages.push({role:'assistant',content:cleanContent,_raw:currentContent});
       renderPlayBubble({role:'assistant',content:cleanContent},false);
      }else{
       lastMsg.content=cleanContent;
       lastMsg._raw=currentContent;
       let bubbles=pca.querySelectorAll('.msg.assistant');
      if(bubbles.length>0){
       bubbles[bubbles.length-1].querySelector('.bubble').textContent=cleanContent;
      }
     }
    pca.scrollTop=pca.scrollHeight;
   }catch(e){console.error(e)}
  }
 };

 xhr.onload=function(){
  removePlayThinking();
  LOG("play","<- status="+xhr.status+" done");
  if(!metadataProcessed){
   if(xhr.status>=400){playMessages.push({role:'assistant',content:'请求失败('+xhr.status+')'});renderPlayBubble(playMessages[playMessages.length-1],true);}
   playIsStreaming=false;
   let pe=document.getElementById('playInput');let pb=document.getElementById('playSendBtn');
   if(pe)pe.disabled=false;if(pb)pb.disabled=false;
   savePlayMessages();
  }
 };

 xhr.onerror=function(){
  LOG("play","!! network error");
  removePlayThinking();
  playMessages.push({role:'assistant',content:'Network error'});
  renderPlayBubble(playMessages[playMessages.length-1],true);
  savePlayMessages();
  playIsStreaming=false;
  let pe=document.getElementById('playInput');let pb=document.getElementById('playSendBtn');
  if(pe)pe.disabled=false;if(pb)pb.disabled=false;
 };

 xhr.send(JSON.stringify({
  message:content.trim(),
  api_config:{endpoint:settings.apiEndpoint,key:settings.apiKey,model:settings.model},
  modules:md2,
  campaign:CAMPAIGN,
  history:apiHistory,
  mode:'play'
 }));
}

function handlePlayMetadata(data){
 let pca=document.getElementById('playChatArea');
 if(!pca)return;
  if(data.story){
   let bubbles=pca.querySelectorAll('.msg.assistant');
   if(bubbles.length>0){
    let last=bubbles[bubbles.length-1];
    if(last){
     let bubbleText=data.story;
     if(data.options&&data.options.length>0){
      bubbleText+='\n\n'+data.options.map(function(o,i){return (i+1)+'. '+o}).join('\n');
     }
     let bd=last.querySelector('.bubble');if(bd)bd.textContent=bubbleText;
    }
   }
  let lastMsg=playMessages[playMessages.length-1];
  if(lastMsg&&lastMsg.role==='assistant'){
   if(data.story)lastMsg.content=data.story;
   lastMsg._storyOptions=data.options;
   lastMsg._nodeId=nodeIdCounter;
  }
 }
  let node={
   id:nodeIdCounter,
   narrative:data.story||'(继续)',
   options:data.options||[],
   chosen:-1,
   chapter:storyProgress.chapter,
   timestamp:Date.now()
  };
  nodeIdCounter++;
  storyNodes.push(node);
  currentNodeId=node.id;
  saveStoryNodes();
  if(data.story){
   let unlocked=[];
   let cats=['map','character','items','events','records'];
   for(let ci=0;ci<cats.length;ci++){
    let entries=md2[cats[ci]]||[];
    for(let ei=0;ei<entries.length;ei++){
     if(entries[ei].locked&&entries[ei].name&&data.story.indexOf(entries[ei].name)>=0){
      entries[ei].locked=false;
      unlocked.push({panel:cats[ci],name:entries[ei].name});
     }
    }
   }
   if(unlocked.length>0){
    let pn={map:'地点',character:'角色',items:'物品',events:'事件',records:'记录'};
    let descs=unlocked.map(function(u){return '['+(pn[u.panel]||u.panel)+'] '+u.name}).join('、');
    let note='🔓 解锁：'+descs;
    playMessages.push({role:'assistant',content:note});
    renderPlayBubble(playMessages[playMessages.length-1],true);
    saveMD();
   }
  }
  if(data.options&&data.options.length>0){
   renderStoryChoices(data.options,node.id);
  }else if(storyNodes.length>1){
   renderDeadEndBacktrack(node.id);
  }
 if(pca)pca.scrollTop=pca.scrollHeight;
 if(data.has_advance){
  advanceChapter();
 }
 savePlayMessages();
 playIsStreaming=false;
 let pe=document.getElementById('playInput');let pb=document.getElementById('playSendBtn');
 if(pe)pe.disabled=false;if(pb)pb.disabled=false;
}

loadState();
renderMessages();
