/* Every plain <select> works like the Client picker: you type straight into the field and the list below narrows.
   The real <select> stays in the page, invisible, under a text box of the same size and look. It keeps the value,
   the options and the change events, so page code reading or setting select.value works as before.
   Skipped: <select multiple>, list boxes (size > 1), selects marked data-native and the short fixed lists in PLAIN. */
(function(){
  'use strict';
  if(window.__selSearch)return; window.__selSearch=true;
  var CARET='<svg class="ss-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  var css=
    '.ss-wrap{position:relative;display:block;min-width:0}'+
    '.ss-wrap.ss-inline{display:inline-block;vertical-align:middle}'+
    '.ss-wrap>select.ss-sel{opacity:0!important;pointer-events:none!important}'+
    '.ss-wrap>input.ss-in{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-height:0!important;min-width:0!important;max-width:none!important;margin:0!important;box-sizing:border-box!important;text-overflow:ellipsis;cursor:pointer}'+
    '.ss-wrap>input.ss-in:focus{cursor:text}'+
    '.ss-wrap>input.ss-in:disabled{cursor:not-allowed}'+
    '.ss-caret{position:absolute;right:8px;top:50%;width:16px;height:16px;transform:translateY(-50%);color:var(--muted,#6b7280);pointer-events:none}'+
    '.ss-list{position:fixed;z-index:10000;margin:0;padding:4px;list-style:none;overflow:auto;overscroll-behavior:contain;background:var(--surface,#fff);color:var(--ink,#1f2937);border:1px solid var(--line,#d6dde3);border-radius:10px;box-shadow:0 14px 34px -14px rgba(0,0,0,.35);box-sizing:border-box;font-size:14px;font-weight:400;text-align:left}'+
    '.ss-list li{padding:7px 10px;border-radius:7px;cursor:pointer;line-height:1.3;overflow-wrap:anywhere}'+
    '.ss-list li.act{background:var(--wsoft,var(--surface-2,#eef2f6))}'+
    '.ss-list li.sel{font-weight:600}'+
    '.ss-list li.dis{opacity:.5;cursor:default}'+
    '.ss-list li.none{color:var(--muted,#6b7280);cursor:default}';
  function addStyle(){var s=document.createElement('style');s.id='select-search-css';s.textContent=css;(document.head||document.documentElement).appendChild(s)}

  var MAX=300, VARS=['--surface','--surface-2','--ink','--line','--muted','--wc','--wsoft'];
  var LOOK=['fontSize','fontWeight','fontFamily','color','backgroundColor','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderTopStyle','borderRightStyle','borderBottomStyle','borderLeftStyle','borderTopColor','borderRightColor','borderBottomColor','borderLeftColor','borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius','paddingTop','paddingBottom','paddingLeft','textAlign'];
  var FLEX=['flexGrow','flexShrink','flexBasis','alignSelf','order'];
  var list=null, cur=null, shown=[], act=-1, quiet=false;
  function norm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim()}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  /* Short fixed lists stay plain dropdowns (PKJ, 18 Dec 2026): one click beats typing when there are only a few options.
     Branch selectors and filters, GST rate, payment mode, status / show / type filters, gender, marital status, WhatsApp,
     balance type, dose, food, appointment type, validity, billed, unit, department, role, EMI lender, cancel reason and
     settings. Long or growing lists (clients, items, staff, categories, cities, states, plans, bill pickers) stay searchable. */
  var PLAIN=[
    '[data-branch-select]','select[name=reportBranch]','#branch-dash-filter','#dr-branch','#rp-branch','#rp-month','#ce-branch','#ce-type','#c-br','#branch-dialog #branch','#cf-branch','#mf-branchIds','#branch-status',
    '#sf-gst','.it-gst','.pl-gst','#af-ogst','.al-gst','#qf-ogst','.ql-gst','#ex-gst','#mf-gst','#mf-gstPct',
    '[data-sp-mode]','#rf-mode','#ms-mode','#cb-mode','#sp-mode','#es-mode','#ex-mode','#vp-mode','#r-mode','[data-bank-acc]',
    '#i-status','[id$=-red-status]','[id$=-cancel-status]','#r-status','#tr-st','#ap-status','.ap-st','#cf-status','#ai-st','#mm-st','#cb-st','#wl-st','#ex-fs','#mf-status',
    '#pi-show','#ss-show','#ls-show','#pt','#ap-type','#apf-type',
    '#cf-gender','#cf-marital','#cf-wa','#cf-obtype','.cm-dose','.sm-dose','.cm-food','.sm-food',
    '#mf-validityUnit','#mf-billing','#mf-unit','#mf-role','#mf-visible','#mf-subvOn',
    '#ex-dept','#ex-fd','#er-d','#emi-l','#es-l','#mf-lenderId','#rs-sel','#wa-ttpl',
    '#hr-field-theme','#hr-field-locationProvider','#hr-field-attendanceApplicable','#hr-field-salStatus','#hr-field-salaryMode'
  ].join(',');
  function plain(sel){
    if(sel.matches(PLAIN))return true;
    if(sel.id==='sm-f'){var l=document.querySelector('label[for=sm-f]');return !!l&&/^\s*(branch|lender)\s*$/i.test(l.textContent)}
    return false;
  }
  function eligible(sel){return sel.tagName==='SELECT'&&!sel.multiple&&!(sel.size>1)&&!sel.hasAttribute('data-native')&&!sel.__ss&&!plain(sel)}
  function textOf(sel){var o=sel.options[sel.selectedIndex];return o?o.text:''}

  /* ---------- wrap one select ---------- */
  function enhance(sel){
    if(!eligible(sel)||!sel.parentNode)return;
    var wrap=document.createElement('span');wrap.className='ss-wrap';
    if(sel.style.width==='auto')wrap.classList.add('ss-inline');
    sel.parentNode.insertBefore(wrap,sel);wrap.appendChild(sel);
    var inp=document.createElement('input');
    inp.type='text';inp.className='ss-in';inp.autocomplete='off';inp.spellcheck=false;
    inp.setAttribute('role','combobox');inp.setAttribute('aria-expanded','false');inp.setAttribute('aria-autocomplete','list');
    wrap.appendChild(inp);wrap.insertAdjacentHTML('beforeend',CARET);
    sel.classList.add('ss-sel');sel.tabIndex=-1;sel.setAttribute('aria-hidden','true');
    var st={sel:sel,inp:inp,wrap:wrap};sel.__ss=st;inp.__ss=st;
    var wasFocused=document.activeElement===sel;
    sel.addEventListener('focus',function(){quiet=true;inp.focus();quiet=false});
    sel.addEventListener('change',function(){sync(sel)});
    inp.addEventListener('focus',function(){if(!quiet&&!inp.disabled)open(st,'');inp.select()});
    inp.addEventListener('mousedown',function(){if(document.activeElement===inp&&cur!==st)open(st,'')});
    inp.addEventListener('input',function(){open(st,inp.value,true)});
    inp.addEventListener('keydown',function(e){key(st,e)});
    inp.addEventListener('blur',function(){setTimeout(function(){if(document.activeElement!==inp&&cur===st)close()},120)});
    new MutationObserver(function(){sync(sel)}).observe(sel,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled','hidden','style','title','selected','label']});
    sync(sel);
    if(wasFocused){quiet=true;inp.focus();quiet=false}
  }
  function sync(sel){
    var st=sel.__ss;if(!st)return;
    var inp=st.inp,wrap=st.wrap;
    inp.disabled=sel.disabled;
    wrap.hidden=sel.hidden;wrap.style.display=sel.style.display==='none'?'none':'';
    if(sel.title)inp.title=sel.title;else inp.removeAttribute('title');
    var lab=sel.id&&document.querySelector('label[for="'+(window.CSS&&CSS.escape?CSS.escape(sel.id):sel.id)+'"]');
    var name=sel.getAttribute('aria-label')||(lab&&lab.textContent.replace(/\*/g,'').trim())||'';
    if(name)inp.setAttribute('aria-label',name);
    var cs=getComputedStyle(sel);
    LOOK.forEach(function(p){inp.style[p]=cs[p]});
    FLEX.forEach(function(p){wrap.style[p]=cs[p]});
    inp.style.paddingRight='30px';
    if(wrap.classList.contains('ss-inline')&&!st.padded){st.padded=true;sel.style.setProperty('padding-right',(parseFloat(cs.paddingRight)||0)+16+'px','important')}
    if(cur!==st||document.activeElement!==inp)inp.value=textOf(sel);
    inp.placeholder=inp.value?'':'Select';
  }

  /* ---------- the list ---------- */
  function buildList(){list=document.createElement('ul');list.className='ss-list';list.setAttribute('role','listbox');
    list.addEventListener('mousedown',function(e){e.preventDefault();var li=e.target.closest('li[data-i]');if(li&&!li.classList.contains('dis'))pick(+li.dataset.i)});
    list.addEventListener('mousemove',function(e){var li=e.target.closest('li[data-i]');if(li&&+li.dataset.i!==act){act=+li.dataset.i;hl(false)}});
  }
  function open(st,q,typed){
    if(!list)buildList();
    if(cur!==st){
      if(cur)close();
      cur=st;
      var cs=getComputedStyle(st.sel);VARS.forEach(function(v){var x=cs.getPropertyValue(v);if(x)list.style.setProperty(v,x.trim());else list.style.removeProperty(v)});
    }
    if(!list.isConnected)(st.sel.closest('dialog')||document.body).appendChild(list);
    var nq=typed?norm(q):'', o=Array.prototype.filter.call(st.sel.options,function(x){return !x.hidden}), selIx=-1;
    shown=[];
    for(var i=0;i<o.length;i++){if(!nq||norm(o[i].text).indexOf(nq)>=0){shown.push(o[i]);if(o[i].selected)selIx=shown.length-1}}
    var more=shown.length>MAX?shown.length-MAX:0, sh=more?shown.slice(0,MAX):shown;
    list.innerHTML=sh.length?sh.map(function(op,ix){var c=((op.selected?'sel':'')+(op.disabled?' dis':'')).trim();return '<li role="option" data-i="'+ix+'"'+(c?' class="'+c+'"':'')+(op.selected?' aria-selected="true"':'')+'>'+(esc(op.text)||'&nbsp;')+'</li>'}).join('')+(more?'<li class="none">'+more+' more. Keep typing to narrow the list.</li>':''):'<li class="none">No matches</li>';
    act=nq?first(0,1):(selIx>=0&&selIx<MAX?selIx:-1);
    st.inp.setAttribute('aria-expanded','true');
    place();hl(true);
  }
  function close(){
    if(!cur)return;var st=cur;cur=null;
    if(list&&list.isConnected)list.remove();
    st.inp.setAttribute('aria-expanded','false');st.inp.value=textOf(st.sel);st.inp.placeholder=st.inp.value?'':'Select';
  }
  function first(from,dir){var n=Math.min(shown.length,MAX);for(var i=from;i>=0&&i<n;i+=dir)if(!shown[i].disabled)return i;return -1}
  function move(d){var n=Math.min(shown.length,MAX);if(!n)return;var i=act<0?(d>0?-1:n):act,dir=d>0?1:-1,k=Math.abs(d),last=act;while(k-->0){var j=i+dir;while(j>=0&&j<n&&shown[j].disabled)j+=dir;if(j<0||j>=n)break;i=j;last=j}act=last;hl(true)}
  function hl(scroll){Array.prototype.forEach.call(list.querySelectorAll('li[data-i]'),function(li){var on=+li.dataset.i===act;li.classList.toggle('act',on);if(on&&scroll)li.scrollIntoView({block:'nearest'})})}
  function place(){
    if(!cur)return;
    var r=cur.wrap.getBoundingClientRect();
    if(!cur.sel.isConnected||(!r.width&&!r.height)){close();return}
    var vw=window.innerWidth,vh=window.innerHeight,w=Math.min(Math.max(r.width,220),vw-16);
    var left=Math.min(Math.max(8,r.left),vw-w-8),below=vh-r.bottom-12,above=r.top-12,up=below<200&&above>below,room=Math.max(120,Math.min(260,up?above:below));
    list.style.width=w+'px';list.style.left=left+'px';list.style.maxHeight=room+'px';
    if(up){list.style.top='';list.style.bottom=(vh-r.top+4)+'px'}else{list.style.bottom='';list.style.top=(r.bottom+4)+'px'}
  }
  function pick(ix){
    var st=cur,op=shown[ix];if(!st||!op||op.disabled)return;
    var s=st.sel,changed=s.selectedIndex!==op.index;
    s.selectedIndex=op.index;close();
    if(changed){s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))}
    if(s.__ss&&s.isConnected){sync(s);if(document.activeElement===st.inp)st.inp.select()}
  }
  function key(st,e){
    var isOpen=cur===st&&list&&list.isConnected;
    if(e.key==='ArrowDown'){e.preventDefault();if(!isOpen)open(st,'');else move(1)}
    else if(e.key==='ArrowUp'){e.preventDefault();if(!isOpen)open(st,'');else move(-1)}
    else if(e.key==='PageDown'&&isOpen){e.preventDefault();move(8)}
    else if(e.key==='PageUp'&&isOpen){e.preventDefault();move(-8)}
    else if(e.key==='Enter'){if(isOpen){e.preventDefault();e.stopPropagation();if(act>=0)pick(act);else close()}}
    else if(e.key==='Escape'){if(isOpen){e.preventDefault();e.stopPropagation();close();st.inp.select()}}
    else if(e.key==='Tab'){if(isOpen){if(act>=0&&st.inp.value!==textOf(st.sel))pick(act);else close()}}
  }

  /* ---------- keep select.value and the text box in step when page code changes the select ---------- */
  function ownerSelect(el){for(var n=el,i=0;n&&i<3;n=n.parentNode,i++)if(n.tagName==='SELECT')return n;return null}
  function hook(proto,prop){var d=Object.getOwnPropertyDescriptor(proto,prop);if(!d||!d.set)return;
    Object.defineProperty(proto,prop,{configurable:true,enumerable:d.enumerable,get:d.get,set:function(v){d.set.call(this,v);var s=ownerSelect(this);if(s&&s.__ss)sync(s)}})}
  hook(HTMLSelectElement.prototype,'value');hook(HTMLSelectElement.prototype,'selectedIndex');hook(HTMLSelectElement.prototype,'disabled');
  hook(HTMLOptionElement.prototype,'selected');

  function scan(root){if(root.tagName==='SELECT')enhance(root);else if(root.querySelectorAll)Array.prototype.forEach.call(root.querySelectorAll('select'),enhance)}
  function start(){
    addStyle();scan(document.body);
    new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var a=ms[i].addedNodes;for(var j=0;j<a.length;j++)if(a[j].nodeType===1)scan(a[j])}}).observe(document.body,{childList:true,subtree:true});
  }
  if(document.body)start();else document.addEventListener('DOMContentLoaded',start);
  window.addEventListener('mousedown',function(e){if(cur&&!cur.wrap.contains(e.target)&&!(list&&list.contains(e.target)))close()},true);
  document.addEventListener('click',function(e){var l=e.target.closest&&e.target.closest('label');var s=l&&l.control;if(s&&s.__ss&&!s.disabled){var st=s.__ss;if(document.activeElement!==st.inp){quiet=true;st.inp.focus();quiet=false}open(st,'');st.inp.select()}});
  window.addEventListener('scroll',function(e){if(cur&&!(list&&list.contains(e.target)))place()},true);
  window.addEventListener('resize',function(){if(cur)place()});
})();
