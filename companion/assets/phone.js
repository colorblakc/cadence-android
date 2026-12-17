const main=document.querySelector('main'), tabs=[...document.querySelectorAll('nav button')];
let tab=0, previous='', checklistOpen=false, settingsPage='';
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
  document.documentElement.dataset.mode=Phone.mode();
  document.documentElement.dataset.pastel=Phone.jaanuTheme();
  const d=JSON.parse(Phone.data()), status=Phone.status(), live=status==='Live'&&now-d.seen<45000;
  const start=live&&d.start, next=live&&d.next>now?d.next:0;
  const heading=(title,sub)=>`<div class="headline"><div><h1>${title}</h1><div class="sub">${sub}</div></div>${live?'<span class="signal">Live</span>':''}</div>`;
  const calls=(d.calls||[]).slice().reverse(),today=shift(now);
  if(start){
    const row=calls.find(r=>r[0]<=start+1000&&r[1]>=start);
    if(row)row[1]=now;else calls.push([start,now,d.callName||'']);
  }
  const rows=k=>calls.filter(r=>shift(r[0])===k);
  let html='';
  if(tab===0){
    html=heading(live?(start?(Phone.mode()==='jaanu'?'Vadu is on call':'On call'):(Phone.mode()==='jaanu'?'Vadu is free':'Idle')):'Offline',live?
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
      if(next)html+=card('tat',start?'Next call in':'Free for',clock(next-now),(Phone.mode()==='vadu'&&d.callName?safe(d.callName)+' · ':'Next call · ')+date(next)+' · '+time(next)+' IST');
      else if(start)html+='<div class="row">Next call <b>No time shown</b></div>';
    }
    if(live && Phone.mode()==='jaanu' && d.longEvent && (start||next))html+='<section><h2>Long event</h2><small>Vadu may need 2–3 hours or longer before Vadu is free. This is an estimate.</small></section>';
    if(live && Phone.mode()==='jaanu' && d.eta && d.eta.label && now-d.eta.at<12*3600000 && (start || !d.finished || d.finished<d.eta.at)){
      const hrs={'<1 hour':[0,1],'1–2 hours':[1,2],'2–3 hours':[2,3],'3–4 hours':[3,4],'4+ hours':[4,0]}[d.eta.label];
      const estimate=hrs?(hrs[0]===0?'By '+time(d.eta.at+hrs[1]*3600000):hrs[1]?time(d.eta.at+hrs[0]*3600000)+' – '+time(d.eta.at+hrs[1]*3600000):'After '+time(d.eta.at+hrs[0]*3600000))+' IST':'';
      const addon=d.eta.message||(['<1 hour','1–2 hours'].includes(d.eta.label)?'I’ll be there soon 🫶':'Sorry bacchu, it might take a bit of time 🥺');
      html+='<section><h2>'+safe(etaGreeting(d.eta.name))+'</h2><small>'+safe(addon)+' · '+safe(d.eta.label)+(estimate?' · '+estimate:'')+'</small></section>';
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
    const checks=JSON.parse(Phone.checks()), jaanu=checks.mode==='jaanu';
    const last=d.seen?'Last update · '+date(d.seen)+' '+time(d.seen)+' IST':'Waiting for the first update';
    const items=[
      ['App notifications',checks.notifications,'Allow alerts and the live timer.',"Phone.openSettings('notifications')"],
      ['Live timer',checks.live,'Show the ongoing notification.',"Phone.openSettings('live')"],
      ...(jaanu?[['Finished-call alert',checks.finished,'Allow the finished-call sound.',"Phone.openSettings('finished')"]]:[]),
      ['Monitoring',checks.monitor,checks.paired?'Keep live updates running.':'Connect with the pairing code.',"Phone.resume()"],
      ['Battery optimization',checks.battery,'Allow background activity for more reliable updates.',"Phone.openSettings('battery')"],
      ['Background activity',!checks.restricted,checks.restricted?'Background activity is restricted.':'Android reports no restriction.',"Phone.openSettings('app')"]
    ];
    const issues=items.filter(x=>!x[1]), row=([title,ok,note,action])=>`<button class="setting-row" onclick="${action}"><span>${title}<small>${note}</small></span><b class="${ok?'good':'attention'}">${ok?'On':'Review'} ›</b></button>`;
    const toggle=(key,title,note)=>`<label class="setting-row"><span>${title}<small>${note}</small></span><input type="checkbox" onchange="Phone.toggle('${key}',this.checked)" ${Phone.enabled(key)?'checked':''}></label>`;
    html=heading('Settings','Make Cadence yours');
    if(issues.length&&!checks.hideChecklistReminder)html+=`<aside class="notice"><div><b>Some settings need attention</b><small>${issues.length} ${issues.length===1?'item':'items'} to review for reliable updates.</small></div><div class="notice-actions"><button onclick="openChecklist()">Review</button><button onclick="Phone.dismissChecklist();draw()">Don’t remind again</button></div></aside>`;
    html+=`<div class="group-title">YOUR MODE</div><section class="settings-group mode-group"><button class="setting-row" onclick="changeMode('vadu')"><span>Vadu<small>Current Cadence colors · PC call alerts</small></span><b>${!jaanu?'✓':''}</b></button><button class="setting-row" onclick="changeMode('jaanu')"><span>Jaanu<small>Pastel colors · Updates about Vadu</small></span><b>${jaanu?'✓':''}</b></button></section>`;
    html+=`<div class="group-title">CONNECTION</div><section class="settings-group"><details ${checklistOpen?'open':''} ontoggle="checklistOpen=this.open"><summary><span>Connection & notifications<small>${issues.length?issues.length+' to review':'All checks complete'} · ${last}</small></span><b>⌄</b></summary>${issues.length?issues.map(row).join(''):'<div class="setting-empty">No settings need attention.</div>'}${items.filter(x=>x[1]).length?`<div class="setting-subtitle">READY</div>${items.filter(x=>x[1]).map(row).join('')}`:''}</details><button class="setting-row" onclick="Phone.pair()"><span>Connection<small>${status}</small></span><b>Connect ›</b></button>${Phone.enabled('run')?'<button class="setting-row" onclick="Phone.stop()"><span>Live updates</span><b>Pause ›</b></button>':''}</section>`;
    html+='<div class="group-title">NOTIFICATIONS</div><section class="settings-group">';
    if(jaanu){
      html+=toggle('free','Vadu is free','Alert when Vadu finishes and the portal is idle.')+toggle('begin','Vadu is on a call','When Vadu starts working.')+toggle('stream','Stream ended','Vadu may still be working.')+toggle('reminder','Next-call reminder','Up to five minutes before the next call.')+toggle('plans','Time together','When at least an hour remains before the next known call.')+toggle('goodnight','Goodnight','When the scheduled shift has ended and Vadu is idle.')+toggle('rotation','Rotate messages','Use your chosen messages for finished-call alerts.');
    }else html+='<div class="setting-copy">Cadence alerts you when a call appears on the PC or work begins. Free-time and romantic alerts are off in Vadu mode.</div>';
    html+=`<label class="setting-row"><span>Quiet hours<small>Mute call alerts during these hours in this phone’s local time.</small></span><input type="checkbox" ${checks.quiet?'checked':''} onchange="saveQuiet(this.checked)"></label><div class="setting-row quiet-row"><span>From <input class="time-input" id="quiet-start" type="time" value="${checks.quietStart}" onchange="saveQuiet(${checks.quiet})"></span><span>Until <input class="time-input" id="quiet-end" type="time" value="${checks.quietEnd}" onchange="saveQuiet(${checks.quiet})"></span></div></section>`;
    if(jaanu)html+=`<div class="group-title">PERSONAL TOUCHES</div><section class="settings-group"><button class="setting-row" onclick="editStartMessage()"><span>Call-start message</span><b>Edit ›</b></button><button class="setting-row" onclick="editMessage()"><span>Finished-call message</span><b>Edit ›</b></button><button class="setting-row" onclick="editRotation()"><span>Rotating messages</span><b>Edit ›</b></button><label class="setting-row"><span>Heart on widget<small>Show a heart when Vadu is free.</small></span><input type="checkbox" ${checks.heart?'checked':''} onchange="Phone.heart(this.checked)"></label><div class="setting-row"><span>Finished alert sound<small>${Phone.custom()?'Custom audio':'Cadence chime'}</small><button class="link" onclick="Phone.chooseSound()">Choose MP3 or OGG</button>${Phone.custom()?'<button class="link" onclick="Phone.resetSound()"> · Reset</button>':''}</span><button class="sound" aria-label="Listen to finished alert" onclick="Phone.listen()">▶</button></div></section>`;
    if(jaanu)html+=`<div class="group-title">APPEARANCE</div><section class="settings-group"><div class="pastel-palette">${[['rainbow','Pastel Rainbow Fantasy'],['dreams','Pastel Dreams'],['lavender','Lavender Dream'],['cucumber','Cucumber Crush']].map(([key,name])=>`<button class="pastel-choice" data-palette="${key}" aria-pressed="${Phone.jaanuTheme()===key}" onclick="changePastel(this.dataset.palette)"><span class="palette-preview"></span><span>${name}</span><b>${Phone.jaanuTheme()===key?'✓':''}</b></button>`).join('')}</div></section>`;
    if(!jaanu)html+=`<div class="group-title">APPEARANCE</div><section class="settings-group"><div class="palette">${['Spectrum','Aurora','Ember','Lagoon'].map(name=>{const key=name.toLowerCase();return `<button data-theme="${key}" aria-pressed="${Phone.theme()===key}" onclick="changeTheme(this.dataset.theme)"><i></i>${name}</button>`;}).join('')}</div></section>`;
    html+='<div class="group-title">APP</div><section class="settings-group"><button class="setting-row" onclick="Phone.updates()"><span>Check for updates</span><b>›</b></button></section>';
    const fragment=document.createElement('div');fragment.innerHTML=html;
    const groups={};fragment.querySelectorAll('.group-title').forEach(title=>{groups[title.textContent]=title.nextElementSibling.outerHTML;});
    const notice=fragment.querySelector('.notice')?.outerHTML||'';
    const nav=[['YOUR MODE','Mode','◉','#a98ad4'],['CONNECTION','Connection & notifications','⌁','#70a4e8'],['NOTIFICATIONS','Notifications','●','#ec8eaa'],...(jaanu?[['PERSONAL TOUCHES','Personal touches','♥','#df9ab7']]:[]),['APPEARANCE','Appearance','◐','#bea6e8'],['APP','About & updates','↻','#93b5ac']];
    const icons={
      'YOUR MODE':'<circle cx="12" cy="8" r="3.2"/><path d="M5 20c.5-4 3-6 7-6s6.5 2 7 6"/>',
      'CONNECTION':'<path d="M4 9a12 12 0 0 1 16 0M7 12a7 7 0 0 1 10 0M10 15a3 3 0 0 1 4 0"/><circle cx="12" cy="19" r="1"/>',
      'NOTIFICATIONS':'<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20h4"/>',
      'PERSONAL TOUCHES':'<path d="M12 20S3 15 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6-9 11-9 11z"/>',
      'APPEARANCE':'<circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16z"/>',
      'APP':'<path d="M19 8a8 8 0 1 0 1 5M19 3v5h-5"/>'
    };
    const menu=([key,name,icon,color])=>`<details class="settings-disclosure" ${settingsPage===key?'open':''} ontoggle="if(this.open && settingsPage!=='${key}'){settingsPage='${key}';draw()}else if(!this.open && settingsPage==='${key}'){settingsPage='';draw()}"><summary class="setting-row menu-row"><span><i class="settings-icon" style="--icon:${color}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg></i>${name}</span><b>⌄</b></summary><div class="disclosure-content">${groups[key]||''}</div></details>`;
    html=heading('Settings','')+notice+`<section class="settings-group settings-menu">${nav.slice(0,2).map(menu).join('')}</section><section class="settings-group settings-menu">${nav.slice(2,5).map(menu).join('')}</section>`+(nav.length>5?`<section class="settings-group settings-menu">${nav.slice(5).map(menu).join('')}</section>`:'');


  }
  if(previous!==html){
    const fresh=document.createElement('main');
    fresh.innerHTML=html;
    reconcile(main,fresh);
    previous=html;
  }
}
function openChecklist(){settingsPage='CONNECTION';checklistOpen=true;draw();document.querySelector('.settings-disclosure[open]')?.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'start'});}
function settingsNavigate(page){settingsPage=page;draw();window.scrollTo(0,0);}
function changeMode(mode){Phone.setMode(mode);draw();}
function changePastel(name){Phone.applyJaanuTheme(name);draw();}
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
