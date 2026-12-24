(() => {
  'use strict';

  const $ = (selector, parent = document) => parent.querySelector(selector);
  const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
  const feed = $('#feed');
  const library = $('#library');
  const grid = $('#library-grid');
  const search = $('#search-input');
  const dialog = $('#login-dialog');
  const deleteDialog = $('#delete-dialog');
  const unsave = $('#delete-unsave');
  const confirmDelete = $('#delete-confirm');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pageSize = 24;
  const dateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });
  const count = number => number.toLocaleString('en-US');
  const typeNames = { reel: 'Reel', video: 'Video', photo: 'Photo', carousel: 'Carousel' };
  const typeIcons = { reel: 'feed', video: 'feed', photo: 'photo', carousel: 'stack' };

  const state = {
    view: 'feed', kind: 'all', query: '', records: [], total: 0, offset: 0, more: false,
    index: 0, gridTop: 0, loading: true, failed: false, pending: 0,
    status: null, syncing: false, muted: true
  };
  try {
    state.muted = localStorage.getItem('insta-saver.muted') !== 'false';
    unsave.checked = localStorage.getItem('insta-saver.unsave') !== 'false';
  } catch { /* Private browsing */ }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function button(className, label, action, text) {
    const node = element('button', className, text);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.addEventListener('click', action);
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.append(use);
    return svg;
  }

  // API strings go into text nodes. Only local files can become media sources.
  function localMedia(path) {
    if (!path) return '';
    try {
      const url = new URL(path, location.origin);
      return url.origin === location.origin && url.pathname.startsWith('/media/') ? url.href : '';
    } catch { return ''; }
  }

  function instagramLink(value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && /(^|\.)instagram\.com$/.test(url.hostname)) return url.href;
    } catch { /* The file can still be viewed locally. */ }
    return '';
  }

  async function request(path, options = {}) {
    const response = await fetch(path, { cache: 'no-store', ...options });
    const data = await response.json();
    if (!response.ok || data.ok === false) {
      const error = new Error(data.message || 'Request failed (' + response.status + ').');
      error.status = response.status;
      error.code = data.error;
      throw error;
    }
    return data;
  }

  function post(path, body = {}) {
    return request(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
  }

  // The pixel animals in pets.js react to these; nothing here depends on them.
  function emit(name, detail = {}) {
    document.dispatchEvent(new CustomEvent('saver:' + name, { detail }));
  }

  function toast(message, error = false) {
    const region = $('#toast-region');
    const note = element('div', error ? 'toast error' : 'toast');
    note.append(icon(error ? 'info' : 'check'), document.createTextNode(message));
    if (region.childElementCount >= 3) region.firstElementChild.remove();
    region.append(note);
    setTimeout(() => {
      note.classList.add('leaving');
      setTimeout(() => note.remove(), 220);
    }, 3000);
  }

  // Shared collection. A record always has a snap point. Only nearby records
  // have a media frame, and thumbnails are built on the first visit to Library.
  const mounted = new Set();
  let visible = null;
  let listRequest = null;
  let deleteTarget = null;

  // Reloading the page returns to the reel being watched. This lasts as long as the tab,
  // so opening the app afresh still starts with the newest save.
  let place = null;
  try { place = JSON.parse(sessionStorage.getItem('insta-saver.place')); } catch { /* Start at the top. */ }

  function rememberPlace() {
    const id = state.records[state.index]?.item.id;
    try {
      if (state.index && id) sessionStorage.setItem('insta-saver.place', JSON.stringify({ id, index: state.index }));
      else sessionStorage.removeItem('insta-saver.place');
    } catch { /* The next reload starts at the top. */ }
  }

  function makeRecord(item) {
    const card = element('article', 'feed-card');
    card.setAttribute('aria-label', typeNames[item.kind] + ' by @' + item.username);
    card.inert = true;
    return { item, card, slide: 0, video: null, held: false, seeking: false };
  }

  function clearRecords() {
    feedObserver.disconnect();
    visible = null;
    for (const record of mounted) unmount(record);
    feed.replaceChildren();
    grid.replaceChildren();
    state.records = [];
    state.index = state.offset = state.gridTop = 0;
    state.more = false;
  }

  function indexRecords(start) {
    for (let i = start; i < state.records.length; i++) {
      state.records[i].index = i;
      state.records[i].card.dataset.index = i;
    }
  }

  function addRecords(items, prepend) {
    const ids = new Set(state.records.map(record => record.item.id));
    const fresh = [];
    for (const item of items) {
      if (ids.has(item.id)) continue;
      ids.add(item.id);
      fresh.push(makeRecord(item));
    }
    if (!fresh.length) return;
    if (prepend) {
      state.records.unshift(...fresh);
      feed.prepend(...fresh.map(record => record.card));
    } else {
      state.records.push(...fresh);
      feed.append(...fresh.map(record => record.card));
    }
    indexRecords(prepend ? 0 : state.records.length - fresh.length);
    if (!feed.hidden) for (const record of fresh) feedObserver.observe(record.card);
    if (!library.hidden || grid.childElementCount) addTiles(fresh, prepend);
  }

  function atTop() {
    return !document.fullscreenElement && !deleteTarget &&
      (state.view === 'feed' ? feed : library).scrollTop <= 2;
  }

  async function loadItems(mode = 'reset') {
    const reset = mode === 'reset';
    const append = mode === 'more';
    if (deleteTarget && !reset) return;
    if (append && (!state.more || (listRequest && !listRequest.signal.aborted))) return;
    listRequest?.abort();
    const task = new AbortController();
    listRequest = task;
    $('#retry-page').hidden = true;
    $('#content').setAttribute('aria-busy', 'true');
    if (reset) {
      clearRecords();
      state.pending = state.total = 0;
      state.loading = true;
      state.failed = false;
      renderView();
    }
    const params = new URLSearchParams({
      offset: append ? state.offset : 0, limit: pageSize, q: state.query, kind: state.kind
    });
    const pending = state.pending;
    try {
      const back = reset && !state.query && state.kind === 'all' ? place : null;
      if (back) params.set('limit', 100);
      const page = await request('/api/items?' + params, { signal: task.signal });
      // Newer saves may have pushed the reel further down, so look a little past where it was.
      while (back && page.has_more && page.items.length < back.index + 200 &&
          !page.items.some(item => item.id === back.id)) {
        params.set('offset', page.items.length);
        const next = await request('/api/items?' + params, { signal: task.signal });
        if (!next.items.length) break;
        page.items.push(...next.items);
        page.has_more = next.has_more;
      }
      if (task.signal.aborted) return;
      // A sync can complete while the user is scrolling or changing filters.
      if (mode === 'auto' && !atTop()) return;
      const prepend = !reset && !append;
      if (prepend) {
        // A whole new page with no overlap leaves a gap. Continue paging
        // from the new head in that case, so no saves are skipped.
        const first = state.records[0]?.item.id;
        if (!page.items.some(item => item.id === first)) clearRecords();
        state.index = state.gridTop = 0;
        state.pending = Math.max(0, state.pending - pending);
      }
      addRecords(page.items, prepend);
      if (reset) {
        const found = back ? state.records.findIndex(record => record.item.id === back.id) : 0;
        // If it has been deleted, stay in the same spot.
        state.index = found < 0 ? Math.max(0, Math.min(back.index, state.records.length - 1)) : found;
        place = null;
      }
      state.total = page.total;
      state.offset = prepend ? state.records.length : state.offset + page.items.length;
      state.more = prepend ? state.offset < page.total : page.has_more && page.items.length > 0;
      state.failed = false;
      state.loading = false;
      renderView(prepend);
    } catch (error) {
      if (task.signal.aborted) return;
      if (reset) {
        state.failed = true;
        state.loading = false;
        renderView();
      } else {
        if (append) $('#retry-page').hidden = false;
        toast('Couldn’t load saves. Try again.', true);
      }
    } finally {
      if (task === listRequest) {
        listRequest = null;
        $('#content').setAttribute('aria-busy', 'false');
        updatePill();
        if (state.pending > pending && atTop()) loadItems('auto');
        else if (state.more && $('#retry-page').hidden) maybeLoadMore();
      }
    }
  }

  function maybeLoadMore() {
    if (listRequest || !state.more || !$('#retry-page').hidden) return;
    if (!feed.hidden && state.records.length - state.index <= 6) loadItems('more');
    if (!library.hidden && library.scrollHeight - library.scrollTop - library.clientHeight < 720) loadItems('more');
  }

  function updatePill() {
    const pill = $('#new-saves');
    const label = count(state.pending) + (state.pending === 1 ? ' new save' : ' new saves');
    pill.hidden = !state.pending || (atTop() && !!listRequest);
    pill.setAttribute('aria-label', 'Show ' + label);
    $('span', pill).textContent = label;
  }

  $('#new-saves').addEventListener('click', () => loadItems('refresh'));
  $('#retry-page').addEventListener('click', () => loadItems('more'));
  const gridObserver = new IntersectionObserver(entries => {
    if (!library.hidden && $('#retry-page').hidden && entries.some(entry => entry.isIntersecting)) {
      loadItems('more');
    }
  }, { root: library, rootMargin: '0px 0px 720px 0px' });
  gridObserver.observe($('#grid-sentinel'));

  // Navigation and filters
  function renderView(toTop = false) {
    const inFeed = state.view === 'feed';
    document.documentElement.dataset.view = state.view;
    if (!inFeed && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const populated = state.records.length > 0;
    const showFeed = inFeed && populated;
    const showGrid = !inFeed && populated;
    const enteringFeed = feed.hidden && showFeed;
    const enteringGrid = library.hidden && showGrid;
    if (!feed.hidden && !showFeed) {
      feedObserver.disconnect();
      visible = null;
      for (const record of mounted) unmount(record);
    }
    if (!library.hidden && !showGrid && populated) state.gridTop = library.scrollTop;
    for (const nav of $$('[data-view]')) {
      if (nav.dataset.view === state.view) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute('aria-current');
    }
    $('#library-header').hidden = inFeed;
    $('#result-count').textContent = state.loading || state.failed ? '' :
      count(state.total) + (state.total === 1 ? ' save' : ' saves');
    const labels = [];
    if (state.kind !== 'all') labels.push(state.kind === 'photos' ? 'Photos' : 'Reels');
    if (state.query) labels.push('“' + state.query + '”');
    $('#feed-filter').hidden = !inFeed || !labels.length;
    $('#edit-filter span').textContent = labels.join(' · ');
    $('#skeletons').hidden = !state.loading;
    $('#skeletons .feed-card').hidden = !inFeed;
    $('#skeletons .library-grid').hidden = inFeed;
    feed.hidden = !showFeed;
    library.hidden = !showGrid;
    $('#feed-nav').hidden = !showFeed || state.total <= 1;
    $('#empty-state').hidden = populated || state.loading;
    if ($('#empty-state').hidden) $('#empty-state').replaceChildren();
    else renderEmpty();
    if (showFeed) {
      if (enteringFeed || toTop) {
        feedObserver.disconnect();
        visible = null;
        positionFeed(state.index);
        for (const record of state.records) feedObserver.observe(record.card);
      }
      updatePosition();
    }
    if (showGrid && (enteringGrid || toTop)) {
      if (!grid.childElementCount) addTiles(state.records);
      library.scrollTop = state.gridTop;
    }
    updatePill();
    renderBanner();
  }

  function navigate(view, index) {
    setSyncPanel(false);
    if (searchTimer) applyFilters();
    state.view = view;
    if (index != null && state.records[index]) state.index = index;
    renderView();
    if (index != null && !feed.hidden) feed.focus({ preventScroll: true });
    maybeLoadMore();
  }

  let searchTimer;
  function applyFilters(kind = state.kind) {
    clearTimeout(searchTimer);
    searchTimer = null;
    const query = search.value.trim();
    $('#clear-search').hidden = !search.value;
    if (state.kind === kind && state.query === query) return;
    state.kind = kind;
    state.query = query;
    for (const chip of $$('[data-kind]')) chip.setAttribute('aria-pressed', chip.dataset.kind === kind);
    loadItems();
  }

  function openSearch() {
    navigate('library');
    search.focus();
    search.select();
  }

  function resetFilters() {
    search.value = '';
    applyFilters('all');
  }

  for (const nav of $$('[data-view]')) nav.addEventListener('click', () => navigate(nav.dataset.view));
  for (const chip of $$('[data-kind]')) chip.addEventListener('click', () => applyFilters(chip.dataset.kind));
  $('.brand').addEventListener('click', event => {
    event.preventDefault();
    navigate('feed');
    if (!feed.hidden) positionFeed(0);
  });
  $('#nav-search').addEventListener('click', openSearch);
  $('#edit-filter').addEventListener('click', openSearch);
  $('#reset-filter').addEventListener('click', resetFilters);
  search.addEventListener('input', () => {
    $('#clear-search').hidden = !search.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 250);
  });
  search.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      applyFilters();
      search.blur();
    }
    if (event.key === 'Escape' && !search.value) search.blur();
  });
  $('#clear-search').addEventListener('click', () => {
    search.value = '';
    applyFilters();
    search.focus();
  });

  function addThumbnail(host, item, lazy = false) {
    const placeholder = element('span', 'tile-placeholder');
    placeholder.append(icon(typeIcons[item.kind]));
    host.append(placeholder);
    const cover = localMedia(item.media[0]?.poster_url) || localMedia(item.media.find(file => file.type === 'image')?.url);
    if (!cover) return;
    const image = element('img', 'tile-image');
    image.alt = '';
    if (lazy) image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = () => image.remove();
    image.src = cover;
    host.append(image);
  }

  function addTiles(records, prepend = false) {
    const fragment = document.createDocumentFragment();
    for (const record of records) {
      const { item } = record;
      const label = 'Open ' + typeNames[item.kind].toLowerCase() + ' by @' + item.username;
      const tile = button('library-tile', label, () => navigate('feed', record.index));
      addThumbnail(tile, item, true);
      if (item.kind !== 'photo') {
        const badge = element('span', 'tile-badge');
        badge.append(icon(typeIcons[item.kind]));
        tile.append(badge);
      }
      const hover = element('span', 'tile-hover');
      hover.append(icon('play'), element('span', 'tile-username', '@' + item.username));
      tile.append(hover);
      const remove = button('delete-save', 'Delete this save', () => openDelete(record));
      remove.append(icon('trash'));
      record.tile = element('div', 'tile-wrap');
      record.tile.append(tile, remove);
      fragment.append(record.tile);
    }
    if (prepend) grid.prepend(fragment);
    else grid.append(fragment);
  }

  // Feed visibility, scroll snapping and media lifetime
  const feedObserver = new IntersectionObserver(entries => {
    if (feed.hidden) return;
    for (const entry of entries) {
      const record = state.records[entry.target.dataset.index];
      if (record?.card !== entry.target) continue;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
        visible = record;
        selectRecord(record.index);
      } else if (visible === record) {
        visible = null;
        syncPlayback();
      }
    }
  }, { root: feed, threshold: [0, 0.6] });

  function updatePosition() {
    $('#position').textContent = count(state.index + 1) + ' / ' + count(state.total);
    $('#previous').disabled = !state.index;
    $('#next').disabled = state.index >= state.records.length - 1;
  }

  function selectRecord(index) {
    const previous = state.records[state.index];
    if (previous && previous.index !== index) {
      previous.held = false;
      hideDetails();
    }
    state.index = index;
    if (previous && previous.index !== index) emit('step', { direction: Math.sign(index - previous.index) });
    const near = state.records.slice(Math.max(0, index - 2), index + 3);
    for (const record of mounted) {
      if (!near.includes(record)) unmount(record);
    }
    for (const record of near) {
      if (!mounted.has(record)) mount(record);
      record.card.inert = record.index !== index;
    }
    updatePosition();
    rememberPlace();
    syncPlayback();
    maybeLoadMore();
  }

  function positionFeed(index) {
    if (!state.records[index]) return;
    if (visible?.index !== index) visible = null;
    feed.scrollTop = state.records[index].card.offsetTop;
    selectRecord(index);
  }

  // While a smooth scroll is in flight, further presses step from where it's heading,
  // so tapping j/k quickly moves several items instead of being swallowed.
  let stepTarget = null;
  feed.addEventListener('scrollend', () => { stepTarget = null; });

  function step(direction) {
    const from = stepTarget ?? state.index;
    const index = from + direction;
    const target = state.records[index];
    if (target) {
      stepTarget = index;
      feed.scrollTo({ top: target.card.offsetTop, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
    } else {
      maybeLoadMore();
    }
  }

  $('#previous').addEventListener('click', () => step(-1));
  $('#next').addEventListener('click', () => step(1));
  const feedSize = new ResizeObserver(() => {
    if (!feed.hidden) positionFeed(state.index);
  });
  feedSize.observe(feed);

  function mount(record) {
    const { card, item } = record;
    mounted.add(record);
    const frame = $('#post').content.querySelector('.media-frame').cloneNode(true);
    card.append(frame);
    frame.classList.toggle('photo', item.kind === 'photo' || item.kind === 'carousel');
    const shell = $('.media-shell', frame);
    const link = instagramLink(item.permalink);
    const open = $('.external', frame);
    if (link) open.href = link;
    else open.hidden = true;
    const copy = $('.copy', frame);
    copy.hidden = !link;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(link);
        toast('Link copied');
      } catch { toast('Couldn’t copy the link. Check clipboard access.', true); }
    };
    const reveal = $('.reveal', frame);
    reveal.onclick = async () => {
      reveal.disabled = true;
      try { await post('/api/reveal/' + encodeURIComponent(item.id)); }
      catch { toast('Couldn’t show this save in its folder.', true); }
      finally { reveal.disabled = false; }
    };
    $('.delete-save', frame).onclick = () => openDelete(record);
    $('.fullscreen', shell).onclick = toggleFullscreen;
    showFullscreenState(record);
    $('.mute', frame).onclick = $('.full-mute', shell).onclick = toggleMute;
    setAuthorAndCaption(record);
    if (item.media.length > 1) setupCarousel(record);
    renderSlide(record);
  }

  function unmount(record) {
    releaseVideo(record);
    captionSize.unobserve($('.caption-row', record.card));
    record.card.inert = true;
    record.card.replaceChildren();
    mounted.delete(record);
  }

  function measureCaption(row) {
    const caption = $('.caption', row);
    if (row.hidden || caption.classList.contains('expanded')) return;
    const more = $('.caption-more', row);
    more.hidden = true;
    more.hidden = caption.scrollHeight <= caption.clientHeight + 1;
  }

  const captionSize = new ResizeObserver(entries => {
    for (const entry of entries) if (entry.target.isConnected) measureCaption(entry.target);
  });

  function setAuthorAndCaption({ card, item }) {
    const avatar = $('.avatar', card);
    const initial = Array.from(item.username || item.full_name || '?')[0].toUpperCase();
    const avatarUrl = localMedia(item.avatar_url);
    avatar.textContent = initial;
    if (avatarUrl) {
      const image = element('img');
      image.alt = '';
      image.onload = () => avatar.replaceChildren(image);
      image.src = avatarUrl;
    }
    $('.username', card).textContent = '@' + item.username;
    const name = $('.full-name', card);
    name.hidden = !item.full_name;
    name.textContent = item.full_name;
    const date = $('.post-date', card);
    date.hidden = !item.taken_at;
    if (item.taken_at) {
      const posted = new Date(item.taken_at * 1000);
      date.dateTime = posted.toISOString();
      date.textContent = dateFormat.format(posted);
      date.title = 'Posted ' + posted.toLocaleString();
    }
    const row = $('.caption-row', card);
    const text = item.caption?.trim();
    if (!text) {
      row.hidden = true;
      return;
    }
    const caption = $('.caption', row);
    // Preserve newlines and punctuation. Captions are never parsed as markup.
    const tag = /(?<![\p{L}\p{N}_])(?:#[\p{L}\p{M}\p{N}_]+|@[\w]+(?:\.[\w]+)*)/gu;
    let offset = 0;
    for (const match of text.matchAll(tag)) {
      caption.append(text.slice(offset, match.index), element('span', 'caption-highlight', match[0]));
      offset = match.index + match[0].length;
    }
    caption.append(text.slice(offset));
    const more = $('.caption-more', row);
    more.onclick = () => {
      const expanded = caption.classList.toggle('expanded');
      caption.scrollTop = 0;
      more.textContent = expanded ? 'less' : 'more';
      more.setAttribute('aria-expanded', expanded);
      more.setAttribute('aria-label', expanded ? 'Collapse caption' : 'Show full caption');
      if (expanded) caption.tabIndex = 0;
      else {
        caption.removeAttribute('tabindex');
        measureCaption(row);
      }
    };
    captionSize.observe(row);
  }

  function setupCarousel(record) {
    const { card, item } = record;
    $('.carousel', card).hidden = false;
    const dots = $('.carousel-dots', card);
    function change(index) {
      if (index < 0 || index >= item.media.length || index === record.slide) return;
      record.slide = index;
      renderSlide(record);
      syncPlayback();
    }
    $('.carousel-prev', card).onclick = () => change(record.slide - 1);
    $('.carousel-next', card).onclick = () => change(record.slide + 1);
    item.media.forEach((_, index) => {
      const dot = button('', 'Slide ' + (index + 1) + ' of ' + item.media.length, () => change(index));
      dots.append(dot);
    });
  }

  function renderSlide(record) {
    const { card, item, slide } = record;
    const file = item.media[slide];
    const isVideo = file?.type === 'video';
    releaseVideo(record);
    const stage = $('.media-stage', card);
    stage.replaceChildren();
    $('.play-flash', card).className = 'play-flash';
    const badge = $('.type-label', card);
    const multiple = item.media.length > 1;
    badge.replaceChildren(icon(typeIcons[item.kind]), multiple ?
      (slide + 1) + ' / ' + item.media.length : typeNames[item.kind]);
    if (multiple) {
      $('.carousel-prev', card).hidden = slide === 0;
      $('.carousel-next', card).hidden = slide === item.media.length - 1;
      const start = Math.max(0, Math.min(slide - 2, item.media.length - 5));
      $$('.carousel-dots button', card).forEach((dot, index) => {
        dot.hidden = index < start || index >= start + 5;
        if (index === slide) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
    }
    const progress = $('.video-progress', card);
    progress.hidden = !isVideo;
    progress.value = 0;
    progress.style.setProperty('--progress', '0%');
    for (const mute of $$('.mute, .full-mute', card)) mute.hidden = !isVideo;
    const src = localMedia(file?.url);
    function failed() {
      releaseVideo(record);
      progress.hidden = true;
      const placeholder = element('div', 'media-placeholder');
      const retry = button('text-button', 'Retry loading media', () => {
        renderSlide(record);
        syncPlayback();
      }, 'Try again');
      placeholder.append(icon('info'), 'Media unavailable', retry);
      stage.replaceChildren(placeholder);
    }
    if (!src) return failed();
    if (!isVideo) {
      const image = element('img');
      image.alt = 'Photo by @' + item.username + (multiple ? ', slide ' + (slide + 1) : '');
      image.onerror = () => { if (stage.contains(image)) failed(); };
      stage.append(image);
      image.src = src;
      return;
    }

    setupVideo(record, stage, file, src, progress, failed);
  }

  function setupVideo(record, stage, file, src, progress, failed) {
    const { card } = record;
    const video = element('video');
    record.video = video;
    video.playsInline = true;
    video.loop = true;
    video.preload = 'metadata';
    video.muted = state.muted;
    video.tabIndex = 0;
    video.setAttribute('role', 'button');
    video.setAttribute('aria-label', 'Play video');
    const poster = localMedia(file.poster_url);
    if (poster) video.poster = poster;
    video.onclick = () => togglePlay(record);
    video.onplay = () => {
      video.setAttribute('aria-label', 'Pause video');
      $('.play-flash', card)?.classList.remove('blocked');
    };
    video.onpause = () => video.setAttribute('aria-label', 'Play video');
    video.onerror = () => { if (record.video === video) failed(); };
    function paintProgress() {
      progress.style.setProperty('--progress', progress.value / 10 + '%');
      progress.setAttribute('aria-valuetext', Math.round(progress.value / 10) + '%');
    }
    video.ontimeupdate = video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || !video.duration || record.seeking) return;
      progress.value = Math.round(1000 * video.currentTime / video.duration);
      paintProgress();
    };
    progress.onpointerdown = event => {
      progress.setPointerCapture(event.pointerId);
      record.seeking = true;
      video.pause();
    };
    progress.oninput = () => {
      if (Number.isFinite(video.duration)) video.currentTime = video.duration * progress.value / 1000;
      paintProgress();
    };
    progress.onpointerup = progress.onpointercancel = progress.onlostpointercapture = () => {
      if (!record.seeking) return;
      record.seeking = false;
      syncPlayback();
    };
    stage.append(video);
    video.src = src;
    updateMute(record);
  }

  function releaseVideo(record) {
    const video = record.video;
    record.held = record.seeking = false;
    if (!video) return;
    record.video = null;
    const progress = $('.video-progress', record.card);
    progress.onpointerdown = progress.oninput = progress.onpointerup = null;
    progress.onpointercancel = progress.onlostpointercapture = null;
    progress.removeAttribute('aria-valuetext');
    video.onerror = video.onplay = video.onpause = video.ontimeupdate = video.onloadedmetadata = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function syncPlayback() {
    for (const record of mounted) {
      const video = record.video;
      if (!video) continue;
      const active = record === visible && !feed.hidden && !document.hidden && !dialog.open && !deleteTarget;
      if (!active || record.held || record.seeking) {
        video.pause();
        continue;
      }
      if (video.paused) {
        video.play().catch(error => {
          if (error.name === 'AbortError' || record.video !== video || record !== visible) return;
          // A remembered sound preference may need a fresh user gesture.
          record.held = true;
          const flash = $('.play-flash', record.card);
          flash.replaceChildren(icon('play'));
          flash.className = 'play-flash blocked';
        });
      }
    }
  }

  function togglePlay(record) {
    if (!record?.video || visible !== record) return;
    record.held = !record.video.paused;
    const flash = $('.play-flash', record.card);
    flash.replaceChildren(icon(record.held ? 'pause' : 'play'));
    flash.className = 'play-flash';
    void flash.offsetWidth;
    flash.classList.add('visible');
    syncPlayback();
  }

  function updateMute(record) {
    if (!record.video) return;
    record.video.muted = state.muted;
    for (const control of $$('.mute, .full-mute', record.card)) {
      control.setAttribute('aria-label', state.muted ? 'Unmute' : 'Mute');
      $('use', control).setAttribute('href', state.muted ? '#i-muted' : '#i-volume');
    }
  }

  function toggleMute() {
    state.muted = !state.muted;
    try { localStorage.setItem('insta-saver.muted', String(state.muted)); } catch { /* Use memory only. */ }
    if (visible && $('.play-flash.blocked', visible.card)) visible.held = false;
    for (const record of mounted) updateMute(record);
    syncPlayback();
  }

  // Fullscreen covers the whole page, not one video, so the feed keeps scrolling inside it.
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { toast('Fullscreen is unavailable.', true); }
  }

  function showFullscreenState({ card }) {
    const control = $('.fullscreen', card);
    const full = !!document.fullscreenElement;
    control.setAttribute('aria-label', full ? 'Exit fullscreen' : 'Enter fullscreen');
    control.title = full ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
    $('use', control).setAttribute('href', full ? '#i-exit' : '#i-fullscreen');
  }

  document.addEventListener('fullscreenchange', () => {
    for (const record of mounted) showFullscreenState(record);
    if (!feed.hidden) feed.focus({ preventScroll: true });
    wakeControls();
  });

  // In fullscreen the controls and pointer fade away until the mouse or keyboard is used.
  let idleTimer;
  function wakeControls() {
    clearTimeout(idleTimer);
    document.documentElement.classList.remove('idle');
    if (!document.fullscreenElement) return;
    idleTimer = setTimeout(() => document.documentElement.classList.add('idle'), 2600);
  }
  for (const type of ['pointermove', 'pointerdown', 'keydown']) {
    document.addEventListener(type, () => { if (document.fullscreenElement) wakeControls(); }, { passive: true });
  }
  document.addEventListener('visibilitychange', syncPlayback);

  // Who posted it and the caption show only while the pointer moves over the reel.
  let detailsCard = null;
  let detailsTimer;
  let lastPointer = '';
  function hideDetails() {
    clearTimeout(detailsTimer);
    detailsCard?.classList.remove('details');
    detailsCard = null;
  }
  function showDetails(event) {
    // Browsers can report a move when the page scrolls under a still pointer.
    const pointer = event.screenX + ',' + event.screenY;
    if (event.type === 'pointermove' && pointer === lastPointer) return;
    lastPointer = pointer;
    const card = event.target.closest('.media-shell')?.closest('.feed-card');
    if (card !== detailsCard) hideDetails();
    if (!card) return;
    detailsCard = card;
    card.classList.add('details');
    clearTimeout(detailsTimer);
    detailsTimer = setTimeout(() => {
      // A caption opened with "more" stays while the pointer rests on the reel.
      if (!$('.caption.expanded', card)) hideDetails();
    }, event.pointerType === 'touch' ? 3000 : 1500);
  }
  feed.addEventListener('pointermove', showDetails, { passive: true });
  feed.addEventListener('pointerdown', showDetails, { passive: true });
  feed.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'touch') hideDetails();  // lifting a finger also counts as leaving
  });

  // Delete and optionally unsave
  const cancelDelete = $('#delete-cancel');
  const deleteLocal = $('#delete-local');
  const deleteError = $('#delete-error');

  function openDelete(record) {
    if (!record || deleteTarget) return;
    deleteTarget = record;
    // Keep the selection stable until Cancel or the end of the removal.
    clearTimeout(searchTimer);
    listRequest?.abort();
    const { item } = record;
    const thumb = $('.delete-thumb', deleteDialog);
    thumb.replaceChildren();
    addThumbnail(thumb, item);
    $('.username', deleteDialog).textContent = '@' + item.username;
    $('.delete-caption', deleteDialog).textContent = item.caption?.trim().replace(/\s+/g, ' ') || '';
    $('#delete-help span').hidden = unsave.checked;
    deleteError.hidden = deleteLocal.hidden = true;
    deleteDialog.showModal();
    cancelDelete.focus();
    syncPlayback();
  }

  unsave.onchange = () => {
    $('#delete-help span').hidden = unsave.checked;
    deleteLocal.hidden = true;
    try { localStorage.setItem('insta-saver.unsave', String(unsave.checked)); } catch { /* Use memory only. */ }
  };
  cancelDelete.onclick = () => deleteDialog.close();
  confirmDelete.onclick = () => deleteSave(unsave.checked);
  deleteLocal.onclick = () => deleteSave(false);
  deleteDialog.oncancel = event => {
    if (confirmDelete.disabled) event.preventDefault();
  };
  deleteDialog.onkeydown = event => {
    if (event.key !== 'Tab') return;
    if (confirmDelete.disabled) event.preventDefault();
    else if (event.shiftKey && event.target === unsave) {
      event.preventDefault();
      confirmDelete.focus();
    } else if (!event.shiftKey && event.target === confirmDelete) {
      event.preventDefault();
      unsave.focus();
    }
  };
  deleteDialog.onclose = () => {
    if (deleteDialog.open) return;
    $('.delete-thumb', deleteDialog).replaceChildren();
    if (confirmDelete.disabled || !deleteTarget) return;
    deleteTarget = null;
    if (searchTimer) applyFilters();
    syncPlayback();
    maybeLoadMore();
  };

  function setDeleteBusy(busy) {
    for (const control of [confirmDelete, cancelDelete, deleteLocal, unsave]) control.disabled = busy;
    if (busy) $('#delete-title').focus();
    else if (deleteDialog.open) cancelDelete.focus();
  }

  async function deleteSave(alsoUnsave) {
    const record = deleteTarget;
    if (!record || !deleteDialog.open || confirmDelete.disabled) return;
    record.video?.pause();
    deleteError.hidden = true;
    setDeleteBusy(true);
    let result;
    try {
      result = await post('/api/items/' + encodeURIComponent(record.item.id) + '/delete', { unsave: alsoUnsave });
    } catch (error) {
      if (error.status !== 404 || error.code !== 'not_found') {
        deleteError.textContent = error.message;
        deleteError.hidden = false;
        deleteLocal.hidden = error.code !== 'unsave_failed';
        setDeleteBusy(false);
        return;
      }
    }
    deleteDialog.close();
    await animateRemoval(record);
    setDeleteBusy(false);
    deleteTarget = null;
    removeRecord(record, !result);
    emit('delete');
    toast(result?.unsaved ? 'Deleted and unsaved on Instagram' : 'Deleted');
    if (searchTimer) applyFilters();
  }

  async function animateRemoval(record) {
    const node = feed.hidden ? record.tile : record.card;
    if (!node?.animate || reducedMotion.matches) return;
    node.inert = true;
    // Collapse visually without shifting the snap points under the observer.
    const frames = feed.hidden ? { opacity: [1, 0] } : {
      opacity: [1, 0], transform: ['scale(1)', 'scale(.92)'], clipPath: ['inset(0)', 'inset(50% 0)']
    };
    await node.animate(frames, { duration: 260, easing: 'ease-out' }).finished.catch(() => {});
  }

  function removeRecord(record, alreadyGone) {
    // Use the displayed saved count as the next poll's baseline. A 404 may
    // already be reflected in a more recent status than the library page.
    statusRequest?.abort();
    const unfiltered = !state.query && state.kind === 'all';
    const total = state.status?.total ?? (unfiltered ? state.total : null);
    if (total != null && !(alreadyGone && unfiltered && total < state.total)) {
      state.status = { ...state.status, total: Math.max(0, total - 1) };
    }
    const index = record.index;
    if (state.records[index] !== record) return;
    feedObserver.unobserve(record.card);
    if (mounted.has(record)) unmount(record);
    record.card.remove();
    record.tile?.remove();
    state.records.splice(index, 1);
    indexRecords(index);
    state.total = Math.max(0, state.total - 1);
    state.offset = Math.max(0, state.offset - 1);
    if (!feed.hidden) state.index = index;
    else if (index < state.index) state.index--;
    state.index = Math.max(0, Math.min(state.index, state.records.length - 1));
    stepTarget = null;
    // The final loaded card can still have a successor on the next page.
    // Keep the previous card in view until that page is available.
    if (!feed.hidden && state.more && index === state.records.length) {
      const previous = state.records[index - 1];
      loadItems('more').then(() => {
        if (!feed.hidden && !deleteTarget && state.records[state.index] === previous) positionFeed(index);
      });
    }
    renderView(!feed.hidden);
    renderStatus();
    let target = feed.hidden ? $('#main') : feed;
    if (!library.hidden) target = $('.library-tile', grid.children[index] || grid.lastElementChild);
    target.focus({ preventScroll: true });
    if (!state.records.length && state.more) loadItems('more');
    else maybeLoadMore();
  }

  // Sync status and new saves
  let statusTimer;
  let statusRequest;
  let dismissed = '';
  let wasBusy = false;

  // The server's last confirmed schedule stays in state.status. Only the
  // preview and the latest queued change belong to the range control.
  const interval = $('#sync-interval');
  const intervalEdit = {
    held: null, preview: false, pending: null, timer: null, saving: false, revision: 0
  };

  function intervalWords(seconds) {
    const units = [[604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']];
    const [size, unit] = units.find(([size]) => seconds % size === 0);
    const n = seconds / size;
    return count(n) + ' ' + unit + (n === 1 ? '' : 's');
  }

  function nextCheck(timestamp) {
    if (state.syncing || state.status?.state === 'syncing') return 'Checking now';
    const now = new Date();
    const next = new Date(timestamp * 1000);
    const minutes = Math.round((next - now) / 60000);
    if (!timestamp || minutes < 1) return 'Next check soon';
    if (minutes < 60) return 'Next check in about ' + minutes + (minutes === 1 ? ' minute' : ' minutes');
    const time = next.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    if (next.toDateString() === now.toDateString()) return 'Next check around ' + time;
    now.setDate(now.getDate() + 1);
    if (next.toDateString() === now.toDateString()) return 'Next check tomorrow at ' + time;
    return 'Next check on ' + next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function showInterval(seconds) {
    const words = intervalWords(seconds);
    const frequent = seconds === 1800 || seconds === 3600;
    $('#interval-value').textContent = words;
    interval.setAttribute('aria-valuetext', words);
    $('#interval-note').hidden = !frequent;
    interval.setAttribute('aria-describedby', frequent ? 'next-check interval-note' : 'next-check');
  }

  function editingInterval() {
    return intervalEdit.held || intervalEdit.preview || intervalEdit.pending !== null || intervalEdit.saving;
  }

  function renderInterval() {
    const { interval_options: options, sync_interval: saved, next_sync_at: next } = state.status || {};
    $('#next-check').textContent = nextCheck(next);
    if (editingInterval()) return;
    const available = Array.isArray(options) && options.length && Number.isInteger(saved);
    $('#interval-settings').hidden = !available;
    if (!available) return;
    const ticks = $('#interval-ticks');
    if (ticks.childElementCount !== options.length) {
      interval.max = options.length - 1;
      ticks.replaceChildren(...options.map(() => element('i')));
    }
    // An older custom interval can sit between stops. Keep its exact label
    // until the user actually moves the knob.
    interval.value = options.reduce((best, seconds, index) =>
      Math.abs(seconds - saved) < Math.abs(options[best] - saved) ? index : best, 0);
    showInterval(saved);
  }

  async function saveInterval() {
    const edit = intervalEdit;
    if (edit.held || edit.preview || edit.timer || edit.saving || edit.pending === null) return;
    const seconds = edit.pending;
    edit.pending = null;
    edit.saving = true;
    try {
      const result = await post('/api/settings', { sync_interval: seconds });
      state.status.sync_interval = result.sync_interval;
      state.status.next_sync_at = result.next_sync_at;
      if (edit.pending === null) toast('Checking every ' + intervalWords(result.sync_interval));
    } catch (error) {
      toast('Couldn’t save the interval. ' + error.message, true);
    } finally {
      edit.revision++;
      edit.saving = false;
      renderInterval();
      // A later change may already have finished debouncing during the POST.
      saveInterval();
    }
  }

  interval.addEventListener('input', () => {
    intervalEdit.preview = true;
    showInterval(state.status.interval_options[interval.value]);
  });
  interval.addEventListener('change', () => {
    intervalEdit.preview = false;
    intervalEdit.pending = state.status.interval_options[interval.value];
    clearTimeout(intervalEdit.timer);
    intervalEdit.timer = setTimeout(() => {
      intervalEdit.timer = null;
      saveInterval();
    }, 400);
  });

  // A held key can take longer than the debounce to start repeating.
  interval.addEventListener('keydown', event => {
    if (event.key.startsWith('Arrow') && intervalEdit.held !== 'pointer') intervalEdit.held = event.key;
  });
  interval.addEventListener('pointerdown', event => {
    intervalEdit.held = 'pointer';
    interval.setPointerCapture(event.pointerId);
  });
  function releaseInterval(event) {
    const released = event.type === 'keyup' ? event.key : 'pointer';
    if (!intervalEdit.held || (event.type !== 'blur' && intervalEdit.held !== released)) return;
    intervalEdit.held = null;
    // Native change can follow pointerup. A click without a change, or a
    // cancelled drag, must leave the confirmed value intact.
    setTimeout(() => {
      if (intervalEdit.held) return;
      intervalEdit.preview = false;
      renderInterval();
      saveInterval();
    }, 0);
  }
  for (const event of ['keyup', 'pointerup', 'pointercancel', 'lostpointercapture', 'blur']) {
    interval.addEventListener(event, releaseInterval);
  }

  function relativeTime(timestamp) {
    if (!timestamp) return 'Never synced';
    const elapsed = Math.max(0, Date.now() / 1000 - timestamp);
    if (elapsed < 60) return 'Synced just now';
    const [unit, length] = elapsed < 3600 ? ['min', 60] : elapsed < 86400 ? ['hr', 3600] : ['day', 86400];
    const n = Math.floor(elapsed / length);
    return 'Synced ' + count(n) + ' ' + unit + (unit === 'day' && n > 1 ? 's' : '') + ' ago';
  }

  function renderStatus() {
    const status = state.status;
    const busy = state.syncing || status?.state === 'syncing';
    const current = busy ? 'syncing' : status?.state;
    const titles = {
      syncing: 'Syncing…', idle: relativeTime(status?.last_sync_at),
      error: 'Sync error', needs_login: 'Needs login', rate_limited: 'Rate limited'
    };
    const title = titles[current] || 'Connecting…';
    const detail = busy ? status?.progress : current === 'idle' ? '' : status?.message;
    $('.sidebar').dataset.state = current || '';
    if (busy !== wasBusy) emit('sync', { active: wasBusy = busy });
    renderInterval();
    if ($('#sync-title').textContent !== title) $('#sync-title').textContent = title;
    $('#sync-detail').hidden = !detail;
    $('#sync-detail').textContent = detail || '';
    const total = status?.total ?? (state.loading ? null : state.total);
    const saved = (total == null ? '—' : count(total)) + ' saved';
    $('#saved-total').textContent = saved;
    const toggle = $('#sync-toggle');
    toggle.title = [title, detail, saved].filter(Boolean).join(' · ');
    toggle.setAttribute('aria-label', 'Sync status, ' + toggle.title);
    for (const control of $$('#sync-button, .retry-sync')) {
      const label = busy ? 'Syncing…' : control.id ? 'Sync now' : 'Try again';
      control.disabled = busy;
      control.setAttribute('aria-label', label);
      $('span', control).textContent = label;
    }
    const waiting = status?.login?.state === 'waiting';
    for (const control of $$('.start-login')) {
      control.disabled = waiting || busy;
      control.textContent = waiting ? 'Waiting for you to log in…' : busy ? 'Connecting…' : 'Log in to Instagram';
    }
    if (status?.login?.state === 'done' && status.state !== 'needs_login' && dialog.open) dialog.close();
    for (const node of $$('.state-message')) {
      const login = status?.login;
      const message = node.closest('.state-card').querySelector('.start-login') && login?.message ||
        status?.progress || status?.message;
      node.hidden = !message;
      node.textContent = message || '';
    }
  }

  function renderBanner() {
    const status = state.status;
    const banner = $('#status-banner');
    if (!status || !['error', 'needs_login'].includes(status.state)) {
      dismissed = '';
      banner.hidden = true;
      return;
    }
    const login = status.state === 'needs_login';
    const message = status.message || (login ? 'Log in to Instagram to resume syncing.' : 'Sync failed. Please try again.');
    const key = status.state + '|' + message;
    banner.hidden = !(status.total || state.records.length) || dismissed === key;
    banner.dataset.key = key;
    if ($('#banner-message').textContent !== message) $('#banner-message').textContent = message;
    $('#banner-login').hidden = !login;
  }

  async function pollStatus() {
    clearTimeout(statusTimer);
    statusRequest?.abort();
    const task = new AbortController();
    statusRequest = task;
    const revision = intervalEdit.revision;
    try {
      const status = await request('/api/status', { signal: task.signal });
      if (task.signal.aborted || confirmDelete.disabled) return;
      // Keep progress and new-save detection live even when this poll
      // predates a settings response or arrives during a gesture.
      if (editingInterval() || revision !== intervalEdit.revision) {
        status.sync_interval = state.status.sync_interval;
        status.interval_options = state.status.interval_options;
        status.next_sync_at = state.status.next_sync_at;
      }
      const lastTotal = state.status?.total;
      const delta = lastTotal == null ? 0 : status.total - lastTotal;
      state.status = status;
      if (delta > 0) {
        state.pending += delta;
        emit('new', { count: delta });
        toast(count(delta) + (delta === 1 ? ' new save downloaded' : ' new saves downloaded'));
        if (atTop() && !listRequest) loadItems('auto');
        updatePill();
      } else if (state.failed && !listRequest) {
        loadItems();
      }
    } catch {
      if (task.signal.aborted) return;
      state.status = {
        ...state.status, state: 'error', progress: '',
        message: 'Can’t reach Insta Saver on this computer. Check that the local app is running.'
      };
    } finally {
      if (task === statusRequest) {
        statusRequest = null;
        if (!$('#empty-state').hidden) renderEmpty();
        renderStatus();
        renderBanner();
        statusTimer = setTimeout(pollStatus, state.status?.login?.state === 'waiting' ? 1500 : state.status?.state === 'syncing' ? 5000 : 20000);
      }
    }
  }

  async function syncNow() {
    if (state.syncing || state.status?.state === 'syncing') return;
    state.syncing = true;
    renderStatus();
    try {
      await post('/api/sync');
    } catch (error) {
      toast('Couldn’t start sync. ' + error.message, true);
    } finally {
      state.syncing = false;
      pollStatus();
    }
  }

  async function startLogin(event) {
    event.currentTarget.disabled = true;
    try { await post('/api/login'); }
    catch (error) { toast('Couldn’t open the login window. ' + error.message, true); }
    pollStatus();
  }

  function setSyncPanel(open) {
    $('#sync-card').classList.toggle('open', open);
    $('#sync-toggle').setAttribute('aria-expanded', open);
  }

  // Hiding the sidebar. Windows too small for one keep their bottom tabs and ignore this.
  const roomForSidebar = matchMedia('(min-width: 800px)');
  const page = document.documentElement;
  try { page.classList.toggle('sidebar-hidden', localStorage.getItem('insta-saver.sidebar') === 'hidden'); }
  catch { /* Start with it showing. */ }
  emit('layout');

  function toggleSidebar(event) {
    const active = document.activeElement;
    const hidden = page.classList.toggle('sidebar-hidden');
    try { localStorage.setItem('insta-saver.sidebar', hidden ? 'hidden' : 'shown'); } catch { /* Use memory only. */ }
    setSyncPanel(false);
    if (!feed.hidden) positionFeed(state.index);
    emit('layout');
    // A mouse click hands the keys back to the reels. From the keyboard, focus only moves if it
    // was on something that just disappeared, to the button that undoes this.
    if (event.type === 'click' && event.detail > 0) (feed.hidden ? $('#main') : feed).focus({ preventScroll: true });
    else if (active.closest('.sidebar, #show-sidebar')) {
      $(hidden ? '#show-sidebar' : '#hide-sidebar').focus({ preventScroll: true });
    }
  }
  $('#hide-sidebar').onclick = $('#show-sidebar').onclick = toggleSidebar;

  $('#sync-button').onclick = syncNow;
  $('#sync-toggle').onclick = () => setSyncPanel(!$('#sync-card').classList.contains('open'));
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('#sync-toggle, #sync-card')) setSyncPanel(false);
  });
  $('#dismiss-banner').onclick = () => {
    dismissed = $('#status-banner').dataset.key;
    $('#status-banner').hidden = true;
  };

  // Empty, offline and login states
  function loginCard() {
    const card = $('#login-card').content.firstElementChild.cloneNode(true);
    $('.start-login', card).onclick = startLogin;
    const form = $('form', card);
    const input = $('input', form);
    const result = $('.session-result', form);
    const submit = $('button', form);
    form.onsubmit = async event => {
      event.preventDefault();
      const sessionid = input.value.trim();
      if (!sessionid || submit.disabled) return;
      submit.disabled = true;
      result.classList.remove('failure');
      result.textContent = 'Connecting…';
      try {
        const data = await post('/api/session', { sessionid });
        result.textContent = data.message || 'Connected.';
        pollStatus();
      } catch (error) {
        result.classList.add('failure');
        result.textContent = error.message;
      } finally {
        input.value = '';
        submit.disabled = false;
      }
    };
    return card;
  }

  function renderEmpty() {
    const host = $('#empty-state');
    const status = state.status;
    const filtered = state.query || state.kind !== 'all';
    const needsLogin = status && !status.total && (status.state === 'needs_login' || status.last_sync_at === null);
    const kind = state.failed ? 'failed' : needsLogin ? 'login' : filtered ? 'filtered' : 'empty';
    // Keep the form and keyboard focus intact across status updates.
    if (host.firstElementChild && host.dataset.kind === kind) return;
    host.dataset.kind = kind;
    if (kind === 'login') {
      host.replaceChildren(loginCard());
    } else {
      const card = element('div', 'state-card simple');
      if (kind === 'filtered') {
        card.append(icon('search'), element('h2', '', 'No matching saves'),
          element('p', '', 'Try a different name, caption or filter.'),
          button('primary-button', 'Clear search and filters', resetFilters, 'Clear filters'));
      } else if (kind === 'failed') {
        card.append(icon('info'), element('h2', '', 'Couldn’t load your library'),
          element('p', '', 'Check that Insta Saver is running on this computer.'),
          button('primary-button', 'Try loading the library again', () => { loadItems(); pollStatus(); }, 'Try again'));
      } else {
        const retry = button('primary-button retry-sync', 'Try again', syncNow);
        retry.append(icon('sync'), element('span', '', 'Try again'));
        card.append(icon('grid'), element('h2', '', 'No saves yet'),
          element('p', '', 'Your saved posts and reels will appear here after a sync.'),
          element('p', 'state-message'), retry);
      }
      host.replaceChildren(card);
    }
    renderStatus();
  }

  $('#banner-login').onclick = () => {
    $('#login-content').replaceChildren(loginCard());
    renderStatus();
    dialog.showModal();
    syncPlayback();
  };
  $('#close-login').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    $('#login-content').replaceChildren();
    syncPlayback();
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
        dialog.open || deleteTarget) return;
    if (event.key === 'Escape' && $('#sync-card').classList.contains('open')) {
      setSyncPanel(false);
      $('#sync-toggle').focus();
      return;
    }
    const target = event.target;
    if (target.isContentEditable || target.matches('textarea, select, input:not(.video-progress)')) return;
    const key = event.key.toLowerCase();
    if (key === '/') {
      event.preventDefault();
      openSearch();
      return;
    }
    if (key === 'b' && roomForSidebar.matches && !document.fullscreenElement) {
      event.preventDefault();
      if (!event.repeat) toggleSidebar(event);
      return;
    }
    if (feed.hidden) return;
    if (key.startsWith('arrow') && target.matches('input, .caption.expanded')) return;
    if (key === ' ' && target.matches('button:focus-visible, summary, a:focus-visible')) return;
    const record = state.records[state.index];
    if (key === 'arrowup' || key === 'k') step(-1);
    else if (key === 'arrowdown' || key === 'j') step(1);
    else if ((key === 'delete' || key === 'backspace') && !target.matches('input')) {
      if (!event.repeat) openDelete(record);
    } else if (key === ' ' || (key === 'enter' && target === record.video)) {
      if (!event.repeat) togglePlay(record);
    } else if (key === 'm') {
      if (!event.repeat) toggleMute();
    } else if (key === 'f') {
      if (!event.repeat) toggleFullscreen();
    } else return;
    event.preventDefault();
  });

  for (let i = 0; i < 10; i++) $('#skeletons .library-grid').append(element('div', 'library-tile shimmer'));
  setInterval(() => {
    if (state.status?.state === 'idle' && !state.syncing) {
      const title = relativeTime(state.status.last_sync_at);
      if ($('#sync-title').textContent !== title) $('#sync-title').textContent = title;
    }
  }, 15000);
  loadItems();
  pollStatus();
})();
