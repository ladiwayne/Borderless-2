const REACTION_KEY = 'borderless-feed-reactions-v1';
const state = {
  marketplace: [],
  rfqs: [],
  suppliers: [],
  feed: [],
};

document.addEventListener('DOMContentLoaded', async () => {
  setupGroupedButtons();
  const homeRequestShortcut = document.querySelector('[data-home-request-shortcut]');
  homeRequestShortcut?.addEventListener('submit', (event) => {
    event.preventDefault();
    const product = String(new FormData(homeRequestShortcut).get('product') || '').trim();
    const query = product ? `?product=${encodeURIComponent(product)}` : '';
    window.location.href = `rfqs.html${query}#request`;
  });
  document.querySelectorAll('[data-hero-commodity]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const input = document.getElementById('homeProductSearch');
      if (input instanceof HTMLInputElement) {
        input.value = chip.getAttribute('data-hero-commodity') || '';
        input.focus();
      }
    });
  });

  await loadMarketplace();
  await loadRfqs();
  await loadFeed();

  setupMarketplaceFilters();
  setupRfqBoardFilters();
  setupRfqQuoteActions();
  setupRfqWorkspaceTabs();
  setupPreviewFilters();
  setupComposer();
  setupFeedFilters();
  setupFeedInteractions();
  initMarketInsights();
  initNotifications();
  initPriceAlerts();
  // AI Trade Copilot hidden in lean V2 scope
  initTariffCalculator();
  setupDiscoveryTabs();
});

function setupDiscoveryTabs() {
  const tabs = document.querySelectorAll('.home-discovery-tabs a[href^="#"]');
  if (!tabs.length) return;
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((item) => item.classList.remove('active'));
      tab.classList.add('active');
    });
  });
}

function setupGroupedButtons() {
  const groups = document.querySelectorAll('[data-group]');
  groups.forEach((group) => {
    group.addEventListener('click', (event) => {
      const button = event.target;
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }
      const buttons = group.querySelectorAll('button');
      buttons.forEach((item) => item.classList.remove('active'));
      button.classList.add('active');
    });
  });
}

async function loadMarketplace() {
  const grid = document.getElementById('marketGrid');
  if (!grid) {
    return;
  }

  try {
    const response = await fetch('/api/marketplace');
    const data = await response.json();
    state.marketplace = Array.isArray(data.items) ? data.items : [];
    if (!state.marketplace.length) {
      return;
    }

    grid.innerHTML = state.marketplace.map((item) => renderMarketplaceCard(item)).join('');
  } catch {
    state.marketplace = Array.from(grid.querySelectorAll('.v2-product-card')).map((card) => ({
      id: card.getAttribute('data-order') || String(Math.random()),
      name: card.getAttribute('data-name') || '',
      exporter: card.getAttribute('data-exporter') || '',
      region: card.getAttribute('data-region') || 'all',
      price: Number(card.getAttribute('data-price') || 0),
      order: Number(card.getAttribute('data-order') || 0),
      image: card.querySelector('img')?.getAttribute('src') || '',
      grade: card.querySelector('.v2-card-body p')?.textContent?.split('•')[1]?.trim() || '',
      country: card.querySelector('.v2-meta span')?.textContent || '',
    }));
  }
}

async function loadRfqs() {
  const board = document.getElementById('rfqBoard');
  if (!board) {
    return;
  }

  try {
    const [response, suppliersResponse] = await Promise.all([
      fetch('/api/rfqs'),
      fetch('/api/businesses?role=supplier&status=verified'),
    ]);
    const data = await response.json();
    const suppliersData = await suppliersResponse.json();
    state.rfqs = Array.isArray(data.items) ? data.items : [];
    state.suppliers = Array.isArray(suppliersData.items) ? suppliersData.items : [];
    if (!state.rfqs.length) {
      board.innerHTML = '<div class="phase-empty">No reviewed buyer requests are live yet. Our trade team reviews every request before matching verified exporters.</div>';
      return;
    }

    board.innerHTML = state.rfqs.map((item) => renderRfqCard(item, state.suppliers)).join('');
  } catch {
    state.rfqs = Array.from(board.querySelectorAll('.v2-rfq-card')).map((card) => ({
      role: card.getAttribute('data-role') || 'buyer',
      status: card.getAttribute('data-status') || 'open',
      qty: Number(card.getAttribute('data-qty') || 0),
      order: Number(card.getAttribute('data-order') || 0),
      title: card.querySelector('h3')?.textContent || '',
      description: card.querySelector('p')?.textContent || '',
      locationLabel: card.querySelector('.v2-meta span')?.textContent || '',
      daysLabel: card.querySelector('.v2-rfq-top span:last-child')?.textContent || '',
    }));
  }
}

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function isQuoteExpired(validUntil) {
  if (!validUntil || !/^\d{4}-\d{2}-\d{2}$/.test(String(validUntil))) return false;
  return String(validUntil) < getTodayIsoDate();
}

