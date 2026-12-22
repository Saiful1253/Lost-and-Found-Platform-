if (!requireAdminAuth()) { /* redirected to login */ } else {
let loading = false;
let refreshQueued = false;
let lastLoadHadErrors = false;

function getPeriod() { return document.getElementById('analyticsPeriod').value || 'week'; }
function endpoints(period) {
  return {
    summary: `/admin/summary?period=${encodeURIComponent(period)}`,
    audit: '/admin/audit-logs?limit=200'
  };
}
function isStale(ep) {
  const key = adminPageCacheKey(ep);
  if (!key) return true;
  const c = readAdminPageCache(key);
  return !c || !!c.stale;
}

function renderFromPayloads(summaryPayload, auditPayload, period) {
  const errs = [];
  if (summaryPayload && summaryPayload.data) {
    const summary = summaryPayload.data;
    const requiredCounts = [
      'pending_claims', 'pending_location_requests', 'pending_chat_permissions',
      'pending_listing_reports', 'pending_message_reports', 'open_disputes',
      'total_claims', 'total_location_requests', 'total_chat_permissions',
      'total_listing_reports', 'total_message_reports', 'total_disputes'
    ];
    if (requiredCounts.some((key) => summary[key] == null)) {
      renderSummaryUnavailable();
      errs.push('Moderation counts are missing from the API response. Restart the backend to load the latest API.');
    } else {
      renderSummary(summary);
    }
    if (Array.isArray(summary.analytics_activity)) renderPeriodAnalytics(summary.analytics_activity, period);
    else { renderPeriodAnalytics(null, period); errs.push('Time-range analytics are missing from the API response. Restart the backend to load the latest API.'); }
  } else {
    renderSummaryUnavailable(); renderPeriodAnalytics(null, period);
  }
  renderAuditPreview(((auditPayload && auditPayload.data) || []).slice(0,6));
  lastLoadHadErrors = errs.length > 0;
  if (errs.length) { setApiStatus('Partial API Error', true); console.warn(errs); }
  else setApiStatus('API Connected');
}

async function loadPageData(opts = {}) {
  const force = !!opts.force;
  if (loading) { refreshQueued = true; return; }
  const period = getPeriod();
  const ep = endpoints(period);
  const warmS = peekAdminPageCache(ep.summary);
  const warmA = peekAdminPageCache(ep.audit);

  // Instant render from cache (no loading UI).
  if (warmS && warmA) {
    renderFromPayloads(warmS, warmA, period);
    // Only fetch when data was actually changed (stale) or explicitly forced.
    if (!force && !isStale(ep.summary) && !isStale(ep.audit)) return;
  } else {
    setApiStatus('Loading...');
  }

  loading = true;
  try {
    const [sRes, aRes] = await Promise.allSettled([apiRequest(ep.summary), apiRequest(ep.audit)]);
    if (sRes.status === 'fulfilled' && aRes.status === 'fulfilled') {
      renderFromPayloads(sRes.value, aRes.value, period);
    } else {
      // keep cached UI; show soft status only if nothing rendered
      if (!(warmS && warmA)) {
        if (sRes.status !== 'fulfilled') { renderSummaryUnavailable(); renderPeriodAnalytics(null, period); }
        if (aRes.status === 'fulfilled') renderAuditPreview(aRes.value.data || []);
        setApiStatus('Partial API Error', true);
      } else {
        setApiStatus('API Connected');
      }
    }
  } finally {
    loading = false;
    if (refreshQueued) { refreshQueued = false; loadPageData({ force: true }); }
  }
}

document.getElementById('analyticsPeriod').addEventListener('change', () => loadPageData({ force: true }));
onAdminDataChanged(() => loadPageData({ force: true }));
function renderSummary(s) {
  const openDisputes = Number(s.open_disputes) || 0;
  const pendingTotal = (s.pending_claims||0)+(s.pending_location_requests||0)+(s.pending_chat_permissions||0)+(s.pending_listing_reports||0)+(s.pending_message_reports||0)+openDisputes;
  document.getElementById('sTotalUsers').textContent = s.total_users ?? 0;
  document.getElementById('sUsersMeta').textContent = `${s.total_finders??0} finders ? ${s.total_owners??0} item owners ? ${s.total_admins??0} admins`;
  document.getElementById('sFound').textContent = s.total_found_items ?? 0;
  document.getElementById('sFoundMeta').textContent = `${s.active_found_items??0} active`;
  document.getElementById('sLost').textContent = s.total_lost_reports ?? 0;
  document.getElementById('sLostMeta').textContent = `${s.active_lost_reports??0} active`;
  document.getElementById('sClaims').textContent = s.total_claims ?? 0;
  document.getElementById('sClaimsMeta').textContent = `${s.pending_claims??0} pending ? ${s.verified_claims??0} verified`;
  document.getElementById('sPending').textContent = pendingTotal;
  document.getElementById('sPendingMeta').textContent = pendingTotal
    ? `${openDisputes} open ${openDisputes === 1 ? 'dispute' : 'disputes'} · ${pendingTotal - openDisputes} other pending`
    : 'All clear · 0 open disputes';
  document.getElementById('sCategories').textContent = s.total_categories ?? 0;
  const snap = [
    ['Claims submitted', s.total_claims || 0],
    ['Location requests', s.total_location_requests || 0],
    ['Chat permissions', s.total_chat_permissions || 0],
    ['Listing reports', s.total_listing_reports || 0],
    ['Message reports', s.total_message_reports || 0],
    ['Disputes raised', s.total_disputes || 0]
  ];
  document.getElementById('moderationSnapshot').innerHTML = snap.map(([label,val])=>`<div class="snapshot-row"><span>${label}</span><strong class="${val?'text-warn':''}">${val}</strong></div>`).join('');
}
function renderSummaryUnavailable() {
  ['sTotalUsers', 'sFound', 'sLost', 'sClaims', 'sPending', 'sCategories'].forEach((id) => {
    document.getElementById(id).textContent = '—';
  });
  ['sUsersMeta', 'sFoundMeta', 'sLostMeta', 'sClaimsMeta', 'sPendingMeta'].forEach((id) => {
    document.getElementById(id).textContent = 'Summary unavailable';
  });
  const labels = ['Claims submitted', 'Location requests', 'Chat permissions', 'Listing reports', 'Message reports', 'Disputes raised'];
  document.getElementById('moderationSnapshot').innerHTML = labels.map((label) =>
    `<div class="snapshot-row"><span>${label}</span><strong>—</strong></div>`
  ).join('');
}
function renderPeriodAnalytics(activity, period) {
  const chart = document.getElementById('weeklyAnalytics');
  const periodLabels = {
    day: { range: 'today', title: 'Hourly activity · today', description: 'Counts grouped by hour.' },
    week: { range: 'the last 7 days', title: 'Daily activity · last 7 days', description: 'Counts grouped by day.' },
    month: { range: 'the last 30 days', title: 'Daily activity · last 30 days', description: 'Counts grouped by day.' },
    year: { range: 'the last 12 months', title: 'Monthly activity · last 12 months', description: 'Counts grouped by month.' }
  };
  const selectedPeriod = periodLabels[period] || periodLabels.week;
  document.getElementById('analyticsLostLabel').textContent = `Lost reports · ${selectedPeriod.range}`;
  document.getElementById('analyticsFoundLabel').textContent = `Found items · ${selectedPeriod.range}`;
  document.getElementById('analyticsLostRange').textContent = 'Submitted in the selected period';
  document.getElementById('analyticsFoundRange').textContent = 'Posted in the selected period';
  document.getElementById('analyticsChartTitle').textContent = selectedPeriod.title;
  document.getElementById('analyticsChartDescription').textContent = selectedPeriod.description;

  if (!Array.isArray(activity) || !activity.length) {
    document.getElementById('weeklyLostCount').textContent = '—';
    document.getElementById('weeklyFoundCount').textContent = '—';
    chart.innerHTML = '<p class="weekly-empty">Analytics are unavailable for this period.</p>';
    return;
  }

  const values = activity.map((bucket) => ({
    label: String(bucket.label || ''),
    lost: Math.max(0, Number(bucket.lost_reports) || 0),
    found: Math.max(0, Number(bucket.found_items) || 0)
  }));
  const totalLost = values.reduce((sum, bucket) => sum + bucket.lost, 0);
  const totalFound = values.reduce((sum, bucket) => sum + bucket.found, 0);
  document.getElementById('weeklyLostCount').textContent = totalLost;
  document.getElementById('weeklyFoundCount').textContent = totalFound;
  const maxCount = Math.max(0, ...values.flatMap((bucket) => [bucket.lost, bucket.found]));
  const scaleMax = Math.max(1, maxCount);
  const midCount = maxCount > 1 ? Math.ceil(maxCount / 2) : '';
  const labelStep = values.length > 12 ? Math.ceil(values.length / 6) : 1;
  const groups = values.map((bucket, index) => {
    const lostHeight = bucket.lost ? Math.max(3, (bucket.lost / scaleMax) * 100) : 0;
    const foundHeight = bucket.found ? Math.max(3, (bucket.found / scaleMax) * 100) : 0;
    const label = index % labelStep === 0 || index === values.length - 1 ? esc(bucket.label) : '';
    return `<div class="weekly-chart-group" aria-label="${esc(bucket.label)}">
      <div class="weekly-bar-pair">
        <span class="weekly-bar weekly-bar-lost" style="height:${lostHeight}%" title="${esc(bucket.label)} · Lost reports: ${bucket.lost}" role="img" aria-label="Lost reports: ${bucket.lost}"></span>
        <span class="weekly-bar weekly-bar-found" style="height:${foundHeight}%" title="${esc(bucket.label)} · Found items: ${bucket.found}" role="img" aria-label="Found items: ${bucket.found}"></span>
      </div>
      <span class="weekly-chart-label">${label}</span>
    </div>`;
  }).join('');
  const totalActivity = totalLost + totalFound;
  chart.innerHTML = `<div class="weekly-y-axis" aria-hidden="true"><span>${maxCount}</span><span>${midCount}</span><span>0</span></div>
    <div class="weekly-chart-content">
      <div class="weekly-chart-plot" style="grid-template-columns:repeat(${values.length}, minmax(0, 1fr));min-width:${Math.max(450, values.length * 34)}px">${groups}</div>
      ${totalActivity ? '' : `<p class="weekly-empty">No lost reports or found items for ${selectedPeriod.range}.</p>`}
    </div>`;
}
function renderAuditPreview(logs) {
  const el = document.getElementById('recentAuditBody');
  el.innerHTML = logs.length ? logs.map(l=>`<tr>
    <td>${fmtDate(l.created_at)}</td><td>${esc(l.admin_name||l.admin_email||'-')}</td>
    <td>${esc(l.action)}</td><td>${esc(l.entity_type)} ${l.entity_id?('#'+l.entity_id):''}</td>
  </tr>`).join('') : '<tr><td colspan="4">No audit logs yet.</td></tr>';
}
loadPageData();
}
