const phaseState = {
  businesses: [],
  opportunities: [],
  selectedOpportunity: null,
};

if (!document.querySelector('script[src="theme.js"]')) {
  const themeScript = document.createElement('script');
  themeScript.src = 'theme.js';
  document.head.appendChild(themeScript);
}

document.addEventListener('DOMContentLoaded', () => {
  setupPhaseGroups();
  setupDashboard();
  setupBusinessDirectory();
  setupProfile();
  setupOpportunities();
  setupAdmin();
  setupOnboarding();
  setupProductListing();
  setupRfqCreation();
});

function setupPhaseGroups() {
  document.querySelectorAll('[data-phase-group]').forEach((group) => {
    group.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-phase-filter]');
      if (!button) return;
      group.querySelectorAll('button').forEach((item) => item.classList.remove('active'));
      button.classList.add('active');
    });
  });
}

async function getJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function setText(selector, value) {
  const element = document.querySelector(selector);
  if (element) element.textContent = value;
}

function formatFileSize(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function renderDocumentItems(docs, docTypeLabels) {
  if (!Array.isArray(docs) || !docs.length) {
    return '<div class="phase-empty">No documents uploaded yet.</div>';
  }
  return docs.map((doc) => {
    const typeLabel = docTypeLabels[doc.docType] || String(doc.docType || 'document').replaceAll('_', ' ');
    const uploadedDate = doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : '—';
    return `
      <div class="phase-doc-row">
        <div>
          <strong>${escapePhaseHtml(doc.fileName)}</strong>
          <small>${escapePhaseHtml(typeLabel)} · ${formatFileSize(doc.sizeBytes)} · Uploaded by ${escapePhaseHtml(doc.uploadedBy || 'Member')} on ${escapePhaseHtml(uploadedDate)}</small>
        </div>
        <div class="phase-doc-actions">
          <a class="phase-button phase-button-secondary" href="${escapePhaseHtml(doc.downloadUrl)}" download>Download</a>
          <button type="button" class="phase-button phase-button-muted" data-doc-delete="${escapePhaseHtml(doc.id)}">Remove</button>
        </div>
      </div>
    `;
  }).join('');
}

const DOC_TYPE_LABELS = {
  cac_certificate: 'Company registration (CAC)',
  export_licence: 'Export licence / NEPC',
  references: 'Business references',
  warehouse_photo: 'Warehouse / site photo',
  contract: 'Signed contract',
  phytosanitary: 'Phytosanitary certificate',
  certificate_of_analysis: 'Certificate of analysis (CoA)',
  inspection_report: 'Inspection report',
  bill_of_lading: 'Bill of lading (B/L)',
  payment_confirmation: 'Payment confirmation',
  other: 'Other document',
};

function bindDocUploadAndDelete(container, ownerType, ownerId, uploadedBy, onChanged) {
  container.dataset.docOwnerType = ownerType;
  container.dataset.docOwnerId = ownerId;
  container.dataset.docUploadedBy = uploadedBy;
  container._docOnChanged = onChanged;
  const form = container.querySelector('[data-doc-upload-form]');
  const list = container.querySelector('[data-doc-list]');
  if (form && !form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const fileInput = form.querySelector('input[type="file"]');
      const docTypeSelect = form.querySelector('select[name="docType"]');
      const file = fileInput?.files?.[0];
      if (!file) { setText('[data-phase-error]', 'Choose a file to upload.'); return; }
      if (file.size > 5 * 1024 * 1024) { setText('[data-phase-error]', 'Maximum file size is 5 MB.'); return; }
      const submit = form.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      setText('[data-phase-error]', '');
      try {
        const contentBase64 = await readFileAsBase64(file);
        await getJson('/api/documents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerType: container.dataset.docOwnerType || ownerType,
            ownerId: container.dataset.docOwnerId || ownerId,
            docType: docTypeSelect?.value || 'other',
            fileName: file.name,
            mimeType: file.type,
            uploadedBy: container.dataset.docUploadedBy || uploadedBy,
            contentBase64,
          }),
        });
        form.reset();
        setText('[data-phase-success]', `${file.name} uploaded.`);
        if (typeof container._docOnChanged === 'function') await container._docOnChanged();
      } catch (error) {
        setText('[data-phase-error]', error.message);
      } finally {
        if (submit) submit.disabled = false;
      }
    });
  }
  if (list && !list.dataset.bound) {
    list.dataset.bound = 'true';
    list.addEventListener('click', async (event) => {
      const btn = event.target.closest('[data-doc-delete]');
      if (!btn) return;
      btn.disabled = true;
      try {
        await getJson(`/api/documents/${encodeURIComponent(btn.dataset.docDelete)}`, { method: 'DELETE' });
        if (typeof container._docOnChanged === 'function') await container._docOnChanged();
      } catch (error) {
        setText('[data-phase-error]', error.message);
        btn.disabled = false;
      }
    });
  }
}