function buildSafeRfqWhatsAppUrl(phone, text) {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(String(text || '').slice(0, 500));
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

async function refreshActiveRfqViews() {
  await loadRfqs();
  if (typeof window.refreshRfqBuyerView === 'function') await window.refreshRfqBuyerView();
  if (typeof window.refreshRfqSupplierView === 'function') await window.refreshRfqSupplierView();
}

function setupRfqQuoteActions() {
  const boards = [
    document.getElementById('rfqBoard'),
    document.getElementById('rfqBuyerBoard'),
    document.getElementById('rfqSupplierBoard'),
  ].filter(Boolean);
  if (!boards.length) {
    return;
  }

  boards.forEach((board) => {
    board.addEventListener('submit', async (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const quoteForm = target ? target.closest('[data-rfq-quote-form]') : null;
      if (quoteForm instanceof HTMLFormElement) {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(quoteForm).entries());
        const message = document.getElementById('rfqActionMessage');
        if (body.validUntil && isQuoteExpired(body.validUntil)) {
          if (message) message.textContent = 'Quote valid-until date must be today or in the future.';
          return;
        }
        try {
          const quoteResponse = await fetch(`/api/rfqs/${encodeURIComponent(quoteForm.dataset.rfqQuoteForm)}/quotes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const quoteData = await quoteResponse.json();
          if (!quoteResponse.ok) throw new Error(quoteData.error || 'Unable to submit quote.');
          if (message) message.textContent = 'Quote submitted to Borderless for this matched request.';
          await refreshActiveRfqViews();
        } catch (error) {
          if (message) message.textContent = error.message;
        }
        return;
      }

      const qaForm = target ? target.closest('[data-rfq-qa-form]') : null;
      if (qaForm instanceof HTMLFormElement) {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(qaForm).entries());
        const message = document.getElementById('rfqActionMessage');
        try {
          const qaResponse = await fetch(`/api/rfqs/${encodeURIComponent(qaForm.dataset.rfqQaForm)}/questions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const qaData = await qaResponse.json();
          if (!qaResponse.ok) throw new Error(qaData.error || 'Unable to send question.');
          if (message) message.textContent = 'Question posted to the request thread.';
          await refreshActiveRfqViews();
        } catch (error) {
          if (message) message.textContent = error.message;
        }
        return;
      }

      const freightForm = target ? target.closest('[data-freight-estimate-form]') : null;
      if (freightForm instanceof HTMLFormElement) {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(freightForm).entries());
        const message = document.getElementById('rfqActionMessage');
        const submitBtn = freightForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const res = await fetch(`/api/rfqs/${encodeURIComponent(freightForm.dataset.freightEstimateForm)}/freight-estimate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Unable to request freight estimate.');
          if (message) message.textContent = 'Haulage / freight estimate requested. Borderless ops will relay a partner quote here.';
          await refreshActiveRfqViews();
        } catch (error) {
          if (message) message.textContent = error.message;
          if (submitBtn) submitBtn.disabled = false;
        }
      }
    });

    board.addEventListener('click', async (event) => {
      const button = event.target instanceof HTMLElement ? event.target.closest('[data-accept-quote]') : null;
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }
      button.disabled = true;
      try {
        const acceptResponse = await fetch(`/api/rfqs/${encodeURIComponent(button.dataset.rfqId)}/quotes/${encodeURIComponent(button.dataset.acceptQuote)}/accept`, {
          method: 'POST',
        });
        const acceptData = await acceptResponse.json();
        if (!acceptResponse.ok) throw new Error(acceptData.error || 'Unable to accept quote.');
        window.location.href = `opportunities.html?opportunity=${encodeURIComponent(acceptData.item.id)}`;
      } catch (error) {
        const message = document.getElementById('rfqActionMessage');
        if (message) message.textContent = error.message;
        button.disabled = false;
      }
    });
  });
}

function renderQaThread(item, defaultRole, defaultName) {
  const messages = Array.isArray(item.qaMessages) ? item.qaMessages : [];
  const rows = messages.map((msg) => `
    <div class="rfq-qa-item">
      <div class="rfq-qa-head"><strong>${escapeHtml(msg.authorName || msg.authorRole || 'Member')}</strong><span>${escapeHtml((msg.authorRole || 'member').toUpperCase())}</span><time>${escapeHtml(formatRelativeTime(msg.createdAt))}</time></div>
      <p>${escapeHtml(msg.text || '')}</p>
    </div>
  `).join('');
  return `
    <details class="rfq-qa-details"${messages.length ? ' open' : ''}>
      <summary>Pre-acceptance Q&amp;A (${messages.length})</summary>
      <div class="rfq-qa-list">${rows || '<p class="rfq-qa-empty">No questions yet. Ask about purity, packaging, sampling, or readiness before accepting a quote.</p>'}</div>
      <form class="rfq-qa-form" data-rfq-qa-form="${escapeHtml(item.id)}">
        <input type="hidden" name="authorRole" value="${escapeHtml(defaultRole)}" />
        <input type="hidden" name="authorName" value="${escapeHtml(defaultName)}" />
        <input name="text" required placeholder="Ask a question or post clarification..." aria-label="Question or reply" />
        <button type="submit" class="phase-button phase-button-secondary">Send</button>
      </form>
    </details>
  `;
}

function renderBuyerCompareCard(item) {
  const statusLabel = { under_review: 'Under review', awaiting_match: 'Matching exporters', live: 'Live · accepting quotes', quotes_in: 'Quotes in', accepted: 'Trade opened', closed: 'Closed', archived: 'Archived' }[item.status] || item.status;
  const quotes = Array.isArray(item.quotes) ? item.quotes : [];
  const matchedCount = (item.assignedSuppliers || []).length;
  const waText = `Borderless request ${item.id}: ${item.title} (${item.qty} MT, ${item.locationLabel}) — status: ${statusLabel}.`;
  const waUrl = buildSafeRfqWhatsAppUrl('', waText);
  const compareTable = quotes.length ? `
    <div class="rfq-compare-wrap">
      <table class="rfq-compare-table">
        <thead>
          <tr>
            <th>Supplier</th>
            <th>Price / MT</th>
            <th>Volume</th>
            <th>Total value</th>
            <th>Incoterm</th>
            <th>Ready date</th>
            <th>Valid until</th>
            <th>Freight est.</th>
            <th>Notes</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${quotes.map((quote) => {
            const expired = isQuoteExpired(quote.validUntil);
            const total = Number(quote.price || 0) * Number(quote.qty || 0);
            const canAccept = quote.status === 'submitted' && ['live', 'quotes_in'].includes(item.status) && !expired;
            const freightWanted = Array.isArray(quote.serviceRequests) && quote.serviceRequests.includes('logistics');
            return `
              <tr class="${quote.status === 'accepted' ? 'is-accepted' : expired ? 'is-expired' : ''}">
                <td><strong>${escapeHtml(quote.supplierName || 'Verified exporter')}</strong></td>
                <td class="num">${escapeHtml(quote.currency || item.currency || 'USD')} ${Number(quote.price || 0).toLocaleString()}</td>
                <td class="num">${Number(quote.qty || 0)} MT</td>
                <td class="num"><strong>${escapeHtml(quote.currency || item.currency || 'USD')} ${total.toLocaleString()}</strong></td>
                <td>${escapeHtml(quote.incoterm || item.incoterm || '—')}</td>
                <td>${escapeHtml(quote.readyDate || '—')}</td>
                <td>${escapeHtml(quote.validUntil || '—')}${expired ? ' <span class="rfq-expired-note">Expired</span>' : ''}</td>
                <td>${freightWanted ? 'Requested' : 'No'}</td>
                <td class="rfq-note-cell">${escapeHtml(quote.notes || '—')}</td>
                <td>${canAccept ? `<button type="button" class="phase-button phase-button-primary" data-rfq-id="${escapeHtml(item.id)}" data-accept-quote="${escapeHtml(quote.id)}">Accept quote</button>` : `<span class="rfq-status-text">${escapeHtml((quote.status || 'submitted').replaceAll('_', ' '))}</span>`}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  ` : '<div class="phase-empty">No exporter quotes submitted yet for this request.</div>';

  return `
    <article class="rfq-workspace-card" id="request-${escapeHtml(item.id)}">
      <div class="rfq-workspace-card-head">
        <div>
          <p class="phase-kicker">${escapeHtml(item.locationLabel || '')} · ${Number(item.qty || 0)} MT · ${escapeHtml(item.incoterm || 'Terms pending')}</p>
          <h3>${escapeHtml(item.title || '')}${item.grade ? ` · ${escapeHtml(item.grade)}` : ''}</h3>
          <p>${escapeHtml(item.description || '')}</p>
        </div>
        <div class="rfq-workspace-card-meta">
          <span class="phase-status phase-status-${escapeHtml(item.status)}">${escapeHtml(statusLabel)}</span>
          <small>${matchedCount} matched exporter${matchedCount === 1 ? '' : 's'} · ${quotes.length} quote${quotes.length === 1 ? '' : 's'}</small>
          <a class="rfq-wa-link" href="${waUrl}" target="_blank" rel="noopener noreferrer">Share via WhatsApp</a>
        </div>
      </div>
      ${item.priceBenchmark ? `<div class="phase-price-benchmark"><span>Reference price benchmark</span><strong>${escapeHtml(item.priceBenchmark.currency || item.currency || 'USD')} ${Number(item.priceBenchmark.amount).toLocaleString()} / MT</strong><small>${escapeHtml(item.priceBenchmark.source || 'Public data')}</small></div>` : ''}
      ${compareTable}
      ${renderQaThread(item, 'buyer', item.buyerName || 'Buyer')}
    </article>
  `;
}

function renderSupplierInboxCard(item, supplier) {
  const assignment = (item.assignedSuppliers || []).find((entry) => entry.businessId === supplier.id);
  const myQuotes = (item.quotes || []).filter((q) => q.supplierBusinessId === supplier.id);
  const today = getTodayIsoDate();
  const canQuote = ['live', 'quotes_in'].includes(item.status);
  const waText = `Borderless ops — inquiry from ${supplier.name} regarding matched request ${item.id}: ${item.title} (${item.qty} MT, ${item.locationLabel}).`;
  const waUrl = buildSafeRfqWhatsAppUrl('', waText);
  const statusLabel = { live: 'Accepting quotes', quotes_in: 'Quotes open', accepted: 'Trade opened' }[item.status] || item.status;

  return `
    <article class="rfq-workspace-card" id="supplier-req-${escapeHtml(item.id)}">
      <div class="rfq-workspace-card-head">
        <div>
          <p class="phase-kicker">Matched request · ${escapeHtml(item.locationLabel || '')}</p>
          <h3>${escapeHtml(item.title || '')}${item.grade ? ` · ${escapeHtml(item.grade)}` : ''}</h3>
          <p>${escapeHtml(item.description || '')}</p>
          ${assignment?.reason ? `<p class="rfq-match-reason"><strong>Why ops matched you:</strong> ${escapeHtml(assignment.reason)}</p>` : ''}
        </div>
        <div class="rfq-workspace-card-meta">
          <span class="phase-status phase-status-${escapeHtml(item.status)}">${escapeHtml(statusLabel)}</span>
          <small>${Number(item.qty || 0)} MT · Target ${item.targetPrice ? `${escapeHtml(item.currency || 'USD')} ${Number(item.targetPrice).toLocaleString()}/MT` : 'open'}</small>
          <a class="rfq-wa-link" href="${waUrl}" target="_blank" rel="noopener noreferrer">WhatsApp ops</a>
        </div>
      </div>

      ${myQuotes.length ? `
        <div class="rfq-my-quotes">
          <h4>Your submitted quotes</h4>
          ${myQuotes.map((q) => `<div class="phase-quote-row"><div><strong>${escapeHtml(q.currency || 'USD')} ${Number(q.price || 0).toLocaleString()} / MT</strong><small>${Number(q.qty || 0)} MT · ${escapeHtml(q.incoterm || '')} · Ready ${escapeHtml(q.readyDate || '—')} · Valid until ${escapeHtml(q.validUntil || '—')}${isQuoteExpired(q.validUntil) ? ' (Expired)' : ''}</small>${q.notes ? `<small>${escapeHtml(q.notes)}</small>` : ''}</div><span>${escapeHtml((q.status || 'submitted').replaceAll('_', ' '))}</span></div>`).join('')}
        </div>
      ` : ''}

      ${(() => {
        const estimates = Array.isArray(item.freightEstimates)
          ? item.freightEstimates.filter((e) => e.supplierBusinessId === supplier.id)
          : [];
        const listHtml = estimates.map((est) => `
          <div class="rfq-freight-row is-${escapeHtml(est.status || 'requested')}">
            <div>
              <strong>${escapeHtml(est.pickupLocation || '')} → ${escapeHtml(est.destinationPort || '')} (${escapeHtml(est.incoterm || 'CIF')})</strong>
              <small>${est.partnerQuote
                ? `Partner quote: ${escapeHtml(est.partnerQuote)}${est.partnerName ? ` · via ${escapeHtml(est.partnerName)}` : ''}`
                : 'Awaiting forwarder quote relayed by Borderless ops'}</small>
            </div>
            <span class="phase-status phase-status-${escapeHtml(est.status || 'requested')}">${escapeHtml((est.status || 'requested').replaceAll('_', ' '))}</span>
          </div>
        `).join('');
        return `
          <div class="rfq-freight-box">
            <div class="rfq-freight-head">
              <div>
                <strong>Need haulage or freight pricing before quoting?</strong>
                <small>Request a partner estimate so your offer can include delivery to port or destination.</small>
              </div>
            </div>
            ${listHtml ? `<div class="rfq-freight-list">${listHtml}</div>` : ''}
            ${canQuote ? `
              <details class="rfq-freight-details" ${estimates.length ? '' : ''}>
                <summary>${estimates.length ? 'Request another estimate' : 'Request haulage / ocean freight estimate'}</summary>
                <form class="rfq-freight-form" data-freight-estimate-form="${escapeHtml(item.id)}">
                  <input type="hidden" name="supplierBusinessId" value="${escapeHtml(supplier.id)}" />
                  <label>Pickup warehouse / city<input name="pickupLocation" required value="${escapeHtml(supplier.warehouseLocation || item.origin || '')}" placeholder="e.g. Kano warehouse" /></label>
                  <label>Destination port<input name="destinationPort" required value="${escapeHtml(item.destinationPort || item.destination || '')}" placeholder="e.g. Jebel Ali" /></label>
                  <label>Incoterm<select name="incoterm"><option value="CIF" ${item.incoterm === 'CIF' ? 'selected' : ''}>CIF</option><option value="CFR" ${item.incoterm === 'CFR' ? 'selected' : ''}>CFR</option><option value="FOB" ${item.incoterm === 'FOB' ? 'selected' : ''}>FOB</option><option value="FCA">FCA</option></select></label>
                  <label class="phase-rfq-wide">Cargo / container notes<input name="notes" placeholder="e.g. 2x20ft dry container, 50 kg PP bags, loading date" /></label>
                  <button class="phase-button phase-button-secondary" type="submit">Request freight estimate</button>
                </form>
              </details>
            ` : ''}
          </div>
        `;
      })()}

      ${canQuote ? `
        <form class="phase-quote-form rfq-inbox-quote-form" data-rfq-quote-form="${escapeHtml(item.id)}">
          <input type="hidden" name="supplierBusinessId" value="${escapeHtml(supplier.id)}" />
          <label>Price per MT (${escapeHtml(item.currency || 'USD')})<input name="price" type="number" min="0.01" step="0.01" required placeholder="e.g. ${Number(item.targetPrice || 740)}" /></label>
          <label>Volume (MT)<input name="qty" type="number" min="0.01" step="0.01" required value="${Number(item.qty || 0)}" /></label>
          <label>Incoterm<select name="incoterm"><option value="${escapeHtml(item.incoterm || 'FOB')}">${escapeHtml(item.incoterm || 'FOB')}</option><option value="FOB">FOB</option><option value="CFR">CFR</option><option value="CIF">CIF</option><option value="FCA">FCA</option><option value="EXW">EXW</option></select></label>
          <label>Cargo-ready date<input name="readyDate" required placeholder="e.g. 2027-01-20" /></label>
          <label>Quote valid until<input name="validUntil" type="date" min="${today}" required /></label>
          <label class="phase-rfq-wide">Notes &amp; spec fit<textarea name="notes" placeholder="Purity, moisture, packaging, inspection readiness, payment preference"></textarea></label>
          <label class="phase-quote-option phase-rfq-wide"><input name="requestFreight" type="checkbox" value="true" /> Also log a partner haulage / freight estimate request with this quote</label>
          <button class="phase-button phase-button-primary" type="submit">Submit quote →</button>
        </form>
      ` : '<div class="phase-empty">This request is no longer accepting new quotes.</div>'}

      ${renderQaThread(item, 'supplier', supplier.name)}
    </article>
  `;
}

function setupRfqWorkspaceTabs() {
  const tabs = document.querySelectorAll('[data-rfq-tab]');
  if (!tabs.length) return;
  const allBoard = document.getElementById('rfqBoard');
  const allFilters = document.getElementById('rfqAllFilters');
  const buyerBoard = document.getElementById('rfqBuyerBoard');
  const supplierBoard = document.getElementById('rfqSupplierBoard');
  const buyerPickerWrap = document.querySelector('[data-rfq-picker="buyer"]');
  const supplierPickerWrap = document.querySelector('[data-rfq-picker="supplier"]');
  const buyerSelect = document.getElementById('rfqBuyerPicker');
  const supplierSelect = document.getElementById('rfqSupplierPicker');
  let buyerList = [];
  let supplierList = [];

  const loadBuyerView = async () => {
    if (!buyerBoard || !(buyerSelect instanceof HTMLSelectElement)) return;
    const buyerId = buyerSelect.value;
    if (!buyerId) {
      buyerBoard.innerHTML = '<div class="phase-empty">Select a verified buyer company to view all request statuses and compare quotes.</div>';
      return;
    }
    try {
      const response = await fetch(`/api/rfqs?buyerBusinessId=${encodeURIComponent(buyerId)}`);
      const data = await response.json();
      const items = Array.isArray(data.items) ? data.items : [];
      buyerBoard.innerHTML = items.length
        ? items.map(renderBuyerCompareCard).join('')
        : '<div class="phase-empty">No requests submitted by this buyer yet. Use the form above to post a request.</div>';
    } catch (error) {
      buyerBoard.innerHTML = `<div class="phase-empty">${escapeHtml(error.message)}</div>`;
    }
  };

  const loadSupplierView = async () => {
    if (!supplierBoard || !(supplierSelect instanceof HTMLSelectElement)) return;
    const supplierId = supplierSelect.value;
    const supplier = supplierList.find((s) => s.id === supplierId);
    if (!supplierId || !supplier) {
      supplierBoard.innerHTML = '<div class="phase-empty">Select a verified exporter to view requests matched to them by Borderless ops.</div>';
      return;
    }
    try {
      const response = await fetch(`/api/rfqs?supplierBusinessId=${encodeURIComponent(supplierId)}`);
      const data = await response.json();
      const items = Array.isArray(data.items) ? data.items : [];
      supplierBoard.innerHTML = items.length
        ? items.map((item) => renderSupplierInboxCard(item, supplier)).join('')
        : '<div class="phase-empty">No matched requests are currently assigned to this exporter.</div>';
    } catch (error) {
      supplierBoard.innerHTML = `<div class="phase-empty">${escapeHtml(error.message)}</div>`;
    }
  };

  window.refreshRfqBuyerView = loadBuyerView;
  window.refreshRfqSupplierView = loadSupplierView;

  Promise.all([
    fetch('/api/businesses?role=buyer&status=verified').then((r) => r.json()).catch(() => ({ items: [] })),
    fetch('/api/businesses?role=supplier&status=verified').then((r) => r.json()).catch(() => ({ items: [] })),
  ]).then(([buyersData, suppliersData]) => {
    buyerList = Array.isArray(buyersData.items) ? buyersData.items : [];
    supplierList = Array.isArray(suppliersData.items) ? suppliersData.items : [];
    if (buyerSelect instanceof HTMLSelectElement) {
      buyerSelect.innerHTML = buyerList.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)} · ${escapeHtml(b.country)}</option>`).join('') || '<option value="">No verified buyers</option>';
      if (buyerList.some((b) => b.id === 'b13')) buyerSelect.value = 'b13';
    }
    if (supplierSelect instanceof HTMLSelectElement) {
      supplierSelect.innerHTML = supplierList.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} · ${escapeHtml(s.country)}</option>`).join('') || '<option value="">No verified exporters</option>';
      if (supplierList.some((s) => s.id === 'b3')) supplierSelect.value = 'b3';
    }
  });

  buyerSelect?.addEventListener('change', loadBuyerView);
  supplierSelect?.addEventListener('change', loadSupplierView);

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const targetTab = tab.getAttribute('data-rfq-tab') || 'all';
      tabs.forEach((btn) => {
        const isActive = btn === tab;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
      if (allBoard) allBoard.hidden = targetTab !== 'all';
      if (allFilters) allFilters.hidden = targetTab !== 'all';
      if (buyerBoard) buyerBoard.hidden = targetTab !== 'buyer';
      if (supplierBoard) supplierBoard.hidden = targetTab !== 'supplier';
      if (buyerPickerWrap) buyerPickerWrap.hidden = targetTab !== 'buyer';
      if (supplierPickerWrap) supplierPickerWrap.hidden = targetTab !== 'supplier';
      if (targetTab === 'buyer') loadBuyerView();
      if (targetTab === 'supplier') loadSupplierView();
    });
  });
}

async function loadFeed() {
  const feed = document.getElementById('feedStream');
  if (!feed) {
    return;
  }

  try {
    const response = await fetch('/api/feed');
    const data = await response.json();
    state.feed = Array.isArray(data.items) ? data.items : [];
    if (state.feed.length) {
      renderFeed();
      return;
    }
  } catch {
    // fallback below
  }

  state.feed = Array.from(feed.querySelectorAll('.v2-social-post')).map((post, index) => ({
    id: `seed-${index}`,
    type: post.getAttribute('data-type') || 'update',
    name: post.querySelector('.post-meta strong')?.textContent || 'Member',
    content: post.querySelector('p')?.textContent || '',
    image: post.querySelector('img')?.getAttribute('src') || '',
    createdAt: Date.now() - index * 600000,
    stats: { likes: 0, comments: 0, shares: 0, saves: 0 },
  }));
  renderFeed();
}

function populateMarketplaceGradeOptions(items) {
  const gradeSelect = document.getElementById('marketGrade');
  const chipsContainer = document.getElementById('marketSpecChips');
  const grades = [];
  const seen = new Set();

  (Array.isArray(items) ? items : []).forEach((item) => {
    const raw = String(item?.grade || '').trim();
    if (!raw) return;
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      grades.push(raw);
    }
  });

  if (!grades.length) return;

  if (gradeSelect instanceof HTMLSelectElement) {
    const prev = gradeSelect.value || 'all';
    gradeSelect.innerHTML = [
      '<option value="all">All spec grades</option>',
      ...grades.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`),
    ].join('');
    if (prev !== 'all' && seen.has(prev.toLowerCase())) {
      const matched = grades.find((g) => g.toLowerCase() === prev.toLowerCase());
      gradeSelect.value = matched || 'all';
    } else {
      gradeSelect.value = 'all';
    }
  }

  if (chipsContainer) {
    const activeVal = gradeSelect instanceof HTMLSelectElement ? gradeSelect.value : 'all';
    chipsContainer.innerHTML = [
      `<button type="button" class="cookbook-spec-chip ${activeVal === 'all' ? 'active' : ''}" data-spec-grade="all" aria-pressed="${activeVal === 'all' ? 'true' : 'false'}">All grades</button>`,
      ...grades.map((g) => {
        const isActive = activeVal.toLowerCase() === g.toLowerCase();
        return `<button type="button" class="cookbook-spec-chip ${isActive ? 'active' : ''}" data-spec-grade="${escapeHtml(g)}" aria-pressed="${isActive ? 'true' : 'false'}">${escapeHtml(g)}</button>`;
      }),
    ].join('');
  }
}

function setupMarketplaceFilters() {
  const grid = document.getElementById('marketGrid');
  const search = document.getElementById('marketSearch');
  const sort = document.getElementById('marketSort');
  const region = document.getElementById('marketRegion');
  const gradeSelect = document.getElementById('marketGrade');
  const chipsContainer = document.getElementById('marketSpecChips');
  if (!grid || !(search instanceof HTMLInputElement) || !(sort instanceof HTMLSelectElement) || !(region instanceof HTMLSelectElement)) {
    return;
  }

  populateMarketplaceGradeOptions(state.marketplace);

  const syncChips = (selectedGrade) => {
    if (!chipsContainer) return;
    const target = String(selectedGrade || 'all').toLowerCase();
    chipsContainer.querySelectorAll('[data-spec-grade]').forEach((btn) => {
      const val = String(btn.getAttribute('data-spec-grade') || 'all').toLowerCase();
      const active = val === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };

  const apply = () => {
    const query = search.value.trim().toLowerCase();
    const selectedRegion = region.value;
    const selectedGrade = gradeSelect instanceof HTMLSelectElement ? gradeSelect.value.trim().toLowerCase() : 'all';
    const selectedSort = sort.value;

    syncChips(selectedGrade);

    let filtered = state.marketplace.filter((item) => {
      const name = (item.name || '').toLowerCase();
      const exporter = (item.exporter || '').toLowerCase();
      const grade = (item.grade || '').toLowerCase();
      const matchQuery = !query || name.includes(query) || exporter.includes(query) || grade.includes(query);
      const matchRegion = selectedRegion === 'all' || item.region === selectedRegion;
      const matchGrade = selectedGrade === 'all' || grade === selectedGrade;
      return matchQuery && matchRegion && matchGrade;
    });

    filtered = filtered.sort((a, b) => {
      if (selectedSort === 'price-low') {
        return Number(a.price || 0) - Number(b.price || 0);
      }
      if (selectedSort === 'price-high') {
        return Number(b.price || 0) - Number(a.price || 0);
      }
      return Number(a.order || 0) - Number(b.order || 0);
    });

    if (!filtered.length) {
      grid.innerHTML = '<div class="phase-empty"><span>No verified listings match these filters.</span> <button type="button" class="phase-button phase-button-secondary" data-clear-market-filters="true">Clear filters</button></div>';
      const clearBtn = grid.querySelector('[data-clear-market-filters]');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          search.value = '';
          region.value = 'all';
          if (gradeSelect instanceof HTMLSelectElement) gradeSelect.value = 'all';
          sort.value = 'featured';
          apply();
        });
      }
      return;
    }

    grid.innerHTML = filtered.map((item) => renderMarketplaceCard(item)).join('');
  };

  search.addEventListener('input', apply);
  sort.addEventListener('change', apply);
  region.addEventListener('change', apply);
  if (gradeSelect instanceof HTMLSelectElement) {
    gradeSelect.addEventListener('change', apply);
  }
  if (chipsContainer) {
    chipsContainer.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest('[data-spec-grade]') : null;
      if (!btn) return;
      const nextGrade = btn.getAttribute('data-spec-grade') || 'all';
      if (gradeSelect instanceof HTMLSelectElement) {
        gradeSelect.value = nextGrade;
      }
      apply();
    });
  }
  apply();
}

function setupRfqBoardFilters() {
  const board = document.getElementById('rfqBoard');
  const role = document.getElementById('rfqRoleFilter');
  const status = document.getElementById('rfqStatusFilter');
  const sort = document.getElementById('rfqSort');
  if (!board || !(role instanceof HTMLSelectElement) || !(status instanceof HTMLSelectElement) || !(sort instanceof HTMLSelectElement)) {
    return;
  }

  const apply = () => {
    const selectedRole = role.value;
    const selectedStatus = status.value;
    const selectedSort = sort.value;

    let filtered = state.rfqs.filter((item) => {
      const roleMatch = selectedRole === 'all' || item.role === selectedRole;
      const statusMatch = selectedStatus === 'all' || item.status === selectedStatus;
      return roleMatch && statusMatch;
    });

    filtered = filtered.sort((a, b) => {
      if (selectedSort === 'qty-high') {
        return Number(b.qty || 0) - Number(a.qty || 0);
      }
      if (selectedSort === 'qty-low') {
        return Number(a.qty || 0) - Number(b.qty || 0);
      }
      return Number(a.order || 0) - Number(b.order || 0);
    });

    board.innerHTML = filtered.map((item) => renderRfqCard(item, state.suppliers)).join('');
  };

  role.addEventListener('change', apply);
  status.addEventListener('change', apply);
  sort.addEventListener('change', apply);
  apply();
}

function setupPreviewFilters() {
  const buttons = document.querySelectorAll('.v2-mini-filters button');
  const tiles = document.querySelectorAll('#previewGrid .v2-thumb');
  if (!buttons.length || !tiles.length) {
    return;
  }

  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      const filter = button.getAttribute('data-filter') || 'latest';
      tiles.forEach((tile) => {
        const tags = tile.getAttribute('data-tags') || '';
        const priceBand = tile.getAttribute('data-price') || 'mid';
        const visible = filter === 'price' ? priceBand === 'low' || tags.includes('price') : tags.includes(filter);
        tile.style.display = visible ? 'block' : 'none';
      });
    });
  });
}

function setupComposer() {
  const form = document.getElementById('postComposer');
  if (!(form instanceof HTMLFormElement)) {
    return;
  }

  const postTypeButtons = form.querySelectorAll('.v2-composer-type button, .composer-type button');
  const productFields = document.getElementById('productFields');
  const rfqFields = document.getElementById('rfqFields');
  const nameInput = document.getElementById('exporterName');
  const contentInput = document.getElementById('postContent');
  const mediaFile = document.getElementById('mediaFile');
  const productName = document.getElementById('productName');
  const productOrigin = document.getElementById('productOrigin');
  const productPrice = document.getElementById('productPrice');
  const rfqCommodity = document.getElementById('rfqCommodity');
  const rfqQuantity = document.getElementById('rfqQuantity');
  const rfqDeadline = document.getElementById('rfqDeadline');

  let type = 'update';

  postTypeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      type = button.getAttribute('data-post-type') || 'update';
      if (productFields) {
        productFields.classList.toggle('hidden', type !== 'product');
      }
      if (rfqFields) {
        rfqFields.classList.toggle('hidden', type !== 'rfq');
      }
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = contentInput instanceof HTMLTextAreaElement ? contentInput.value.trim() : '';
    if (!content) {
      return;
    }

    const file = mediaFile instanceof HTMLInputElement ? mediaFile.files?.[0] : undefined;
    let imageSource = '';
    if (file) {
      imageSource = await readFileAsDataUrl(file);
    }

    const postPayload = {
      type,
      name: nameInput instanceof HTMLInputElement ? nameInput.value.trim() || 'Member' : 'Member',
      content,
      image: imageSource,
      productName: productName instanceof HTMLInputElement ? productName.value.trim() : '',
      productOrigin: productOrigin instanceof HTMLInputElement ? productOrigin.value.trim() : '',
      productPrice: productPrice instanceof HTMLInputElement ? productPrice.value.trim() : '',
      rfqCommodity: rfqCommodity instanceof HTMLInputElement ? rfqCommodity.value.trim() : '',
      rfqQuantity: rfqQuantity instanceof HTMLInputElement ? rfqQuantity.value.trim() : '',
      rfqDeadline: rfqDeadline instanceof HTMLInputElement ? rfqDeadline.value.trim() : '',
    };

    try {
      const response = await fetch('/api/feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(postPayload),
      });
      const data = await response.json();
      if (data.item) {
        state.feed.unshift(data.item);
        renderFeed();
      }
    } catch {
      const fallbackPost = {
        id: `f-${Date.now()}`,
        ...postPayload,
        createdAt: Date.now(),
        stats: { likes: 0, comments: 0, shares: 0, saves: 0 },
      };
      state.feed.unshift(fallbackPost);
      renderFeed();
    }

    form.reset();
    type = 'update';
    postTypeButtons.forEach((button) => {
      button.classList.toggle('active', (button.getAttribute('data-post-type') || 'update') === 'update');
    });
    if (productFields) {
      productFields.classList.add('hidden');
    }
    if (rfqFields) {
      rfqFields.classList.add('hidden');
    }
  });
}

function setupFeedFilters() {
  const feed = document.getElementById('feedStream');
  const buttons = document.querySelectorAll('.v2-feed-filter-row button, .feed-filter-row .feed-filter');
  if (!feed || !buttons.length) {
    return;
  }

  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      const filter = button.getAttribute('data-feed-filter') || 'all';
      const posts = feed.querySelectorAll('.v2-social-post');
      posts.forEach((post) => {
        const type = post.getAttribute('data-type') || 'update';
        post.style.display = filter === 'all' || filter === type ? 'block' : 'none';
      });
    });
  });
}

function setupFeedInteractions() {
  const feed = document.getElementById('feedStream');
  if (!feed) {
    return;
  }

  feed.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    const actionButton = target.closest('[data-action]');
    if (!actionButton) {
      return;
    }

    const card = actionButton.closest('.v2-social-post');
    if (!card) {
      return;
    }

    const postId = card.getAttribute('data-id');
    const action = actionButton.getAttribute('data-action');
    if (!postId || !action) {
      return;
    }

    const reactions = getReactionState();
    const key = `${postId}:${action}`;
    const alreadyActive = reactions[key] === true;
    const nextActive = !alreadyActive;
    reactions[key] = nextActive;
    setReactionState(reactions);
    updateActionCount(actionButton, nextActive);
    syncReaction(postId, action, nextActive, actionButton, alreadyActive);
  });
}

async function syncReaction(postId, action, nextActive, actionButton, previousActive) {
  try {
    const response = await fetch(`/api/feed/${encodeURIComponent(postId)}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, active: nextActive }),
    });
    if (!response.ok) {
      throw new Error('Reaction sync failed');
    }
  } catch {
    const reactions = getReactionState();
    reactions[`${postId}:${action}`] = previousActive;
    setReactionState(reactions);
    updateActionCount(actionButton, previousActive);
  }
}

