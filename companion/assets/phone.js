const soundThumb=name=>name==='Well well well'?'<img class="sound-thumb" src="well-well-cat.png" alt="">':name==='Mmm yapaapaa'?'<img class="sound-thumb" src="yapaapaa-cat.png" alt="">':name==='Uiiiaauuuiaaii'?'<img class="sound-thumb" src="uii-cat.png" alt="">':name==='Muhehehe'?'<img class="sound-thumb" src="muhehe-cat.png" alt="">':'';
const themeColors={rainbow:['#ffadad','#ffd6a5','#fdffb6','#caffbf','#9bf6ff','#a0c4ff','#bdb2ff','#ffc6ff','#fffffc'],dreams:['#ff99c8','#fcf6bd','#d0f4de','#a9def9','#e4c1f9'],lavender:['#fdc5f5','#f7aef8','#b388eb','#8093f1','#72ddf7'],cucumber:['#f4ffbf','#eaffbf','#dfffbf','#bfffbf','#bfffdf','#bffff3','#bfffff','#bff3ff','#bfeaff'],spectrum:['#6ea8ff','#b49cff','#34c77b'],aurora:['#c98bff','#5fd4f0','#b5ef4a'],ember:['#ff8a3d','#ff5f57','#3ddc84'],lagoon:['#2dd4bf','#60a5fa','#a3e635']};
const themeStripe=key=>'linear-gradient(90deg,'+themeColors[key].map((color,i,all)=>color+' '+(100*i/all.length)+'% '+(100*(i+1)/all.length)+'%').join(',')+')';
let replyText='',replyCategory='love',replyAvatar='booth_heart',avatarOpen=false,ideasOpen=false;
let chatBootstrapped=false,chatUnread=false,chatUnreadCount=0,chatForceScrollBottom=false;
let vaduDashForceRender=false,vaduLastTab='',vaduLastDataJson='';
const sentSeenMacNotes=new Set();
function markNotesSeen(ids){
  if(typeof Phone.markMacRepliesSeen!=='function')return;
  const fresh=ids.filter(id=>id&&!sentSeenMacNotes.has(id));
  if(!fresh.length)return;
  fresh.forEach(id=>sentSeenMacNotes.add(id));
  Phone.markMacRepliesSeen(JSON.stringify(fresh));
}
const avatarPoses=['corner','side','bottom','top','tilt','closeup','half','booth_heart','booth_surprised','booth_worried','booth_question','booth_thought','booth_soft'];
const CHIBI_AVATARS=['booth_heart','booth_surprised','booth_worried','booth_question','booth_thought','booth_soft'];
const poseLabel=p=>p.replace('booth_','').replace('_',' ');
function vaduAvatarPath(p){const pose=avatarPoses.includes(p)?p:'booth_heart';return 'avatars/vadu_'+pose+(pose.startsWith('booth_')?'.png':'.svg')}
function avatarPath(p){return 'avatars/jaanu_'+p+(p.startsWith('booth_')?'.png':'.svg')}
function readLocalJson(key,fallback){try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fallback;}catch(e){return fallback;}}
function writeLocalJson(key,val){try{localStorage.setItem(key,JSON.stringify(val));}catch(e){}}
function getChatSeenAt(){try{return Number(localStorage.getItem('cadenceChatSeenAt')||0)||0;}catch(e){return 0;}}
function setChatSeenAt(ts){try{localStorage.setItem('cadenceChatSeenAt',String(Number(ts)||0));}catch(e){}}
function ensureChatDay(t){
  const k=String(shift(t));
  let prev='';
  try{prev=localStorage.getItem('cadenceChatDay')||'';}catch(e){}
  if(prev!==k){
    try{
      localStorage.setItem('cadenceChatDay',k);
      localStorage.removeItem('cadenceChatSent');
      localStorage.removeItem('cadenceChatKnownIn');
      localStorage.removeItem('dismissedMacNotes');
      localStorage.setItem('cadenceChatSeenAt','0');
    }catch(e){}
    sentSeenMacNotes.clear();
    chatUnread=false;
    chatUnreadCount=0;
  }
  return Number(k);
}
function playChatMsgSound(){
  try{if(typeof Phone.playChatSound==='function'){Phone.playChatSound();return;}}catch(e){}
}
const CHAT_SUGGESTIONS={
  love:[
    {i:0,text:'Vadu, waiting for you 🥺'},
    {i:1,text:'Vadu darling, come back soon 💕'},
    {i:2,text:'Majha baal, I miss you 🫶'},
    {i:3,text:'Bacchu, take your time ❤️'},
    {i:4,text:'Bhondu, you owe me cuddles 😤💕'},
    {i:5,text:'Golya, I’m thinking of you 🥰'},
    {i:6,text:'Motu, come to me when you’re free 🤍'}
  ],
  miss:[
    {i:7,text:'I miss you so much, Vadu 🥺❤️'},
    {i:8,text:'Missing you extra today, bacchu 🫂'},
    {i:9,text:'Can’t wait to see you, majha baal 💕'}
  ],
  upset:[
    {i:10,text:'Don’t talk to me right now.'},
    {i:11,text:'Fine, do your work, laters.'},
    {i:12,text:'I’m a little upset. Let’s talk later.'}
  ]
};
const replyPresets=[...CHAT_SUGGESTIONS.love,...CHAT_SUGGESTIONS.miss,...CHAT_SUGGESTIONS.upset].map(x=>x.text);
let selectedLeaveType='paid_leave';
const main=document.querySelector('main'), frame=document.querySelector('.frame'), navEl=document.querySelector('nav.tabs');
const vaduDashPanel=document.getElementById('vaduDashPanel'), jaanuChatFab=document.getElementById('jaanuChatFab'), jaanuChatFabBadge=document.getElementById('jaanuChatFabBadge');
let tabs=[...document.querySelectorAll('nav button[data-tab]')];
let tab='overview', previous='', checklistOpen=false, settingsPage='', soundOpen=false,tourReturnFocus=null,tourKeyHandler=null,tourPopHandler=null,tourResizeHandler=null,tourScrollHandler=null,tourStatePushed=false;
const day=86400000;
const safe=x=>String(x||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ist=(t,opts)=>new Date(t).toLocaleString('en-US',{timeZone:'Asia/Kolkata',...opts});
const etaGreeting=name=>({'baby mashooka':'Baby mashooka 🥰','my dalring':'My dalring 💗','Babdie':'Babdie 🫶','Babloo baal':'Babloo baal 🥹','Shonu darling':'Shonu darling 💕'}[name]||name||'Baby mashooka 🥰');
const time=t=>ist(t,{hour:'numeric',minute:'2-digit',hour12:true});
const shift=t=>Math.floor((t+1800000)/day);
const date=t=>ist(t,{weekday:'short',day:'numeric',month:'short'});
function clock(ms){
  const s=Math.max(0,Math.floor(ms/1000));
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':');
}
const dialAngles=new Map();
function nextDialAngle(kind,seconds){
  const prev=dialAngles.get(kind),t=Date.now();
  let deg=seconds*6;
  if(prev && t-prev.at<15000){
    const delta=(seconds-prev.sec+60)%60;
    deg=prev.deg+delta*6;
  }
  dialAngles.set(kind,{sec:seconds,deg,at:t});
  return deg;
}
function card(kind,label,value,foot){
  const primary=kind==='work', ticking=value.includes(':');
  const glyph=tab==='leaves'?'<rect x="3" y="5" width="18" height="16" rx="4"/><path d="M8 3v4m8-4v4M3 10h18"/>':
    primary?'<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m7 1 2-2m-9 9 3-4"/>':
    '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>';
  const seconds=ticking?Number(value.slice(-2)):0;
  const dial=ticking?`<svg class="dial" viewBox="0 0 60 60" aria-hidden="true">
    <circle cx="30" cy="30" r="27" stroke="currentColor" stroke-width="4" opacity=".48" fill="none" stroke-dasharray="1.1 1.72743"/>
    <circle cx="30" cy="30" r="22" stroke="currentColor" stroke-width="1.7" opacity=".8" fill="none" stroke-dasharray="1 10.519"/>
    <path style="transform:rotate(${nextDialAngle(kind,seconds)}deg)" stroke="currentColor" stroke-linecap="round" stroke-width="1.6" d="M30 8V35"/><circle cx="30" cy="30" r="2.7" fill="currentColor"/></svg>`:'';
  return `<article class="metric ${primary?'primary':'secondary'}"><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">${glyph}</svg>${label}</h2><div class="value">${value}</div><div class="caption">${foot}</div>${dial}</article>`;
}