async function setupDashboard() {
  const dashboard = document.querySelector('[data-phase-dashboard]');
  if (!dashboard) return;

  const params = new URLSearchParams(window.location.search);
  let activeTab = ['buyer', 'supplier', 'platform'].includes(params.get('view'))
    ? params.get('view')
    : (['buyer', 'supplier'].includes(params.get('role')) ? params.get('role') : 'buyer');
  let activeBusinessId = params.get('business') || '';

  if (!activeBusinessId && !params.get('role')) {
    try {
      const me = await getJson('/api/account/me');
      if (me?.user?.companyId) activeBusinessId = me.user.companyId;
      if (me?.user?.role && ['buyer', 'supplier'].includes(me.user.role)) activeTab = me.user.role;
    } catch {}
  }

  const tabs = dashboard.querySelectorAll('[data-dashboard-tab]');
  const pickerWrap = dashboard.querySelector('[data-dashboard-picker-wrap]');
  const companyLabel = dashboard.querySelector('[data-dashboard-company-label]');
  const companySelect = dashboard.querySelector('[data-dashboard-company-select]');
  const workspaceView = dashboard.querySelector('[data-workspace-view]');
  const scorecardView = dashboard.querySelector('[data-scorecard-view]');
  const profileCta = dashboard.querySelector('[data-dashboard-profile-cta]');
  const primaryCta = dashboard.querySelector('[data-dashboard-primary-cta]');

  const rfqStatusLabels = {
    under_review: 'Under review',
    awaiting_match: 'Matching exporters',
    live: 'Accepting quotes',
    quotes_in: 'Quotes received',
    accepted: 'Trade opened',
    closed: 'Closed',
    archived: 'Archived',
  };

  const renderWorkspace = (data) => {
    const allBusinesses = Array.isArray(data.businesses) ? data.businesses : [];
    const ws = data.workspace;
    if (ws?.company && !params.get('view') && ['buyer', 'supplier'].includes(ws.role) && activeTab !== 'platform') {
      activeTab = ws.role;
      activeBusinessId = ws.company.id;
    }

    tabs.forEach((tab) => {
      const isActive = tab.dataset.dashboardTab === activeTab;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    const isPlatform = activeTab === 'platform';
    if (workspaceView) workspaceView.hidden = isPlatform;
    if (scorecardView) scorecardView.hidden = !isPlatform;
    if (pickerWrap) pickerWrap.hidden = isPlatform;

    if (companyLabel) {
      companyLabel.textContent = activeTab === 'supplier' ? 'Active exporter company' : 'Active buyer company';
    }

    if (companySelect) {
      const roleFilter = activeTab === 'supplier' ? 'supplier' : 'buyer';
      const filtered = allBusinesses.filter((b) => b.role === roleFilter);
      companySelect.innerHTML = filtered.map((b) => (
        `<option value="${escapePhaseHtml(b.id)}">${escapePhaseHtml(b.name)} · ${escapePhaseHtml(b.country)} (${escapePhaseHtml(b.verificationStatus)})</option>`
      )).join('') || '<option value="">No companies registered</option>';
      if (ws?.company?.id && filtered.some((b) => b.id === ws.company.id)) {
        companySelect.value = ws.company.id;
      }
    }

    if (!isPlatform && ws?.company) {
      const comp = ws.company;
      const isBuyer = ws.role === 'buyer';
      const profileHref = `profile.html?business=${encodeURIComponent(comp.id)}`;
      if (profileCta) {
        profileCta.href = profileHref;
        profileCta.textContent = `${isBuyer ? 'Buyer' : 'Exporter'} profile →`;
      }
      if (primaryCta) {
        primaryCta.href = isBuyer ? 'rfqs.html#request' : `${profileHref}#publish`;
        primaryCta.textContent = isBuyer ? 'Post buyer request →' : 'Publish supply lot →';
      }

      setText('[data-ws-kicker]', isBuyer ? 'Buyer / importer workspace' : 'Exporter / supplier workspace');
      setText('[data-ws-company-name]', comp.name);
      const cats = (comp.categories || []).join(', ') || 'General commodities';
      const mkts = (comp.markets || []).join(', ') || 'Cross-border corridors';
      setText('[data-ws-company-meta]', `${comp.country} · ${cats} · Corridors: ${mkts}`);

      const wsStatusEl = dashboard.querySelector('[data-ws-status]');
      if (wsStatusEl) {
        wsStatusEl.textContent = comp.verificationStatus || 'pending';
        wsStatusEl.className = `phase-status phase-status-${comp.verificationStatus || 'pending'}`;
      }
      dashboard.querySelectorAll('[data-ws-profile-link], [data-ws-profile-aside-link]').forEach((el) => {
        el.href = profileHref;
      });

      const kpiBox = dashboard.querySelector('[data-workspace-kpis]');
      if (kpiBox) {
        const kpis = ws.kpis || {};
        const cards = isBuyer
          ? [
              ['Open buyer requests', kpis.openRequests ?? 0, 'Active tenders'],
              ['Quotes received', kpis.quotesReceived ?? 0, 'From matched exporters'],
              ['Active imports / trades', kpis.activeTrades ?? 0, 'Contract to settlement'],
              ['Volume requested', `${Number(kpis.tonnesCommitted || 0).toLocaleString()} MT`, 'Total tender volume'],
            ]
          : [
              ['Matched tenders', kpis.matchedRequests ?? 0, 'Assigned by trade ops'],
              ['Quotes submitted', kpis.quotesSubmitted ?? 0, 'Active commercial offers'],
              ['Active export orders', kpis.activeOrders ?? 0, `${Number(kpis.tonnesAllocated || 0).toLocaleString()} MT committed`],
              ['Verified supply lots', kpis.listedLots ?? 0, 'Published catalog SKUs'],
            ];
        kpiBox.innerHTML = cards.map(([label, val, sub]) => (
          `<article><span>${escapePhaseHtml(label)}</span><strong>${escapePhaseHtml(val)}</strong><small>${escapePhaseHtml(sub)}</small></article>`
        )).join('');
      }

      setText('[data-ws-rfqs-kicker]', isBuyer ? 'Demand pipeline' : 'Matched tender inbox');
      setText('[data-ws-rfqs-title]', isBuyer ? 'Purchase requests & incoming quotes' : 'Matched buyer requests awaiting quote');
      const rfqLink = dashboard.querySelector('[data-ws-rfqs-link]');
      if (rfqLink) {
        rfqLink.href = isBuyer ? 'rfqs.html' : 'rfqs.html';
        rfqLink.textContent = isBuyer ? 'Manage requests & quotes →' : 'Submit exporter quote →';
      }

      const rfqBox = dashboard.querySelector('[data-workspace-rfqs]');
      if (rfqBox) {
        const list = Array.isArray(ws.rfqs) ? ws.rfqs : [];
        if (list.length) {
          rfqBox.innerHTML = list.map((rfq) => {
            const label = rfqStatusLabels[rfq.status] || rfq.status;
            const statusClass = ['quotes_in', 'accepted'].includes(rfq.status) ? 'qualified' : rfq.status === 'live' ? 'matched' : 'pending';
            const rightText = isBuyer
              ? `${rfq.quoteCount || 0} quote${rfq.quoteCount === 1 ? '' : 's'}`
              : (rfq.myQuote ? `Quoted ${rfq.myQuote.currency} ${Number(rfq.myQuote.price || 0).toLocaleString()}` : `${rfq.currency || 'USD'} ${Number(rfq.targetPrice || 0).toLocaleString()} / MT`);
            return `<a class="phase-table-row" href="rfqs.html">
              <span><strong>${escapePhaseHtml(rfq.title)}</strong><small>${escapePhaseHtml(rfq.locationLabel || '')} · ${Number(rfq.qty || 0).toLocaleString()} MT · ${escapePhaseHtml(rfq.incoterm || 'FOB')}</small></span>
              <span class="phase-status phase-status-${statusClass}">${escapePhaseHtml(label)}</span>
              <b>${escapePhaseHtml(rightText)}</b>
            </a>`;
          }).join('');
        } else {
          rfqBox.innerHTML = isBuyer
            ? '<div class="phase-empty">No purchase requests recorded for this buyer yet. <a href="rfqs.html#request">Post a buyer request →</a></div>'
            : '<div class="phase-empty">No buyer requests currently matched to this exporter. <a href="rfqs.html">Browse open tenders →</a></div>';
        }
      }

      const summaryBox = dashboard.querySelector('[data-workspace-profile-summary]');
      if (summaryBox) {
        const prog = ws.verificationProgress || { passed: 0, total: 5 };
        const items = isBuyer
          ? [
              ['Verification progress', `${prog.passed} of ${prog.total} trust checks passed`],
              ['Importer licence', comp.exportRegistration || 'Pending upload'],
              ['Receiving hub / port', comp.warehouseLocation || 'Not specified'],
              ['Monthly sourcing demand', comp.monthlyCapacity ? `${comp.monthlyCapacity} MT` : 'Not specified'],
              ['Contact', [comp.phone, comp.email].filter(Boolean).join(' · ') || 'Add contact in profile'],
            ]
          : [
              ['Verification progress', `${prog.passed} of ${prog.total} trust checks passed`],
              ['Export licence / NEPC', comp.exportRegistration || 'Pending upload'],
              ['Warehouse facility', comp.warehouseLocation || 'Not specified'],
              ['Monthly export capacity', comp.monthlyCapacity ? `${comp.monthlyCapacity} MT` : 'Not specified'],
              ['Contact', [comp.phone, comp.email].filter(Boolean).join(' · ') || 'Add contact in profile'],
            ];
        summaryBox.innerHTML = `<dl class="workspace-facts">${items.map(([k, v]) => `<div><dt>${escapePhaseHtml(k)}</dt><dd>${escapePhaseHtml(v)}</dd></div>`).join('')}</dl>
          <a class="phase-button phase-button-secondary workspace-full-btn" href="${profileHref}">Update profile &amp; documents →</a>`;
      }

      const tradeBox = dashboard.querySelector('[data-workspace-trades]');
      if (tradeBox) {
        const trades = Array.isArray(ws.trades) ? ws.trades : [];
        if (trades.length) {
          tradeBox.innerHTML = trades.map((opp) => {
            const st = normalizeTradeStatus(opp.status);
            const label = { quote_accepted: 'Quote accepted', contracting: 'Contract & terms', inspection: 'Inspection', cargo_ready: 'Cargo ready', in_transit: 'In transit', arrived: 'At destination', delivered: 'Delivered', settled: 'Settled', matching: 'Matching', cancelled: 'Cancelled' }[st] || st;
            return `<a class="phase-table-row" href="opportunities.html?opportunity=${encodeURIComponent(opp.id)}">
              <span><strong>${escapePhaseHtml(opp.title)}</strong><small>${escapePhaseHtml(opp.nextAction || '')} · Step ${Number(opp.doneSteps || 0)} of ${Number(opp.totalSteps || 8)}</small></span>
              <span class="phase-status phase-status-${escapePhaseHtml(st)}">${escapePhaseHtml(label)}</span>
              <b>${escapePhaseHtml(opp.value || '—')}</b>
            </a>`;
          }).join('');
        } else {
          tradeBox.innerHTML = '<div class="phase-empty">No active trades for this company yet. <a href="opportunities.html">Explore trade tracker →</a></div>';
        }
      }

      setText('[data-ws-right-kicker]', isBuyer ? 'Recommended counterparties' : 'Supply catalog');
      setText('[data-ws-right-title]', isBuyer ? 'Verified exporters for your corridors' : 'Published supply listings');
      const rightLink = dashboard.querySelector('[data-ws-right-link]');
      if (rightLink) {
        rightLink.href = isBuyer ? 'companies.html' : `${profileHref}#publish`;
        rightLink.textContent = isBuyer ? 'All verified companies →' : 'Add listing →';
      }
      const rightList = dashboard.querySelector('[data-workspace-right-list]');
      if (rightList) {
        if (isBuyer) {
          const exporters = Array.isArray(ws.recommendedExporters) ? ws.recommendedExporters : [];
          rightList.innerHTML = exporters.map((exp) => (
            `<a class="phase-table-row workspace-compact-row" href="profile.html?business=${encodeURIComponent(exp.id)}">
              <span><strong>${escapePhaseHtml(exp.name)}</strong><small>${escapePhaseHtml(exp.country)} · ${escapePhaseHtml((exp.categories || []).join(', '))}</small></span>
              <span class="phase-status phase-status-${escapePhaseHtml(exp.verificationStatus)}">${escapePhaseHtml(exp.verificationStatus)}</span>
              <b>Profile →</b>
            </a>`
          )).join('') || '<div class="phase-empty">No verified exporters available yet.</div>';
        } else {
          const prods = Array.isArray(ws.products) ? ws.products : [];
          rightList.innerHTML = prods.map(renderProductRow).join('') || `<div class="phase-empty">No supply lots published yet. <a href="${profileHref}#publish">Publish your first listing →</a></div>`;
        }
      }
    }

    // Platform Scorecard metrics (preserved for Platform Scorecard tab)
    Object.entries(data.stats || {}).forEach(([key, value]) => setText(`[data-stat="${key}"]`, value));
    if (data.revenueSplit) {
      Object.entries(data.revenueSplit).forEach(([key, value]) => {
        setText(`[data-rev="${key}"]`, `$${Number(value || 0).toLocaleString()}`);
      });
    }
    const opportunityList = document.querySelector('[data-dashboard-opportunities]');
    if (opportunityList) opportunityList.innerHTML = (data.opportunities || []).map(renderOpportunityRow).join('');
    const productList = document.querySelector('[data-dashboard-products]');
    if (productList) productList.innerHTML = (data.latestProducts || []).map(renderProductRow).join('');
  };

  const loadDashboardState = async (roleOverride = '', bizOverride = '') => {
    setText('[data-phase-error]', '');
    const qs = new URLSearchParams();
    if (roleOverride && roleOverride !== 'platform') qs.set('role', roleOverride);
    if (bizOverride) qs.set('businessId', bizOverride);
    try {
      const data = await getJson(`/api/dashboard${qs.toString() ? `?${qs.toString()}` : ''}`);
      renderWorkspace(data);
    } catch (error) {
      setText('[data-phase-error]', error.message);
    }
  };

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      activeTab = tab.dataset.dashboardTab || 'buyer';
      const url = new URL(window.location.href);
      url.searchParams.set('view', activeTab);
      if (activeTab === 'platform') {
        url.searchParams.delete('role');
        url.searchParams.delete('business');
      } else {
        url.searchParams.set('role', activeTab);
      }
      window.history.replaceState({}, '', url.toString());
      if (activeTab === 'platform') {
        loadDashboardState('', activeBusinessId);
      } else {
        loadDashboardState(activeTab, '');
      }
    });
  });

  companySelect?.addEventListener('change', () => {
    activeBusinessId = companySelect.value;
    const url = new URL(window.location.href);
    if (activeBusinessId) url.searchParams.set('business', activeBusinessId);
    url.searchParams.set('role', activeTab === 'supplier' ? 'supplier' : 'buyer');
    url.searchParams.set('view', activeTab);
    window.history.replaceState({}, '', url.toString());
    loadDashboardState(activeTab, activeBusinessId);
  });

  await loadDashboardState(activeTab === 'platform' ? '' : activeTab, activeBusinessId);
}

async function setupBusinessDirectory() {
  const directory = document.querySelector('[data-business-directory]');
  if (!directory) return;
  const search = document.querySelector('[data-business-search]');
  const role = document.querySelector('[data-business-role]');
  const status = document.querySelector('[data-business-status]');
  const render = async () => {
    const params = new URLSearchParams({ q: search?.value || '', role: role?.value || 'all', status: status?.value || 'all' });
    try {
      const data = await getJson(`/api/businesses?${params}`);
      phaseState.businesses = data.items;
      directory.innerHTML = data.items.map(renderBusinessCard).join('') || '<div class="phase-empty">No businesses match those filters.</div>';
    } catch (error) { directory.innerHTML = `<div class="phase-empty">${error.message}</div>`; }
  };
  [search, role, status].forEach((control) => control?.addEventListener('input', render));
  [role, status].forEach((control) => control?.addEventListener('change', render));
  render();
}

