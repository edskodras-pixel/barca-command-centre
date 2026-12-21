/* J.A.R.V.I.S. visual-only command layer. No microphone or voice controls. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  function mount(){
    const dashboard = $('page-dashboard');
    if (!dashboard || $('jarvis-console')) return;
    const panel = document.createElement('section');
    panel.className = 'jarvis-console';
    panel.id = 'jarvis-console';
    panel.setAttribute('aria-label','JARVIS visual operations panel');
    panel.innerHTML = `
      <div class="jarvis-cell">
        <div class="jarvis-label">J.A.R.V.I.S. // LOCAL OPERATIONS</div>
        <div class="jarvis-clock" id="jarvis-clock">--:--:--</div>
        <div class="jarvis-date" id="jarvis-date">Athens local time</div>
        <div class="jarvis-status"><span class="jarvis-led"></span><span>Desktop command interface active</span></div>
      </div>
      <div class="jarvis-cell">
        <div class="jarvis-label">DATA LINK</div>
        <div class="jarvis-status"><span class="jarvis-led warn" id="jarvis-feed-led"></span><span id="jarvis-feed">Checking Barça data feed</span></div>
        <div class="jarvis-alert" id="jarvis-feed-detail">Public football data connection status</div>
      </div>
      <div class="jarvis-cell">
        <div class="jarvis-label">QUICK SYSTEM CONTROLS</div>
        <div class="jarvis-shortcuts">
          <button data-jump="matches">MATCHES</button><button data-jump="tactics">TACTICS</button>
          <button data-jump="battle">PLAYER BATTLE</button><button data-jump="news">NEWS</button>
        </div>
        <div class="jarvis-alert" id="jarvis-alert"><span class="jarvis-accent">SYSTEM NOTE</span> Visual mode enabled. Voice commands are disabled.</div>
      </div>`;
    const hero = dashboard.querySelector('.hero-panel');
    if (hero) hero.insertAdjacentElement('afterend', panel); else dashboard.prepend(panel);
    panel.addEventListener('click', e => {
      const btn=e.target.closest('[data-jump]');
      if(!btn) return;
      const target=document.querySelector('.nav-item[data-page="'+btn.dataset.jump+'"]');
      if(target) target.click();
    });
    function tick(){
      const now=new Date();
      const clock=$('jarvis-clock'), date=$('jarvis-date');
      if(clock) clock.textContent=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Athens',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(now);
      if(date) date.textContent=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Athens',weekday:'long',day:'2-digit',month:'long',year:'numeric'}).format(now)+' · ATHENS';
    }
    tick(); setInterval(tick,1000);
    const feed=$('connection-label');
    function syncFeed(){
      const value=feed?.textContent?.trim() || 'Checking data feed';
      const good=/connected|online|ready/i.test(value);
      if($('jarvis-feed')) $('jarvis-feed').textContent=value.toUpperCase();
      if($('jarvis-feed-led')) $('jarvis-feed-led').classList.toggle('warn',!good);
      if($('jarvis-feed-detail')) $('jarvis-feed-detail').textContent=good?'Live data link responding':'Waiting for the local football data service';
    }
    if(feed){new MutationObserver(syncFeed).observe(feed,{childList:true,subtree:true,characterData:true});}
    syncFeed();
    const alert=$('jarvis-alert');
    const live=$('stat-live');
    function syncLive(){
      const count=Number(live?.textContent);
      if(alert && Number.isFinite(count) && count>0) alert.textContent='LIVE MATCH DETECTED · Barça match activity is being tracked on the match dashboard';
    }
    if(live){new MutationObserver(syncLive).observe(live,{childList:true,subtree:true,characterData:true});}
    syncLive();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount); else mount();
})();