// Keep touch targets, focus, scroll offsets and animated controls alive between ticks.
function reconcile(node,fresh){
  if(node.nodeType===3){
    if(node.nodeValue!==fresh.nodeValue)node.nodeValue=fresh.nodeValue;
    return;
  }
  if(node.dataset?.animating==='collapse')return;
  const animating=node.dataset?.animating==='yes';
  const protectedAttr=name=>(animating && (name==='open'||name==='style'||name==='data-animating')) || (name==='open' && (node.classList.contains('leave-month')||node.classList.contains('leave-picker'))) || (name==='value' && node===document.activeElement);
  for(const name of node.getAttributeNames())if(!fresh.hasAttribute(name) && !protectedAttr(name))node.removeAttribute(name);
  for(const {name,value} of fresh.attributes)if(!protectedAttr(name)&&node.getAttribute(name)!==value)node.setAttribute(name,value);
  if(node.tagName==='INPUT')node.checked=fresh.checked;
  if(node.tagName==='TEXTAREA'){
    if(node===document.activeElement)return;
    if(node.id==='reply-text'&&node.value!==replyText)node.value=replyText;
  }
  const children=[...fresh.childNodes];
  children.forEach((child,i)=>{
    const old=node.childNodes[i];
    if(!old)node.appendChild(child);
    else if(old.nodeName!==child.nodeName)old.replaceWith(child);
    else reconcile(old,child);
  });
  while(node.childNodes.length>children.length)node.lastChild.remove();
}
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const NAV_SETTINGS_SVG='<svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" aria-hidden="true"><path d="M5 16q2-2 2-7a5 5 0 0 1 10 0q0 5 2 7v1H5zM10 20q2 2 4 0"/></svg>';
function tabIndex(name){return tabs.findIndex(b=>b.dataset.tab===name);}
function renderModeTabs(mode){
  if(!navEl || navEl.dataset.mode===mode)return;
  navEl.dataset.mode=mode;
  if(mode==='vadu'){
    navEl.innerHTML=`<button data-tab="overview">Overview</button><button data-tab="calls">Calls</button><button data-tab="month">Month</button><button data-tab="season">Season</button><button data-tab="leave">Leave</button><button data-tab="settings" aria-label="Settings">${NAV_SETTINGS_SVG}</button>`;
  }else{
    navEl.innerHTML=`<button data-tab="overview">Overview</button><button data-tab="chat" class="tab-chat">Chat<i class="tab-dot" hidden></i></button><button data-tab="history">History</button><button data-tab="leaves">Leaves</button><button data-tab="settings" aria-label="Settings">${NAV_SETTINGS_SVG}</button>`;
  }
  tabs=[...navEl.querySelectorAll('button[data-tab]')];
  tabs.forEach(b=>{b.onclick=()=>select(b.dataset.tab);});
}
function updateChatBadge(count){
  const n=Math.max(0,Number(count)||0);
  chatUnreadCount=n;
  chatUnread=n>0;
  const label=n>99?'99+':String(n);
  const chatBtn=tabs.find(b=>b.dataset.tab==='chat');
  const dot=chatBtn?.querySelector('.tab-dot');
  if(dot){
    dot.hidden=n===0;
    dot.textContent=n>0?label:'';
  }
  if(jaanuChatFabBadge){
    jaanuChatFabBadge.hidden=n===0;
    jaanuChatFabBadge.textContent=n>0?label:'';
  }
  if(jaanuChatFab){
    jaanuChatFab.setAttribute('aria-label',n>0?`Chat with Vadu (${label} unread)`:'Chat with Vadu');
  }
}
function syncChatFab(isPairing){
  if(!jaanuChatFab)return;
  const show=Phone.mode()==='jaanu'&&tab==='overview'&&!settingsPage&&!isPairing;
  jaanuChatFab.hidden=!show;
  main?.classList.toggle('has-chat-fab',show);
}
if(jaanuChatFab){
  jaanuChatFab.onclick=()=>select('chat');
}
function syncTabChrome(){
  const mode=Phone.mode()==='vadu'?'vadu':'jaanu';
  renderModeTabs(mode);
  if(!tabs.some(b=>b.dataset.tab===tab))tab='overview';
  tabs.forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));
  updateChatBadge(mode==='jaanu'?chatUnreadCount:0);
  const isChat=mode==='jaanu'&&tab==='chat';
  frame?.classList.toggle('is-chat',isChat);
  main?.classList.add('screen');
  main?.classList.toggle('chat-full',isChat);
  if(frame)frame.dataset.tab=tab;
}
function moveIndicator(){
  syncTabChrome();
  const el=tabs.find(b=>b.dataset.tab===tab && !b.hidden)||tabs[0];
  if(!el)return;
  const nav=el.parentElement,style=nav.style;
  style.setProperty('--left',el.offsetLeft+'px');
  style.setProperty('--width',el.offsetWidth+'px');
  if(!nav.dataset.ready)requestAnimationFrame(()=>{nav.dataset.ready='1';});
}
window.addEventListener('resize',moveIndicator);
document.fonts.ready.then(moveIndicator);
let now;
function collectChatMessages(d,todayShift){
  const byId=new Map();
  const incoming=Array.isArray(d.macReplies)?d.macReplies:[];
  for(const m of incoming){
    if(!m||typeof m.id!=='string'||typeof m.text!=='string'||!m.text.trim())continue;
    const at=Number(m.at)||0;
    if(at<=0||at>now+300000||shift(at)!==todayShift)continue;
    byId.set(m.id,{id:m.id,from:'vadu',text:m.text,at,avatar:m.avatar||'booth_heart',state:'ok'});
  }
  const receipts=Array.isArray(d.replyReceipts)?d.replyReceipts:[];
  const receiptMap=new Map(receipts.filter(r=>r&&r.id).map(r=>[r.id,r]));
  const pending=typeof Phone.pendingReplies==='function'?(()=>{try{return JSON.parse(Phone.pendingReplies());}catch(e){return[];}})():[];
  const pendingIds=new Set(pending.map(p=>p&&p.id).filter(Boolean));
  const localSent=readLocalJson('cadenceChatSent',[]);
  const addMine=(item,source)=>{
    if(!item||typeof item.id!=='string'||typeof item.text!=='string'||!item.text.trim())return;
    const at=Number(item.at)||0;
    if(at<=0||shift(at)!==todayShift)return;
    const existing=byId.get(item.id);
    if(existing && source!=='server')return;
    const rec=receiptMap.get(item.id);
    let state='Sent';
    if(pendingIds.has(item.id))state='Sending…';
    else if(rec?.status==='seen')state='Read '+time(rec.at||at);
    else if(rec?.status==='delivered')state='Delivered';
    else if(item.id===Phone.replyLastId()){
      const raw=Phone.replyStatus()||'';
      if(raw==='Sending…'||raw.startsWith('Waiting')||raw.startsWith('Could not')||raw==='Check pairing code')state=raw;
      else if(raw.startsWith('Seen'))state='Seen';
      else if(raw.startsWith('Delivered'))state='Delivered';
    }
    byId.set(item.id,{id:item.id,from:'jaanu',text:item.text,at,avatar:item.avatar||'booth_heart',state});
  };
  for(const item of localSent)addMine(item,'local');
  for(const item of pending)addMine(item,'pending');
  if(Array.isArray(d.replies))for(const item of d.replies)addMine(item,'server');
  return [...byId.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
function handleIncomingChatEvents(d,todayShift){
  if(Phone.mode()!=='jaanu')return;
  const incoming=(Array.isArray(d.macReplies)?d.macReplies:[]).filter(m=>m&&typeof m.id==='string'&&typeof m.text==='string'&&m.text.trim()&&Number(m.at)>0&&Number(m.at)<=now+300000&&shift(Number(m.at))===todayShift);
  const stored=readLocalJson('cadenceChatKnownIn',null);
  if(!chatBootstrapped){
    chatBootstrapped=true;
    const known=new Set(Array.isArray(stored)?stored:[]);
    incoming.forEach(m=>known.add(m.id));
    writeLocalJson('cadenceChatKnownIn',[...known].slice(-200));
    return;
  }
  const known=new Set(Array.isArray(stored)?stored:[]);
  let hasNew=false;
  for(const m of incoming){
    if(!known.has(m.id)){
      known.add(m.id);
      hasNew=true;
    }
  }
  if(hasNew){
    writeLocalJson('cadenceChatKnownIn',[...known].slice(-200));
    if(!document.hidden)playChatMsgSound();
  }
}
function renderReceiptIcon(state){
  const s=String(state||'');
  if(s==='Sending…'||s.startsWith('Waiting')){
    return '<svg class="rcpt-ico" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.2"/></svg>';
  }
  if(s.startsWith('Could not')||s==='Check pairing code'){
    return '<svg class="rcpt-ico is-err" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.3M8 10.8h.01"/></svg>';
  }
  if(s==='Delivered'||s==='Seen'||s.startsWith('Read')){
    return '<svg class="rcpt-ico" viewBox="0 0 20 14" width="15" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 7.5 5 11l7-8"/><path d="M7.5 7.5 11 11l7-8"/></svg>';
  }
  return '<svg class="rcpt-ico" viewBox="0 0 16 14" width="12" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7.5 6 11l8-8"/></svg>';
}
function vaduBridge(){
  if(typeof App!=='undefined'&&App)return App;
  if(typeof Phone!=='undefined'&&Phone)return Phone;
  return null;
}
function draw(){
  now=Date.now();
  const mode=Phone.mode()==='vadu'?'vadu':'jaanu';
  if(typeof Phone.consumeOpenTab==='function'){
    const openTab=Phone.consumeOpenTab();
    const validTabs=mode==='vadu'?['overview','calls','month','season','leave','settings']:['overview','chat','history','leaves','settings'];
    if(openTab && validTabs.includes(openTab) && tab!==openTab){select(openTab,true);return;}
  }
  const today=ensureChatDay(now);
  syncTabChrome();
  document.documentElement.dataset.theme=Phone.theme();
  document.documentElement.dataset.mode=mode;
  document.documentElement.dataset.pastel=Phone.jaanuTheme();
  document.documentElement.dataset.classic=mode==='jaanu'&&Phone.gradients()?Phone.jaanuClassic():'';
  document.documentElement.dataset.gradients=Phone.gradients()?'on':'off';
  const rawData=Phone.data(), d=JSON.parse(rawData), status=Phone.status(), live=status==='Live'&&now-d.seen<45000;
  handleIncomingChatEvents(d,today);
  const chatMsgs=mode==='jaanu'?collectChatMessages(d,today):[];
  if(mode==='jaanu'){
    if(tab==='chat' && !document.hidden){
      const maxVaduAt=chatMsgs.reduce((acc,m)=>m.from==='vadu'&&m.at>acc?m.at:acc,0);
      if(maxVaduAt>getChatSeenAt())setChatSeenAt(maxVaduAt);
      updateChatBadge(0);
    }else{
      const seenAt=getChatSeenAt();
      updateChatBadge(chatMsgs.filter(m=>m.from==='vadu'&&m.at>seenAt).length);
    }
  }else{
    updateChatBadge(0);
  }
  syncTabChrome();
  const pairing=status==='Pair with Cadence'||status==='Enter new pairing code'||status==='Check pairing code'||status==='Enter the full pairing code';
  syncChatFab(pairing);
  const hasVaduDash=mode==='vadu'&&tab!=='settings'&&window.VaduDashboard&&typeof window.VaduDashboard.render==='function';
  if(hasVaduDash && vaduDashPanel){
    main.hidden=true;
    vaduDashPanel.hidden=false;
    const ae=document.activeElement;
    const typingInVadu=Boolean(ae && vaduDashPanel.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
    const shouldRender=vaduDashForceRender || vaduLastTab!==tab || vaduLastDataJson!==rawData || (tab==='overview' && !typingInVadu);
    if(shouldRender && !(typingInVadu && !vaduDashForceRender && vaduLastTab===tab)){
      vaduDashForceRender=false;
      vaduLastTab=tab;
      vaduLastDataJson=rawData;
      const br=vaduBridge();
      const adminPaired=Boolean(br&&typeof br.adminPaired==='function'?br.adminPaired():(typeof Phone.adminPaired==='function'?Phone.adminPaired():false));
      let commandState='';
      if(br&&typeof br.commandState==='function'){
        try{
          const rawState=br.commandState();
          commandState=typeof rawState==='string'&&rawState.trim().startsWith('{')?JSON.parse(rawState):rawState;
        }catch(e){commandState='';}
      }else if(typeof Phone.leaveStatus==='function'){
        commandState=Phone.leaveStatus();
      }
      window.VaduDashboard.render(vaduDashPanel,d,tab,{
        adminPaired,
        commandState,
        onRequestAdmin:code=>{
          const b=vaduBridge();
          if(b&&typeof b.setAdminCode==='function')b.setAdminCode(code);
          else if(typeof Phone.setAdminCode==='function')Phone.setAdminCode(code);
          vaduDashForceRender=true;
          draw();
        },
        onSendCommand:cmd=>{
          const b=vaduBridge();
          const json=typeof cmd==='string'?cmd:JSON.stringify(cmd);
          if(b&&typeof b.sendCommand==='function')b.sendCommand(json);
          else if(typeof Phone.sendCommand==='function')Phone.sendCommand(json);
          else if(cmd&&typeof cmd==='object'&&typeof Phone.addLeave==='function'&&cmd.day&&cmd.type){
            Phone.addLeave(cmd.day,cmd.type,cmd.note||'');
          }
          vaduDashForceRender=true;
          draw();
        },
        onExportBackup:(json,fn)=>{
          const b=vaduBridge();
          if(b&&typeof b.exportBackup==='function')return b.exportBackup(json,fn);
          if(typeof Phone.exportBackup==='function')return Phone.exportBackup(json,fn);
          try{
            const blob=new Blob([typeof json==='string'?json:JSON.stringify(json,null,2)],{type:'application/json'});
            const url=URL.createObjectURL(blob);
            const a=document.createElement('a');
            a.href=url;a.download=fn||'cadence-backup.json';
            document.body.appendChild(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            return true;
          }catch(e){return null;}
        },
        onTabChange:nextTab=>select(nextTab)
      });
    }
    if(document.querySelector('#cadence-tour'))positionTourSpotlight();
    return;
  }
  if(vaduDashPanel)vaduDashPanel.hidden=true;
  main.hidden=false;
  vaduLastTab='';
  const pairForm=()=>`<div class="pair-inline"><b>Connect to Cadence</b><small>${status==='Check pairing code'?'That pairing code could not be verified. Enter it again.':status==='Enter the full pairing code'?'Enter the full pairing code.':'Enter your private pairing code.'}</small><input id="pair-code" type="password" autocomplete="off" placeholder="Pairing code" aria-label="Pairing code"><button class="btn steel" onclick="submitPair()">Connect</button></div>`;
  const start=live&&d.start, next=live&&d.next>now?d.next:0;
  const heading=(title,sub)=>`<div class="headline"><div><h1>${title}</h1><div class="sub">${sub}</div></div>${live?'<span class="signal">Live</span>':''}</div>`;
  const calls=(d.calls||[]).slice().reverse();
  if(start){
    const row=calls.find(r=>r[0]<=start+1000&&r[1]>=start);
    if(row)row[1]=now;else calls.push([start,now,d.callName||'']);
  }
  const rows=k=>calls.filter(r=>shift(r[0])===k);
  let html='';
  if(tab==='overview'){
    html=heading(live?(start?(Phone.mode()==='jaanu'?'Vadu is on call':'On call'):(Phone.mode()==='jaanu'?'Vadu is free':'Idle')):'Offline',live?
      (start?'Working since ':'Free since ')+time(start||d.idle)+' IST':
      (status==='Live'?'Waiting for update':status)+(d.seen?' · Last seen '+date(d.seen)+' '+time(d.seen)+' IST':''));
    if(!live)html+=pairing?pairForm():'<button class="btn" onclick="Phone.resume()">Reconnect</button>';
    const t=today*day;
    html+=`<div class="goals"><div class="datechip"><b>${ist(t,{day:'numeric'})}</b><span>${ist(t,{month:'short'})}</span></div><div class="g-val">Tonight · ${rows(today).length} call${rows(today).length===1?'':'s'}<small>Shift resets at 5:00 AM IST</small></div></div>`;
    if(live){
      const files=d.left==null?'Checking files':d.left+' files left · '+d.mine+' assigned';
      html+=card('work',start?(d.ended?'Stream ended · Finishing up':d.ended===false?'Streaming':'On call'):'Idle time',
        clock(now-(start||d.idle)),start?files:(next?'Free until '+time(next)+' IST':'No next call shown'));
      if(start&&d.ended)html+=card('tat','Estimated work left',Math.ceil(d.low/60)+'–'+Math.ceil(d.high/60)+'<small>min</small>','Finish around '+time(now+d.low*1000)+' – '+time(now+d.high*1000)+' IST');
      if(next)html+=card('tat',start?'Next call in':'Free for',clock(next-now),(Phone.mode()==='vadu'&&d.callName?safe(d.callName)+' · ':'Next call · ')+date(next)+' · '+time(next)+' IST');
      else if(start)html+='<div class="row">Next call <b>No time shown</b></div>';
    }
    if(live && Phone.mode()==='jaanu' && !start && d.lastFreeTitle && Number(d.lastFreeAt)>0 && now-Number(d.lastFreeAt)<12*3600000){
      const pose=['booth_heart','booth_soft','booth_surprised','booth_thought','booth_worried','booth_question'].includes(d.lastFreeAvatar)?d.lastFreeAvatar:'booth_heart';
      html+=`<section class="avatar-message free-rotation"><img src="avatars/vadu_${pose}.png" alt=""><div><h2>Vadu is free</h2><small>${safe(d.lastFreeTitle)} · ${time(Number(d.lastFreeAt))} IST</small></div></section>`;
    }
    if(live && Phone.mode()==='jaanu' && d.longEvent && (start||next))html+='<section><h2>Long event</h2><small>Vadu may need 2–3 hours or longer before Vadu is free. This is an estimate.</small></section>';
    if(live && Phone.mode()==='jaanu' && d.eta && d.eta.label && now-d.eta.at<12*3600000 && (start || !d.finished || d.finished<d.eta.at)){
      const hrs={'<1 hour':[0,1],'1–2 hours':[1,2],'2–3 hours':[2,3],'3–4 hours':[3,4],'4+ hours':[4,0]}[d.eta.label];
      const estimate=hrs?(hrs[0]===0?'By '+time(d.eta.at+hrs[1]*3600000):hrs[1]?time(d.eta.at+hrs[0]*3600000)+' – '+time(d.eta.at+hrs[1]*3600000):'After '+time(d.eta.at+hrs[0]*3600000))+' IST':'';
      const addon=d.eta.message||(['<1 hour','1–2 hours'].includes(d.eta.label)?'I’ll be there soon 🫶':'Sorry bacchu, it might take a bit of time 🥺');
      html+='<section class="avatar-message"><img src="avatars/vadu_booth_'+(['<1 hour','1–2 hours'].includes(d.eta.label)?'heart':'worried')+'.png" alt=""><div><h2>'+safe(etaGreeting(d.eta.name))+'</h2><small>'+safe(addon)+' · '+safe(d.eta.label)+(estimate?' · '+estimate:'')+'</small></div></section>';
    }
    html+=timeline('Timeline · IST',rows(today));
  }else if(tab==='history'){
    html=heading('History','Calls by shift · All times IST');
    const days=new Set([today-1,...calls.map(r=>shift(r[0])).filter(k=>k<today)]);
    for(const k of [...days].sort((a,b)=>b-a))html+=timeline((k===today-1?'Yesterday · ':'')+date(k*day),rows(k));
  }else if(tab==='leaves'){
    const l=d.leave,n=x=>+x.toFixed(2);
    html=heading('Leaves','Paid leave · Current cycle');
    if(l)html+=card('work','Available',n(l.accrued-l.used)+'<small>days</small>','Cycle started '+l.cycle)+card('tat','Accrued',n(l.accrued)+'<small>of '+l.annual+'</small>','Includes this month')+`<section><div class="row">Paid days used <b>${l.used}</b></div><div class="row">Monthly credit <b>${n(l.annual/12)}</b></div></section>`;
    else html+='<section>Leave balance unavailable</section>';
    if(l && l.today && l.cycle){
      const records=Array.isArray(l.entries)?l.entries.filter(x=>x && /^\d{4}-\d{2}-\d{2}$/.test(x.day) && (x.type==='paid_leave'||x.type==='personal_leave')):[];
      const labels={paid_leave:'Paid leave',personal_leave:'Unpaid leave'};
      const rows=items=>items.length?items.map(x=>`<div class="row leave-entry"><span>${safe(x.day)}<small>${safe(x.note||'')}</small></span><b>${labels[x.type]}</b></div>`).join(''):'<small>No leave recorded</small>';
      const future=records.filter(x=>x.day>=l.today).sort((a,b)=>a.day.localeCompare(b.day));
      html+='<section><h2>Upcoming leave</h2>'+rows(future)+'</section>';
      let start=new Date(l.cycle+'T00:00:00Z'), end=new Date(start);end.setUTCFullYear(end.getUTCFullYear()+1);end.setUTCDate(end.getUTCDate()-1);
      let y=start.getUTCFullYear(),m=start.getUTCMonth(),last=end.toISOString().slice(0,7),months='';
      for(let i=0;i<14;i++){
        const k=y+'-'+String(m+1).padStart(2,'0');if(k>last)break;
        const entries=records.filter(x=>x.day.slice(0,7)===k && x.day>=l.cycle && x.day<=end.toISOString().slice(0,10));
        const paid=entries.filter(x=>x.type==='paid_leave').length,unpaid=entries.filter(x=>x.type==='personal_leave').length;
        const label=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m,1)));
        const summary=k>l.today.slice(0,7)?'Upcoming':(paid||unpaid)?[paid?paid+' paid':'',unpaid?unpaid+' unpaid':''].filter(Boolean).join(' · '):'No leave recorded';
        const short=new Intl.DateTimeFormat('en-US',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(y,m,1)));
        months+=`<details class="leave-month cycle-month ${k===l.today.slice(0,7)?'current':''}"><summary aria-label="${label}: ${summary}"><span class="cycle-dots">${paid?'<i class="paid-dot"></i>':''}${unpaid?'<i class="unpaid-dot"></i>':''}</span><span>${short}</span></summary><div class="cycle-detail">${rows(entries)}</div></details>`;
        if(++m===12){m=0;y++;}
      }
      html+='<section class="cycle-section"><h2>This cycle</h2><small>'+safe(l.cycle)+' – '+safe(end.toISOString().slice(0,10))+'</small><div class="cycle-grid">'+months+'</div><div class="cycle-legend"><span><i class="paid-dot"></i> Paid</span><span><i class="unpaid-dot"></i> Unpaid</span></div></section><section><h2>Leave taken <small>'+records.filter(x=>x.day<=l.today).length+' recorded</small></h2>'+rows(records.filter(x=>x.day<=l.today).sort((a,b)=>b.day.localeCompare(a.day)))+'</section>';
      if(Phone.mode()==='vadu'&&!Phone.adminPaired())html+=`<section class="leave-form"><h2>Enable leave editing</h2><small>Enter the private editing code to add leave from this phone.</small><label>Editing code<input id="leave-admin-code" type="password" autocomplete="off"></label><button class="btn steel" onclick="saveLeaveAdmin()">Enable editing</button><small>${safe(Phone.leaveStatus())}</small></section>`;
      if(Phone.mode()==='vadu'&&Phone.adminPaired())html+=`<section class="leave-form"><h2>Add leave</h2><small>Save a paid or unpaid day to Cadence.</small><label>Date<input id="leave-day" type="text" inputmode="numeric" placeholder="YYYY-MM-DD" maxlength="10" value="${safe(l.today)}"></label><div class="leave-type-field"><span>Type</span><details class="leave-picker"><summary><span>${selectedLeaveType==='paid_leave'?'Paid leave':'Unpaid leave'}</span><i class="picker-toggle" aria-hidden="true"></i></summary><div class="leave-options"><button type="button" aria-pressed="${selectedLeaveType==='paid_leave'}" onclick="chooseLeaveType('paid_leave')"><i class="paid-dot"></i>Paid leave</button><button type="button" aria-pressed="${selectedLeaveType==='personal_leave'}" onclick="chooseLeaveType('personal_leave')"><i class="unpaid-dot"></i>Unpaid leave</button></div></details><input id="leave-type" type="hidden" value="${selectedLeaveType}"></div><label>Note<input id="leave-note" type="text" maxlength="200" placeholder="Optional note"></label><button class="btn steel" onclick="saveLeave()">Save leave</button><small id="leave-status">${safe(Phone.leaveStatus())}</small></section>`;
    }

  }else if(tab==='chat'){
    const msgs=chatMsgs;
    const vaduIds=msgs.filter(m=>m.from==='vadu').map(m=>m.id);
    if(!document.hidden && vaduIds.length)markNotesSeen(vaduIds);
    const pendingCount=typeof Phone.pendingReplies==='function'?(()=>{try{return JSON.parse(Phone.pendingReplies()).length;}catch(e){return 0;}})():0;
    const lastVadu=[...msgs].reverse().find(m=>m.from==='vadu');
    const lastMine=[...msgs].reverse().find(m=>m.from==='jaanu');
    const typing=Number(d.vaduTypingUntil)>now;
    const liveSub=typing?'Vadu is typing…':live?(start?'On a call':'Free now'):(status==='Live'?'Waiting for update':status==='Connecting…'?'Reconnecting…':status);
    let thread='';
    if(!msgs.length && !typing){
      thread=`<div class="chat-empty"><img src="${vaduAvatarPath('booth_heart')}" alt=""><b>Vadu 💜</b><small>Today’s messages appear here and clear automatically at 5:00 AM IST.</small></div>`;
    }else{
      let lastDividerAt=0;
      let lastDateLabel='';
      msgs.forEach((m,i)=>{
        const prev=msgs[i-1], nextM=msgs[i+1];
        const dateLabel=shift(m.at)===today?'Today':ist(m.at,{day:'numeric',month:'long'});
        if(dateLabel!==lastDateLabel){
          lastDateLabel=dateLabel;
          lastDividerAt=m.at;
          thread+=`<div class="chat-date-pill"><span>${safe(dateLabel)}</span></div>`;
        }else if(m.at-lastDividerAt>15*60000){
          lastDividerAt=m.at;
          thread+=`<div class="chat-time-divider"><span>${safe(time(m.at))}</span></div>`;
        }
        const firstInGroup=!prev || prev.from!==m.from || (m.at-prev.at>2*60000);
        const lastInGroup=!nextM || nextM.from!==m.from || (nextM.at-m.at>2*60000);
        const isMe=m.from==='jaanu';
        const av=isMe?avatarPath(m.avatar):vaduAvatarPath(m.avatar);
        const showReceiptText=isMe && ((lastMine && m.id===lastMine.id) || m.state==='Sending…' || m.state.startsWith('Waiting') || m.state.startsWith('Could not') || m.state==='Check pairing code');
        const isSeen=isMe && (m.state==='Seen' || m.state.startsWith('Read'));
        thread+=`<div class="chat-row ${isMe?'me':'them'}${firstInGroup?' gap-top':''}${lastInGroup?' last':''}" data-msg-id="${safe(m.id)}">`;
        if(!isMe)thread+=lastInGroup?`<img class="chat-avatar" src="${av}" alt="">`:`<span class="chat-avatar-spacer" aria-hidden="true"></span>`;
        thread+=`<div class="chat-bubble"><div class="chat-bubble-text">${safe(m.text)}</div><div class="chat-bubble-meta">${isMe?`<img class="chat-mini-av" src="${av}" alt="">`:''}<span class="chat-bubble-time">${safe(time(m.at))}</span>${isMe?`<span class="chat-bubble-receipt${isSeen?' is-seen':''}" aria-label="${safe(m.state)}">${renderReceiptIcon(m.state)}${showReceiptText?`<span class="chat-receipt-text">${safe(m.state)}</span>`:''}</span>`:''}</div></div>`;
        thread+=`</div>`;
      });
      if(typing){
        thread+=`<div class="chat-row them gap-top last"><img class="chat-avatar" src="${vaduAvatarPath(lastVadu?.avatar||'booth_thought')}" alt=""><div class="chat-bubble chat-typing" aria-label="Vadu is typing"><i></i><i></i><i></i></div></div>`;
      }
    }
    const charLen=Array.from(replyText).length;
    const activeIdeas=CHAT_SUGGESTIONS[replyCategory]||CHAT_SUGGESTIONS.love;
    const statusPill=pendingCount>0?`${pendingCount} queued`:'Today';
    html=`<section class="chat-shell"><header class="chat-head"><div class="chat-head-av-wrap"><img class="chat-head-av" src="${vaduAvatarPath(lastVadu?.avatar||'booth_heart')}" alt="">${live?'<i class="chat-head-dot" aria-hidden="true"></i>':''}</div><div class="chat-head-meta"><b>Vadu</b><small class="chat-status-pill${typing?' is-typing':live?' is-live':''}">${safe(liveSub)}</small></div><span class="chat-day-pill${pendingCount>0?' is-queued':''}">${safe(statusPill)}</span></header><div class="chat-scroll" aria-live="polite"><div class="chat-thread">${thread}</div></div><div class="chat-composer">${avatarOpen?`<div class="chat-popover avatar-popover avatar-strip" role="group" aria-label="Choose an avatar"><div class="av-row">${CHIBI_AVATARS.map(p=>`<button type="button" class="av-chip" aria-label="${safe(poseLabel(p))}" aria-pressed="${replyAvatar===p}" data-pose="${p}" onclick="selectAvatarPose(this.dataset.pose)"><img src="${avatarPath(p)}" alt=""><span>${safe(poseLabel(p))}</span></button>`).join('')}</div></div>`:''}${ideasOpen?`<div class="chat-popover ideas-popover ideas-tray"><div class="ideas-cats reply-categories" role="group" aria-label="Message ideas"><button type="button" aria-pressed="${replyCategory==='love'}" onclick="setReplyCategory('love')">Sweet 💕</button><button type="button" aria-pressed="${replyCategory==='miss'}" onclick="setReplyCategory('miss')">Missing you 🥺</button><button type="button" aria-pressed="${replyCategory==='upset'}" onclick="setReplyCategory('upset')">Upset</button></div><div class="ideas-row">${activeIdeas.map(x=>`<button type="button" class="idea-chip" onclick="pickReply(${x.i})">${safe(x.text)}</button>`).join('')}</div></div>`:''}<div class="chat-composer-row"><div class="chat-bar"><button type="button" class="chat-pose-btn" aria-expanded="${avatarOpen}" aria-label="Choose avatar (${safe(poseLabel(replyAvatar))})" onclick="toggleAvatarPicker()"><img src="${avatarPath(replyAvatar)}" alt=""><span class="chat-pose-chevron" aria-hidden="true"></span></button><div class="chat-input-wrap"><textarea id="reply-text" aria-label="Message for Vadu" maxlength="320" rows="1" placeholder="Message Vadu…" oninput="onReplyInput(this)">${safe(replyText)}</textarea><span class="chat-char-badge"${charLen>120?'':' hidden'}>${charLen}/160</span></div><button type="button" class="chat-ideas-btn" aria-expanded="${ideasOpen}" aria-label="Message ideas" onclick="toggleReplyIdeas()"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.8 4.4L18.2 9l-4.4 1.6L12 15l-1.8-4.4L5.8 9l4.4-1.6Z"/><path d="M5 17l.8 1.9L7.7 19.7l-1.9.8L5 22.4l-.8-1.9-1.9-.8 1.9-.8Z"/><path d="M19 14l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6Z"/></svg></button></div><button type="button" class="chat-send-btn${replyText.trim()?' ready':''}" aria-label="Send message (${charLen}/160)" onclick="sendReply(this)"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/></svg></button></div></div></section>`;
  }else{
    const checks=JSON.parse(Phone.checks()), jaanu=checks.mode==='jaanu';
    const last=d.seen?'Last update · '+date(d.seen)+' '+time(d.seen)+' IST':'Waiting for the first update';
    const items=[
      ['App notifications',checks.notifications,'Allow alerts and the live timer.',"Phone.openSettings('notifications')"],
      ['Live timer',checks.live,'Show the ongoing notification.',"Phone.openSettings('live')"],
      ...(jaanu?[['Finished-call alert',checks.finished,'Allow the finished-call sound.',"Phone.openSettings('finished')"]]:[]),
      ['Monitoring',checks.monitor&&!pairing,pairing?'Enter the pairing code to connect.':checks.paired?'Keep live updates running.':'Connect with the pairing code.',"reconnect()"],
      ['Battery optimization',checks.battery,checks.batteryExempt?'Exempt from Android battery optimization.':'Device-managed · Check your phone settings if updates are delayed.',"Phone.openSettings('battery')"],
      ['Background activity',!checks.restricted,checks.restricted?'Background activity is restricted.':'Android reports no restriction.',"Phone.openSettings('app')"]
    ];
    const issues=items.filter(x=>!x[1]), row=([title,ok,note,action])=>`<button class="setting-row" onclick="${action}"><span>${title}<small>${note}</small></span><b class="${ok?'good':'attention'}">${title==='Battery optimization'&&ok?(checks.batteryExempt?'Exempt':'Device-managed'):(ok?'On':'Review')}</b></button>`;
    const toggle=(key,title,note)=>`<label class="setting-row" data-tour="toggle-${key}"><span>${title}<small>${note}</small></span><input type="checkbox" onchange="Phone.toggle('${key}',this.checked)" ${Phone.enabled(key)?'checked':''}></label>`;
    html=heading('Settings','Make Cadence yours');
    if(issues.length&&!checks.hideChecklistReminder)html+=`<aside class="notice"><div><b>Some settings need attention</b><small>${issues.length} ${issues.length===1?'item':'items'} to review for reliable updates.</small></div><div class="notice-actions"><button onclick="openChecklist()">Review</button><button onclick="Phone.dismissChecklist();draw()">Don’t remind again</button></div></aside>`;
    html+=`<div class="group-title">YOUR MODE</div><section class="settings-group mode-group"><button class="setting-row mode-choice" aria-pressed="${!jaanu}" onclick="changeMode('vadu',this)"><img class="mode-avatar" src="avatars/vadu_corner.svg" alt=""><span>Vadu<small>Current Cadence colors · PC call alerts</small></span><i class="mode-radio" aria-hidden="true"></i></button><button class="setting-row mode-choice" aria-pressed="${jaanu}" onclick="changeMode('jaanu',this)"><img class="mode-avatar" src="avatars/jaanu_corner.svg" alt=""><span>Jaanu<small>Pastel colors · Updates about Vadu</small></span><i class="mode-radio" aria-hidden="true"></i></button></section>`;
    html+=`<div class="group-title">CONNECTION</div><section class="settings-group"><details ${checklistOpen?'open':''} ontoggle="checklistOpen=this.open"><summary><span>Connection & notifications<small>${issues.length?issues.length+' to review':'All checks complete'} · ${last}</small></span><b><span class="settings-indicator is-down" aria-hidden="true"></span></b></summary>${issues.length?issues.map(row).join(''):'<div class="setting-empty">No settings need attention.</div>'}${items.filter(x=>x[1]).length?`<div class="setting-subtitle">READY</div>${items.filter(x=>x[1]).map(row).join('')}`:''}</details><button class="setting-row" onclick="reconnect()"><span>Connection<small>${status}</small></span><b>Reconnect</b></button>${pairing?pairForm():''}${Phone.enabled('run')?'<button class="setting-row" onclick="Phone.stop()"><span>Live updates</span><b>Pause</b></button>':''}</section>`;
    html+='<div class="group-title">NOTIFICATIONS</div><section class="settings-group">';
    if(jaanu){
      html+=toggle('partnerMessages','Messages from Vadu','Get a notification when Vadu sends a note.')+toggle('free','Vadu is free','Alert when Vadu finishes and the portal is idle.')+toggle('begin','Vadu is on a call','When Vadu starts working.')+toggle('stream','Stream ended','Vadu may still be working.')+toggle('reminder','Next-call reminder','Up to five minutes before the next call.')+toggle('plans','Time together','When at least an hour remains before the next known call.')+toggle('goodnight','Shift ended','Notify once when shift ends that Vadu is probably sleeping.')+toggle('rotation','Rotate messages','Use your chosen messages for finished-call alerts.');
    }else html+='<div class="setting-copy">Cadence alerts you when a call appears on the PC or work begins. Free-time and romantic alerts are off in Vadu mode.</div>';
    html+=`<label class="setting-row"><span>Quiet hours<small>Mute call alerts during these hours in this phone’s local time.</small></span><input type="checkbox" ${checks.quiet?'checked':''} onchange="saveQuiet(this.checked)"></label><div class="setting-row quiet-row"><span>From <input class="time-input" id="quiet-start" type="time" value="${checks.quietStart}" onchange="saveQuiet(${checks.quiet})"></span><span>Until <input class="time-input" id="quiet-end" type="time" value="${checks.quietEnd}" onchange="saveQuiet(${checks.quiet})"></span></div></section>`;
    if(jaanu)html+=`<div class="group-title">PERSONAL TOUCHES</div><section class="settings-group"><button class="setting-row" onclick="editStartMessage()"><span>Call-start message</span><b>Edit</b></button><button class="setting-row" onclick="editMessage()"><span>Finished-call message</span><b>Edit</b></button><button class="setting-row" onclick="editRotation()"><span>Rotating messages</span><b>Edit</b></button><label class="setting-row"><span>Heart on widget<small>Show a heart when Vadu is free.</small></span><input type="checkbox" ${checks.heart?'checked':''} onchange="Phone.heart(this.checked)"></label><div class="setting-row"><span>Call alert sound<small class="sound-selected">${soundThumb(Phone.soundLabel())}${safe(Phone.soundLabel())}</small><button class="link" onclick="toggleSoundList()">Choose sound</button></span><button class="sound" aria-label="Listen to finished alert" onclick="previewSound(this)"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" fill="currentColor"/></svg></button></div>${soundOpen?`<div class="sound-list">${['Well well well','Mmm yapaapaa','Muhehehe','Uiiiaauuuiaaii'].map((name,i)=>`<button class="setting-row" onclick="Phone.selectBuiltin(${i});draw()"><span class="sound-option">${soundThumb(name)}${name}</span><b><span class="settings-indicator ${Phone.soundLabel()===name?'is-selected':''}" aria-hidden="true"></span></b></button>`).join('')}<button class="setting-row" onclick="Phone.chooseSound()"><span>Choose MP3 or OGG from phone</span></button></div>`:''}</section>`;
    if(jaanu)html+=`<div class="group-title">APPEARANCE</div><section class="settings-group"><label class="setting-row"><span>Gradients<small>Blend the palette colors across surfaces.</small></span><input type="checkbox" ${Phone.gradients()?'checked':''} onchange="toggleGradients(this.checked,this)"></label><div class="pastel-palette">${[['rainbow','Pastel Rainbow Fantasy'],['dreams','Pastel Dreams'],['lavender','Lavender Dream'],['cucumber','Cucumber Crush']].map(([key,name])=>`<button class="pastel-choice" data-palette="${key}" aria-pressed="${!Phone.jaanuClassic()&&Phone.jaanuTheme()===key}" onclick="changePastel(this.dataset.palette,this)"><span class="palette-preview" style="background:${themeStripe(key)}"></span><span>${name}</span><b><span class="settings-indicator ${!Phone.jaanuClassic()&&Phone.jaanuTheme()===key?'is-selected':''}" aria-hidden="true"></span></b></button>`).join('')}</div><div class="setting-subtitle">CADENCE THEMES · GRADIENTS</div><div class="pastel-palette">${[['spectrum','Spectrum'],['aurora','Aurora'],['ember','Ember'],['lagoon','Lagoon']].map(([key,name])=>`<button class="pastel-choice classic-choice" data-palette="${key}" aria-pressed="${Phone.jaanuClassic()===key}" onclick="changeClassic(this.dataset.palette,this)"><span class="palette-preview" style="background:${themeStripe(key)}"></span><span>${name}</span><b><span class="settings-indicator ${Phone.jaanuClassic()===key?'is-selected':''}" aria-hidden="true"></span></b></button>`).join('')}</div></section>`;
    if(!jaanu)html+=`<div class="group-title">APPEARANCE</div><section class="settings-group"><div class="palette">${['Spectrum','Aurora','Ember','Lagoon'].map(name=>{const key=name.toLowerCase();return `<button data-theme="${key}" aria-pressed="${Phone.theme()===key}" onclick="changeTheme(this.dataset.theme,this)"><i style="background:${themeStripe(key)}"></i>${name}</button>`;}).join('')}</div></section>`;
    html+='<div class="group-title">APP</div><section class="settings-group"><button class="setting-row" onclick="Phone.updates()"><span>Check for updates</span></button></section>';
    const fragment=document.createElement('div');fragment.innerHTML=html;
    const groups={};fragment.querySelectorAll('.group-title').forEach(title=>{groups[title.textContent]=title.nextElementSibling.outerHTML;});
    const notice=fragment.querySelector('.notice')?.outerHTML||'';
    groups.APP=(groups.APP||'').replace('</section>','<button class="setting-row" onclick="startTour()"><span>Show app tour<small>Explore your Cadence features</small></span><b><span class="settings-indicator is-next" aria-hidden="true"></span></b></button></section>');
    const nav=[['YOUR MODE','Mode','◉','#a98ad4'],['CONNECTION','Connection & notifications','⌁','#70a4e8'],['NOTIFICATIONS','Notifications','●','#ec8eaa'],...(jaanu?[['PERSONAL TOUCHES','Personal touches','♥','#df9ab7']]:[]),['APPEARANCE','Appearance','◐','#bea6e8'],['APP','About & updates','▤','#93b5ac']];
    const icons={
      'YOUR MODE':'<circle cx="12" cy="8" r="3.2"/><path d="M5 20c.5-4 3-6 7-6s6.5 2 7 6"/>',
      'CONNECTION':'<path d="M4 9a12 12 0 0 1 16 0M7 12a7 7 0 0 1 10 0M10 15a3 3 0 0 1 4 0"/><circle cx="12" cy="19" r="1"/>',
      'NOTIFICATIONS':'<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20h4"/>',
      'PERSONAL TOUCHES':'<path d="M12 20S3 15 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6-9 11-9 11z"/>',
      'APPEARANCE':'<circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16z"/>',
      'APP':'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h8M8 15h5"/>'
    };
    const menu=([key,name,icon,color])=>`<details class="settings-disclosure" data-setting="${key}" ${settingsPage===key?'open':''} ><summary class="setting-row menu-row"><span><i class="settings-icon" style="--icon:${color}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg></i>${name}</span><b><span class="settings-indicator is-down" aria-hidden="true"></span></b></summary><div class="disclosure-content">${groups[key]||''}</div></details>`;
    html=heading('Settings','')+notice+`<section class="settings-group settings-menu">${nav.slice(0,2).map(menu).join('')}</section><section class="settings-group settings-menu">${nav.slice(2,5).map(menu).join('')}</section>`+(nav.length>5?`<section class="settings-group settings-menu">${nav.slice(5).map(menu).join('')}</section>`:'');


  }
  if(previous!==html){
    const prevScroller=main.querySelector('.chat-scroll');
    const wasAtBottom=!prevScroller||(prevScroller.scrollHeight-prevScroller.scrollTop-prevScroller.clientHeight<64);
    const prevTop=prevScroller?prevScroller.scrollTop:0;
    const prevCount=prevScroller?prevScroller.querySelectorAll('[data-msg-id]').length:0;
    const fresh=document.createElement('main');
    fresh.className=main.className;
    fresh.innerHTML=html;
    reconcile(main,fresh);
    previous=html;
    const nextScroller=main.querySelector('.chat-scroll');
    if(nextScroller){
      const nextCount=nextScroller.querySelectorAll('[data-msg-id]').length;
      if(chatForceScrollBottom || (nextCount>prevCount && wasAtBottom)){
        nextScroller.scrollTop=nextScroller.scrollHeight;
        chatForceScrollBottom=false;
      }else{
        nextScroller.scrollTop=prevTop;
      }
    }
  }
  if(document.querySelector('#cadence-tour'))positionTourSpotlight();
}
function saveLeaveAdmin(){const field=document.querySelector('#leave-admin-code');if(field)Phone.setAdminCode(field.value);draw();}
function saveLeave(){
  const day=document.querySelector('#leave-day'),type=document.querySelector('#leave-type'),note=document.querySelector('#leave-note');
  if(day&&type&&note){Phone.addLeave(day.value,type.value,note.value);draw();}
}
function submitPair(){const input=document.querySelector('#pair-code');if(input)Phone.submitPair(input.value);draw();}
function reconnect(){Phone.resume();draw();}
function animateDetails(details,targetOpen,done){
  if(!details)return done?.();
  if(details.dataset.animating==='yes'){
    details.getAnimations().forEach(a=>a.cancel());
  }
  const summary=details.querySelector(':scope > summary');
  if(!summary||reduced.matches){
    details.open=targetOpen;
    return done?.();
  }
  const start=details.offsetHeight;
  details.open=targetOpen;
  const end=details.offsetHeight;
  if(!targetOpen)details.open=true;
  details.dataset.animating='yes';
  details.style.overflow='hidden';
  const content=[...details.children].filter(el=>el!==summary);
  content.forEach(el=>{
    el.getAnimations().forEach(a=>a.cancel());
    el.animate(
      targetOpen?[{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'translateY(0)'}]:[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-4px)'}],
      {duration:targetOpen?260:190,easing:targetOpen?'cubic-bezier(.16,1,.3,1)':'cubic-bezier(.4,0,1,1)'}
    );
  });
  const anim=details.animate([{height:start+'px'},{height:end+'px'}],{duration:targetOpen?280:220,easing:targetOpen?'cubic-bezier(.16,1,.3,1)':'cubic-bezier(.4,0,1,1)'});
  anim.onfinish=()=>{
    details.open=targetOpen;
    delete details.dataset.animating;
    details.style.overflow='';
    done?.();
  };
  anim.oncancel=()=>{
    delete details.dataset.animating;
    details.style.overflow='';
  };
}
document.addEventListener('click',event=>{
  const summary=event.target.closest('summary');
  const details=summary && summary.parentElement;
  if(!details || !(details.classList.contains('settings-disclosure')||details.classList.contains('leave-month')||details.classList.contains('leave-picker')||details.parentElement?.classList.contains('settings-group')))return;
  event.preventDefault();
  if(details.dataset.animating==='yes')return;
  const open=details.open;
  if(details.classList.contains('settings-disclosure')){
    if(!open)document.querySelectorAll('.settings-disclosure[open]').forEach(other=>{if(other!==details)animateDetails(other,false);});
    settingsPage=open?'':details.dataset.setting;
  }
  if(details.parentElement?.classList.contains('settings-group')&&!details.classList.contains('settings-disclosure'))checklistOpen=!open;
  animateDetails(details,!open);
});
function animatePanelOpen(selector){
  if(reduced.matches)return;
  const el=document.querySelector(selector);
  if(!el)return;
  el.getAnimations().forEach(a=>a.cancel());
  const end=el.scrollHeight;
  el.dataset.animating='yes';
  el.style.overflow='hidden';
  const anim=el.animate(
    [{height:'0px',opacity:0,transform:'translateY(-6px)'},{height:end+'px',opacity:1,transform:'translateY(0)'}],
    {duration:260,easing:'cubic-bezier(.16,1,.3,1)'}
  );
  anim.onfinish=()=>{delete el.dataset.animating;el.style.overflow='';};
  anim.oncancel=()=>{delete el.dataset.animating;el.style.overflow='';};
}
function animatePanelClose(selector,done){
  const el=document.querySelector(selector);
  if(!el||reduced.matches)return done();
  if(el.dataset.animating==='collapse')return;
  el.getAnimations().forEach(a=>a.cancel());
  const start=el.offsetHeight;
  el.dataset.animating='collapse';
  el.style.overflow='hidden';
  const anim=el.animate(
    [{height:start+'px',opacity:1,transform:'translateY(0)'},{height:'0px',opacity:0,transform:'translateY(-4px)'}],
    {duration:200,easing:'cubic-bezier(.4,0,1,1)'}
  );
  anim.onfinish=()=>{delete el.dataset.animating;el.style.overflow='';done();};
  anim.oncancel=()=>{delete el.dataset.animating;el.style.overflow='';};
}
function dismissNoteAnimated(btn,id){
  const item=btn?.closest('.partner-note-item');
  if(!item||reduced.matches)return dismissMacNote(id);
  if(item.dataset.animating==='collapse')return;
  item.dataset.animating='collapse';
  const h=item.offsetHeight;
  const anim=item.animate(
    [{height:h+'px',opacity:1,transform:'translateX(0)',paddingTop:'10px',paddingBottom:'10px'},{height:'0px',opacity:0,transform:'translateX(16px)',paddingTop:'0px',paddingBottom:'0px'}],
    {duration:220,easing:'cubic-bezier(.4,0,1,1)'}
  );
  anim.onfinish=()=>{delete item.dataset.animating;dismissMacNote(id);};
  anim.oncancel=()=>{delete item.dataset.animating;dismissMacNote(id);};
}
function toggleAvatarPicker(){
  if(avatarOpen){animatePanelClose('.avatar-popover',()=>{avatarOpen=false;draw();});return;}
  ideasOpen=false;avatarOpen=true;draw();animatePanelOpen('.avatar-popover');
}
function toggleReplyIdeas(){
  if(ideasOpen){animatePanelClose('.ideas-popover',()=>{ideasOpen=false;draw();});return;}
  avatarOpen=false;ideasOpen=true;draw();animatePanelOpen('.ideas-popover');
}
function selectAvatarPose(pose){
  replyAvatar=pose;
  if(!avatarOpen){draw();return;}
  animatePanelClose('.avatar-popover',()=>{
    avatarOpen=false;draw();
    if(!reduced.matches)document.querySelector('.chat-pose-btn img')?.animate([{transform:'scale(.82)',opacity:.6},{transform:'scale(1)',opacity:1}],{duration:240,easing:'cubic-bezier(.16,1,.3,1)'});
  });
}
function setReplyCategory(cat){
  if(replyCategory===cat)return;
  replyCategory=cat;draw();
  if(!reduced.matches)document.querySelector('.ideas-row')?.animate([{opacity:.35,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:200,easing:'cubic-bezier(.16,1,.3,1)'});
}
function toggleSoundList(){
  if(soundOpen){animatePanelClose('.sound-list',()=>{soundOpen=false;draw();});return;}
  soundOpen=true;draw();animatePanelOpen('.sound-list');
}
function previewSound(btn){
  Phone.listen();
  if(btn&&!reduced.matches){
    btn.animate([{transform:'scale(.9)'},{transform:'scale(1.07)'},{transform:'scale(1)'}],{duration:320,easing:'cubic-bezier(.16,1,.3,1)'});
    btn.querySelector('svg')?.animate([{transform:'scale(.85)'},{transform:'scale(1.15)'},{transform:'scale(1)'}],{duration:320,easing:'cubic-bezier(.16,1,.3,1)'});
  }
}
function runThemeTransition(apply,el){
  if(!document.startViewTransition||reduced.matches)return apply();
  const rect=el?.getBoundingClientRect?.();
  const x=rect?rect.left+rect.width/2:innerWidth/2;
  const y=rect?rect.top+rect.height/2:innerHeight/2;
  const r=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
  document.documentElement.dataset.dir='theme';
  const vt=document.startViewTransition(apply);
  vt.ready?.then(()=>{
    document.documentElement.animate(
      {clipPath:[`circle(0px at ${x}px ${y}px)`,`circle(${r}px at ${x}px ${y}px)`]},
      {duration:480,easing:'cubic-bezier(.16,1,.3,1)',pseudoElement:'::view-transition-new(root)'}
    );
  }).catch(()=>{});
  vt.finished?.finally(()=>{if(document.documentElement.dataset.dir==='theme')delete document.documentElement.dataset.dir;}).catch(()=>{});
}
function openChecklist(){settingsPage='CONNECTION';checklistOpen=true;draw();document.querySelector('.settings-disclosure[open]')?.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'start'});}
function settingsNavigate(page){settingsPage=page;draw();window.scrollTo(0,0);}
function changeMode(mode,el){if(Phone.mode()===mode)return;if(document.querySelector('#cadence-tour'))endTour(true);runThemeTransition(()=>{Phone.setMode(mode);vaduDashForceRender=true;previous='';moveIndicator();draw();},el);maybeTour();}
function changePastel(name,el){runThemeTransition(()=>{Phone.setJaanuClassic('');Phone.applyJaanuTheme(name);draw();},el);}
function changeClassic(name,el){runThemeTransition(()=>{Phone.setJaanuClassic(name);Phone.setGradients(true);draw();},el);}
function toggleGradients(enabled,el){runThemeTransition(()=>{Phone.setGradients(enabled);draw();},el);}
function saveQuiet(enabled){Phone.quiet(enabled,document.querySelector('#quiet-start').value,document.querySelector('#quiet-end').value);draw();}
function editRotation(){openMessageEditor('rotation');}
function editStartMessage(){openMessageEditor('start');}
function editMessage(){openMessageEditor('finished');}
function openMessageEditor(kind){
 const c=JSON.parse(Phone.checks()), rotation=kind==='rotation';
 const title=rotation?'Rotating messages':kind==='start'?'Call-start message':'Finished-call message';
 const value=rotation?c.rotationMessages:kind==='start'?c.startMessage:c.message;
 document.querySelector('#message-editor')?.remove();
 const overlay=document.createElement('div');overlay.id='message-editor';overlay.className='message-editor-overlay';
 overlay.innerHTML='<div class="message-editor" role="dialog" aria-modal="true" aria-labelledby="message-editor-title"><div class="message-editor-head"><h2 id="message-editor-title"></h2><button type="button" class="message-editor-close" aria-label="Close">×</button></div><p></p><textarea aria-label="Message" spellcheck="true"></textarea><div class="message-editor-actions"><button type="button" class="message-editor-cancel">Cancel</button><button type="button" class="message-editor-save">Save</button></div></div>';
 overlay.querySelector('h2').textContent=title;overlay.querySelector('p').textContent=rotation?'One message per line. Cadence rotates through them when Vadu is free.':'Choose the text you want to see in the notification.';
 const field=overlay.querySelector('textarea');field.value=value||'';field.rows=rotation?4:2;field.maxLength=rotation?1200:120;field.addEventListener('input',()=>{if(!rotation)field.value=Array.from(field.value).slice(0,60).join('')});
 const dismiss=()=>{
   if(overlay.dataset.closing==='yes')return;
   if(reduced.matches){overlay.remove();return;}
   overlay.dataset.closing='yes';
   overlay.querySelector('.message-editor')?.animate([{opacity:1,transform:'translateY(0) scale(1)'},{opacity:0,transform:'translateY(10px) scale(.97)'}],{duration:180,easing:'cubic-bezier(.4,0,1,1)',fill:'forwards'});
   const out=overlay.animate([{opacity:1},{opacity:0}],{duration:180,easing:'cubic-bezier(.4,0,1,1)',fill:'forwards'});
   out.onfinish=()=>overlay.remove();
 };
 overlay.querySelector('.message-editor-close').onclick=dismiss;overlay.querySelector('.message-editor-cancel').onclick=dismiss;overlay.onclick=e=>{if(e.target===overlay)dismiss()};
 overlay.querySelector('.message-editor-save').onclick=()=>{if(rotation)Phone.rotationMessages(field.value);else if(kind==='start')Phone.startMessage(field.value);else Phone.message(field.value);dismiss();draw()};
 document.body.appendChild(overlay);field.focus();
}
function changeTheme(name,el){
  if(Phone.theme()===name)return;
  runThemeTransition(()=>{Phone.applyTheme(name);draw();},el);
}
function select(i,instant){
  syncTabChrome();
  const target=typeof i==='number'?(tabs[i]?.dataset.tab||'overview'):i;
  const changed=tab!==target, direction=instant?0:Math.sign(tabIndex(target)-tabIndex(tab));
  tab=target;
  vaduDashForceRender=true;
  if(tab==='chat'){
    chatForceScrollBottom=true;
    updateChatBadge(0);
    try{
      const d=JSON.parse(Phone.data());
      const today=ensureChatDay(Date.now());
      const maxAt=collectChatMessages(d,today).reduce((acc,m)=>m.from==='vadu'&&m.at>acc?m.at:acc,0);
      if(maxAt>getChatSeenAt())setChatSeenAt(maxAt);
    }catch(e){}
  }
  moveIndicator();draw();
  if(tab!=='chat' && (!instant||changed))window.scrollTo(0,0);
  if(tab==='chat'){
    const sc=main.querySelector('.chat-scroll');
    if(sc)sc.scrollTop=sc.scrollHeight;
    chatForceScrollBottom=false;
  }
  const activePanel=(Phone.mode()==='vadu'&&tab!=='settings'&&vaduDashPanel&&!vaduDashPanel.hidden)?vaduDashPanel:main;
  if(direction&&!reduced.matches&&activePanel){
    activePanel.getAnimations().forEach(a=>a.cancel());
    activePanel.classList.remove('view-enter');void activePanel.offsetWidth;activePanel.classList.add('view-enter');
    const anim=activePanel.animate([{opacity:.15,transform:'translateX('+direction*18+'px)'},{opacity:1,transform:'translateX(0)'}],{duration:290,easing:'cubic-bezier(.16,1,.3,1)'});
    anim.onfinish=()=>activePanel.classList.remove('view-enter');
    anim.oncancel=()=>activePanel.classList.remove('view-enter');
  }
}
tabs.forEach(b=>b.onclick=()=>select(b.dataset.tab));
document.querySelector('.mark').onclick=()=>select('overview');
select('overview');setInterval(draw,1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)draw();});setTimeout(maybeTour,500);
window.refresh=draw;