async function setupProfile() {
  const profile = document.querySelector('[data-phase-profile]');
  if (!profile) return;

  const params = new URLSearchParams(window.location.search);
  let businessId = params.get('business') || profile.dataset.businessId || '';
  if (!businessId) {
    try {
      const me = await getJson('/api/account/me');
      if (me?.user?.companyId) businessId = me.user.companyId;
    } catch {}
  }
  if (!businessId) businessId = 'b1';

  const status = document.querySelector('[data-profile-status]');
  const form = document.querySelector('[data-verification-form]');
  const saveForm = document.querySelector('[data-profile-save-form]');
  const checklistPanel = document.querySelector('[data-verification-checklist-panel]');
  const docsPanel = document.querySelector('[data-company-docs-panel]');
  const companySelect = document.querySelector('[data-profile-company-select]');
  const roleFilterTabs = document.querySelectorAll('[data-profile-role-filter]');
  const publicLink = document.querySelector('[data-profile-public-link]');
  const dashboardLink = document.querySelector('[data-profile-dashboard-link]');

  const exporterSupplyPanel = document.querySelector('[data-exporter-supply-panel]');
  const exporterProductsPanel = document.querySelector('[data-exporter-products-panel]');
  const buyerSourcingPanel = document.querySelector('[data-buyer-sourcing-panel]');
  const buyerRfqsBox = document.querySelector('[data-profile-buyer-rfqs]');
  const tradesBox = document.querySelector('[data-profile-trades]');

  let allBusinesses = [];
  let roleFilter = 'all';
  let currentBusiness = null;

  const renderCompanySelect = () => {
    if (!companySelect) return;
    const filtered = roleFilter === 'all'
      ? allBusinesses
      : allBusinesses.filter((b) => b.role === roleFilter);
    const buyers = filtered.filter((b) => b.role === 'buyer');
    const exporters = filtered.filter((b) => b.role === 'supplier');

    const renderOpts = (list) => list.map((b) => (
      `<option value="${escapePhaseHtml(b.id)}">${escapePhaseHtml(b.name)} · ${escapePhaseHtml(b.country)} (${escapePhaseHtml(b.verificationStatus)})</option>`
    )).join('');

    let html = '';
    if (buyers.length) html += `<optgroup label="Buyers / Importers">${renderOpts(buyers)}</optgroup>`;
    if (exporters.length) html += `<optgroup label="Exporters / Suppliers">${renderOpts(exporters)}</optgroup>`;
    companySelect.innerHTML = html || '<option value="">No companies match filter</option>';
    if (filtered.some((b) => b.id === businessId)) {
      companySelect.value = businessId;
    } else if (filtered[0]) {
      companySelect.value = filtered[0].id;
    }
  };

  const renderChecklist = (business, uploadedDocs = []) => {
    if (!checklistPanel) return;
    const checks = business.verificationChecklist || {};
    const docTypesPresent = new Set((uploadedDocs || []).map((doc) => doc.docType));
    const docMap = {
      cacRegistration: ['cac_certificate'],
      exportRegistration: ['export_licence'],
      warehouseVisit: ['warehouse_photo'],
      references: ['references'],
      documentsSeen: ['cac_certificate', 'export_licence', 'references', 'warehouse_photo', 'other'],
    };
    const items = [
      ['cacRegistration', 'Company registration (CAC) checked'],
      ['exportRegistration', business.role === 'buyer' ? 'Importer licence checked' : 'Export registration (NEPC) checked'],
      ['warehouseVisit', business.role === 'buyer' ? 'Receiving hub / site confirmed' : 'Site or warehouse visit completed'],
      ['references', 'Business references checked'],
      ['documentsSeen', 'Supporting documents reviewed'],
    ];
    checklistPanel.innerHTML = items.map(([key, label]) => {
      const passed = checks[key] === true;
      const hasUpload = (docMap[key] || []).some((type) => docTypesPresent.has(type));
      const stateClass = passed ? 'is-passed' : hasUpload ? 'is-uploaded' : 'is-missing';
      const statusText = passed ? 'Passed' : hasUpload ? 'Uploaded · review' : 'Missing';
      const iconText = passed ? '✓' : hasUpload ? '•' : '○';
      return `<li class="${stateClass}"><span>${iconText}</span><strong>${escapePhaseHtml(label)}</strong><b>${statusText}</b></li>`;
    }).join('');
  };

  const applyRoleCopy = (business) => {
    const isBuyer = business.role === 'buyer';
    setText('[data-profile-kicker]', isBuyer ? 'Buyer / importer profile' : 'Exporter / supplier profile');
    setText('[data-profile-role-badge]', isBuyer ? 'Buyer / Importer' : 'Exporter / Supplier');
    setText('[data-profile-established]', business.yearEstablished ? `Est. ${business.yearEstablished}` : 'Year pending');
    setText('[data-profile-form-title]', isBuyer ? 'Buyer credentials & sourcing scope' : 'Exporter details & supply capacity');
    setText('[data-role-label-licence]', isBuyer ? 'Importer licence / permit' : 'Export licence / NEPC');
    setText('[data-role-label-warehouse]', isBuyer ? 'Receiving hub / destination warehouse' : 'Warehouse location');
    setText('[data-role-label-capacity]', isBuyer ? 'Monthly import volume (MT)' : 'Monthly export capacity (MT)');
    setText('[data-role-label-markets]', isBuyer ? 'Target origin corridors' : 'Markets served');
    setText('[data-role-label-categories]', isBuyer ? 'Commodities sourced' : 'Product categories');
    setText('[data-role-label-certs]', isBuyer ? 'Compliance standards' : 'Certifications');
    setText('[data-role-label-desc]', isBuyer ? 'What you procure' : 'What you trade');
    setText('[data-role-summary-markets]', isBuyer ? 'Target corridors' : 'Markets served');
    setText('[data-role-summary-categories]', isBuyer ? 'Commodities sourced' : 'Product categories');
    setText('[data-role-summary-certs]', isBuyer ? 'Compliance standards' : 'Certifications');

    if (publicLink) publicLink.href = `company.html?business=${encodeURIComponent(business.id)}`;
    if (dashboardLink) {
      dashboardLink.href = `dashboard.html?business=${encodeURIComponent(business.id)}&role=${encodeURIComponent(business.role)}&view=${encodeURIComponent(business.role)}`;
      dashboardLink.textContent = isBuyer ? 'Open buyer desk →' : 'Open exporter desk →';
    }
  };

  const loadCompanyDocs = async (targetId) => {
    if (!docsPanel) return;
    const list = docsPanel.querySelector('[data-doc-list]');
    if (!list) return;
    try {
      const docData = await getJson(`/api/documents?ownerType=company&ownerId=${encodeURIComponent(targetId)}`);
      const docs = Array.isArray(docData.items) ? docData.items : [];
      list.innerHTML = renderDocumentItems(docs, DOC_TYPE_LABELS);
      if (currentBusiness && currentBusiness.id === targetId) renderChecklist(currentBusiness, docs);
    } catch (error) {
      list.innerHTML = `<div class="phase-empty">${escapePhaseHtml(error.message)}</div>`;
    }
  };

  const loadBusinessProfile = async (id) => {
    businessId = id;
    profile.dataset.businessId = id;
    setText('[data-phase-error]', '');
    setText('[data-phase-success]', '');
    try {
      const data = await getJson(`/api/businesses/${encodeURIComponent(businessId)}`);
      const business = data.item;
      currentBusiness = business;

      document.querySelectorAll('[data-profile-field]').forEach((element) => {
        const key = element.dataset.profileField;
        const val = Array.isArray(business[key]) ? business[key].join(', ') : (business[key] || '');
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) element.value = val;
        else element.textContent = val || '—';
      });
      applyRoleCopy(business);

      const avatar = document.querySelector('.phase-avatar-large');
      if (avatar && business.name) avatar.textContent = business.name.charAt(0).toUpperCase();
      renderChecklist(business, []);

      if (status) {
        status.textContent = business.verificationStatus;
        status.className = `phase-status phase-status-${business.verificationStatus}`;
      }
      const verificationMessage = document.querySelector('[data-phase-success]');
      if (form) {
        if (['verified', 'pending'].includes(business.verificationStatus)) {
          form.hidden = true;
          if (verificationMessage) {
            verificationMessage.textContent = business.verificationStatus === 'verified'
              ? `${business.name} is verified. Counterparties see this badge across requests and trades.`
              : `Verification for ${business.name} is currently under review by Borderless ops.`;
          }
        } else {
          form.hidden = false;
          const submit = form.querySelector('[type="submit"]');
          if (submit) submit.textContent = business.verificationStatus === 'rejected' ? 'Resubmit for verification' : 'Submit for verification →';
        }
      }

      const isBuyer = business.role === 'buyer';
      if (exporterSupplyPanel) exporterSupplyPanel.hidden = isBuyer;
      if (exporterProductsPanel) exporterProductsPanel.hidden = isBuyer;
      if (buyerSourcingPanel) buyerSourcingPanel.hidden = !isBuyer;

      const listingForm = document.querySelector('[data-product-listing-form]');
      if (listingForm && !isBuyer) {
        if (listingForm.elements.exporterBusinessId) listingForm.elements.exporterBusinessId.value = business.id;
        if (listingForm.elements.exporter) listingForm.elements.exporter.value = business.name || '';
        if (listingForm.elements.country) listingForm.elements.country.value = business.country || '';
      }

      const products = document.querySelector('[data-profile-products]');
      if (products) {
        products.innerHTML = (business.products || []).map(renderProductRow).join('') || '<div class="phase-empty">No export supply listings published yet.</div>';
      }

      if (buyerRfqsBox) {
        const bRfqs = Array.isArray(business.rfqs) ? business.rfqs : [];
        buyerRfqsBox.innerHTML = bRfqs.map((rfq) => {
          const quotes = Array.isArray(rfq.quotes) ? rfq.quotes.length : 0;
          const stClass = ['quotes_in', 'accepted'].includes(rfq.status) ? 'qualified' : rfq.status === 'live' ? 'matched' : 'pending';
          return `<a class="phase-table-row" href="rfqs.html">
            <span><strong>${escapePhaseHtml(rfq.title)}</strong><small>${escapePhaseHtml(rfq.locationLabel || '')} · ${Number(rfq.qty || 0).toLocaleString()} MT · ${escapePhaseHtml(rfq.currency || 'USD')} ${Number(rfq.targetPrice || 0).toLocaleString()} / MT</small></span>
            <span class="phase-status phase-status-${stClass}">${escapePhaseHtml(String(rfq.status || '').replaceAll('_', ' '))}</span>
            <b>${quotes} quote${quotes === 1 ? '' : 's'}</b>
          </a>`;
        }).join('') || '<div class="phase-empty">No purchase requests submitted by this buyer yet. <a href="rfqs.html#request">Post a buyer request →</a></div>';
      }

      if (tradesBox) {
        const bTrades = Array.isArray(business.trades) ? business.trades : [];
        tradesBox.innerHTML = bTrades.map(renderOpportunityRow).join('') || '<div class="phase-empty">No active or completed trades recorded yet.</div>';
      }

      if (docsPanel) {
        bindDocUploadAndDelete(docsPanel, 'company', businessId, business.name || 'Member', () => loadCompanyDocs(businessId));
        await loadCompanyDocs(businessId);
      }
      renderCompanySelect();
    } catch (error) {
      setText('[data-phase-error]', error.message);
    }
  };

  window.reloadActiveBusinessProfile = () => loadBusinessProfile(businessId);

  try {
    const dir = await getJson('/api/businesses');
    allBusinesses = Array.isArray(dir.items) ? dir.items : [];
  } catch {}
  renderCompanySelect();

  roleFilterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      roleFilter = tab.dataset.profileRoleFilter || 'all';
      roleFilterTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderCompanySelect();
      const firstMatch = companySelect?.value;
      if (firstMatch && firstMatch !== businessId) {
        const url = new URL(window.location.href);
        url.searchParams.set('business', firstMatch);
        window.history.replaceState({}, '', url.toString());
        loadBusinessProfile(firstMatch);
      }
    });
  });

  companySelect?.addEventListener('change', () => {
    const nextId = companySelect.value;
    if (!nextId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('business', nextId);
    window.history.replaceState({}, '', url.toString());
    loadBusinessProfile(nextId);
  });

  saveForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setText('[data-phase-error]', '');
    const payload = Object.fromEntries(new FormData(saveForm).entries());
    try {
      const data = await getJson(`/api/businesses/${encodeURIComponent(businessId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (data.item) {
        await loadBusinessProfile(businessId);
      }
      setText('[data-phase-success]', data.message || 'Company profile & capabilities saved.');
    } catch (error) {
      setText('[data-phase-error]', error.message);
    }
  });

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await getJson(`/api/businesses/${encodeURIComponent(businessId)}/verification`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (status) { status.textContent = data.item.verificationStatus; status.className = 'phase-status phase-status-pending'; }
      form.hidden = true;
      setText('[data-phase-success]', data.message);
    } catch (error) { setText('[data-phase-error]', error.message); }
  });

  await loadBusinessProfile(businessId);
}

async function setupOpportunities() {
  const board = document.querySelector('[data-opportunity-board]');
  if (!board) return;
  const statusFilter = document.querySelector('[data-opportunity-status]');
  const render = async () => {
    try {
      const data = await getJson('/api/opportunities');
      phaseState.opportunities = statusFilter?.value && statusFilter.value !== 'all' ? data.items.filter((item) => normalizeTradeStatus(item.status) === statusFilter.value) : data.items;
      board.innerHTML = phaseState.opportunities.map(renderOpportunityCard).join('') || '<div class="phase-empty">No opportunities in this stage.</div>';
      board.querySelectorAll('[data-opportunity-id]').forEach((card) => card.addEventListener('click', () => loadOpportunity(card.dataset.opportunityId)));
    } catch (error) { board.innerHTML = `<div class="phase-empty">${error.message}</div>`; }
  };
  statusFilter?.addEventListener('change', render);
  await render();
  const opportunityId = new URLSearchParams(window.location.search).get('opportunity');
  if (opportunityId) await loadOpportunity(opportunityId);
  const form = document.querySelector('[data-message-form]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!phaseState.selectedOpportunity) return;
    const input = form.querySelector('input');
    if (!input.value.trim()) return;
    try { await getJson(`/api/opportunities/${phaseState.selectedOpportunity.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: input.value }) }); input.value = ''; await loadOpportunity(phaseState.selectedOpportunity.id); }
    catch (error) { setText('[data-phase-error]', error.message); }
  });
}

