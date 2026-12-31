/* IdPVault - pages/tenant.js: tenant CRUD, snapshots & diff, config restore, snapshot browser, Users & Access. Split from index.html (v1.2 Phase 1a). */
/* ---------- tenants ---------- */
function toggleAdd(){
  // the tenant form is shared between fleet (add) and the tenant Settings page (edit);
  // pull it back into the fleet host and reset to add-mode if it was last used elsewhere
  const f = document.getElementById('addform'), host = document.getElementById('fleet_formhost');
  if(f.parentElement !== host){ host.appendChild(f); f.classList.add('hidden'); resetForm(); }
  f.classList.toggle('hidden');
  if(f.classList.contains('hidden')) resetForm(); else onProviderChange();
}
function cancelTenantForm(){
  const f = document.getElementById('addform');
  const onSettings = f.parentElement === document.getElementById('t_settings_formhost');
  f.classList.add('hidden'); resetForm();
  if(onSettings && currentTenantId) location.hash = '#/t/' + currentTenantId + '/overview';
}
function mountTenantSettings(t){
  const host = document.getElementById('t_settings_formhost');
  const f = document.getElementById('addform');
  if(f.parentElement !== host){ host.innerHTML = ''; host.appendChild(f); }
  editTenant(t.id);
}
let overviewRevision=0;
function ownsOverview(id,rev){
  return rev===overviewRevision && id===currentTenantId && location.hash==='#/t/'+id+'/overview';
}
async function renderTenantOverview(t){
  const rev=++overviewRevision;
  window._ovState=null;
  _ex=null;
  for(const id of ['ex_objpanel','ex_detailpanel','t_chartrow','lv_results','t_ov_refreshu'])
    document.getElementById(id)?.classList.add('hidden');
  for(const id of ['ex_cats','t_overview_src']){
    const el=document.getElementById(id); if(el) el.textContent='';
  }
  const cards = document.getElementById('t_overview_cards');
  if(!cards) return;
  cards.innerHTML = '<div class="card"><div class="sub">Loading…</div></div>';
  document.getElementById('t_overview_body').innerHTML = '';
  let state = null, dash = null;
  try{ state = await api(`/tenants/${t.id}/state/summary`); }catch{}
  if(!ownsOverview(t.id,rev)) return;
  try{ dash = await api('/dashboard/summary'); }catch{}
  if(!ownsOverview(t.id,rev)) return;
  window._ovState = state;
  renderTenantOverviewView(t, state, dash);
  openExplorer(t);
  loadTenantCharts(t);
}
function renderTenantOverviewView(t, state, dash){
  const cards = document.getElementById('t_overview_cards');
  const body = document.getElementById('t_overview_body');
  if(!cards) return;
  const canW = me.role === 'admin' || me.role === 'org_admin';
  const inactive = t.active === false;
  const dt = dash && dash.tenants ? dash.tenants.find(x => x.id === t.id) : null;
  const lastRun = dt && dt.last_run;
  const issues = [];
  if(inactive) issues.push('license paused');
  if(!t.schedule_cron) issues.push('no backup schedule');
  const health=dt?.backup_health;
  if(!dt || !health || health==='unknown') issues.push('backup health unknown');
  else if(health==='partial') issues.push('partial backup');
  else if(health==='overdue') issues.push('backup overdue');
  else if(health!=='scheduled' && health!=='manual') issues.push('backup '+health);
  if(state?.coverage_unknown) issues.push('coverage unknown');
  else if(state?.comparison_excluded?.length || Object.keys(state?.unavailable||{}).length) issues.push('partial comparison');
  if(dt && !lastRun) issues.push('no backups yet');
  else if(lastRun && lastRun.status !== 'ok') issues.push('last backup ' + lastRun.status);
  const ok = state && state.available;
  const drift = ok && state.drift ? (state.drift.added + state.drift.removed + state.drift.changed) : null;
  const checked = ok && state.checked_at ? new Date(state.checked_at) : null;
  const ago = checked ? Math.max(0, Math.round((Date.now() - checked.getTime()) / 60000)) : null;
  const agoTxt = ago == null ? '' : (ago === 0 ? 'just now' : ago + 'm ago');
  const idSec = ok ? state.identity : null;
  const idDrift = idSec && idSec.drift ? (idSec.drift.added + idSec.drift.removed + idSec.drift.changed) : null;
  const idChecked = idSec && idSec.checked_at ? new Date(idSec.checked_at) : null;
  const idAgo = idChecked ? Math.max(0, Math.round((Date.now() - idChecked.getTime()) / 60000)) : null;
  const idAgoTxt = idAgo == null ? '' : (idAgo === 0 ? 'just now' : idAgo + 'm ago');
  const idSub = !idSec ? '' : (idSec.latest_snapshot == null
    ? 'run a Users &amp; Access backup first'
    : 'vs latest Users &amp; Access backup · checked ' + idAgoTxt);
  cards.innerHTML = `
    <div class="stat"><span class="sl">Backup health</span><span class="sv" style="color:${inactive ? 'var(--red)' : issues.length ? 'var(--amber)' : 'var(--green)'}">${inactive ? 'Paused' : issues.length ? 'Attention' : 'Excellent'}</span><span class="ss">${issues.length ? esc(issues.join(' · ')) : 'scheduled and running clean'}</span></div>
    <div class="stat"><span class="sl">Schedule</span><span class="sv">${esc(cronLabel(t.schedule_cron))}</span><span class="ss">keep ${t.retention_keep} snapshots</span></div>
    <div class="stat"><span class="sl">Last backup</span><span class="sv">${lastRun ? fmtSnapDay(lastRun.ts) : 'never'}</span><span class="ss">${lastRun && lastRun.status !== 'ok' ? '<span class="st-failed">' + esc(lastRun.status) + '</span>' : lastRun ? (health==='partial'?'partial coverage':health==='unknown'?'coverage unknown':'completed') : dt?'run one to get protected':'status unavailable'}</span></div>
    <a class="stat${idSec && tenantPages(t).some(p=>p.key==='identity') ? '' : ' last'}" style="cursor:pointer" href="#/t/${t.id}/changes" title="Open the Changes page - investigate what changed vs the latest backup"><span class="sl">Configuration differences <span class="tipi">ⓘ</span></span><span class="sv" style="color:${drift ? 'var(--amber)' : 'inherit'}">${drift == null ? '-' : drift}</span><span class="ss">${checked ? 'vs latest backup · checked ' + agoTxt : 'awaiting first live check'}</span></a>
    ${idSec && tenantPages(t).some(p=>p.key==='identity') ? `<a class="stat last" style="cursor:pointer" href="#/t/${t.id}/identity" title="Open the Users &amp; Access page - users, memberships, and assignments changed since the latest Users &amp; Access backup"><span class="sl">Unbacked Users &amp; Access changes <span class="tipi">ⓘ</span></span><span class="sv" style="color:${idDrift ? 'var(--amber)' : 'inherit'}">${idDrift == null ? '-' : idDrift}</span><span class="ss">${idSub}</span></a>` : ''}
    ${drift && canW && !inactive ? `<span class="actions"><button class="primary" onclick="backupNow(${t.id}, this)">Backup config now</button></span>` : ''}
    ${idDrift && canW && !inactive ? `<span class="actions"><button class="primary ua" onclick="identityBackupNowOv(${t.id}, this)">Backup Users &amp; Access now</button></span>` : ''}`;
  /* Partial-read warning. The IdP refused one or more resource types, so they
     are absent from live state AND from every snapshot taken this way. Said
     plainly on the Overview: a customer must never believe a backup is
     complete when a type was skipped. No new card - the card row stays even. */
  const unav = ok && state.unavailable ? Object.entries(state.unavailable) : [];
  body.innerHTML = (inactive ? '<p class="st-failed" style="font-size:.85rem">License limit reached - backup and restore are paused for this tenant. Manage your license in Administration &gt; License.</p>' : '')
    + (ok && state.coverage_unknown ? '<p role="status">Comparison unavailable. Backup coverage is unknown.</p>' : '')
    + (ok && state.comparison_excluded?.length ? '<p role="status">Partial comparison. Excluded: '+esc(state.comparison_excluded.join(', '))+'</p>' : '')
    + (unav.length ? `<p class="st-unsupported" style="font-size:.85rem">${unav.length} resource type${unav.length > 1 ? 's' : ''} could not be read from this IdP, so ${unav.length > 1 ? 'they are' : 'it is'} not included in backups: ${unav.map(([rt, why]) => `<b>${esc(rt)}</b> (${esc(why)})`).join(', ')}. Review provider permissions and capture a new backup.</p>` : '');
}
async function overviewRefresh(){
  const btn = document.getElementById('t_ov_refresh');
  if(btn.disabled) return;
  const rev=++overviewRevision;
  const t = _tenants.find(x => x.id === currentTenantId); if(!t) return;
  btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = 'Refreshing…';
  try{
    const state = await api(`/tenants/${t.id}/state/refresh`, {method:'POST'});
    const dash = await api('/dashboard/summary').catch(() => null);
    if(!ownsOverview(t.id,rev)) return;
    window._ovState = state;
    renderTenantOverviewView(t, state, dash);
    if(!_ex || _ex.tenantId!==t.id){openExplorer(t);loadTenantCharts(t);}
    else if(_ex.mode === 'current') await exLoadCats();
  }catch(e){ if(ownsOverview(t.id,rev)) toast(e.message, true); }
  finally { btn.disabled = false; btn.innerHTML = old; }
}
const LIC_TIP_TENANT = 'Over your license&#39;s tenant limit - backup &amp; restore paused for this tenant. Add a license in Administration &gt; License';
const LIC_TIP_IDENTITY = 'Users &amp; Access backup &amp; restore requires a paid license - add one in Administration &gt; License';
const MSP_TIP = 'Contact your MSP administrator to take this action';
async function loadTenants(strict=false){
  const tb = document.getElementById('tenantbody');
  const isAdmin = me.role === 'admin';
  tb.innerHTML = skelRows(6);
  try {
    const ts = await api('/tenants'); _tenants = ts;
    if(isAdmin){ try { _license = await api('/license'); } catch {} }
    const atLimit = _license && _license.max_tenants != null && ts.length >= _license.max_tenants;
    const addBtn = document.getElementById('addtenantbtn');
    if(addBtn && isAdmin){ addBtn.disabled = !!atLimit;
      addBtn.title = atLimit ? 'Tenant limit reached for your license - upgrade in Administration > License' : '';
      addBtn.innerHTML = '+ Add tenant' + (atLimit ? ' ' + TIPI : ''); }
    if(!ts.length){ tb.innerHTML = emptyRow(6, EI.db, 'No tenants yet', isAdmin?'<button class="primary" onclick="toggleAdd()">+ Add your first tenant</button>':''); return; }
    const identOk = ((me && me.features) || []).includes('identity');
    const canW = me.role==='admin' || me.role==='org_admin';
    const isViewer = me.role==='org_viewer';
    tb.innerHTML = ts.map(t => {
      const inactive = t.active === false;
      const lockT = inactive ? `disabled title="${LIC_TIP_TENANT}"` : '';
      const lockI = inactive ? `disabled title="${LIC_TIP_TENANT}"`
                  : (!identOk ? `disabled title="${LIC_TIP_IDENTITY}"` : '');
      return `<tr>
      <td><a class="tenant-link" href="#/t/${encodeURIComponent(t.id)}/overview">${esc(t.name)}</a><small class="tenant-slug">${esc(t.slug)}</small>${t.org_name?` <span class="muted" style="font-size:.72rem">· ${esc(t.org_name)}</span>`:''}${inactive?' <span class="muted" style="font-size:.72rem" title="'+LIC_TIP_TENANT+'">(license paused) <span class="tipi">ⓘ</span></span>':''}</td>
      <td>${provTag(t.provider)}</td>
      <td class="run-cell" data-run="${esc(String(t.id))}">Checking…</td>
      <td class="muted">${esc(cronLabel(t.schedule_cron))}</td>
      <td class="muted">${t.retention_keep}</td>
      <td class="ledger-actions">${canW ? `
        <button ${lockT} onclick="backupNow(${t.id}, this)">Backup config now${lockT?' '+TIPI:''}</button>
        <button onclick="location.hash='#/t/${t.id}/settings'">Edit</button>` : isViewer ? `
        <button disabled title="${MSP_TIP}">Backup config now ${TIPI}</button>
        <button disabled title="${MSP_TIP}">Edit ${TIPI}</button>` : ''}
        <button class="open-history" onclick="location.hash='#/t/${t.id}/backups'">Snapshots</button>
        ${canW ? (t.supports_identity===false ? `<button disabled title="Users &amp; Access backup isn't supported for this provider yet">Users &amp; Access ${TIPI}</button>` : `<button ${lockI} onclick="location.hash='#/t/${t.id}/identity'">Users &amp; Access${lockI?' '+TIPI:''}</button>`) : isViewer ? `<button disabled title="${MSP_TIP}">Users &amp; Access ${TIPI}</button>` : ''}
      </td></tr>`; }).join('');
    paintRunStatus();
  } catch(e){ if(strict===true){_tenants=[];throw e;} tb.innerHTML = `<tr><td colspan="6" class="muted">Failed to load: ${esc(e.message)}</td></tr>`; }
}
function editTenant(id){
  const t = _tenants.find(x=>x.id===id); if(!t) return;
  editingId = id;
  document.getElementById('addform').classList.remove('hidden');
  document.getElementById('formtitle').textContent = `Editing "${t.name}" - slug and provider are fixed; leave the token blank only if the provider URL stays the same.`;
  document.getElementById('f_name').value = t.name;
  document.getElementById('f_slug').value = t.slug;
  document.getElementById('f_provider').value = t.provider;
  onProviderChange();
  document.getElementById('f_url').value = t.base_url || '';
  document.getElementById('f_token').value = '';
  document.getElementById('f_token').placeholder = 'leave blank to keep current token';
  document.getElementById('f_clientid').value = '';
  document.getElementById('f_clientsecret').value = '';
  if(t.provider==='auth0'){ document.getElementById('f_clientid').placeholder='leave blank to keep current'; document.getElementById('f_clientsecret').placeholder='leave blank to keep current'; }
  schedSet('fs', t.schedule_cron || null);
  document.getElementById('f_keep').value = t.retention_keep;
  document.getElementById('f_dburl').value = '';
  document.getElementById('f_dbevents').value = (t.db_dump_exclude_events ? 'true' : 'false');
  document.getElementById('f_ident').value = (t.identity_enabled && !document.getElementById('f_ident').disabled) ? 'true' : 'false';
  schedSet('fi', t.identity_schedule_cron || null);
  document.getElementById('f_identkeep').value = t.identity_retention_keep || 14;
  document.getElementById('f_dburl').placeholder = t.db_dr ? 'full-DR configured - blank keeps it, a space clears it' : 'postgresql://… - optional, self-hosted only';
  document.getElementById('f_slug').disabled = true;
  document.getElementById('f_provider').disabled = true;
  document.getElementById('f_delete').classList.remove('hidden');
  fillTenantOrg(t.org_id);
}
function onProviderChange(){
  const p = document.getElementById('f_provider').value;
  const show = (id,on)=>document.getElementById(id).classList.toggle('hidden', !on);
  const isAuth0 = p==='auth0', hasIdentity = true;  // all providers support Users & Access now
  show('fd_token', !isAuth0); show('fd_clientid', isAuth0); show('fd_clientsecret', isAuth0);
  show('sec_dr', p==='authentik');   // whole Full-DR section is Authentik-only
  show('fd_ident', hasIdentity); 
  // License gate: Community has no 'identity' feature - lock the control instead
  // of letting the save fail with a 402.
  const licIdent = ((me && me.features) || []).includes('identity');
  const identSel = document.getElementById('f_ident');
  identSel.disabled = !licIdent;
  if(!licIdent) identSel.value = 'false';
  document.getElementById('f_ident_note').classList.toggle('hidden', licIdent);
  show('fd_identcron', hasIdentity && licIdent); show('fd_identkeep', hasIdentity && licIdent);
  document.getElementById('f_url').placeholder = isAuth0 ? 'https://acme.us.auth0.com' : p==='okta' ? 'https://acme.okta.com' : 'https://auth.acme.com';
  if(!editingId){
    document.getElementById('f_token').placeholder = p==='okta' ? 'paste SSWS API token - encrypted at rest' : 'paste token - encrypted at rest';
    const pname = isAuth0 ? 'Auth0' : p==='okta' ? 'Okta' : 'Authentik';
    document.getElementById('f_name').placeholder = `Acme ${pname}`;
    document.getElementById('f_slug').placeholder = `acme-${p}`;
  }
}
function resetForm(){
  editingId = null;
  document.getElementById('formtitle').textContent = '';
  document.getElementById('f_slug').disabled = false;
  document.getElementById('f_provider').disabled = false;
  document.getElementById('f_token').placeholder = 'paste token - encrypted at rest';
  ['f_name','f_slug','f_url','f_token','f_clientid','f_clientsecret','f_dburl'].forEach(i=>document.getElementById(i).value='');
  document.getElementById('f_provider').value='authentik';
  document.getElementById('f_ident').value='false';
  document.getElementById('f_dbevents').value='false';
  document.getElementById('f_identkeep').value=14;
  document.getElementById('f_keep').value = 30;
  document.getElementById('f_delete').classList.add('hidden');
  schedSet('fs', null); schedSet('fi', null);
  fillTenantOrg(null);
  // prefill from org defaults (Settings) for new tenants
  api('/settings').then(s=>{
    if(editingId) return;
    if(s.default_schedule_cron) schedSet('fs', s.default_schedule_cron);
    if(s.default_identity_schedule_cron) schedSet('fi', s.default_identity_schedule_cron);
    if(s.default_retention_keep) document.getElementById('f_keep').value = s.default_retention_keep;
  }).catch(()=>{});
  onProviderChange();
}
async function saveTenant(){
  const prov = v('f_provider');
  const auth0cred = ()=>{ const cid=v('f_clientid'), sec=v('f_clientsecret'); return (cid&&sec) ? cid+':'+sec : ''; };
  if(editingId){
    const body = { name: v('f_name'), base_url: v('f_url'),
      schedule_cron: schedGet('fs'), retention_keep: parseInt(v('f_keep')||'30'),
      identity_enabled: v('f_ident')==='true', identity_schedule_cron: schedGet('fi'),
      identity_retention_keep: parseInt(v('f_identkeep')||'14') };
    if(!document.getElementById('fd_org').classList.contains('hidden')) body.org_id = v('f_org') ? parseInt(v('f_org')) : null;
    const tok = prov==='auth0' ? auth0cred() : v('f_token');
    if(tok) body.api_token = tok;
    if(prov==='authentik'){ const dbraw = document.getElementById('f_dburl').value; if(dbraw!=='') body.db_url = dbraw.trim(); body.db_dump_exclude_events = v('f_dbevents')==='true'; }
    try {
      await api(`/tenants/${editingId}`, {method:'PATCH', body: JSON.stringify(body)});
      toast('Tenant updated.' + (body.api_token ? ' Credentials rotated.' : ''));
      loadTenants(); renderTenantSelector();
    } catch(e){ toast('Update failed: '+e.message, true); }
    return;
  }
  if(prov==='auth0' && !auth0cred()) return toast('Auth0 needs both Client ID and Client Secret', true);
  const body = {
    name: v('f_name'), slug: v('f_slug'), provider: prov,
    base_url: v('f_url'), api_token: prov==='auth0' ? auth0cred() : v('f_token'),
    schedule_cron: schedGet('fs'), retention_keep: parseInt(v('f_keep')||'30'),
    db_url: prov==='authentik' ? (v('f_dburl') || null) : null,
    db_dump_exclude_events: prov==='authentik' && v('f_dbevents')==='true',
    identity_enabled: v('f_ident')==='true', identity_schedule_cron: schedGet('fi'),
    identity_retention_keep: parseInt(v('f_identkeep')||'14')
  };
  if(!document.getElementById('fd_org').classList.contains('hidden')) body.org_id = v('f_org') ? parseInt(v('f_org')) : null;
  if(!body.name || !body.slug || !body.base_url || !body.api_token) return toast('Name, slug, base URL and credentials are required', true);
  try {
    await api('/tenants', {method:'POST', body: JSON.stringify(body)});
    toggleAdd();
    await loadTenants(); renderTenantSelector();
    toast('Connection verified. Run Backup config now and check coverage before relying on this tenant.');
  } catch(e){ toast('Create failed: '+e.message, true); }
}
async function backupNow(id, btn){
  btn.disabled = true; btn.textContent = 'Queued…';
  try {
    const q = await api(`/tenants/${id}/backup`, {method:'POST'});
    const j = await waitForJob(q.job_id, (jj)=>{
      if(jj.status==='running') btn.textContent = 'Backing up…';
    });
    const res = j.result || {};
    if(res.skipped === 'license') throw new Error('backup skipped - over the license tenant limit');
    const c = res.counts || {}, total = Object.values(c).reduce((a,b)=>a+b,0);
    /* A partial backup must never read as a clean one: if the IdP refused a
       resource type, say so in the toast AND flag it red. The snapshot row
       carries the durable "partial" badge with the per-type reasons. */
    const un = Object.keys(res.unavailable || {});
    const omitted = (res.comparison_excluded || []).filter(k => !un.includes(k));
    toast(`Snapshot ${res.timestamp ? fmtSnap(res.timestamp) : ''} saved - ${total} objects across ${Object.keys(c).length} types.`
      + (res.comparison_unknown ? ' Previous coverage unknown. Changes could not be verified.' : '')
      + (omitted.length ? ' Not compared: '+omitted.join(', ')+'.' : '')
      + (res.drift ? ' ⚠ Drift detected vs previous snapshot.' : '')
      + (un.length ? ` ⚠ PARTIAL: ${un.length} resource type${un.length>1?'s':''} could not be read and ${un.length>1?'are':'is'} NOT in this backup - ${un.join(', ')}.` : ''),
      un.length > 0 || omitted.length > 0 || !!res.comparison_unknown);
    if(snapTenantId === id) showSnaps(id, window._snapSlug);
    loadDashboard();
    const bt = _tenants.find(x => x.id === id);
    if(bt && currentTenantId === id && location.hash.endsWith('/overview')) renderTenantOverview(bt);
  } catch(e){ toast('Backup failed: '+e.message, true); }
  btn.disabled = false; btn.textContent = 'Backup config now';
}
async function identityBackupNowOv(id, btn){
  /* Overview-card variant of identityBackupNow: no _idCtx / U&A page elements. */
  btn.disabled = true; btn.textContent = 'Queued…';
  try {
    const q = await api(`/tenants/${id}/identity/backup`, {method:'POST'});
    const j = await waitForJob(q.job_id, (jj)=>{
      if(jj.status !== 'running') return;
      const pct = jobPct(jj);
      btn.textContent = 'Backing up…' + (pct != null ? ' ' + pct + '%' : '');
    });
    const res = j.result || {};
    if(res.skipped === 'license') throw new Error('requires a paid license');
    toast(`Users & Access backup done - ${res.api_calls} API calls in ${Math.round((res.duration_ms||0)/1000)}s.`);
    const bt = _tenants.find(x => x.id === id);
    if(bt && currentTenantId === id && location.hash.endsWith('/overview')) renderTenantOverview(bt);
  } catch(e){
    toast('Users & Access backup failed: '+e.message, true);
    btn.disabled = false; btn.textContent = 'Backup Users & Access now';
  }
}
async function deleteFromForm(){
  const t = _tenants.find(x=>x.id===editingId); if(!t) return;
  if(!confirm(`Delete tenant "${t.name}"? Snapshots on disk are kept.`)) return;
  try {
    await api(`/tenants/${editingId}`, {method:'DELETE'});
    toast(`Tenant "${t.name}" deleted.`);
    document.getElementById('addform').classList.add('hidden'); resetForm();
    try { _tenants = await api('/tenants'); } catch {}
    currentTenantId = null;
    renderTenantSelector(); location.hash = defaultRoute(); route();
  }
  catch(e){ toast('Delete failed: '+e.message, true); }
}