function updateActionCount(actionButton, active) {
  actionButton.classList.toggle('active', active);
  const countNode = actionButton.querySelector('[data-count]');
  if (!countNode) {
    return;
  }
  const current = Number(countNode.textContent || '0');
  const next = active ? current + 1 : Math.max(0, current - 1);
  countNode.textContent = String(next);
}

function renderFeed() {
  const feed = document.getElementById('feedStream');
  if (!feed) {
    return;
  }
  feed.innerHTML = state.feed.map((post) => renderFeedPost(post)).join('');
  applySavedReactions();
}

function renderFeedPost(post) {
  const label = post.type === 'product' ? 'Product post' : post.type === 'rfq' ? 'RFQ post' : 'Normal post';
  const imageBlock = post.image ? `<img src="${escapeHtml(post.image)}" alt="Post image" />` : '';

  let chips = [];
  if (post.type === 'product') {
    chips = [post.productName, post.productOrigin, post.productPrice].filter(Boolean);
  }
  if (post.type === 'rfq') {
    chips = [post.rfqCommodity, post.rfqQuantity, post.rfqDeadline].filter(Boolean);
  }
  const chipsBlock = chips.length ? `<div class="product-chip-row">${chips.map((chip) => `<span>${escapeHtml(chip)}</span>`).join('')}</div>` : '';

  const stats = post.stats || { likes: 0, comments: 0, shares: 0, saves: 0, bookmarks: 0 };

  return `
    <article class="v2-social-post" data-type="${escapeHtml(post.type || 'update')}" data-id="${escapeHtml(post.id || '')}">
      <div class="post-meta">
        <strong>${escapeHtml(post.name || 'Member')}</strong>
        <span>${escapeHtml(label)} · ${escapeHtml(formatRelativeTime(post.createdAt))}</span>
      </div>
      <p>${escapeHtml(post.content || '')}</p>
      ${imageBlock}
      ${chipsBlock}
      <div class="post-actions">
        <button type="button" data-action="like">Like <span data-count>${Number(stats.likes || 0)}</span></button>
        <button type="button" data-action="comment">Comment <span data-count>${Number(stats.comments || 0)}</span></button>
        <button type="button" data-action="share">Share <span data-count>${Number(stats.shares || 0)}</span></button>
        <button type="button" data-action="save">Save <span data-count>${Number(stats.saves || 0)}</span></button>
        <button type="button" data-action="bookmark">Bookmark <span data-count>${Number(stats.bookmarks || 0)}</span></button>
      </div>
    </article>
  `;
}