async function loadOpportunity(id) {
  try {
    const [data, partnersData, docsData, linksData] = await Promise.all([
      getJson(`/api/opportunities/${encodeURIComponent(id)}`),
      getJson('/api/partners').catch(() => ({ items: [] })),
      getJson(`/api/documents?ownerType=trade&ownerId=${encodeURIComponent(id)}`).catch(() => ({ items: [] })),
      getJson(`/api/notifications/links?tradeId=${encodeURIComponent(id)}`).catch(() => null),
    ]);
    phaseState.selectedOpportunity = data.item;
    const allPartners = Array.isArray(partnersData.items) ? partnersData.items : [];
    const tradeDocs = Array.isArray(docsData.items) ? docsData.items : [];
    const detail = document.querySelector('[data-opportunity-detail]');
    if (!detail) return;
    const stages = [
      { id: 'quote_accepted', label: 'Quote accepted' },
      { id: 'contracting', label: 'Contract & terms' },
      { id: 'inspection', label: 'Inspection' },
      { id: 'cargo_ready', label: 'Cargo ready' },
      { id: 'in_transit', label: 'In transit' },
      { id: 'arrived', label: 'At destination' },
      { id: 'delivered', label: 'Delivered' },
      { id: 'settled', label: 'Settled' },
    ];
    const statusLabels = {
      quote_accepted: 'Quote accepted', contracting: 'Contract and terms', inspection: 'Inspection',
      cargo_ready: 'Cargo ready', in_transit: 'In transit', arrived: 'At destination', delivered: 'Delivered',
      settled: 'Settled', matching: 'Back to matching', cancelled: 'Cancelled',
    };
    const tradeStatus = normalizeTradeStatus(data.item.status);
    const statuses = [...stages.map((stage) => stage.id), 'matching', 'cancelled'];
    const milestones = data.item.milestones || [];
    const services = data.item.services || [];
    const activeIndex = stages.findIndex((stage) => stage.id === tradeStatus);
    const stageBar = stages.map((stage, index) => `<li class="phase-stage-step ${index < activeIndex ? 'is-complete' : ''} ${index === activeIndex ? 'is-current' : ''}"><span>${String(index + 1).padStart(2, '0')}</span><strong>${escapePhaseHtml(stage.label)}</strong></li>`).join('');
    const serviceStatusOptions = (selected) => [
      ['not_requested', 'Not requested'], ['requested', 'Requested'], ['quoted', 'Partner quoted'], ['accepted', 'Accepted'], ['delivered', 'Delivered'],
    ].map(([value, label]) => `<option value="${value}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
    const buildPartnerOptions = (service) => {
      const relevant = allPartners.filter((p) => (p.serviceTypes || []).includes(service.type));
      const pool = relevant.length ? relevant : allPartners;
      const options = pool.map((p) => `<option value="${escapePhaseHtml(p.id)}" ${service.partnerId === p.id || service.provider === p.name ? 'selected' : ''}>${escapePhaseHtml(p.name)}</option>`).join('');
      return `<option value="">Select partner...</option>${options}`;
    };
    const allEvents = Array.isArray(data.item.events) ? data.item.events : [];
    const eventTypeLabels = {
      quote_accepted: 'Quote accepted',
      stage_changed: 'Stage update',
      inspection_failed: 'Inspection gate',
      document_uploaded: 'Document',
      service_requested: 'Service',
      service_updated: 'Service',
      message_posted: 'Note',
    };
    const eventRows = allEvents.slice().reverse().map((entry) => {
      const noteText = String(entry.note || entry.type || '');
      const isAlert = entry.type === 'inspection_failed' || /fail|cancel|matching|return/i.test(noteText);
      const tag = eventTypeLabels[entry.type] || String(entry.type || 'Update').replaceAll('_', ' ');
      return `<li class="phase-audit-item ${isAlert ? 'is-alert' : ''}"><div class="phase-audit-top"><strong>${escapePhaseHtml(entry.actor || 'Borderless trade team')}</strong><em class="phase-audit-tag">${escapePhaseHtml(tag)}</em><time>${escapePhaseHtml(entry.at ? new Date(entry.at).toLocaleString() : 'Just now')}</time></div><span>${escapePhaseHtml(noteText)}</span></li>`;
    }).join('');
    const quickServiceButtons = [
      { type: 'logistics', label: 'Request freight quote' },
      { type: 'quality', label: 'Book inspection' },
      { type: 'payment', label: 'Payments / finance referral' },
      { type: 'intelligence', label: 'Request market snapshot' },
    ].map((item) => {
      const svc = services.find((s) => s.type === item.type);
      const isRequested = svc && svc.status !== 'not_requested';
      return `<button type="button" class="phase-onetap-btn ${isRequested ? 'is-requested' : ''}" data-onetap-service="${item.type}" ${isRequested ? 'disabled' : ''}>${isRequested ? `✓ ${escapePhaseHtml(item.label)}` : escapePhaseHtml(item.label)}</button>`;
    }).join('');
    const notifBar = linksData ? `
      <div class="phase-notif-links">
        <span>Notify participants:</span>
        <a href="${escapePhaseHtml(linksData.buyer.whatsappUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp buyer</a>
        <a href="${escapePhaseHtml(linksData.buyer.mailtoUrl)}">Email buyer</a>
        <a href="${escapePhaseHtml(linksData.supplier.whatsappUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp exporter</a>
        <a href="${escapePhaseHtml(linksData.supplier.mailtoUrl)}">Email exporter</a>
      </div>
    ` : '';

    detail.innerHTML = `
      <div class="phase-detail-kicker">Trade ${escapePhaseHtml(data.item.id.toUpperCase())} · shared tracker</div>
      <h2>${escapePhaseHtml(data.item.title)}</h2>
      <div class="phase-detail-meta"><span class="phase-status phase-status-${escapePhaseHtml(tradeStatus)}">${escapePhaseHtml(statusLabels[tradeStatus] || tradeStatus)}</span><strong>${escapePhaseHtml(data.item.value)}</strong></div>
      <p>${escapePhaseHtml(data.item.buyer?.name || 'Buyer')} · ${escapePhaseHtml(data.item.supplier?.name || 'Verified exporter')} · ${escapePhaseHtml(data.item.rfq?.locationLabel || '')}</p>
      ${notifBar}
      ${data.item.quote ? `<div class="phase-trade-quote-summary"><span>Accepted offer</span><strong>${escapePhaseHtml(data.item.quote.currency)} ${Number(data.item.quote.price).toLocaleString()} / MT · ${Number(data.item.quote.qty).toLocaleString()} MT</strong><small>${escapePhaseHtml(data.item.quote.incoterm)} · Ready ${escapePhaseHtml(data.item.quote.readyDate || data.item.quote.leadTime || 'date pending')}</small></div>` : ''}
      <section class="phase-stage-panel"><div class="phase-section-heading"><h3>Trade progress</h3><span>${activeIndex >= 0 ? `${activeIndex + 1} of ${stages.length}` : escapePhaseHtml(statusLabels[tradeStatus] || tradeStatus)}</span></div><ol class="phase-stage-bar">${stageBar}</ol><p class="phase-next-actor"><strong>Next action</strong>${escapePhaseHtml(data.item.nextAction || 'Our trade team will update the next step.')}</p></section>
      <section class="phase-trade-section">
        <div class="phase-section-heading"><h3>One-tap partner services</h3><span>Add services without leaving this trade</span></div>
        <div class="phase-onetap-grid">${quickServiceButtons}</div>
      </section>
      <form class="phase-trade-stage-form" data-trade-stage-form><label>Current stage<select data-opportunity-status-edit>${statuses.map((status) => `<option value="${status}" ${tradeStatus === status ? 'selected' : ''}>${escapePhaseHtml(statusLabels[status] || status)}</option>`).join('')}</select></label><label>Change reason<input name="reason" placeholder="Required for a return or cancellation" /></label><button class="phase-button phase-button-secondary" type="submit">Record stage</button></form>
      <form class="phase-trade-execution" data-trade-execution-form>
        <section class="phase-trade-section"><h3>Stage evidence</h3>${milestones.map((milestone) => `<label class="phase-trade-row"><span><strong>${escapePhaseHtml(milestone.label)}</strong><small>${escapePhaseHtml(milestone.owner || 'Trade participants')}</small></span><select data-milestone-id="${escapePhaseHtml(milestone.id)}"><option value="pending" ${milestone.status === 'pending' ? 'selected' : ''}>Pending</option><option value="in_progress" ${milestone.status === 'in_progress' ? 'selected' : ''}>In progress</option><option value="complete" ${milestone.status === 'complete' ? 'selected' : ''}>Complete</option></select></label>`).join('')}<label class="phase-quality-result">Inspection result<select data-quality-result><option value="pending" ${data.item.qualityResult === 'passed' || data.item.qualityResult === 'failed' ? '' : 'selected'}>Pending</option><option value="passed" ${data.item.qualityResult === 'passed' ? 'selected' : ''}>Passed</option><option value="failed" ${data.item.qualityResult === 'failed' ? 'selected' : ''}>Failed · return to matching</option></select></label><label class="phase-quality-note">Inspection note<textarea data-quality-note placeholder="Record lab findings; required for a failed result"></textarea></label><label class="phase-trade-fee">Borderless direct trade fee (USD)<input type="number" min="0" step="1" data-trade-fee value="${Number(data.item.tradeFee || 0)}" /></label></section>
        <section class="phase-trade-section"><div class="phase-section-heading"><h3>Partner services</h3><span>Partner-delivered · no Borderless-held funds</span></div>${services.map((service, index) => `<div class="phase-trade-service"><div class="phase-service-title"><strong>${escapePhaseHtml(service.name)}</strong><small>${escapePhaseHtml(service.requestedBy ? `Requested by ${service.requestedBy}` : service.type === 'payment' ? 'Licensed partner referral only' : 'Requested by either trade party')}</small></div><select data-service-status="${index}" aria-label="${escapePhaseHtml(service.name)} status">${serviceStatusOptions(service.status)}</select><select data-service-partner="${index}" aria-label="${escapePhaseHtml(service.name)} partner">${buildPartnerOptions(service)}</select><input data-service-quote="${index}" value="${escapePhaseHtml(service.partnerQuote || '')}" placeholder="Partner quote / terms" aria-label="${escapePhaseHtml(service.name)} partner quote" /><input data-service-fee="${index}" value="${escapePhaseHtml(service.feeEarned || '')}" placeholder="Fee earned (USD)" aria-label="${escapePhaseHtml(service.name)} Borderless fee earned" /></div>`).join('')}</section>
        <button class="phase-button phase-button-primary" type="submit">Save trade updates</button>
      </form>
      <section class="phase-trade-section" data-trade-docs-panel>
        <div class="phase-section-heading"><h3>Trade documents</h3><span>PDF, PNG, JPG, CSV, or TXT · Max 5 MB</span></div>
        <form class="phase-doc-upload-form" data-doc-upload-form data-owner-type="trade">
          <label>Document type
            <select name="docType" required>
              <option value="contract">Signed contract</option>
              <option value="phytosanitary">Phytosanitary certificate</option>
              <option value="certificate_of_analysis">Certificate of analysis (CoA)</option>
              <option value="inspection_report">Inspection report</option>
              <option value="bill_of_lading">Bill of lading (B/L)</option>
              <option value="payment_confirmation">Payment confirmation</option>
              <option value="other">Other document</option>
            </select>
          </label>
          <label>Choose file<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.csv,.txt" required /></label>
          <button class="phase-button phase-button-secondary" type="submit">Upload</button>
        </form>
        <div class="phase-doc-list" data-doc-list>${renderDocumentItems(tradeDocs, DOC_TYPE_LABELS)}</div>
      </section>
      <section class="phase-trade-section phase-trade-history"><div class="phase-section-heading"><h3>Trade record &amp; audit trail</h3><span>${allEvents.length} event${allEvents.length === 1 ? '' : 's'}</span></div><ol class="phase-audit-list">${eventRows || '<li><span>No updates recorded yet.</span></li>'}</ol></section>
      <div class="phase-message-list">${(data.item.messages || []).map((message) => `<div><strong>${escapePhaseHtml(message.from)}</strong><p>${escapePhaseHtml(message.text)}</p><small>${escapePhaseHtml(message.time)}</small></div>`).join('') || '<div class="phase-empty">No messages yet. Start the conversation.</div>'}</div>
      <form class="phase-message-form" data-message-form><input placeholder="Add a trade update or note" aria-label="Trade update or note" /><button type="submit">Add update</button></form>`;

    const tradeDocsPanel = detail.querySelector('[data-trade-docs-panel]');
    if (tradeDocsPanel) {
      bindDocUploadAndDelete(tradeDocsPanel, 'trade', id, 'Trade participant', () => loadOpportunity(id));
    }
    detail.querySelectorAll('[data-onetap-service]').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await getJson(`/api/opportunities/${encodeURIComponent(id)}/services/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: btn.dataset.onetapService, requestedBy: 'Trade participant' }),
        });
        await loadOpportunity(id);
      } catch (error) {
        setText('[data-phase-error]', error.message);
        btn.disabled = false;
      }
    }));
    detail.querySelector('[data-trade-stage-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        await getJson(`/api/opportunities/${encodeURIComponent(id)}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: form.querySelector('[data-opportunity-status-edit]').value, reason: form.querySelector('[name="reason"]').value }) });
        await loadOpportunity(id);
      } catch (error) { setText('[data-phase-error]', error.message); submit.disabled = false; }
    });
    detail.querySelector('[data-trade-execution-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const execution = {
        tradeFee: Number(form.querySelector('[data-trade-fee]')?.value || 0),
        milestones: Array.from(form.querySelectorAll('[data-milestone-id]'), (select) => ({ id: select.dataset.milestoneId, status: select.value })),
        services: services.map((service, index) => {
          const partnerSelect = form.querySelector(`[data-service-partner="${index}"]`);
          return {
            name: service.name,
            type: service.type,
            status: form.querySelector(`[data-service-status="${index}"]`).value,
            partnerId: partnerSelect?.value || '',
            provider: partnerSelect?.selectedOptions?.[0]?.textContent || '',
            partnerQuote: form.querySelector(`[data-service-quote="${index}"]`).value,
            feeEarned: form.querySelector(`[data-service-fee="${index}"]`).value,
            requestedBy: service.requestedBy || '',
          };
        }),
        qualityResult: form.querySelector('[data-quality-result]').value,
        qualityNote: form.querySelector('[data-quality-note]').value,
      };
      try {
        await getJson(`/api/opportunities/${encodeURIComponent(id)}/execution`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(execution) });
        await loadOpportunity(id);
      } catch (error) { setText('[data-phase-error]', error.message); }
    });
    detail.querySelector('[data-message-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = event.currentTarget.querySelector('input');
      if (!input.value.trim()) return;
      await getJson(`/api/opportunities/${encodeURIComponent(id)}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: input.value }) });
      await loadOpportunity(id);
    });
  } catch (error) { setText('[data-phase-error]', error.message); }
}

function escapePhaseHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

async function setupAdmin() {
  const admin = document.querySelector('[data-phase-admin]');
  if (!admin) return;
  const render = async () => {
    try {
      const data = await getJson('/api/admin/overview');
      Object.entries(data.stats).forEach(([key, value]) => setText(`[data-admin-stat="${key}"]`, value));
      const statLabels = [
        ['underReview', 'Requests to review', 'buyer demand'],
        ['awaitingMatch', 'Ready to match', 'trade team'],
        ['verified', 'Verified exporters', 'eligible to quote'],
        ['opportunities', 'Active trades', 'accepted quotes'],
        ['rfqs', 'Open requests', 'review to quotes'],
      ];
      admin.querySelectorAll('.phase-admin-stats article').forEach((card, index) => {
        const [key, label, caption] = statLabels[index] || [];
        if (!key) return;
        card.querySelector('span').textContent = label;
        card.querySelector('strong').textContent = data.stats[key] ?? 0;
        card.querySelector('small').textContent = caption;
      });
      let rfqQueue = document.querySelector('[data-admin-rfq-queue]');
      if (!rfqQueue) {
        const panel = document.createElement('section');
        panel.className = 'phase-panel phase-rfq-operations';
        panel.id = 'request-queue';
        panel.innerHTML = '<div class="phase-panel-heading"><div><p class="phase-kicker">Buyer demand</p><h2>Request review and matching</h2></div><span class="phase-panel-caption">Approve serious requests, then record why each verified exporter is selected.</span></div><div class="phase-queue" data-admin-rfq-queue></div>';
        admin.querySelector('.phase-admin-stats')?.insertAdjacentElement('afterend', panel);
        rfqQueue = panel.querySelector('[data-admin-rfq-queue]');
      }
      if (rfqQueue) {
        const suppliers = data.verifiedSuppliers || [];
        rfqQueue.innerHTML = (data.requestQueue || []).map((request) => {
          const commercialTerms = `${Number(request.qty).toLocaleString()} MT · ${escapePhaseHtml(request.locationLabel || '')} · ${escapePhaseHtml(request.incoterm || 'Terms pending')} · ${escapePhaseHtml(request.currency || 'USD')} ${Number(request.targetPrice || 0).toLocaleString()} / MT`;
          let action = '';
          if (request.status === 'under_review') {
            action = `<form class="phase-rfq-review-form" data-rfq-review="${escapePhaseHtml(request.id)}"><label>Free price benchmark (optional)<div class="phase-benchmark-inputs"><input name="priceBenchmark" type="number" min="0.01" step="0.01" placeholder="Price / MT"><select name="benchmarkCurrency" aria-label="Benchmark currency"><option value="${escapePhaseHtml(request.currency || 'USD')}">${escapePhaseHtml(request.currency || 'USD')}</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="AED">AED</option><option value="NGN">NGN</option><option value="CNY">CNY</option></select></div></label><label>Benchmark source<input name="benchmarkSource" value="${escapePhaseHtml(request.priceBenchmark?.source || 'Public data')}" placeholder="Public data source"></label><label>Review note<textarea name="note" placeholder="Why is this request ready, or what must the buyer clarify?"></textarea></label><div class="phase-queue-actions"><button class="phase-button phase-button-primary" type="submit" name="decision" value="approve">Approve for matching</button><button class="phase-button phase-button-muted" type="submit" name="decision" value="reject">Return to buyer</button></div></form>`;
          } else if (request.status === 'awaiting_match') {
            action = `<form class="phase-rfq-match-form" data-rfq-match="${escapePhaseHtml(request.id)}"><fieldset><legend>Select verified exporters (1–5)</legend><div class="phase-match-options">${suppliers.map((supplier) => `<label><input type="checkbox" name="supplierIds" value="${escapePhaseHtml(supplier.id)}"><span><strong>${escapePhaseHtml(supplier.name)}</strong><small>${escapePhaseHtml(supplier.country)} · ${escapePhaseHtml((supplier.categories || []).join(', '))}</small></span></label>`).join('')}</div></fieldset><label>Reason for selection<textarea name="reason" required placeholder="Record capacity, product fit, route, or verification evidence"></textarea></label><button class="phase-button phase-button-primary" type="submit">Match and publish request</button></form>`;
          } else {
            const matchedNames = (request.matchedSuppliers || []).map((entry) => entry.business?.name || entry.name).join(', ');
            action = `<div class="phase-rfq-match-summary"><strong>${(request.quotes || []).length} quote${(request.quotes || []).length === 1 ? '' : 's'} received</strong><span>Matched: ${escapePhaseHtml(matchedNames || 'No supplier recorded')}</span><a href="rfqs.html">Open buyer request board</a></div>`;
          }
          return `<article class="phase-rfq-ops-item"><div class="phase-rfq-ops-summary"><div><div class="phase-card-top"><strong>${escapePhaseHtml(request.title)}</strong><span class="phase-status phase-status-${escapePhaseHtml(request.status)}">${escapePhaseHtml(request.status.replaceAll('_', ' '))}</span></div><p>${commercialTerms}</p><p>${escapePhaseHtml(request.description || '')}</p><small>${escapePhaseHtml(request.buyer?.name || request.buyerName || 'Buyer')} · ${escapePhaseHtml(request.id)}${request.destinationPort ? ` · ${escapePhaseHtml(request.destinationPort)}` : ''}${request.packaging ? ` · ${escapePhaseHtml(request.packaging)}` : ''}</small></div></div>${action}</article>`;
        }).join('') || '<div class="phase-empty">No buyer requests need operations attention.</div>';
        rfqQueue.querySelectorAll('[data-rfq-review]').forEach((form) => form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = event.submitter;
          button.disabled = true;
          try {
            await getJson(`/api/admin/rfqs/${encodeURIComponent(form.dataset.rfqReview)}/review`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...Object.fromEntries(new FormData(form).entries()), decision: button.value }),
            });
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); button.disabled = false; }
        }));
        rfqQueue.querySelectorAll('[data-rfq-match]').forEach((form) => form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('[type="submit"]');
          const supplierIds = Array.from(form.querySelectorAll('[name="supplierIds"]:checked'), (input) => input.value);
          button.disabled = true;
          try {
            await getJson(`/api/admin/rfqs/${encodeURIComponent(form.dataset.rfqMatch)}/match`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ supplierIds, reason: new FormData(form).get('reason') }),
            });
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); button.disabled = false; }
        }));
      }
      const researchQueue = document.querySelector('[data-admin-research-queue]');
      if (researchQueue) {
        let researchFilter = researchQueue.closest('.phase-panel')?.querySelector('[data-admin-research-filter]');
        if (!researchFilter) {
          researchFilter = document.createElement('select');
          researchFilter.className = 'phase-research-queue-filter';
          researchFilter.dataset.adminResearchFilter = '';
          researchFilter.setAttribute('aria-label', 'Filter research queue');
          researchFilter.innerHTML = '<option value="all">All active requests</option><option value="researching">Researching</option><option value="review">Ready for review</option>';
          researchQueue.closest('.phase-panel-heading')?.appendChild(researchFilter);
        }
        if (!researchFilter.dataset.bound) {
          researchFilter.addEventListener('change', () => render());
          researchFilter.dataset.bound = 'true';
        }
        const businessesData = await getJson('/api/businesses');
        const visibleRequests = (data.researchQueue || []).filter((request) => researchFilter.value === 'all' || request.status === researchFilter.value);
        researchQueue.innerHTML = visibleRequests.map((request) => `<article class="phase-research-queue-item">
          <div class="phase-research-queue-summary"><div><strong>${escapePhaseHtml(request.product)} in ${escapePhaseHtml(request.market)}</strong><p>${request.type === 'buyers' ? 'Find buyers' : 'Find suppliers'}${request.origin ? ` · Origin: ${escapePhaseHtml(request.origin)}` : ''}${request.hsCode ? ` · HS ${escapePhaseHtml(request.hsCode)}` : ''}</p><small>${escapePhaseHtml(request.id)} · ${escapePhaseHtml(request.requester?.name || 'Member')} · Due ${new Date(request.expectedResponseAt).toLocaleDateString()}</small></div><span class="research-status research-status-${escapePhaseHtml(request.status)}">${escapePhaseHtml(request.status)}</span></div>
          <form class="phase-research-review-form" data-review-research="${escapePhaseHtml(request.id)}"><label>Assigned to<input name="assignedTo" value="${escapePhaseHtml(request.assignedTo || 'Borderless research team')}" /></label><label>Stage<select name="status"><option value="researching" ${request.status === 'researching' ? 'selected' : ''}>Researching</option><option value="review" ${request.status === 'review' ? 'selected' : ''}>Ready for review</option></select></label><label class="phase-research-note-field">Internal note<textarea name="internalNote" placeholder="Research notes for the team only"></textarea></label><button class="phase-button phase-button-secondary" type="submit">Save review update</button></form>
          <form class="phase-research-publish-form" data-publish-research="${escapePhaseHtml(request.id)}"><fieldset><legend>Select researched companies</legend><div class="phase-research-company-options">${businessesData.items.filter((business) => business.role === (request.type === 'buyers' ? 'buyer' : 'supplier')).map((business) => `<label><input type="checkbox" name="businessIds" value="${escapePhaseHtml(business.id)}" /><span><strong>${escapePhaseHtml(business.name)}</strong><small>${escapePhaseHtml(business.role)} · ${escapePhaseHtml(business.country)} · ${escapePhaseHtml((business.categories || []).join(', '))}</small></span></label>`).join('')}</div></fieldset><button class="phase-button phase-button-primary" type="submit">Publish matches</button></form>
        </article>`).join('') || '<div class="phase-empty">No research requests are waiting for review.</div>';
        researchQueue.querySelectorAll('[data-review-research]').forEach((form) => form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const formData = new FormData(form);
          const submitButton = form.querySelector('[type="submit"]');
          submitButton.disabled = true;
          try {
            await getJson(`/api/admin/research-requests/${encodeURIComponent(form.dataset.reviewResearch)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(Object.fromEntries(formData.entries())),
            });
            await render();
          } catch (error) {
            setText('[data-phase-error]', error.message);
            submitButton.disabled = false;
          }
        }));
        researchQueue.querySelectorAll('[data-publish-research]').forEach((form) => form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('[type="submit"]');
          const businessIds = Array.from(form.querySelectorAll('input[name="businessIds"]:checked'), (input) => input.value);
          button.disabled = true;
          try {
            await getJson(`/api/research-requests/${encodeURIComponent(form.dataset.publishResearch)}/results`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ businessIds }),
            });
            await render();
          } catch (error) {
            setText('[data-phase-error]', error.message);
            button.disabled = false;
          }
        }));
      }
      let introductionQueue = document.querySelector('[data-admin-introduction-queue]');
      if (!introductionQueue && researchQueue) {
        const introductionPanel = document.createElement('section');
        introductionPanel.className = 'phase-panel';
        introductionPanel.id = 'introduction-queue';
        introductionPanel.innerHTML = '<div class="phase-panel-heading"><div><p class="phase-kicker">Member follow-up</p><h2>Introduction requests</h2></div><span class="phase-panel-caption">Record follow-up with interested counterparties</span></div><div class="phase-queue" data-admin-introduction-queue><div class="phase-empty">Loading introduction requests...</div></div>';
        researchQueue.closest('.phase-panel')?.insertAdjacentElement('afterend', introductionPanel);
        introductionQueue = introductionPanel.querySelector('[data-admin-introduction-queue]');
      }
      if (introductionQueue) {
        introductionQueue.innerHTML = (data.introductionQueue || []).map((entry) => `<article class="phase-queue-item"><div><strong>${escapePhaseHtml(entry.company?.name || 'Company')}</strong><p>${escapePhaseHtml(entry.requester?.name || 'Member')} (${escapePhaseHtml(entry.requester?.email || 'No email')})</p><p>${escapePhaseHtml(entry.message)}</p><small>Request ${escapePhaseHtml(entry.requestId)} · ${new Date(entry.createdAt).toLocaleDateString()}</small></div><div class="phase-queue-actions"><button data-intro-status="reviewing" data-introduction-id="${escapePhaseHtml(entry.id)}">Mark reviewing</button><button data-intro-status="introduced" data-introduction-id="${escapePhaseHtml(entry.id)}">Mark introduced</button><button class="phase-button-muted" data-intro-status="closed" data-introduction-id="${escapePhaseHtml(entry.id)}">Close</button></div></article>`).join('') || '<div class="phase-empty">No introduction requests are waiting.</div>';
        introductionQueue.querySelectorAll('[data-introduction-id]').forEach((button) => button.addEventListener('click', async () => {
          await getJson(`/api/admin/research-introductions/${encodeURIComponent(button.dataset.introductionId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: button.dataset.introStatus }),
          });
          await render();
        }));
      }
      const queue = document.querySelector('[data-verification-queue]');
      const verificationChecks = [
        ['cacRegistration', 'Company registration checked'],
        ['exportRegistration', 'Export registration checked'],
        ['warehouseVisit', 'Site or warehouse visit completed'],
        ['references', 'Business references checked'],
        ['documentsSeen', 'Supporting documents reviewed'],
      ];
      if (queue) queue.innerHTML = data.verificationQueue.map((entry) => {
        const checks = entry.business.verificationChecklist || {};
        const complete = verificationChecks.every(([key]) => checks[key] === true);
        const safePhone = String(entry.business.phone || '').replace(/[^\d]/g, '');
        const waHref = safePhone ? `https://wa.me/${safePhone}?text=${encodeURIComponent(`Hello ${entry.business.name}, Borderless ops is reviewing your verification checklist.`)}` : '';
        return `<article class="phase-queue-item phase-verification-item"><div><strong>${escapePhaseHtml(entry.business.name)}</strong><p>${escapePhaseHtml(entry.reason)}</p><small>${escapePhaseHtml(entry.requestedAt)} · ${escapePhaseHtml(entry.business.country)} · ${escapePhaseHtml(entry.business.role)} · <a href="profile.html?business=${encodeURIComponent(entry.business.id)}">View profile &amp; docs</a>${waHref ? ` · <a href="${escapePhaseHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}</small><div class="phase-verification-checklist">${verificationChecks.map(([key, defaultLabel]) => { const label = key === 'exportRegistration' && entry.business.role === 'buyer' ? 'Importer licence checked' : defaultLabel; return `<label><input type="checkbox" data-verification-check="${key}" data-business-id="${escapePhaseHtml(entry.business.id)}" ${checks[key] ? 'checked' : ''}><span>${label}</span></label>`; }).join('')}</div></div><div class="phase-queue-actions"><button data-decision="verified" data-verification-id="${escapePhaseHtml(entry.id)}" ${complete ? '' : 'disabled'}>Approve verified company</button><button class="phase-button-muted" data-decision="rejected" data-verification-id="${escapePhaseHtml(entry.id)}">Request changes</button></div></article>`;
      }).join('') || '<div class="phase-empty">Verification queue is clear.</div>';
      queue?.querySelectorAll('[data-verification-check]').forEach((input) => input.addEventListener('change', async () => {
        input.disabled = true;
        try {
          await getJson(`/api/admin/businesses/${encodeURIComponent(input.dataset.businessId)}/verification-checklist`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ check: input.dataset.verificationCheck, complete: input.checked }),
          });
          await render();
        } catch (error) { setText('[data-phase-error]', error.message); input.disabled = false; }
      }));
      queue?.querySelectorAll('[data-verification-id]').forEach((button) => button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await getJson(`/api/admin/verifications/${button.dataset.verificationId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: button.dataset.decision }) });
          await render();
        } catch (error) { setText('[data-phase-error]', error.message); button.disabled = false; }
      }));

      // Partners CRUD panel + quote-time freight estimate queue
      const partnersList = document.querySelector('[data-admin-partners-list]');
      const freightList = document.querySelector('[data-admin-freight-list]');
      const ptData = (partnersList || freightList) ? await getJson('/api/partners').catch(() => ({ items: [] })) : { items: [] };
      const allPartners = Array.isArray(ptData.items) ? ptData.items : [];
      if (freightList) {
        const estimates = Array.isArray(data.quoteFreightRequests) ? data.quoteFreightRequests : [];
        const logisticsPartners = allPartners.filter((p) => (p.serviceTypes || []).includes('logistics'));
        const partnerPool = logisticsPartners.length ? logisticsPartners : allPartners;
        freightList.innerHTML = estimates.map((est) => {
          const digits = String(est.supplier?.phone || est.supplierPhone || '').replace(/[^\d]/g, '');
          const waMsg = `Hello ${est.supplierName}, Borderless ops update on your freight estimate (${est.pickupLocation} → ${est.destinationPort}): ${est.partnerQuote || 'In progress with partner forwarder.'}`;
          const waHref = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(waMsg)}` : '';
          const pOpts = partnerPool.map((p) => `<option value="${escapePhaseHtml(p.id)}" ${est.partnerId === p.id ? 'selected' : ''}>${escapePhaseHtml(p.name)}</option>`).join('');
          return `
            <article class="phase-queue-item phase-freight-admin-item">
              <div>
                <strong>${escapePhaseHtml(est.supplierName)} · ${escapePhaseHtml(est.rfqTitle || est.rfqId)}</strong>
                <p>${escapePhaseHtml(est.pickupLocation)} → ${escapePhaseHtml(est.destinationPort)} · ${escapePhaseHtml(est.incoterm || 'CIF')} · ${Number(est.qty || 0)} MT</p>
                <small>${escapePhaseHtml(est.notes || 'No extra cargo notes')}${waHref ? ` · <a href="${escapePhaseHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp exporter</a>` : ''}</small>
              </div>
              <form class="phase-freight-admin-form" data-admin-freight-form="${escapePhaseHtml(est.id)}">
                <select name="partnerId" aria-label="Assign freight partner"><option value="">Select partner...</option>${pOpts}</select>
                <input name="partnerQuote" value="${escapePhaseHtml(est.partnerQuote || '')}" placeholder="e.g. $115/MT Apapa→Jebel Ali" aria-label="Relayed partner quote" />
                <input name="feeEarned" type="number" min="0" step="1" value="${Number(est.feeEarned || 0)}" placeholder="Fee (USD)" aria-label="Borderless fee USD" />
                <select name="status" aria-label="Estimate status">
                  <option value="requested" ${est.status === 'requested' ? 'selected' : ''}>Requested</option>
                  <option value="quoted" ${est.status === 'quoted' ? 'selected' : ''}>Quoted</option>
                  <option value="accepted" ${est.status === 'accepted' ? 'selected' : ''}>Accepted</option>
                  <option value="delivered" ${est.status === 'delivered' ? 'selected' : ''}>Delivered</option>
                </select>
                <button class="phase-button phase-button-primary" type="submit">Save estimate</button>
              </form>
            </article>
          `;
        }).join('') || '<div class="phase-empty">No quote-time freight estimate requests yet.</div>';
        freightList.querySelectorAll('[data-admin-freight-form]').forEach((form) => form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const btn = form.querySelector('[type="submit"]');
          btn.disabled = true;
          try {
            const payload = Object.fromEntries(new FormData(form).entries());
            await getJson(`/api/admin/freight-estimates/${encodeURIComponent(form.dataset.adminFreightForm)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); btn.disabled = false; }
        }));
      }
      if (partnersList) {
        partnersList.innerHTML = allPartners.map((partner) => {
          const digits = String(partner.contactPhone || '').replace(/[^\d]/g, '');
          const waHref = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(`Hello ${partner.name}, Borderless ops reaching out regarding a trade service request.`)}` : '';
          const mailHref = partner.contactEmail ? `mailto:${encodeURIComponent(partner.contactEmail)}` : '';
          return `
            <article class="phase-queue-item">
              <div>
                <strong>${escapePhaseHtml(partner.name)}</strong>
                <p>${escapePhaseHtml((partner.serviceTypes || []).join(', '))} · ${escapePhaseHtml(partner.feeBasis || 'Fee TBD')}</p>
                <small>Countries: ${escapePhaseHtml((partner.countriesCovered || []).join(', ') || 'All')} · ${escapePhaseHtml(partner.agreementTerms || '')}${waHref ? ` · <a href="${escapePhaseHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}${mailHref ? ` · <a href="${escapePhaseHtml(mailHref)}">Email</a>` : ''}</small>
              </div>
              <div class="phase-queue-actions">
                <button type="button" class="phase-button-muted" data-delete-partner="${escapePhaseHtml(partner.id)}">Remove</button>
              </div>
            </article>
          `;
        }).join('') || '<div class="phase-empty">No partners registered yet.</div>';
        partnersList.querySelectorAll('[data-delete-partner]').forEach((btn) => btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await getJson(`/api/admin/partners/${encodeURIComponent(btn.dataset.deletePartner)}`, { method: 'DELETE' });
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); btn.disabled = false; }
        }));
      }

      const partnerForm = document.querySelector('[data-admin-partners-form]');
      if (partnerForm && !partnerForm.dataset.bound) {
        partnerForm.dataset.bound = 'true';
        partnerForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const payload = Object.fromEntries(new FormData(partnerForm).entries());
          try {
            await getJson('/api/admin/partners', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            partnerForm.reset();
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); }
        });
      }

      // Configurable Products CRUD panel
      const productsList = document.querySelector('[data-admin-products-list]');
      if (productsList) {
        const cfg = await getJson('/api/config').catch(() => ({ products: [] }));
        productsList.innerHTML = (cfg.products || []).map((prod) => {
          const specText = Object.entries(prod.standardSpecs || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
          return `
            <article class="phase-queue-item">
              <div>
                <strong>${escapePhaseHtml(prod.name)}</strong>
                <p>HS ${escapePhaseHtml(prod.hsCode || '—')} · ${escapePhaseHtml(prod.category || '')} · Grades: ${escapePhaseHtml((prod.grades || []).join(', ') || '—')}</p>
                <small>${escapePhaseHtml(specText || 'No standard specs configured')}${prod.defaultPackaging ? ` · ${escapePhaseHtml(prod.defaultPackaging)}` : ''}</small>
              </div>
              <div class="phase-queue-actions">
                <button type="button" class="phase-button-muted" data-delete-product="${escapePhaseHtml(prod.id)}">Remove</button>
              </div>
            </article>
          `;
        }).join('') || '<div class="phase-empty">No commodities configured.</div>';
        productsList.querySelectorAll('[data-delete-product]').forEach((btn) => btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await getJson(`/api/admin/products/${encodeURIComponent(btn.dataset.deleteProduct)}`, { method: 'DELETE' });
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); btn.disabled = false; }
        }));
      }

      const productForm = document.querySelector('[data-admin-products-form]');
      if (productForm && !productForm.dataset.bound) {
        productForm.dataset.bound = 'true';
        productForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const payload = Object.fromEntries(new FormData(productForm).entries());
          try {
            await getJson('/api/admin/products', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            productForm.reset();
            await render();
          } catch (error) { setText('[data-phase-error]', error.message); }
        });
      }

      // Company Directory & Founder-Owned flag
      const companiesList = document.querySelector('[data-admin-companies-list]');
      if (companiesList) {
        const allBiz = await getJson('/api/businesses').catch(() => ({ items: [] }));
        companiesList.innerHTML = (allBiz.items || []).slice(0, 24).map((biz) => {
          const digits = String(biz.phone || '').replace(/[^\d]/g, '');
          const waHref = digits ? `https://wa.me/${digits}` : '';
          return `
            <article class="phase-queue-item">
              <div>
                <strong>${escapePhaseHtml(biz.name)}</strong>
                <p>${escapePhaseHtml(biz.role === 'supplier' ? 'Exporter' : 'Buyer')} · ${escapePhaseHtml(biz.country)} · ${escapePhaseHtml(biz.verificationStatus)}</p>
                <small><a href="profile.html?business=${encodeURIComponent(biz.id)}">Profile &amp; docs</a>${biz.phone ? ` · ${escapePhaseHtml(biz.phone)}` : ''}${waHref ? ` (<a href="${escapePhaseHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>)` : ''}</small>
              </div>
              <label class="phase-founder-toggle">
                <input type="checkbox" data-founder-toggle="${escapePhaseHtml(biz.id)}" ${biz.isFounderOwned ? 'checked' : ''} />
                <span>Founder-owned</span>
              </label>
            </article>
          `;
        }).join('') || '<div class="phase-empty">No companies found.</div>';
        companiesList.querySelectorAll('[data-founder-toggle]').forEach((input) => input.addEventListener('change', async () => {
          input.disabled = true;
          try {
            await getJson(`/api/admin/businesses/${encodeURIComponent(input.dataset.founderToggle)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ isFounderOwned: input.checked }),
            });
          } catch (error) {
            setText('[data-phase-error]', error.message);
            input.checked = !input.checked;
          } finally {
            input.disabled = false;
          }
        }));
      }
    } catch (error) {
      const errBox = document.querySelector('[data-phase-error]');
      if (errBox) {
        const needsOps = /ops sign-in|403|forbidden/i.test(String(error.message || ''));
        if (needsOps) {
          errBox.innerHTML = '<span>Borderless Ops sign-in is required to view and manage operations queues.</span> <a class="phase-button phase-button-primary" href="account.html?next=admin.html">Sign in / claim Ops →</a>';
        } else {
          errBox.textContent = error.message;
        }
      }
    }
  };
  render();
}

