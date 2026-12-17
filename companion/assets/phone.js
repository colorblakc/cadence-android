const main=document.querySelector('main'), tabs=[...document.querySelectorAll('nav button')];
let tab=0, previous='';
const day=86400000;
const ist=(t,opts)=>new Date(t).toLocaleString('en-US',{timeZone:'Asia/Kolkata',...opts});
const time=t=>ist(t,{hour:'numeric',minute:'2-digit',hour12:true});
const shift=t=>Math.floor((t+1800000)/day);
const date=t=>ist(t,{weekday:'short',day:'numeric',month:'short'});
function clock(ms){
  const s=Math.max(0,Math.floor(ms/1000));
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function card(kind,label,value,foot){
  const primary=kind==='work', ticking=value.includes(':');
  const glyph=tab===2?'<rect x="3" y="5" width="18" height="16" rx="4"/><path d="M8 3v4m8-4v4M3 10h18"/>':
    primary?'<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m7 1 2-2m-9 9 3-4"/>':
    '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>';
  const seconds=ticking?Number(value.slice(-2)):0;
  const dial=ticking?`<svg class="dial" viewBox="0 0 60 60" aria-hidden="true">
    <circle cx="30" cy="30" r="27" stroke="currentColor" stroke-width="4" opacity=".48" fill="none" stroke-dasharray="1.1 1.72743"/>
    <circle cx="30" cy="30" r="22" stroke="currentColor" stroke-width="1.7" opacity=".8" fill="none" stroke-dasharray="1 10.519"/>
    <path style="transform:rotate(${seconds*6}deg)" stroke="currentColor" stroke-linecap="round" stroke-width="1.6" d="M30 8V35"/><circle cx="30" cy="30" r="2.7" fill="currentColor"/></svg>`:'';
  return `<article class="metric ${primary?'primary':'secondary'}"><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">${glyph}</svg>${label}</h2><div class="value">${value}</div><div class="caption">${foot}</div>${dial}</article>`;
}

// Keep touch targets, focus, scroll offsets and animated controls alive between ticks.
function reconcile(node,fresh){
  if(node.nodeType===3){
    if(node.nodeValue!==fresh.nodeValue)node.nodeValue=fresh.nodeValue;
    return;
  }
  for(const name of node.getAttributeNames())if(!fresh.hasAttribute(name))node.removeAttribute(name);
  for(const {name,value} of fresh.attributes)if(node.getAttribute(name)!==value)node.setAttribute(name,value);
  if(node.tagName==='INPUT')node.checked=fresh.checked;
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
function moveIndicator(){
  const el=tabs[tab],style=el.parentElement.style;
  style.setProperty('--left',el.offsetLeft+'px');
  style.setProperty('--width',el.offsetWidth+'px');
}
window.addEventListener('resize',moveIndicator);
document.fonts.ready.then(moveIndicator);
let now;
function draw(){
  now=Date.now();
  document.documentElement.dataset.theme=Phone.theme();
  const d=JSON.parse(Phone.data()), status=Phone.status(), live=status==='Live'&&now-d.seen<45000;
  const start=live&&d.start, next=live&&d.next>now?d.next:0;
  const heading=(title,sub)=>`<div class="headline"><div><h1>${title}</h1><div class="sub">${sub}</div></div>${live?'<span class="signal">Live</span>':''}</div>`;
  const calls=(d.calls||[]).slice().reverse(),today=shift(now);
  if(start){
    const row=calls.find(r=>r[0]<=start+1000&&r[1]>=start);
    if(row)row[1]=now;else calls.push([start,now]);
  }
  const rows=k=>calls.filter(r=>shift(r[0])===k);
  let html='';
  if(tab===0){
    html=heading(live?(start?'On call':'Idle'):'Offline',live?
      (start?'Working since ':'Free since ')+time(start||d.idle)+' IST':
      (status==='Live'?'Waiting for update':status)+(d.seen?' · Last seen '+date(d.seen)+' '+time(d.seen)+' IST':''));
    if(!live)html+='<button class="btn" onclick="Phone.pair()">Connect to Cadence</button>';
    const t=today*day;
    html+=`<div class="goals"><div class="datechip"><b>${ist(t,{day:'numeric'})}</b><span>${ist(t,{month:'short'})}</span></div><div class="g-val">Tonight · ${rows(today).length} call${rows(today).length===1?'':'s'}<small>Shift resets at 5:00 AM IST</small></div></div>`;
    if(live){
      const files=d.left==null?'Checking files':d.left+' files left · '+d.mine+' assigned';
      html+=card('work',start?(d.ended?'Stream ended · Finishing up':d.ended===false?'Streaming':'On call'):'Idle time',
        clock(now-(start||d.idle)),start?files:(next?'Free until '+time(next)+' IST':'No next call shown'));
      if(start&&d.ended)html+=card('tat','Estimated work left',Math.ceil(d.low/60)+'–'+Math.ceil(d.high/60)+'<small>min</small>','Finish around '+time(now+d.low*1000)+' – '+time(now+d.high*1000)+' IST');
      if(next)html+=card('tat',start?'Next call in':'Free for',clock(next-now),'Next call · '+date(next)+' · '+time(next)+' IST');
      else if(start)html+='<div class="row">Next call <b>No time shown</b></div>';
    }
    html+=timeline('Timeline · IST',rows(today));
  }else if(tab===1){
    html=heading('History','Calls by shift · All times IST');
    const days=new Set([today-1,...calls.map(r=>shift(r[0])).filter(k=>k<today)]);
    for(const k of [...days].sort((a,b)=>b-a))html+=timeline((k===today-1?'Yesterday · ':'')+date(k*day),rows(k));
  }else if(tab===2){
    const l=d.leave,n=x=>+x.toFixed(2);
    html=heading('Leaves','Paid leave · Current cycle');
    if(l)html+=card('work','Available',n(l.accrued-l.used)+'<small>days</small>','Cycle started '+l.cycle)+card('tat','Accrued',n(l.accrued)+'<small>of '+l.annual+'</small>','Includes this month')+`<section><div class="row">Paid days used <b>${l.used}</b></div><div class="row">Monthly credit <b>${n(l.annual/12)}</b></div></section>`;
    else html+='<section>Leave balance unavailable</section>';
    if(l && l.today && l.monthly){
      let y=+l.cycle.slice(0,4), m=+l.cycle.slice(5,7)-1, last=l.today.slice(0,7), entries='';
      while(true){
        let k=y+'-'+String(m+1).padStart(2,'0'); if(k>last)break;
        const count=l.monthly[k]||0, label=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m,1)));
        entries=`<div class="row"><span>${label}</span><b>${count?count+' paid day'+(count===1?'':'s'):'No paid leave'}</b></div>`+entries;
        if(++m===12){m=0;y++;}
      }
      html+='<section><h2>Paid leave by month</h2>'+entries+'</section>';
      html+='<section><h2>Upcoming leave</h2>'+(l.upcoming&&l.upcoming.length?l.upcoming.map(x=>`<div class="row"><span>${x.day}</span><b>${x.type==='paid_leave'?'Paid leave':'Unpaid leave'}</b></div>`).join(''):'<small>No upcoming leave recorded</small>')+'</section>';
    }
  }else{
    const checks=JSON.parse(Phone.checks());
    const check=(title,ok,note,action,button)=>`<div class="row"><span>${title}<small>${note}</small></span><button class="link" onclick="${action}">${ok?'On':'Review'}${button?' · '+button:''}</button></div>`;
    const last=d.seen?'Last HUD update · '+date(d.seen)+' '+time(d.seen)+' IST':'Waiting for the first update';
    html=heading('Alerts','Choose when to get notified')+
      `<section><h2>Connection and notifications</h2><small>${status} · ${last}</small>`+
      check('App notifications',checks.notifications,'Needed for alerts and the live notification.',"Phone.openSettings('notifications')",'Settings')+
      check('Live timer notification',checks.live,'Keeps the timer in the notification drawer.',"Phone.openSettings('live')",'Settings')+
      check('Finished-call notification',checks.finished,'Controls the finished-call sound and alert.',"Phone.openSettings('finished')",'Settings')+
      check('Live monitoring',checks.monitor,checks.paired?'Keep monitoring on for live updates.':'Connect using the pairing code.',"Phone.resume()",checks.monitor?'Restart':'Start')+
      check('Battery optimization',checks.battery,'Allow background activity for more reliable updates.',"Phone.openSettings('battery')",'Settings')+
      check('Background restriction',!checks.restricted,checks.restricted?'Background activity is restricted.':'No Android background restriction detected.',"Phone.openSettings('app')",'Settings')+
      '</section><section>'+
      [['free','Call finished','High priority with a special chime when the portal returns to idle.'],['begin','Call started','When work begins on a call.'],['stream','Stream ended','Audio has stopped. Work may continue.'],['reminder','Next-call reminder','A gentle reminder up to five minutes before the next call.'],['rotation','Rotate finished-call messages','Cycle through your own messages when a call finishes.'],['goodnight','Goodnight after the shift','When the scheduled shift has ended and he is idle.'],['plans','A little time together','When at least an hour remains until the next known call.']].map(([key,title,note])=>
      `<label><span>${title}<small>${note}</small></span><input type="checkbox" onchange="Phone.toggle('${key}',this.checked)" ${Phone.enabled(key)?'checked':''}></label>`).join('')+
      `<label><span>Quiet hours<small>Pause call alerts during these hours, using this phone’s local time. The live timer continues.</small></span><input type="checkbox" ${checks.quiet?'checked':''} onchange="saveQuiet(this.checked)"></label>
      <div class="row"><span>From <input class="time-input" id="quiet-start" type="time" value="${checks.quietStart}" onchange="saveQuiet(${checks.quiet})"></span><span>Until <input class="time-input" id="quiet-end" type="time" value="${checks.quietEnd}" onchange="saveQuiet(${checks.quiet})"></span></div>
      <div class="row"><span>Call-start message<small>Choose a message for when work begins.</small></span><button class="link" onclick="editStartMessage()">Edit</button></div>
      <label><span>Heart on the widget<small>Show a heart when he is idle.</small></span><input type="checkbox" ${checks.heart?'checked':''} onchange="Phone.heart(this.checked)"></label>
      <div class="row"><span>Rotating messages<small>One message per line. Used when rotation is on.</small></span><button class="link" onclick="editRotation()">Edit</button></div>
      <div class="row"><span>Finished-call message<small>Choose the words shown in the notification.</small></span><button class="link" onclick="editMessage()">Edit</button></div>
      <div class="row"><div>Finished alert sound<small>${Phone.custom()?'Custom audio':'Cadence chime'}</small>
      <button class="link" onclick="Phone.chooseSound()">Choose MP3 or OGG</button>
      ${Phone.custom()?'<button class="link" onclick="Phone.resetSound()"> · Reset</button>':''}</div>
      <button class="sound" aria-label="Listen to finished alert" onclick="Phone.listen()"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14"/></svg></button></div></section>
      <section><h2>Theme</h2><div class="palette">${['Spectrum','Aurora','Ember','Lagoon'].map(name=>{
        const key=name.toLowerCase();
        return `<button data-theme="${key}" aria-pressed="${Phone.theme()===key}" onclick="changeTheme(this.dataset.theme)"><i></i>${name}</button>`;
      }).join('')}</div></section>`+
      '<section><h2>Live updates</h2><small>'+status+' · Includes the ongoing timer and widgets.</small><button class="btn" onclick="Phone.pair()">Connect</button>'+(Phone.enabled('run')?'<button class="btn steel" onclick="Phone.stop()">Pause</button>' :'')+'</section><button class="link" onclick="Phone.updates()">Check for updates</button>';
  }
  if(previous!==html){
    const fresh=document.createElement('main');
    fresh.innerHTML=html;
    reconcile(main,fresh);
    previous=html;
  }
}
function saveQuiet(enabled){Phone.quiet(enabled,document.querySelector('#quiet-start').value,document.querySelector('#quiet-end').value);draw();}
function editRotation(){Phone.editRotation();}
function editStartMessage(){const c=JSON.parse(Phone.checks());const v=prompt('Call-start message',c.startMessage);if(v!==null){Phone.startMessage(v);draw();}}
function editMessage(){const c=JSON.parse(Phone.checks());const v=prompt('Finished-call message',c.message);if(v!==null){Phone.message(v);draw();}}
function changeTheme(name){
  const apply=()=>{Phone.applyTheme(name);draw();};
  if(document.startViewTransition&&!reduced.matches)document.startViewTransition(apply);
  else apply();
}
function select(i){
  const direction=Math.sign(i-tab);
  tab=i;moveIndicator();tabs.forEach((b,k)=>b.setAttribute('aria-selected',k===i));draw();window.scrollTo(0,0);
  if(direction&&!reduced.matches)main.animate([{opacity:.25,transform:'translateX('+direction*16+'px)'},{opacity:1,transform:'translateX(0)'}],{duration:300,easing:'cubic-bezier(.16,1,.3,1)'});
}
tabs.forEach((b,i)=>b.onclick=()=>select(i));
document.querySelector('.mark').onclick=()=>select(0);
select(0);setInterval(draw,1000);
