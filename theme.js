(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.colorScheme = 'light';
  try {
    localStorage.removeItem('borderless-theme');
  } catch {}

  const MOBILE_WORKSPACE_LINKS = [
    { href: 'dashboard.html', label: 'Trade scorecard' },
    { href: 'profile.html', label: 'Business profile' },
    { href: 'onboarding.html', label: 'Register company' },
    { href: 'admin.html', label: 'Operations' },
  ];

  function isLinkActive(link, currentPage, currentHash) {
    try {
      const destination = new URL(link.href, window.location.href);
      const destPage = destination.pathname.split('/').pop() || 'index.html';
      if (destPage === 'companies.html' && currentPage === 'company.html') return true;
      if (destPage === 'sourcing-hub.html' && currentPage === 'research.html') return true;
      if (destPage !== currentPage) return false;
      if (destination.hash) {
        return currentHash === destination.hash;
      }
      return true;
    } catch {
      return false;
    }
  }

  function prepareNavigation() {
    const headers = document.querySelectorAll('.hubx-main-nav');
    const controllers = [];
    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    const currentHash = window.location.hash;

    headers.forEach((header, index) => {
      const navigation = header.querySelector('.hubx-nav-links');
      if (!navigation) return;

      navigation.querySelectorAll('a[href]').forEach((link) => {
        const active = isLinkActive(link, currentPage, currentHash);
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });

      const actions = header.querySelector('.hubx-nav-actions');
      let menu = header.querySelector('.hubx-mobile-menu, .phase-mobile-menu');
      if (!menu) {
        menu = document.createElement('div');
        menu.className = 'hubx-mobile-menu';
        header.append(menu);
      }

      menu.id ||= `mobile-navigation-${index + 1}`;
      if (menu.children.length === 0) {
        const seenLinks = new Set();
        const linkSources = [navigation, actions].filter(Boolean);
        linkSources.forEach((source) =>
          source.querySelectorAll('a[href]').forEach((sourceLink) => {
            const href = sourceLink.getAttribute('href');
            if (!href || href === '#' || seenLinks.has(href)) return;
            seenLinks.add(href);
            const link = sourceLink.cloneNode(true);
            if (link.classList.contains('hubx-cta')) {
              link.classList.add('mobile-cta-link');
            }
            const active = isLinkActive(sourceLink, currentPage, currentHash);
            link.classList.toggle('active', active);
            if (active) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
            menu.append(link);
          })
        );

        MOBILE_WORKSPACE_LINKS.forEach(({ href, label }) => {
          if (seenLinks.has(href)) return;
          seenLinks.add(href);
          const extra = document.createElement('a');
          extra.href = href;
          extra.textContent = label;
          extra.className = 'mobile-secondary-link';
          if (currentPage === href) {
            extra.classList.add('active');
            extra.setAttribute('aria-current', 'page');
          }
          menu.append(extra);
        });
      }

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
      controllers.push({ toggle, menu });
    });

    const closeMenu = ({ toggle, menu }, returnFocus = false) => {
      menu.hidden = true;
      menu.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open navigation');
      toggle.textContent = 'Menu';
      if (returnFocus) toggle.focus();
    };

    controllers.forEach((controller) => {
      controller.toggle.addEventListener('click', () => {
        const open = !controller.menu.hidden;
        controllers.forEach((item) => closeMenu(item));
        if (!open) {
          controller.menu.hidden = false;
          controller.menu.classList.add('open');
          controller.toggle.setAttribute('aria-expanded', 'true');
          controller.toggle.setAttribute('aria-label', 'Close navigation');
          controller.toggle.textContent = 'Close';
        }
      });
      controller.menu.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('a')) closeMenu(controller);
      });
    });

    document.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      controllers.forEach((controller) => {
        if (!controller.toggle.closest('.hubx-main-nav')?.contains(event.target)) closeMenu(controller);
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const openController = controllers.find(({ menu }) => !menu.hidden);
      if (openController) closeMenu(openController, true);
    });

    window.matchMedia('(min-width: 961px)').addEventListener('change', () => {
      controllers.forEach((controller) => closeMenu(controller));
    });

    window.addEventListener('hashchange', () => {
      const nextHash = window.location.hash;
      headers.forEach((header) => {
        header.querySelectorAll('.hubx-nav-links a[href]').forEach((link) => {
          const active = isLinkActive(link, currentPage, nextHash);
          link.classList.toggle('active', active);
          if (active) link.setAttribute('aria-current', 'page');
          else link.removeAttribute('aria-current');
        });
      });
    });
  }

  function initialize() {
    prepareNavigation();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
