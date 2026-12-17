const timelineStyle = document.createElement('style');
timelineStyle.textContent = `
.phone-timeline .track{height:48px;margin:4px 0 8px;overflow-x:auto;align-items:center}
.phone-timeline button{appearance:none;color:inherit;border:0;background:none;padding:0;text-align:left;min-height:44px}
.phone-timeline .segment{min-width:22px;display:flex;align-items:center;transition:transform .18s var(--ease),opacity .2s var(--ease)}
.phone-timeline .segment::before{content:"";width:100%;height:26px;border-radius:6px;background:var(--bar-sel);transform-origin:center;transition:height .24s var(--ease),opacity .22s var(--ease),transform .18s var(--ease),box-shadow .24s var(--ease)}
.phone-timeline .segment:active::before{transform:scaleY(.88)}
.phone-timeline .segment.gap::before{background:#343a47}
.phone-timeline .segment[aria-pressed=true]::before{height:36px;box-shadow:inset 0 0 0 2px var(--acc-hi)}
.phone-timeline .track.chosen button[aria-pressed=false]::before{opacity:.54}
.phone-timeline button.row{width:100%;border-top:1px solid var(--line);padding:12px 0;transition:background-color .22s var(--ease),padding .24s var(--ease),color .2s var(--ease),border-radius .24s var(--ease),transform .18s var(--ease),opacity .18s var(--ease);font-size:clamp(13px,3.7vw,16px)}
.phone-timeline button.row:active{transform:scale(.985);opacity:.86}
.phone-timeline .row.gap,.phone-timeline .row.gap b{color:var(--muted);font-size:13px}
.phone-timeline button.row[aria-pressed=true]{border-radius:12px;padding:12px 10px;background:rgba(var(--acc-rgb),.14);color:var(--acc-hi)}
.phone-timeline .interval-slot{overflow:hidden}
.phone-timeline .interval{padding:6px 0 16px;color:var(--acc-hi);font-size:14px}
.phone-timeline button:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
@media(prefers-reduced-motion:reduce){.phone-timeline .segment,.phone-timeline .segment::before,.phone-timeline button.row{transition-property:color,background-color,opacity,box-shadow;transition-duration:.15s}.phone-timeline .segment:active::before,.phone-timeline button.row:active{transform:none}}
`;
document.head.appendChild(timelineStyle);

let selectedInterval = '';
document.addEventListener('click', event => {
  const button = event.target.closest('.phone-timeline button[data-interval]');
  if (!button) return;
  const tl = button.closest('.phone-timeline');
  const slot = tl?.querySelector('.interval-slot');
  const id = button.dataset.interval;
  const prev = selectedInterval;
  selectedInterval = prev === id ? '' : id;
  if (slot && typeof reduced !== 'undefined' && !reduced.matches) {
    slot.getAnimations().forEach(a => a.cancel());
    if (prev && !selectedInterval) {
      const start = slot.offsetHeight;
      slot.dataset.animating = 'collapse';
      const anim = slot.animate(
        [{ height: start + 'px', opacity: 1, transform: 'translateY(0)' }, { height: '0px', opacity: 0, transform: 'translateY(-4px)' }],
        { duration: 200, easing: 'cubic-bezier(.4,0,1,1)' }
      );
      anim.onfinish = () => { delete slot.dataset.animating; draw(); };
      anim.oncancel = () => { delete slot.dataset.animating; };
      return;
    }
    const hadContent = !!prev;
    const prevH = slot.offsetHeight;
    draw();
    const freshSlot = document.querySelector(`.phone-timeline .interval-slot[data-tl="${tl.dataset.tl || ''}"]`) || tl?.querySelector('.interval-slot');
    if (freshSlot) {
      freshSlot.getAnimations().forEach(a => a.cancel());
      const endH = freshSlot.scrollHeight;
      if (hadContent) {
        freshSlot.animate(
          [{ height: prevH + 'px', opacity: .35, transform: 'translateY(4px)' }, { height: endH + 'px', opacity: 1, transform: 'translateY(0)' }],
          { duration: 220, easing: 'cubic-bezier(.16,1,.3,1)' }
        );
      } else {
        freshSlot.animate(
          [{ height: '0px', opacity: 0, transform: 'translateY(-4px)' }, { height: endH + 'px', opacity: 1, transform: 'translateY(0)' }],
          { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' }
        );
      }
    }
    return;
  }
  draw();
});

function timeline(title, rows) {
  const precise = ms => new Date(ms).toLocaleTimeString('en-US', {
    timeZone:'Asia/Kolkata', hour:'numeric', minute:'2-digit', second:'2-digit', hour12:true
  });
  let bars='', list='', detail='', end=0;
  function add(a,b,gap,name) {
    const id = (gap?'gap':'call') + a;
    const selected = id === selectedInterval;
    const label = gap?'Idle':(Phone.mode()==='vadu' && name?safe(name):'On call');
    const range = time(a)+' – '+(b===now?'Now':time(b));
    const duration = clock(b-a);
    const attrs = `type="button" data-interval="${id}" aria-pressed="${selected}" aria-label="${label}, ${range} IST, ${duration}"`;
    const kind = gap?' gap':'';
    bars += `<button class="segment${kind}" ${attrs} style="flex:${Math.max(1,b-a)}"></button>`;
    list += `<button class="row${kind}" ${attrs}><span>${gap?'Idle':(Phone.mode()==='vadu'&&name?safe(name)+'<small>'+range+'</small>':range)}</span><b>${duration}</b></button>`;
    if(selected) detail = `<div class="interval">${label} · ${duration}<small>${precise(a)} – ${precise(b)} IST</small></div>`;
  }
  for(const [a,b,name] of rows) {
    if(end && a>end) add(end,a,true);
    add(a,b,false,name);
    end=Math.max(end,b);
  }
  const key = rows.length ? rows[0][0] : title;
  return `<section class="phone-timeline" data-tl="${safe(key)}"><h2>${title}</h2>${list?
    '<div class="track'+(detail?' chosen':'')+'">'+bars+'</div><div class="interval-slot" data-tl="'+safe(key)+'">'+detail+'</div>'+list:
    '<small>No calls recorded</small>'}</section>`;
}