/* ---------- restore history (item f: viewer over the RestoreRun audit trail) ---------- */
const RH_MODE = {dry_run: '<span class="tag" style="background:var(--tag-dim-bg);color:var(--dim)">config preview</span>',
                 apply: '<span class="tag" style="background:var(--tag-blue-bg);color:var(--accent)">config restore</span>',
                 identity_apply: '<span class="tag" style="background:var(--tag-blue-bg);color:var(--accent)">Users &amp; Access restore</span>',
                 fulldr_apply: '<span class="tag" style="background:var(--tag-red-bg);color:var(--red)">Full-DR restore</span>'};
function rhSummary(r){
  const s = r.summary || {};
  if(r.mode === 'fulldr_apply'){
    return `database replaced at ${s.target || '?'} - ${fmtBytes(s.bytes || 0)} in `
      + `${Math.round((s.duration_ms || 0) / 1000)}s, rescue dump: ${s.rescue || '?'}`;
  }
  if(r.mode === 'identity_apply'){
    const bits = [];
    const u = s.users || {};
    if(u.created) bits.push(u.created + ' users created');
    if(u.reverted) bits.push(u.reverted + ' reverted');
    ['group_memberships','app_group_assignments','app_user_assignments_direct'].forEach(k => {
      const c = s[k] || {};
      if(c.added) bits.push(c.added + ' ' + k.replace(/_/g,' ') + ' added');
    });
    const fails = ['users','group_memberships','app_group_assignments','app_user_assignments_direct']
      .reduce((n,k) => n + ((s[k]||{}).failed || 0), 0);
    if(fails) bits.push(fails + ' failed');
    return bits.join(', ') || 'no changes applied';
  }
  const bits = Object.entries(s.actions || {}).map(([k,v]) => v + ' ' + k);
  if(s.promote) bits.unshift('promote ' + s.promote.source + ' → ' + s.promote.target);
  const f = (s.statuses || {}).failed;
  if(f) bits.push(f + ' failed');
  return bits.join(', ') || '-';
}
async function loadRestoreHistory(id, kind){
  // Each page owns its own history: Backups = config runs, U&A = identity runs.
  const isId = kind === 'identity';
  const tb = document.getElementById(isId ? 'rh_body_id' : 'rh_body');
  document.getElementById(isId ? 'rhpanel_id' : 'rhpanel').classList.remove('hidden');
  tb.innerHTML = skelRows(6);
  try{
    let runs = await api(`/tenants/${id}/restore/runs`);
    runs = runs.filter(r => isId ? r.mode === 'identity_apply' : r.mode !== 'identity_apply');
    if(!isId && !document.getElementById('rh_previews').checked)
      runs = runs.filter(r => r.mode !== 'dry_run');   // actual restores only by default
    if(!runs.length){ tb.innerHTML = emptyRow(6, EI.db, isId ? 'No Users & Access restores yet - every restore is recorded here when it runs.' : 'No config restores yet - every restore is recorded here when it runs.'); return; }
    tb.innerHTML = runs.map(r =>
      `<tr><td>${fmtLocal(r.at)}</td><td>${RH_MODE[r.mode] || esc(r.mode)}</td><td>${esc(r.actor)}</td>`
      + `<td>${fmtSnap(r.snapshot_ts)}</td><td class="muted" style="font-size:.78rem">${esc(rhSummary(r))}${r.note?`<div style="font-style:italic;margin-top:2px">"${esc(r.note)}"</div>`:''}</td>`
      + `<td style="text-align:right"><button class="ghost" onclick="viewRestoreRun(${id},${r.id})">View</button></td></tr>`).join('');
  }catch(e){ tb.innerHTML = `<tr><td colspan="6" class="muted">${esc(e.message)}</td></tr>`; }
}
function renderIdentityReportHTML(results){
  const rep = (results || {}).report || {};
  const H = `<div class="restore-item" style="font-weight:600;border-bottom:1px solid var(--border)"><div></div><div>ACTION</div><div>OBJECT</div><div>STATUS</div></div>`;
  const NAME_KEYS = {created_names:'created', reverted_names:'reverted', added_names:'added'};
  const rows = ['users','group_memberships','app_group_assignments','app_user_assignments_direct'].map(cat => {
    const c = rep[cat] || {};
    const done = [c.created!=null?c.created+' created':null, c.reverted?c.reverted+' reverted':null,
                  c.added!=null?c.added+' added':null, c.existing!=null?c.existing+' existing':null,
                  c.skipped!=null?c.skipped+' skipped':null].filter(Boolean).join(' · ');
    const failedN = Array.isArray(c.failed) ? c.failed.length : (c.failed || 0);
    let names = '';
    Object.keys(NAME_KEYS).forEach(k => {
      if(Array.isArray(c[k]) && c[k].length)
        names += `<div style="margin-top:3px"><span class="muted">${NAME_KEYS[k]}:</span> <span class="ev-add">${c[k].map(n=>esc(n)).join('</span><span class="muted"> · </span><span class="ev-add">')}</span></div>`;
    });
    if(Array.isArray(c.failed) && c.failed.length)
      names += `<div style="margin-top:3px"><span class="st-failed">failed:</span> ${c.failed.map(f=>`${esc(f.user||f.edge||'?')} <span class="muted">- ${esc(String(f.error||'').slice(0,100))}</span>`).join('<br>')}</div>`;
    return `<div class="restore-item"${names?' style="align-items:start"':''}><div></div><div class="act-create">${cat.replace(/_/g,' ')}</div><div>${done||'-'}${names?`<div style="font-size:.78rem">${names}</div>`:''}</div><div>${failedN?`<span class="st-failed">${failedN} failed</span>`:'<span class="st-created">ok</span>'}</div></div>`;
  }).join('');
  const ms = (results || {}).manual_steps || [];
  return H + rows + (ms.length ? `<div style="margin-top:10px"><b>Manual steps:</b><ul style="margin:6px 0 0 18px">${ms.map(m=>`<li>${esc(m)}</li>`).join('')}</ul></div>` : '');
}
async function viewRestoreRun(tid, runId){
  const box = document.getElementById('rh_detail');
  showDialog('rhmodal');
  box.innerHTML = '<span class="muted">Loading…</span>';
  try{
    const r = await api(`/tenants/${tid}/restore/runs/${runId}`);
    document.getElementById('rh_title').textContent =
      `${r.mode === 'identity_apply' ? 'Users & Access' : r.mode === 'fulldr_apply' ? 'Full-DR' : r.mode === 'dry_run' ? 'config preview' : 'config'} · ${fmtSnap(r.snapshot_ts)} · ${r.actor} · ${fmtLocal(r.at)}`;
    const notice = r.note ? `<p class="muted" style="font-size:.82rem;font-style:italic;margin-bottom:8px">Justification from ${esc(r.actor)}: "${esc(r.note)}"</p>` : '';
    const H = `<div class="restore-item" style="font-weight:600;border-bottom:1px solid var(--border)"><div></div><div>ACTION</div><div>OBJECT</div><div>STATUS</div></div>`;
    if(r.mode === 'identity_apply'){
      box.innerHTML = notice + renderIdentityReportHTML(r.results || {});
      return;
    }
    if(r.mode === 'fulldr_apply'){
      const s = r.summary || {};
      const ms = (r.results || {}).manual_steps || [];
      box.innerHTML = notice
        + `<div class="restore-item"><div></div><div>Target</div><div>${esc(s.target||'-')}</div><div><span class="st-created">replaced</span></div></div>`
        + `<div class="restore-item"><div></div><div>Applied</div><div>${fmtBytes(s.bytes||0)} of SQL in ${Math.round((s.duration_ms||0)/1000)}s (atomic - all or nothing)</div><div></div></div>`
        + `<div class="restore-item"><div></div><div>Rescue dump</div><div>${esc(s.rescue||'-')}${s.rescue_file?` <span class="muted">(${esc(s.rescue_file)})</span>`:''}</div><div></div></div>`
        + `<div class="restore-item"><div></div><div>Target before</div><div>${esc(s.target_kind_before||'-')} database</div><div></div></div>`
        + (ms.length?`<div style="margin-top:10px"><b>Do these now:</b><ul style="margin:6px 0 0 18px">${ms.map(m=>`<li>${esc(m)}</li>`).join('')}</ul></div>`:'');
      return;
    }
    // audit view: only what was actually touched - identical/skipped rows are
    // hidden and summarized in a footer so the totals still reconcile
    const all = (r.results || {}).items || [];
    const items = all.filter(it => it.action !== 'identical' && it.status !== 'skipped');
    const hidden = all.length - items.length;
    box.innerHTML = notice + (items.length ? H + items.map(it => {
      const fc = it.field_changes || [];
      const chg = fc.length
        ? `<div style="font-size:.78rem;margin-top:3px">` + fc.slice(0,6).map(ch=>
            `<div style="margin-top:2px"><span class="muted">${esc(ch.field)}:</span> <span class="ev-delete">${esc(ch.live)}</span> <span class="muted">→</span> <span class="ev-add">${esc(ch.snap)}</span></div>`).join('')
          + (fc.length>6?`<div class="muted" style="margin-top:2px">+${fc.length-6} more field(s)</div>`:'') + `</div>`
        : (it.changed_fields && it.changed_fields.length ? ` <span class="muted">(${it.changed_fields.slice(0,5).join(', ')})</span>` : '');
      return `<div class="restore-item"${fc.length?' style="align-items:start"':''}><div></div>`
        + `<div class="act-${it.action}">${esc(it.action||'-')}</div>`
        + `<div>${esc(it.resource_type)} / ${esc(it.object_name||it.object_id||'-')}${chg}</div>`
        + `<div class="st-${esc(it.status||'planned')}">${esc(it.status||'planned')}${it.error?': '+esc(it.error).slice(0,180):''}</div></div>`;
    }).join('') : '<span class="muted">Nothing was changed by this run.</span>')
      + (hidden ? `<p class="muted" style="font-size:.78rem;margin-top:8px">${hidden} identical or skipped object(s) not shown.</p>` : '');
  }catch(e){ box.innerHTML = `<span class="muted">${esc(e.message)}</span>`; }
}

/* ---------- object timeline search (Find in backups) ---------- */
async function objectSearch(kind){
  const isId = kind === 'identity';
  const inp = document.getElementById(isId ? 'os_q_id' : 'os_q_cfg');
  const box = document.getElementById(isId ? 'os_res_id' : 'os_res_cfg');
  const q = inp.value.trim();
  if(q.length < 2){ box.innerHTML = ''; return; }
  box.innerHTML = '<span class="muted">Searching change history…</span>';
  try{
    const tid = isId ? _idCtx.tenantId : snapTenantId;
    const d = await api(`/tenants/${tid}/objects/search?q=${encodeURIComponent(q)}&kind=${kind}`);
    if(!d.objects.length){
      box.innerHTML = `<span class="muted">No objects matching "${esc(q)}" in the change history. Objects that never changed while IdPVault was watching don't appear here${isId?'':' - use Browse on a snapshot for those'}.</span>`;
      return;
    }
    box.innerHTML = d.objects.map(o=>{
      const tl = o.events.slice(0,8).map(ev=>
        `<div style="margin-top:2px"><span class="evtype ev-${ev.event_type}">${ev.event_type}</span> <span class="muted">${fmtSnap(ev.snapshot_ts)}</span>${ev.fields&&ev.fields.length?` <span class="muted">(${ev.fields.slice(0,5).join(', ')})</span>`:''}</div>`).join('')
        + (o.events.length>8?`<div class="muted" style="margin-top:2px">+${o.events.length-8} older event(s)</div>`:'');
      const canW = me.role === 'admin' || me.role === 'org_admin';
      const act = o.deleted && o.restore_from && canW
        ? `<button class="ghost" onclick="${isId?`openIdentityRestore('${esc(o.restore_from)}')`:`openRestore('${esc(o.restore_from)}')`}" title="Open the restore dialog on the last snapshot where this object was present (dry-run preview first)">Restore… ${TIPI}</button>`
        : '';
      return `<div class="restore-item" style="align-items:start"><div></div>
        <div class="${o.deleted?'ev-delete':'act-update'}">${o.deleted?'deleted':'changed'}</div>
        <div><b>${esc(o.resource_type)} / ${esc(o.object_name||o.object_id)}</b>${o.deleted&&o.restore_from?` <span class="muted">- last present in the ${fmtSnap(o.restore_from)} snapshot</span>`:''}<div style="font-size:.78rem;margin-top:3px">${tl}</div></div>
        <div style="text-align:right">${act}</div></div>`;
    }).join('') + (d.truncated?'<p class="muted" style="font-size:.78rem;margin-top:8px">More matches not shown - narrow the search.</p>':'');
  }catch(e){ box.innerHTML = `<span class="muted">${esc(e.message)}</span>`; }
}