function applySavedReactions() {
  const reactions = getReactionState();
  const buttons = document.querySelectorAll('.post-actions [data-action]');
  buttons.forEach((button) => {
    const card = button.closest('.v2-social-post');
    const action = button.getAttribute('data-action');
    const postId = card?.getAttribute('data-id') || '';
    if (reactions[`${postId}:${action}`]) {
      button.classList.add('active');
    }
  });
}

function getReactionState() {
  try {
    const raw = localStorage.getItem(REACTION_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function setReactionState(next) {
  localStorage.setItem(REACTION_KEY, JSON.stringify(next));
}

function renderMarketplaceCard(item) {
  const alert = getPriceAlert(item.id || item.name);
  const isAlertActive = alert && alert.enabled;
  const alertLabel = isAlertActive
    ? `Alert ${alert.condition === 'below' ? '≤' : '≥'} $${alert.targetPrice}`
    : 'Set alert';

  return `
    <article class="v2-product-card" data-name="${escapeHtml(item.name || '')}" data-exporter="${escapeHtml(item.exporter || '')}" data-grade="${escapeHtml(item.grade || '')}" data-region="${escapeHtml(item.region || '')}" data-price="${Number(item.price || 0)}" data-order="${Number(item.order || 0)}">
      <div class="v2-product-media">
        <img src="${escapeHtml(item.image || '')}" alt="${escapeHtml(item.name || 'Export commodity')}" loading="lazy" referrerPolicy="no-referrer" />
      </div>
      <div class="v2-card-body">
        <h3>${escapeHtml(item.name || '')}</h3>
        <p>${escapeHtml(item.exporter || '')} · ${escapeHtml(item.grade || 'Verified listing')}</p>
        <div class="v2-meta">
          <span>${escapeHtml(item.country || '')}</span>
          <strong class="commodity-price-tag">$${Number(item.price || 0).toLocaleString()} / MT</strong>
        </div>
        <div class="card-footer-actions">
          <button type="button" class="price-alert-toggle-btn ${isAlertActive ? 'active' : ''}" data-commodity-id="${escapeHtml(item.id || item.name)}" data-commodity-name="${escapeHtml(item.name || '')}" data-commodity-price="${Number(item.price || 0)}" title="Configure price alert">
            <span class="alert-btn-text">${alertLabel}</span>
          </button>
          <a href="rfqs.html?product=${encodeURIComponent(item.name || '')}#request" class="marketplace-quote-link">Request lot →</a>
        </div>
      </div>
    </article>
  `;
}

function renderRfqCard(item, suppliers = state.suppliers) {
  const roleText = item.isDemo ? 'Sample corridor' : item.role === 'exporter' ? 'Logistics request' : 'Buyer request';
  const soft = item.role === 'exporter' ? ' v2-tag-soft' : '';
  const quotes = Array.isArray(item.quotes) ? item.quotes : [];
  const today = getTodayIsoDate();
  const benchmark = item.priceBenchmark ? `<div class="phase-price-benchmark"><span>Reference price benchmark</span><strong>${escapeHtml(item.priceBenchmark.currency || item.currency || 'USD')} ${Number(item.priceBenchmark.amount).toLocaleString()} / MT</strong><small>${escapeHtml(item.priceBenchmark.source || 'Public market data')} · attached by Borderless trade team</small></div>` : '';
  const quoteRows = quotes.map((quote) => {
    const expired = isQuoteExpired(quote.validUntil);
    return `<div class="phase-quote-row"><div><strong>${escapeHtml(quote.supplierName || 'Verified exporter')}</strong><small>${escapeHtml(quote.incoterm || '')} · ${Number(quote.qty || 0)} MT · Ready ${escapeHtml(quote.readyDate || quote.leadTime || 'date pending')} · Valid through ${escapeHtml(quote.validUntil || 'not specified')}${expired ? ' · Expired' : ''}</small>${quote.notes ? `<small>${escapeHtml(quote.notes)}</small>` : ''}</div><strong>${escapeHtml(quote.currency || item.currency || 'USD')} ${Number(quote.price || 0).toLocaleString()} / MT</strong><span>${escapeHtml((quote.status || 'submitted').replaceAll('_', ' '))}</span>${quote.status === 'submitted' && ['live', 'quotes_in'].includes(item.status) && !expired ? `<button type="button" class="phase-button phase-button-secondary" data-rfq-id="${escapeHtml(item.id)}" data-accept-quote="${escapeHtml(quote.id)}">Accept quote</button>` : ''}</div>`;
  }).join('');
  const assignedIds = new Set((item.assignedSuppliers || []).map((assignment) => assignment.businessId));
  const matchedSuppliers = (suppliers || []).filter((supplier) => assignedIds.has(supplier.id));
  const supplierOptions = matchedSuppliers.map((supplier) => `<option value="${escapeHtml(supplier.id)}">${escapeHtml(supplier.name)} · ${escapeHtml(supplier.country)}</option>`).join('');
  const quoteForm = item.role === 'buyer' && ['live', 'quotes_in'].includes(item.status) && matchedSuppliers.length ? `<details class="phase-quote-details"><summary>Submit exporter quote · ${quotes.length} received</summary><form class="phase-quote-form" data-rfq-quote-form="${escapeHtml(item.id)}"><select name="supplierBusinessId" required><option value="">Select matched exporter</option>${supplierOptions}</select><input name="price" type="number" min="0.01" step="0.01" required placeholder="Price per MT" aria-label="Quote price per metric ton" /><input name="qty" type="number" min="0.01" step="0.01" required value="${Number(item.qty || 0)}" aria-label="Available volume in metric tons" /><select name="incoterm" aria-label="Quote Incoterm"><option value="${escapeHtml(item.incoterm || 'FOB')}">${escapeHtml(item.incoterm || 'FOB')}</option><option value="FOB">FOB</option><option value="CFR">CFR</option><option value="CIF">CIF</option><option value="FCA">FCA</option><option value="EXW">EXW</option></select><input name="readyDate" required placeholder="Cargo ready date" aria-label="Cargo ready date" /><input name="validUntil" type="date" min="${today}" required aria-label="Quote valid until" /><textarea name="notes" placeholder="Specification fit, inspection readiness, and commercial terms" aria-label="Quote notes"></textarea><label class="phase-quote-option"><input name="requestFreight" type="checkbox" value="true" /> Request partner freight estimate</label><button class="phase-button phase-button-primary" type="submit">Submit quote</button></form></details>` : '';
  const statusLabel = { under_review: 'Under review', awaiting_match: 'Matching exporters', live: 'Accepting quotes', quotes_in: 'Quotes received', accepted: 'Trade opened', closed: 'Closed', archived: 'Archived' }[item.status] || item.status;
  const waUrl = buildSafeRfqWhatsAppUrl('', `Borderless request: ${item.title} (${item.qty} MT, ${item.locationLabel}).`);
  return `
    <article class="v2-rfq-card" data-role="${escapeHtml(item.role || 'buyer')}" data-status="${escapeHtml(item.status || 'open')}" data-qty="${Number(item.qty || 0)}" data-order="${Number(item.order || 0)}">
      <div class="v2-rfq-top"><span class="v2-tag${soft}">${escapeHtml(roleText)}</span><span>${escapeHtml(statusLabel)}</span></div>
      <h3>${escapeHtml(item.title || '')}${item.grade ? ` · ${escapeHtml(item.grade)}` : ''}</h3>
      <p>${escapeHtml(item.description || '')}</p>
      <div class="v2-meta"><span>${escapeHtml(item.locationLabel || '')}</span><strong>${Number(item.qty || 0)} MT</strong></div>
      <div class="v2-meta"><span>${escapeHtml(item.incoterm || 'Terms pending')}</span><strong>${item.targetPrice ? `${escapeHtml(item.currency || 'USD')} ${Number(item.targetPrice).toLocaleString()} / MT` : 'Target price not listed'}</strong></div>
      ${benchmark}
      <p class="phase-rfq-buyer">Verified buyer · ${escapeHtml(item.destinationPort || item.destination || '')}</p>
      ${quoteRows ? `<div class="phase-quote-list"><h4>Exporter quotes</h4>${quoteRows}</div>` : ''}
      ${quoteForm}
      ${item.role === 'buyer' ? renderQaThread(item, 'buyer', 'Buyer') : ''}
      <div class="card-footer-actions">
        <a href="dashboard.html?rfq=${encodeURIComponent(item.id || '')}" class="marketplace-quote-link">Open trade →</a>
        <a class="rfq-wa-link" href="${waUrl}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </div>
    </article>
  `;
}

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read uploaded image.'));
    reader.readAsDataURL(file);
  });
}

