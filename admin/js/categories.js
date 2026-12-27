if (!requireAdminAuth()) {
  /* redirected to login */
} else {
  const pageSize = 8;
  const categoriesBody = document.getElementById('categoriesTableBody');
  const searchInput = document.getElementById('categorySearch');
  const paginationLabel = document.getElementById('categoryPaginationLabel');
  const pageNumber = document.getElementById('categoryPageNumber');
  const previousButton = document.getElementById('categoryPrev');
  const nextButton = document.getElementById('categoryNext');
  const dialog = document.getElementById('categoryDialog');
  const dialogContent = document.getElementById('categoryDialogContent');
  let categories = [];
  let currentPage = 1;

  function filteredCategories() {
    const term = searchInput.value.trim().toLowerCase();
    if (!term) return categories;
    return categories.filter((category) =>
      [category.name, category.description]
        .some((value) => String(value || '').toLowerCase().includes(term))
    );
  }

  function renderCategoryIcon(category) {
    const iconUrl = String(category.icon_url || '').trim();
    if (/^https?:\/\//i.test(iconUrl)) {
      return `<img class="category-icon-image" src="${esc(iconUrl)}" alt="" loading="lazy" />`;
    }
    if (iconUrl.startsWith('/uploads/')) {
      return `<img class="category-icon-image" src="http://localhost:5000${esc(iconUrl)}" alt="" loading="lazy" />`;
    }
    return `<span class="category-icon" aria-hidden="true">${esc(String(category.name || '?').trim().charAt(0).toUpperCase())}</span>`;
  }

  function renderCategories() {
    const filtered = filteredCategories();
    const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
    currentPage = Math.min(currentPage, pageCount);
    const startIndex = (currentPage - 1) * pageSize;
    const pageRows = filtered.slice(startIndex, startIndex + pageSize);

    if (!pageRows.length) {
      categoriesBody.innerHTML = `<tr><td colspan="7" class="category-message">${categories.length ? 'No categories match your search.' : 'No categories found.'}</td></tr>`;
    } else {
      categoriesBody.innerHTML = pageRows.map((category, idx) => {
        const status = category.is_active
          ? '<span class="category-status">Active</span>'
          : '<span class="category-status inactive">Inactive</span>';
        return `<tr>
          <td>#${startIndex + idx + 1}</td>
          <td>${renderCategoryIcon(category)}</td>
          <td><span class="category-name">${esc(category.name)}</span></td>
          <td>${esc(category.description || '-')}</td>
          <td>${status}</td>
          <td>${esc(fmtDateOnly(category.created_at))}</td>
          <td><span class="category-actions">
            <button type="button" class="category-action" data-category-action="edit" data-id="${esc(category.id)}" aria-label="Edit ${esc(category.name)}" title="Edit">✎</button>
            <button type="button" class="category-action delete" data-category-action="delete" data-id="${esc(category.id)}" aria-label="Delete ${esc(category.name)}" title="Delete">⌫</button>
          </span></td>
        </tr>`;
      }).join('');
    }

    const from = filtered.length ? startIndex + 1 : 0;
    const to = Math.min(startIndex + pageSize, filtered.length);
    paginationLabel.textContent = `Showing ${from} to ${to} of ${filtered.length} categories`;
    pageNumber.textContent = String(currentPage);
    previousButton.disabled = currentPage <= 1;
    nextButton.disabled = currentPage >= pageCount;
  }

  async function loadPageData() {
    const endpoint = '/admin/categories';
    if (!peekAdminPageCache(endpoint)) setApiStatus('Loading...');
    try {
      const response = await apiRequest(endpoint);
      categories = response.data || [];
      renderCategories();
      setApiStatus('API Connected');
    } catch (error) {
      if (!categories.length) categoriesBody.innerHTML = `<tr><td colspan="7" class="category-message">Could not load categories: ${esc(error.message)}</td></tr>`;
      setApiStatus('API Error', true);
      showToast(error.message, true);
    }
  }

  function categoryById(id) {
    return categories.find((category) => String(category.id) === String(id));
  }

  function openEditDialog(category) {
    dialog.dataset.categoryId = category.id;
    dialogContent.innerHTML = `
      <div class="category-dialog-header"><h3 id="categoryDialogTitle">Edit Category</h3><button type="button" class="category-dialog-close" data-dialog-close aria-label="Close">×</button></div>
      <form id="categoryEditForm" class="category-edit-form">
        <div class="form-group"><label for="editCategoryName">Name</label><input id="editCategoryName" name="name" maxlength="100" value="${esc(category.name)}" required /></div>
        <div class="form-group"><label for="editCategoryDescription">Description</label><textarea id="editCategoryDescription" name="description" maxlength="1000">${esc(category.description || '')}</textarea></div>
        <div class="form-group"><label for="editCategoryStatus">Status</label><select id="editCategoryStatus" name="is_active"><option value="true" ${category.is_active ? 'selected' : ''}>Active</option><option value="false" ${category.is_active ? '' : 'selected'}>Inactive</option></select></div>
        <div class="category-dialog-actions"><button type="button" class="btn btn-outline" data-dialog-close>Cancel</button><button type="submit" class="btn btn-primary">Save Changes</button></div>
      </form>`;
    dialog.showModal();
  }

  function exportCategories() {
    const columns = ['ID', 'Name', 'Description', 'Status', 'Created At'];
    const rows = filteredCategories().map((category) => [
      category.id,
      category.name,
      category.description || '',
      category.is_active ? 'Active' : 'Inactive',
      category.created_at || ''
    ]);
    const csv = [columns, ...rows].map((row) =>
      row.map((value) => {
        const text = String(value == null ? '' : value);
        const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      }).join(',')
    ).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lostlink-categories.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  document.getElementById('categoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      await apiRequest('/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('catName').value.trim(),
          description: document.getElementById('catDesc').value.trim()
        })
      });
      form.reset();
      currentPage = 1;
      showToast('Category added successfully');
      await loadPageData();
    } catch (error) {
      showToast(error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  categoriesBody.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-category-action]');
    if (!button) return;
    const category = categoryById(button.dataset.id);
    if (!category) return;

    if (button.dataset.categoryAction === 'edit') {
      openEditDialog(category);
      return;
    }
    if (button.dataset.categoryAction === 'delete') {
      const confirmed = window.confirm(`Delete "${category.name}"? Existing items will no longer have this category assigned.`);
      if (!confirmed) return;
      button.disabled = true;
      try {
        await apiRequest(`/categories/${encodeURIComponent(category.id)}`, { method: 'DELETE' });
        showToast('Category deleted successfully');
        await loadPageData();
      } catch (error) {
        showToast(error.message, true);
      } finally {
        button.disabled = false;
      }
    }
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-dialog-close]')) dialog.close();
  });

  dialog.addEventListener('submit', async (event) => {
    if (event.target.id !== 'categoryEditForm') return;
    event.preventDefault();
    const form = event.target;
    const submitButton = form.querySelector('button[type="submit"]');
    const categoryId = dialog.dataset.categoryId;
    submitButton.disabled = true;
    try {
      await apiRequest(`/categories/${encodeURIComponent(categoryId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.elements.name.value.trim(),
          description: form.elements.description.value.trim(),
          is_active: form.elements.is_active.value === 'true'
        })
      });
      dialog.close();
      showToast('Category updated successfully');
      await loadPageData();
    } catch (error) {
      showToast(error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  dialog.addEventListener('close', () => { delete dialog.dataset.categoryId; });
  searchInput.addEventListener('input', () => {
    currentPage = 1;
    renderCategories();
  });
  previousButton.addEventListener('click', () => {
    if (currentPage > 1) { currentPage -= 1; renderCategories(); }
  });
  nextButton.addEventListener('click', () => {
    const pageCount = Math.max(1, Math.ceil(filteredCategories().length / pageSize));
    if (currentPage < pageCount) { currentPage += 1; renderCategories(); }
  });
  document.getElementById('exportCategories').addEventListener('click', exportCategories);
  onAdminDataChanged(loadPageData);
  loadPageData();
}