/* ---------- snapshots & diff ---------- */
async function showSnaps(id, slug){
  snapTenantId = id; selectedSnaps = [];
  document.getElementById('snappanel').classList.remove('hidden');
  document.getElementById('ospanel_cfg').classList.remove('hidden');
  window._snapSlug = slug;
  updateSnapButtons();
  const layout = [loadRestoreHistory(id), loadBackupsCharts(id)];
  const sb = document.getElementById('snapbody');
  sb.innerHTML = skelRows(9);
  try {
    const snaps = await api(`/tenants/${id}/snapshots?runs=1`);
    if(!snaps.length){ sb.innerHTML = emptyRow(9, EI.db, 'No snapshots yet - run a backup to create one.'); return; }
    const admin = me.role==='admin' || me.role==='org_admin';
    const trigTag = tg => tg === 'manual' ? '<span class="tag" style="background:var(--tag-blue-bg);color:var(--accent)">manual</span>'
      : tg === 'scheduled' ? '<span class="tag" style="background:var(--tag-dim-bg);color:var(--dim)">auto</span>'
      : '<span class="muted">-</span>';
    /* Durable "partial" badge: the IdP refused one or more resource types for
       this snapshot, so it is NOT a complete backup. Reasons in the tooltip. */
    const unTag = s => {
      if (s.coverage_unknown) return ' <span class="tag" role="status">Coverage unknown · cannot compare</span>';
      const u = s.unavailable || {}, k = Object.keys(u);
      if(!k.length) return '';
      const why = k.length + ' resource type' + (k.length > 1 ? 's' : '')
        + ' could not be read from the IdP and ' + (k.length > 1 ? 'are' : 'is')
        + ' NOT in this snapshot:\n\n' + k.map(t => t + ' - ' + u[t]).join('\n')
        + '\n\nEverything else in this snapshot is complete and restorable.';
      return ` <span class="tag" style="background:var(--tag-amber-bg);color:var(--amber)" title="${esc(why)}">partial ${TIPI}</span>`;
    };
    // Re-rendering the tbody would destroy any panel mounted inside it.
    closeInline();
    sb.innerHTML = snaps.slice().reverse().map(s => s.status === 'failed'
      ? `<tr class="snaprow" data-ts="${s.ts}" data-failed="1">
        <td><input type="checkbox" aria-label="Select configuration snapshot ${esc(s.ts)}" onchange="selSnap(this)"></td>
        <td>${fmtSnap(s.ts)}</td><td>${trigTag(s.trigger)}</td>
        <td><span class="tag off">failed</span></td>
        <td colspan="4" class="st-failed" style="font-size:.8rem">${esc(s.error || 'backup failed - no snapshot was written')}</td><td></td></tr>`
      : `<tr class="snaprow" data-ts="${s.ts}" data-coverage="${s.coverage_unknown?'unknown':'available'}">
      <td><input type="checkbox" aria-label="Select configuration snapshot ${esc(s.ts)}" onchange="selSnap(this)"></td>
      <td>${fmtSnap(s.ts)}</td>
      <td>${trigTag(s.trigger)}</td>
      <td><span class="tag ok">ok</span>${unTag(s)}</td>
      <td>${s.objects ?? 'Unknown'}</td>
      <td class="muted">${fmtBytes(s.size || 0)}</td>
      <td class="muted">${s.db_dump_status === 'failed' ? '<span class="tag" style="background:var(--tag-red-bg);color:var(--red)" title="Full-DR is configured but the database dump FAILED for this snapshot - this snapshot has no dump. Check the Full-DR Postgres URL in the tenant settings.">dump failed</span>' : s.db_dump_size != null ? `${fmtBytes(s.db_dump_size)}${me.role==='admin' ? ` <button class="ghost" style="color:var(--red)" onclick="openFulldr('${s.ts}')" title="Replace the Full-DR database with this snapshot's dump - full credential recovery for self-hosted Authentik. Atomic: any failure rolls back and changes nothing.">Restore DB… ${TIPI}</button>` : ''}` : '-'}</td>
      <td class="chgcell" data-ts="${s.ts}"><span class="muted">…</span></td>
      <td style="text-align:right">${_feat('identity') ? `<button class="ghost" onclick="openTfBundle('${s.ts}')" title="Export this backup as Terraform HCL for the official provider: pick resource types, get a zip with .tf files, secret variables, import blocks and a coverage README">Terraform… ${TIPI}</button> ` : ''}<button onclick="openBrowse('${s.ts}')">Browse</button> ${admin?(_tenants.find(x=>x.id===id)?.active===false?`<button disabled title="${LIC_TIP_TENANT}">Restore… ${TIPI}</button>`:`<button onclick="openRestore('${s.ts}')">Restore…</button>`):''}</td></tr>`).join('');
    layout.push(fillSnapChanges(id));
  } catch(e){ sb.innerHTML = `<tr><td colspan="9" class="muted">Failed: ${esc(e.message)}</td></tr>`; }
  finally { await Promise.allSettled(layout); }
}
async function fillSnapChanges(id){
  for(const el of document.querySelectorAll('#snapbody .chgcell')){
    if(snapTenantId !== id) return;   // navigated away mid-fill
    try{
      const c = await api(`/tenants/${id}/snapshots/${el.dataset.ts}/changes`);
      if(snapTenantId!==id || el.isConnected===false) return;
      el.innerHTML = c.first ? '<span class="muted">first snapshot</span>'
        : (c.added || c.removed || c.changed)
          ? `<span class="add">+${c.added}</span> <span class="rem">−${c.removed}</span> <span class="chg">~${c.changed}</span>`
          : c.comparison_excluded?.length ? '' : '<span class="muted">none</span>';
      if(c.comparison_excluded?.length) el.innerHTML += ' <span class="st-unsupported">Partial: '+esc(c.comparison_excluded.join(', '))+'</span>';
    }catch{ el.innerHTML = '<span class="muted">unknown</span>'; }
  }
}
function updateSnapButtons(){
  const n = selectedSnaps.length;
  // failed backups have no snapshot files - they can be deleted but not compared
  const anyFailed = selectedSnaps.some(ts => {
    const row = document.querySelector(`#snapbody .snaprow[data-ts="${ts}"]`);
    return row && row.dataset.failed;
  });
  const diffBtn = document.getElementById('diffbtn');
  const unknown = selectedSnaps.some(ts=>document.querySelector(`#snapbody .snaprow[data-ts="${CSS.escape(String(ts))}"]`)?.dataset.coverage==='unknown');
  const hint=document.getElementById('compare-note');
  if(hint) hint.textContent=unknown||anyFailed?'Choose two successful backups with known coverage. Failed or unverified snapshots cannot be compared.':'';
  if(diffBtn){ diffBtn.disabled = n !== 2 || anyFailed || unknown;
    diffBtn.innerHTML = (n === 2 && !anyFailed && !unknown ? 'Compare selected' : 'Compare (select 2)') + ' ' + TIPI; }
  const del = document.getElementById('delsnapsbtn');
  if(del){ del.classList.toggle('hidden', me.role !== 'admin' || n === 0);
    del.textContent = `Delete selected (${n})`; }
  const all = document.getElementById('snapall');
  if(all){ const rows = document.querySelectorAll('#snapbody .snaprow').length;
    all.checked = rows > 0 && n === rows; }
}
function selAllSnaps(on){
  selectedSnaps = [];
  document.querySelectorAll('#snapbody .snaprow').forEach(r => {
    const cb = r.querySelector('input'); cb.checked = on; r.classList.toggle('sel', on);
    if(on) selectedSnaps.push(r.dataset.ts);
  });
  updateSnapButtons();
}
let _delCtx = null;
function askDelete(msg, fn){
  _delCtx = fn;
  document.getElementById('cdm_msg').textContent = msg;
  document.getElementById('cdm_pw').value = '';
  showDialog('confirmdelmodal');
  document.getElementById('cdm_pw').focus();
}
function closeConfirmDel(){ hideDialog('confirmdelmodal'); _delCtx = null; }
function confirmDelGo(){
  const pw = v('cdm_pw');
  if(!pw) return toast('Enter your password to confirm the deletion', true);
  const fn = _delCtx; closeConfirmDel();
  if(fn) fn(pw);
}
function deleteSnapshots(){
  const n = selectedSnaps.length; if(!n) return;
  askDelete(`Permanently delete ${n} selected backup(s) for "${window._snapSlug}"? This removes the snapshot files, including any Full-DR database dumps. This cannot be undone.`, async pw => {
    try{
      const r = await api(`/tenants/${snapTenantId}/snapshots/delete`, {method:'POST', body: JSON.stringify({timestamps: selectedSnaps, password: pw})});
      toast(`${r.deleted.length} backup(s) deleted.`);
      showSnaps(snapTenantId, window._snapSlug);
    }catch(e){ toast('Delete failed: ' + e.message, true); }
  });
}
function selSnap(cb){
  const row = cb.closest('tr'), ts = row.dataset.ts;
  if(cb.checked){ if(!selectedSnaps.includes(ts)) selectedSnaps.push(ts); row.classList.add('sel'); }
  else { selectedSnaps = selectedSnaps.filter(x=>x!==ts); row.classList.remove('sel'); }
  updateSnapButtons();
}
function objLabel(o){
  if(o){
    // bindings have no display name of their own - use what they bind
    if(o.policy_obj && o.policy_obj.name) return o.policy_obj.name + ' (binding)';
    if(o.stage_obj && o.stage_obj.name) return o.stage_obj.name + ' (binding)';
    if(o.group_obj && o.group_obj.name) return o.group_obj.name + ' (binding)';
    if(o.user_obj && (o.user_obj.username || o.user_obj.name)) return (o.user_obj.username || o.user_obj.name) + ' (binding)';
  }
  return (o && (o.name || o.slug || o.username || o.label || o.title || o.id || o.pk)) || '-';
}
function changedFieldList(c){
  const b = c.before || {}, a = c.after || {}, out = [];
  new Set([...Object.keys(b), ...Object.keys(a)]).forEach(k => {
    if(k.endsWith('_obj')) return;
    if(JSON.stringify(b[k]) !== JSON.stringify(a[k])) out.push(k);
  });
  return out;
}
const DIFF_TAG = {added:'<span class="tag ok">added</span>', removed:'<span class="tag off">removed</span>', changed:'<span class="tag pending">changed</span>'};
async function runDiff(){
  const [a,b] = selectedSnaps.slice().sort();
  const owner = snapTenantId, attempt = window._snapDiffAttempt = {};
  const current = () => owner === snapTenantId && window._snapDiffAttempt === attempt &&
    JSON.stringify(selectedSnaps.slice().sort())===JSON.stringify([a,b]);
  document.getElementById('diffstat').innerHTML = '';
  window._diffData = null;
  document.getElementById('difflabel').textContent = `${fmtSnap(a)} → ${fmtSnap(b)}`;
  // Compare spans two rows, so it opens immediately under the Snapshots panel
  // rather than below Restore history and Find in backups.
  closeInline();
  mountPanelAfter('diffpanel', document.getElementById('snappanel'))
    || document.getElementById('diffpanel').classList.remove('hidden');
  document.getElementById('difftablewrap').classList.remove('hidden');
  document.getElementById('diffpanel').scrollIntoView({behavior:prefersReducedMotion() ? 'instant' : 'smooth', block:'nearest'});
  const rows = document.getElementById('diffrows');
  rows.innerHTML = skelRows(5);
  try {
    const result = await api(`/tenants/${snapTenantId}/diff?old=${a}&new=${b}&with_coverage=true`);
    if(!current()) return;
    const d = result.changes;
    window._diffData = d;
    let add=0, rem=0, chg=0; const out=[];
    const mk = (kind, rt, obj, fields, ref) => `<tr data-ref="${ref}">
      <td>${DIFF_TAG[kind]}</td><td>${esc(rt.replace(/_/g,' '))}</td>
      <td data-name>${esc(objLabel(obj))}</td>
      <td class="muted" style="font-size:.78rem">${fields && fields.length ? esc(fields.slice(0,8).join(', ')) + (fields.length>8 ? ' …' : '') : '-'}</td>
      <td><button onclick="diffView('${ref}')" title="See the full object JSON (before and after for changed objects)">View ${TIPI}</button></td></tr>`;
    Object.keys(d).sort().forEach(rt => {
      const x = d[rt];
      x.added.forEach((o,i)=>{ add++; out.push(mk('added', rt, o, null, `a:${rt}:${i}`)); });
      x.removed.forEach((o,i)=>{ rem++; out.push(mk('removed', rt, o, null, `r:${rt}:${i}`)); });
      x.changed.forEach((c,i)=>{ chg++; out.push(mk('changed', rt, c.after || c.before, changedFieldList(c), `c:${rt}:${i}`)); });
    });
    document.getElementById('diffstat').innerHTML = out.length
      ? `<span class="add">+${add} added</span><span class="rem">−${rem} removed</span><span class="chg">~${chg} changed</span>`
      : '<span class="muted">No differences in compared resources.</span>';
    if(result.comparison_excluded.length) document.getElementById('diffstat').append(' Not compared: '+result.comparison_excluded.join(', '));
    rows.innerHTML = out.join('');
    if(!out.length) document.getElementById('difftablewrap').classList.add('hidden');
  } catch(e){ if(!current()) return; window._diffData=null; rows.innerHTML = `<tr><td colspan="5" class="muted">Compare failed: ${esc(e.message)}</td></tr>`; }
}
function diffView(ref){
  const row = Array.from(document.querySelectorAll('#diffrows tr[data-ref]'))
                   .find(r => r.dataset.ref === ref);
  if(jsonRowOpenOn(row)){ closeJsonRow(); return; }   // second click collapses
  const i1 = ref.indexOf(':'), i2 = ref.lastIndexOf(':');
  const kind = ref.slice(0, i1), rt = ref.slice(i1+1, i2), i = +ref.slice(i2+1);
  const x = (window._diffData || {})[rt]; if(!x) return;
  const payload = kind === 'a' ? x.added[i] : kind === 'r' ? x.removed[i]
    : {before: x.changed[i].before, after: x.changed[i].after};
  const name = (row && row.querySelector('[data-name]') || {}).textContent || rt;
  const host = jsonRow(row, 5, name, rt.replace(/_/g, ' '));
  if(!host){ return; }
  host.querySelector('.objjson').textContent = JSON.stringify(payload, null, 2);
  host.scrollIntoView({behavior:prefersReducedMotion() ? 'instant' : 'smooth', block:'nearest'});
}

async function fillTenantOrg(val){
  const d = document.getElementById('fd_org'); if(!d) return;
  if(!(me && me.role==='admin' && (me.features||[]).includes('msp'))){ d.classList.add('hidden'); return; }
  try { _orgs = await api('/orgs'); } catch { d.classList.add('hidden'); return; }
  if(!_orgs.length){ d.classList.add('hidden'); return; }
  document.getElementById('f_org').innerHTML = '<option value="">No org (internal tenant)</option>' +
    _orgs.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');
  document.getElementById('f_org').value = val ? String(val) : '';
  d.classList.remove('hidden');
}
/* ---------- restore ---------- */
let _restoreCtx = null;
let _restoreItems = [];
let _jmResolve = null;
function askJustify(msg){
  // Replaces the native confirm on restore applies: one dialog carrying the
  // warning text plus the justification field. Resolves {note} or null (cancel).
  return new Promise(res => {
    _jmResolve = res;
    document.getElementById('jm_pass').removeAttribute('aria-invalid');
    document.getElementById('jm_msg').textContent = msg;
    document.getElementById('jm_note').value = '';
    document.getElementById('jm_pass').value = '';
    showDialog('justifymodal');
    setTimeout(() => document.getElementById('jm_note').focus(), 50);
  });
}
function jmCancel(){
  hideDialog('justifymodal');
  document.getElementById('jm_pass').value = '';
  const r = _jmResolve; _jmResolve = null;
  if(r) r(null);
}
function jmConfirm(){
  const note = document.getElementById('jm_note').value.trim();
  const password = document.getElementById('jm_pass').value;
  if(!password){ document.getElementById('jm_pass').setAttribute('aria-invalid','true'); toast('Enter your password - applying a restore requires it', true); document.getElementById('jm_pass').focus(); return; }
  hideDialog('justifymodal');
  document.getElementById('jm_pass').value = '';
  const r = _jmResolve; _jmResolve = null;
  if(r) r({note, password});
}
async function openRestore(ts, cloneTargetId){
  /* cloneTargetId set = opened from the Clone page: the target is locked to
     that tenant. Without it, this is a plain same-tenant restore - cloning
     has its own page, so no target dropdown to mis-click here. */
  _restoreCtx = { tenantId: snapTenantId, snap: ts, target: cloneTargetId || snapTenantId, preselect:_restorePreselect };
  _restorePreselect = null;
  document.getElementById('r_tenant').textContent = window._snapSlug || '';
  document.getElementById('r_snap').textContent = fmtSnap(ts);
  document.getElementById('r_summary').textContent = '';
  document.getElementById('r_items').innerHTML = '';
  document.getElementById('r_applybtn').classList.add('hidden');
  const src = _tenants.find(x=>x.id===snapTenantId);
  const tgt = cloneTargetId ? _tenants.find(x=>x.id===cloneTargetId) : src;
  const sel = document.getElementById('r_target');
  sel.innerHTML = tgt ? `<option value="${tgt.id}" selected>${esc(tgt.name)}${tgt.id===snapTenantId?' (same tenant)':' (CLONE TARGET)'}</option>` : '';
  sel.disabled = true;
  if(!src || !tgt){ _restoreCtx=null; toast('Source or destination unavailable. Refresh tenants.',true); return; }
  showDialog('restoremodal');
}
function closeRestore(){ hideDialog('restoremodal'); _restoreCtx=null; }
function eligibleRestoreChange(it){
  return ['create','update'].includes(it.action) && it.restorable === true && !it.managed && it.status === 'planned';
}
function reviewCounts(res){
  const changes = res.items.filter(it=>['create','update'].includes(it.action));
  const eligible = changes.filter(eligibleRestoreChange).length;
  const summary = res.summary;
  const actions = new Map();
  for(const item of res.items){
    actions.set(item.action, (actions.get(item.action) || 0) + 1);
  }
  const reported = Object.entries(summary.actions || {});
  if(!Number.isSafeInteger(res.restore_run_id) || res.restore_run_id <= 0 ||
     summary.mode !== 'dry_run' || summary.total !== res.items.length ||
     summary.eligible !== eligible || reported.length !== actions.size ||
     reported.some(([action,count])=>count !== actions.get(action))){
    throw new Error('The changes do not match the review. Reload and run preview again.');
  }
  const managed = changes.filter(it=>it.status==='skipped_managed' || (it.managed && it.status==='planned')).length;
  const unsupported = changes.filter(it=>it.status==='unsupported').length;
  const skipped = changes.length - eligible - managed - unsupported;
  return [eligible+' eligible', managed && managed+' provider-managed',
    unsupported && unsupported+' unsupported', skipped && skipped+' skipped'].filter(Boolean).join(' · ');
}
function renderRestore(res, countsText){
  const s = res.summary;
  _restoreItems = res.items;
  const isDry = s.mode==='dry_run';
  const acts = s.actions||{}, sts = s.statuses||{};
  document.getElementById('r_summary').innerHTML =
    `<b>${isDry?'Preview':'Applied'}:</b> ${s.total} objects - ` +
    Object.entries(acts).map(([k,v])=>`<span class="act-${k}">${v} ${k}</span>`).join(' · ') +
    (s.mode==='apply' ? ' - ' + Object.entries(sts).map(([k,v])=>`<span class="st-${k}">${v} ${k}</span>`).join(' · ') : '');
  if(s.comparison_excluded?.length){
    document.getElementById('r_summary').append(' · Not compared or written: '+s.comparison_excluded.join(', '));
  }
  if(isDry){
    const counts = document.createElement('div');
    counts.textContent = countsText;
    document.getElementById('r_summary').append(counts);
  }
  const hasActionable = res.items.some(eligibleRestoreChange);
  const selbar = (isDry && hasActionable)
    ? `<div style="margin:8px 0 4px"><button onclick="setAllRestore(true)">Select all</button> <button onclick="setAllRestore(false)">Unselect all</button></div>` : '';
  const head = `<div class="restore-item" style="font-weight:600;border-bottom:1px solid var(--border)"><div></div><div>ACTION</div><div>OBJECT</div><div>STATUS</div></div>`;
  document.getElementById('r_items').innerHTML = selbar + head +
    res.items.map((it,i)=>{
      const actionable = eligibleRestoreChange(it);
      const box = (isDry && actionable) ? `<input type="checkbox" class="r-sel" aria-label="Select ${esc(it.resource_type)}: ${esc(it.object_name||it.object_id)}" data-i="${i}" checked onchange="updateRestoreCount()">` : '';
      const fc = it.field_changes||[];
      const chg = fc.length
        ? `<div style="font-size:.78rem;margin-top:3px">` + fc.slice(0,6).map(ch=>
            `<div style="margin-top:2px"><span class="muted">${esc(ch.field)}:</span> <span class="ev-delete">${esc(ch.live)}</span> <span class="muted">→</span> <span class="ev-add">${esc(ch.snap)}</span></div>`).join('')
          + (fc.length>6?`<div class="muted" style="margin-top:2px">+${fc.length-6} more field(s)</div>`:'') + `</div>`
        : (it.changed_fields&&it.changed_fields.length?` <span class="muted">(${it.changed_fields.slice(0,5).join(', ')})</span>`:'');
      return `<div class="restore-item"${fc.length?' style="align-items:start"':''}>
      <div>${box}</div>
      <div class="act-${it.action}">${it.action}</div>
      <div>${esc(it.resource_type)} / ${esc(it.object_name||it.object_id||'-')}${chg}</div>
      <div class="st-${it.status}">${it.status==='skipped_managed'?'Provider-managed':it.status}${it.error?': '+esc(it.error).slice(0,180):''}</div></div>`;
    }).join('');
}
function setAllRestore(v){ document.querySelectorAll('#r_items .r-sel').forEach(b=>b.checked=v); updateRestoreCount(); }
function updateRestoreCount(){
  const boxes=[...document.querySelectorAll('#r_items .r-sel')];
  const n=boxes.filter(b=>b.checked).length;
  const btn=document.getElementById('r_applybtn');
  if(boxes.length>0 && _restoreCtx?.review){ btn.classList.remove('hidden'); btn.textContent=`Apply restore (${n} change${n===1?'':'s'})`; btn.disabled=(n===0); }
  else btn.classList.add('hidden');
}
async function restorePreview(){
  const ctx = _restoreCtx;
  if(!ctx || ctx.busy) return;
  const attempt = ctx.attempt = {};
  ctx.review = null;
  _restoreItems = [];
  document.getElementById('r_items').replaceChildren();
  document.getElementById('r_applybtn').classList.add('hidden');
  document.getElementById('r_summary').textContent = 'Running preview…';
  try {
    const tgt = parseInt(document.getElementById('r_target').value);
    if(tgt!==ctx.target) throw new Error('Target changed. Reopen restore.');
    const payload = {snapshot_ts:_restoreCtx.snap}; if(tgt!==_restoreCtx.tenantId) payload.target_tenant_id = tgt;
    const res = await api(`/tenants/${_restoreCtx.tenantId}/restore/preview`, {method:'POST', body: JSON.stringify(payload)});
    if(ctx!==_restoreCtx || ctx.attempt!==attempt) return;
    if(!res.restore_run_id) throw new Error('No preview record. Refresh and try again.');
    renderRestore(res, reviewCounts(res));
    ctx.review = res.restore_run_id;
    const requested = ctx.preselect;
    if(requested){
      // Explorer one-click restore: preselect exactly the requested object
      document.querySelectorAll('#r_items .r-sel').forEach(b => {
        const it = _restoreItems[+b.dataset.i];
        b.checked = !!it && it.resource_type === requested.rt && String(it.source_id || it.object_id) === String(requested.oid);
      });
      if(!document.querySelector('#r_items .r-sel:checked')) document.getElementById('r_summary').append(' · No eligible change matched the requested object.');
    }
    updateRestoreCount();
  } catch(e){
    if(ctx!==_restoreCtx || ctx.attempt!==attempt) return;
    ctx.review=null;
    document.getElementById('r_items').replaceChildren();
    document.getElementById('r_summary').textContent = 'Preview failed: '+e.message;
  }
}
async function restoreApply(){
  const tgt = parseInt(document.getElementById('r_target').value);
  const ctx = _restoreCtx;
  if(!ctx?.review || ctx.busy || ctx.target!==tgt) return toast('Preview the destination again.',true);
  const review = ctx.review;
  const promoting = tgt!==ctx.tenantId;
  const boxes=[...document.querySelectorAll('#r_items .r-sel')];
  const checked=boxes.filter(b=>b.checked);
  if(checked.length===0){ toast('Select at least one item to restore', true); return; }
  const objects = checked.map(b=>{
    const it=_restoreItems[+b.dataset.i];
    return {resource_type:it.resource_type,object_id:it.object_id};
  });
  const target = document.getElementById('r_target').selectedOptions[0].textContent;
  const j = await askJustify((promoting?'Clone':'Restore')+' '+objects.length+' reviewed change(s) to '+target+'? This writes to the target and cannot be automatically undone.');
  if(!j || ctx!==_restoreCtx || ctx.review!==review || ctx.busy) return;
  if(Number(document.getElementById('r_target').value)!==tgt ||
     boxes.some(b=>b.checked!==checked.includes(b))) return toast('Selection changed. Confirm again.',true);
  ctx.busy=true;
  ctx.review=null;
  document.getElementById('r_summary').textContent = 'Checking preview and applying…';
  document.getElementById('r_applybtn').classList.add('hidden');
  document.getElementById('r_items').replaceChildren();
  try {
    const payload = {snapshot_ts:ctx.snap, password:j.password, preview_id:review, selection:{objects}};
    if(j.note) payload.note = j.note;
    if(promoting) payload.target_tenant_id = tgt;
    const q = await api(`/tenants/${_restoreCtx.tenantId}/restore/apply`, {method:'POST', body: JSON.stringify(payload)});
    /* Applies run as a background job - immune to proxy timeouts on big
       restores/clones, with live progress here and in the Activity area. */
    const jr = await waitForJob(q.job_id, (jj)=>{
      if(ctx!==_restoreCtx || jj.status !== 'running') return;
      const pct = jobPct(jj);
      document.getElementById('r_summary').textContent = 'Applying… '
        + (pct != null ? pct + '% (' + jj.progress_done + '/' + jj.progress_total + ' objects)'
           : (jj.progress_done ? jj.progress_done + ' API calls so far' : ''))
        + ' (running as a background job - safe to close this dialog)';
    });
    const out = jr.result || {};
    const full = await api(`/tenants/${tgt}/restore/runs/${out.restore_run_id}`);
    if(ctx!==_restoreCtx) return;
    renderRestore({summary: full.summary, items: (full.results && full.results.items) || []});
    toast(full.summary.statuses?.failed ? 'Some changes failed. Review the report.' : 'Restore finished. Review the report.', !!full.summary.statuses?.failed);
    document.getElementById('r_applybtn').classList.add('hidden');
  } catch(e){
    if(ctx===_restoreCtx) document.getElementById('r_summary').textContent = 'Could not confirm completion. Check Activity before retrying. '+e.message;
  } finally { ctx.busy=false; }
}