function setupOnboarding() {
  const form = document.querySelector('[data-onboarding-form]');
  if (!form) return;
  const roleSelect = form.querySelector('[name="role"]');
  const requestedRole = new URLSearchParams(window.location.search).get('role');
  if (roleSelect) {
    roleSelect.innerHTML = '<option value="supplier">Supplier / exporter</option><option value="buyer">Buyer / importer</option>';
    roleSelect.value = ['buyer', 'supplier'].includes(requestedRole) ? requestedRole : 'supplier';
  }
  const companyFields = document.createElement('div');
  companyFields.className = 'phase-form-wide phase-onboarding-company-fields';
  companyFields.innerHTML = '<label>Company registration number<input name="registrationNumber" required placeholder="CAC or local company registration" /></label><label data-supplier-field>Export registration<input name="exportRegistration" placeholder="NEPC / export licence number" /></label><label data-supplier-field>Warehouse location<input name="warehouseLocation" placeholder="City, state, country" /></label><label data-supplier-field>Monthly export capacity<input name="monthlyCapacity" type="number" min="0" step="0.01" placeholder="Metric tons" /></label><label data-supplier-field>Past export markets<input name="pastExportMarkets" placeholder="UAE, India, Netherlands" /></label><p class="phase-form-wide">Our trade team checks company records, export credentials, operating location, references, and supporting documents before verification.</p>';
  const descriptionField = form.querySelector('[name="description"]')?.closest('label');
  descriptionField?.before(companyFields);
  const updateCompanyFields = () => {
    companyFields.querySelectorAll('[data-supplier-field]').forEach((field) => {
      field.hidden = roleSelect?.value !== 'supplier';
      const input = field.querySelector('input');
      if (input?.name === 'exportRegistration') input.required = roleSelect?.value === 'supplier';
    });
  };
  roleSelect?.addEventListener('change', updateCompanyFields);
  updateCompanyFields();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    try {
      const data = await getJson('/api/businesses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(formData.entries())) });
      setText('[data-phase-success]', `${data.item.name} is registered and pending verification. Upload supporting documents below to speed up review.`);
      form.reset();
      const docsPanel = document.querySelector('[data-onboarding-docs-panel]');
      if (docsPanel && data.item?.id) {
        docsPanel.hidden = false;
        const profileLink = docsPanel.querySelector('[data-onboarding-profile-link]');
        if (profileLink) profileLink.setAttribute('href', `profile.html?business=${encodeURIComponent(data.item.id)}`);
        const loadDocs = async () => {
          const list = docsPanel.querySelector('[data-doc-list]');
          if (!list) return;
          try {
            const docRes = await getJson(`/api/documents?ownerType=company&ownerId=${encodeURIComponent(data.item.id)}`);
            list.innerHTML = renderDocumentItems(docRes.items, DOC_TYPE_LABELS);
          } catch (err) {
            list.innerHTML = `<div class="phase-empty">${escapePhaseHtml(err.message)}</div>`;
          }
        };
        bindDocUploadAndDelete(docsPanel, 'company', data.item.id, data.item.name || 'New company', loadDocs);
        await loadDocs();
        docsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (error) { setText('[data-phase-error]', error.message); }
  });
}

function setupProductListing() {
  const form = document.querySelector('[data-product-listing-form]');
  if (!form) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const keepExporter = form.elements.exporter?.value || '';
    const keepCountry = form.elements.country?.value || '';
    const keepId = form.elements.exporterBusinessId?.value || '';
    try {
      const data = await getJson('/api/marketplace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(formData.entries())) });
      form.reset();
      if (form.elements.exporterBusinessId) form.elements.exporterBusinessId.value = keepId;
      if (form.elements.exporter) form.elements.exporter.value = keepExporter;
      if (form.elements.country) form.elements.country.value = keepCountry;
      if (typeof window.reloadActiveBusinessProfile === 'function') {
        await window.reloadActiveBusinessProfile();
      }
      setText('[data-phase-success]', `${data.item.name} is now listed in the marketplace.`);
    } catch (error) { setText('[data-phase-error]', error.message); }
  });
}

