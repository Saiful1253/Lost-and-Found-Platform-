if (!requireAdminAuth()) { /* redirected to login */ } else {
let rowsData = [];
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/admin/lost-reports?limit=300'); rowsData = res.data||[]; renderLostReports(); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
function renderLostReports(){
  const q = (document.getElementById('lostSearch').value||'').toLowerCase().trim();
  const rows = rowsData.filter(i => !q || `${i.title} ${i.description||''} ${i.owner_name||''} ${i.owner_email||''}`.toLowerCase().includes(q));
  const body = document.getElementById('lostTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="8">No lost reports.</td></tr>'; return; }
  body.innerHTML = rows.map(i => `<tr>
    <td>#${i.id}</td>
    <td class="item-desc"><div class="cell-main">${esc(i.title)}</div><div class="muted small">${detailText(i.description)}</div></td>
    <td>${esc(i.category_name||'-')}</td>
    <td>${userCell(i.owner_name,i.owner_email)}</td>
    <td class="muted small">${esc(i.owner_phone||'-')}</td>
    <td>${fmtDateOnly(i.date_lost)}</td>
    <td class="muted small">${esc(i.location_text||'-')}</td>
    <td>${pill(i.status)}</td>
  </tr>`).join('');
}
loadPageData();
}