/* ---------- Clone page (v1.2.10): snapshot(s) from one tenant -> another same-provider tenant.
   Config, Users & Access, or both in one pass (config first, so groups/apps
   exist before Users & Access attaches to them). ---------- */
let _cloneCtx = null;
function _cloneProviders(){
  const counts = {};
  _tenants.forEach(t => { if(t.active !== false) counts[t.provider] = (counts[t.provider]||0)+1; });
  return Object.keys(counts).filter(p => counts[p] >= 2);
}
async function openClonePage(){
  const provs = _cloneProviders();
  const srcSel = document.getElementById('cl_source');
  for(const id of ['cl_target','cl_snap','cl_idsnap']) document.getElementById(id).onchange=cloneTypeChanged;
  const eligible = _tenants.filter(t => t.active !== false && provs.includes(t.provider));
  srcSel.innerHTML = eligible.map(t => `<option value="${t.id}">${esc(t.name)} (${t.provider})</option>`).join('');
  const uaAllowed = ((me && me.features) || []).includes('identity');
  document.getElementById('cl_ua_wrap').classList.toggle('hidden', !uaAllowed);
  if(!uaAllowed) document.getElementById('cl_do_ua').checked = false;
  await cloneSourceChanged();
}
let cloneLoad = 0;
async function cloneSourceChanged(){
  const attempt = ++cloneLoad;
  _cloneCtx = null; document.getElementById('cl_result').classList.add('hidden');
  const sid = parseInt(document.getElementById('cl_source').value);
  const src = _tenants.find(x => x.id === sid);
  const tgtSel = document.getElementById('cl_target'), snapSel = document.getElementById('cl_snap'),
        idSel = document.getElementById('cl_idsnap');
  snapSel.innerHTML=idSel.innerHTML='';
  if(!src){ tgtSel.innerHTML = ''; snapSel.innerHTML = ''; idSel.innerHTML = ''; return; }
  tgtSel.innerHTML = _tenants.filter(t => t.id !== sid && t.provider === src.provider && t.active !== false)
    .map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
  snapSel.innerHTML = '<option value="">loading…</option>';
  try{
    const snaps = await api(`/tenants/${sid}/snapshots`);
    if(attempt!==cloneLoad) return;
    snapSel.innerHTML = snaps.slice().reverse().map((s, i) =>
      `<option value="${s.ts}"${i===0?' selected':''}>${fmtSnap(s.ts)} (${s.objects == null ? 'coverage unknown' : s.objects+' objects'})${i===0?' - latest':''}</option>`).join('')
      || '<option value="">no snapshots - back this tenant up first</option>';
  }catch(e){ if(attempt!==cloneLoad) return; snapSel.innerHTML = '<option value="">failed to load snapshots</option>'; }
  const uaBox = document.getElementById('cl_do_ua');
  if(!document.getElementById('cl_ua_wrap').classList.contains('hidden')){
    idSel.innerHTML = '<option value="">loading…</option>';
    try{
      const isnaps = (await api(`/tenants/${sid}/identity/snapshots`)).filter(r => r.status === 'ok');
      if(attempt!==cloneLoad) return;
      idSel.innerHTML = isnaps.map((s, i) =>
        `<option value="${s.ts}"${i===0?' selected':''}>${fmtSnap(s.ts)} (${(s.counts||{}).users||0} users)${i===0?' - latest':''}</option>`).join('')
        || '<option value="">no Users & Access snapshots on the source</option>';
      uaBox.disabled = !isnaps.length;
      if(!isnaps.length) uaBox.checked = false;
    }catch(e){ if(attempt!==cloneLoad) return; idSel.innerHTML = '<option value="">no Users & Access snapshots on the source</option>'; uaBox.disabled = true; uaBox.checked = false; }
  }
  cloneTypeChanged();
}
function cloneTypeChanged(){
  _cloneCtx = null; document.getElementById('cl_result').classList.add('hidden');
  document.getElementById('cl_snap_wrap').classList.toggle('hidden', !document.getElementById('cl_do_cfg').checked);
  document.getElementById('cl_idsnap_wrap').classList.toggle('hidden', !document.getElementById('cl_do_ua').checked);
}
async function clonePreview(){
  const sid = parseInt(document.getElementById('cl_source').value);
  const tgt = parseInt(document.getElementById('cl_target').value);
  const doCfg = document.getElementById('cl_do_cfg').checked;
  const doUa = document.getElementById('cl_do_ua').checked;
  const ts = document.getElementById('cl_snap').value;
  const idts = document.getElementById('cl_idsnap').value;
  if(!sid || !tgt){ toast('Pick a source and a target tenant.', true); return; }
  if(!doCfg && !doUa){ toast('Pick what to clone: Config, Users & Access, or both.', true); return; }
  if(doCfg && !ts){ toast('Pick a config snapshot.', true); return; }
  if(doUa && !idts){ toast('Pick a Users & Access snapshot.', true); return; }
  const pending = _cloneCtx = {sid, tgt, doCfg, doUa, ts, idts};
  const box = document.getElementById('cl_result');
  const cs = document.getElementById('cl_cfg_sum'), us = document.getElementById('cl_ua_sum');
  box.classList.remove('hidden');
  document.getElementById('cl_applybtn').disabled = true;
  document.getElementById('cl_status').textContent = '';
  cs.innerHTML = doCfg ? 'Running config preview…' : '';
  us.innerHTML = doUa ? 'Running Users & Access preview…' : '';
  try{
    if(doCfg){
      const res = await api(`/tenants/${sid}/restore/preview`, {method:'POST',
        body: JSON.stringify({snapshot_ts: ts, target_tenant_id: tgt})});
      if(_cloneCtx!==pending) return;
      pending.counts=reviewCounts(res);
      pending.review=res.restore_run_id;
      pending.missing=res.summary.comparison_excluded || [];
      pending.objects=res.items.filter(eligibleRestoreChange)
        .map(({resource_type,object_id})=>({resource_type,object_id}));
      const a = res.summary.actions || {};
      cs.innerHTML = `<b>Config:</b> ${res.summary.total} objects - `
        + Object.entries(a).map(([k,v])=>`<span class="act-${k}">${v} ${k}</span>`).join(' · ')
        + ` <span class="muted">(only eligible changes are written; nothing is deleted)</span>`;
    }
    if(doCfg){
      cs.append(' · '+pending.counts);
      if(pending.missing.length) cs.append(' · Not compared or written: '+pending.missing.join(', '));
    }
    if(doUa){
      const p = await api(`/tenants/${sid}/identity/restore/preview`, {method:'POST',
        body: JSON.stringify({snapshot_ts: idts, target_tenant_id: tgt})});
      if(_cloneCtx!==pending) return;
      const s = p.summary;
      us.innerHTML = `<b>Users &amp; Access:</b> ${s.users.recreate} user(s) to recreate · `
        + `${s.users.identical} identical · ${s.group_memberships_to_add} membership(s) to add · `
        + `${s.app_group_assignments_to_add + s.app_user_assignments_direct_to_add} assignment(s) to add`
        + ((p.manual_steps||[]).length ? '<div class="muted" style="margin-top:4px;font-size:.78rem">'
          + p.manual_steps.map(esc).join('<br>') + '</div>' : '');
    }
    if(_cloneCtx!==pending) return;
    pending.ready = !!(doUa || pending.objects?.length);
    document.getElementById('cl_applybtn').disabled = !pending.ready;
  }catch(e){
    if(_cloneCtx!==pending) return;
    (doCfg && cs.innerHTML.includes('Running') ? cs : us).innerHTML =
      `<span class="st-failed">Preview failed: ${esc(e.message)}</span>`;
    _cloneCtx = null;
  }
}
async function cloneApply(){
  const c = _cloneCtx;
  if(!c?.ready) return;
  const srcName = (_tenants.find(x=>x.id===c.sid)||{}).name || c.sid;
  const tgtName = (_tenants.find(x=>x.id===c.tgt)||{}).name || c.tgt;
  const what = c.doCfg && c.doUa ? 'CONFIG + USERS & ACCESS' : c.doCfg ? 'CONFIG' : 'USERS & ACCESS';
  const j = await askJustify(`CLONE ${what}: this WRITES from "${srcName}" INTO "${tgtName}". `
    + `Double-check the direction - the TARGET being written to is "${tgtName}". This cannot be auto-undone.`);
  if(!j || c!==_cloneCtx || !c.ready) return;
  c.ready=false;
  const st = document.getElementById('cl_status');
  document.getElementById('cl_applybtn').disabled = true;
  // "N applied, N failed, N ignored" from a job's stored result summary.
  const cloneCounts = (label, jr) => {
    const s = ((jr||{}).result||{}).summary || {};
    let ok = 0, bad = 0, ign = 0;
    if(s.statuses){                       // config restore: flat status counts
      const st2 = s.statuses;
      ok  = (st2.created||0) + (st2.updated||0) + (st2.created_new_credentials||0);
      bad = st2.failed||0;
      ign = (st2.skipped||0) + (st2.unsupported||0) + (st2.skipped_managed||0) + (st2.skipped_system||0);
    }else{                                // identity restore: per-category counts
      for(const c2 of Object.values(s)){
        if(!c2 || typeof c2 !== 'object') continue;
        ok  += (c2.created||0) + (c2.reverted||0) + (c2.added||0);
        bad += c2.failed||0;
        ign += (c2.skipped||0) + (c2.existing||0);
      }
    }
    return `${label}: ${ok} applied, ` +
      (bad ? `<span class="st-failed">${bad} failed</span>` : '0 failed') +
      `, ${ign} ignored.`;
  };
  const parts = [];
  try{
    if(c.doCfg && c.objects.length){
      st.textContent = 'Applying config…';
      const q = await api(`/tenants/${c.sid}/restore/apply`, {method:'POST',
        body: JSON.stringify({snapshot_ts: c.ts, target_tenant_id: c.tgt, preview_id:c.review, selection:{objects:c.objects},
                              password: j.password, note: j.note || undefined})});
      const cj = await waitForJob(q.job_id, (jj)=>{
        if(jj.status!=='running') return;
        const pct = jobPct(jj);
        st.textContent = 'Applying config… ' + (pct != null
          ? pct + '% (' + jj.progress_done + '/' + jj.progress_total + ' objects)'
          : (jj.progress_done ? jj.progress_done + ' API calls' : ''));
      });
      parts.push(cloneCounts('Config', cj));
    }
    if(c.doUa){
      st.textContent = 'Applying Users & Access…';
      const q = await api(`/tenants/${c.sid}/identity/restore/apply`, {method:'POST',
        body: JSON.stringify({snapshot_ts: c.idts, confirm: true, target_tenant_id: c.tgt,
                              password: j.password, note: j.note || undefined})});
      const uj = await waitForJob(q.job_id, (jj)=>{
        if(jj.status==='running') st.textContent = 'Applying Users & Access… ' + (jj.progress_done ? jj.progress_done + ' API calls' : '');
      });
      parts.push(cloneCounts('Users & Access', uj));
    }
    st.innerHTML = `<span class="act-create">Clone complete.</span> ${parts.join(' ')} `
      + `Full per-object reports are in "${esc(tgtName)}"'s restore history.`;
    toast("Clone complete - reports recorded in the target tenant's restore history.");
  }catch(e){
    st.innerHTML = `<span class="st-failed">Clone failed: ${esc(e.message)}</span> Anything already applied is recorded in "${esc(tgtName)}"'s restore history.`;
    document.getElementById('cl_applybtn').disabled = false;
  }
}


/* ---------- Full-DR restore (replace the database from a snapshot's dump) ---------- */
let _fdCtx = null;
async function openFulldr(ts){
  _fdCtx = {tenantId: snapTenantId, ts};
  document.getElementById('fd_preflight').textContent = 'Checking the target database…';
  document.getElementById('fd_form').classList.add('hidden');
  document.getElementById('fd_applybtn').classList.add('hidden');
  document.getElementById('fd_status').textContent = '';
  document.getElementById('fd_note').value = '';
  document.getElementById('fd_confirm').value = '';
  document.getElementById('fd_pw').value = '';
  document.getElementById('fd_skiprescue').checked = false;
  document.getElementById('fd_cancelbtn').textContent = 'Cancel';
  document.getElementById('fd_applybtn').disabled = false;
  showDialog('fulldrmodal');
  try{
    const p = await api(`/tenants/${_fdCtx.tenantId}/fulldr/preflight`,
                        {method:'POST', body: JSON.stringify({snapshot_ts: ts})});
    _fdCtx.slug = p.slug;
    document.getElementById('fd_slug').textContent = p.slug;
    document.getElementById('fd_preflight').innerHTML =
      `<b>Snapshot:</b> ${fmtSnap(ts)} · dump ${fmtBytes(p.dump_size||0)}`
      + (p.dump_excluded_ephemeral ? ' <span class="muted">(sessions/events excluded at capture)</span>' : '') + '<br>'
      + `<b>Target:</b> ${esc(p.target)} · Postgres ${esc(p.server_version)} · currently `
      + (p.target_kind === 'empty'
         ? '<span class="add">an EMPTY database (fresh instance)</span>'
         : `an Authentik database with ${p.target_tables} tables - its contents will be REPLACED`);
    document.getElementById('fd_form').classList.remove('hidden');
    document.getElementById('fd_applybtn').classList.remove('hidden');
  }catch(e){
    document.getElementById('fd_preflight').innerHTML =
      `<span class="st-failed">${esc(e.message)}</span>`;
  }
}
function closeFulldr(){ hideDialog('fulldrmodal'); _fdCtx = null; }
async function fulldrApply(){
  const c = _fdCtx; if(!c) return;
  if(v('fd_confirm').trim() !== c.slug) return toast('Type the tenant slug exactly as shown to confirm', true);
  if(!v('fd_pw')) return toast('Enter your password to confirm', true);
  const st = document.getElementById('fd_status');
  document.getElementById('fd_applybtn').disabled = true;
  try{
    const q = await api(`/tenants/${c.tenantId}/fulldr/apply`, {method:'POST',
      body: JSON.stringify({snapshot_ts: c.ts, note: v('fd_note') || undefined,
                            password: v('fd_pw'), confirm_slug: v('fd_confirm').trim(),
                            skip_rescue: document.getElementById('fd_skiprescue').checked})});
    const jr = await waitForJob(q.job_id, (jj)=>{
      if(jj.status!=='running') return;
      const pct = jobPct(jj);
      st.textContent = 'Replacing database… ' + (pct != null ? pct + '%' : '');
    });
    const s = ((jr||{}).result||{}).summary || {};
    st.innerHTML = `<span class="act-create">Database replaced.</span> ${fmtBytes(s.bytes||0)} applied in `
      + `${Math.round((s.duration_ms||0)/1000)}s. Rescue dump: ${esc(s.rescue||'-')}. `
      + `<b>Now restart the Authentik server and worker containers.</b> Full report in Restore history.`;
    toast('Full-DR restore applied - restart Authentik now.');
    document.getElementById('fd_applybtn').classList.add('hidden');
    document.getElementById('fd_cancelbtn').textContent = 'Close';
    loadRestoreHistory(c.tenantId);
  }catch(e){
    st.innerHTML = `<span class="st-failed">Full-DR restore failed: ${esc(e.message)}</span> `
      + 'The apply is atomic - the database was NOT changed.';
    document.getElementById('fd_applybtn').disabled = false;
  }
}

/* ---------- inline panel mounting ----------
   A panel that answers a click must open WHERE the click was. Appending it at
   the bottom of the page means that on a long tenant view the whole thing can
   land below the fold, and clicking the button looks like it did nothing.

   These helpers relocate an existing panel node rather than duplicating it, so
   all the ids inside keep working. _panelHome remembers where each panel came
   from: a table re-render would destroy a panel parked inside the tbody, so
   every path that re-renders unmounts first. */
const _panelHome = {};
function mountPanel(id, host){
  const p = document.getElementById(id);
  if(!p || !host) return null;
  if(!_panelHome[id]) _panelHome[id] = p.parentNode;
  host.appendChild(p);
  p.classList.remove('hidden');
  return p;
}
function mountPanelAfter(id, sibling){
  const p = document.getElementById(id);
  if(!p || !sibling) return null;
  if(!_panelHome[id]) _panelHome[id] = p.parentNode;
  sibling.insertAdjacentElement('afterend', p);
  p.classList.remove('hidden');
  return p;
}
function unmountPanel(id){
  const p = document.getElementById(id);
  if(!p) return;
  p.classList.add('hidden');
  const home = _panelHome[id];
  if(home && p.parentNode !== home) home.appendChild(p);
}
/* A full-width row inserted directly beneath the clicked one. */
function inlineRowHost(ts, colspan){
  const row = Array.from(document.querySelectorAll('#snapbody tr.snaprow'))
                   .find(r => r.dataset.ts === ts);
  if(!row) return null;
  let host = document.getElementById('inlinerow');
  if(!host){
    host = document.createElement('tr');
    host.id = 'inlinerow';
    host.innerHTML = `<td colspan="${colspan}" class="inlinecell"></td>`;
  }
  row.insertAdjacentElement('afterend', host);
  return host.firstElementChild;
}
function closeInline(){
  unmountPanel('browsepanel');
  unmountPanel('diffpanel');
  const h = document.getElementById('inlinerow');
  if(h) h.remove();
}

/* ---------- inline JSON viewer ----------
   Clicking an object shows its JSON in a row inserted directly beneath THAT
   object, headed by its NAME. An id on its own ("be992cdb-0565-...") tells you
   nothing about what you opened, and a panel at the foot of the table means
   scrolling away from the thing you clicked to read it. */
function closeJsonRow(){
  const r = document.getElementById('objrow');
  if(r) r.remove();
}
function jsonRowOpenOn(row){
  const o = document.getElementById('objrow');
  return !!(row && o && o.previousElementSibling === row);
}
function jsonRow(row, colspan, name, sub){
  closeJsonRow();
  if(!row) return null;
  const host = document.createElement('tr');
  host.id = 'objrow';
  host.innerHTML = `<td colspan="${colspan}" class="objcell"><div class="objbox">
    <div class="objhead"><b class="objname"></b><span class="objid"></span>
      <span class="spacer"></span><button onclick="closeJsonRow()">Close</button></div>
    <pre class="objjson">Loading…</pre></div></td>`;
  row.insertAdjacentElement('afterend', host);
  // textContent, never innerHTML - these are provider-supplied names.
  host.querySelector('.objname').textContent = name;
  host.querySelector('.objid').textContent = sub;
  return host;
}