function setupRfqCreation() {
  const form = document.querySelector('[data-rfq-creation-form]');
  if (!form) return;
  const params = new URLSearchParams(window.location.search);
  const requestedProduct = params.get('product');
  if (requestedProduct && form.elements.title) form.elements.title.value = requestedProduct;
  ['origin', 'destination', 'qty', 'targetPrice', 'currency', 'incoterm'].forEach((field) => {
    const val = params.get(field);
    if (val && form.elements[field]) form.elements[field].value = val;
  });

  // Load configurable catalog products for HS code and standard spec hints
  const hintBox = form.querySelector('[data-spec-hint]');
  const datalist = document.getElementById('catalogProductList');
  let catalogProducts = [];
  const updateSpecHint = () => {
    if (!hintBox || !form.elements.title) return;
    const val = String(form.elements.title.value || '').trim().toLowerCase();
    const match = val ? catalogProducts.find((p) => p.name.toLowerCase().includes(val) || val.includes(p.name.split(' ')[0].toLowerCase())) : null;
    if (!match) { hintBox.hidden = true; hintBox.innerHTML = ''; return; }
    const specLine = Object.entries(match.standardSpecs || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
    hintBox.hidden = false;
    hintBox.innerHTML = `<div><strong>${escapePhaseHtml(match.name)}</strong> <span>HS ${escapePhaseHtml(match.hsCode || '—')}</span><small>${escapePhaseHtml(specLine)}${match.defaultPackaging ? ` · ${escapePhaseHtml(match.defaultPackaging)}` : ''}</small></div><button type="button" class="phase-button phase-button-secondary" data-apply-spec-hint>Use standard specs</button>`;
    hintBox.querySelector('[data-apply-spec-hint]')?.addEventListener('click', () => {
      if (form.elements.grade && match.grades?.[0]) form.elements.grade.value = match.grades[0];
      if (form.elements.packaging && match.defaultPackaging) form.elements.packaging.value = match.defaultPackaging;
      if (form.elements.description && !form.elements.description.value.trim()) form.elements.description.value = specLine;
    });
  };
  getJson('/api/config').then((cfg) => {
    catalogProducts = Array.isArray(cfg.products) ? cfg.products : [];
    if (datalist) {
      datalist.innerHTML = catalogProducts.map((p) => `<option value="${escapePhaseHtml(p.name)}">HS ${escapePhaseHtml(p.hsCode || '')}</option>`).join('');
    }
    updateSpecHint();
  }).catch(() => {});
  form.elements.title?.addEventListener('input', updateSpecHint);
  form.elements.title?.addEventListener('change', updateSpecHint);

  const buyerSelect = form.querySelector('[name="buyerBusinessId"]');
  getJson('/api/businesses?role=buyer&status=verified').then((data) => {
    buyerSelect.innerHTML = '<option value="">Select verified buyer</option>';
    data.items.forEach((business) => {
      const option = document.createElement('option');
      option.value = business.id;
      option.textContent = `${business.name} · ${business.country}`;
      buyerSelect.append(option);
    });
    if (!data.items.length) buyerSelect.innerHTML = '<option value="">No verified buyers available</option>';
  }).catch((error) => {
    buyerSelect.innerHTML = '<option value="">Unable to load verified buyers</option>';
    setText('[data-phase-error]', error.message);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    try {
      const data = await getJson('/api/rfqs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(formData.entries())) });
      setText('[data-phase-success]', `Request ${data.item.id} submitted. Our trade team will review your specifications before matching verified exporters.`);
      form.reset();
      if (hintBox) hintBox.hidden = true;
      if (typeof window.refreshRfqBuyerView === 'function') await window.refreshRfqBuyerView();
    } catch (error) { setText('[data-phase-error]', error.message); }
  });
}

function renderBusinessCard(business) {
  const category = (business.categories[0] || '').toLowerCase();
  const image = category.includes('coffee') ? 'assets/coffee.jpg'
    : category.includes('cocoa') ? 'assets/cocoa.jpg'
      : category.includes('cashew') || category.includes('nuts') ? 'assets/cashew.jpg'
        : category.includes('avocado') || category.includes('produce') ? 'assets/avocado.jpg'
          : category.includes('sesame') ? 'assets/sesame.jpg'
            : category.includes('maize') || category.includes('corn') ? 'assets/maize.jpg'
              : category.includes('rice') ? 'assets/rice.jpg'
                : category.includes('pulse') || category.includes('bean') ? 'assets/pulses.jpg'
                  : 'assets/market.jpg';
  return `<a class="phase-business-card" href="company.html?business=${encodeURIComponent(business.id)}"><div class="phase-avatar phase-avatar-image"><img src="${image}" alt="${escapePhaseHtml(business.categories[0] || 'Agricultural trade')}" loading="lazy" referrerPolicy="no-referrer" /></div><div class="phase-business-info"><div class="phase-card-top"><strong>${escapePhaseHtml(business.name)}</strong><span class="phase-status phase-status-${escapePhaseHtml(business.verificationStatus)}">${escapePhaseHtml(business.verificationStatus)}</span></div><p>${escapePhaseHtml(business.role === 'supplier' ? 'Exporter' : 'Buyer')} · ${escapePhaseHtml(business.country)}</p><small>${escapePhaseHtml(business.categories.join(', '))}</small></div><span class="phase-business-link">View →</span></a>`;
}
function normalizeTradeStatus(status) {
  return ({ matched: 'quote_accepted', rfq: 'quote_accepted', qualified: 'contracting', shipped: 'in_transit', sourcing: 'matching', closed: 'cancelled' })[status] || status;
}

function renderOpportunityCard(item) {
  const status = normalizeTradeStatus(item.status);
  const label = { quote_accepted: 'Quote accepted', contracting: 'Contract and terms', inspection: 'Inspection', cargo_ready: 'Cargo ready', in_transit: 'In transit', arrived: 'At destination', delivered: 'Delivered', settled: 'Settled', matching: 'Back to matching', cancelled: 'Cancelled' }[status] || status;
  return `<article class="phase-opportunity-card" data-opportunity-id="${escapePhaseHtml(item.id)}"><div class="phase-card-top"><span class="phase-status phase-status-${escapePhaseHtml(status)}">${escapePhaseHtml(label)}</span><span class="phase-priority phase-priority-${escapePhaseHtml(item.priority)}">${escapePhaseHtml(item.priority)} priority</span></div><h3>${escapePhaseHtml(item.title)}</h3><p>${escapePhaseHtml(item.nextAction)}</p><div class="phase-card-bottom"><span>${escapePhaseHtml(item.updatedAt)}</span><strong>${escapePhaseHtml(item.value)}</strong></div></article>`;
}
function renderOpportunityRow(item) {
  const status = normalizeTradeStatus(item.status);
  const label = { quote_accepted: 'Quote accepted', contracting: 'Contract & terms', inspection: 'Inspection', cargo_ready: 'Cargo ready', in_transit: 'In transit', arrived: 'At destination', delivered: 'Delivered', settled: 'Settled', matching: 'Matching', cancelled: 'Cancelled' }[status] || status;
  return `<a class="phase-table-row" href="opportunities.html?opportunity=${encodeURIComponent(item.id)}"><span><strong>${escapePhaseHtml(item.title)}</strong><small>${escapePhaseHtml(item.nextAction)}</small></span><span class="phase-status phase-status-${escapePhaseHtml(status)}">${escapePhaseHtml(label)}</span><b>${escapePhaseHtml(item.value)}</b></a>`;
}
function renderProductRow(item) { return `<a class="phase-product-row" href="index.html#supply"><img src="${escapePhaseHtml(item.image)}" alt="${escapePhaseHtml(item.name)}" loading="lazy" referrerPolicy="no-referrer" /><span><strong>${escapePhaseHtml(item.name)}</strong><small>${escapePhaseHtml(item.exporter)} · ${escapePhaseHtml(item.country)}</small></span><b>USD ${Number(item.price).toLocaleString()} / MT</b></a>`; }

window.loadPhaseOpportunity = loadOpportunity;
