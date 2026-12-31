/* IdPVault - pages/fleet.js: all-tenants dashboard (cards, charts, unbacked changes, MSP renewals). Split from index.html (v1.2 Phase 1a). */
async function loadRenewals(){
  const el = document.getElementById('renewalpanel'); if(!el) return;
  if(!(me && me.role==='admin' && (me.features||[]).includes('msp'))){ el.classList.add('hidden'); return; }
  try {
    const r = await api('/orgs/renewals?days=60');
    if(!r.length){ el.classList.add('hidden'); return; }
    el.innerHTML = `<section class="panel"><h2>Client renewals - next 60 days</h2>
      <table><thead><tr><th>Org</th><th>Renewal date</th><th>Billing</th></tr></thead><tbody>` +
      r.map(o=>`<tr><td>${esc(o.name)}</td>
        <td>${o.overdue?`<span class="st-failed">${fmtUS(o.renewal_date)} (overdue)</span>`:fmtUS(o.renewal_date)}</td>
        <td class="muted">${esc(o.billing_memo||'-')}${o.billing_cadence?` · ${o.billing_cadence}`:''}</td></tr>`).join('') +
      `</tbody></table></section>`;
    el.classList.remove('hidden');
  } catch { el.classList.add('hidden'); }
}

/* ---------- dashboard cards ---------- */
function fmtBytes(n){ if(!n) return '0 B'; const u=['B','KB','MB','GB']; let i=0; while(n>=1024&&i<u.length-1){n/=1024;i++;} return n.toFixed(i?1:0)+' '+u[i]; }
let _dashData = null;
async function loadDashboard(){
  const el = document.getElementById('statcards'); if(!el) return;
  try {
    const d = await api('/dashboard/summary');
    _dashData = d; paintRunStatus();
    const cov = d.coverage, pct = cov.total ? Math.round(cov.ok/cov.total*100) : 0;
    const covClass = cov.total===0?'':cov.ok===cov.total?'good':pct>=50?'warn':'bad';
    const unknown = d.tenants.filter(t=>t.unbacked_changes==null).length;
    const manual = d.tenants.filter(t=>t.backup_health==='manual').length;
    const unbacked = d.tenants.reduce((a,t)=> a + (t.unbacked_changes||0), 0);
    el.innerHTML = `
      <div class="card ${covClass}"><svg class="gauge" aria-hidden="true" viewBox="0 0 84 84"><circle cx="42" cy="42" r="35" pathLength="100"/><circle cx="42" cy="42" r="35" pathLength="100" stroke-dasharray="${cov.total?100*cov.ok/cov.total:0} 100" transform="rotate(-90 42 42)"/></svg><div class="lbl2">Backup coverage</div><meter aria-label="Complete backups" min="0" max="${cov.total||1}" value="${cov.ok}" ${cov.total?'':'hidden'}></meter><div class="big">${cov.total? (cov.ok===cov.total?'100%':Math.min(pct,99)+'%') : '-'}</div><div class="sub">${cov.ok}/${cov.total} complete · ${manual} manual</div></div>
      <div class="card"><div class="lbl2">Tenants</div><div class="big">${d.tenants.length}</div><div class="sub">${d.tenants.map(t=>t.provider).filter((v,i,a)=>a.indexOf(v)===i).join(', ')||'none'}</div></div>
      <div class="card ${unbacked>0?'warn':''}" style="cursor:pointer" role="button" aria-controls="unbackedpanel" aria-expanded="${!document.getElementById('unbackedpanel').classList.contains('hidden')}" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleUnbacked()}" onclick="toggleUnbacked()"><div class="lbl2">Provider events <span aria-hidden="true">▾</span></div><div class="big">${!d.tenants.length?'Not checked':unknown===d.tenants.length?'Unknown':unknown?unbacked+' known':unbacked}</div><div class="sub">${unknown ? unknown+' unchecked · incomplete' : 'since last backup'} · view details</div></div>
      <div class="card"><div class="lbl2">Storage used <span class="tipi" title="All backups across all tenants - config snapshots, Full-DR database dumps, and Users & Access snapshots">ⓘ</span></div><div class="big">${fmtBytes(d.storage_bytes)}</div><div class="sub">${d.events_7d} change events in 7 days</div></div>`;
    if(!document.getElementById('unbackedpanel').classList.contains('hidden')) renderUnbacked();
    loadCharts();
    loadRenewals();
  } catch(e){ _dashData=null; paintRunStatus(); el.innerHTML = `<div class="card bad"><div class="lbl2">Dashboard</div><div class="sub">${esc(e.message)}</div></div>`; }
}
let _trends = null, _charts = [];
function _cssVar(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
async function loadCharts(){
  const row = document.getElementById('chartrow');
  const VC = window.VChart && (window.VChart.VChart || window.VChart.default);
  if(!row || !VC) return;
  try { _trends = await api('/dashboard/trends'); } catch { return; }
  if(!(_trends.storage_by_tenant||[]).length){ row.classList.add('hidden'); return; }
  row.classList.remove('hidden');
  renderCharts();
}
function renderCharts(){
  const VC = window.VChart && (window.VChart.VChart || window.VChart.default);
  if(!VC || !_trends) return;
  _charts.forEach(c=>{ try{ c.release(); }catch{} }); _charts = [];
  const light = document.documentElement.dataset.theme === 'light';
  const G = _cssVar('--green'), A = _cssVar('--amber'), R = _cssVar('--red'),
        B = _cssVar('--accent'), V = _cssVar('--violet'), GD = _cssVar('--gold');
  const base = { background: 'transparent' };
  const opts = el => ({ dom: el, theme: light ? 'light' : 'dark' });
  const md = s => s.slice(5);   // YYYY-MM-DD -> MM-DD
  const evRows = [];
  (_trends.events_daily||[]).forEach(d=>['add','update','delete'].forEach(k=>evRows.push({date: md(d.date), type: k, n: d[k]||0})));
  const runRows = [];
  (_trends.runs_daily||[]).forEach(d=>['ok','failed'].forEach(k=>runRows.push({date: md(d.date), type: k, n: d[k]||0})));
  const stRows = (_trends.storage_by_tenant||[]).map(s=>({name: s.name, mb: Math.max(Math.round(s.bytes/1048576*10)/10, 0.1)}));
  const specs = [
    ['ch_events', {...base, type:'bar', data:[{id:'d', values: evRows}], xField:'date', yField:'n',
      seriesField:'type', stack:true, color:[G, A, R],
      legends:{visible:true, orient:'bottom', item:{label:{style:{fontSize:11}}}},
      axes:[{orient:'left', label:{style:{fontSize:10}}, grid:{visible:false}},
            {orient:'bottom', label:{style:{fontSize:9}, sampling:true}}]}],
    ['ch_runs', {...base, type:'bar', data:[{id:'d', values: runRows}], xField:'date', yField:'n',
      seriesField:'type', stack:true, color:[B, R],
      legends:{visible:true, orient:'bottom', item:{label:{style:{fontSize:11}}}},
      axes:[{orient:'left', label:{style:{fontSize:10}}, grid:{visible:false}},
            {orient:'bottom', label:{style:{fontSize:9}, sampling:true}}]}],
    ['ch_storage', {...base, type:'pie', data:[{id:'d', values: stRows}], valueField:'mb',
      categoryField:'name', innerRadius:0.62, outerRadius:0.85, color:[B, GD, V, G, A, R],
      label:{visible:false},
      legends:{visible:true, orient:'bottom', item:{label:{style:{fontSize:11}}}},
      tooltip:{mark:{content:[{key: d=>d.name, value: d=>d.mb+' MB'}]}}}],
  ];
  specs.forEach(([id, spec])=>{
    const el = document.getElementById(id); if(!el) return;
    el.innerHTML = '';
    try { const ch = new VC(prefersReducedMotion() ? {...spec, animation:false} : spec, opts(el)); ch.renderSync ? ch.renderSync() : ch.render(); _charts.push(ch); }
    catch(e){ console.warn('chart', id, e); }
  });
}
function toggleUnbacked(){
  const el = document.getElementById('unbackedpanel');
  const trigger=document.querySelector('[aria-controls="unbackedpanel"]');
  const opening=el.classList.contains('hidden');
  trigger?.setAttribute('aria-expanded',String(opening));
  if(!opening){ el.classList.add('hidden'); trigger?.focus(); return; }
  renderUnbacked(); el.classList.remove('hidden');
}
function renderUnbacked(){
  const el = document.getElementById('unbackedpanel');
  const d = _dashData; if(!d) return;
  const priority=t=>t.last_run?.status!=='ok'?0:t.unbacked_changes==null?1:t.unbacked_changes>0?2:3;
  const rows = [...d.tenants].sort((a,b)=>priority(a)-priority(b)).map(t=>{
    const tt = _tenants.find(x=>x.id===t.id);
    const cnt = t.unbacked_changes;
    const cntCell = cnt==null ? '<span class="muted">Not checked <span class="tipi" title="No successful backup yet, or the provider does not report admin events">ⓘ</span></span>' : (cnt>0?`<span class="ev-update"><b>${cnt}</b></span>`:'0');
    const lastCell = t.last_run ? `${fmtSnap(t.last_run.ts)}${t.last_run.status!=='ok'?` <span class="st-failed">(${t.last_run.status})</span>`:''}` : '<span class="muted">never</span>';
    const btn = (me && (me.role==='admin' || me.role==='org_admin')) ? `<button ${tt&&tt.active===false?`disabled title="${LIC_TIP_TENANT}"`:''} onclick="backupNow(${t.id}, this)">Backup config now${tt&&tt.active===false?' '+TIPI:''}</button>` : '';
    return `<tr><td><a class="tenant-link" href="#/t/${encodeURIComponent(t.id)}/overview">${esc(t.name)}</a></td><td>${provTag(t.provider)}</td><td>${cntCell}</td><td class="muted">${lastCell}</td><td>${btn}</td></tr>`;
  }).join('');
  el.innerHTML = `<section class="panel"><h2>Provider events since backup <span class="spacer"></span><button onclick="toggleUnbacked()">Close</button></h2>
    <p class="muted" style="font-size:.8rem;margin-bottom:8px">Events are not configuration differences. Open a tenant to compare its last provider check with the backup. No recorded events does not mean nothing changed.</p>
    <table><thead><tr><th>Tenant</th><th>Provider</th><th>Provider events</th><th>Last backup</th><th></th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function paintRunStatus(){
  const rows=new Map((_dashData?.tenants||[]).map(t=>[String(t.id),t]));
  document.querySelectorAll('#tenantbody [data-run]').forEach(cell=>{
    const tenant=rows.get(cell.dataset.run);
    cell.replaceChildren();
    if(!tenant){cell.textContent='Not checked';return;}
    const run=tenant.last_run;
    const health=tenant.backup_health||'unknown';
    const status=document.createElement('strong'),time=document.createElement('small');
    status.textContent=run?'Run: '+(run.status==='ok'?'OK':String(run.status||'unknown').replaceAll('_',' ')):'No run yet';
    status.className='run-label';
    if(run?.status==='ok' && ['manual','scheduled'].includes(health))status.classList.add('recorded');
    else if(run)status.classList.add('attention');
    const detail=document.createElement('small');
    detail.textContent='Backup health: '+health;
    time.textContent=run?.ts?fmtSnap(run.ts):'';
    cell.append(status,time,detail);
  });
}