/* ---------- snapshot browser ---------- */
let _browse = null;
async function loadBackupView(t,view){
  const path=location.hash;
  const same=()=>location.hash===path && currentTenantId===t.id && snapTenantId===t.id &&
    view?.owner===me?.username && view.hash===path;
  const saved=view?.browse;
  await showSnaps(t.id,t.slug);
  if(!saved || !same())return;
  const row=Array.from(document.querySelectorAll('#snapbody .snaprow:not([data-failed])')).find(r=>r.dataset.ts===saved.snapshot);
  const note=text=>{ if(same())document.getElementById('compare-note').textContent=text; };
  if(!row){ note('The saved snapshot is no longer available. Choose another backup.');return; }
  const info=await openBrowse(row.dataset.ts,true);
  if(!info || !same() || info.session!==_browse || !saved.type)return;
  const index=info.types.findIndex(item=>item.resource_type===saved.type);
  if(index<0){note('This resource type is no longer available. Choose another type.');return;}
  document.querySelectorAll('#b_types input')[index].checked=true;
  document.getElementById('b_search').value=typeof saved.query==='string'?saved.query.slice(0,256):'';
  info.session.type=saved.type;
  await browseObjects();
  if(!same() || info.session!==_browse || info.session.type!==saved.type || !saved.object)return;
  const selected=Array.from(document.querySelectorAll('#b_objects tr[data-oid]')).find(r=>r.dataset.oid===saved.object);
  if(selected)await viewObject(selected.dataset.oid);
  else note('The previously selected object is not in these results.');
}
async function openBrowse(ts,restoring=false){
  const p = document.getElementById('browsepanel');
  // Clicking Browse again on the same row closes it.
  if(_browse && _browse.snap === ts && !p.classList.contains('hidden')){
    closeInline(); _browse = null; return;
  }
  closeInline();
  const session=_browse = { tenantId: snapTenantId, snap: ts, type: null };
  document.getElementById('b_label').textContent = fmtSnap(ts);
  document.getElementById('b_search').value = '';
  document.getElementById('b_objects').innerHTML = '';
  mountPanel('browsepanel', inlineRowHost(ts, 9)) || p.classList.remove('hidden');
  if(!restoring)p.scrollIntoView({behavior:prefersReducedMotion() ? 'instant' : 'smooth', block:'nearest'});
  try {
    const d = await api(`/tenants/${_browse.tenantId}/snapshots/${ts}/objects`);
    if(_browse!==session||snapTenantId!==session.tenantId)return;
    document.getElementById('b_types').innerHTML = d.types.map(t=>
      `<label onclick="browseType('${t.resource_type}')"><input type="radio" name="btype"> ${t.resource_type} (${t.count})</label>`).join('');
    return {session,types:d.types};
  } catch(e){ if(session===_browse)toast(e.message, true); }
}
function browseType(rt){ _browse.type = rt; browseObjects(); }
async function browseObjects(){
  if(!_browse || !_browse.type) return;
  const q = document.getElementById('b_search').value.trim();
  const tb = document.getElementById('b_objects');
  const session=_browse, revision=session.request=(session.request||0)+1;
  const current=()=>session===_browse && session.tenantId===snapTenantId && revision===session.request;
  tb.innerHTML = skelRows(3);
  try {
    const d = await api(`/tenants/${_browse.tenantId}/snapshots/${_browse.snap}/objects?resource_type=${encodeURIComponent(_browse.type)}${q?'&q='+encodeURIComponent(q):''}`);
    if(!current())return;
    if(!d.objects.length){ tb.innerHTML=emptyRow(3, EI.search, 'No matching objects.'); return; }
    tb.innerHTML = d.objects.map(o=>`<tr class="rowlink" data-oid="${esc(o.object_id)}" onclick="viewObject(this.dataset.oid)">
      <td data-name><button type="button" class="object-open">${esc(o.object_name||'View object')}</button></td><td class="idcell" title="${esc(o.object_id)}">${esc(o.object_id)}</td>
      <td class="muted" style="text-align:right;font-size:.78rem">view</td></tr>`).join('');
  } catch(e){ if(!current())return; tb.innerHTML=`<tr><td colspan="3" class="muted">${esc(e.message)}</td></tr>`; }
}
function dismissBrowseDetail(){
  const trigger=document.querySelector('#b_objects .object-open[aria-expanded="true"]');
  closeJsonRow();
  if(trigger){trigger.setAttribute('aria-expanded','false');trigger.focus();}
}
document.addEventListener('keydown',event=>{
  if(document.querySelector('dialog[open]') || !document.querySelector('#browsepanel #objrow')?.getClientRects().length)return;
  if(event.key==='Escape' && !event.defaultPrevented && document.querySelector('#b_objects .object-open[aria-expanded="true"]')){
    event.preventDefault(); event.stopPropagation(); dismissBrowseDetail();
  }
});
async function viewObject(oid){
  const row = Array.from(document.querySelectorAll('#b_objects tr[data-oid]'))
                   .find(r => r.dataset.oid === oid);
  if(jsonRowOpenOn(row)){ dismissBrowseDetail(); return; }   // second click collapses
  const name = (row && row.querySelector('[data-name]') || {}).textContent || oid;
  document.querySelectorAll('#b_objects .object-open').forEach(b=>b.setAttribute('aria-expanded','false'));
  const host = jsonRow(row, 3, name, `${_browse.type} · ${oid}`);
  if(host){
    row.querySelector('.object-open')?.setAttribute('aria-expanded','true');
    const close=row.nextElementSibling?.querySelector('button[onclick="closeJsonRow()"]');
    if(close){close.onclick=dismissBrowseDetail;close.focus({preventScroll:true});}
  }
  if(!host) return;
  try {
    const d = await api(`/tenants/${_browse.tenantId}/snapshots/${_browse.snap}/objects/${encodeURIComponent(_browse.type)}/${encodeURIComponent(oid)}`);
    if(document.getElementById('objrow') !== host) return;   // clicked away
    host.querySelector('.objjson').textContent = JSON.stringify(d.object, null, 2);
    host.scrollIntoView({behavior:prefersReducedMotion() ? 'instant' : 'smooth', block:'nearest'});
  } catch(e){
    if(document.getElementById('objrow') === host)
      host.querySelector('.objjson').textContent = e.message;
  }
}


/* ---------- identity ---------- */
let _idCtx = null;
function openIdentity(id, slug, restoring=false){
  const t = _tenants.find(x=>x.id===id);
  _idCtx = {tenantId:id, slug, provider: t ? t.provider : null};
  // Authentik has no direct app assignments; access rides policy bindings, so the
  // column shows the (real) bindings count instead of a structurally-zero number.
  const th = document.getElementById('id_asg_th');
  if(th) th.textContent = _idCtx.provider === 'authentik' ? 'Policy bindings' : 'Assignments';
  document.getElementById('idpanel').classList.remove('hidden');
  if(!restoring) document.getElementById('idpanel').scrollIntoView({behavior:prefersReducedMotion() ? 'instant' : 'smooth'});
  return Promise.allSettled([loadIdentityEstimate(), loadIdentitySnaps()]);
}
async function loadIdentityEstimate(){
  try{
    const e = await api(`/tenants/${_idCtx.tenantId}/identity/estimate`);
    document.getElementById('id_estimate').innerHTML = e.last_duration_s!=null
      ? `Backup time: the last run took <b>${e.last_duration_s}s</b> and made ${e.last_api_calls} API calls (${esc(e.basis)}). ${esc(e.recommendation)}`
      : `Backup time: no run measured yet - the first backup times itself and an estimate appears here. ${esc(e.recommendation)}`;
  }catch(e){ document.getElementById('id_estimate').textContent=''; }
}
let selectedIdSnaps = [];
async function loadIdentitySnaps(){
  const tb = document.getElementById('id_snaps');
  document.getElementById('ospanel_id').classList.remove('hidden');
  const historyReady = loadRestoreHistory(_idCtx.tenantId, 'identity');
  selectedIdSnaps = []; updateIdSnapButtons();
  tb.innerHTML = skelRows(9);
  try{
    const s = await api(`/tenants/${_idCtx.tenantId}/identity/snapshots`);
    _idChartData = s.filter(r => r.status === 'ok').reverse().slice(-30);
    const chrow = document.getElementById('id_chartrow');
    if(chrow && _idChartData.length >= 2){ chrow.classList.remove('hidden'); renderIdentityCharts(); }
    else if(chrow) chrow.classList.add('hidden');
    if(!s.length){ tb.innerHTML=emptyRow(9, EI.users, 'No Users & Access snapshots yet - enable Users & Access backup on the tenant (Edit) and run one.'); return; }
    const asgOf = c => _idCtx.provider === 'authentik'
      ? (c.app_policy_bindings||0)
      : (c.app_group_assignments||0)+(c.app_user_assignments_direct||0);
    tb.innerHTML = s.map((r, i)=>{
      const c = r.counts||{};
      const box = `<td><input type="checkbox" class="idsel" data-ts="${r.ts}" aria-label="Select Users and Access snapshot ${esc(r.ts)}" onchange="selIdSnap(this)"></td>`;
      const asg = _idCtx.provider === 'authentik'
        ? (c.app_policy_bindings != null ? c.app_policy_bindings : '-')
        : (c.app_group_assignments||0)+(c.app_user_assignments_direct||0);
      const prev = s[i+1] && s[i+1].status !== 'failed' ? s[i+1] : null;
      let chgs = '<span class="muted">-</span>';
      if(prev){
        const pc = prev.counts||{};
        const du = (c.users||0)-(pc.users||0), dm = (c.group_memberships||0)-(pc.group_memberships||0), da = asgOf(c)-asgOf(pc);
        const lblA = _idCtx.provider === 'authentik' ? 'bindings' : 'assignments';
        const f = (n, l) => n ? `<span class="${n>0?'add':'rem'}">${n>0?'+':''}${n} ${l}</span> ` : '';
        chgs = (f(du,'users')+f(dm,'memberships')+f(da,lblA)) || '<span class="muted">none</span>';
      } else if(i === s.length-1) chgs = '<span class="muted">first snapshot</span>';
      return r.status==='failed'
        ? `<tr>${box}<td>${fmtSnap(r.ts)}</td><td colspan="6" class="st-failed">failed: ${esc(r.error||'')}</td><td></td></tr>`
        : `<tr>${box}<td>${fmtSnap(r.ts)}</td><td>${c.users||0}</td><td>${c.group_memberships||0}</td><td>${asg}</td><td class="chgcell">${prev ? `<a href="#" onclick="event.preventDefault();identityCompare('${prev.ts}','${r.ts}')" title="Compare with the previous snapshot - see exactly which users, memberships, and assignments changed" style="text-decoration:none">${chgs} <span class="tipi">ⓘ</span></a>` : chgs}</td><td class="muted">${r.duration_ms?Math.round(r.duration_ms/1000)+'s':'-'}</td><td class="muted">${r.api_calls||'-'}</td><td><button onclick="openIdentityRestore('${r.ts}')">Restore…</button></td></tr>`;
    }).join('');
  }catch(e){ tb.innerHTML=`<tr><td colspan="9" class="muted">${esc(e.message)}</td></tr>`; }
  finally { await historyReady; }
}
async function identityCompare(oldTs, newTs){
  document.getElementById('idc_range').textContent = `${fmtSnap(oldTs)} → ${fmtSnap(newTs)}`;
  const box = document.getElementById('idc_body');
  box.innerHTML = '<span class="muted">Comparing…</span>';
  showDialog('idcomparemodal');
  try{
    const d = await api(`/tenants/${_idCtx.tenantId}/identity/diff?old=${encodeURIComponent(oldTs)}&new=${encodeURIComponent(newTs)}`);
    const b = d.buckets || {};
    if(!Object.keys(b).length){ box.innerHTML = '<span class="muted">No differences between these snapshots.</span>'; return; }
    const H = `<div class="restore-item" style="font-weight:600;border-bottom:1px solid var(--border)"><div></div><div>CHANGE</div><div>OBJECT</div><div></div></div>`;
    let html = '';
    const u = b.users;
    if(u){
      const rows = [];
      (u.added||[]).forEach(x=>rows.push(`<div class="restore-item"><div></div><div class="act-create">added</div><div>user / ${esc(x.label||x.key)}${x.email?` <span class="muted">${esc(x.email)}</span>`:''}</div><div></div></div>`));
      (u.removed||[]).forEach(x=>rows.push(`<div class="restore-item"><div></div><div class="ev-delete">removed</div><div>user / ${esc(x.label||x.key)}${x.email?` <span class="muted">${esc(x.email)}</span>`:''}</div><div></div></div>`));
      (u.changed||[]).forEach(x=>{
        const chg = (x.changes||[]).map(ch=>`<div style="margin-top:2px"><span class="muted">${esc(ch.field)}:</span> <span class="ev-delete">${esc(ch.from)}</span> <span class="muted">→</span> <span class="ev-add">${esc(ch.to)}</span></div>`).join('');
        rows.push(`<div class="restore-item" style="align-items:start"><div></div><div class="act-update">changed</div><div>user / ${esc(x.label||x.key)}${x.email?` <span class="muted">${esc(x.email)}</span>`:''}<div style="font-size:.78rem;margin-top:3px">${chg}</div></div><div></div></div>`);
      });
      const cts = u.counts||{};
      html += `<h3 style="font-size:.9rem;margin:12px 0 4px">Users <span class="muted" style="font-weight:400">· ${cts.added||0} added, ${cts.removed||0} removed, ${cts.changed||0} changed</span></h3>` + H + rows.join('');
    }
    const EDGE_LABEL = {group_memberships:'Group memberships', app_group_assignments:'App assignments (via group)', app_user_assignments_direct:'App assignments (direct)'};
    Object.keys(EDGE_LABEL).forEach(k=>{
      const e = b[k]; if(!e) return;
      const rows = (e.added||[]).map(nm=>`<div class="restore-item"><div></div><div class="act-create">added</div><div>${esc(nm)}</div><div></div></div>`)
        .concat((e.removed||[]).map(nm=>`<div class="restore-item"><div></div><div class="ev-delete">removed</div><div>${esc(nm)}</div><div></div></div>`));
      const cts = e.counts||{};
      html += `<h3 style="font-size:.9rem;margin:14px 0 4px">${EDGE_LABEL[k]} <span class="muted" style="font-weight:400">· ${cts.added||0} added, ${cts.removed||0} removed</span></h3>` + H + rows.join('');
    });
    box.innerHTML = html;
  }catch(e){ box.innerHTML = `<span class="muted">Compare failed: ${esc(e.message)}</span>`; }
}
function selIdSnap(cb){
  const ts = cb.dataset.ts;
  if(cb.checked){ if(!selectedIdSnaps.includes(ts)) selectedIdSnaps.push(ts); }
  else selectedIdSnaps = selectedIdSnaps.filter(x=>x!==ts);
  updateIdSnapButtons();
}
function selAllIdSnaps(on){
  selectedIdSnaps = [];
  document.querySelectorAll('#id_snaps .idsel').forEach(cb => { cb.checked = on; if(on) selectedIdSnaps.push(cb.dataset.ts); });
  updateIdSnapButtons();
}
function updateIdSnapButtons(){
  const d = document.getElementById('delidsnapsbtn');
  if(d){ d.classList.toggle('hidden', me.role !== 'admin' || selectedIdSnaps.length === 0);
    d.textContent = `Delete selected (${selectedIdSnaps.length})`; }
  const all = document.getElementById('idsnapall');
  if(all){ const rows = document.querySelectorAll('#id_snaps .idsel').length;
    all.checked = rows > 0 && selectedIdSnaps.length === rows; }
}
function deleteIdentitySnapshots(){
  const n = selectedIdSnaps.length; if(!n) return;
  askDelete(`Permanently delete ${n} selected Users & Access backup(s) for "${_idCtx.slug}"? This cannot be undone.`, async pw => {
    try{
      const r = await api(`/tenants/${_idCtx.tenantId}/identity/snapshots/delete`, {method:'POST', body: JSON.stringify({timestamps: selectedIdSnaps, password: pw})});
      toast(`${r.deleted.length} Users & Access backup(s) deleted.`);
      loadIdentitySnaps();
    }catch(e){ toast('Delete failed: ' + e.message, true); }
  });
}
async function identityBackupNow(){
  const est = document.getElementById('id_estimate');
  est.textContent = 'Users & Access backup queued…';
  try{
    const q = await api(`/tenants/${_idCtx.tenantId}/identity/backup`, {method:'POST'});
    const j = await waitForJob(q.job_id, (jj)=>{
      if(jj.status !== 'running') return;
      const pct = jobPct(jj);
      est.textContent = 'Backing up users & access… '
        + (pct != null ? pct + '%' : (jj.progress_done ? jj.progress_done + ' API calls' : ''))
        + ' (throttled to respect provider API limits - may take a while on large orgs)';
    });
    const res = j.result || {};
    if(res.skipped === 'license') throw new Error('requires a paid license');
    toast(`Users & Access backup done - ${res.api_calls} API calls in ${Math.round((res.duration_ms||0)/1000)}s.`);
    loadIdentityEstimate(); loadIdentitySnaps();
  }catch(e){ toast('Users & Access backup failed: '+e.message, true); loadIdentityEstimate(); }
}
let _irCtx = null;
const RECREATE_SELECT_MAX = 200;
const IR_HEAD = `<div class="restore-item" style="font-weight:600;border-bottom:1px solid var(--border)"><div></div><div>ACTION</div><div>OBJECT</div><div>STATUS</div></div>`;
function identityCurrent(ctx, attempt){
  return !!ctx && ctx === _irCtx && ctx.attempt === attempt &&
    ctx.source === _idCtx && ctx.tenantId === _idCtx?.tenantId &&
    ctx.tenantId === currentTenantId && ctx.route === location.hash &&
    ctx.owner === me?.username && document.getElementById('idrestoremodal').open;
}
function openIdentityRestore(ts, preselect=null){
  if(!_idCtx || _idCtx.tenantId !== currentTenantId || !ts) return;
  _irCtx = { ts, preselect, source:_idCtx, tenantId:_idCtx.tenantId, owner:me?.username,
             route:location.hash, attempt:0, preview:null, applying:false };
  document.getElementById('ir_previewbtn').disabled = false;
  document.getElementById('ir_tenant').textContent = (_idCtx && _idCtx.slug) || '';
  document.getElementById('ir_snap').textContent = fmtSnap(ts);
  document.getElementById('ir_summary').textContent = '';
  document.getElementById('ir_items').innerHTML = '';
  document.getElementById('ir_applybtn').classList.add('hidden');
  showDialog('idrestoremodal');
}
function closeIdentityRestore(){ hideDialog('idrestoremodal'); _irCtx=null; }
async function identityPreview(){
  const ctx = _irCtx;
  if(!identityCurrent(ctx,ctx?.attempt) || ctx.applying) return;
  const attempt = ++ctx.attempt;
  ctx.preview = null;
  document.getElementById('ir_items').replaceChildren();
  document.getElementById('ir_applybtn').classList.add('hidden');
  document.getElementById('ir_summary').textContent = 'Running preview… (read-only)';
  try{
    const p = await api(`/tenants/${ctx.tenantId}/identity/restore/preview`, {method:'POST', body: JSON.stringify({snapshot_ts:ctx.ts})});
    if(!identityCurrent(ctx,attempt)) return;
    ctx.preview = p;
    renderIdentityRestore(p);
  }catch(e){
    if(!identityCurrent(ctx,attempt)) return;
    ctx.preview = null;
    document.getElementById('ir_applybtn').classList.add('hidden');
    document.getElementById('ir_summary').textContent = 'Preview failed: '+e.message;
  }
}
function renderIdentityRestore(p){
  const u = p.summary.users;
  const gm = p.summary.group_memberships_to_add||0;
  const ag = p.summary.app_group_assignments_to_add||0;
  const au = p.summary.app_user_assignments_direct_to_add||0;
  const nRev = u.revert||0, nOther = (u.update||0) - nRev;
  document.getElementById('ir_summary').innerHTML =
    `<b>Preview:</b> <span class="ev-add">${u.recreate} recreate</span> · <span class="muted">${u.identical} identical</span>` +
    (nRev>0?` · ${nRev} with revertable profile changes`:'') +
    (nOther>0?` · <span class="muted">${nOther} differ (non-revertable fields only)</span>`:'') +
    (_idApplyable(p)?'':' · <span class="muted">nothing to apply - live already matches this snapshot</span>');
  const list = p.recreate_users || [];
  const selectable = list.length>0 && list.length<=RECREATE_SELECT_MAX && !p.recreate_truncated;
  const selbar = selectable ? `<div style="margin:8px 0 4px"><button onclick="setAllIdentity(true)">Select all</button> <button onclick="setAllIdentity(false)">Unselect all</button></div>` : '';
  const userRows = selectable
    ? list.map(x=>`<div class="restore-item">
        <div><input type="checkbox" class="ir-sel" aria-label="Recreate user ${esc(x.label||x.key)}" value="${esc(x.key)}" checked onchange="updateIdentityCount()"></div>
        <div class="act-create">recreate</div>
        <div>user / ${esc(x.label||x.key)}${x.email&&x.email!==(x.label||x.key)?` <span class="muted">${esc(x.email)}</span>`:''}</div>
        <div class="st-planned">missing in live</div></div>`).join('')
    : (list.length ? `<div class="restore-item"><div></div><div class="act-create">recreate</div><div>${list.length}${p.recreate_truncated?'+':''} users - too many to select individually; Apply restores all</div><div class="st-planned">missing in live</div></div>` : '');
  const rlist = p.revert_users || [];
  const rSelectable = rlist.length>0 && rlist.length<=RECREATE_SELECT_MAX && !p.revert_truncated;
  const revbar = rSelectable && rlist.length>1 ? `<div style="margin:8px 0 4px"><span class="muted" style="font-size:.76rem">Profile reverts (opt-in, unchecked by default):</span> <button onclick="setAllReverts(true)">Select all reverts</button> <button onclick="setAllReverts(false)">Unselect reverts</button></div>` : '';
  const revRows = rSelectable
    ? rlist.map(x=>{
        const chg = (x.changes||[]).map(ch=>
          `<div style="margin-top:2px"><span class="muted">${esc(ch.field)}:</span> <span class="ev-delete">${esc(ch.live)}</span> <span class="muted">→</span> <span class="ev-add">${esc(ch.snap)}</span></div>`).join('')
          || `<span class="muted">- ${esc((x.fields||[]).join(', '))}</span>`;
        return `<div class="restore-item" style="align-items:start">
        <div><input type="checkbox" class="ir-rev" aria-label="Revert user ${esc(x.label||x.key)}" value="${esc(x.key)}" onchange="updateIdentityCount()"></div>
        <div class="act-update">revert</div>
        <div>user / ${esc(x.label||x.key)}${x.email&&x.email!==(x.label||x.key)?` <span class="muted">${esc(x.email)}</span>`:''}<div style="font-size:.78rem;margin-top:3px">${chg}</div></div>
        <div class="st-planned">profile differs</div></div>`;}).join('')
    : (rlist.length ? `<div class="restore-item"><div></div><div class="act-update">revert</div><div>${rlist.length}${p.revert_truncated?'+':''} users with profile changes - too many to select individually; reverts are per-user opt-in and unavailable for this snapshot</div><div class="st-planned">profile differs</div></div>` : '');
  const agg = [];
  if(gm) agg.push(`<div class="restore-item"><div></div><div class="act-create">add</div><div>group memberships</div><div class="ev-add">+${gm} to re-add</div></div>`);
  if(ag) agg.push(`<div class="restore-item"><div></div><div class="act-create">add</div><div>app assignments (via group)</div><div class="ev-add">+${ag} to re-add</div></div>`);
  if(au) agg.push(`<div class="restore-item"><div></div><div class="act-create">add</div><div>app assignments (direct user)</div><div class="ev-add">+${au} to re-add</div></div>`);
  const extra = (p.manual_steps&&p.manual_steps.length?`<div style="margin-top:10px"><b>Manual steps after restore:</b><ul style="margin:6px 0 0 18px">${p.manual_steps.map(m=>`<li>${esc(m)}</li>`).join('')}</ul></div>`:'')
    + (p.note?`<p class="muted" style="font-size:.8rem;margin-top:8px">${esc(p.note)}</p>`:'');
  document.getElementById('ir_items').innerHTML = selbar + IR_HEAD + userRows + revbar + revRows + agg.join('') + extra;
  if(_irCtx.preselect != null){
    const boxes = [...document.querySelectorAll('#ir_items .ir-sel')];
    boxes.forEach(b => b.checked = b.value === String(_irCtx.preselect));
    if(!boxes.some(b => b.checked)){
      _irCtx.preview = null;
      document.getElementById('ir_items').replaceChildren();
      document.getElementById('ir_summary').textContent = 'This user is not individually selectable in this preview. Review the snapshot in Users & Access instead.';
      return;
    }
  }
  updateIdentityCount();
}
function setAllIdentity(v){ document.querySelectorAll('#ir_items .ir-sel').forEach(b=>b.checked=v); updateIdentityCount(); }
function setAllReverts(v){ document.querySelectorAll('#ir_items .ir-rev').forEach(b=>b.checked=v); updateIdentityCount(); }
function updateIdentityCount(){
  if(_irCtx?.applying) return;
  const p = _irCtx && _irCtx.preview; if(!p) return;
  const btn = document.getElementById('ir_applybtn');
  if(!_idApplyable(p)){ btn.classList.add('hidden'); return; }
  btn.classList.remove('hidden'); btn.disabled = false;
  const boxes = [...document.querySelectorAll('#ir_items .ir-sel')];
  const revs = [...document.querySelectorAll('#ir_items .ir-rev')];
  const m = revs.filter(b=>b.checked).length;
  if(boxes.length || revs.length){
    const n = boxes.length ? boxes.filter(b=>b.checked).length : (p.summary.users.recreate||0);
    btn.textContent = `Apply restore (${n} recreate${m?`, ${m} revert`:''})`;
  } else btn.textContent = 'Apply restore';
}

