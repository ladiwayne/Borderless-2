(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.colorScheme = 'light';
  try {
    localStorage.removeItem('borderless-theme');
  } catch {}

  const WORKSPACE_MENU_GROUPS = [
    {
      label: 'Tools & intelligence',
      items: [
        { href: 'index.html#tariff', label: 'Tariff calculator', hint: 'Landed cost & duty estimator' },
        { href: 'sourcing-hub.html', label: 'Market research', hint: 'Corridor demand & briefs' },
        { href: 'dashboard.html', label: 'Buyer & exporter desk', hint: 'Role workspace & scorecard' },
      ],
    },
    {
      label: 'Company & operations',
      items: [
        { href: 'onboarding.html', label: 'Register company', hint: 'Buyer or exporter setup' },
        { href: 'profile.html', label: 'Company profile', hint: 'Buyer & exporter verification' },
        { href: 'admin.html', label: 'Operations console', hint: 'Verification & matching' },
      ],
    },
  ];

  const WORKSPACE_PAGE_SET = new Set([
    'sourcing-hub.html',
    'research.html',
    'dashboard.html',
    'onboarding.html',
    'profile.html',
    'admin.html',
  ]);

  function isLinkActive(linkHref, currentPage, currentHash) {
    try {
      const destination = new URL(linkHref, window.location.href);
      const destPage = destination.pathname.split('/').pop() || 'index.html';
      if (destPage === 'companies.html' && currentPage === 'company.html') return true;
      if (destPage === 'sourcing-hub.html' && currentPage === 'research.html') return true;
      if (destPage !== currentPage) return false;
      if (destination.hash) {
        return currentHash === destination.hash;
      }
      return !currentHash || currentPage !== 'index.html';
    } catch {
      return false;
    }
  }

  function enhanceDesktopNavigation(navigation, currentPage, currentHash) {
    // Keep the top bar concise: Supply, Requests, Trades, Explore, Companies + Workspace dropdown
    const researchLink = navigation.querySelector('a[href="sourcing-hub.html"]');
    if (researchLink) {
      researchLink.remove();
    }

    navigation.querySelectorAll(':scope > a[href]').forEach((link) => {
      const active = isLinkActive(link.getAttribute('href') || '', currentPage, currentHash);
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    if (navigation.querySelector('.hubx-nav-dropdown')) return null;

    const dropdown = document.createElement('div');
    dropdown.className = 'hubx-nav-dropdown';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hubx-nav-dropdown-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-haspopup', 'true');
    btn.innerHTML = '<span>Workspace</span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

    if (WORKSPACE_PAGE_SET.has(currentPage) || (currentPage === 'index.html' && currentHash === '#tariff')) {
      btn.classList.add('active');
    }

    const panel = document.createElement('div');
    panel.className = 'hubx-nav-dropdown-menu';
    panel.hidden = true;
    panel.setAttribute('role', 'menu');

    WORKSPACE_MENU_GROUPS.forEach((group, groupIndex) => {
      if (groupIndex > 0) {
        const divider = document.createElement('div');
        divider.className = 'hubx-dropdown-divider';
        divider.setAttribute('role', 'separator');
        panel.append(divider);
      }

      const groupLabel = document.createElement('span');
      groupLabel.className = 'hubx-dropdown-group-label';
      groupLabel.textContent = group.label;
      panel.append(groupLabel);

      group.items.forEach(({ href, label, hint }) => {
        const item = document.createElement('a');
        item.href = href;
        item.setAttribute('role', 'menuitem');
        item.className = 'hubx-dropdown-item';
        const active = isLinkActive(href, currentPage, currentHash);
        if (active) {
          item.classList.add('active');
          item.setAttribute('aria-current', 'page');
        }
        const titleEl = document.createElement('strong');
        titleEl.textContent = label;
        const hintEl = document.createElement('small');
        hintEl.textContent = hint;
        item.append(titleEl, hintEl);
        panel.append(item);
      });
    });

    dropdown.append(btn, panel);
    navigation.append(dropdown);
    return { dropdown, btn, panel };
  }

  function buildMobileMenu(menu, navigation, actions, currentPage, currentHash) {
    menu.innerHTML = '';

    // 1. Quick account & primary action buttons at top of mobile drawer
    const actionWrap = document.createElement('div');
    actionWrap.className = 'mobile-menu-actions';

    const accountHref = actions?.querySelector('a.hubx-link')?.getAttribute('href') || 'account.html';
    const accountLabel = actions?.querySelector('a.hubx-link')?.textContent?.trim() || 'Sign in';
    const ctaHref = actions?.querySelector('a.hubx-cta')?.getAttribute('href') || 'rfqs.html#request';
    const ctaLabel = actions?.querySelector('a.hubx-cta')?.textContent?.trim() || 'Post request';

    const accBtn = document.createElement('a');
    accBtn.href = accountHref;
    accBtn.className = 'mobile-action-secondary';
    accBtn.setAttribute('data-nav-account-link', 'true');
    accBtn.textContent = accountLabel;

    const postBtn = document.createElement('a');
    postBtn.href = ctaHref;
    postBtn.className = 'mobile-action-primary';
    postBtn.textContent = ctaLabel;

    actionWrap.append(accBtn, postBtn);
    menu.append(actionWrap);

    // 2. Core marketplace section
    const coreLabel = document.createElement('span');
    coreLabel.className = 'hubx-mobile-section-label';
    coreLabel.textContent = 'Marketplace';
    menu.append(coreLabel);

    navigation.querySelectorAll(':scope > a[href]').forEach((sourceLink) => {
      const href = sourceLink.getAttribute('href');
      if (!href || href === '#') return;
      const link = document.createElement('a');
      link.href = href;
      link.textContent = sourceLink.textContent?.trim() || '';
      const active = isLinkActive(href, currentPage, currentHash);
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      menu.append(link);
    });

    // 3. Tools & workspace groups
    WORKSPACE_MENU_GROUPS.forEach((group) => {
      const label = document.createElement('span');
      label.className = 'hubx-mobile-section-label';
      label.textContent = group.label;
      menu.append(label);

      group.items.forEach(({ href, label: itemLabel }) => {
        const link = document.createElement('a');
        link.href = href;
        link.textContent = itemLabel;
        link.className = 'mobile-secondary-link';
        const active = isLinkActive(href, currentPage, currentHash);
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        menu.append(link);
      });
    });
  }

  async function hydrateAccountMenuState() {
    try {
      const res = await fetch('/api/account/me', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data?.authenticated || !data?.item) return;

      const roleMap = { ops: 'Ops', supplier: 'Exporter', buyer: 'Buyer' };
      const roleLabel = roleMap[data.item.role] || 'Account';
      const labelText = `Account · ${roleLabel}`;

      document.querySelectorAll('.hubx-nav-actions a.hubx-link, [data-nav-account-link]').forEach((link) => {
        link.textContent = labelText;
        link.classList.add('is-signed-in');
      });
    } catch {
      // keep default Sign in label silently if offline
    }
  }

  function prepareNavigation() {
    const headers = document.querySelectorAll('.hubx-main-nav');
    const mobileControllers = [];
    const dropdownControllers = [];
    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    const currentHash = window.location.hash;

    headers.forEach((header, index) => {
      const navigation = header.querySelector('.hubx-nav-links');
      if (!navigation) return;

      const dropdownCtrl = enhanceDesktopNavigation(navigation, currentPage, currentHash);
      if (dropdownCtrl) dropdownControllers.push(dropdownCtrl);

      const actions = header.querySelector('.hubx-nav-actions');
      if (actions && actions.querySelector('#notifBellBtn')) {
        actions.classList.add('has-mobile-bell');
      }

      let menu = header.querySelector('.hubx-mobile-menu, .phase-mobile-menu');
      if (!menu) {
        menu = document.createElement('div');
        menu.className = 'hubx-mobile-menu';
        header.append(menu);
      }

      menu.id ||= `mobile-navigation-${index + 1}`;
      buildMobileMenu(menu, navigation, actions, currentPage, currentHash);

      let toggle = header.querySelector('.hubx-mobile-toggle');
      if (!toggle) {
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'hubx-mobile-toggle';
        toggle.textContent = 'Menu';
        header.querySelector('.hubx-nav-inner')?.insertBefore(toggle, navigation);
      }
      toggle.dataset.mobileNavToggle = '';
      toggle.setAttribute('aria-controls', menu.id);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open navigation');
      menu.dataset.mobileNavMenu = '';
      menu.hidden = true;
      mobileControllers.push({ toggle, menu });
    });

    const closeDropdown = ({ btn, panel }, returnFocus = false) => {
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (returnFocus) btn.focus();
    };

    const closeMobileMenu = ({ toggle, menu }, returnFocus = false) => {
      menu.hidden = true;
      menu.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open navigation');
      toggle.textContent = 'Menu';
      if (returnFocus) toggle.focus();
    };

    dropdownControllers.forEach((ctrl) => {
      ctrl.btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const isOpen = !ctrl.panel.hidden;
        dropdownControllers.forEach((c) => closeDropdown(c));
        if (!isOpen) {
          ctrl.panel.hidden = false;
          ctrl.btn.setAttribute('aria-expanded', 'true');
        }
      });
      ctrl.panel.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('a')) {
          closeDropdown(ctrl);
        }
      });
    });

    mobileControllers.forEach((controller) => {
      controller.toggle.addEventListener('click', () => {
        const open = !controller.menu.hidden;
        mobileControllers.forEach((item) => closeMobileMenu(item));
        if (!open) {
          controller.menu.hidden = false;
          controller.menu.classList.add('open');
          controller.toggle.setAttribute('aria-expanded', 'true');
          controller.toggle.setAttribute('aria-label', 'Close navigation');
          controller.toggle.textContent = 'Close';
        }
      });
      controller.menu.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('a')) closeMobileMenu(controller);
      });
    });

    document.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      mobileControllers.forEach((controller) => {
        if (!controller.toggle.closest('.hubx-main-nav')?.contains(event.target)) closeMobileMenu(controller);
      });
      dropdownControllers.forEach((ctrl) => {
        if (!ctrl.dropdown.contains(event.target)) closeDropdown(ctrl);
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const openMobile = mobileControllers.find(({ menu }) => !menu.hidden);
      if (openMobile) closeMobileMenu(openMobile, true);
      const openDrop = dropdownControllers.find(({ panel }) => !panel.hidden);
      if (openDrop) closeDropdown(openDrop, true);
    });

    window.matchMedia('(min-width: 961px)').addEventListener('change', () => {
      mobileControllers.forEach((controller) => closeMobileMenu(controller));
    });

    window.addEventListener('hashchange', () => {
      const nextHash = window.location.hash;
      headers.forEach((header) => {
        header.querySelectorAll('.hubx-nav-links > a[href]').forEach((link) => {
          const active = isLinkActive(link.getAttribute('href') || '', currentPage, nextHash);
          link.classList.toggle('active', active);
          if (active) link.setAttribute('aria-current', 'page');
          else link.removeAttribute('aria-current');
        });
      });
    });
  }

  function initialize() {
    prepareNavigation();
    hydrateAccountMenuState();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