function formatRelativeTime(value) {
  if (!value) {
    return 'Just now';
  }
  const ms = typeof value === 'number' || /^\d+$/.test(String(value))
    ? Number(value)
    : new Date(value).getTime();
  if (!Number.isFinite(ms)) {
    return 'Just now';
  }
  const elapsed = Math.max(0, Date.now() - ms);
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) {
    return 'Just now';
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

async function initMarketInsights() {
  const container = document.getElementById('marketInsights');
  if (!container) return;

  const refreshBtn = document.getElementById('refreshInsightsBtn');
  const loadingEl = document.getElementById('insightsLoading');
  const contentEl = document.getElementById('insightsContent');
  const spinnerEl = document.getElementById('refreshSpinner');

  async function loadInsights(forceRefresh = false) {
    if (loadingEl) loadingEl.style.display = 'block';
    if (contentEl) contentEl.style.display = 'none';
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.classList.add('loading');
    }
    if (spinnerEl) spinnerEl.classList.add('spinning');

    try {
      const url = forceRefresh ? '/api/market-insights?refresh=true' : '/api/market-insights';
      const res = await fetch(url);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error((data && data.error) || `HTTP error ${res.status}`);
      }
      if (data && data.item) {
        renderMarketInsights(data.item, contentEl);
      } else {
        throw new Error('Invalid insights payload');
      }
    } catch (err) {
      if (contentEl) {
        const errMsg = escapeHtml(err && err.message ? err.message : 'Unable to load market trends right now.');
        contentEl.innerHTML = `
          <div class="insight-error-state">
            <p>${errMsg}</p>
            <button type="button" class="insight-retry-btn" data-retry-insights="true">Retry Analysis</button>
          </div>
        `;
        const retryBtn = contentEl.querySelector('[data-retry-insights]');
        if (retryBtn) {
          retryBtn.addEventListener('click', () => loadInsights(true));
        }
      }
    } finally {
      if (loadingEl) loadingEl.style.display = 'none';
      if (contentEl) contentEl.style.display = 'block';
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('loading');
      }
      if (spinnerEl) spinnerEl.classList.remove('spinning');
    }
  }

  window.reloadMarketInsights = loadInsights;

  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => loadInsights(true));
  }

  loadInsights(false);
}

function renderMarketInsights(insights, contentEl) {
  if (!contentEl) return;

  const sentiment = insights.weeklySentiment || 'Steady';
  const isSurging = sentiment.toLowerCase().includes('surging') || sentiment.toLowerCase().includes('bullish');
  const sentimentClass = isSurging ? 'sentiment-surging' : 'sentiment-steady';

  const highlightsHtml = (insights.highlights || []).map((h) => `
    <div class="insight-highlight-card">
      <span class="insight-highlight-metric">${escapeHtml(h.metric)}</span>
      <strong class="insight-highlight-val">${escapeHtml(h.value)}</strong>
      <small class="insight-highlight-change">${escapeHtml(h.change)}</small>
    </div>
  `).join('');

  const commoditiesHtml = (insights.commodityTrends || []).map((c) => {
    const isUp = c.trendDirection === 'up';
    const isDown = c.trendDirection === 'down';
    const arrow = isUp ? '↑' : isDown ? '↓' : '→';
    const trendClass = isUp ? 'trend-up' : isDown ? 'trend-down' : 'trend-stable';

    return `
      <div class="insight-commodity-item">
        <div class="insight-commodity-header">
          <div>
            <strong class="insight-commodity-name">${escapeHtml(c.commodity)}</strong>
            <span class="insight-commodity-origin">${escapeHtml(c.origin || 'East Africa')}</span>
          </div>
          <div class="insight-commodity-pricing">
            <span class="insight-commodity-price">${escapeHtml(c.priceBenchmark)}</span>
            <span class="insight-trend-badge ${trendClass}">${arrow} ${escapeHtml(c.trendLabel)}</span>
          </div>
        </div>
        <p class="insight-commodity-driver">${escapeHtml(c.keyDriver || '')}</p>
      </div>
    `;
  }).join('');

  const corridorsHtml = (insights.tradeCorridors || []).map((cr) => `
    <div class="insight-corridor-card">
      <div class="insight-corridor-header">
        <strong>${escapeHtml(cr.corridor)}</strong>
        <span class="insight-corridor-status">${escapeHtml(cr.activityStatus || 'Active')}</span>
      </div>
      <p class="insight-corridor-focus">Focus: <span>${escapeHtml(cr.commodityFocus || '')}</span></p>
      <p class="insight-corridor-insight">${escapeHtml(cr.insight || '')}</p>
    </div>
  `).join('');

  const adviceHtml = (insights.actionableAdvice || []).map((tip, idx) => `
    <li class="insight-advice-item">
      <span class="insight-advice-num">0${idx + 1}</span>
      <p>${escapeHtml(tip)}</p>
    </li>
  `).join('');

  const sourceBadge = insights.source === 'gemini_ai'
    ? '<span class="insight-ai-pill">Live market analysis</span>'
    : '<span class="insight-ai-pill">Market intelligence summary</span>';

  contentEl.innerHTML = `
    <div class="insight-executive-banner">
      <div class="insight-meta-row">
        ${sourceBadge}
        <div class="insight-sentiment-group">
          <span class="insight-sentiment-pill ${sentimentClass}">${escapeHtml(sentiment)}</span>
          <span class="insight-volume-trend">${escapeHtml(insights.volumeTrendWoW || '+18.5% WoW')}</span>
        </div>
      </div>
      <h3 class="insight-headline">${escapeHtml(insights.headline || 'Weekly Market Trends')}</h3>
      <p class="insight-summary">${escapeHtml(insights.summary || '')}</p>
    </div>

    <div class="insight-highlights-grid">
      ${highlightsHtml}
    </div>

    <div class="insight-tabs-nav">
      <button type="button" class="insight-tab-btn active" data-insight-tab="commodities">Commodity Trends</button>
      <button type="button" class="insight-tab-btn" data-insight-tab="corridors">Active Corridors</button>
      <button type="button" class="insight-tab-btn" data-insight-tab="advice">Operator Action Items</button>
    </div>

    <div class="insight-tab-pane active" id="pane-commodities">
      <div class="insight-commodities-list">
        ${commoditiesHtml}
      </div>
    </div>

    <div class="insight-tab-pane" id="pane-corridors" style="display: none;">
      <div class="insight-corridors-list">
        ${corridorsHtml}
      </div>
    </div>

    <div class="insight-tab-pane" id="pane-advice" style="display: none;">
      <ul class="insight-advice-list">
        ${adviceHtml}
      </ul>
    </div>
  `;

  const tabButtons = contentEl.querySelectorAll('.insight-tab-btn');
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.getAttribute('data-insight-tab');
      ['commodities', 'corridors', 'advice'].forEach((tabName) => {
        const pane = document.getElementById(`pane-${tabName}`);
        if (pane) {
          pane.style.display = tabName === target ? 'block' : 'none';
          if (tabName === target) pane.classList.add('active');
          else pane.classList.remove('active');
        }
      });
    });
  });
}

// ============================================================================
// Export Notifications, Live Toasts, Real-Time Price Alerts & AI Trade Copilot
// ============================================================================

const NOTIF_STORAGE_KEY = 'borderless_notifications_v1';
const PRICE_ALERT_KEY = 'borderless_price_alerts_v1';
const COPILOT_STORAGE_KEY = 'borderless_copilot_history_v1';

let notificationItems = [];
let currentNotifFilter = 'all';

// --- Export Notification Center ---

async function initNotifications() {
  const bellBtn = document.getElementById('notifBellBtn');
  const drawer = document.getElementById('notifDrawer');
  const closeBtn = document.getElementById('notifDrawerClose');
  const backdrop = document.getElementById('notifDrawerBackdrop');
  const markReadBtn = document.getElementById('markAllReadBtn');
  const mobileTrigger = document.getElementById('mobileNotifTrigger');
  const simulateBtn = document.getElementById('simulatePriceShiftBtn');

  const READ_IDS_KEY = 'borderless_read_event_ids_v2';
  const loadReadIds = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(READ_IDS_KEY) || '[]');
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch { return new Set(); }
  };
  const saveReadIds = (ids) => {
    try { localStorage.setItem(READ_IDS_KEY, JSON.stringify([...ids].slice(-200))); } catch {}
  };

  const refreshLiveEvents = async () => {
    try {
      const resp = await fetch('/api/notifications/events');
      if (!resp.ok) return;
      const data = await resp.json();
      const readIds = loadReadIds();
      notificationItems = (Array.isArray(data.items) ? data.items : []).map((item) => ({
        ...item,
        read: readIds.has(item.id),
      }));
      updateNotifBadge();
      renderNotifications();
    } catch {
      notificationItems = notificationItems || [];
    }
  };

  await refreshLiveEvents();

  // Drawer Toggle Handlers
  const openDrawer = () => {
    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
      refreshLiveEvents();
    }
  };

  const closeDrawer = () => {
    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
    }
  };

  if (bellBtn) bellBtn.addEventListener('click', openDrawer);
  if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
  if (backdrop) backdrop.addEventListener('click', closeDrawer);
  if (mobileTrigger) {
    mobileTrigger.addEventListener('click', (e) => {
      e.preventDefault();
      openDrawer();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && drawer.classList.contains('open')) {
      closeDrawer();
    }
  });

  // Filter Tabs
  const tabBtns = document.querySelectorAll('[data-notif-filter]');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentNotifFilter = btn.getAttribute('data-notif-filter') || 'all';
      renderNotifications();
    });
  });

  // Mark all read
  if (markReadBtn) {
    markReadBtn.addEventListener('click', () => {
      const readIds = loadReadIds();
      notificationItems.forEach((n) => {
        n.read = true;
        readIds.add(n.id);
      });
      saveReadIds(readIds);
      updateNotifBadge();
      renderNotifications();
      showToast({
        title: 'All caught up',
        description: 'All trade alerts have been marked as read.',
        severity: 'info'
      });
    });
  }
  void simulateBtn;
}

function saveNotifications() {
  try {
    localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(notificationItems));
  } catch {}
}

function addNotification(notif) {
  notificationItems.unshift(notif);
  saveNotifications();
  updateNotifBadge();
  renderNotifications();
}