function _idApplyable(p){
  const u = p.summary.users;
  return (u.recreate||0) + (u.revert||0) + (p.summary.group_memberships_to_add||0)
       + (p.summary.app_group_assignments_to_add||0) + (p.summary.app_user_assignments_direct_to_add||0) > 0;
}
async function identityApply(){
  const ctx = _irCtx, attempt = ctx?.attempt, p = ctx?.preview;
  if(!p || !identityCurrent(ctx,attempt) || ctx.applying || !_idApplyable(p)) return;
  let selection = null;
  const boxes = [...document.querySelectorAll('#ir_items .ir-sel')];
  const revBoxes = [...document.querySelectorAll('#ir_items .ir-rev')];
  let revertSel = revBoxes.filter(b=>b.checked).map(b=>b.value);
  if(!revertSel.length) revertSel = null;
  if(boxes.length){
    selection = boxes.filter(b=>b.checked).map(b=>b.value);
    if(selection.length===0 && !revertSel && !confirm('No users selected to recreate. Continue anyway (memberships/assignments only)?')) return;
  }
  const n = selection ? selection.length : (p.summary.users.recreate||0);
  const revTxt = revertSel ? ` OVERWRITES profile fields on ${revertSel.length} existing user(s) with snapshot values,` : '';
  const j = await askJustify(`APPLY Users & Access restore? This WRITES to the live tenant: recreates ${n} user(s),${revTxt} and re-adds missing memberships/assignments. Recreated users will need password + MFA reset.`);
  if(!j || !identityCurrent(ctx,attempt) || ctx.preview !== p || ctx.applying) return;
  ctx.applying = true;
  ctx.preview = null;
  document.getElementById('ir_previewbtn').disabled = true;
  document.getElementById('ir_summary').textContent = 'Restore queued…';
  document.getElementById('ir_applybtn').disabled = true;
  try{
    const payload = {snapshot_ts:ctx.ts, confirm:true, password: j.password};
    if(j.note) payload.note = j.note;
    if(selection) payload.selection = selection;
    if(revertSel) payload.revert_selection = revertSel;
    const q = await api(`/tenants/${ctx.tenantId}/identity/restore/apply`, {method:'POST', body: JSON.stringify(payload)});
    if(!identityCurrent(ctx,attempt)) return;
    const jr = await waitForJob(q.job_id, (jj)=>{
      if(identityCurrent(ctx,attempt) && jj.status === 'running')
        document.getElementById('ir_summary').textContent = 'Applying… '
          + (jj.progress_done ? jj.progress_done + ' API calls' : '') + ' (throttled; may take a while)';
    });
    if(!identityCurrent(ctx,attempt)) return;
    const r = jr.result || {};
    r.manual_steps = r.manual_steps || [];
    document.getElementById('ir_summary').innerHTML = `<b>Applied:</b> snapshot ${fmtSnap(ctx.ts)}`;
    let html = null;
    if(r.restore_run_id){
      // the stored run carries the WHO/WHAT name lists - render from it
      try{
        const run = await api(`/tenants/${ctx.tenantId}/restore/runs/${r.restore_run_id}`);
        html = renderIdentityReportHTML(run.results || {});
      }catch{}
    }
    if(!identityCurrent(ctx,attempt)) return;
    if(html == null){
      const rep = r.summary || {};
      const row = (cat) => { const c=rep[cat]||{};
        const done = [c.created!=null?c.created+' created':null, c.reverted?c.reverted+' reverted':null,
                      c.added!=null?c.added+' added':null,
                      c.existing!=null?c.existing+' existing':null, c.skipped!=null?c.skipped+' skipped':null]
                     .filter(Boolean).join(' · ');
        return `<div class="restore-item"><div></div><div class="act-create">${cat.replace(/_/g,' ')}</div><div>${done||'-'}</div><div>${c.failed?`<span class="st-failed">${c.failed} failed</span>`:'<span class="st-created">ok</span>'}</div></div>`; };
      html = IR_HEAD +
        ['users','group_memberships','app_group_assignments','app_user_assignments_direct'].map(row).join('') +
        (r.manual_steps.length?`<div style="margin-top:10px"><b>Do these now:</b><ul style="margin:6px 0 0 18px">${r.manual_steps.map(m=>`<li>${esc(m)}</li>`).join('')}</ul></div>`:'');
    }
    document.getElementById('ir_items').innerHTML = html;
    document.getElementById('ir_applybtn').classList.add('hidden');
    toast('Users & Access restore applied - see the report.');
    loadIdentitySnaps();
  }catch(e){
    if(identityCurrent(ctx,attempt))
      document.getElementById('ir_summary').textContent = 'Could not confirm completion. Check Activity before retrying. '+e.message;
  }finally{
    if(identityCurrent(ctx,attempt)){
      ctx.applying = false;
      document.getElementById('ir_applybtn').classList.add('hidden');
      document.getElementById('ir_previewbtn').disabled = false;
    }
  }
}

