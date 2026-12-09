if (!requireAdminAuth()) { /* redirected to login */ } else {
let rowsData = [];
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/admin/found-items?limit=300'); rowsData = res.data||[]; renderFoundItems(); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
function renderFoundItems(){
  const q = (document.getElementById('foundSearch').value||'').toLowerCase().trim();
  const rows = rowsData.filter(i => !q || `${i.title} ${i.description||''} ${i.finder_name||''} ${i.finder_email||''}`.toLowerCase().includes(q));
  const body = document.getElementById('foundTableBody');
  if (!rows.length){ body.innerHTML = '<tr><td colspan="9">No found items.</td></tr>'; return; }
  body.innerHTML = rows.map(i => `<tr>
    <td>#${i.id}</td>
    <td class="item-desc"><div class="cell-main">${esc(i.title)}</div><div class="muted small">${detailText(i.description)}</div></td>
    <td>${esc(i.category_name||'-')}</td>
    <td>${userCell(i.finder_name,i.finder_email)}</td>
    <td class="muted small">${esc(i.finder_phone||'-')}</td>
    <td>${fmtDateOnly(i.date_found)}</td>
    <td class="muted small">${esc(i.location_text||'-')}${i.is_location_public ? '' : ' <span class="pill">hidden</span>'}</td>
    <td>${i.claims_count}</td><td>${pill(i.status)}</td>
  </tr>`).join('');
}
loadPageData();
}