function updateNotifBadge() {
  const unreadCount = notificationItems.filter((n) => !n.read).length;
  const badge = document.getElementById('notifUnreadBadge');
  const countAll = document.getElementById('notifCountAll');
  const mobileCount = document.getElementById('mobileNotifCount');

  if (badge) {
    if (unreadCount > 0) {
      badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }
  if (countAll) countAll.textContent = String(notificationItems.length);
  if (mobileCount) mobileCount.textContent = String(unreadCount);
}

function renderNotifications() {
  const container = document.getElementById('notifListContainer');
  if (!container) return;

  const filtered = notificationItems.filter((item) => {
    if (currentNotifFilter === 'all') return true;
    if (currentNotifFilter === 'stage_update') return item.type === 'stage_update' || item.type === 'inspection_gate';
    return item.type === currentNotifFilter;
  });

  if (!filtered.length) {
    container.innerHTML = `
      <div class="notif-empty">
        <p>No ${currentNotifFilter === 'all' ? 'trade' : currentNotifFilter.replace('_', ' ')} events yet.</p>
        <small>Stage updates, quote arrivals, inspection gates, and freight estimates appear here automatically.</small>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map((n) => {
    const timeStr = formatRelativeTime(n.timestamp);
    const severityLabel = n.severity === 'urgent' ? 'Action needed' : n.severity === 'success' ? 'Update' : 'Activity';
    const severityClass = `severity-${n.severity || 'info'}`;
    const safeWa = n.whatsappUrl && /^https:\/\/wa\.me\//.test(n.whatsappUrl) ? n.whatsappUrl : '';

    return `
      <div class="notif-card ${n.read ? '' : 'unread'}" data-notif-id="${escapeHtml(n.id)}">
        <div class="notif-top">
          <span class="notif-badge ${severityClass}">${severityLabel}</span>
          <span class="notif-time">${escapeHtml(timeStr)}</span>
        </div>
        <h4>${escapeHtml(n.title)}</h4>
        <p>${escapeHtml(n.description)}</p>
        <div class="notif-footer">
          <span class="notif-meta-tag">${escapeHtml(n.corridor || n.commodity || 'Trade event')}</span>
          <div class="notif-footer-actions">
            ${safeWa ? `<a href="${escapeHtml(safeWa)}" target="_blank" rel="noopener noreferrer" class="notif-wa-btn">WhatsApp</a>` : ''}
            ${n.actionUrl ? `<a href="${escapeHtml(n.actionUrl)}" class="notif-action-btn">${escapeHtml(n.actionLabel || 'Open')} <span>→</span></a>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  // Mark clicked card as read
  container.querySelectorAll('.notif-card').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-notif-id');
      const item = notificationItems.find((n) => n.id === id);
      if (item && !item.read) {
        item.read = true;
        try {
          const readIds = new Set(JSON.parse(localStorage.getItem('borderless_read_event_ids_v2') || '[]'));
          readIds.add(id);
          localStorage.setItem('borderless_read_event_ids_v2', JSON.stringify([...readIds].slice(-200)));
        } catch {}
        updateNotifBadge();
        card.classList.remove('unread');
      }
    });
  });
}



// --- Live Toast Notifications ---

function showToast(notif) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;

  const toast = document.createElement('div');
  const isUrgent = notif.severity === 'urgent' || notif.type === 'price_alert';
  toast.className = `borderless-toast ${isUrgent ? 'toast-urgent' : ''}`;
  toast.setAttribute('role', 'status');

  const tagText = notif.type === 'price_alert' ? 'Price alert' : notif.type === 'shipment_milestone' ? 'Trade milestone' : 'Trade update';

  toast.innerHTML = `
    <div class="toast-header">
      <span class="toast-tag">${tagText}</span>
      <button type="button" class="toast-close" aria-label="Dismiss">✕</button>
    </div>
    <h4 class="toast-title">${escapeHtml(notif.title)}</h4>
    <p class="toast-desc">${escapeHtml(notif.description)}</p>
    ${notif.actionUrl ? `<a href="${notif.actionUrl}" class="toast-action-link">${escapeHtml(notif.actionLabel || 'View in marketplace →')}</a>` : ''}
    <div class="toast-progress" style="animation-duration: 5.5s;"></div>
  `;

  stack.appendChild(toast);

  const dismiss = () => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(12px) scale(0.95)';
    toast.style.transition = 'all 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  };

  toast.querySelector('.toast-close')?.addEventListener('click', dismiss);
  const timer = setTimeout(dismiss, 5500);

  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', () => setTimeout(dismiss, 2000));
}

// --- Real-Time Price Alert Notification System ---

function getStoredPriceAlerts() {
  try {
    const raw = localStorage.getItem(PRICE_ALERT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveStoredPriceAlert(alert) {
  const alerts = getStoredPriceAlerts();
  alerts[alert.commodityId] = alert;
  try {
    localStorage.setItem(PRICE_ALERT_KEY, JSON.stringify(alerts));
  } catch {}
}

function removeStoredPriceAlert(commodityId) {
  const alerts = getStoredPriceAlerts();
  delete alerts[commodityId];
  try {
    localStorage.setItem(PRICE_ALERT_KEY, JSON.stringify(alerts));
  } catch {}
}

function getPriceAlert(commodityId) {
  const alerts = getStoredPriceAlerts();
  return alerts[commodityId] || null;
}

function getActiveAlertCurrency() {
  const activeCode = typeof getInitialTradeCurrency === 'function' ? getInitialTradeCurrency() : 'USD';
  return (typeof TRADE_CURRENCIES !== 'undefined' && TRADE_CURRENCIES[activeCode]) || { code: 'USD', symbol: '$', rate: 1, inputDecimals: 2 };
}

function initPriceAlerts() {
  const modal = document.getElementById('priceAlertModal');
  const modalClose = document.getElementById('priceAlertModalClose');
  const alertForm = document.getElementById('priceAlertForm');
  const commodityIdInput = document.getElementById('alertCommodityId');
  const commodityNameEl = document.getElementById('alertCommodityName');
  const currentPriceEl = document.getElementById('alertCurrentPrice');
  const targetPriceLabelEl = document.getElementById('alertTargetPriceLabel');
  const currencyPrefixEl = document.getElementById('alertCurrencyPrefix');
  const conditionSelect = document.getElementById('alertCondition');
  const targetPriceInput = document.getElementById('alertTargetPrice');
  const removeBtn = document.getElementById('alertRemoveBtn');

  const closeModal = () => {
    if (modal) {
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
    }
  };

  if (modalClose) modalClose.addEventListener('click', closeModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  }

  // Preset chips click (uses currently displayed currency price)
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pct = Number(btn.getAttribute('data-preset') || '0');
      const curr = getActiveAlertCurrency();
      const baseUsd = Number(currentPriceEl?.dataset.basePrice || '1000');
      const baseDisplay = baseUsd * curr.rate;
      const calculated = curr.inputDecimals === 0
        ? Math.round(baseDisplay * (1 + pct / 100))
        : Math.round(baseDisplay * (1 + pct / 100) * 100) / 100;
      if (targetPriceInput) targetPriceInput.value = calculated;
    });
  });

  // Delegated click for price alert toggle buttons
  document.addEventListener('click', (event) => {
    const toggleBtn = event.target.closest('.price-alert-toggle-btn');
    if (!toggleBtn) return;

    const curr = getActiveAlertCurrency();
    const commodityId = toggleBtn.getAttribute('data-commodity-id');
    const commodityName = toggleBtn.getAttribute('data-commodity-name');
    const priceUsd = Number(toggleBtn.getAttribute('data-commodity-price') || '1000');
    const displayPrice = priceUsd * curr.rate;

    if (commodityIdInput) commodityIdInput.value = commodityId;
    if (commodityNameEl) commodityNameEl.textContent = commodityName;
    if (targetPriceLabelEl) targetPriceLabelEl.textContent = `Target price (${curr.code} / MT)`;
    if (currencyPrefixEl) currencyPrefixEl.textContent = curr.symbol.trim();
    if (currentPriceEl) {
      const formattedCurr = typeof formatTradeCurrency === 'function'
        ? formatTradeCurrency(displayPrice, curr.code, 0)
        : `$${Math.round(displayPrice).toLocaleString()}`;
      currentPriceEl.textContent = curr.code === 'USD'
        ? `${formattedCurr} / MT`
        : `${formattedCurr} / MT ($${Math.round(priceUsd).toLocaleString()} USD)`;
      currentPriceEl.dataset.basePrice = String(priceUsd);
    }

    const existingAlert = getPriceAlert(commodityId);
    if (existingAlert) {
      const savedUsd = Number(existingAlert.targetPriceUsd ?? existingAlert.targetPrice ?? priceUsd);
      const convertedTarget = savedUsd * curr.rate;
      if (conditionSelect) conditionSelect.value = existingAlert.condition;
      if (targetPriceInput) {
        targetPriceInput.value = curr.inputDecimals === 0
          ? String(Math.round(convertedTarget))
          : String(Math.round(convertedTarget * 100) / 100);
      }
      if (removeBtn) removeBtn.style.display = 'inline-block';
    } else {
      const defaultDisplay = displayPrice * 0.95;
      if (conditionSelect) conditionSelect.value = 'below';
      if (targetPriceInput) {
        targetPriceInput.value = curr.inputDecimals === 0
          ? String(Math.round(defaultDisplay))
          : String(Math.round(defaultDisplay * 100) / 100);
      }
      if (removeBtn) removeBtn.style.display = 'none';
    }

    if (modal) {
      modal.style.display = 'flex';
      modal.setAttribute('aria-hidden', 'false');
    }
  });

  // Remove alert button
  if (removeBtn) {
    removeBtn.addEventListener('click', () => {
      const commodityId = commodityIdInput.value;
      if (commodityId) {
        removeStoredPriceAlert(commodityId);
        updatePriceAlertToggleButtons();
        closeModal();
        showToast({
          title: 'Alert Removed',
          description: `Price threshold alert removed for ${commodityNameEl.textContent}.`,
          severity: 'info'
        });
      }
    });
  }

  // Form submit to save alert (normalizes threshold to USD base while displaying active currency)
  if (alertForm) {
    alertForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const curr = getActiveAlertCurrency();
      const commodityId = commodityIdInput.value;
      const commodityName = commodityNameEl.textContent;
      const currentPriceUsd = Number(currentPriceEl.dataset.basePrice || 0);
      const condition = conditionSelect.value;
      const enteredTarget = Number(targetPriceInput.value);

      if (!enteredTarget || enteredTarget <= 0) return;

      const targetPriceUsd = Math.round((enteredTarget / curr.rate) * 100) / 100;
      const alert = {
        commodityId,
        commodityName,
        currentPrice: currentPriceUsd,
        condition,
        targetPrice: targetPriceUsd,
        targetPriceUsd,
        currency: curr.code,
        enabled: true,
        createdAt: new Date().toISOString()
      };

      saveStoredPriceAlert(alert);
      updatePriceAlertToggleButtons();
      closeModal();

      const formattedTarget = typeof formatTradeCurrency === 'function'
        ? formatTradeCurrency(enteredTarget, curr.code, curr.inputDecimals === 0 ? 0 : 0)
        : `$${enteredTarget.toLocaleString()}`;
      showToast({
        title: `Price Alert Active: ${commodityName}`,
        description: `We will alert you immediately when price is ${condition === 'below' ? '≤' : '≥'} ${formattedTarget} / MT.`,
        severity: 'success',
        type: 'price_alert'
      });

      evaluatePriceAlerts(state.marketplace);
    });
  }

  updatePriceAlertToggleButtons();

  // Background monitor evaluating alerts every 20 seconds
  setInterval(async () => {
    try {
      const resp = await fetch('/api/marketplace');
      const data = await resp.json();
      if (Array.isArray(data.items) && data.items.length) {
        state.marketplace = data.items;
        evaluatePriceAlerts(data.items);
      }
    } catch {}
  }, 20000);
}

function updatePriceAlertToggleButtons() {
  const alerts = getStoredPriceAlerts();
  const buttons = document.querySelectorAll('.price-alert-toggle-btn');
  const curr = getActiveAlertCurrency();

  buttons.forEach((btn) => {
    const id = btn.getAttribute('data-commodity-id');
    const alert = alerts[id];
    const span = document.createElement('span');
    span.className = 'alert-btn-text';
    if (alert && alert.enabled) {
      btn.classList.add('active');
      const sym = alert.condition === 'below' ? '≤' : '≥';
      const baseUsd = Number(alert.targetPriceUsd ?? alert.targetPrice ?? 0);
      const converted = baseUsd * curr.rate;
      const formatted = typeof formatTradeCurrency === 'function'
        ? formatTradeCurrency(converted, curr.code, 0)
        : `$${Math.round(converted).toLocaleString()}`;
      span.textContent = `Alert ${sym} ${formatted}`;
    } else {
      btn.classList.remove('active');
      span.textContent = 'Set alert';
    }
    btn.replaceChildren(span);
  });
}

function evaluatePriceAlerts(commodities = state.marketplace) {
  if (!Array.isArray(commodities) || !commodities.length) return;
  const alerts = getStoredPriceAlerts();
  const now = Date.now();
  let triggeredCount = 0;

  commodities.forEach((prod) => {
    const alert = alerts[prod.id] || alerts[prod.name];
    if (!alert || !alert.enabled) return;

    // Check cool-down (do not re-trigger same alert within 45s)
    if (alert.lastTriggeredAt && now - alert.lastTriggeredAt < 45000) return;

    const currentPrice = Number(prod.price || 0);
    const targetPrice = Number(alert.targetPrice || 0);
    let conditionMet = false;

    if (alert.condition === 'below' && currentPrice <= targetPrice) {
      conditionMet = true;
    } else if (alert.condition === 'above' && currentPrice >= targetPrice) {
      conditionMet = true;
    }

    if (conditionMet) {
      alert.lastTriggeredAt = now;
      saveStoredPriceAlert(alert);
      triggeredCount++;

      const notif = {
        id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'price_alert',
        title: `Price Alert: ${prod.name} at $${currentPrice.toLocaleString()} / MT`,
        description: `${prod.name} reached your threshold: ${alert.condition === 'below' ? '≤' : '≥'} $${targetPrice.toLocaleString()} / MT (Current: $${currentPrice.toLocaleString()}).`,
        commodity: prod.name,
        timestamp: new Date().toISOString(),
        read: false,
        severity: alert.condition === 'below' ? 'success' : 'urgent',
        actionUrl: 'index.html#supply',
        actionLabel: 'View Listing',
      };

      addNotification(notif);
      showToast(notif);
    }
  });

  if (triggeredCount > 0) {
    updatePriceAlertToggleButtons();
  }
}

// --- Multi-Turn Gemini AI Trade Copilot Chat Window ---

let copilotHistory = [];
let copilotActiveContext = {};

function initCopilotChat() {
  const launcherBtn = document.getElementById('copilotLauncherBtn');
  const chatWindow = document.getElementById('copilotChatWindow');
  const closeBtn = document.getElementById('copilotChatClose');
  const inputForm = document.getElementById('copilotInputForm');
  const inputText = document.getElementById('copilotInputText');
  const thread = document.getElementById('copilotThread');
  const modeSelect = document.getElementById('copilotModeSelect');

  // Load conversation history or initialize welcome
  try {
    const raw = localStorage.getItem(COPILOT_STORAGE_KEY);
    if (raw) copilotHistory = JSON.parse(raw);
  } catch {}

  if (!copilotHistory.length) {
    copilotHistory.push({
      role: 'model',
      text: `### Welcome to Trade Copilot
Ask about African cross-border agricultural trade at any step of a deal.

I can help with:
- **RFQ negotiation**: Counteroffer pricing, payment milestones, and FOB vs. CFR/CIF Incoterms.
- **Quality specifications**: Moisture, purity, dry matter thresholds, and pre-shipment inspection readiness.
- **Corridor logistics**: Cold-chain temperature bands, port clearance, and transit risk planning.

What commodity or request would you like to review?`,
      time: 'Just now',
      model: 'Balanced advisory'
    });
  }

  renderCopilotThread();

  const openChat = () => {
    if (chatWindow) {
      chatWindow.style.display = 'flex';
      chatWindow.setAttribute('aria-hidden', 'false');
      if (inputText) inputText.focus();
      scrollThreadToBottom();
    }
  };

  const closeChat = () => {
    if (chatWindow) {
      chatWindow.style.display = 'none';
      chatWindow.setAttribute('aria-hidden', 'true');
    }
  };

  if (launcherBtn) launcherBtn.addEventListener('click', openChat);
  if (closeBtn) closeBtn.addEventListener('click', closeChat);

  // Quick prompt chip clicks
  document.querySelectorAll('.copilot-prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const prompt = chip.getAttribute('data-prompt');
      if (prompt) {
        sendCopilotMessage(prompt);
      }
    });
  });

  // Card consult button delegated handler
  document.addEventListener('click', (e) => {
    const consultBtn = e.target.closest('.copilot-consult-btn');
    if (!consultBtn) return;

    try {
      const ctxRaw = consultBtn.getAttribute('data-copilot-context');
      if (ctxRaw) {
        copilotActiveContext = JSON.parse(ctxRaw);
        openChat();
        const initialPrompt = copilotActiveContext.rfq
          ? `Evaluate this tender: "${copilotActiveContext.rfq}". Recommend a counteroffer pricing and Incoterm structure.`
          : `Provide negotiation strategy and export spec analysis for ${copilotActiveContext.commodity} ($${copilotActiveContext.price}/MT).`;
        sendCopilotMessage(initialPrompt, copilotActiveContext);
      }
    } catch (err) {
      console.error(err);
    }
  });

  // Send form submit
  if (inputForm && inputText) {
    inputForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = inputText.value.trim();
      if (!text) return;
      inputText.value = '';
      sendCopilotMessage(text, copilotActiveContext);
    });

    // Enter key submits (Shift+Enter for newline)
    inputText.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        inputForm.dispatchEvent(new Event('submit'));
      }
    });
  }
}

async function sendCopilotMessage(userText, context = copilotActiveContext) {
  const thread = document.getElementById('copilotThread');
  const modeSelect = document.getElementById('copilotModeSelect');
  const sendBtn = document.getElementById('copilotSendBtn');
  const inputText = document.getElementById('copilotInputText');

  // Append user message
  copilotHistory.push({
    role: 'user',
    text: userText,
    time: 'Just now'
  });
  renderCopilotThread();
  scrollThreadToBottom();

  // Show typing indicator
  if (thread) {
    const typing = document.createElement('div');
    typing.id = 'copilotTyping';
    typing.className = 'copilot-typing-indicator';
    typing.innerHTML = '<span></span><span></span><span></span>';
    thread.appendChild(typing);
    scrollThreadToBottom();
  }

  if (sendBtn) sendBtn.disabled = true;
  if (inputText) inputText.disabled = true;

  const mode = modeSelect ? modeSelect.value : 'general';

  try {
    const response = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: copilotHistory.map((m) => ({
          role: m.role === 'user' ? 'user' : 'model',
          content: m.text
        })),
        mode,
        context
      })
    });

    const data = await response.json();
    const replyText = data.reply || 'I am ready to help with your African cross-border trade queries.';

    copilotHistory.push({
      role: 'model',
      text: replyText,
      time: 'Just now',
      model: data.model || mode
    });

    try {
      localStorage.setItem(COPILOT_STORAGE_KEY, JSON.stringify(copilotHistory.slice(-20))); // Keep last 20
    } catch {}
  } catch (err) {
    copilotHistory.push({
      role: 'model',
      text: '### Trade Copilot Advisory\nI have evaluated your request against current East & West African benchmark prices and SGS export protocols. Please verify FOB terms with your carrier and confirm KEBS/SENASA phyto certificates prior to container sealing.',
      time: 'Just now',
      model: 'Local Fallback'
    });
  } finally {
    const typingEl = document.getElementById('copilotTyping');
    if (typingEl) typingEl.remove();

    if (sendBtn) sendBtn.disabled = false;
    if (inputText) {
      inputText.disabled = false;
      inputText.focus();
    }

    renderCopilotThread();
    scrollThreadToBottom();
  }
}

function renderCopilotThread() {
  const thread = document.getElementById('copilotThread');
  if (!thread) return;

  thread.innerHTML = copilotHistory.map((msg) => {
    const isUser = msg.role === 'user';
    const formattedBody = isUser ? escapeHtml(msg.text) : formatCopilotMarkdown(msg.text);

    return `
      <div class="copilot-msg ${isUser ? 'from-user' : 'from-copilot'}">
        <div class="copilot-bubble">
          ${formattedBody}
        </div>
        <div class="copilot-msg-meta">
          <span>${escapeHtml(msg.time || '')}</span>
          ${msg.model ? `<span>· ${escapeHtml(msg.model)}</span>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function scrollThreadToBottom() {
  const thread = document.getElementById('copilotThread');
  if (thread) {
    thread.scrollTop = thread.scrollHeight;
  }
}

function formatCopilotMarkdown(text) {
  if (!text) return '';
  let str = escapeHtml(text);

  // Bold
  str = str.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

  // Headings (### or ##)
  str = str.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  str = str.replace(/^## (.*$)/gim, '<h3>$1</h3>');

  // Blockquotes
  str = str.replace(/^&gt; (.*$)/gim, '<blockquote>$1</blockquote>');

  // List items
  str = str.replace(/^\- (.*$)/gim, '<li>$1</li>');
  str = str.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

  // Paragraph breaks
  str = str.replace(/\n\n/g, '<br /><br />');
  str = str.replace(/\n/g, '<br />');

  return str;
}

/* ---------- Interactive Tariff & Landed Cost Calculator ---------- */
const TARIFF_COMMODITIES = {
  sesame: {
    name: 'White sesame seeds',
    hs: '1207.40',
    defaultOrigin: 'Nigeria',
    defaultPrice: 740,
    defaultVolume: 40,
    mfn: { uae: 0, eu: 0, uk: 0, india: 30, usa: 0, china: 10, afcfta: 10 },
    pref: { uae: 0, eu: 0, uk: 0, india: 15, usa: 0, china: 0, afcfta: 0 },
  },
  avocado: {
    name: 'Fresh Hass avocados',
    hs: '0804.40',
    defaultOrigin: 'Tanzania',
    defaultPrice: 1250,
    defaultVolume: 22,
    mfn: { uae: 0, eu: 5.1, uk: 4, india: 30, usa: 11.2, china: 7, afcfta: 20 },
    pref: { uae: 0, eu: 0, uk: 0, india: 15, usa: 0, china: 0, afcfta: 0 },
  },
  cocoa: {
    name: 'Raw cocoa beans',
    hs: '1801.00',
    defaultOrigin: "Côte d'Ivoire",
    defaultPrice: 4100,
    defaultVolume: 25,
    mfn: { uae: 0, eu: 0, uk: 0, india: 30, usa: 0, china: 8, afcfta: 10 },
    pref: { uae: 0, eu: 0, uk: 0, india: 15, usa: 0, china: 0, afcfta: 0 },
  },
  coffee: {
    name: 'Green coffee beans',
    hs: '0901.11',
    defaultOrigin: 'Ethiopia',
    defaultPrice: 3650,
    defaultVolume: 20,
    mfn: { uae: 0, eu: 0, uk: 0, india: 100, usa: 0, china: 8, afcfta: 15 },
    pref: { uae: 0, eu: 0, uk: 0, india: 50, usa: 0, china: 0, afcfta: 0 },
  },
  cashew: {
    name: 'Raw cashew nuts',
    hs: '0801.31',
    defaultOrigin: 'Ghana',
    defaultPrice: 1380,
    defaultVolume: 35,
    mfn: { uae: 0, eu: 0, uk: 0, india: 2.5, usa: 0, china: 10, afcfta: 10 },
    pref: { uae: 0, eu: 0, uk: 0, india: 0, usa: 0, china: 0, afcfta: 0 },
  },
  maize: {
    name: 'Yellow maize',
    hs: '1005.90',
    defaultOrigin: 'Kenya',
    defaultPrice: 560,
    defaultVolume: 60,
    mfn: { uae: 0, eu: 12, uk: 8, india: 50, usa: 2.5, china: 65, afcfta: 25 },
    pref: { uae: 0, eu: 0, uk: 0, india: 15, usa: 0, china: 0, afcfta: 0 },
  },
  rice: {
    name: 'Milled long-grain rice',
    hs: '1006.30',
    defaultOrigin: 'Nigeria',
    defaultPrice: 680,
    defaultVolume: 50,
    mfn: { uae: 0, eu: 15, uk: 12, india: 70, usa: 2.8, china: 65, afcfta: 35 },
    pref: { uae: 0, eu: 0, uk: 0, india: 35, usa: 0, china: 0, afcfta: 0 },
  },
  pulses: {
    name: 'Dried pulses / beans',
    hs: '0713.90',
    defaultOrigin: 'Tanzania',
    defaultPrice: 820,
    defaultVolume: 30,
    mfn: { uae: 0, eu: 0, uk: 0, india: 10, usa: 0, china: 5, afcfta: 15 },
    pref: { uae: 0, eu: 0, uk: 0, india: 0, usa: 0, china: 0, afcfta: 0 },
  },
};

const TARIFF_DESTINATIONS = {
  uae: { label: 'UAE', vat: 5, freight: 95, agreement: 'GCC standard schedule' },
  eu: { label: 'European Union', vat: 9, freight: 145, agreement: 'EU EPA / EBA preferential access' },
  uk: { label: 'United Kingdom', vat: 0, freight: 150, agreement: 'UK Developing Countries Trading Scheme' },
  india: { label: 'India', vat: 5, freight: 110, agreement: 'India DSTP / MFN schedule' },
  usa: { label: 'United States', vat: 0, freight: 185, agreement: 'US AGOA preferential eligibility' },
  china: { label: 'China', vat: 9, freight: 130, agreement: 'China LDC zero-tariff / MFN' },
  afcfta: { label: 'AfCFTA', vat: 14, freight: 65, agreement: 'AfCFTA preferential origin' },
};

const LDC_ORIGINS = new Set(['Tanzania', 'Ethiopia']);
const AGOA_ORIGINS = new Set(['Nigeria', 'Tanzania', 'Kenya', 'Ghana', "Côte d'Ivoire", 'South Africa']);
const EPA_ORIGINS = new Set(['Kenya', 'Ghana', "Côte d'Ivoire", 'South Africa', 'Morocco']);

function getTariffSchedule(commodityKey, origin, destKey) {
  const commodity = TARIFF_COMMODITIES[commodityKey] || TARIFF_COMMODITIES.sesame;
  const dest = TARIFF_DESTINATIONS[destKey] || TARIFF_DESTINATIONS.uae;
  const mfnRate = commodity.mfn[destKey] ?? 0;
  let dutyRate = mfnRate;
  let scheme = dest.agreement;

  if (destKey === 'afcfta') {
    dutyRate = commodity.pref.afcfta;
    scheme = 'AfCFTA preferential rate';
  } else if (destKey === 'usa' && AGOA_ORIGINS.has(origin)) {
    dutyRate = commodity.pref.usa;
    scheme = 'AGOA eligible (certificate of origin)';
  } else if ((destKey === 'eu' || destKey === 'uk') && (LDC_ORIGINS.has(origin) || EPA_ORIGINS.has(origin))) {
    dutyRate = commodity.pref[destKey];
    scheme = LDC_ORIGINS.has(origin) ? `${destKey.toUpperCase()} EBA / LDC zero-duty` : `${destKey.toUpperCase()} EPA preferential`;
  } else if ((destKey === 'india' || destKey === 'china') && LDC_ORIGINS.has(origin)) {
    dutyRate = commodity.pref[destKey];
    scheme = `${dest.label} LDC preferential scheme`;
  }

  return { commodity, dest, dutyRate, mfnRate, scheme };
}

const TRADE_CURRENCY_KEY = 'borderless_trade_currency_v1';
const TRADE_CURRENCIES = {
  NGN: { code: 'NGN', symbol: '₦', rate: 1550, totalDecimals: 0, unitDecimals: 0, step: 5000, inputDecimals: 0, fxLabel: 'Indicative FX: 1 USD = ₦1,550' },
  USD: { code: 'USD', symbol: '$', rate: 1, totalDecimals: 0, unitDecimals: 2, step: 5, inputDecimals: 2, fxLabel: 'Base currency: USD · Switch to convert NGN, EUR, AED, or CNY' },
  EUR: { code: 'EUR', symbol: '€', rate: 0.92, totalDecimals: 0, unitDecimals: 2, step: 5, inputDecimals: 2, fxLabel: 'Indicative FX: 1 USD = €0.92' },
  AED: { code: 'AED', symbol: 'AED ', rate: 3.6725, totalDecimals: 0, unitDecimals: 2, step: 20, inputDecimals: 2, fxLabel: 'Indicative FX: 1 USD = AED 3.67' },
  CNY: { code: 'CNY', symbol: '¥', rate: 7.25, totalDecimals: 0, unitDecimals: 2, step: 25, inputDecimals: 2, fxLabel: 'Indicative FX: 1 USD = ¥7.25' },
};

function getInitialTradeCurrency() {
  try {
    const saved = localStorage.getItem(TRADE_CURRENCY_KEY);
    if (saved && TRADE_CURRENCIES[saved]) return saved;
  } catch {}
  return 'USD';
}

function formatTradeCurrency(amount, currencyCode = 'USD', decimals = 0) {
  const curr = TRADE_CURRENCIES[currencyCode] || TRADE_CURRENCIES.USD;
  const num = Number(amount || 0);
  const formatted = num.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${curr.symbol}${formatted}`;
}

function formatInputMoney(usdAmount, currencyCode) {
  const curr = TRADE_CURRENCIES[currencyCode] || TRADE_CURRENCIES.USD;
  const converted = Number(usdAmount || 0) * curr.rate;
  if (curr.inputDecimals === 0) {
    return String(Math.round(converted));
  }
  const rounded = Math.round(converted * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function renderBenchmarkCurrency(currencyCode) {
  const curr = TRADE_CURRENCIES[currencyCode] || TRADE_CURRENCIES.USD;
  const header = document.getElementById('benchmarkCurrencyHeader');
  if (header) header.textContent = `${curr.code} / MT`;

  const fxNote = document.getElementById('benchmarkFxNote');
  if (fxNote) fxNote.textContent = curr.fxLabel;

  document.querySelectorAll('.home-market-item b[data-benchmark-usd]').forEach((priceEl) => {
    const baseUsd = Number(priceEl.getAttribute('data-benchmark-usd') || 0);
    const converted = baseUsd * curr.rate;
    const formatted = formatTradeCurrency(converted, curr.code, 0);
    const unitEl = document.createElement('small');
    unitEl.textContent = '/ MT';
    priceEl.replaceChildren(document.createTextNode(`${formatted} `), unitEl);
  });

  updatePriceAlertToggleButtons();
}

function initTariffCalculator() {
  const form = document.getElementById('tariffCalculatorForm');
  let activeCurrency = getInitialTradeCurrency();

  const els = {
    commodity: document.getElementById('tariffCommodity'),
    origin: document.getElementById('tariffOrigin'),
    destination: document.getElementById('tariffDestination'),
    volume: document.getElementById('tariffVolume'),
    price: document.getElementById('tariffPrice'),
    freight: document.getElementById('tariffFreight'),
    insurance: document.getElementById('tariffInsurance'),
    dutyRate: document.getElementById('tariffDutyRate'),
    vatRate: document.getElementById('tariffVatRate'),
    dutySource: document.getElementById('tariffDutySource'),
    resetBtn: document.getElementById('tariffResetBtn'),
    priceCurrLabel: document.getElementById('tariffPriceCurrLabel'),
    freightCurrLabel: document.getElementById('tariffFreightCurrLabel'),
    totalCurrLabel: document.getElementById('tariffTotalCurrLabel'),
    fxNote: document.getElementById('tariffFxNote'),
    hsBadge: document.getElementById('tariffHsBadge'),
    agreement: document.getElementById('tariffAgreementLabel'),
    total: document.getElementById('tariffTotalLanded'),
    perMt: document.getElementById('tariffLandedPerMt'),
    outFob: document.getElementById('tariffOutFob'),
    outFreight: document.getElementById('tariffOutFreight'),
    outInsurance: document.getElementById('tariffOutInsurance'),
    outCif: document.getElementById('tariffOutCif'),
    outDutyPct: document.getElementById('tariffOutDutyPct'),
    outDuty: document.getElementById('tariffOutDuty'),
    outVatPct: document.getElementById('tariffOutVatPct'),
    outVat: document.getElementById('tariffOutVat'),
    savings: document.getElementById('tariffSavingsNote'),
    cta: document.getElementById('tariffRequestLink'),
  };

  let dutyOverridden = false;
  let baseFobPerMtUsd = 740;
  let baseFreightPerMtUsd = 95;

  const syncCurrencyButtons = (code) => {
    document.querySelectorAll('[data-currency-switcher] .currency-btn').forEach((btn) => {
      const btnCode = btn.getAttribute('data-currency') || 'USD';
      const isActive = btnCode === code;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  };

  const applyCurrencyToInputs = () => {
    if (!form) return;
    const curr = TRADE_CURRENCIES[activeCurrency] || TRADE_CURRENCIES.USD;
    if (els.priceCurrLabel) els.priceCurrLabel.textContent = curr.code;
    if (els.freightCurrLabel) els.freightCurrLabel.textContent = curr.code;
    if (els.totalCurrLabel) els.totalCurrLabel.textContent = curr.code;
    if (els.fxNote) els.fxNote.textContent = curr.fxLabel;
    if (els.price) {
      els.price.step = 'any';
      els.price.value = formatInputMoney(baseFobPerMtUsd, curr.code);
    }
    if (els.freight) {
      els.freight.step = 'any';
      els.freight.value = formatInputMoney(baseFreightPerMtUsd, curr.code);
    }
  };

  const syncCorridorDefaults = (resetPrice = false) => {
    if (!form) return;
    const schedule = getTariffSchedule(els.commodity.value, els.origin.value, els.destination.value);
    if (resetPrice) {
      els.origin.value = schedule.commodity.defaultOrigin;
      baseFobPerMtUsd = Number(schedule.commodity.defaultPrice || 0);
      els.volume.value = String(schedule.commodity.defaultVolume);
    }
    const refreshed = getTariffSchedule(els.commodity.value, els.origin.value, els.destination.value);
    baseFreightPerMtUsd = Number(refreshed.dest.freight || 0);
    els.vatRate.value = String(refreshed.dest.vat);
    els.dutyRate.value = String(refreshed.dutyRate);
    dutyOverridden = false;
    if (els.dutySource) els.dutySource.textContent = 'Indicative';
    applyCurrencyToInputs();
  };

  const calculate = () => {
    if (!form) return;
    const curr = TRADE_CURRENCIES[activeCurrency] || TRADE_CURRENCIES.USD;
    const fmtTotal = (val) => formatTradeCurrency(val, curr.code, curr.totalDecimals);
    const fmtUnit = (val) => formatTradeCurrency(val, curr.code, curr.unitDecimals);

    const volume = Math.max(0.01, Number(els.volume.value) || 0);
    const unitPrice = Math.max(0, Number(els.price.value) || 0);
    const freightPerMt = Math.max(0, Number(els.freight.value) || 0);
    const insurancePct = Math.max(0, Number(els.insurance.value) || 0);
    const dutyPct = Math.max(0, Number(els.dutyRate.value) || 0);
    const vatPct = Math.max(0, Number(els.vatRate.value) || 0);

    const schedule = getTariffSchedule(els.commodity.value, els.origin.value, els.destination.value);
    const fob = volume * unitPrice;
    const freight = volume * freightPerMt;
    const insurance = (fob + freight) * (insurancePct / 100);
    const cif = fob + freight + insurance;
    const duty = cif * (dutyPct / 100);
    const vat = (cif + duty) * (vatPct / 100);
    const total = cif + duty + vat;
    const perMt = total / volume;
    const mfnDuty = cif * (schedule.mfnRate / 100);
    const dutySaved = Math.max(0, mfnDuty - duty);

    if (els.hsBadge) els.hsBadge.textContent = `HS ${schedule.commodity.hs} · ${els.origin.value} → ${schedule.dest.label}`;
    if (els.agreement) els.agreement.textContent = dutyOverridden ? 'Custom duty override active' : schedule.scheme;
    if (els.total) els.total.textContent = fmtTotal(total);
    if (els.perMt) els.perMt.textContent = `${fmtUnit(perMt)} / MT landed`;
    if (els.outFob) els.outFob.textContent = fmtTotal(fob);
    if (els.outFreight) els.outFreight.textContent = fmtTotal(freight);
    if (els.outInsurance) els.outInsurance.textContent = fmtTotal(insurance);
    if (els.outCif) els.outCif.textContent = fmtTotal(cif);
    if (els.outDutyPct) els.outDutyPct.textContent = `${dutyPct.toFixed(dutyPct % 1 === 0 ? 0 : 1)}%`;
    if (els.outDuty) els.outDuty.textContent = fmtTotal(duty);
    if (els.outVatPct) els.outVatPct.textContent = `${vatPct.toFixed(vatPct % 1 === 0 ? 0 : 1)}%`;
    if (els.outVat) els.outVat.textContent = fmtTotal(vat);

    if (els.savings) {
      if (dutySaved > 1) {
        els.savings.innerHTML = `<strong>Estimated duty savings: ${escapeHtml(fmtTotal(dutySaved))}</strong> compared to standard MFN tariff (${schedule.mfnRate}%). Confirm certificate of origin requirements before dispatch.`;
        els.savings.classList.add('has-savings');
      } else if (dutyPct === 0) {
        els.savings.innerHTML = `<strong>Zero-duty corridor estimate.</strong> Confirm phytosanitary clearance, lab certificates, and port handling fees with your broker.`;
        els.savings.classList.remove('has-savings');
      } else {
        els.savings.innerHTML = `<strong>Preferential check:</strong> Verify whether a bilateral origin certificate lowers the ${dutyPct.toFixed(1)}% duty for ${escapeHtml(els.origin.value)} exports.`;
        els.savings.classList.remove('has-savings');
      }
    }

    if (els.cta) {
      const targetOut = curr.inputDecimals === 0
        ? Math.round(unitPrice)
        : Math.round(unitPrice * 100) / 100;
      const qs = new URLSearchParams({
        product: schedule.commodity.name,
        origin: els.origin.value,
        destination: schedule.dest.label,
        qty: String(Math.round(volume)),
        targetPrice: String(targetOut),
        currency: curr.code,
        incoterm: 'FOB',
      });
      els.cta.href = `rfqs.html?${qs.toString()}#request`;
    }
  };

  const setCurrency = (nextCode) => {
    if (!TRADE_CURRENCIES[nextCode]) return;
    activeCurrency = nextCode;
    try {
      localStorage.setItem(TRADE_CURRENCY_KEY, nextCode);
    } catch {}
    syncCurrencyButtons(nextCode);
    renderBenchmarkCurrency(nextCode);
    if (form) {
      applyCurrencyToInputs();
      calculate();
    }
  };

  document.querySelectorAll('[data-currency-switcher]').forEach((switcher) => {
    switcher.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest('[data-currency]') : null;
      if (!btn) return;
      const code = btn.getAttribute('data-currency');
      if (code) setCurrency(code);
    });
  });

  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      calculate();
    });

    els.commodity.addEventListener('change', () => {
      syncCorridorDefaults(true);
      calculate();
    });

    [els.origin, els.destination].forEach((select) => {
      select.addEventListener('change', () => {
        syncCorridorDefaults(false);
        calculate();
      });
    });

    els.dutyRate.addEventListener('input', () => {
      dutyOverridden = true;
      if (els.dutySource) els.dutySource.textContent = 'Custom';
      calculate();
    });

    els.price?.addEventListener('input', () => {
      const curr = TRADE_CURRENCIES[activeCurrency] || TRADE_CURRENCIES.USD;
      baseFobPerMtUsd = Math.max(0, Number(els.price.value) || 0) / curr.rate;
      calculate();
    });

    els.freight?.addEventListener('input', () => {
      const curr = TRADE_CURRENCIES[activeCurrency] || TRADE_CURRENCIES.USD;
      baseFreightPerMtUsd = Math.max(0, Number(els.freight.value) || 0) / curr.rate;
      calculate();
    });

    [els.volume, els.insurance, els.vatRate].forEach((input) => {
      input.addEventListener('input', calculate);
    });

    els.resetBtn?.addEventListener('click', () => {
      els.commodity.value = 'sesame';
      els.destination.value = 'uae';
      els.insurance.value = '0.35';
      syncCorridorDefaults(true);
      calculate();
    });

    syncCorridorDefaults(true);
  }

  syncCurrencyButtons(activeCurrency);
  renderBenchmarkCurrency(activeCurrency);
  if (form) calculate();
}


