const timelineStyle = document.createElement('style');
timelineStyle.textContent = `
.phone-timeline .track{height:48px;margin:4px 0 8px;overflow-x:auto;align-items:center}
.phone-timeline button{appearance:none;color:inherit;border:0;background:none;padding:0;text-align:left;min-height:44px}
.phone-timeline .segment{min-width:22px;display:flex;align-items:center}
.phone-timeline .segment::before{content:"";width:100%;height:26px;border-radius:6px;background:var(--bar-sel);transition:height .2s var(--ease),opacity .2s}
.phone-timeline .segment.gap::before{background:#343a47}
.phone-timeline .segment[aria-pressed=true]::before{height:36px;box-shadow:inset 0 0 0 2px var(--acc-hi)}
.phone-timeline .track.chosen button[aria-pressed=false]::before{opacity:.54}
.phone-timeline button.row{width:100%;border-top:1px solid var(--line);padding:12px 0;transition:background-color .2s,padding .2s var(--ease);font-size:clamp(13px,3.7vw,16px)}
.phone-timeline .row.gap,.phone-timeline .row.gap b{color:var(--muted);font-size:13px}
.phone-timeline button.row[aria-pressed=true]{border-radius:12px;padding:12px 10px;background:rgba(var(--acc-rgb),.14);color:var(--acc-hi)}
.phone-timeline .interval{padding:6px 0 16px;color:var(--acc-hi);font-size:14px}
.phone-timeline button:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
@media(prefers-reduced-motion:reduce){.phone-timeline .segment::before,.phone-timeline button.row{transition:none}}
`;
document.head.appendChild(timelineStyle);

let selectedInterval = '';
document.addEventListener('click', event => {
  const button = event.target.closest('.phone-timeline button[data-interval]');
  if (!button) return;
  const id = button.dataset.interval;
  selectedInterval = selectedInterval === id ? '' : id;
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
  return `<section class="phone-timeline"><h2>${title}</h2>${list?
    '<div class="track'+(detail?' chosen':'')+'">'+bars+'</div>'+detail+list:
    '<small>No calls recorded</small>'}</section>`;
}
