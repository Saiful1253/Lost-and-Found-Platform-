if (!requireAdminAuth()) { /* redirected to login */ } else {
let cats = [];
async function loadPageData(){ setApiStatus('Loading...'); try { const res = await apiRequest('/categories'); cats = res.data||[]; renderCategories(); setApiStatus('API Connected'); } catch(e){ setApiStatus('API Error', true); showToast(e.message,true); } }
function renderCategories(){
  const body = document.getElementById('categoriesTableBody');
  if (!cats.length){ body.innerHTML = '<tr><td colspan="4">No categories.</td></tr>'; return; }
  body.innerHTML = cats.map(cat => `<tr><td>#${cat.id}</td><td><strong>${esc(cat.name)}</strong></td><td class="cat-slug">${esc(cat.slug)}</td><td>${esc(cat.description||'-')}</td></tr>`).join('');
}
document.getElementById('categoryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiRequest('/categories', { method:'POST', body: JSON.stringify({ name: document.getElementById('catName').value, slug: document.getElementById('catSlug').value, description: document.getElementById('catDesc').value }) });
    e.target.reset();
    showToast('Category added successfully');
    await loadPageData();
  } catch(err){ showToast(err.message, true); }
});
loadPageData();
}