document.addEventListener('click',e=>{
  if(tab!=='chat'||(!avatarOpen&&!ideasOpen))return;
  if(e.target.closest('.chat-composer'))return;
  if(avatarOpen)animatePanelClose('.avatar-popover',()=>{avatarOpen=false;draw();});
  if(ideasOpen)animatePanelClose('.ideas-popover',()=>{ideasOpen=false;draw();});
});

let chatSwipeStart=null;
function isHorizontalScroller(el){
  let cur=el;
  while(cur && cur!==document.body){
    if(cur.matches?.('input, textarea, select, [contenteditable="true"], .av-row, .ideas-row, .ideas-chips, .avatar-popover, .ideas-popover, .track, .phone-timeline .track'))return true;
    const cs=getComputedStyle(cur);
    if((cs.overflowX==='auto'||cs.overflowX==='scroll') && cur.scrollWidth>cur.clientWidth+4)return true;
    cur=cur.parentElement;
  }
  return false;
}
document.addEventListener('touchstart',e=>{
  chatSwipeStart=null;
  if(Phone.mode()!=='jaanu')return;
  if(tab!=='overview'&&tab!=='chat')return;
  if(settingsPage||document.querySelector('#cadence-tour, #message-editor'))return;
  if(e.touches.length!==1)return;
  if(isHorizontalScroller(e.target))return;
  chatSwipeStart={x:e.touches[0].clientX,y:e.touches[0].clientY};
},{passive:true});
document.addEventListener('touchmove',e=>{
  if(e.touches.length!==1)chatSwipeStart=null;
},{passive:true});
document.addEventListener('touchend',e=>{
  if(!chatSwipeStart||e.changedTouches.length!==1)return;
  const t=e.changedTouches[0];
  const dx=t.clientX-chatSwipeStart.x, dy=t.clientY-chatSwipeStart.y;
  chatSwipeStart=null;
  if(Phone.mode()!=='jaanu'||settingsPage)return;
  if(tab==='overview' && dx<-56 && Math.abs(dx)>Math.abs(dy)*1.4)select('chat');
  else if(tab==='chat' && dx>56 && Math.abs(dx)>Math.abs(dy)*1.4)select('overview');
},{passive:true});

