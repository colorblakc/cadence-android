const soundThumb=name=>name==='Well well well'?'<img class="sound-thumb" src="well-well-cat.png" alt="">':name==='Mmm yapaapaa'?'<img class="sound-thumb" src="yapaapaa-cat.png" alt="">':name==='Uiiiaauuuiaaii'?'<img class="sound-thumb" src="uii-cat.png" alt="">':name==='Muhehehe'?'<img class="sound-thumb" src="muhehe-cat.png" alt="">':'';
const themeColors={rainbow:['#ffadad','#ffd6a5','#fdffb6','#caffbf','#9bf6ff','#a0c4ff','#bdb2ff','#ffc6ff','#fffffc'],dreams:['#ff99c8','#fcf6bd','#d0f4de','#a9def9','#e4c1f9'],lavender:['#fdc5f5','#f7aef8','#b388eb','#8093f1','#72ddf7'],cucumber:['#f4ffbf','#eaffbf','#dfffbf','#bfffbf','#bfffdf','#bffff3','#bfffff','#bff3ff','#bfeaff'],spectrum:['#6ea8ff','#b49cff','#34c77b'],aurora:['#c98bff','#5fd4f0','#b5ef4a'],ember:['#ff8a3d','#ff5f57','#3ddc84'],lagoon:['#2dd4bf','#60a5fa','#a3e635']};
const themeStripe=key=>'linear-gradient(90deg,'+themeColors[key].map((color,i,all)=>color+' '+(100*i/all.length)+'% '+(100*(i+1)/all.length)+'%').join(',')+')';
let replyText='',replyCategory='love',replyAvatar='booth_heart',avatarOpen=false,ideasOpen=false;
let quoteReply=null,chatMenuMsgId='',chatMenuBelow=false,localReactions={};
let chatBootstrapped=false,chatUnreadCount=0,chatForceScrollBottom=false;
const CHAT_REACTIONS=['❤️','🫶','🥺','😘','😂','🫂'];
function haptic(kind){
  try{if(typeof Phone!=='undefined'&&typeof Phone.haptic==='function')Phone.haptic(kind||'light');}catch(e){}
}
function normalizeReplyTo(raw){
  let obj=raw;
  if(typeof obj==='string'&&obj.trim().startsWith('{')){
    try{obj=JSON.parse(obj);}catch(e){obj=null;}
  }
  if(!obj||typeof obj!=='object'||typeof obj.text!=='string')return null;
  const text=obj.text.trim();
  if(!text)return null;
  const from=obj.from==='vadu'||obj.from==='jaanu'?obj.from:(obj.from?String(obj.from):'');
  return{id:String(obj.id||''),from,text:text.slice(0,200)};
}
function saveChatDraft(){
  try{
    if(replyText)localStorage.setItem('cadenceChatDraft',replyText);
    else localStorage.removeItem('cadenceChatDraft');
    localStorage.setItem('cadenceChatAvatar',replyAvatar);
    if(quoteReply)localStorage.setItem('cadenceChatQuote',JSON.stringify(quoteReply));
    else localStorage.removeItem('cadenceChatQuote');
  }catch(e){}
}
function restoreChatDraft(){
  try{
    const savedDraft=localStorage.getItem('cadenceChatDraft');
    if(typeof savedDraft==='string'&&savedDraft)replyText=Array.from(savedDraft).slice(0,160).join('');
    const savedAv=localStorage.getItem('cadenceChatAvatar');
    if(savedAv&&avatarPoses.includes(savedAv))replyAvatar=savedAv;
    const savedQuote=readLocalJson('cadenceChatQuote',null);
    if(savedQuote){
      const curDay=String(shift(Date.now()));
      const savedDay=localStorage.getItem('cadenceChatDay')||'';
      if(savedDay&&savedDay!==curDay)localStorage.removeItem('cadenceChatQuote');
      else quoteReply=normalizeReplyTo(savedQuote);
    }
  }catch(e){}
}
let vaduDashForceRender=false,vaduLastTab='',vaduLastCommand='',vaduLastDataJson='';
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
/* Poses, ids and emoji come from messages: a pose must be a known one, and handlers read the rest from data attributes. */
const posePath=(who,p)=>{const pose=avatarPoses.includes(p)?p:'booth_heart';return 'avatars/'+who+'_'+pose+(pose.startsWith('booth_')?'.png':'.svg');};
const vaduAvatarPath=p=>posePath('vadu',p), avatarPath=p=>posePath('jaanu',p);
const msgIdOf=el=>el.closest('[data-msg-id]').dataset.msgId;
function readLocalJson(key,fallback){try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fallback;}catch(e){return fallback;}}
function writeLocalJson(key,val){try{localStorage.setItem(key,JSON.stringify(val));}catch(e){}}
/* How far this phone has read, kept apart for each side. Vadu's mark never leaves the phone. */
const chatSeenKey=()=>modeNow()==='vadu'?'cadenceVaduChatSeenAt':'cadenceChatSeenAt', otherSide={vadu:'jaanu',jaanu:'vadu'}, sideName={vadu:'Vadu',jaanu:'Jaanu'};
function getChatSeenAt(){try{return Number(localStorage.getItem(chatSeenKey())||0)||0;}catch(e){return 0;}}
function setChatSeenAt(ts){try{localStorage.setItem(chatSeenKey(),String(Number(ts)||0));}catch(e){}}
function markChatSeen(msgs,mode){
  const newest=msgs.reduce((acc,m)=>m.from===otherSide[mode]&&m.at>acc?m.at:acc,0);
  if(newest>getChatSeenAt())setChatSeenAt(newest);
}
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
      localStorage.removeItem('cadenceChatQuote');
      localStorage.setItem('cadenceChatSeenAt','0');
    }catch(e){}
    sentSeenMacNotes.clear();
    quoteReply=null;
    chatMenuMsgId='';
    chatMenuBelow=false;
    localReactions={};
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
const main=document.querySelector('main'), navEl=document.querySelector('nav.c-nav'), vaduDashPanel=document.getElementById('vaduDashPanel'), root=document.documentElement;
/* The bottom bar of each phone: [tab, word, icon]. Settings opens from the gear and has no tab. */
const PAGES={
  vadu:[
    ['overview','Tonight','<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>'],
    ['calls','Calls','<path d="M5 9v6M9.7 5v14M14.3 8v8M19 10.5v3"/>'],
    ['month','Month','<rect x="4" y="5" width="16" height="15" rx="3.5"/><path d="M4 10h16M9 3v4M15 3v4"/>'],
    ['season','Season','<path d="M5 21V4M5 5h12l-2.6 3.7L17 12.5H5"/>'],
    ['leave','Leave','<path d="M12 21V11M4 12a8 8 0 0 1 16 0Z"/>']],
  jaanu:[
    ['overview','Now','<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z"/>'],
    ['chat','Chat','<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5l1.4-4.3A7.5 7.5 0 1 1 20 11.5Z"/>'],
    ['history','History','<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>'],
    ['leaves','Leaves','<path d="M12 21V11M4 12a8 8 0 0 1 16 0Z"/>']]
};
let tabs=[];
let tab='overview', previous='', checklistOpen=false, settingsPage='', soundOpen=false, selectedInterval='', tourReturnFocus=null,tourKeyHandler=null,tourPopHandler=null,tourResizeHandler=null,tourScrollHandler=null,tourStatePushed=false,tabTransitionUntil=0,deferredDrawTimer=null;
const day=86400000;
const safe=x=>String(x||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ist=(t,opts)=>new Date(t).toLocaleString('en-US',{timeZone:'Asia/Kolkata',...opts});
const time=t=>ist(t,{hour:'numeric',minute:'2-digit',hour12:true});
const shift=t=>Math.floor((t+1800000)/day);
const date=t=>ist(t,{weekday:'short',day:'numeric',month:'short'});
// Keep touch targets, focus, scroll offsets and animated controls alive between ticks.
function reconcile(node,fresh){
  if(node.nodeType===3){
    if(node.nodeValue!==fresh.nodeValue)node.nodeValue=fresh.nodeValue;
    return;
  }
  if(node.dataset?.animating==='collapse')return;
  const animating=node.dataset?.animating==='yes';
  const protectedAttr=name=>(animating && (name==='open'||name==='style'||name==='data-animating')) || (name==='value' && node===document.activeElement) || (name==='style' && node.id==='reply-text'); // the message box's height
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
/* When the chat list changes height (keyboard, bottom bar, composer) the newest message stays in view,
   or else the lowest line that was on screen. */
const chatPlace={list:null,height:0,all:0,bottom:0,atEnd:true}, chatResize=new ResizeObserver(keepChatPlace);
function noteChatPlace(){
  const {list,height,all}=chatPlace, h=list?.clientHeight;
  if(!h||h!==height||list.scrollHeight!==all)return; // hidden, or resized or re-padded and keepChatPlace has yet to run
  chatPlace.bottom=list.scrollTop+h;
  chatPlace.atEnd=all-chatPlace.bottom<64;
}
function keepChatPlace(){
  const {list,height,all,bottom,atEnd}=chatPlace, h=list?.clientHeight;
  if(!h||h===height&&list.scrollHeight===all)return;
  Object.assign(chatPlace,{height:h,all:list.scrollHeight});
  if(!height)return;
  // The room under the messages can change without the height, as when the keyboard's class arrives after the resize.
  if(atEnd&&(h!==height||!chatMenuMsgId))list.scrollTop=list.scrollHeight;
  else if(h!==height)list.scrollTop=bottom-h;
}
function watchChat(list){
  if(list!==chatPlace.list){
    chatResize.disconnect();
    Object.assign(chatPlace,{list,height:0});
    if(list)chatResize.observe(list);
  }
  if(!list)return;
  keepChatPlace();
  noteChatPlace();
}
document.addEventListener('scroll',e=>{if(e.target===chatPlace.list)noteChatPlace();},{capture:true,passive:true});
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const tabIndex=name=>{const i=tabs.findIndex(b=>b.dataset.tab===name);return i<0?tabs.length:i;};
const modeNow=()=>Phone.mode()==='vadu'?'vadu':'jaanu';
function renderModeTabs(mode){
  if(navEl.dataset.mode===mode)return;
  navEl.dataset.mode=mode;
  navEl.innerHTML=PAGES[mode].map(([id,word,icon])=>`<button data-tab="${id}" aria-selected="false"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg><span>${word}</span><i class="c-dot" hidden></i></button>`).join('');
  tabs=[...navEl.querySelectorAll('button[data-tab]')];
  tabs.forEach(b=>{b.onclick=()=>select(b.dataset.tab);});
}
function updateChatBadge(count){
  const n=Math.max(0,Number(count)||0), label=n>99?'99+':n?String(n):'';
  chatUnreadCount=n;
  const button=tabs.find(b=>b.dataset.tab==='chat'), dot=button?.querySelector('.c-dot');
  if(!dot)return;
  dot.hidden=!n;
  if(dot.textContent!==label)dot.textContent=label;
  button.setAttribute('aria-label',n?`Chat, ${label} unread`:'Chat');
}
function syncTabChrome(){
  const mode=modeNow();
  renderModeTabs(mode);
  if(tab!=='settings'&&tab!=='chat'&&!tabs.some(b=>b.dataset.tab===tab))tab='overview'; // both phones have a chat, Vadu's without a tab
  tabs.forEach(b=>{
    const on=b.dataset.tab===tab;
    b.setAttribute('aria-selected',String(on)); // for the stylesheet; screen readers read aria-current
    if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  updateChatBadge(chatUnreadCount);
  main.classList.toggle('chat-full',tab==='chat');
  document.body.dataset.tab=tab;
}
let now;
/* Tonight's messages for the phone of `me`. Vadu's phone only knows what the Mac sends; Jaanu's also has what it sent itself. */
function collectChatMessages(d,todayShift,me){
  const byId=new Map();
  const addServed=(list,from,state)=>{
    for(const m of Array.isArray(list)?list:[]){
      if(!m||typeof m.id!=='string'||typeof m.text!=='string'||!m.text.trim())continue;
      const at=Number(m.at)||0;
      if(at<=0||at>now+300000||shift(at)!==todayShift)continue;
      byId.set(m.id,{id:m.id,from,text:m.text,at,avatar:m.avatar||'booth_heart',state:state(m.id),replyTo:normalizeReplyTo(m.replyTo)});
    }
  };
  const inOrder=()=>[...byId.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
  if(me==='vadu'){
    const told=Array.isArray(d.macReplyReceipts)?d.macReplyReceipts:null, has=(id,status)=>told.some(r=>r&&r.id===id&&r.status===status);
    addServed(d.replies,'jaanu',()=>'ok');
    addServed(d.macReplies,'vadu',id=>!told?'':has(id,'seen')?'Read by Jaanu':has(id,'delivered')?'Delivered':'Sent'); // an older Mac sends no receipts
    return inOrder();
  }
  addServed(d.macReplies,'vadu',()=>'ok');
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
    const replyTo=normalizeReplyTo(item.replyTo)||existing?.replyTo||null;
    byId.set(item.id,{id:item.id,from:'jaanu',text:item.text,at,avatar:item.avatar||'booth_heart',state,replyTo});
  };
  for(const item of localSent)addMine(item,'local');
  // Replies typed in the notification are only remembered by the app itself.
  if(typeof Phone.recentReplies==='function'){try{for(const item of JSON.parse(Phone.recentReplies()))addMine(item,'local');}catch(e){}}
  for(const item of pending)addMine(item,'pending');
  if(Array.isArray(d.replies))for(const item of d.replies)addMine(item,'server');
  return inOrder();
}
function getReactionsForMsg(d,msgId){
  const byActor={};
  const src=d?.chatReactions;
  if(Array.isArray(src)){
    for(const r of src){
      if(!r)continue;
      const mid=r.msgId||r.targetId||r.messageId||r.id;
      if(mid!==msgId)continue;
      const who=String(r.from||r.by||r.sender||r.user||'').toLowerCase();
      if(!who)continue;
      if(r.emoji)byActor[who]=String(r.emoji);
      else delete byActor[who];
    }
  }else if(src&&typeof src==='object'){
    const entry=src[msgId];
    if(Array.isArray(entry)){
      for(const r of entry){
        if(!r)continue;
        const who=String(r.from||r.by||r.sender||r.user||'').toLowerCase();
        if(who&&r.emoji)byActor[who]=String(r.emoji);
      }
    }else if(entry&&typeof entry==='object'){
      if(typeof entry.emoji==='string'&&(entry.from||entry.by)){
        const who=String(entry.from||entry.by).toLowerCase();
        if(entry.emoji)byActor[who]=entry.emoji;
      }else{
        for(const [k,v] of Object.entries(entry)){
          if(typeof v==='string'&&v)byActor[k.toLowerCase()]=v;
        }
      }
    }
  }
  if(Object.prototype.hasOwnProperty.call(localReactions,msgId)){
    const localEmoji=localReactions[msgId];
    if(localEmoji)byActor.jaanu=localEmoji;
    else delete byActor.jaanu;
  }
  return byActor;
}
function aggregateReactions(byActor,me){
  const counts=new Map();
  for(const [who,emoji] of Object.entries(byActor)){
    if(!emoji)continue;
    const item=counts.get(emoji)||{emoji,count:0,mine:false};
    item.count++;
    if(who===me)item.mine=true;
    counts.set(emoji,item);
  }
  return [...counts.values()];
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
/* Vadu's status under the name in chat, in step with the hero on Now. */
function chatStatus(g,status){
  if(g.key==='call'||g.key==='fin')return 'On a call';
  if(g.key==='next'||g.key==='idle')return 'Free now';
  if(g.key==='off')return 'Off · '+g.word;
  if(g.key==='rest')return 'Starts '+(g.when==='Today'?'':g.when+' ')+'at '+g.word;
  if(g.stopped)return g.word;
  return status==='Connecting…'?'Reconnecting…':g.label==='Last update'?'Last update '+g.when:g.when;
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
/* The bubbles of tonight, seen from the phone of `me`. Only Jaanu's phone can answer, react or open a message's menu. */
function chatThread(d,msgs,today,me){
  const canReply=me==='jaanu', lastMine=[...msgs].reverse().find(m=>m.from===me);
  let thread='';
  let lastDividerAt=0;
  let lastDateLabel='';
  if(chatMenuMsgId&&!msgs.some(m=>m.id===chatMenuMsgId)){chatMenuMsgId='';chatMenuBelow=false;}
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
    const isMe=m.from===me;
    const av=posePath(m.from,m.avatar);
    const showReceiptText=isMe && ((lastMine && m.id===lastMine.id) || m.state==='Sending…' || m.state.startsWith('Waiting') || m.state.startsWith('Could not') || m.state==='Check pairing code');
    const isSeen=isMe && (m.state==='Seen' || m.state.startsWith('Read'));
    const byActor=getReactionsForMsg(d,m.id);
    const rxList=aggregateReactions(byActor,me);
    const myRx=byActor.jaanu||'';
    const menuOpen=chatMenuMsgId===m.id;
    const quoteHtml=m.replyTo?`<button type="button" class="chat-quote" data-quote="${safe(m.replyTo.id)}" onclick="scrollToQuotedMsg(this.dataset.quote);event.stopPropagation()"><span class="chat-quote-who">${m.replyTo.from===otherSide[me]?sideName[otherSide[me]]:'You'}</span><span class="chat-quote-txt">${safe(m.replyTo.text)}</span></button>`:'';
    const rxPill=r=>{const says=`class="chat-rx-pill${r.mine?' mine':''}" aria-label="${safe(r.emoji)} reaction${r.count>1?' ('+r.count+')':''}"`,face=`<span>${safe(r.emoji)}</span>${r.count>1?`<b>${r.count}</b>`:''}`;return canReply?`<button type="button" ${says} data-emoji="${safe(r.emoji)}" onclick="reactToMessage(msgIdOf(this),this.dataset.emoji);event.stopPropagation()">${face}</button>`:`<span ${says} role="img">${face}</span>`;};
    const rxHtml=rxList.length?`<div class="chat-reactions">${rxList.map(rxPill).join('')}</div>`:'';
    const menuHtml=menuOpen?`<div class="chat-action-bar${chatMenuBelow?' is-below':''}" role="toolbar" aria-label="Message actions" onclick="event.stopPropagation()">${CHAT_REACTIONS.map(em=>`<button type="button" class="chat-action-emoji" aria-pressed="${myRx===em}" aria-label="React ${safe(em)}" data-emoji="${em}" onclick="reactToMessage(msgIdOf(this),this.dataset.emoji)">${em}</button>`).join('')}<span class="chat-action-sep" aria-hidden="true"></span><button type="button" class="chat-action-reply" onclick="setQuoteReplyById(msgIdOf(this))">Reply ↩</button></div>`:'';
    const quickBtn=!canReply?'':`<button type="button" class="chat-quick-btn" aria-label="React or reply" onclick="openChatMenu(msgIdOf(this),this);event.stopPropagation()"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><circle cx="9.5" cy="10" r=".7" fill="currentColor"/><circle cx="14.5" cy="10" r=".7" fill="currentColor"/></svg></button>`;
    thread+=`<div class="chat-row ${isMe?'me':'them'}${firstInGroup?' gap-top':''}${lastInGroup?' last':''}${menuOpen?' is-menu-open':''}" data-msg-id="${safe(m.id)}">`;
    if(!isMe)thread+=lastInGroup?`<img class="chat-avatar" src="${av}" alt="">`:`<span class="chat-avatar-spacer" aria-hidden="true"></span>`;
    if(isMe)thread+=quickBtn;
    thread+=`<div class="chat-bubble-wrap${rxList.length?' has-reactions':''}">${menuHtml}<div class="chat-bubble">${quoteHtml}<div class="chat-bubble-text">${safe(m.text)}</div><div class="chat-bubble-meta">${isMe?`<img class="chat-mini-av" src="${av}" alt="">`:''}<span class="chat-bubble-time">${safe(time(m.at))}</span>${isMe&&m.state?`<span class="chat-bubble-receipt${isSeen?' is-seen':''}" aria-label="${safe(m.state)}">${renderReceiptIcon(m.state)}${showReceiptText?`<span class="chat-receipt-text">${safe(m.state)}</span>`:''}</span>`:''}</div></div>${rxHtml}</div>`;
    if(!isMe)thread+=quickBtn;
    thread+=`</div>`;
  });
  return thread;
}
function draw(){
  now=Date.now();
  const mode=modeNow();
  const openTab=Phone.consumeOpenTab();
  if(openTab && tab!==openTab && (openTab==='settings'||openTab==='chat'||PAGES[mode].some(p=>p[0]===openTab))){select(openTab,true);return;}
  const today=ensureChatDay(now);
  const rawData=Phone.data(), d=JSON.parse(rawData), status=Phone.status(), checks=JSON.parse(Phone.checks());
  const pairing=['Pair with Cadence','Enter new pairing code','Check pairing code','Enter the full pairing code'].includes(status);
  const paired=checks.paired!==false&&!pairing, paused=checks.monitor===false, live=d.seen>0&&now-d.seen<=CadenceStatus.STALE;
  const glance=CadenceView.glance(d,{mode,now,paired,paused});
  Object.assign(root.dataset,{mode,state:glance.key,theme:Phone.theme(),free:mode==='vadu'?Phone.theme():Phone.jaanuClassic()||Phone.jaanuTheme(),gradients:Phone.gradients()?'on':'off'});
  handleIncomingChatEvents(d,today);
  const chatMsgs=collectChatMessages(d,today,mode);
  if(tab==='chat' && !document.hidden){
    markChatSeen(chatMsgs,mode);
    updateChatBadge(0);
  }else{
    const seenAt=getChatSeenAt();
    updateChatBadge(chatMsgs.filter(m=>m.from===otherSide[mode]&&m.at>seenAt).length);
  }
  syncTabChrome();
  if(mode==='vadu'&&tab!=='settings'&&tab!=='chat'){
    d.chatUnread=chatUnreadCount; // for the chat button in the top bar
    main.hidden=true;
    vaduDashPanel.hidden=false;
    const ae=document.activeElement;
    const typing=Boolean(ae && vaduDashPanel.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
    const commandKey=[Phone.commandState(),Phone.adminPaired(),paired,paused].join('|');
    const changed=vaduLastTab!==tab || vaduLastCommand!==commandKey || vaduLastDataJson!==rawData || tab==='overview';
    if(vaduDashForceRender || (changed && !(typing && vaduLastTab===tab))){
      vaduDashForceRender=false;
      vaduLastTab=tab;
      vaduLastCommand=commandKey;
      vaduLastDataJson=rawData;
      const again=()=>{vaduDashForceRender=true;draw();};
      window.VaduDashboard.render(vaduDashPanel,d,tab,{
        paired,paused,
        adminPaired:()=>Phone.adminPaired(),
        commandState:()=>Phone.commandState(),
        onRequestAdmin:code=>{Phone.setAdminCode(code);again();},
        onSendCommand:cmd=>{Phone.sendCommand(JSON.stringify(cmd));again();},
        onExportBackup:(json,name)=>Phone.exportBackup(json,name),
        onTabChange:next=>select(next)
      });
    }
    if(document.querySelector('#cadence-tour'))positionTourSpotlight();
    return;
  }
  if(mode==='jaanu'&&vaduDashPanel.firstElementChild)window.VaduDashboard.destroy(); // no call names left behind
  vaduDashPanel.hidden=true;
  main.hidden=false;
  vaduLastTab='';
  const pairForm=()=>`<div class="pair-inline"><b>Connect to Cadence</b><small>${status==='Check pairing code'?'That pairing code could not be verified. Enter it again.':status==='Enter the full pairing code'?'Enter the full pairing code.':'Enter your private pairing code.'}</small><input id="pair-code" type="password" autocomplete="off" placeholder="Pairing code" aria-label="Pairing code"><button class="btn steel" onclick="submitPair()">Connect</button></div>`;
  let html='';
  if(tab==='overview'||tab==='history'||tab==='leaves'){
    const page=tab==='overview'?'now':tab;
    html=CadenceJaanu[page](d,{now,live,paired,paused,selected:selectedInterval,pairForm:paired?'':pairForm()});
  }else if(tab==='chat'&&mode==='vadu'){
    const lastJaanu=[...chatMsgs].reverse().find(m=>m.from==='jaanu');
    const thread=chatMsgs.length?chatThread(d,chatMsgs,today,'vadu'):`<div class="chat-empty"><img src="${avatarPath('booth_heart')}" alt=""><b>No messages tonight</b><small>What you and Jaanu write shows here and clears at 5:00 AM IST.</small></div>`;
    html=`<section class="chat-shell is-readonly"><header class="chat-head"><div class="chat-head-av-wrap"><img class="chat-head-av" src="${avatarPath(lastJaanu?.avatar)}" alt=""></div><div class="chat-head-meta"><h1 tabindex="-1" aria-label="Chat with Jaanu"><b>Jaanu</b></h1><small class="chat-status-pill">${safe(glance.key==='lost'?chatStatus(glance,status):'Tonight, clears at 5:00 AM IST')}</small></div></header><div class="chat-scroll" aria-live="polite"><div class="chat-thread">${thread}<p class="chat-note chat-time-divider">Reply from the HUD on your Mac</p></div></div></section>`;
  }else if(tab==='chat'){
    const msgs=chatMsgs;
    const vaduIds=msgs.filter(m=>m.from==='vadu').map(m=>m.id);
    if(!document.hidden && vaduIds.length)markNotesSeen(vaduIds);
    const pendingCount=typeof Phone.pendingReplies==='function'?(()=>{try{return JSON.parse(Phone.pendingReplies()).length;}catch(e){return 0;}})():0;
    const lastVadu=[...msgs].reverse().find(m=>m.from==='vadu');
    const typing=Number(d.vaduTypingUntil)>now;
    const reachable=['call','fin','next','idle'].includes(glance.key);
    const liveSub=typing?'Vadu is typing…':chatStatus(glance,status);
    let thread='';
    if(!msgs.length && !typing){
      thread=`<div class="chat-empty"><img src="${vaduAvatarPath('booth_heart')}" alt=""><b>Vadu 💜</b><small>Today’s messages appear here and clear automatically at 5:00 AM IST.</small></div>`;
    }else{
      thread=chatThread(d,msgs,today,'jaanu');
      if(typing){
        thread+=`<div class="chat-row them gap-top last"><img class="chat-avatar" src="${vaduAvatarPath(lastVadu?.avatar||'booth_thought')}" alt=""><div class="chat-bubble-wrap"><div class="chat-bubble chat-typing" aria-label="Vadu is typing"><i></i><i></i><i></i></div></div></div>`;
      }
    }
    const charLen=Array.from(replyText).length;
    const activeIdeas=CHAT_SUGGESTIONS[replyCategory]||CHAT_SUGGESTIONS.love;
    const statusPill=pendingCount>0?`${pendingCount} queued`:'Today';
    const quotePreviewHtml=quoteReply?`<div class="chat-quote-preview" role="region" aria-label="Replying to message"><div class="chat-quote-preview-body"><b>${quoteReply.from==='vadu'?'Replying to Vadu':'Replying to You'}</b><span>${safe(quoteReply.text)}</span></div><button type="button" class="chat-quote-clear" aria-label="Cancel reply" onclick="clearQuoteReply()">×</button></div>`:'';
    html=`<section class="chat-shell${quoteReply?' has-quote':''}">${chatMenuMsgId?'<div class="chat-menu-backdrop" onclick="closeChatMenu()" aria-hidden="true"></div>':''}<header class="chat-head"><div class="chat-head-av-wrap"><img class="chat-head-av" src="${vaduAvatarPath(lastVadu?.avatar||'booth_heart')}" alt="">${reachable?'<i class="chat-head-dot" aria-hidden="true"></i>':''}</div><div class="chat-head-meta"><b>Vadu</b><small class="chat-status-pill${typing?' is-typing':reachable?' is-live':''}">${safe(liveSub)}</small></div><span class="chat-day-pill${pendingCount>0?' is-queued':''}">${safe(statusPill)}</span></header><div class="chat-scroll${chatMenuMsgId?' has-menu':''}" aria-live="polite"><div class="chat-thread">${thread}</div></div><div class="chat-composer">${avatarOpen?`<div class="chat-popover avatar-popover avatar-strip" role="group" aria-label="Choose an avatar"><div class="av-row">${CHIBI_AVATARS.map(p=>`<button type="button" class="av-chip" aria-label="${safe(poseLabel(p))}" aria-pressed="${replyAvatar===p}" data-pose="${p}" onclick="selectAvatarPose(this.dataset.pose)"><img src="${avatarPath(p)}" alt=""><span>${safe(poseLabel(p))}</span></button>`).join('')}</div></div>`:''}${ideasOpen?`<div class="chat-popover ideas-popover ideas-tray"><div class="ideas-cats reply-categories" role="group" aria-label="Message ideas"><button type="button" aria-pressed="${replyCategory==='love'}" onclick="setReplyCategory('love')">Sweet 💕</button><button type="button" aria-pressed="${replyCategory==='miss'}" onclick="setReplyCategory('miss')">Missing you 🥺</button><button type="button" aria-pressed="${replyCategory==='upset'}" onclick="setReplyCategory('upset')">Upset</button></div><div class="ideas-row">${activeIdeas.map(x=>`<button type="button" class="idea-chip" onclick="pickReply(${x.i})">${safe(x.text)}</button>`).join('')}</div></div>`:''}${quotePreviewHtml}<div class="chat-composer-row"><div class="chat-bar"><button type="button" class="chat-pose-btn" aria-expanded="${avatarOpen}" aria-label="Choose avatar (${safe(poseLabel(replyAvatar))})" onclick="toggleAvatarPicker()"><img src="${avatarPath(replyAvatar)}" alt=""><span class="chat-pose-chevron" aria-hidden="true"></span></button><div class="chat-input-wrap"><textarea id="reply-text" aria-label="Message for Vadu" maxlength="320" rows="1" placeholder="Message Vadu…" oninput="onReplyInput(this)">${safe(replyText)}</textarea><span class="chat-char-badge"${charLen>120?'':' hidden'}>${charLen}/160</span></div><button type="button" class="chat-ideas-btn" aria-expanded="${ideasOpen}" aria-label="Message ideas" onclick="toggleReplyIdeas()"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.8 4.4L18.2 9l-4.4 1.6L12 15l-1.8-4.4L5.8 9l4.4-1.6Z"/><path d="M5 17l.8 1.9L7.7 19.7l-1.9.8L5 22.4l-.8-1.9-1.9-.8 1.9-.8Z"/><path d="M19 14l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6Z"/></svg></button></div><button type="button" class="chat-send-btn${replyText.trim()?' ready':''}" aria-label="Send message (${charLen}/160)" onclick="sendReply(this)"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/></svg></button></div></div></section>`;
  }else{
    const jaanu=mode==='jaanu';
    const last=d.seen?'Last update · '+date(d.seen)+' '+time(d.seen)+' IST':'Waiting for the first update';
    const items=[
      ['App notifications',checks.notifications,'Allow alerts and the live timer.',"Phone.openSettings('notifications')"],
      ['Live timer',checks.live,'Show the ongoing notification.',"Phone.openSettings('live')"],
      ...(jaanu?[['Finished-call alert',checks.finished,'Allow the finished-call sound.',"Phone.openSettings('finished')"]]:[]),
      ['Monitoring',checks.monitor&&!pairing,pairing?'Enter the pairing code to connect.':checks.paired?'Keep live updates running.':'Connect with the pairing code.',"reconnect()"],
      ['Battery optimization',checks.battery,checks.batteryExempt?'Exempt from Android battery optimization.':'Device-managed · Tap to let Cadence keep running.',checks.batteryExempt?"Phone.openSettings('battery')":"Phone.openSettings('exempt')"],
      ['Background activity',!checks.restricted,checks.restricted?'Background activity is restricted.':'Android reports no restriction.',"Phone.openSettings('app')"]
    ];
    const issues=items.filter(x=>!x[1]), row=([title,ok,note,action])=>`<button class="setting-row" onclick="${action}"><span>${title}<small>${note}</small></span><b class="${ok?'good':'attention'}">${title==='Battery optimization'&&ok?(checks.batteryExempt?'Exempt':'Device-managed'):(ok?'On':'Review')}</b></button>`;
    const toggle=(key,title,note)=>`<label class="setting-row" data-tour="toggle-${key}"><span>${title}<small>${note}</small></span><input type="checkbox" onchange="haptic('light');Phone.toggle('${key}',this.checked)" ${Phone.enabled(key)?'checked':''}></label>`;
    const groups={}, notice=issues.length&&!checks.hideChecklistReminder?`<aside class="notice"><div><b>Some settings need attention</b><small>${issues.length} ${issues.length===1?'item':'items'} to review for reliable updates.</small></div><div class="notice-actions"><button onclick="openChecklist()">Review</button><button onclick="Phone.dismissChecklist();draw()">Don’t remind again</button></div></aside>`:'';
    groups['YOUR MODE']=`<section class="settings-group mode-group"><button class="setting-row mode-choice" aria-pressed="${!jaanu}" onclick="changeMode('vadu',this)"><img class="mode-avatar" src="avatars/vadu_corner.svg" alt=""><span>Vadu<small>Current Cadence colors · PC call alerts</small></span><i class="mode-radio" aria-hidden="true"></i></button><button class="setting-row mode-choice" aria-pressed="${jaanu}" onclick="changeMode('jaanu',this)"><img class="mode-avatar" src="avatars/jaanu_corner.svg" alt=""><span>Jaanu<small>Pastel colors · Updates about Vadu</small></span><i class="mode-radio" aria-hidden="true"></i></button></section>`;
    groups.CONNECTION=`<section class="settings-group"><details ${checklistOpen?'open':''} ontoggle="checklistOpen=this.open"><summary><span>Connection & notifications<small>${issues.length?issues.length+' to review':'All checks complete'} · ${last}</small></span><b><span class="settings-indicator is-down" aria-hidden="true"></span></b></summary>${issues.length?issues.map(row).join(''):'<div class="setting-empty">No settings need attention.</div>'}${items.filter(x=>x[1]).length?`<div class="setting-subtitle">READY</div>${items.filter(x=>x[1]).map(row).join('')}`:''}</details><button class="setting-row" onclick="reconnect()"><span>Connection<small>${safe(status)}</small></span><b>Reconnect</b></button>${pairing?pairForm():''}${Phone.enabled('run')?'<button class="setting-row" onclick="Phone.stop()"><span>Live updates</span><b>Pause</b></button>':''}</section>`;
    groups.NOTIFICATIONS='<section class="settings-group">'+(jaanu?toggle('partnerMessages','Messages from Vadu','Get a notification when Vadu sends a note.')+toggle('free','Vadu is free','Alert when Vadu finishes and the portal is idle.')+toggle('begin','Vadu is on a call','When Vadu starts working.')+toggle('stream','Stream ended','Vadu may still be working.')+toggle('reminder','Next-call reminder','Up to five minutes before the next call.')+toggle('plans','Time together','When at least an hour remains before the next known call.')+toggle('goodnight','Shift ended','Notify once when shift ends that Vadu is probably sleeping.')+toggle('rotation','Rotate messages','Use your chosen messages for finished-call alerts.')
      :'<div class="setting-copy">Cadence alerts you when a call appears on the PC or work begins. Free-time and romantic alerts are off in Vadu mode.</div>')+`<label class="setting-row"><span>Quiet hours<small>Mute call alerts during these hours in this phone’s local time.</small></span><input type="checkbox" ${checks.quiet?'checked':''} onchange="saveQuiet(this.checked)"></label><div class="setting-row quiet-row"><span>From <input class="time-input" id="quiet-start" type="time" value="${checks.quietStart}" onchange="saveQuiet(${checks.quiet})"></span><span>Until <input class="time-input" id="quiet-end" type="time" value="${checks.quietEnd}" onchange="saveQuiet(${checks.quiet})"></span></div></section>`;
    if(jaanu)groups['PERSONAL TOUCHES']=`<section class="settings-group"><button class="setting-row" onclick="editStartMessage(this)"><span>Call-start message</span><b>Edit</b></button><button class="setting-row" onclick="editMessage(this)"><span>Finished-call message</span><b>Edit</b></button><button class="setting-row" onclick="editRotation(this)"><span>Rotating messages</span><b>Edit</b></button><div class="setting-row"><span>Call alert sound<small class="sound-selected">${soundThumb(Phone.soundLabel())}${safe(Phone.soundLabel())}</small><button class="link" onclick="toggleSoundList()">Choose sound</button></span><button class="sound" aria-label="Listen to finished alert" onclick="previewSound(this)"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" fill="currentColor"/></svg></button></div>${soundOpen?`<div class="sound-list">${['Well well well','Mmm yapaapaa','Muhehehe','Uiiiaauuuiaaii'].map((name,i)=>`<button class="setting-row" onclick="Phone.selectBuiltin(${i});draw()"><span class="sound-option">${soundThumb(name)}${name}</span><b><span class="settings-indicator ${Phone.soundLabel()===name?'is-selected':''}" aria-hidden="true"></span></b></button>`).join('')}<button class="setting-row" onclick="Phone.chooseSound()"><span>Choose MP3 or OGG from phone</span></button></div>`:''}</section>`;
    groups.APPEARANCE=jaanu?`<section class="settings-group"><label class="setting-row"><span>Gradients<small>Blend the palette colors across surfaces.</small></span><input type="checkbox" ${Phone.gradients()?'checked':''} onchange="toggleGradients(this.checked,this)"></label><div class="pastel-palette">${[['rainbow','Pastel Rainbow Fantasy'],['dreams','Pastel Dreams'],['lavender','Lavender Dream'],['cucumber','Cucumber Crush']].map(([key,name])=>`<button class="pastel-choice" data-palette="${key}" aria-pressed="${!Phone.jaanuClassic()&&Phone.jaanuTheme()===key}" onclick="changePastel(this.dataset.palette,this)"><span class="palette-preview" style="background:${themeStripe(key)}"></span><span>${name}</span><b><span class="settings-indicator ${!Phone.jaanuClassic()&&Phone.jaanuTheme()===key?'is-selected':''}" aria-hidden="true"></span></b></button>`).join('')}</div><div class="setting-subtitle">CADENCE THEMES · GRADIENTS</div><div class="pastel-palette">${[['spectrum','Spectrum'],['aurora','Aurora'],['ember','Ember'],['lagoon','Lagoon']].map(([key,name])=>`<button class="pastel-choice classic-choice" data-palette="${key}" aria-pressed="${Phone.jaanuClassic()===key}" onclick="changeClassic(this.dataset.palette,this)"><span class="palette-preview" style="background:${themeStripe(key)}"></span><span>${name}</span><b><span class="settings-indicator ${Phone.jaanuClassic()===key?'is-selected':''}" aria-hidden="true"></span></b></button>`).join('')}</div></section>`
      :`<section class="settings-group"><div class="palette">${['Spectrum','Aurora','Ember','Lagoon'].map(name=>{const key=name.toLowerCase();return `<button data-theme="${key}" aria-pressed="${Phone.theme()===key}" onclick="changeTheme(this.dataset.theme,this)"><i style="background:${themeStripe(key)}"></i>${name}</button>`;}).join('')}</div></section>`;
    groups.APP='<section class="settings-group"><button class="setting-row" onclick="Phone.updates()"><span>Check for updates</span></button><button class="setting-row" onclick="startTour()"><span>Show app tour<small>Explore your Cadence features</small></span><b><span class="settings-indicator is-next" aria-hidden="true"></span></b></button></section>';
    const nav=[['YOUR MODE','Mode','#a98ad4'],['CONNECTION','Connection & notifications','#70a4e8'],['NOTIFICATIONS','Notifications','#ec8eaa'],...(jaanu?[['PERSONAL TOUCHES','Personal touches','#df9ab7']]:[]),['APPEARANCE','Appearance','#bea6e8'],['APP','About & updates','#93b5ac']];
    const icons={
      'YOUR MODE':'<circle cx="12" cy="8" r="3.2"/><path d="M5 20c.5-4 3-6 7-6s6.5 2 7 6"/>',
      'CONNECTION':'<path d="M4 9a12 12 0 0 1 16 0M7 12a7 7 0 0 1 10 0M10 15a3 3 0 0 1 4 0"/><circle cx="12" cy="19" r="1"/>',
      'NOTIFICATIONS':'<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20h4"/>',
      'PERSONAL TOUCHES':'<path d="M12 20S3 15 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6-9 11-9 11z"/>',
      'APPEARANCE':'<circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16z"/>',
      'APP':'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h8M8 15h5"/>'
    };
    const menu=([key,name,color])=>`<details class="settings-disclosure" data-setting="${key}" ${settingsPage===key?'open':''} ><summary class="setting-row menu-row"><span><i class="settings-icon" style="--icon:${color}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg></i>${name}</span><b><span class="settings-indicator is-down" aria-hidden="true"></span></b></summary><div class="disclosure-content">${groups[key]}</div></details>`;
    html=`<header class="c-head"><div><h1 tabindex="-1">Settings</h1><p>${safe(status)}</p></div></header>`+notice+[nav.slice(0,2),nav.slice(2,5),nav.slice(5)].filter(x=>x.length).map(x=>`<section class="settings-group settings-menu">${x.map(menu).join('')}</section>`).join('');
  }
  if(previous!==html){
    keepChatPlace();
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
      if(chatForceScrollBottom || (!chatMenuMsgId && nextCount>prevCount && wasAtBottom)){
        nextScroller.scrollTop=nextScroller.scrollHeight;
        chatForceScrollBottom=false;
      }else{
        nextScroller.scrollTop=prevTop;
      }
      const rt=nextScroller.parentElement?.querySelector('#reply-text');
      if(rt&&replyText&&rt.value===replyText){
        fitReplyBox(rt);
      }
    }
  }
  watchChat(main.querySelector('.chat-scroll'));
  if(document.querySelector('#cadence-tour'))positionTourSpotlight();
}
function submitPair(){const input=document.querySelector('#pair-code');if(input)Phone.submitPair(input.value);draw();}
function reconnect(){Phone.resume();draw();}
function animateDetails(details,targetOpen,done){
  if(!details)return done?.();
  if(details.dataset.animating==='yes'){
    details.getAnimations().forEach(a=>{a.oncancel=null;a.cancel();}); // its late cancel event would unmark the next animation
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
  if(!details || !(details.classList.contains('settings-disclosure')||details.parentElement?.classList.contains('settings-group')))return;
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
function toggleAvatarPicker(){
  haptic('light');
  if(avatarOpen){animatePanelClose('.avatar-popover',()=>{avatarOpen=false;draw();});return;}
  ideasOpen=false;avatarOpen=true;draw();animatePanelOpen('.avatar-popover');
}
function toggleReplyIdeas(){
  haptic('light');
  if(ideasOpen){animatePanelClose('.ideas-popover',()=>{ideasOpen=false;draw();});return;}
  avatarOpen=false;ideasOpen=true;draw();animatePanelOpen('.ideas-popover');
}
function selectAvatarPose(pose){
  replyAvatar=pose;
  saveChatDraft();
  haptic('light');
  if(!avatarOpen){draw();return;}
  animatePanelClose('.avatar-popover',()=>{
    avatarOpen=false;draw();
    if(!reduced.matches)document.querySelector('.chat-pose-btn img')?.animate([{transform:'scale(.82)',opacity:.6},{transform:'scale(1)',opacity:1}],{duration:240,easing:'cubic-bezier(.16,1,.3,1)'});
  });
}
function setReplyCategory(cat){
  if(replyCategory===cat)return;
  haptic('light');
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
function openChecklist(){settingsPage='CONNECTION';checklistOpen=true;select('settings');document.querySelector('.settings-disclosure[open]')?.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'start'});}
function settingsNavigate(page){
  settingsPage=page;
  if(!page)document.querySelectorAll('.settings-disclosure[open]').forEach(d=>animateDetails(d,false)); // even one still opening
  draw();window.scrollTo(0,0);
}
function changeMode(mode,el){if(Phone.mode()===mode)return;haptic('light');if(document.querySelector('#cadence-tour'))closeTour();runThemeTransition(()=>{Phone.setMode(mode);vaduDashForceRender=true;previous='';draw();maybeTour();},el);}
function changePastel(name,el){haptic('light');runThemeTransition(()=>{Phone.setJaanuClassic('');Phone.applyJaanuTheme(name);draw();},el);}
function changeClassic(name,el){haptic('light');runThemeTransition(()=>{Phone.setJaanuClassic(name);Phone.setGradients(true);draw();},el);}
function toggleGradients(enabled,el){haptic('light');runThemeTransition(()=>{Phone.setGradients(enabled);draw();},el);}
function saveQuiet(enabled){haptic('light');Phone.quiet(enabled,document.querySelector('#quiet-start').value,document.querySelector('#quiet-end').value);draw();}
function editRotation(el){openMessageEditor('rotation',el);}
function editStartMessage(el){openMessageEditor('start',el);}
function editMessage(el){openMessageEditor('finished',el);}
function openMessageEditor(kind,opener){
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
   opener?.focus({preventScroll:true});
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
  haptic('light');
  runThemeTransition(()=>{Phone.applyTheme(name);draw();},el);
}
function select(target,instant){
  const changed=tab!==target, opener=changed?{settings:'.c-gear',chat:'.c-chat'}[tab]:'', direction=instant?0:Math.sign(tabIndex(target)-tabIndex(tab));
  if(changed&&!instant)haptic('light');
  if(changed&&target!=='chat'){chatMenuMsgId='';chatMenuBelow=false;}
  tab=target;
  // An open Settings section would keep gestures and Back disabled on other tabs.
  if(target!=='settings')settingsPage='';
  syncTabChrome();
  vaduDashForceRender=true;
  if(tab==='chat'){
    chatForceScrollBottom=true;
    updateChatBadge(0);
    try{
      const d=JSON.parse(Phone.data());
      const today=ensureChatDay(Date.now());
      markChatSeen(collectChatMessages(d,today,modeNow()),modeNow());
    }catch(e){}
  }
  draw();
  if(tab!=='chat' && (!instant||changed) && window.scrollY!==0)window.scrollTo(0,0);
  if(tab==='chat'){
    const sc=main.querySelector('.chat-scroll');
    if(sc)sc.scrollTop=sc.scrollHeight;
    watchChat(sc);
    chatForceScrollBottom=false;
  }
  const activePanel=vaduDashPanel.hidden?main:vaduDashPanel;
  if(changed&&!instant){
    if(tab==='settings'||tab==='chat')main.querySelector('h1')?.focus({preventScroll:true}); // Jaanu's chat has no heading: it is a tab
    else if(opener&&!navEl.contains(document.activeElement))activePanel.querySelector(opener)?.focus({preventScroll:true});
  }
  if(direction&&!reduced.matches){
    [main,vaduDashPanel].forEach(p=>{p.getAnimations().forEach(a=>a.cancel());p.classList.remove('view-enter');});
    tabTransitionUntil=Date.now()+260;
    activePanel.classList.add('view-enter');
    const anim=activePanel.animate(
      [{opacity:.38,transform:'translate3d('+direction*14+'px,0,0)'},{opacity:1,transform:'translate3d(0,0,0)'}],
      {duration:240,easing:'cubic-bezier(.16,1,.3,1)',fill:'backwards'}
    );
    const finish=()=>{activePanel.classList.remove('view-enter');tabTransitionUntil=0;};
    anim.onfinish=finish;
    anim.oncancel=finish;
  }else{
    tabTransitionUntil=0;
  }
}
function tickDraw(){
  if(document.hidden)return;
  if(Date.now()<tabTransitionUntil){
    if(!deferredDrawTimer)deferredDrawTimer=setTimeout(()=>{deferredDrawTimer=null;tickDraw();},Math.max(16,tabTransitionUntil-Date.now()+8));
    return;
  }
  draw();
}
restoreChatDraft();
select('overview');setInterval(tickDraw,1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){tabTransitionUntil=0;draw();}});setTimeout(maybeTour,500);
window.refresh=()=>{tabTransitionUntil=0;draw();};
/* Android's Back: closes the topmost thing and says true, or says false so the app closes. */
window.cadenceBack=()=>{
  const editor=document.querySelector('#message-editor:not([data-closing]) .message-editor-close');
  if(editor)editor.click();
  else if(chatMenuMsgId)closeChatMenu();
  else if(document.querySelector('#cadence-tour:not([data-closing])'))closeTour();
  else if(settingsPage)settingsNavigate('');
  else if(tab==='settings'||tab==='chat'&&modeNow()==='vadu')select('overview');
  else return false;
  return true;
};
/* Jaanu's lists: a tapped call or free stretch shows its exact times. */
document.addEventListener('click',event=>{
  const id=event.target.closest('main [data-interval]')?.dataset.interval;
  if(!id)return;
  const show=value=>{
    selectedInterval=value;previous='';draw(); // a redraw during the closing animation skipped the panel
    main.querySelector(`[data-interval="${id}"]`)?.focus({preventScroll:true}); // the rows moved, focus stays on the tapped one
  };
  if(selectedInterval===id)return animatePanelClose('main .c-detail',()=>show(''));
  const old=main.querySelector('.c-detail');
  if(old){old.getAnimations().forEach(a=>a.cancel());delete old.dataset.animating;old.style.overflow='';}
  show(id);
  animatePanelOpen('main .c-detail');
});

function openChatMenu(msgId,triggerEl){
  if(!msgId)return;
  const row=triggerEl?.closest?.('.chat-row')||document.querySelector(`.chat-row[data-msg-id="${CSS.escape(msgId)}"]`);
  const rect=row?.getBoundingClientRect?.();
  chatMenuBelow=Boolean(rect&&rect.top<155);
  chatMenuMsgId=msgId;
  haptic('light');
  draw();
}
function closeChatMenu(){
  if(!chatMenuMsgId)return;
  chatMenuMsgId='';
  chatMenuBelow=false;
  draw();
}
function reactToMessage(msgId,emoji){
  if(!msgId||!emoji)return;
  let d={};
  try{d=JSON.parse(Phone.data());}catch(e){}
  const current=getReactionsForMsg(d,msgId).jaanu||'';
  const nextEmoji=current===emoji?'':emoji;
  localReactions[msgId]=nextEmoji;
  try{if(typeof Phone.sendReaction==='function')Phone.sendReaction(msgId,nextEmoji);}catch(e){}
  haptic('confirm');
  chatMenuMsgId='';
  chatMenuBelow=false;
  draw();
}
function setQuoteReplyById(msgId){
  let d={};
  try{d=JSON.parse(Phone.data());}catch(e){}
  const today=ensureChatDay(Date.now());
  const msg=collectChatMessages(d,today,'jaanu').find(m=>m.id===msgId);
  if(!msg){closeChatMenu();return;}
  quoteReply={id:msg.id,from:msg.from,text:msg.text};
  saveChatDraft();
  chatMenuMsgId='';
  chatMenuBelow=false;
  haptic('light');
  draw();
  const t=document.querySelector('#reply-text');
  if(t){
    t.focus();
    const len=t.value.length;
    try{t.setSelectionRange(len,len);}catch(e){}
  }
}
function clearQuoteReply(){
  if(!quoteReply)return;
  quoteReply=null;
  saveChatDraft();
  haptic('light');
  draw();
}
function scrollToQuotedMsg(targetId){
  if(!targetId)return;
  const row=document.querySelector(`.chat-row[data-msg-id="${CSS.escape(targetId)}"]`);
  if(!row)return;
  haptic('light');
  row.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'center'});
  row.classList.remove('is-quote-flash');
  void row.offsetWidth;
  row.classList.add('is-quote-flash');
  setTimeout(()=>row.classList.remove('is-quote-flash'),1100);
}

let longPressTimer=null,longPressStart=null,longPressSuppressUntil=0;
function clearLongPress(){
  if(longPressTimer){clearTimeout(longPressTimer);longPressTimer=null;}
  longPressStart=null;
}
document.addEventListener('pointerdown',e=>{
  clearLongPress();
  if(tab!=='chat'||Phone.mode()!=='jaanu'||settingsPage)return;
  if(e.button!==undefined&&e.button!==0)return;
  if(e.target.closest('.chat-action-bar,.chat-rx-pill,.chat-quick-btn'))return;
  const bubble=e.target.closest('.chat-bubble');
  const row=bubble?.closest('.chat-row[data-msg-id]');
  const msgId=row?.dataset.msgId;
  if(!bubble||!msgId)return;
  longPressStart={x:e.clientX,y:e.clientY,id:msgId,row};
  longPressTimer=setTimeout(()=>{
    longPressTimer=null;
    if(!longPressStart)return;
    const {id,row:targetRow}=longPressStart;
    longPressStart=null;
    chatSwipeStart=null;
    longPressSuppressUntil=Date.now()+450;
    openChatMenu(id,targetRow);
  },360);
});
document.addEventListener('pointermove',e=>{
  if(!longPressStart)return;
  if(Math.hypot(e.clientX-longPressStart.x,e.clientY-longPressStart.y)>10)clearLongPress();
},{passive:true});
document.addEventListener('pointerup',clearLongPress,{passive:true});
document.addEventListener('pointercancel',clearLongPress,{passive:true});
document.addEventListener('click',e=>{
  if(Date.now()<longPressSuppressUntil){e.stopPropagation();e.preventDefault();return;}
  if(tab==='chat'&&chatMenuMsgId&&!e.target.closest('.chat-action-bar,.chat-quick-btn')){
    closeChatMenu();
  }
},true);

document.addEventListener('click',e=>{
  if(tab!=='chat'||(!avatarOpen&&!ideasOpen))return;
  if(e.target.closest('.chat-composer'))return;
  if(avatarOpen)animatePanelClose('.avatar-popover',()=>{avatarOpen=false;draw();});
  if(ideasOpen)animatePanelClose('.ideas-popover',()=>{ideasOpen=false;draw();});
});

let chatSwipeStart=null;
let ptrState='idle',ptrStart=null,ptrLocked=false,ptrPull=0,ptrTimer=null,ptrEl=null;
const PTR_THRESHOLD=54;
function ensurePtrPill(){
  if(ptrEl&&document.body.contains(ptrEl))return ptrEl;
  ptrEl=document.createElement('div');
  ptrEl.id='ptr-pill';
  ptrEl.className='ptr-pill';
  ptrEl.setAttribute('aria-live','polite');
  ptrEl.innerHTML='<span class="ptr-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg></span><span class="ptr-label">Pull to refresh</span>';
  document.body.appendChild(ptrEl);
  return ptrEl;
}
function renderPtrPill(progress,label){
  const el=ensurePtrPill();
  const lbl=el.querySelector('.ptr-label');
  const ico=el.querySelector('.ptr-ico');
  el.classList.toggle('is-pulling',ptrState==='pulling'||ptrState==='ready');
  el.classList.toggle('is-ready',ptrState==='ready');
  el.classList.toggle('is-syncing',ptrState==='syncing');
  el.classList.toggle('is-done',ptrState==='done');
  if(ptrState==='idle'){
    el.style.transition='';
    el.style.transform='';
    el.style.opacity='';
    return;
  }
  if(ptrState==='pulling'||ptrState==='ready'){
    const p=Math.max(0,Math.min(1,progress));
    const y=-60+p*64;
    el.style.transition='none';
    el.style.opacity=String(Math.min(1,p*1.25));
    el.style.transform=`translate(-50%, ${y.toFixed(1)}px) scale(${(0.92+0.08*p).toFixed(3)})`;
    if(ico){
      ico.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>';
      ico.style.transform=ptrState==='ready'?'rotate(180deg)':`rotate(${Math.round(p*140)}deg)`;
    }
    if(lbl)lbl.textContent=label||(ptrState==='ready'?'Release to sync':'Pull to refresh');
    return;
  }
  el.style.transition='';
  el.style.opacity='1';
  el.style.transform='translate(-50%, 6px) scale(1)';
  if(ico){
    ico.style.transform='';
    if(ptrState==='syncing'){
      ico.innerHTML='<span class="ptr-spin"></span>';
    }else if(ptrState==='done'){
      ico.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>';
    }
  }
  if(lbl)lbl.textContent=label||(ptrState==='syncing'?'Syncing…':'Updated');
}
function finishForceSync(ok){
  if(ptrTimer){clearTimeout(ptrTimer);ptrTimer=null;}
  if(ptrState==='syncing'){
    ptrState='done';
    renderPtrPill(1,ok===false?'Sync failed':'Updated');
    if(ok!==false)haptic('confirm');
    draw();
    setTimeout(()=>{
      if(ptrState==='done'){
        ptrState='idle';
        renderPtrPill(0);
      }
    },900);
  }else{
    draw();
  }
}
window.__onForceSyncDone=finishForceSync;
window.triggerCadenceSync=function(){
  if(ptrState==='syncing')return false;
  ptrState='syncing';
  haptic('light');
  renderPtrPill(1,'Syncing…');
  try{
    if(typeof Phone!=='undefined'&&typeof Phone.forceSync==='function')Phone.forceSync();
    else if(typeof Phone!=='undefined'&&typeof Phone.resume==='function')Phone.resume();
  }catch(e){}
  if(ptrTimer)clearTimeout(ptrTimer);
  ptrTimer=setTimeout(()=>finishForceSync(false),15000);
  return true;
};

function isHorizontalScroller(el){
  let cur=el;
  while(cur && cur!==document.body){
    if(cur.matches?.('input, textarea, select, [contenteditable="true"], .av-row, .ideas-row, .ideas-chips, .avatar-popover, .ideas-popover'))return true;
    const cs=getComputedStyle(cur);
    if((cs.overflowX==='auto'||cs.overflowX==='scroll') && cur.scrollWidth>cur.clientWidth+4)return true;
    cur=cur.parentElement;
  }
  return false;
}
function canPullRefresh(target){
  if(ptrState==='syncing')return false;
  if(tab==='chat'||tab==='settings'||settingsPage)return false;
  if(document.querySelector('#cadence-tour, #message-editor'))return false;
  if(target?.closest?.('.chat-scroll,.chat-shell'))return false;
  if(isHorizontalScroller(target))return false;
  const sy=window.scrollY||document.documentElement.scrollTop||0;
  return sy<=2;
}
document.addEventListener('touchstart',e=>{
  chatSwipeStart=null;
  ptrStart=null;ptrLocked=false;ptrPull=0;
  if(e.touches.length!==1)return;
  const t=e.touches[0];
  if(canPullRefresh(e.target)){
    ptrStart={x:t.clientX,y:t.clientY};
  }
  if(Phone.mode()!=='jaanu')return;
  if(tab!=='overview'&&tab!=='chat')return;
  if(settingsPage||chatMenuMsgId||document.querySelector('#cadence-tour, #message-editor'))return;
  if(isHorizontalScroller(e.target))return;
  chatSwipeStart={x:t.clientX,y:t.clientY};
},{passive:true});
document.addEventListener('touchmove',e=>{
  if(e.touches.length!==1){
    chatSwipeStart=null;
    clearLongPress();
    if(ptrLocked){ptrState='idle';ptrLocked=false;ptrPull=0;renderPtrPill(0);}
    ptrStart=null;
    return;
  }
  if(!ptrStart)return;
  const t=e.touches[0];
  const dx=t.clientX-ptrStart.x, dy=t.clientY-ptrStart.y;
  const sy=window.scrollY||document.documentElement.scrollTop||0;
  if(!ptrLocked){
    if(dy<-6||sy>2||(Math.abs(dx)>14&&Math.abs(dx)>=Math.abs(dy))){
      ptrStart=null;
      return;
    }
    if(dy>10&&Math.abs(dy)>Math.abs(dx)*1.4&&sy<=2){
      ptrLocked=true;
      chatSwipeStart=null;
      clearLongPress();
    }else return;
  }
  if(ptrLocked){
    if(e.cancelable)e.preventDefault();
    ptrPull=Math.min(96,Math.max(0,dy*0.48));
    const nextState=ptrPull>=PTR_THRESHOLD?'ready':'pulling';
    if(nextState==='ready'&&ptrState!=='ready')haptic('light');
    ptrState=nextState;
    renderPtrPill(ptrPull/PTR_THRESHOLD);
  }
},{passive:false});
function endPtrTouch(){
  if(ptrLocked){
    const shouldSync=ptrState==='ready';
    ptrLocked=false;ptrStart=null;ptrPull=0;
    if(shouldSync)window.triggerCadenceSync();
    else{ptrState='idle';renderPtrPill(0);}
  }else{
    ptrStart=null;
  }
}
document.addEventListener('touchend',e=>{
  const wasPtr=ptrLocked;
  endPtrTouch();
  if(wasPtr||!chatSwipeStart||e.changedTouches.length!==1)return;
  const t=e.changedTouches[0];
  const dx=t.clientX-chatSwipeStart.x, dy=t.clientY-chatSwipeStart.y;
  chatSwipeStart=null;
  if(Phone.mode()!=='jaanu'||settingsPage||chatMenuMsgId)return;
  if(tab==='overview' && dx<-56 && Math.abs(dx)>Math.abs(dy)*1.4)select('chat');
  else if(tab==='chat' && dx>56 && Math.abs(dx)>Math.abs(dy)*1.4)select('overview');
},{passive:true});
document.addEventListener('touchcancel',()=>{
  chatSwipeStart=null;
  clearLongPress();
  endPtrTouch();
},{passive:true});

/* The message box is as tall as its text. Measuring it moves the list and the box's own scroll, so both are put back. */
function fitReplyBox(t){
  const list=chatPlace.list, top=list?.scrollTop, own=t.scrollTop;
  t.style.height='auto';
  t.style.height=Math.min(110,Math.max(34,t.scrollHeight))+'px';
  t.scrollTop=own;
  if(list)list.scrollTop=top;
  keepChatPlace();
}
function onReplyInput(el){
  const chars=Array.from(el.value);
  if(chars.length>160)el.value=chars.slice(0,160).join('');
  replyText=el.value;
  saveChatDraft();
  fitReplyBox(el);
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
  saveChatDraft();
  haptic('light');
  const finish=()=>{
    ideasOpen=false;
    const t=document.querySelector('#reply-text');
    if(t){t.value=replyText;fitReplyBox(t);}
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
  const activeQuote=quoteReply?{id:quoteReply.id,from:quoteReply.from,text:quoteReply.text}:null;
  const sentOk=activeQuote&&typeof Phone.sendReplyWithQuote==='function'
    ?Phone.sendReplyWithQuote(replyText,replyAvatar,JSON.stringify(activeQuote))
    :Phone.sendReply(replyText,replyAvatar);
  if(sentOk){
    playChatMsgSound();
    haptic('confirm');
    const lastId=Phone.replyLastId()||('local-'+Date.now());
    const sent=readLocalJson('cadenceChatSent',[]);
    const item={id:lastId,text:trimmed,avatar:replyAvatar,at:Date.now()};
    if(activeQuote)item.replyTo=activeQuote;
    sent.push(item);
    writeLocalJson('cadenceChatSent',sent.slice(-200));
    replyText='';
    quoteReply=null;
    saveChatDraft();
    avatarOpen=false;ideasOpen=false;chatForceScrollBottom=true;
    if(t){t.value='';t.style.height='';}
  }
  if(btn&&!reduced.matches)btn.animate([{transform:'scale(.9)'},{transform:'scale(1.06)'},{transform:'scale(1)'}],{duration:260,easing:'cubic-bezier(.16,1,.3,1)'});
  draw();
}

/* [tab, title, text, what to point at]. Without the last one it points at the tab's button. */
const tourSteps={
 jaanu:[
  ['overview','Welcome, Jaanu 💜','See when Vadu is working, free, or expected to start his next call. All times are in IST.'],
  ['overview','Live timers','The big clock shows how long Vadu has been on a call or stays free. When the stream ends, it shows the remaining work.','main .c-hero'],
  ['overview','Tonight','Tap a call or a free stretch to see its exact times.','main .c-card'],
  ['history','History','See earlier calls and how long they lasted.'],
  ['leaves','Leaves','Explore Vadu’s leave balance, cycle and recorded leave.'],
  ['chat','Chat with Vadu 💬','Text Vadu like SMS with emoji and avatars, and see his replies right here. Today’s chat wipes automatically each day.'],
  ['overview','Settings','Everything you can change lives behind this button.','main .c-gear'],
  ['settings','Alerts & connection','Check notification access, live timer access and battery status.','[data-setting="CONNECTION"] details'],
  ['settings','Finished-call alert','Choose whether finished-call alerts reach you, and whether Vadu’s messages notify you.','[data-setting="NOTIFICATIONS"] [data-tour="toggle-free"]'],
  ['settings','Sounds and messages','Preview the finished-call sound, add an MP3 or OGG, and edit the call and free messages.','[data-setting="PERSONAL TOUCHES"] .sound'],
  ['settings','Make it yours','Choose a pastel palette and turn gradients on or off. Add a Cadence widget from your home screen.','[data-setting="APPEARANCE"] .pastel-choice']
 ],
 vadu:[
  ['overview','Welcome, Vadu','Tonight shows your live call or idle timer, next call and the night so far in IST.','#vaduDashPanel .c-hero'],
  ['calls','Calls','Review previous calls, search by company or ticker, and inspect durations.'],
  ['month','Month','Explore your monthly shift calendar and work hours.'],
  ['leave','Leave','See accrued leave and the cycle. Add leave from your phone after enabling editing with your private code.'],
  ['overview','Settings','Alerts, connection and colours live behind this button.','#vaduDashPanel .c-gear'],
  ['settings','Your alerts','Choose Vadu mode for PC call alerts and check connection, notification and battery status.','[data-setting="CONNECTION"] details'],
  ['settings','Call alerts','Call-start alerts are for Vadu mode. Free-time and romantic alerts belong to Jaanu mode.','[data-setting="NOTIFICATIONS"]'],
  ['settings','Themes and widgets','Choose your Cadence palette, then add a widget from your home screen.','[data-setting="APPEARANCE"] .palette'],
  ['overview','Chat from Jaanu 💌','Her messages arrive in your Mac HUD chat window like SMS. Reply there anytime.']
 ]
};
let tourIndex=0,tourMode='';
function maybeTour(){try{if(!localStorage.getItem('cadence-tour-v1-'+Phone.mode()))startTour()}catch(e){}}
function startTour(){tourReturnFocus=document.activeElement;tourMode=Phone.mode();tourIndex=0;renderTour()}
function findTourTarget(step){return document.querySelector(step[3]||`nav button[data-tab="${step[0]}"]`);}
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
   overlay.dataset.closing='yes';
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
 settingsPage=step[3]?.match(/^\[data-setting="([^"]+)"/)?.[1]||'';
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
