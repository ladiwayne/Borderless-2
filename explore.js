(() => {
  const TYPE_LABELS = {
    article: 'Article',
    service: 'Service promo',
    product: 'Supply lot',
    rfq: 'Buyer request',
    update: 'Update',
  };

  const COMPOSE_CONFIG = {
    update: {
      label: 'Share an update with buyers, exporters & partners *',
      placeholder: 'Share stock readiness, port turnaround notes, market shifts, or shipment milestones...',
      submit: 'Publish update',
      meta: 'Tip: Include your corridor and commodity so matching partners see it first.',
      rows: 3,
    },
    article: {
      label: 'Full article body *',
      placeholder: 'Write practical guidance, corridor lessons, inspection standards, or market takeaways. Separate paragraphs with a blank line.',
      submit: 'Publish article',
      meta: 'Articles include estimated reading time and open in a clean distraction-free reader.',
      rows: 6,
    },
    service: {
      label: 'Service overview & value *',
      placeholder: 'Describe what your team handles, turnaround times, documentation covered, and how buyers or exporters book you...',
      submit: 'Promote service',
      meta: 'Add a WhatsApp number or email so members can contact your team directly.',
      rows: 4,
    },
    product: {
      label: 'Lot details & readiness *',
      placeholder: 'Describe purity, packaging, warehouse location, available tonnage, and loading schedule...',
      submit: 'Post supply lot',
      meta: 'Verified lots can also be matched directly to live buyer requests.',
      rows: 3,
    },
    rfq: {
      label: 'Request specifications *',
      placeholder: 'Share target grade, packaging, Incoterm, destination port, and inspection needs...',
      submit: 'Post buyer request',
      meta: 'For formal quotes and side-by-side comparison, use the full Requests page too.',
      rows: 3,
    },
  };

  const REACTIONS_KEY = 'borderless_explore_reactions_v1';

  const state = {
    composeType: 'update',
    filterType: 'all',
    query: '',
    sort: 'latest',
    posts: [],
    selectedImage: '',
    openComments: new Set(),
    reactions: loadReactions(),
    toastTimer: null,
  };

  function loadReactions() {
    try {
      const raw = localStorage.getItem(REACTIONS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveReactions() {
    try {
      localStorage.setItem(REACTIONS_KEY, JSON.stringify(state.reactions));
    } catch {
      // Ignore storage quota issues.
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeImageSrc(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (value.startsWith('/assets/') || value.startsWith('assets/')) return value;
    if (/^https?:\/\//i.test(value)) return value;
    if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value)) return value;
    return '';
  }

  function buildSafeWhatsAppUrl(phone, text) {
    const digits = String(phone || '').replace(/\D+/g, '');
    if (digits.length < 7) return '';
    return `https://wa.me/${digits}?text=${encodeURIComponent(text || 'Hello, I found your service on Borderless Explore.')}`;
  }

  function buildSafeMailtoUrl(email, subject, body) {
    const clean = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return '';
    return `mailto:${encodeURIComponent(clean)}?subject=${encodeURIComponent(subject || 'Inquiry from Borderless Explore')}&body=${encodeURIComponent(body || '')}`;
  }

  function formatRelativeTime(timestamp) {
    const ms = Number(timestamp || Date.now());
    const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    const days = Math.floor(diffSec / 86400);
    if (days < 7) return `${days}d ago`;
    return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function getInitials(name) {
    const parts = String(name || 'B').trim().split(/\s+/).filter(Boolean);
    return (parts[0]?.[0] || 'B').toUpperCase() + (parts[1]?.[0] || '').toUpperCase();
  }

  function showToast(message) {
    const el = document.getElementById('exploreToast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2800);
  }

  function setupMobileMenu() {
    const toggle = document.querySelector('.hubx-mobile-toggle');
    const navLinks = document.querySelector('.hubx-nav-links');
    const navActions = document.querySelector('.hubx-nav-actions');
    const menu = document.querySelector('.hubx-mobile-menu');
    if (!toggle || !menu || !navLinks) return;

    menu.innerHTML = '';
    const linkClone = navLinks.cloneNode(true);
    menu.appendChild(linkClone);
    if (navActions) {
      const actionClone = navActions.cloneNode(true);
      menu.appendChild(actionClone);
    }

    const closeMenu = () => {
      menu.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    };

    toggle.addEventListener('click', () => {
      const isOpen = menu.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(isOpen));
    });

    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) closeMenu();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu();
    });
  }

  function setComposeType(type, options = {}) {
    if (!COMPOSE_CONFIG[type]) return;
    state.composeType = type;

    document.querySelectorAll('[data-compose-type]').forEach((btn) => {
      const active = btn.dataset.composeType === type;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    document.querySelectorAll('[data-fields-for]').forEach((group) => {
      group.hidden = group.dataset.fieldsFor !== type;
    });

    const cfg = COMPOSE_CONFIG[type];
    const bodyLabel = document.getElementById('exploreBodyLabel');
    const bodyInput = document.getElementById('exploreBodyInput');
    const submitBtn = document.getElementById('exploreSubmitBtn');
    const meta = document.getElementById('exploreComposeMeta');
    if (bodyLabel) bodyLabel.textContent = cfg.label;
    if (bodyInput) {
      bodyInput.placeholder = cfg.placeholder;
      bodyInput.rows = cfg.rows;
    }
    if (submitBtn) submitBtn.textContent = cfg.submit;
    if (meta) meta.textContent = cfg.meta;

    const feedback = document.getElementById('exploreComposeFeedback');
    if (feedback) feedback.hidden = true;

    if (options.scroll) {
      const composer = document.getElementById('exploreComposer');
      if (composer) composer.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => {
        const firstFocus = document.querySelector(`[data-fields-for="${type}"]:not([hidden]) input`) || bodyInput;
        if (firstFocus) firstFocus.focus({ preventScroll: true });
      }, 280);
    }
  }

  function setPreviewImage(src) {
    state.selectedImage = sanitizeImageSrc(src);
    const wrap = document.getElementById('exploreImagePreview');
    const img = document.getElementById('exploreImagePreviewEl');
    if (!wrap || !img) return;
    if (state.selectedImage) {
      img.src = state.selectedImage;
      wrap.hidden = false;
    } else {
      img.src = '';
      wrap.hidden = true;
    }
    document.querySelectorAll('[data-preset-img]').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.presetImg === state.selectedImage);
    });
  }

  function showComposeFeedback(message, isError = false) {
    const el = document.getElementById('exploreComposeFeedback');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-error', isError);
    el.hidden = false;
  }

  async function refreshSummaryCounts() {
    try {
      const res = await fetch('/api/feed');
      if (!res.ok) return;
      const data = await res.json();
      const all = Array.isArray(data.items) ? data.items : [];
      const articles = all.filter((p) => p.type === 'article').length;
      const services = all.filter((p) => p.type === 'service').length;
      const totalEl = document.getElementById('exploreStatTotal');
      const artEl = document.getElementById('exploreStatArticles');
      const svcEl = document.getElementById('exploreStatServices');
      if (totalEl) totalEl.textContent = String(all.length);
      if (artEl) artEl.textContent = String(articles);
      if (svcEl) svcEl.textContent = String(services);
    } catch {
      // Keep dashes if unavailable.
    }
  }

  async function loadFeed() {
    const container = document.getElementById('exploreFeedStream');
    if (!container) return;

    const params = new URLSearchParams();
    if (state.filterType && state.filterType !== 'all') params.set('type', state.filterType);
    if (state.query.trim()) params.set('q', state.query.trim());
    if (state.sort) params.set('sort', state.sort);

    try {
      const res = await fetch(`/api/feed?${params.toString()}`);
      if (!res.ok) throw new Error('Unable to load feed.');
      const data = await res.json();
      state.posts = Array.isArray(data.items) ? data.items : [];
      renderFeed();
      if (window.location.hash.startsWith('#post=')) {
        const targetId = decodeURIComponent(window.location.hash.slice(6));
        const targetEl = document.getElementById(`feed-post-${targetId}`);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch {
      container.innerHTML = '<div class="phase-empty">Could not load the trade feed right now. Refresh to try again.</div>';
    }
  }

  function formatParagraphs(text) {
    return String(text || '')
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
      .join('');
  }

  function renderPostCard(post) {
    const safeImg = sanitizeImageSrc(post.image);
    const type = TYPE_LABELS[post.type] ? post.type : 'update';
    const liked = Boolean(state.reactions[post.id]?.like);
    const saved = Boolean(state.reactions[post.id]?.save);
    const commentCount = Array.isArray(post.comments) ? post.comments.length : Number(post.stats?.comments || 0);
    const isCommentsOpen = state.openComments.has(post.id);

    const metaParts = [];
    if (post.authorRole) metaParts.push(escapeHtml(post.authorRole));
    if (post.corridor) metaParts.push(escapeHtml(post.corridor));
    metaParts.push(formatRelativeTime(post.createdAt));

    let bodyMarkup = '';
    if (type === 'article') {
      const summary = post.excerpt || String(post.content || '').slice(0, 210);
      bodyMarkup = `
        <div class="explore-article-block">
          <div class="explore-article-meta">
            <span>${escapeHtml(post.category || 'Market insight')}</span>
            ${post.readTime ? `<span>· ${escapeHtml(post.readTime)}</span>` : ''}
          </div>
          <h3><button type="button" class="explore-headline-btn" data-open-article="${escapeHtml(post.id)}">${escapeHtml(post.title || 'Untitled article')}</button></h3>
          <p>${escapeHtml(summary)}</p>
          <button type="button" class="explore-read-more" data-open-article="${escapeHtml(post.id)}">Read full article →</button>
        </div>
      `;
    } else if (type === 'service') {
      const waUrl = buildSafeWhatsAppUrl(post.contactPhone, `Hello ${post.name}, I saw your "${post.serviceName}" listing on Borderless Explore.`);
      const mailUrl = buildSafeMailtoUrl(post.contactEmail, `Service inquiry: ${post.serviceName || post.name}`, `Hello ${post.name},\n\nI would like a quote for ${post.serviceName || 'your service'} listed on Borderless Explore.`);
      bodyMarkup = `
        <div class="explore-service-box">
          <div class="explore-service-head">
            <span class="explore-service-kicker">${escapeHtml(post.serviceCategory || 'Partner service')}</span>
            <h3>${escapeHtml(post.serviceName || 'Trade service')}</h3>
          </div>
          <p class="explore-post-text">${escapeHtml(post.content)}</p>
          <dl class="explore-service-specs">
            ${post.serviceRegions ? `<div><dt>Regions covered</dt><dd>${escapeHtml(post.serviceRegions)}</dd></div>` : ''}
            ${post.serviceFee ? `<div><dt>Fee / rate basis</dt><dd>${escapeHtml(post.serviceFee)}</dd></div>` : ''}
          </dl>
          ${(waUrl || mailUrl) ? `
            <div class="explore-service-ctas">
              ${waUrl ? `<a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="explore-contact-btn is-primary">Contact on WhatsApp</a>` : ''}
              ${mailUrl ? `<a href="${escapeHtml(mailUrl)}" class="explore-contact-btn">Email provider</a>` : ''}
            </div>
          ` : ''}
        </div>
      `;
    } else if (type === 'product') {
      bodyMarkup = `
        <p class="explore-post-text">${escapeHtml(post.content)}</p>
        ${(post.productName || post.productOrigin || post.productPrice) ? `
          <div class="explore-spec-strip">
            ${post.productName ? `<div><span>Product</span><strong>${escapeHtml(post.productName)}</strong></div>` : ''}
            ${post.productOrigin ? `<div><span>Origin</span><strong>${escapeHtml(post.productOrigin)}</strong></div>` : ''}
            ${post.productPrice ? `<div><span>Indicative</span><strong>${escapeHtml(post.productPrice)}</strong></div>` : ''}
          </div>
        ` : ''}
      `;
    } else if (type === 'rfq') {
      bodyMarkup = `
        <p class="explore-post-text">${escapeHtml(post.content)}</p>
        ${(post.rfqCommodity || post.rfqQuantity || post.rfqDeadline) ? `
          <div class="explore-spec-strip">
            ${post.rfqCommodity ? `<div><span>Commodity</span><strong>${escapeHtml(post.rfqCommodity)}</strong></div>` : ''}
            ${post.rfqQuantity ? `<div><span>Volume</span><strong>${escapeHtml(post.rfqQuantity)}</strong></div>` : ''}
            ${post.rfqDeadline ? `<div><span>Window</span><strong>${escapeHtml(post.rfqDeadline)}</strong></div>` : ''}
          </div>
        ` : ''}
        <a href="rfqs.html" class="explore-inline-link">View open buyer requests →</a>
      `;
    } else {
      bodyMarkup = `<p class="explore-post-text">${formatParagraphs(post.content).replace(/^<p>|<\/p>$/g, '')}</p>`;
    }

    const commentsHtml = (Array.isArray(post.comments) ? post.comments : [])
      .map((comment) => `
        <div class="explore-comment-item">
          <div class="explore-comment-meta">
            <strong>${escapeHtml(comment.authorName || 'Borderless member')}</strong>
            <span>${escapeHtml(comment.authorRole || 'Member')} · ${formatRelativeTime(comment.createdAt)}</span>
          </div>
          <p>${escapeHtml(comment.text)}</p>
        </div>
      `)
      .join('');

    return `
      <article class="explore-card is-type-${type}" id="feed-post-${escapeHtml(post.id)}">
        <header class="explore-card-head">
          <div class="explore-author">
            <span class="explore-avatar" aria-hidden="true">${escapeHtml(getInitials(post.name))}</span>
            <div class="explore-author-copy">
              <div class="explore-author-line">
                <strong>${escapeHtml(post.name || 'Borderless member')}</strong>
                ${post.verified ? `<span class="explore-verified" title="Verified member">Verified</span>` : ''}
              </div>
              <small>${metaParts.join(' · ')}</small>
            </div>
          </div>
          <span class="explore-type-tag is-${type}">${escapeHtml(TYPE_LABELS[type])}</span>
        </header>

        ${bodyMarkup}

        ${safeImg ? `
          <div class="explore-card-media ${type === 'article' ? 'is-clickable' : ''}" ${type === 'article' ? `data-open-article="${escapeHtml(post.id)}" role="button" tabindex="0" aria-label="Read ${escapeHtml(post.title || 'article')}"` : ''}>
            <img src="${escapeHtml(safeImg)}" alt="${escapeHtml(post.title || post.serviceName || post.productName || post.name || 'Trade post image')}" loading="lazy" />
          </div>
        ` : ''}

        <footer class="explore-actions">
          <button type="button" class="explore-action-btn ${liked ? 'is-active' : ''}" data-reaction="like" data-post-id="${escapeHtml(post.id)}" aria-pressed="${liked}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
            <span>${liked ? 'Liked' : 'Like'}</span>
            <b>${Number(post.stats?.likes || 0)}</b>
          </button>
          <button type="button" class="explore-action-btn ${isCommentsOpen ? 'is-active' : ''}" data-toggle-comments="${escapeHtml(post.id)}" aria-expanded="${isCommentsOpen}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <span>Comment</span>
            <b>${commentCount}</b>
          </button>
          <button type="button" class="explore-action-btn" data-share-post="${escapeHtml(post.id)}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            <span>Share</span>
            <b>${Number(post.stats?.shares || 0)}</b>
          </button>
          <button type="button" class="explore-action-btn explore-save-btn ${saved ? 'is-active' : ''}" data-reaction="save" data-post-id="${escapeHtml(post.id)}" aria-pressed="${saved}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="${saved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            <span>${saved ? 'Saved' : 'Save'}</span>
          </button>
        </footer>

        <div class="explore-comments" data-comments-for="${escapeHtml(post.id)}" ${isCommentsOpen ? '' : 'hidden'}>
          <div class="explore-comment-list">
            ${commentsHtml || '<p class="explore-side-empty">No comments yet. Start the discussion.</p>'}
          </div>
          <form class="explore-comment-form" data-comment-form="${escapeHtml(post.id)}">
            <input type="text" name="authorName" placeholder="Your name (optional)" maxlength="80" aria-label="Commenter name" />
            <div class="explore-comment-row">
              <input type="text" name="text" placeholder="Add a practical comment or question..." maxlength="1000" required aria-label="Comment text" />
              <button type="submit">Post</button>
            </div>
          </form>
        </div>
      </article>
    `;
  }

  function renderFeed() {
    const container = document.getElementById('exploreFeedStream');
    if (!container) return;
    if (!state.posts.length) {
      container.innerHTML = `
        <div class="explore-empty">
          <h3>No matching posts yet</h3>
          <p>Try clearing your filter or publish the first post for this topic.</p>
          <button type="button" class="phase-button phase-button-secondary" id="exploreResetEmpty">Reset filters</button>
        </div>
      `;
      const resetBtn = document.getElementById('exploreResetEmpty');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          state.filterType = 'all';
          state.query = '';
          const searchEl = document.getElementById('exploreSearchInput');
          if (searchEl) searchEl.value = '';
          updateFilterUI();
          loadFeed();
        });
      }
      return;
    }
    container.innerHTML = state.posts.map(renderPostCard).join('');
  }

  function updateFilterUI() {
    document.querySelectorAll('[data-filter-type]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.filterType === state.filterType);
    });
    const clearTopic = document.getElementById('exploreClearTopic');
    if (clearTopic) clearTopic.hidden = !state.query.trim();
    document.querySelectorAll('[data-topic]').forEach((chip) => {
      chip.classList.toggle('is-active', state.query.trim().toLowerCase() === chip.dataset.topic.toLowerCase());
    });
  }

  async function loadSidebarData() {
    const partnerWrap = document.getElementById('explorePartners');
    const contribWrap = document.getElementById('exploreContributors');

    try {
      const res = await fetch('/api/partners');
      if (res.ok) {
        const data = await res.json();
        const activePartners = (Array.isArray(data.items) ? data.items : []).filter((p) => p.active !== false).slice(0, 4);
        if (partnerWrap) {
          if (!activePartners.length) {
            partnerWrap.innerHTML = '<p class="explore-side-empty">No partners listed yet.</p>';
          } else {
            partnerWrap.innerHTML = activePartners.map((p) => {
              const serviceLabel = (p.serviceTypes || []).map((t) => ({
                logistics: 'Logistics',
                quality: 'Inspection',
                payment: 'Payments',
                intelligence: 'Intelligence',
              }[t] || t)).join(' · ');
              const waUrl = buildSafeWhatsAppUrl(p.contactPhone, `Hello ${p.name}, connecting via Borderless Explore.`);
              const mailUrl = buildSafeMailtoUrl(p.contactEmail, `Inquiry via Borderless Explore`);
              return `
                <div class="explore-partner-item">
                  <strong>${escapeHtml(p.name)}</strong>
                  <small>${escapeHtml(serviceLabel || 'Trade service')}${p.countriesCovered?.length ? ` · ${escapeHtml(p.countriesCovered.slice(0, 2).join(', '))}` : ''}</small>
                  ${(waUrl || mailUrl) ? `
                    <div class="explore-mini-links">
                      ${waUrl ? `<a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
                      ${mailUrl ? `<a href="${escapeHtml(mailUrl)}">Email</a>` : ''}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('');
          }
        }
      }
    } catch {
      if (partnerWrap) partnerWrap.innerHTML = '<p class="explore-side-empty">Partner directory unavailable.</p>';
    }

    try {
      const res = await fetch('/api/businesses?status=verified');
      if (res.ok) {
        const data = await res.json();
        const list = (Array.isArray(data.items) ? data.items : []).slice(0, 5);
        if (contribWrap) {
          if (!list.length) {
            contribWrap.innerHTML = '<p class="explore-side-empty">Verified businesses will appear here.</p>';
          } else {
            contribWrap.innerHTML = list.map((b) => `
              <a class="explore-contributor-item" href="company.html?id=${encodeURIComponent(b.id)}">
                <span class="explore-avatar is-sm" aria-hidden="true">${escapeHtml(getInitials(b.name))}</span>
                <div>
                  <strong>${escapeHtml(b.name)}</strong>
                  <small>${escapeHtml(b.role === 'buyer' ? 'Verified buyer' : 'Verified exporter')} · ${escapeHtml(b.country || '')}</small>
                </div>
              </a>
            `).join('');
          }
        }
      }
    } catch {
      if (contribWrap) contribWrap.innerHTML = '<p class="explore-side-empty">Contributors unavailable.</p>';
    }
  }

  function openArticleModal(postId) {
    const post = state.posts.find((item) => item.id === postId);
    const modal = document.getElementById('articleModal');
    const kicker = document.getElementById('articleModalKicker');
    const content = document.getElementById('articleModalContent');
    if (!post || !modal || !content) return;

    const safeImg = sanitizeImageSrc(post.image);
    if (kicker) {
      kicker.textContent = [post.category || 'Article', post.corridor, post.readTime].filter(Boolean).join(' · ');
    }

    content.innerHTML = `
      <h2 id="articleModalTitle">${escapeHtml(post.title || 'Article')}</h2>
      <div class="explore-modal-author">
        <span class="explore-avatar is-sm" aria-hidden="true">${escapeHtml(getInitials(post.name))}</span>
        <div>
          <strong>${escapeHtml(post.name || 'Borderless contributor')}</strong>
          <small>${escapeHtml(post.authorRole || 'Contributor')} · ${formatRelativeTime(post.createdAt)}</small>
        </div>
      </div>
      ${safeImg ? `<div class="explore-modal-cover"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(post.title || 'Article cover')}" /></div>` : ''}
      <div class="explore-modal-body">${formatParagraphs(post.content)}</div>
      <div class="explore-modal-footer">
        <button type="button" class="phase-button phase-button-secondary" data-share-post="${escapeHtml(post.id)}">Share article</button>
        <a href="rfqs.html#request" class="phase-button phase-button-primary">Post a buyer request →</a>
      </div>
    `;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeArticleModal() {
    const modal = document.getElementById('articleModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  async function toggleReaction(postId, action) {
    const post = state.posts.find((item) => item.id === postId);
    if (!post) return;
    const prev = Boolean(state.reactions[postId]?.[action]);
    const next = !prev;

    try {
      const res = await fetch(`/api/feed/${encodeURIComponent(postId)}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, active: next }),
      });
      if (!res.ok) throw new Error('Reaction failed');
      const data = await res.json();
      state.reactions[postId] = { ...(state.reactions[postId] || {}), [action]: next };
      saveReactions();
      if (data.item) {
        post.stats = data.item.stats;
      }
      renderFeed();
    } catch {
      showToast('Could not save reaction. Please retry.');
    }
  }

  async function sharePost(postId) {
    const url = `${window.location.origin}${window.location.pathname}#post=${encodeURIComponent(postId)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      showToast('Post link copied to clipboard.');
    } catch {
      showToast('Link ready in the address bar.');
    }
    try {
      const res = await fetch(`/api/feed/${encodeURIComponent(postId)}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'share', active: true }),
      });
      if (res.ok) {
        const data = await res.json();
        const post = state.posts.find((item) => item.id === postId);
        if (post && data.item) {
          post.stats = data.item.stats;
          renderFeed();
        }
      }
    } catch {
      // Non-fatal.
    }
  }

  function bindEvents() {
    document.getElementById('exploreJumpComposer')?.addEventListener('click', () => {
      setComposeType(state.composeType, { scroll: true });
    });

    document.querySelectorAll('[data-compose-type]').forEach((btn) => {
      btn.addEventListener('click', () => setComposeType(btn.dataset.composeType));
    });

    document.querySelectorAll('[data-quick-compose]').forEach((btn) => {
      btn.addEventListener('click', () => setComposeType(btn.dataset.quickCompose, { scroll: true }));
    });

    document.getElementById('explorePresetToggle')?.addEventListener('click', () => {
      const grid = document.getElementById('explorePresetGrid');
      if (grid) grid.hidden = !grid.hidden;
    });

    document.querySelectorAll('[data-preset-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setPreviewImage(btn.dataset.presetImg);
        const grid = document.getElementById('explorePresetGrid');
        if (grid) grid.hidden = true;
      });
    });

    document.getElementById('exploreImageClear')?.addEventListener('click', () => {
      setPreviewImage('');
      const input = document.getElementById('exploreImageInput');
      if (input) input.value = '';
    });

    document.getElementById('exploreImageInput')?.addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        showComposeFeedback('Use a PNG, JPG, or WebP image.', true);
        event.target.value = '';
        return;
      }
      if (file.size > 3 * 1024 * 1024) {
        showComposeFeedback('Image must be 3 MB or smaller.', true);
        event.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPreviewImage(reader.result);
        }
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('exploreComposeForm')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fd = new FormData(form);
      const type = state.composeType;

      const payload = {
        type,
        name: String(fd.get('name') || '').trim() || 'Borderless member',
        authorRole: String(fd.get('authorRole') || '').trim(),
        corridor: String(fd.get('corridor') || '').trim(),
        content: String(fd.get('content') || '').trim(),
        image: state.selectedImage,
        title: String(fd.get('title') || '').trim(),
        category: String(fd.get('category') || '').trim(),
        excerpt: String(fd.get('excerpt') || '').trim(),
        serviceName: String(fd.get('serviceName') || '').trim(),
        serviceCategory: String(fd.get('serviceCategory') || '').trim(),
        serviceRegions: String(fd.get('serviceRegions') || '').trim(),
        serviceFee: String(fd.get('serviceFee') || '').trim(),
        contactPhone: String(fd.get('contactPhone') || '').trim(),
        contactEmail: String(fd.get('contactEmail') || '').trim(),
        productName: String(fd.get('productName') || '').trim(),
        productOrigin: String(fd.get('productOrigin') || '').trim(),
        productPrice: String(fd.get('productPrice') || '').trim(),
        rfqCommodity: String(fd.get('rfqCommodity') || '').trim(),
        rfqQuantity: String(fd.get('rfqQuantity') || '').trim(),
        rfqDeadline: String(fd.get('rfqDeadline') || '').trim(),
      };

      if (type === 'article' && !payload.title) {
        showComposeFeedback('Add a headline before publishing your article.', true);
        return;
      }
      if (type === 'service' && !payload.serviceName) {
        showComposeFeedback('Add a service name before promoting your listing.', true);
        return;
      }
      if (!payload.content) {
        showComposeFeedback('Write your post content before publishing.', true);
        return;
      }

      const submitBtn = document.getElementById('exploreSubmitBtn');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const res = await fetch('/api/feed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showComposeFeedback(data.error || 'Could not publish your post.', true);
          return;
        }
        form.reset();
        setPreviewImage('');
        state.filterType = 'all';
        state.sort = 'latest';
        const sortEl = document.getElementById('exploreSortSelect');
        if (sortEl) sortEl.value = 'latest';
        updateFilterUI();
        showComposeFeedback(`Published your ${TYPE_LABELS[type].toLowerCase()} to the feed.`);
        showToast(`${TYPE_LABELS[type]} published.`);
        await Promise.all([loadFeed(), refreshSummaryCounts()]);
      } catch {
        showComposeFeedback('Network error while publishing. Please try again.', true);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    document.querySelectorAll('[data-filter-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterType = btn.dataset.filterType;
        updateFilterUI();
        loadFeed();
      });
    });

    let searchTimer = null;
    document.getElementById('exploreSearchInput')?.addEventListener('input', (event) => {
      state.query = event.target.value;
      updateFilterUI();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadFeed, 180);
    });

    document.getElementById('exploreSortSelect')?.addEventListener('change', (event) => {
      state.sort = event.target.value;
      loadFeed();
    });

    document.querySelectorAll('[data-topic]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const topic = chip.dataset.topic;
        state.query = state.query.trim().toLowerCase() === topic.toLowerCase() ? '' : topic;
        const searchEl = document.getElementById('exploreSearchInput');
        if (searchEl) searchEl.value = state.query;
        updateFilterUI();
        loadFeed();
      });
    });

    document.getElementById('exploreClearTopic')?.addEventListener('click', () => {
      state.query = '';
      const searchEl = document.getElementById('exploreSearchInput');
      if (searchEl) searchEl.value = '';
      updateFilterUI();
      loadFeed();
    });

    document.getElementById('exploreFeedStream')?.addEventListener('click', (event) => {
      const openArticle = event.target.closest('[data-open-article]');
      if (openArticle) {
        openArticleModal(openArticle.dataset.openArticle);
        return;
      }
      const reactBtn = event.target.closest('[data-reaction]');
      if (reactBtn) {
        toggleReaction(reactBtn.dataset.postId, reactBtn.dataset.reaction);
        return;
      }
      const toggleCommentsBtn = event.target.closest('[data-toggle-comments]');
      if (toggleCommentsBtn) {
        const postId = toggleCommentsBtn.dataset.toggleComments;
        if (state.openComments.has(postId)) {
          state.openComments.delete(postId);
        } else {
          state.openComments.add(postId);
        }
        renderFeed();
        return;
      }
      const shareBtn = event.target.closest('[data-share-post]');
      if (shareBtn) {
        sharePost(shareBtn.dataset.sharePost);
      }
    });

    document.getElementById('exploreFeedStream')?.addEventListener('keydown', (event) => {
      const trigger = event.target.closest('[data-open-article]');
      if (trigger && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        openArticleModal(trigger.dataset.openArticle);
      }
    });

    document.getElementById('exploreFeedStream')?.addEventListener('submit', async (event) => {
      const form = event.target.closest('[data-comment-form]');
      if (!form) return;
      event.preventDefault();
      const postId = form.dataset.commentForm;
      const fd = new FormData(form);
      const text = String(fd.get('text') || '').trim();
      const authorName = String(fd.get('authorName') || '').trim() || 'Borderless member';
      if (!text) return;

      const btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;

      try {
        const res = await fetch(`/api/feed/${encodeURIComponent(postId)}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ authorName, authorRole: 'Community member', text }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast(data.error || 'Could not post comment.');
          return;
        }
        const post = state.posts.find((item) => item.id === postId);
        if (post && data.post) {
          post.comments = data.post.comments;
          post.stats = data.post.stats;
        }
        state.openComments.add(postId);
        renderFeed();
        showToast('Comment posted.');
      } catch {
        showToast('Could not post comment right now.');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    document.getElementById('articleModal')?.addEventListener('click', (event) => {
      if (event.target.closest('[data-close-modal]')) {
        closeArticleModal();
        return;
      }
      const shareBtn = event.target.closest('[data-share-post]');
      if (shareBtn) {
        sharePost(shareBtn.dataset.sharePost);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeArticleModal();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupMobileMenu();
    setComposeType('update');
    bindEvents();
    loadFeed();
    refreshSummaryCounts();
    loadSidebarData();
  });
})();