function chooseLeaveType(type){
  selectedLeaveType=type;
  const picker=document.querySelector('.leave-picker');
  if(!picker){draw();return;}
  const label=picker.querySelector('summary span');
  if(label)label.textContent=type==='paid_leave'?'Paid leave':'Unpaid leave';
  picker.querySelectorAll('.leave-options button').forEach(b=>b.setAttribute('aria-pressed',b.getAttribute('onclick')?.includes(type)?'true':'false'));
  animateDetails(picker,false,draw);
}

function onReplyInput(el){
  const chars=Array.from(el.value);
  if(chars.length>160)el.value=chars.slice(0,160).join('');
  replyText=el.value;
  el.style.height='auto';
  el.style.height=Math.min(110,Math.max(34,el.scrollHeight))+'px';
  const len=Array.from(replyText).length;
  const sendBtn=document.querySelector('.chat-send-btn');
  if(sendBtn){
    sendBtn.classList.toggle('ready',!!replyText.trim());
    sendBtn.setAttribute('aria-label',`Send message (${len}/160)`);
  }
  const badge=document.querySelector('.chat-char-badge');
  if(badge){
    badge.hidden=len<=120;
    badge.textContent=len>120?`${len}/160`:'';
  }
}
function pickReply(i){
  replyText=replyPresets[i];
  const finish=()=>{
    ideasOpen=false;
    const t=document.querySelector('#reply-text');
    if(t){t.value=replyText;t.style.height='auto';t.style.height=Math.min(110,Math.max(34,t.scrollHeight))+'px';}
    document.querySelector('.chat-send-btn')?.classList.toggle('ready',!!replyText.trim());
    draw();
    if(!reduced.matches)document.querySelector('.chat-bar')?.animate([{transform:'scale(.99)',boxShadow:'0 0 0 2px var(--acc)'},{transform:'scale(1)',boxShadow:'0 0 0 0 transparent'}],{duration:320,easing:'cubic-bezier(.16,1,.3,1)'});
  };
  if(ideasOpen)animatePanelClose('.ideas-popover',finish);else finish();
}
function sendReply(btn){
  const t=document.querySelector('#reply-text');
  if(t)replyText=t.value;
  const trimmed=replyText.replace(/\r\n/g,'\n').replace(/\r/g,'\n').trim();
  if(Phone.sendReply(replyText,replyAvatar)){
    playChatMsgSound();
    const lastId=Phone.replyLastId()||('local-'+Date.now());
    const sent=readLocalJson('cadenceChatSent',[]);
    sent.push({id:lastId,text:trimmed,avatar:replyAvatar,at:Date.now()});
    writeLocalJson('cadenceChatSent',sent.slice(-200));
    replyText='';
    avatarOpen=false;ideasOpen=false;chatForceScrollBottom=true;
    if(t){t.value='';t.style.height='';}
  }
  if(btn&&!reduced.matches)btn.animate([{transform:'scale(.9)'},{transform:'scale(1.06)'},{transform:'scale(1)'}],{duration:260,easing:'cubic-bezier(.16,1,.3,1)'});
  draw();
}