/* ---------- explorer (v1.2 Phase 2) ---------- */
let _ex = null;
let _restorePreselect = null;
async function openExplorer(t){
  _ex = { tenantId: t.id, slug: t.slug, snap: 'current', cat: null, isLatest: false, mode: 'current',
          page: 0, pageSize: parseInt(v('ex_pagesize')) || 100,
          identity: _feat('identity') && t.supports_identity !== false };
  snapTenantId = t.id; window._snapSlug = t.slug;
  document.getElementById('ex_objpanel').classList.add('hidden');
  document.getElementById('ex_detailpanel').classList.add('hidden');
  document.getElementById('ex_empty').classList.remove('hidden');
  const lvs = document.getElementById('lv_search'); if(lvs) lvs.value = '';
  const lvr = document.getElementById('lv_results'); if(lvr) lvr.classList.add('hidden');
  const rb = document.getElementById('t_ov_refreshu');
  if(rb) rb.classList.toggle('hidden', !_ex.identity);
  const rail = document.getElementById('ex_cats');
  rail.innerHTML = '<div class="empty">Loading…</div>';
  await exLoadCats();
}
async function exLoadCats(){
  if(!_ex || _ex.tenantId!==currentTenantId) return;
  const owner=_ex, ticket=Symbol();
  owner.catsTicket=ticket;
  const active=()=>owner===_ex && owner.catsTicket===ticket && owner.tenantId===currentTenantId;
  const rail = document.getElementById('ex_cats');
  rail.innerHTML = '<div class="empty">Loading…</div>';
  try{
    const d = await api(`/tenants/${_ex.tenantId}/snapshots/${_ex.snap}/explore`);
    if(!active()) return;
    _ex.mode = d.mode; _ex.isLatest = d.mode === 'snapshot' && d.is_latest; _ex.latest = d.latest;
    const byType = {}; d.categories.forEach(c => byType[c.resource_type] = c);
    if(d.users && _ex.identity) byType['users'] = {resource_type: 'users', count: d.users.count, current_count: d.users.count};
    const st = window._ovState;
    const per = (_ex.mode === 'current' && st && st.available && st.categories) || null;
    const row = c => {
      let chips = '';
      const p = per && per[c.resource_type];
      if(p && (p.added || p.removed || p.changed)){
        chips = (p.added ? `<span class="chip add">+${p.added}</span>` : '') +
                (p.removed ? `<span class="chip rem">−${p.removed}</span>` : '') +
                (p.changed ? `<span class="chip chg">~${p.changed}</span>` : '');
      } else if(!per && !_ex.isLatest){
        const delta = _ex.mode === 'current' ? c.count - c.current_count : c.current_count - c.count;
        if(delta) chips = `<span class="chip ${delta > 0 ? 'add' : 'rem'}">${delta > 0 ? '+' + delta : '−' + (-delta)}</span>`;
      }
      return `<button class="mdrow" data-rt="${esc(c.resource_type)}" onclick="exOpenCat('${esc(c.resource_type)}')"><span>${esc(ovLabel(c.resource_type))}</span><span class="spacer"></span><span class="cnt">${c.count == null ? '-' : c.count}</span>${chips}</button>`;
    };
    let html = ''; const used = new Set();
    OV_SECTIONS.forEach(s => {
      const rows = s.types.filter(x => byType[x]);
      if(!rows.length) return;
      rows.forEach(x => used.add(x));
      html += `<div class="mdsec">${s.name}</div>` + rows.map(x => row(byType[x])).join('');
    });
    const rest = d.categories.filter(c => !used.has(c.resource_type));
    if(rest.length) html += '<div class="mdsec">Other</div>' + rest.map(row).join('');
    rail.innerHTML = html || '<div class="empty">Nothing captured in this view.</div>';
    const src = document.getElementById('t_overview_src');
    if(src) src.textContent = d.latest ? '- compared with the latest backup (' + fmtSnap(d.latest) + ')' : '- no config backups yet';
    const rowsAll = [...rail.querySelectorAll('.mdrow')];
    const first = rowsAll.find(b => b.dataset.rt !== 'users') || rowsAll[0];
    if(_ex.cat && byType[_ex.cat]) exOpenCat(_ex.cat);
    else if(first) exOpenCat(first.dataset.rt);
  }catch(e){ if(!active()) return; rail.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function exClearDetail(){
  if(!_ex) return;
  _ex.detailTicket=null;
  _ex.detailOid=null;
  _ex.detailContext=null;
  const restore=document.getElementById('ex_det_restore');
  if(restore) {
    restore.classList.add('hidden');
    if(restore.dataset) delete restore.dataset.uname;
  }
}
function exOpenCat(rt){
  exClearDetail();
  _ex.cat = rt; _ex.page = 0;
  const previousRows=document.querySelector('#ex_objpanel tbody');
  if(previousRows) previousRows.replaceChildren();
  document.querySelectorAll('#ex_cats .mdrow').forEach(b => b.classList.toggle('active', b.dataset.rt === rt));
  document.getElementById('ex_cat_label').textContent = ovLabel(rt);
  document.getElementById('ex_search').value = '';
  document.getElementById('ex_empty').classList.add('hidden');
  document.getElementById('lv_results').classList.add('hidden');
  document.getElementById('ex_detailpanel').classList.add('hidden');
  document.getElementById('ex_objpanel').classList.remove('hidden');
  exLoadObjects();
}
const EX_STATUS = {
  unchanged: '<span class="tag" style="background:var(--tag-dim-bg);color:var(--dim)">unchanged</span>',
  modified: '<span class="tag pending">modified</span>',
  deleted: '<span class="tag off">deleted in latest</span>',
  new: '<span class="tag ok">new in latest</span>',
};
const EX_STATUS_CURRENT = {
  unchanged: '<span class="tag ok">backed up</span>',
  modified: '<span class="tag pending">changed since backup</span>',
  deleted: '<span class="tag off">deleted since backup</span>',
  new: '<span class="tag pending">not backed up yet</span>',
};
function exStatusTag(status){
  const map = _ex && _ex.mode === 'current' ? EX_STATUS_CURRENT : EX_STATUS;
  return map[status] || esc(status);
}
const APP_ICON_CATS = {applications: 1, apps: 1, clients: 1};
async function exLoadObjects(){
  if(!_ex || _ex.tenantId!==currentTenantId) return;
  const owner=_ex, ticket=Symbol();
  owner.objectsTicket=ticket;
  const active=()=>owner===_ex && owner.objectsTicket===ticket && owner.tenantId===currentTenantId;
  if(!_ex || !_ex.cat) return;
  if(_ex.cat === 'users') return exLoadUsersObjects();
  const icons = !!APP_ICON_CATS[_ex.cat];
  if(icons) await siLoad();
    if(!active()) return;
  const q = v('ex_search');
  const tb = document.getElementById('ex_objects');
  tb.innerHTML = skelRows(4);
  try{
    const off = (_ex.page || 0) * _ex.pageSize;
    const d = await api(`/tenants/${_ex.tenantId}/snapshots/${_ex.snap}/explore?resource_type=${encodeURIComponent(_ex.cat)}&limit=${_ex.pageSize}&offset=${off}${q?'&q='+encodeURIComponent(q):''}`);
    if(!active()) return;
    _ex.total = d.total;
    exUpdatePager(d.total, off, d.objects.length);
    const meta = document.getElementById('ex_cat_meta');
    if(meta){
      const sc = d.status_counts || {};
      const bits = [`${d.total} object${d.total === 1 ? '' : 's'}`];
      if(!_ex.isLatest){
        const lbl = _ex.mode === 'current' ? {modified:'changed since backup', deleted:'deleted since backup', new:'not backed up yet'}
                                           : {modified:'modified', deleted:'deleted in latest', new:'new in latest'};
        ['modified','deleted','new'].forEach(k => { if(sc[k]) bits.push(`${sc[k]} ${lbl[k]}`); });
      }
      meta.textContent = '· ' + bits.join(' · ');
    }
    if(!d.objects.length){ tb.innerHTML = emptyRow(4, EI.search, 'No matching objects.'); return; }
    const canW = me.role === 'admin' || me.role === 'org_admin';
    const inactive = _tenants.find(x=>x.id===_ex.tenantId)?.active === false;
    tb.innerHTML = d.objects.map(o=>`<tr class="rowlink" onclick="exViewObject('${esc(o.object_id)}')">
      <td title="${esc(o.object_name||'-')}">${icons ? appIconHtml(o.object_name) : ''}${esc(o.object_name||'-')}${o.object_type ? ` <span class="tag" style="background:var(--tag-dim-bg);color:var(--dim)">${esc(o.object_type)}</span>` : ''}</td><td class="idcell" title="${esc(o.object_id)}">${esc(o.object_id)}</td>
      <td>${_ex.isLatest ? '<span class="muted">-</span>' : exStatusTag(o.status)}</td>
      <td class="rowact" style="text-align:right">${_feat('identity') ? (o.tf_ok === false ? `<span title="Not exportable to Terraform: ${esc(o.tf_reason || 'the official provider cannot manage this object')}. It is still backed up." onclick="event.stopPropagation()"><button class="ghost" disabled>Terraform ${TIPI}</button></span> ` : `<button class="ghost" onclick="event.stopPropagation();exTfObject('${esc(o.object_id)}')" title="View this object as a Terraform resource block for the official ${esc(_tenants.find(x=>x.id===_ex.tenantId)?.provider || '')} provider, with an import block to adopt it into state">Terraform ${TIPI}</button> `) : ''}${canW && !inactive && o.status !== 'new' ? `<button class="ghost" onclick="event.stopPropagation();exRestoreObject('${esc(o.object_id)}')" title="Preview restoring this object from this backup (dry-run first, nothing is written until you apply)">Restore… ${TIPI}</button>` : ''}</td></tr>`).join('');
  }catch(e){ if(!active()) return; tb.innerHTML = `<tr><td colspan="4" class="muted">${esc(e.message)}</td></tr>`; }
}
async function exViewObject(oid){
  if(!_ex || _ex.tenantId!==currentTenantId) return;
  const owner=_ex, ticket=Symbol();
  exClearDetail();
  const category=owner.cat, snapshot=owner.snap, latest=owner.latest, identity=owner.idLatest;
  owner.detailTicket=ticket;
  const active=()=>owner===_ex && owner.detailTicket===ticket && owner.tenantId===currentTenantId &&
    owner.cat===category && owner.snap===snapshot && owner.latest===latest && owner.idLatest===identity;
  try{
    const d = await api(`/tenants/${_ex.tenantId}/snapshots/${_ex.snap}/explore/${encodeURIComponent(_ex.cat)}/${encodeURIComponent(oid)}`);
    if(!active()) return;
    owner.detailContext=active;
    document.getElementById('ex_obj_label').textContent = `${ovLabel(_ex.cat)} / ${oid}`;
    _ex.detailOid = oid;
    const rb = document.getElementById('ex_det_restore');
    if(rb){
      const rcw = me.role === 'admin' || me.role === 'org_admin';
      const rinactive = _tenants.find(x => x.id === _ex.tenantId)?.active === false;
      rb.classList.toggle('hidden', !(rcw && !rinactive && d.status !== 'new'));
    }
    document.getElementById('ex_col_a').textContent = _ex.mode === 'current' ? 'Current (live)' : 'In this snapshot';
    document.getElementById('ex_col_b').textContent = 'In latest backup';
    document.getElementById('ex_snapjson').textContent = d.object ? JSON.stringify(d.object, null, 2) : '(not in this snapshot)';
    document.getElementById('ex_curjson').textContent = d.current ? JSON.stringify(d.current, null, 2) : '(deleted - not in the latest backup)';
    document.getElementById('ex_diffinfo').innerHTML = d.status === 'modified' && d.changed_fields.length
      ? `Changed fields: <b>${d.changed_fields.map(esc).join(', ')}</b>`
      : (_ex.isLatest ? '' : exStatusTag(d.status));
    document.getElementById('ex_objpanel').classList.add('hidden');
    document.getElementById('ex_detailpanel').classList.remove('hidden');
  }catch(e){ if(!active()) return; toast(e.message, true); }
}
function exRestoreObject(oid){
  const snap = _ex.mode === 'current' ? _ex.latest : _ex.snap;
  if(!snap) return toast('No backup to restore from yet.', true);
  _restorePreselect = { rt: _ex.cat, oid: String(oid) };
  openRestore(snap);
  restorePreview();
}
/* ---------- v1.2: master-detail overview (left category rail, right object pane) ---------- */
function exBackToList(){
  exClearDetail();
  document.getElementById('ex_detailpanel').classList.add('hidden');
  if(_ex && _ex.cat) document.getElementById('ex_objpanel').classList.remove('hidden');
}
const OV_SECTIONS = [
  {name:'Directory', types:['users','groups','roles','user_schemas','user_types','user_type_schemas','profile_mappings']},
  {name:'Applications', types:['applications','apps','clients','client_grants','providers','resource_servers','actions','rules']},
  {name:'Security & access', types:['flows','stages','flow_stage_bindings','policies','policy_bindings','policies_signon','policies_password','policies_mfa','policies_access','authorization_servers','idps','network_zones','certificates','connections']},
  {name:'System', types:['brands','outposts','blueprints','property_mappings','event_hooks','inline_hooks','tenant_settings','custom_domains','branding']},
];
const OV_LABELS = {policies_signon:'Sign-on policies', policies_password:'Password policies', policies_mfa:'MFA policies', policies_access:'Access policies', idps:'Identity providers', clients:'Applications (clients)', resource_servers:'APIs (resource servers)', client_grants:'Application grants', tenant_settings:'Tenant settings'};
function ovLabel(rt){ const s = OV_LABELS[rt] || String(rt).replace(/_/g,' '); return s.charAt(0).toUpperCase() + s.slice(1); }

/* ---------- v1.2: tenant trend charts ---------- */
let _tCharts = [], _tChartData = null;
function _trendsBtnSync(){
  const row = document.getElementById('t_chartrow'), btn = document.getElementById('t_ov_trends');
  if(!row || !btn) return;
  btn.disabled = !_tChartData;
  btn.title = _tChartData ? 'Trend charts: changes per backup, object counts, backup size'
                          : 'Trend charts need at least 2 backups';
  btn.innerHTML = (!_tChartData || row.classList.contains('hidden') ? 'Show Trends' : 'Hide Trends') + ' ' + TIPI;
}
function ovToggleCharts(){
  const row = document.getElementById('t_chartrow');
  if(!row || !_tChartData) return;
  row.classList.toggle('hidden');
  if(!row.classList.contains('hidden')) renderTenantCharts();
  _trendsBtnSync();
}
async function loadTenantCharts(t){
  const row = document.getElementById('t_chartrow');
  if(!row) return;
  _tChartData = null; row.classList.add('hidden'); _trendsBtnSync();
  try{
    const snaps = await api(`/tenants/${t.id}/snapshots`);
    let idsnaps = [];
    if(t.identity_enabled){
      try{ idsnaps = (await api(`/tenants/${t.id}/identity/snapshots`)).filter(r => r.status === 'ok').reverse().slice(-30); }catch{}
    }
    if((snaps.length < 2 && idsnaps.length < 2) || t.id !== currentTenantId) return;
    const last = snaps.slice(-30);
    const changes = await Promise.all(last.map(s => api(`/tenants/${t.id}/snapshots/${s.ts}/changes`).catch(() => null)));
    if(t.id !== currentTenantId) return;
    _tChartData = {snaps: last, changes, idsnaps};
    row.classList.remove('hidden');
    renderTenantCharts();
  }catch{}
  _trendsBtnSync();
}
function _tsShort(ts){
  const d = snapDate(ts); if(!d) return String(ts);
  return (d.getMonth()+1) + '/' + d.getDate() + ' ' + d.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
}
function _chHelpers(){
  const light = document.documentElement.dataset.theme === 'light';
  return {
    G: _cssVar('--green'), R: _cssVar('--red'), A: _cssVar('--amber'),
    B: _cssVar('--accent'), GD: _cssVar('--gold'),
    base: { background: 'transparent' },
    opts: el => ({ dom: el, theme: light ? 'light' : 'dark' }),
    ax: kind => ([{orient:'left', grid:{visible:false}, tick:{tickCount:4},
         label:{style:{fontSize:10}, formatMethod: kind === 'mb' ? (v => v + ' MB') : (kind === 's' ? (v => v + 's') : (v => (+v % 1 === 0 ? v : '')))}},
        {orient:'bottom', label:{style:{fontSize:9}, sampling:true}, tick:{visible:false}}]),
    grad: c => ({gradient:'linear', x0:0.5, y0:0, x1:0.5, y1:1,
         stops:[{offset:0, color:c, opacity:0.35},{offset:1, color:c, opacity:0.03}]})
  };
}
function _chRender(VC, specs, opts, store){
  specs.forEach(([id, spec]) => {
    const el = document.getElementById(id); if(!el) return;
    el.innerHTML = '';
    try { const ch = new VC(prefersReducedMotion() ? {...spec, animation:false} : spec, opts(el)); ch.renderSync ? ch.renderSync() : ch.render(); store.push(ch); }
    catch(e){ console.warn('chart', id, e); }
  });
}
function _idTotals(counts){
  const c = counts || {};
  return {users: c.users || 0, memberships: c.group_memberships || 0,
          assignments: (c.app_group_assignments || 0) + (c.app_user_assignments_direct || 0) + (c.app_policy_bindings || 0)};
}
function renderTenantCharts(){
  const VC = window.VChart && (window.VChart.VChart || window.VChart.default);
  const row = document.getElementById('t_chartrow');
  if(!VC || !_tChartData || !row || row.classList.contains('hidden')) return;
  _tCharts.forEach(c => { try{ c.release(); }catch{} }); _tCharts = [];
  const H = _chHelpers();
  /* Both backup types merged onto one timeline, sorted by raw timestamp. */
  const merged = [];
  _tChartData.snaps.forEach((s, i) => {
    const c = _tChartData.changes[i];
    merged.push({ts: s.ts, kind: 'config', n: s.objects || 0,
      mb: Math.round(((s.size || 0) + (s.db_dump_size || 0)) / 1048576 * 100) / 100,
      c: (c && !c.first) ? c : null});
  });
  (_tChartData.idsnaps || []).forEach(r => {
    const t = _idTotals(r.counts);
    merged.push({ts: r.ts, kind: 'users & access', n: t.users + t.memberships + t.assignments,
      mb: Math.round((r.size || 0) / 1048576 * 100) / 100, c: r.changes || null});
  });
  merged.sort((a, b) => a.ts < b.ts ? -1 : 1);
  const chRows = [], objRows = [], szRows = [];
  merged.forEach(m => {
    const x = _tsShort(m.ts);
    objRows.push({ts: x, kind: m.kind, n: m.n});
    szRows.push({ts: x, kind: m.kind, mb: m.mb});
    if(m.c) ['added','removed','changed'].forEach(k => chRows.push({ts: x, type: k, n: m.c[k] || 0}));
  });
  const specs = [
    ['ch_t_changes', {...H.base, type:'bar', data:[{id:'d', values: chRows}], xField:'ts', yField:'n',
      seriesField:'type', stack:true, color:[H.G, H.R, H.A], barMaxWidth:26,
      bar:{style:{cornerRadius:[3, 3, 0, 0]}},
      legends:{visible:false}, axes: H.ax('int')}],
    ['ch_t_objects', {...H.base, type:'line', data:[{id:'d', values: objRows}], xField:'ts', yField:'n',
      seriesField:'kind', invalidType:'link', color:[H.B, H.GD],
      point:{visible:false}, line:{style:{curveType:'monotone'}},
      legends:{visible:false}, axes: H.ax('int')}],
    ['ch_t_size', {...H.base, type:'line', data:[{id:'d', values: szRows}], xField:'ts', yField:'mb',
      seriesField:'kind', invalidType:'link', color:[H.B, H.GD],
      point:{visible:false}, line:{style:{curveType:'monotone'}},
      legends:{visible:false},
      tooltip:{mark:{content:[{key: d => d.kind, value: d => d.mb + ' MB'}]}}, axes: H.ax('mb')}],
  ];
  _chRender(VC, specs, H.opts, _tCharts);
}
/* ---------- Backups page: config-only trend charts ---------- */
let _bCharts = [], _bChartData = null;
async function loadBackupsCharts(id){
  const row = document.getElementById('b_chartrow');
  if(!row) return;
  _bChartData = null; row.classList.add('hidden');
  try{
    const snaps = await api(`/tenants/${id}/snapshots`);
    if(snaps.length < 2 || snapTenantId !== id) return;
    const last = snaps.slice(-30);
    const changes = await Promise.all(last.map(s => api(`/tenants/${id}/snapshots/${s.ts}/changes`).catch(() => null)));
    if(snapTenantId !== id) return;
    _bChartData = {snaps: last, changes};
    row.classList.remove('hidden');
    renderBackupsCharts();
  }catch{}
}
function renderBackupsCharts(){
  const VC = window.VChart && (window.VChart.VChart || window.VChart.default);
  const row = document.getElementById('b_chartrow');
  if(!VC || !_bChartData || !row || row.classList.contains('hidden')) return;
  _bCharts.forEach(c => { try{ c.release(); }catch{} }); _bCharts = [];
  const H = _chHelpers();
  const chRows = [], objRows = [], szRows = [];
  _bChartData.snaps.forEach((s, i) => {
    const x = _tsShort(s.ts);
    objRows.push({ts: x, n: s.objects || 0});
    szRows.push({ts: x, mb: Math.round(((s.size || 0) + (s.db_dump_size || 0)) / 1048576 * 100) / 100});
    const c = _bChartData.changes[i];
    if(c && !c.first) ['added','removed','changed'].forEach(k => chRows.push({ts: x, type: k, n: c[k] || 0}));
  });
  const specs = [
    ['ch_b_changes', {...H.base, type:'bar', data:[{id:'d', values: chRows}], xField:'ts', yField:'n',
      seriesField:'type', stack:true, color:[H.G, H.R, H.A], barMaxWidth:26,
      bar:{style:{cornerRadius:[3, 3, 0, 0]}},
      legends:{visible:false}, axes: H.ax('int')}],
    ['ch_b_objects', {...H.base, type:'area', data:[{id:'d', values: objRows}], xField:'ts', yField:'n',
      color:[H.B], point:{visible:false}, line:{style:{curveType:'monotone'}},
      area:{style:{fill: H.grad(H.B)}}, axes: H.ax('int')}],
    ['ch_b_size', {...H.base, type:'area', data:[{id:'d', values: szRows}], xField:'ts', yField:'mb',
      color:[H.GD], point:{visible:false}, line:{style:{curveType:'monotone'}},
      area:{style:{fill: H.grad(H.GD)}},
      tooltip:{mark:{content:[{key:'size', value: d => d.mb + ' MB'}]}}, axes: H.ax('mb')}],
  ];
  _chRender(VC, specs, H.opts, _bCharts);
}
/* ---------- Users & Access page: U&A-only trend charts ---------- */
let _idCharts = [], _idChartData = null;
function renderIdentityCharts(){
  const VC = window.VChart && (window.VChart.VChart || window.VChart.default);
  const row = document.getElementById('id_chartrow');
  if(!VC || !_idChartData || !row || row.classList.contains('hidden')) return;
  _idCharts.forEach(c => { try{ c.release(); }catch{} }); _idCharts = [];
  const H = _chHelpers();
  const chRows = [], dirRows = [], szRows = [], efRows = [];
  _idChartData.forEach(r => {
    const x = _tsShort(r.ts), t = _idTotals(r.counts);
    dirRows.push({ts: x, kind: 'users', n: t.users});
    dirRows.push({ts: x, kind: 'memberships', n: t.memberships});
    dirRows.push({ts: x, kind: 'assignments', n: t.assignments});
    szRows.push({ts: x, mb: Math.round((r.size || 0) / 1048576 * 100) / 100});
    efRows.push({ts: x, s: Math.round((r.duration_ms || 0) / 100) / 10, calls: r.api_calls || 0});
    const c = r.changes || {};
    ['added','removed','changed'].forEach(k => chRows.push({ts: x, type: k, n: c[k] || 0}));
  });
  const specs = [
    ['ch_id_changes', {...H.base, type:'bar', data:[{id:'d', values: chRows}], xField:'ts', yField:'n',
      seriesField:'type', stack:true, color:[H.G, H.R, H.A], barMaxWidth:26,
      bar:{style:{cornerRadius:[3, 3, 0, 0]}},
      legends:{visible:false}, axes: H.ax('int')}],
    ['ch_id_dir', {...H.base, type:'line', data:[{id:'d', values: dirRows}], xField:'ts', yField:'n',
      seriesField:'kind', color:[H.B, H.G, H.GD],
      point:{visible:false}, line:{style:{curveType:'monotone'}},
      legends:{visible:false}, axes: H.ax('int')}],
    ['ch_id_size', {...H.base, type:'area', data:[{id:'d', values: szRows}], xField:'ts', yField:'mb',
      color:[H.GD], point:{visible:false}, line:{style:{curveType:'monotone'}},
      area:{style:{fill: H.grad(H.GD)}},
      tooltip:{mark:{content:[{key:'size', value: d => d.mb + ' MB'}]}}, axes: H.ax('mb')}],
    ['ch_id_effort', {...H.base, type:'bar', data:[{id:'d', values: efRows}], xField:'ts', yField:'s',
      color:[H.B], barMaxWidth:26, bar:{style:{cornerRadius:[3, 3, 0, 0]}},
      legends:{visible:false},
      tooltip:{mark:{content:[{key:'duration', value: d => d.s + 's'}, {key:'API calls', value: d => String(d.calls)}]}},
      axes: H.ax('s')}],
  ];
  _chRender(VC, specs, H.opts, _idCharts);
}

function exRestoreFromDetail(){
  if(!_ex?.detailContext?.() || document.getElementById('ex_detailpanel').classList.contains('hidden') ||
     document.getElementById('ex_det_restore').classList.contains('hidden')) return;
  if(_ex.cat === 'users'){
    const rb = document.getElementById('ex_det_restore');
    if(rb && rb.dataset.uname) exRestoreUser(rb.dataset.uname);
    return;
  }
  if(_ex.detailOid != null) exRestoreObject(_ex.detailOid);
}

/* ---------- v1.2: Live State users (lazy live directory vs latest Users & Access backup) ---------- */
async function exLoadUsersObjects(){
  if(!_ex || _ex.tenantId!==currentTenantId) return;
  const owner=_ex, ticket=Symbol();
  owner.objectsTicket=ticket;
  const active=()=>owner===_ex && owner.objectsTicket===ticket && owner.tenantId===currentTenantId;
  const q = v('ex_search');
  const tb = document.getElementById('ex_objects');
  tb.innerHTML = skelRows(4);
  try{
    const off = (_ex.page || 0) * _ex.pageSize;
    const d = await api(`/tenants/${_ex.tenantId}/live/users?limit=${_ex.pageSize}&offset=${off}${q ? '&q=' + encodeURIComponent(q) : ''}`);
    if(!active()) return;
    _ex.idLatest = d.latest_identity_snapshot;
    _ex.total = d.total;
    exUpdatePager(d.total, off, d.objects.length);
    const rowBtn = document.querySelector('#ex_cats .mdrow[data-rt="users"]');
    if(rowBtn){
      const c = d.counts || {};
      const chips = (c.added ? `<span class="chip add">+${c.added}</span>` : '') +
                    (c.removed ? `<span class="chip rem">−${c.removed}</span>` : '') +
                    (c.changed ? `<span class="chip chg">~${c.changed}</span>` : '');
      rowBtn.innerHTML = `<span>Users</span><span class="spacer"></span><span class="cnt">${d.count}</span>${chips}`;
    }
    const meta = document.getElementById('ex_cat_meta');
    if(meta){
      const bits = [`${d.count} user${d.count === 1 ? '' : 's'}`];
      const lbl = {changed: 'changed since backup', removed: 'deleted since backup', added: 'not backed up yet'};
      ['changed','removed','added'].forEach(k => { if(d.counts && d.counts[k]) bits.push(`${d.counts[k]} ${lbl[k]}`); });
      if(!d.latest_identity_snapshot) bits.push('no Users & Access backup yet');
      meta.textContent = '· ' + bits.join(' · ');
    }
    if(!d.objects.length){ tb.innerHTML = emptyRow(4, EI.search, 'No matching users.'); return; }
    const canW = me.role === 'admin' || me.role === 'org_admin';
    const inactive = _tenants.find(x => x.id === _ex.tenantId)?.active === false;
    tb.innerHTML = d.objects.map(o=>`<tr class="rowlink" onclick="exViewUser('${esc(o.object_id)}')">
      <td title="${esc(o.object_name||'-')}">${esc(o.object_name||'-')}${o.email && o.email !== o.object_name ? ` <span class="muted" style="font-size:.78rem">${esc(o.email)}</span>` : ''}</td>
      <td class="idcell" title="${esc(o.object_id)}">${esc(o.object_id)}</td>
      <td>${exStatusTag(o.status)}</td>
      <td class="rowact" style="text-align:right">${canW && !inactive && o.status === 'deleted' && d.latest_identity_snapshot ? `<button class="ghost" onclick="event.stopPropagation();exRestoreUser('${esc(o.key)}')" title="Recreate this user from the latest Users &amp; Access backup (additive create-only restore; dry-run preview first)">Restore… ${TIPI}</button>` : ''}</td></tr>`).join('');
  }catch(e){ if(!active()) return; tb.innerHTML = `<tr><td colspan="4" class="muted">${esc(e.message)}</td></tr>`; }
}
async function exViewUser(oid){
  if(!_ex || _ex.tenantId!==currentTenantId) return;
  const owner=_ex, ticket=Symbol();
  exClearDetail();
  const category=owner.cat, snapshot=owner.snap, latest=owner.latest, identity=owner.idLatest;
  owner.detailTicket=ticket;
  const active=()=>owner===_ex && owner.detailTicket===ticket && owner.tenantId===currentTenantId &&
    owner.cat===category && owner.snap===snapshot && owner.latest===latest && owner.idLatest===identity;
  try{
    const d = await api(`/tenants/${_ex.tenantId}/live/users/${encodeURIComponent(oid)}`);
    if(!active()) return;
    owner.detailContext=active;
    _ex.idLatest = d.latest_identity_snapshot;
    document.getElementById('ex_obj_label').textContent = `Users / ${oid}`;
    document.getElementById('ex_col_a').textContent = 'Current (live)';
    document.getElementById('ex_col_b').textContent = 'In latest Users & Access backup';
    document.getElementById('ex_snapjson').textContent = d.object ? JSON.stringify(d.object, null, 2) : '(deleted - no longer in the live directory)';
    document.getElementById('ex_curjson').textContent = d.current ? JSON.stringify(d.current, null, 2) : '(not backed up yet)';
    document.getElementById('ex_diffinfo').innerHTML = d.status === 'modified' && d.changed_fields.length
      ? `Changed fields: <b>${d.changed_fields.map(esc).join(', ')}</b>` : exStatusTag(d.status);
    _ex.detailOid = null;
    const rb = document.getElementById('ex_det_restore');
    if(rb){
      const rcw = me.role === 'admin' || me.role === 'org_admin';
      const rinactive = _tenants.find(x => x.id === _ex.tenantId)?.active === false;
      rb.dataset.uname = d.key || '';
      rb.classList.toggle('hidden', !(rcw && !rinactive && d.status === 'deleted' && _ex.idLatest && d.key));
    }
    document.getElementById('ex_objpanel').classList.add('hidden');
    document.getElementById('ex_detailpanel').classList.remove('hidden');
  }catch(e){ if(!active()) return; toast(e.message, true); }
}
function exRestoreUser(key){
  if(!_ex.idLatest) return toast('No Users & Access backup to restore from yet.', true);
  const t = _tenants.find(x => x.id === _ex.tenantId);
  _idCtx = {tenantId: _ex.tenantId, slug: _ex.slug, provider: t ? t.provider : null};
  openIdentityRestore(_ex.idLatest, key);
  identityPreview();
}
async function overviewRefreshUsers(){
  const btn = document.getElementById('t_ov_refreshu');
  if(!_ex || !btn || btn.disabled || _ex.tenantId!==currentTenantId) return;
  const ctx=_ex, rev=++overviewRevision;
  btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = 'Refreshing…';
  try{
    await api(`/tenants/${_ex.tenantId}/live/users/refresh`, {method:'POST'});
    if(ctx!==_ex || !ownsOverview(ctx.tenantId,rev)) return;
    if(_ex.cat === 'users') await exLoadObjects();
    else await exLoadCats();
    if(ctx!==_ex || !ownsOverview(ctx.tenantId,rev)) return;
    const t = _tenants.find(x => x.id === _ex.tenantId);   // the refresh also updated the U&A drift card
    if(t && currentTenantId === t.id && location.hash.endsWith('/overview')){
      const state = await api(`/tenants/${t.id}/state/summary`).catch(() => null);
      const dash=await api('/dashboard/summary').catch(()=>null);
      if(state && ctx===_ex && ownsOverview(t.id,rev)){ window._ovState=state; renderTenantOverviewView(t,state,dash); }
    }
  }catch(e){ if(ownsOverview(ctx.tenantId,rev)) toast(e.message, true); }
  finally { btn.disabled=false; btn.innerHTML=old; }
}

/* ---------- v1.2 Phase 4: Changes page (timeline compare) ---------- */
let _chg = null;
async function openChanges(t,view=null){
  const ctx = _chg = { tenantId: t.id, slug: t.slug, cat: null, data: null };
  snapTenantId = t.id; window._snapSlug = t.slug;
  const from = document.getElementById('chg_from'), to = document.getElementById('chg_to');
  from.innerHTML = ''; to.innerHTML = '';
  document.getElementById('chg_rows').innerHTML = '';
  document.getElementById('chg_stat').innerHTML = '';
  document.getElementById('chg_cats').innerHTML = '';
  try{
    document.getElementById('chg_pager').classList.add('hidden');
    document.getElementById('chg_pageinfo').textContent='';
    from.replaceChildren(); to.replaceChildren();
    const snapshotList = await api(`/tenants/${t.id}/snapshots`);
    if(ctx!==_chg || snapTenantId!==t.id) return;
    const snaps=snapshotList.filter(s=>s.status!=='failed' && !s.coverage_unknown);
    let status=document.getElementById('comparison-coverage');
    if(!status){
      status=document.createElement('p'); status.id='comparison-coverage'; status.className='task-note';
      document.getElementById('chg_stat').before(status);
    }
    status.textContent=snaps.length!==snapshotList.length?'Failed backups and snapshots with unknown coverage are not available for comparison.':'';
    if(!snaps.length){
      from.replaceChildren(); to.replaceChildren();
      document.getElementById('chg_stat').textContent='No comparable backups. A successful backup with known coverage is required.';
      return;
    }
    if(!snaps.length){ document.getElementById('chg_stat').innerHTML = '<span class="muted">No backups yet - run a backup first, then investigate changes here.</span>'; return; }
    const rev = snaps.slice().reverse();
    const opts = rev.map((s,i)=>`<option value="${s.ts}">${i===0?'Latest backup - ':''}${fmtSnap(s.ts)}</option>`).join('');
    from.innerHTML = opts;
    to.innerHTML = '<option value="current">Current (live from provider)</option>' + opts;
    from.value = rev[0].ts; to.value = 'current';
    if(view?.from && view?.to){
      if(!rev.some(s=>s.ts===view.from) || (view.to!=='current' && !rev.some(s=>s.ts===view.to))){
        document.getElementById('chg_stat').textContent='A previous backup is no longer available. Choose two points to compare.';
        from.selectedIndex=-1; to.selectedIndex=-1;
        return;
      }
      from.value=view.from; to.value=view.to;
    }
    await runChanges(view);
  }catch(e){ if(ctx!==_chg || snapTenantId!==t.id) return; document.getElementById('chg_stat').innerHTML = `<span class="muted">${esc(e.message)}</span>`; }
}
function chgStep(dir){
  const from = document.getElementById('chg_from');
  const i = from.selectedIndex + dir;   // options run newest -> oldest
  if(i < 0 || i >= from.options.length) return;
  from.selectedIndex = i; runChanges();
}
async function runChanges(view=null){
  if(!_chg) return;
  const a = v('chg_from'), b = v('chg_to');
  document.getElementById('chg_pager').classList.add('hidden');
  document.getElementById('chg_pageinfo').textContent='';
  const rows = document.getElementById('chg_rows');
  const ctx = _chg, attempt = ctx.attempt = {};
  const current = () => _chg===ctx && ctx.attempt===attempt && ctx.tenantId===snapTenantId &&
    v('chg_from')===a && v('chg_to')===b;
  Object.assign(ctx,{data:null,from:null,to:null,excluded:[],cat:null,page:0});
  document.getElementById('chg_stat').innerHTML = '';
  document.getElementById('chg_cats').innerHTML = '';
  if(!a || !b){
    document.getElementById('chg_stat').textContent='Choose both comparison points.';
    rows.innerHTML=''; return;
  }
  if(a === b){
    document.getElementById('chg_stat').innerHTML = '<span class="muted">Same point on both sides - pick two different points.</span>';
    rows.innerHTML = ''; document.getElementById('chg_cats').innerHTML = ''; return;
  }
  rows.innerHTML = skelRows(5);
  try{
    const result = await api(`/tenants/${_chg.tenantId}/diff?old=${encodeURIComponent(a)}&new=${encodeURIComponent(b)}&with_coverage=true`);
    if(!current()) return;
    _chg.excluded = result.comparison_excluded;
    _chg.data = result.changes; _chg.from = a; _chg.to = b; _chg.cat = null; _chg.page = 0;
    if(view && view.from===a && view.to===b){
      if(view.cat && Object.hasOwn(result.changes,view.cat)) _chg.cat=view.cat;
      if(Number.isSafeInteger(view.page) && view.page>0) _chg.page=view.page;
    }
    renderChanges();
  }catch(e){ if(!current()) return; ctx.data=null; rows.innerHTML = `<tr><td colspan="5" class="muted">Compare failed: ${esc(e.message)}</td></tr>`; }
}
function renderChanges(){
  if(!_chg?.data || _chg.tenantId!==snapTenantId) return;
  const d = _chg.data || {};
  const cats = Object.keys(d).filter(rt => (d[rt].added.length + d[rt].removed.length + d[rt].changed.length) > 0).sort();
  let add = 0, rem = 0, chg = 0;
  cats.forEach(rt => { add += d[rt].added.length; rem += d[rt].removed.length; chg += d[rt].changed.length; });
  document.getElementById('chg_stat').innerHTML = cats.length
    ? `<span class="add">+${add} added</span><span class="rem">−${rem} removed</span><span class="chg">~${chg} changed</span>`
    : '<span class="muted">No differences in compared resources.</span>';
  if(_chg.excluded?.length) document.getElementById('chg_stat').append(' Not compared: '+_chg.excluded.join(', '));
  const cbox = document.getElementById('chg_cats');
  cbox.innerHTML = cats.length ? `<button class="${!_chg.cat ? 'primary' : ''}" onclick="chgFilter(null)">All</button>` +
    cats.map(rt => {
      const x = d[rt];
      const bits = (x.added.length ? ` <span class="chip add">+${x.added.length}</span>` : '') +
                   (x.removed.length ? ` <span class="chip rem">−${x.removed.length}</span>` : '') +
                   (x.changed.length ? ` <span class="chip chg">~${x.changed.length}</span>` : '');
      return `<button class="${_chg.cat === rt ? 'primary' : ''}" onclick="chgFilter('${esc(rt)}')">${esc(ovLabel(rt))}${bits}</button>`;
    }).join('') : '';
  const canW = me.role === 'admin' || me.role === 'org_admin';
  const inactive = _tenants.find(x => x.id === _chg.tenantId)?.active === false;
  const restoreOk = canW && !inactive && _chg.from !== 'current';
  const out = [];
  const mk = (kind, rt, o, fields, ref) => `<tr data-ref="${ref}">
      <td>${DIFF_TAG[kind]}</td><td>${esc(ovLabel(rt))}</td>
      <td data-name>${esc(objLabel(o))}</td>
      <td class="muted" style="font-size:.78rem">${fields && fields.length ? esc(fields.slice(0,8).join(', ')) + (fields.length > 8 ? ' …' : '') : '-'}</td>
      <td style="white-space:nowrap;text-align:right"><button onclick="chgView('${ref}')" title="See the full object JSON (before and after for changed objects)">View ${TIPI}</button>${restoreOk && kind !== 'added' ? ` <button class="ghost" onclick="chgRestore('${esc(rt)}', '${ref}')" title="Preview restoring this object from the From backup (dry-run first, nothing is written until you apply)">Restore… ${TIPI}</button>` : ''}</td></tr>`;
  Object.keys(d).sort().forEach(rt => {
    if(_chg.cat && rt !== _chg.cat) return;
    const x = d[rt];
    x.added.forEach((o, i) => out.push(mk('added', rt, o, null, `a:${rt}:${i}`)));
    x.removed.forEach((o, i) => out.push(mk('removed', rt, o, null, `r:${rt}:${i}`)));
    x.changed.forEach((c, i) => out.push(mk('changed', rt, c.after || c.before, changedFieldList(c), `c:${rt}:${i}`)));
  });
  const SIZE = 100;
  const page = _chg.page = Math.min(_chg.page || 0, Math.max(0,Math.ceil(out.length/SIZE)-1));
  _chg.rowTotal = out.length;
  const slice = out.slice(page * SIZE, page * SIZE + SIZE);
  document.getElementById('chg_rows').innerHTML = slice.join('') || '<tr><td colspan="5" class="muted">No changes in this category.</td></tr>';
  const pager = document.getElementById('chg_pager');
  if(pager){
    if(out.length <= SIZE && page === 0) pager.classList.add('hidden');
    else{
      pager.classList.remove('hidden');
      document.getElementById('chg_pageinfo').textContent = out.length
        ? `Showing ${page * SIZE + 1}-${Math.min(out.length, (page + 1) * SIZE)} of ${out.length}` : '';
    }
  }
}
function chgPage(dir){
  if(!_chg) return;
  const SIZE = 100, np = (_chg.page || 0) + dir;
  if(np < 0 || np * SIZE >= (_chg.rowTotal || 0)) return;
  _chg.page = np; renderChanges();
}
function chgFilter(rt){ _chg.cat = rt; _chg.page = 0; renderChanges(); }
function chgView(ref){
  const row = Array.from(document.querySelectorAll('#chg_rows tr[data-ref]'))
                   .find(r => r.dataset.ref === ref);
  if(jsonRowOpenOn(row)){ closeJsonRow(); return; }   // second click collapses
  const i1 = ref.indexOf(':'), i2 = ref.lastIndexOf(':');
  const kind = ref.slice(0, i1), rt = ref.slice(i1 + 1, i2), i = +ref.slice(i2 + 1);
  const x = (_chg.data || {})[rt]; if(!x) return;
  const payload = kind === 'a' ? x.added[i] : kind === 'r' ? x.removed[i]
    : {before: x.changed[i].before, after: x.changed[i].after};
  const name = (row && row.querySelector('[data-name]') || {}).textContent || rt;
  const host = jsonRow(row, 5, name, ovLabel(rt));
  if(!host) return;
  host.querySelector('.objjson').textContent = JSON.stringify(payload, null, 2);
  host.scrollIntoView({behavior:prefersReducedMotion() ? 'instant' : 'smooth', block:'nearest'});
}
function chgRestore(rt, ref){
  if(!_chg?.data || _chg.tenantId!==snapTenantId || _chg.from==='current' ||
     _chg.from!==v('chg_from') || _chg.to!==v('chg_to')) return;
  const i1 = ref.indexOf(':'), i2 = ref.lastIndexOf(':');
  const kind = ref.slice(0, i1), i = +ref.slice(i2 + 1);
  const x = (_chg.data || {})[rt]; if(!x) return;
  const o = kind === 'r' ? x.removed[i] : (x.changed[i] ? (x.changed[i].before || x.changed[i].after) : null);
  if(!o) return;
  const oid = String(o.pk ?? o.id ?? o.client_id ?? o.custom_domain_id ?? o.slug ?? o.brand_uuid ?? '');
  if(!oid) return toast('Cannot identify this object for restore.', true);
  _restorePreselect = { rt, oid };
  openRestore(_chg.from);
  restorePreview();
}

/* ---------- v1.2: right-pane paging + global Live State search ---------- */
function exUpdatePager(total, off, shown){
  const p = document.getElementById('ex_pager');
  if(!p || !_ex) return;
  const size = _ex.pageSize || 100;
  if(total <= size && (_ex.page || 0) === 0){ p.classList.add('hidden'); return; }
  p.classList.remove('hidden');
  document.getElementById('ex_pageinfo').textContent = shown
    ? `Showing ${off + 1}-${off + shown} of ${total}` : `0 of ${total}`;
  document.getElementById('ex_prev').disabled = (_ex.page || 0) <= 0;
  document.getElementById('ex_next').disabled = off + shown >= total;
}
function exPage(dir){
  if(!_ex) return;
  const size = _ex.pageSize || 100;
  const np = (_ex.page || 0) + dir;
  if(np < 0 || np * size >= (_ex.total || 0)) return;
  _ex.page = np; exLoadObjects();
}
function exSetPageSize(){
  if(!_ex) return;
  _ex.pageSize = parseInt(v('ex_pagesize')) || 100;
  _ex.page = 0; exLoadObjects();
}
async function liveSearch(){
  if(!_ex) return;
  const q = (v('lv_search') || '').trim();
  const box = document.getElementById('lv_results');
  if(!q){
    box.classList.add('hidden');
    if(document.getElementById('ex_detailpanel').classList.contains('hidden'))
      document.getElementById(_ex.cat ? 'ex_objpanel' : 'ex_empty').classList.remove('hidden');
    return;
  }
  document.getElementById('ex_objpanel').classList.add('hidden');
  document.getElementById('ex_detailpanel').classList.add('hidden');
  document.getElementById('ex_empty').classList.add('hidden');
  box.classList.remove('hidden');
  box.innerHTML = '<div class="empty">Searching…</div>';
  try{
    await siLoad();
    const d = await api(`/tenants/${_ex.tenantId}/live/search?q=${encodeURIComponent(q)}`);
    const groups = {};
    d.results.forEach(r => { (groups[r.category] = groups[r.category] || []).push(r); });
    let html = '';
    Object.keys(groups).sort().forEach(cat => {
      html += `<div class="lvgroup">${esc(ovLabel(cat))} (${groups[cat].length})</div>` +
        groups[cat].map(r => `<div class="lvrow" onclick="lvOpen('${esc(cat)}', '${esc(r.object_id)}')"><span>${APP_ICON_CATS[cat] ? appIconHtml(r.object_name) : ''}${esc(r.object_name || '-')}</span><span class="spacer"></span><span class="idpart">${esc(r.object_id)}</span></div>`).join('');
    });
    if(_ex.identity && !d.users_included)
      html += '<p class="muted" style="font-size:.8rem;margin-top:12px">Users are not searched yet - open the Users category (or Refresh Users from provider) to load the directory, then search again.</p>';
    box.innerHTML = html || '<div class="empty">No matches.</div>';
  }catch(e){ box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function lvOpen(rt, oid){
  document.getElementById('lv_results').classList.add('hidden');
  const lvs = document.getElementById('lv_search'); if(lvs) lvs.value = '';
  exOpenCat(rt);
  if(rt === 'users') exViewUser(oid); else exViewObject(oid);
}

/* ---------- Terraform export (Business/MSP; engine in app/core/tfexport.py) ---------- */
let _tf = null;
async function exTfObject(oid){
  try{
    const src = _ex.mode === 'current' ? 'current' : _ex.snap;
    const d = await api(`/tenants/${_ex.tenantId}/terraform/object?rtype=${encodeURIComponent(_ex.cat)}&obj_id=${encodeURIComponent(oid)}&source=${encodeURIComponent(src)}`);
    if(!d.ok){ toast(`Not exportable: ${d.reason}`, true); return; }
    _tf = d;
    document.getElementById('tf_meta').innerHTML =
      `<b>${esc(d.name)}</b> as <code>${esc(d.tf_type)}.${esc(d.label)}</code>` +
      (src === 'current' ? ' (from live state)' : ` (from backup ${fmtSnap(src)})`);
    document.getElementById('tf_hcl').textContent =
      d.hcl + (d.import_block ? '\n\n' + d.import_block : '');
    const notes = [];
    if(d.variables && d.variables.length)
      notes.push(`Secrets and missing required values are variables (never emitted): ${d.variables.map(esc).join(', ')}`);
    if(d.dropped && d.dropped.length)
      notes.push(`Fields with no argument in the official provider (usually computed/read-only): ${d.dropped.map(esc).join(', ')}`);
    if(d.import_block)
      notes.push('The import block adopts the EXISTING object when you plan against THIS tenant. <span style="color:var(--amber)"><b>Pushing this block to another instance (staging to prod)? Remove the import section above</b></span> so Terraform creates the object there. Details in Docs → Terraform export.');
    notes.push('<span style="color:var(--amber)"><b>Ids inside this block (groups, providers, flows...) belong to THIS tenant and never translate to another instance.</b></span> Pushing elsewhere? Replace them with the target tenant\'s ids, or use the snapshot Terraform export, which rewrites cross-references between exported objects automatically.');
    if(/^\s*#/m.test(d.hcl))
      notes.push('Commented lines are available fields that are currently blank - kept so every argument is visible. Delete the single # to use one (the line is already aligned); Terraform ignores them as-is, so leaving or removing them is equally fine.');
    document.getElementById('tf_notes').innerHTML = notes.map(n => `<div>- ${n}</div>`).join('');
    showDialog('tfmodal');
  }catch(e){ toast(e.message, true); }
}
function closeTf(){ hideDialog('tfmodal'); }
function tfCopy(){
  navigator.clipboard.writeText(document.getElementById('tf_hcl').textContent)
    .then(() => toast('Copied'), () => toast('Copy failed', true));
}
function tfDownload(){
  if(!_tf) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([document.getElementById('tf_hcl').textContent], {type:'text/plain'}));
  a.download = `${_tf.label}.tf`;
  a.click(); URL.revokeObjectURL(a.href);
}

let _tfb = null;
async function openTfBundle(ts){
  _tfb = { ts };
  const box = document.getElementById('tfb_types');
  box.innerHTML = '<div class="empty">Loading…</div>';
  document.getElementById('tfb_status').textContent = '';
  document.getElementById('tfb_go').disabled = false;
  showDialog('tfbundlemodal');
  try{
    const d = await api(`/tenants/${snapTenantId}/snapshots/${ts}/explore`);
    const cats = d.categories.filter(c => c.count && c.resource_type !== 'blueprints');
    if(!cats.length){ box.innerHTML = '<div class="empty">Nothing in this snapshot.</div>'; return; }
    box.innerHTML = cats.map(c =>
      `<label style="display:block;margin:4px 0"><input type="checkbox" class="tfb_t" value="${esc(c.resource_type)}" checked> ${esc(ovLabel(c.resource_type))} <span class="muted">(${c.count})</span></label>`).join('');
  }catch(e){ box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function closeTfBundle(){ hideDialog('tfbundlemodal'); }
async function tfBundleGo(){
  const types = [...document.querySelectorAll('.tfb_t:checked')].map(c => c.value);
  if(!types.length) return toast('Select at least one resource type.', true);
  const st = document.getElementById('tfb_status');
  st.textContent = 'Generating…';
  document.getElementById('tfb_go').disabled = true;
  try{
    const r = await fetch(`/api/v1/tenants/${snapTenantId}/terraform/bundle`,
      {method:'POST', headers:{'Content-Type':'application/json'},
       body: JSON.stringify({types, source: _tfb.ts})});
    if(!r.ok){ const b = await r.json().catch(()=>({})); throw new Error(b.detail || 'HTTP '+r.status); }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = `${window._snapSlug || 'tenant'}-terraform-${_tfb.ts}.zip`;
    a.click(); URL.revokeObjectURL(a.href);
    closeTfBundle();
    toast('Terraform bundle downloaded');
  }catch(e){ st.textContent = e.message; document.getElementById('tfb_go').disabled = false; }
}
