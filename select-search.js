/* Searchable dropdowns for every plain <select> in the app.
   The native <select> stays in the page and keeps its value, options, styling and change events,
   so existing code is untouched. Clicking it (or pressing Enter, Space, an arrow key or a letter
   while it has focus) opens a small panel with a search box and the filtered options instead of
   the browser's own list. Picking an option sets select.value and fires input + change.
   Skipped: <select multiple>, list boxes (size > 1), disabled selects and data-native selects. */
(function(){
  'use strict';
  if(window.__selSearch)return; window.__selSearch=true;
  var css=
    'select:not([multiple]):not([data-native]):not(:disabled){pointer-events:none}'+
    '.ss-panel{position:fixed;z-index:10000;background:var(--surface,#fff);color:var(--ink,#1f2937);border:1px solid var(--line,#d6dde3);border-radius:10px;box-shadow:0 14px 34px -14px rgba(0,0,0,.35);padding:6px;display:flex;flex-direction:column;gap:6px;font:inherit;font-size:14px;box-sizing:border-box}'+
    '.ss-panel input.ss-q{width:100%;min-height:36px;margin:0;padding:6px 10px;border:1px solid var(--line,#d6dde3);border-radius:8px;background:var(--surface,#fff);color:var(--ink,#1f2937);font:inherit;box-sizing:border-box;outline:none}'+
    '.ss-panel input.ss-q:focus{border-color:var(--wc,#146c78);outline:2px solid var(--wc,#146c78);outline-offset:-1px}'+
    '.ss-panel ul{list-style:none;margin:0;padding:0;overflow:auto;overscroll-behavior:contain}'+
    '.ss-panel li{padding:7px 10px;border-radius:7px;cursor:pointer;line-height:1.3;overflow-wrap:anywhere}'+
    '.ss-panel li.act{background:var(--wsoft,var(--surface-2,#eef2f6))}'+
    '.ss-panel li.sel{font-weight:600}'+
    '.ss-panel li.dis{opacity:.5;cursor:default}'+
    '.ss-panel li.none{color:var(--muted,#6b7280);cursor:default}';
  function addStyle(){var s=document.createElement('style');s.id='select-search-css';s.textContent=css;(document.head||document.documentElement).appendChild(s)}
  if(document.head)addStyle();else document.addEventListener('DOMContentLoaded',addStyle);

  var MAX=300, VARS=['--surface','--surface-2','--ink','--line','--muted','--wc','--wsoft'];
  var panel=null, input=null, list=null, cur=null, shown=[], act=-1;
  function norm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim()}
  function usable(sel){return sel&&sel.tagName==='SELECT'&&!sel.multiple&&!(sel.size>1)&&!sel.disabled&&!sel.hasAttribute('data-native')&&!(sel.closest&&sel.closest('fieldset:disabled'))}
  function visible(el){var r=el.getBoundingClientRect();return r.width>0&&r.height>0}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function opts(){return Array.prototype.filter.call(cur.options,function(o){return !o.hidden})}

  function build(){
    panel=document.createElement('div');panel.className='ss-panel';panel.setAttribute('data-ss','');
    panel.innerHTML='<input type="text" class="ss-q" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-autocomplete="list" placeholder="Type to search"><ul role="listbox"></ul>';
    input=panel.firstChild;list=panel.lastChild;
    input.addEventListener('input',function(){render(input.value)});
    input.addEventListener('keydown',function(e){
      if(e.key==='ArrowDown'){e.preventDefault();move(1)}
      else if(e.key==='ArrowUp'){e.preventDefault();move(-1)}
      else if(e.key==='PageDown'){e.preventDefault();move(8)}
      else if(e.key==='PageUp'){e.preventDefault();move(-8)}
      else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(act>=0)pick(act)}
      else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true)}
      else if(e.key==='Tab'){e.preventDefault();var s=cur;if(act>=0&&input.value)pick(act);else close(true);if(s)moveFocus(s,e.shiftKey?-1:1)}
    });
    list.addEventListener('mousedown',function(e){e.preventDefault();var li=e.target.closest('li[data-i]');if(li&&!li.classList.contains('dis'))pick(+li.dataset.i)});
    list.addEventListener('mousemove',function(e){var li=e.target.closest('li[data-i]');if(li&&+li.dataset.i!==act){act=+li.dataset.i;hl(false)}});
  }
  function moveFocus(from,dir){
    var all=Array.prototype.filter.call(document.querySelectorAll('input:not([type=hidden]),select,textarea,button,a[href],[tabindex]:not([tabindex="-1"])'),function(el){return !el.disabled&&visible(el)&&!(panel&&panel.contains(el))});
    var i=all.indexOf(from);if(i>=0&&all[i+dir])all[i+dir].focus();
  }
  function render(q){
    var nq=norm(q), o=opts(), selIx=-1;
    shown=[];
    for(var i=0;i<o.length;i++){var t=o[i].text;if(!nq||norm(t).indexOf(nq)>=0){shown.push(o[i]);if(o[i].selected)selIx=shown.length-1}}
    var more=shown.length>MAX?shown.length-MAX:0, sh=more?shown.slice(0,MAX):shown;
    list.innerHTML=sh.length?sh.map(function(op,ix){var c=(op.selected?'sel':'')+(op.disabled?' dis':'');return '<li role="option" data-i="'+ix+'"'+(c.trim()?' class="'+c.trim()+'"':'')+(op.selected?' aria-selected="true"':'')+'>'+(esc(op.text)||'&nbsp;')+'</li>'}).join('')+(more?'<li class="none">'+more+' more. Keep typing to narrow the list.</li>':''):'<li class="none">No matches</li>';
    act=nq?firstOk(0,1):(selIx>=0&&selIx<MAX?selIx:firstOk(0,1));
    hl(true);
  }
  function firstOk(from,dir){var n=Math.min(shown.length,MAX);for(var i=from;i>=0&&i<n;i+=dir)if(!shown[i].disabled)return i;return -1}
  function move(d){var n=Math.min(shown.length,MAX);if(!n)return;var i=act<0?(d>0?-1:n):act,dir=d>0?1:-1,steps=Math.abs(d),last=act;while(steps-->0){var j=i+dir;while(j>=0&&j<n&&shown[j].disabled)j+=dir;if(j<0||j>=n)break;i=j;last=j}act=last;hl(true)}
  function hl(scroll){Array.prototype.forEach.call(list.querySelectorAll('li[data-i]'),function(li){var on=+li.dataset.i===act;li.classList.toggle('act',on);if(on){if(scroll)li.scrollIntoView({block:'nearest'})}})}
  function place(){
    if(!cur||!cur.isConnected||!visible(cur)){close(false);return}
    var r=cur.getBoundingClientRect(), vw=window.innerWidth, vh=window.innerHeight, w=Math.min(Math.max(r.width,240),vw-16);
    var left=Math.min(Math.max(8,r.left),vw-w-8), below=vh-r.bottom-12, above=r.top-12, up=below<220&&above>below, room=Math.max(140,Math.min(380,up?above:below));
    panel.style.width=w+'px';panel.style.left=left+'px';
    list.style.maxHeight=Math.max(80,room-58)+'px';
    if(up){panel.style.top='';panel.style.bottom=(vh-r.top+4)+'px'}else{panel.style.bottom='';panel.style.top=(r.bottom+4)+'px'}
  }
  function open(sel,typed){
    if(cur===sel&&panel&&panel.isConnected){if(typed){input.value+=typed;render(input.value)}return}
    close(false);if(!panel)build();
    cur=sel;
    var cs=getComputedStyle(sel);VARS.forEach(function(v){var x=cs.getPropertyValue(v);if(x)panel.style.setProperty(v,x.trim());else panel.style.removeProperty(v)});
    var lab=(sel.id&&document.querySelector('label[for="'+(window.CSS&&CSS.escape?CSS.escape(sel.id):sel.id)+'"]'))||null;
    input.setAttribute('aria-label','Search '+((lab&&lab.textContent)||sel.getAttribute('aria-label')||'options').replace(/\*/g,'').trim());
    (sel.closest('dialog')||document.body).appendChild(panel);
    input.value=typed||'';
    render(input.value);place();
    input.focus({preventScroll:true});
    sel.setAttribute('aria-expanded','true');
  }
  function close(refocus){
    if(!panel||!panel.isConnected){cur=null;return}
    var s=cur;panel.remove();cur=null;
    if(s){s.setAttribute('aria-expanded','false');if(refocus&&s.isConnected)s.focus({preventScroll:true})}
  }
  function pick(ix){
    var op=shown[ix], s=cur;if(!op||op.disabled||!s)return;
    var changed=s.value!==op.value||s.selectedIndex!==op.index;
    s.selectedIndex=op.index;close(true);
    if(changed){s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))}
  }
  window.selectSearchClose=function(){close(false)};

  /* The select ignores the pointer (CSS above), so a tap lands on whatever is under it: find the select by position. */
  function selectAt(e){
    if(e.target&&e.target.tagName==='SELECT')return usable(e.target)?e.target:null;
    if(!e.target||!e.target.querySelectorAll||(panel&&panel.contains(e.target)))return null;
    var c=e.target.querySelectorAll('select'),x=e.clientX,y=e.clientY;
    for(var i=c.length-1;i>=0;i--){var r=c[i].getBoundingClientRect();if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)return c[i]}
    return null;
  }
  function onPointer(e){
    if(e.button)return;
    if(panel&&panel.isConnected&&panel.contains(e.target))return;
    var s=selectAt(e);
    if(s){
      e.preventDefault();e.stopPropagation();
      if(e.type==='click')return;
      if(!usable(s)){return}
      if(cur===s&&panel&&panel.isConnected){close(true);return}
      s.focus({preventScroll:true});open(s,'');return;
    }
    if(e.type==='mousedown'&&cur)close(false);
  }
  window.addEventListener('mousedown',onPointer,true);
  window.addEventListener('click',onPointer,true);
  window.addEventListener('keydown',function(e){
    var s=e.target;if(!s||s.tagName!=='SELECT'||!usable(s)||e.ctrlKey||e.metaKey)return;
    var k=e.key;
    if(k==='Enter'||k===' '||k==='F4'||k==='ArrowDown'||k==='ArrowUp'){e.preventDefault();e.stopPropagation();open(s,'');return}
    if(k.length===1&&!e.altKey){e.preventDefault();e.stopPropagation();open(s,k)}
  },true);
  window.addEventListener('scroll',function(e){if(cur&&!(panel&&panel.contains(e.target)))place()},true);
  window.addEventListener('resize',function(){if(cur)place()});
})();