const tourSteps={
 jaanu:[
  ['overview','Welcome, Jaanu 💜','See when Vadu is working, free, or expected to start his next call. All times are in IST.'],
  ['overview','Live timers','The stopwatch shows how long Vadu has been on a call or idle. When the stream ends, the estimate shows remaining work.'],
  ['overview','Timeline','Tap a segment to explore the calls and free time in this shift.'],
  ['history','History','See earlier calls and how long they lasted.'],
  ['leaves','Leaves','Explore Vadu’s leave balance, cycle and recorded leave.'],
  ['chat','Chat with Vadu 💬','Text Vadu like SMS with emoji and avatars, and see his replies right here. Today’s chat wipes automatically each day.'],
  ['settings','Alerts & connection','Check notification access, live timer access and battery status.','[data-setting="CONNECTION"] details'],
  ['settings','Finished-call alert','Choose whether finished-call alerts reach you, and whether Vadu’s messages notify you.','[data-setting="NOTIFICATIONS"] [data-tour="toggle-free"]'],
  ['settings','Sounds and messages','Preview the finished-call sound, add an MP3 or OGG, and edit the call and free messages.','[data-setting="PERSONAL TOUCHES"] .sound'],
  ['settings','Make it yours','Choose a pastel palette and turn gradients on or off. Add a Cadence widget from your home screen.','[data-setting="APPEARANCE"] .pastel-choice']
 ],
 vadu:[
  ['overview','Welcome, Vadu','Overview shows your live call or idle timer, next call and timeline in IST.'],
  ['calls','Calls','Review previous calls, search by company or ticker, and inspect durations.'],
  ['month','Month','Explore your monthly shift calendar and work hours.'],
  ['leave','Leave','See accrued leave and the cycle. Add leave from your phone after enabling editing with your private code.'],
  ['settings','Your alerts','Choose Vadu mode for PC call alerts and check connection, notification and battery status.','[data-setting="CONNECTION"] details'],
  ['settings','Call alerts','Call-start alerts are for Vadu mode. Free-time and romantic alerts belong to Jaanu mode.','[data-setting="NOTIFICATIONS"]'],
  ['settings','Themes and widgets','Choose your Cadence palette, then add a widget from your home screen.','[data-setting="APPEARANCE"] .palette'],
  ['overview','Chat from Jaanu 💌','Her messages arrive in your Mac HUD chat window like SMS. Reply there anytime.']
 ]
};
let tourIndex=0,tourMode='';
function maybeTour(){try{if(!localStorage.getItem('cadence-tour-v1-'+Phone.mode()))startTour()}catch(e){}}
function startTour(){tourReturnFocus=document.activeElement;tourMode=Phone.mode();tourIndex=0;renderTour()}
function findTourTarget(step){
 const title=step[1];
 if(step[3])return document.querySelector(step[3]);
 if(step[0]==='chat')return document.querySelector('nav button[data-tab="chat"]');
 if(title.includes('Timeline')||title.includes('timeline'))return document.querySelector('.track')||document.querySelector('.phone-timeline');
 if(title.includes('timer')||title.includes('timers'))return document.querySelector('.metric');
 return document.querySelector(`nav button[data-tab="${step[0]}"]`);
}
function positionTourSpotlight(){
 const el=document.querySelector('#cadence-tour');
 if(!el)return;
 const step=tourSteps[tourMode]?.[tourIndex];
 const target=step?findTourTarget(step):null;
 const card=el.querySelector('.tour-card');
 let spot=el.querySelector('.tour-spotlight');
 if(!target){spot?.remove();el.classList.remove('has-spotlight','tour-top');return;}
 const rect=target.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0){spot?.remove();el.classList.remove('has-spotlight','tour-top');return;}
 if(card){
  const cs=getComputedStyle(el);
  const padTop=parseFloat(cs.paddingTop)||20,padBottom=parseFloat(cs.paddingBottom)||24;
  const cardHeight=card.offsetHeight;
  const bottomClear=(innerHeight-padBottom-cardHeight)-rect.bottom;
  const topClear=rect.top-(padTop+cardHeight);
  el.classList.toggle('tour-top',bottomClear<12&&topClear>bottomClear);
 }
 const top=Math.max(4,rect.top-4),left=Math.max(4,rect.left-4);
 const right=Math.min(innerWidth-4,rect.right+4),bottom=Math.min(innerHeight-4,rect.bottom+4);
 const width=Math.max(0,right-left),height=Math.max(0,bottom-top);
 if(width<=0||height<=0){spot?.remove();el.classList.remove('has-spotlight');return;}
 if(!spot){spot=document.createElement('div');spot.className='tour-spotlight';el.prepend(spot);}
 spot.style.cssText=`top:${top}px;left:${left}px;width:${width}px;height:${height}px`;
 el.classList.add('has-spotlight');
}
function closeTour(){
 try{localStorage.setItem('cadence-tour-v1-'+tourMode,'done')}catch(e){}
 document.body.classList.remove('tour-active');
 const overlay=document.querySelector('#cadence-tour');
 if(tourKeyHandler){document.removeEventListener('keydown',tourKeyHandler);tourKeyHandler=null}
 if(tourResizeHandler){window.removeEventListener('resize',tourResizeHandler);tourResizeHandler=null}
 if(tourScrollHandler){window.removeEventListener('scroll',tourScrollHandler);tourScrollHandler=null}
 if(tourPopHandler){window.removeEventListener('popstate',tourPopHandler);tourPopHandler=null}
 if(tourStatePushed){tourStatePushed=false;history.back()}
 tourReturnFocus?.focus?.();tourReturnFocus=null
 if(overlay){
   if(reduced.matches){overlay.remove();return;}
   overlay.querySelector('.tour-card')?.animate([{opacity:1,transform:'translateY(0) scale(1)'},{opacity:0,transform:'translateY(10px) scale(.97)'}],{duration:180,easing:'cubic-bezier(.4,0,1,1)',fill:'forwards'});
   const out=overlay.animate([{opacity:1},{opacity:0}],{duration:180,easing:'cubic-bezier(.4,0,1,1)',fill:'forwards'});
   out.onfinish=()=>overlay.remove();
 }
}
function renderTour(dir=0){
 if(tourKeyHandler){document.removeEventListener('keydown',tourKeyHandler);tourKeyHandler=null}
 document.body.classList.add('tour-active');
 main.getAnimations?.().forEach(a=>a.cancel());
 document.querySelectorAll('details[data-animating]').forEach(d=>{d.getAnimations?.().forEach(a=>a.cancel());delete d.dataset.animating;d.style.overflow='';});
 const steps=tourSteps[tourMode],step=steps[tourIndex];
 settingsPage=step[3]?.includes('PERSONAL TOUCHES')?'PERSONAL TOUCHES':step[3]?.includes('NOTIFICATIONS')?'NOTIFICATIONS':step[3]?.includes('APPEARANCE')?'APPEARANCE':step[3]?.includes('CONNECTION')?'CONNECTION':'';
 select(step[0],true);
 const target=findTourTarget(step);
 if(target){
  if(target.closest('nav'))window.scrollTo(0,0);
  else target.scrollIntoView({block:'center',behavior:'instant'});
 }
 let el=document.querySelector('#cadence-tour');
 const isNew=!el;
 if(isNew){
  el=document.createElement('div');el.id='cadence-tour';el.className='tour-overlay';
  el.innerHTML='<div class="tour-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="tour-title"></div>';
  document.body.appendChild(el);
 }
 const card=el.querySelector('.tour-card');
 card.innerHTML=`<div class="tour-meta">${tourIndex+1} / ${steps.length}<button aria-label="Close tour" onclick="closeTour()">×</button></div><h2 id="tour-title">${safe(step[1])}</h2><p>${safe(step[2])}</p><div class="tour-actions"><button onclick="closeTour()">Skip</button>${tourIndex?'<button onclick="tourIndex--;renderTour(-1)">Back</button>':''}<button class="tour-next" onclick="${tourIndex===steps.length-1?'closeTour()':'tourIndex++;renderTour(1)'}">${tourIndex===steps.length-1?'Done':'Next'}</button></div>`;
 if(!isNew&&dir&&!reduced.matches){
  card.animate([{opacity:.35,transform:`translateX(${dir*14}px)`},{opacity:1,transform:'translateX(0)'}],{duration:220,easing:'cubic-bezier(.16,1,.3,1)'});
 }
 card.focus({preventScroll:true});
 positionTourSpotlight();
 tourKeyHandler=e=>{if(e.key==='Escape'||e.key==='Backspace'){e.preventDefault();closeTour();return}if(e.key==='Tab'){const f=[...el.querySelectorAll('button')],i=f.indexOf(document.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();f[f.length-1].focus()}else if(!e.shiftKey&&i===f.length-1){e.preventDefault();f[0].focus()}}};
 document.addEventListener('keydown',tourKeyHandler);
 if(!tourResizeHandler){tourResizeHandler=()=>positionTourSpotlight();window.addEventListener('resize',tourResizeHandler);}
 if(!tourScrollHandler){tourScrollHandler=()=>positionTourSpotlight();window.addEventListener('scroll',tourScrollHandler,{passive:true});}
 if(!tourStatePushed){history.pushState({cadenceTour:true},'','#tour');tourStatePushed=true;tourPopHandler=()=>{tourStatePushed=false;closeTour()};window.addEventListener('popstate',tourPopHandler,{once:true});}
}
