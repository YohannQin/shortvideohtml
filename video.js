
  // ============================================================
  //  第十一部分：Swiper 初始化
  // ============================================================
  let lastReachEndTip = 0; // 「已经到底了」提示节流时间戳
  let swiperTouchStartIndex = 0; // 触摸开始时的 slide 索引

  function isFeedExhausted() {
    if (feedSource) return !feedHasMore;
    const store = categoryStorage[currentCategory];
    return !store || store.hasMore === false;
  }

  /** 已经是最后一个视频且没有更多：继续滑动到底时提示（节流 1.5s 防重复） */
  function showReachEndTip() {
    if (isLoading || !isFeedExhausted()) return;
    const now = Date.now();
    if (now - lastReachEndTip < 1500) return;
    lastReachEndTip = now;
    showToast('已经到底了，没有更多视频啦');
  }

  function initSwiper() {
    const swiper = new Swiper('.swiper', {
      direction: 'vertical',
      mousewheel: true,
      keyboard: true,
      slidesPerView: 1,
      effect: 'slide',
      watchSlidesProgress: true,
      on: {
        // 初始化完成
        init: function() {
          if (this.slides.length > 0) {
            const targetIndex = Math.min(activeIndex, this.slides.length - 1);
            this.slideTo(targetIndex, 0);
            const slide = this.slides[targetIndex];
            const vid = slide?.querySelector('video');
            if (vid) playVideo(vid);
            recordHistory('browse', videoData[targetIndex]);
          }
          setTimeout(() => {
            preloadNextVideos(this);
          }, PRELOAD_DELAY);
        },

        // 滑动切换时
        slideChange: function() {
          document.querySelectorAll('.swiper-slide video').forEach(v => v.pause());
          const activeSlide = this.slides[this.activeIndex];
          const vid = activeSlide?.querySelector('video');
          if (vid) {
            playVideo(vid);
            activeIndex = this.activeIndex;
          }
          recordHistory('browse', videoData[this.activeIndex]);
          if (panelOpen) closeCommentPanel();
        },

        // 记录触摸起始索引，供 touchEnd 判断"停留在最后一个继续滑"
        touchStart: function() {
          swiperTouchStartIndex = this.activeIndex;
        },

        // 停留在最后一个视频继续上滑且没有更多：提示已经到底
        touchEnd: function() {
          if (this.activeIndex === swiperTouchStartIndex && this.isEnd) {
            showReachEndTip();
          }
        },

        // 滑动切换动画结束后
        slideChangeTransitionEnd: function() {
          // 预加载后续视频
          setTimeout(() => {
            preloadNextVideos(this);
          }, PRELOAD_DELAY);

          // 若接近末尾则加载更多
          const total = this.slides.length;
          if (this.activeIndex >= total - PRELOAD_THRESHOLD && !isLoading) {
            loadMoreVideos();
          }

          // 循环队列：超出最大数量则移除最旧的 slide
          if (this.activeIndex >= MAX_VIDEOS) {
            removeOldestSlide(this);
            const newIndex = this.activeIndex;
            if (newIndex >= this.slides.length) {
              this.slideTo(this.slides.length - 1, 0);
            } else {
              this.slideTo(newIndex, 0);
            }
            const newActive = this.slides[this.activeIndex];
            if (newActive) {
              const newVid = newActive.querySelector('video');
              if (newVid) playVideo(newVid);
            }
          }
          // 保存索引，便于重启后可以到上次播放未知
          saveCurrentCategoryData();
          categoryStorageCachePut();
        }
      }
    });

    window.mySwiper = swiper;
    return swiper;
  }

  // ============================================================
  //  第十二部分：分类切换（记住播放位置）
  // ============================================================
  function switchCategory(key) {
    if (key === currentCategory) {
      scrollActiveCategoryIntoView(true);
      return;
    }

    // 保存当前分类数据（含 activeIndex）
    saveCurrentCategoryData();

    // 作废进行中的加载请求，并退出搜索/用户来源模式
    resetFeedState();

    // 停止所有视频
    pauseAllVideos();

    // 销毁 Swiper
    if (window.mySwiper) {
      window.mySwiper.destroy(true, true);
      window.mySwiper = null;
    }

    // 更新当前分类
    currentCategory = key;

    // 挂载新分类的数据
    mountCurrentCategoryData();

    // 重新渲染 slide
    clearSlideContainer();
    renderAllSlides();

    // 重新初始化 Swiper
    initSwiper();

    // 更新顶部分类栏状态
    updateCategoryTabsActive();

    // 如果该分类暂无数据，则加载初始数据
    if (videoData.length === 0) {
      loadMoreVideos();
    }
  }

  /** 按偏移切换分类（左右滑动使用） */
  function switchCategoryByOffset(delta) {
    const index = CATEGORIES.findIndex(c => c.key === currentCategory);
    if (index < 0) return;
    const next = Math.min(CATEGORIES.length - 1, Math.max(0, index + delta));
    if (next !== index) switchCategory(CATEGORIES[next].key);
  }

  // ============================================================
  //  第十三部分：顶部分类栏 UI 控制
  // ============================================================
  const categoryTabsEl = document.getElementById('categoryTabs');
  let categorySwiped = false;

  function renderCategoryTabs() {
    categoryTabsEl.innerHTML = CATEGORIES.map(c => (
      `<button class="category-tab${c.key === currentCategory ? ' active' : ''}" data-key="${c.key}">${c.name}</button>`
    )).join('');

    categoryTabsEl.querySelectorAll('.category-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        if (categorySwiped || isLongPress) {
          isLongPress = false;
          return;
        }
        switchCategory(tab.dataset.key);
      });

      // 长按当前分类刷新
      tab.addEventListener('pointerdown', () => {
        if (tab.dataset.key !== currentCategory) return;
        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
          isLongPress = true;
          refreshCurrentCategoryData();
          if (navigator.vibrate) navigator.vibrate(30);
        }, LONG_PRESS_DELAY);
      });
      tab.addEventListener('pointerup', () => {
        clearTimeout(longPressTimer);
        setTimeout(() => {
          isLongPress = false;
        }, 50);
      });
      tab.addEventListener('pointercancel', () => {
        clearTimeout(longPressTimer);
        isLongPress = false;
      });
    });

    scrollActiveCategoryIntoView(false);
  }

  function updateCategoryTabsActive() {
    if (!categoryTabsEl) return;
    categoryTabsEl.querySelectorAll('.category-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.key === currentCategory);
    });
    scrollActiveCategoryIntoView(true);
  }

  function scrollActiveCategoryIntoView(smooth) {
    if (!categoryTabsEl) return;
    const activeTab = categoryTabsEl.querySelector('.category-tab.active');
    if (!activeTab) return;
    const target = activeTab.offsetLeft - (categoryTabsEl.clientWidth - activeTab.offsetWidth) / 2;
    const left = Math.max(0, target);
    if (typeof categoryTabsEl.scrollTo === 'function') {
      categoryTabsEl.scrollTo({
        left: left,
        behavior: smooth ? 'smooth' : 'auto'
      });
    } else {
      categoryTabsEl.scrollLeft = left;
    }
  }

  /** 顶部分类栏左右滑动切换到上一个/下一个分类 */
  function bindCategoryTabsSwipe() {
    let startX = 0;
    let startY = 0;
    let swiping = false;

    categoryTabsEl.addEventListener('touchstart', (e) => {
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      swiping = false;
      categorySwiped = false;
    }, {
      passive: true
    });

    categoryTabsEl.addEventListener('touchmove', (e) => {
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (!swiping && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12) {
        swiping = true;
      }
    }, {
      passive: true
    });

    categoryTabsEl.addEventListener('touchend', (e) => {
      if (!swiping) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - startX;
      if (Math.abs(dx) > 50) {
        categorySwiped = true;
        const dir = dx > 0 ? -1 : 1;
        setTimeout(() => switchCategoryByOffset(dir), 0);
        setTimeout(() => {
          categorySwiped = false;
        }, 300);
      }
    });
  }

  // ---------- 新增：长按刷新功能 ----------
  let longPressTimer = null;
  let isLongPress = false;
  const LONG_PRESS_DELAY = 500;

  /**
   * 清空当前分类所有数据并重新加载（不保存空缓存，等新数据加载完成后自动保存）
   */
  function refreshCurrentCategoryData() {
    // 只重置当前分类并重新加载（不持久化空数据，新数据加载成功后才保存）
    resetAndReloadFeed(true);
  }

  function initCategoryUI() {
    renderCategoryTabs();
    bindCategoryTabsSwipe();
  }

  // ============================================================
  //  第十三部分补充：插件管理面板 UI
  // ============================================================
  const settingsBtn = document.getElementById('settingsBtn');
  const siteNameLabel = document.getElementById('siteNameLabel');
  const siteSwitchBtn = document.getElementById('siteSwitchBtn');
  const siteSheet = document.getElementById('siteSheet');
  const siteSheetOverlay = document.getElementById('siteSheetOverlay');
  const siteSheetList = document.getElementById('siteSheetList');
  const siteSheetCloseBtn = document.getElementById('siteSheetCloseBtn');
  const pluginModal = document.getElementById('pluginModal');
  const pluginCloseBtn = document.getElementById('pluginCloseBtn');
  const pluginListEl = document.getElementById('pluginList');
  const pluginSiteEl = document.getElementById('pluginSite');
  const pluginMsgEl = document.getElementById('pluginMsg');
  const pluginUrlInput = document.getElementById('pluginUrlInput');
  const pluginUrlEntry = document.getElementById('pluginUrlEntry');
  const pluginLocalEntry = document.getElementById('pluginLocalEntry');
  const pluginUrlOverlay = document.getElementById('pluginUrlOverlay');
  const pluginUrlDialog = document.getElementById('pluginUrlDialog');
  const pluginUrlCancelBtn = document.getElementById('pluginUrlCancelBtn');
  const pluginUrlConfirmBtn = document.getElementById('pluginUrlConfirmBtn');
  const pluginFilePathInput = document.getElementById('pluginFilePathInput');
  const pluginLocalOverlay = document.getElementById('pluginLocalOverlay');
  const pluginLocalDialog = document.getElementById('pluginLocalDialog');
  const pluginLocalCancelBtn = document.getElementById('pluginLocalCancelBtn');
  const pluginLocalConfirmBtn = document.getElementById('pluginLocalConfirmBtn');
  const pluginAboutBtn = document.getElementById('pluginAboutBtn');
  const aboutPanel = document.getElementById('aboutPanel');
  const aboutCloseBtn = document.getElementById('aboutCloseBtn');
  const pluginFileInput = document.getElementById('pluginFileInput');
  const pluginSiteOverlay = document.getElementById('pluginSiteOverlay');
  const pluginSiteDialog = document.getElementById('pluginSiteDialog');
  const pluginSiteName = document.getElementById('pluginSiteName');
  const pluginSiteInput = document.getElementById('pluginSiteInput');
  const pluginSiteCancelBtn = document.getElementById('pluginSiteCancelBtn');
  const pluginSiteSaveBtn = document.getElementById('pluginSiteSaveBtn');
  const pluginLoginPanel = document.getElementById('pluginLoginPanel');
  const pluginLoginCloseBtn = document.getElementById('pluginLoginCloseBtn');
  const pluginLoginTitle = document.getElementById('pluginLoginTitle');
  const pluginLoginBody = document.getElementById('pluginLoginBody');
  const authExpiredOverlay = document.getElementById('authExpiredOverlay');
  const authExpiredDialog = document.getElementById('authExpiredDialog');
  const authExpiredText = document.getElementById('authExpiredText');
  const authExpiredCancelBtn = document.getElementById('authExpiredCancelBtn');
  const authExpiredLoginBtn = document.getElementById('authExpiredLoginBtn');

  let pluginModalOpen = false;
  let aboutPanelOpen = false;
  let urlInstallOpen = false;
  let localInstallOpen = false;
  let selectedPluginFile = null;
  let siteSheetOpen = false;
  let pluginSiteDialogOpen = false;
  let editingPluginName = null;
  let loginPanelOpen = false;
  let loginPluginName = null;
  let authExpiredDialogOpen = false;
  let authExpiredName = null;

  /** 是否提供登录能力（决定卡片是否显示登录按钮/状态） */
  function hasLoginSupport(p) {
    return !!(p && (p.renderLogin || p.doLogin || p.loginUrl || p.autoLogin || p.checkAuth));
  }

  /** 打开插件登录面板：renderLogin（自定义 UI）→ doLogin（声明式表单）→ loginUrl（打开登录页） */
  function openPluginLogin(name) {
    const p = pluginRegistry[name];
    if (!p || !pluginLoginBody) return;
    loginPluginName = name;
    loginPanelOpen = true;
    if (pluginLoginTitle) pluginLoginTitle.textContent = '登录 · ' + getPluginTitle(p);
    pluginLoginBody.innerHTML = '';
    const ctx = buildAuthCtx(name);
    let handled = false;
    if (typeof p.renderLogin === 'function') {
      try {
        p.renderLogin(pluginLoginBody, ctx);
        handled = true;
      } catch (e) {
        appendLoginMsg('插件登录界面渲染失败：' + e.message, true);
      }
    }
    if (!handled && typeof p.doLogin === 'function') {
      renderPluginLoginForm(p, name, ctx);
      handled = true;
    }
    if (!handled && p.loginUrl) {
      renderPluginLoginUrl(p, ctx);
      handled = true;
    }
    if (!handled) {
      appendLoginMsg('该插件未提供登录方式（需实现 renderLogin / doLogin 或声明 loginUrl）', true);
    }
    if (pluginLoginPanel) pluginLoginPanel.classList.add('open');
  }

  function closePluginLoginPanel() {
    loginPanelOpen = false;
    loginPluginName = null;
    if (pluginLoginPanel) pluginLoginPanel.classList.remove('open');
  }

  /** 在登录面板追加一条提示 */
  function appendLoginMsg(text, isError) {
    if (!pluginLoginBody) return;
    const el = document.createElement('div');
    el.className = 'login-msg' + (isError ? ' error' : '');
    el.textContent = text;
    pluginLoginBody.append(el);
  }

  /** 宿主渲染的声明式登录表单（插件实现 doLogin + 可选 loginFields） */
  function renderPluginLoginForm(p, name, ctx) {
    const wrap = document.createElement('div');
    wrap.className = 'login-form';

    const fields = (Array.isArray(p.loginFields) && p.loginFields.length) ?
      p.loginFields :
      [{
        key: 'account',
        label: '账号',
        type: 'text'
      }, {
        key: 'password',
        label: '密码',
        type: 'password'
      }];

    const inputs = {};
    let firstKey = null;
    fields.forEach(f => {
      const item = (typeof f === 'string') ? {
        key: f,
        label: f
      } : (f || {});
      if (!item.key) return;
      if (!firstKey) firstKey = item.key;
      const input = document.createElement('input');
      input.type = item.type === 'password' ? 'password' : 'text';
      input.placeholder = item.label || item.key;
      input.autocomplete = 'off';
      if (item.type !== 'password') {
        const remembered = pluginStorageGet(PLUGIN_AUTH_USER_PREFIX + name);
        if (remembered) input.value = String(remembered);
      }
      inputs[item.key] = input;
      wrap.append(input);
    });

    // 记住账号
    const remember = document.createElement('label');
    remember.className = 'login-form-check';
    const rememberBox = document.createElement('input');
    rememberBox.type = 'checkbox';
    const rememberText = document.createElement('span');
    rememberText.textContent = '记住账号';
    remember.append(rememberBox, rememberText);

    // 自动登录
    const auto = document.createElement('label');
    auto.className = 'login-form-check';
    const autoBox = document.createElement('input');
    autoBox.type = 'checkbox';
    const autoText = document.createElement('span');
    autoText.textContent = '自动登录（保存凭据，过期后自动续期）';
    auto.append(autoBox, autoText);

    const msg = document.createElement('div');
    msg.className = 'login-msg';

    const submit = document.createElement('button');
    submit.className = 'primary';
    submit.type = 'button';
    submit.textContent = '登录';
    submit.addEventListener('click', async () => {
      const values = {};
      Object.keys(inputs).forEach(k => {
        values[k] = inputs[k].value;
      });
      const missing = Object.keys(inputs).some(k => !String(values[k] || '').trim());
      if (missing) {
        msg.className = 'login-msg error';
        msg.textContent = '请填写完整';
        return;
      }
      submit.disabled = true;
      msg.className = 'login-msg';
      msg.textContent = '登录中...';
      try {
        const options = {
          ctx: ctx,
          rememberAccount: rememberBox.checked,
          autoLogin: autoBox.checked
        };
        const r = await p.doLogin(values, options);
        if (r === false || r === null || r === undefined) throw new Error('登录失败');
        // doLogin 返回凭据字符串且未自行保存时，host 代为保存
        if (typeof r === 'string' && r && !ctx.getAuth()) ctx.saveAuth(r);
        if (rememberBox.checked && firstKey) {
          pluginStoragePut(PLUGIN_AUTH_USER_PREFIX + name, String(values[firstKey] || ''));
        } else if (firstKey) {
          pluginStorageRemove(PLUGIN_AUTH_USER_PREFIX + name);
        }
        if (!ctx.getAuth()) {
          throw new Error('插件未保存凭据（需调用 ctx.saveAuth 或返回凭据字符串）');
        }
        msg.className = 'login-msg';
        msg.textContent = '登录成功';
        setTimeout(() => closePluginLoginPanel(), 500);
      } catch (e) {
        submit.disabled = false;
        msg.className = 'login-msg error';
        msg.textContent = '登录失败：' + e.message;
      }
    });

    wrap.append(remember, auto, submit, msg);
    pluginLoginBody.append(wrap);
  }

  /** 网页登录型：展示说明 + 打开登录页按钮 */
  function renderPluginLoginUrl(p, ctx) {
    const wrap = document.createElement('div');
    wrap.className = 'login-form';
    const hint = document.createElement('div');
    hint.className = 'login-hint';
    hint.textContent = '该站点使用网页登录。点击下方按钮打开登录页，登录完成后返回本应用即可（登录态由系统 WebView 保存）。';
    const btn = document.createElement('button');
    btn.className = 'primary';
    btn.type = 'button';
    btn.textContent = '打开登录页';
    btn.addEventListener('click', () => ctx.openUrl(p.loginUrl));
    wrap.append(hint, btn);
    pluginLoginBody.append(wrap);
  }

  /** 登录过期弹窗 */
  function showAuthExpiredDialog(name) {
    if (!name || loginPanelOpen || authExpiredDialogOpen) return;
    const p = pluginRegistry[name] || {};
    authExpiredName = name;
    authExpiredDialogOpen = true;
    if (authExpiredText) authExpiredText.textContent = '「' + getPluginTitle(p) + '」的登录已过期，请重新登录';
    if (authExpiredOverlay) authExpiredOverlay.classList.add('open');
    if (authExpiredDialog) authExpiredDialog.classList.add('open');
  }

  function closeAuthExpiredDialog() {
    authExpiredDialogOpen = false;
    authExpiredName = null;
    if (authExpiredOverlay) authExpiredOverlay.classList.remove('open');
    if (authExpiredDialog) authExpiredDialog.classList.remove('open');
  }

  /** 打开站源网址弹窗 */
  function openSiteUrlDialog(name) {
    const p = pluginRegistry[name];
    if (!p) return;
    editingPluginName = name;
    pluginSiteDialogOpen = true;
    if (pluginSiteName) pluginSiteName.textContent = getPluginTitle(p) + '（' + name + '）';
    if (pluginSiteInput) {
      pluginSiteInput.value = getPluginSiteUrl(name);
      setTimeout(() => pluginSiteInput.focus(), 50);
    }
    if (pluginSiteOverlay) pluginSiteOverlay.classList.add('open');
    if (pluginSiteDialog) pluginSiteDialog.classList.add('open');
  }

  function closeSiteUrlDialog() {
    pluginSiteDialogOpen = false;
    editingPluginName = null;
    if (pluginSiteOverlay) pluginSiteOverlay.classList.remove('open');
    if (pluginSiteDialog) pluginSiteDialog.classList.remove('open');
  }

  function saveSiteUrlDialog() {
    if (!editingPluginName) return;
    savePluginSiteUrl(editingPluginName, pluginSiteInput ? pluginSiteInput.value : '');
    closeSiteUrlDialog();
  }

  function showPluginMsg(text, isError) {
    if (!pluginMsgEl) return;
    pluginMsgEl.textContent = text || '';
    pluginMsgEl.classList.toggle('error', !!isError);
  }

  function getCurrentSiteName() {
    const p = activePluginName ? pluginRegistry[activePluginName] : null;
    if (p) return getPluginTitle(p);
    try {
      return location.host || '当前站点';
    } catch (e) {
      return '当前站点';
    }
  }

  function renderActivePluginLabel() {
    if (siteNameLabel) siteNameLabel.textContent = getCurrentSiteName();
    renderSiteSheetList();
  }

  /** 站点切换弹层列表 */
  /** 已安装插件名单（manifest ∪ registry，manifest 顺序优先） */
  function listPluginNames() {
    const names = pluginManifest.slice();
    Object.keys(pluginRegistry).forEach(n => {
      if (!names.includes(n)) names.push(n);
    });
    return names;
  }

  /** 获取插件安装来源（URL 显示网址，本地显示路径），未记录时返回 null */
  function getPluginSource(name) {
    const s = pluginStorageGet(PLUGIN_SOURCE_PREFIX + name);
    return s ? String(s) : null;
  }

  /** 插件是否显示在底部「切换站点」列表中（默认显示） */
  function isPluginInSiteSheet(name) {
    const v = pluginStorageGet(PLUGIN_SHEET_VISIBLE_PREFIX + name);
    return v !== '0';
  }

  function setPluginInSiteSheet(name, visible) {
    pluginStoragePut(PLUGIN_SHEET_VISIBLE_PREFIX + name, visible ? '1' : '0');
  }

  function renderSiteSheetList() {
    if (!siteSheetList) return;
    const names = listPluginNames().filter(isPluginInSiteSheet);

    siteSheetList.innerHTML = '';
    if (names.length === 0) {
      siteSheetList.innerHTML = '<div class="plugin-empty">暂无已安装插件，请到设置中安装</div>';
      return;
    }

    names.forEach(name => {
      const p = pluginRegistry[name] || {
        name: name,
        title: name
      };
      const item = document.createElement('button');
      item.className = 'site-sheet-item' + (name === activePluginName ? ' active' : '');

      const left = document.createElement('div');
      const title = document.createElement('div');
      title.textContent = getPluginTitle(p) + (p.version ? ' v' + p.version : '');
      const sub = document.createElement('div');
      sub.className = 'site-item-sub';
      sub.textContent = name === activePluginName ? '当前站点' : (p.description || '点击切换');
      left.append(title, sub);

      const check = document.createElement('span');
      check.className = 'site-item-check';
      check.textContent = name === activePluginName ? '✓' : '';

      item.append(left, check);
      item.addEventListener('click', () => {
        try {
          if (name !== activePluginName) setActivePlugin(name);
          closeSiteSheet();
        } catch (e) {
          showPluginMsg(e.message, true);
        }
      });
      siteSheetList.append(item);
    });
  }

  function openSiteSheet() {
    siteSheetOpen = true;
    renderSiteSheetList();
    siteSheetOverlay.classList.add('active');
    siteSheet.classList.add('open');
  }

  function closeSiteSheet() {
    siteSheetOpen = false;
    siteSheetOverlay.classList.remove('active');
    siteSheet.classList.remove('open');
  }

  function renderPluginList() {
    if (!pluginListEl) return;
    const names = listPluginNames();

    pluginListEl.innerHTML = '';
    if (names.length === 0) {
      pluginListEl.innerHTML = '<div class="plugin-empty">暂无插件</div>';
      return;
    }

    names.forEach(name => {
      const p = pluginRegistry[name] || {
        name: name,
        title: name
      };
      const row = document.createElement('div');
      row.className = 'plugin-item' + (name === activePluginName ? ' active' : '');

      const info = document.createElement('div');
      info.className = 'plugin-info';

      const title = document.createElement('div');
      title.className = 'plugin-name';
      title.textContent = getPluginTitle(p) + (p.version ? ' v' + p.version : '');
      if (name === activePluginName) {
        const badge = document.createElement('span');
        badge.className = 'plugin-badge';
        badge.textContent = '已启用';
        title.append(badge);
      }

      const desc = document.createElement('div');
      desc.className = 'plugin-desc';
      desc.textContent = p.description || '站点插件';
      info.append(title, desc);

      // 安装来源：URL 安装显示网址，本地安装显示路径
      const source = getPluginSource(name);
      if (source) {
        const src = document.createElement('div');
        src.className = 'plugin-source';
        src.textContent = '来源：' + source;
        info.append(src);
      }

      // 登录状态（支持登录的插件才显示）
      if (hasLoginSupport(p)) {
        const authState = document.createElement('div');
        authState.className = 'plugin-auth-state';
        if (expiredAuthNames[name]) authState.classList.add('expired');
        else if (getPluginAuth(name)) authState.classList.add('ok');
        authState.textContent = getAuthStateText(name);
        info.append(authState);
      }

      const ops = document.createElement('div');
      ops.className = 'plugin-ops';

      if (hasLoginSupport(p)) {
        const loginBtn = document.createElement('button');
        loginBtn.textContent = '登录';
        loginBtn.addEventListener('click', () => openPluginLogin(name));
        ops.append(loginBtn);
      }

      const siteBtn = document.createElement('button');
      siteBtn.textContent = '网址';
      siteBtn.addEventListener('click', () => openSiteUrlDialog(name));
      ops.append(siteBtn);

      // 「切换站点」显示开关
      {
        const sw = document.createElement('label');
        sw.className = 'plugin-switch';
        sw.title = '是否在底部「切换站点」中显示';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isPluginInSiteSheet(name);
        cb.addEventListener('change', () => {
          setPluginInSiteSheet(name, cb.checked);
          renderSiteSheetList();
        });
        const slider = document.createElement('span');
        slider.className = 'slider';
        sw.append(cb, slider);
        ops.append(sw);
      }

      {
        const delBtn = document.createElement('button');
        delBtn.className = 'danger';
        delBtn.textContent = '卸载';
        delBtn.addEventListener('click', () => {
          try {
            uninstallPlugin(name);
          } catch (e) {
            showPluginMsg(e.message, true);
          }
        });
        ops.append(delBtn);
      }

      const top = document.createElement('div');
      top.className = 'plugin-item-top';
      top.append(info, ops);
      row.append(top);
      pluginListEl.append(row);
    });
  }

  function openPluginModal() {
    pluginModalOpen = true;
    if (pluginSiteEl) pluginSiteEl.textContent = getActiveSiteUrl();
    pluginModal.classList.add('open');
    renderPluginList();
  }

  function openAboutPanel() {
    aboutPanelOpen = true;
    if (pluginSiteEl) pluginSiteEl.textContent = getActiveSiteUrl();
    if (aboutPanel) aboutPanel.classList.add('open');
  }

  function closeAboutPanel() {
    aboutPanelOpen = false;
    if (aboutPanel) aboutPanel.classList.remove('open');
  }

  function openUrlInstallDialog() {
    urlInstallOpen = true;
    pluginUrlOverlay.classList.add('open');
    pluginUrlDialog.classList.add('open');
    setTimeout(() => pluginUrlInput.focus(), 0);
  }

  function closeUrlInstallDialog() {
    urlInstallOpen = false;
    pluginUrlOverlay.classList.remove('open');
    pluginUrlDialog.classList.remove('open');
  }

  function openLocalInstallDialog() {
    localInstallOpen = true;
    selectedPluginFile = null;
    pluginFilePathInput.value = '';
    pluginLocalOverlay.classList.add('open');
    pluginLocalDialog.classList.add('open');
  }

  function closeLocalInstallDialog() {
    localInstallOpen = false;
    selectedPluginFile = null;
    pluginFilePathInput.value = '';
    pluginLocalOverlay.classList.remove('open');
    pluginLocalDialog.classList.remove('open');
  }

  async function confirmUrlInstall() {
    const url = (pluginUrlInput.value || '').trim();
    if (!url) {
      showToast('请填写插件 URL');
      return;
    }
    showToast('正在下载插件...');
    try {
      const resp = await fetch(url, {
        cache: 'no-store'
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const code = await resp.text();
      await installPluginFromCode(code, 'URL：' + url);
      pluginUrlInput.value = '';
      closeUrlInstallDialog();
    } catch (err) {
      showToast('URL 安装失败：' + err.message);
    }
  }

  function confirmLocalInstall() {
    const file = selectedPluginFile;
    if (!file) {
      showToast('请先选择插件文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await installPluginFromCode(String(reader.result || ''), '本地：' + file.name);
        closeLocalInstallDialog();
      } catch (err) {
        showToast('文件安装失败：' + err.message);
      }
    };
    reader.onerror = () => showToast('文件读取失败');
    reader.readAsText(file);
  }

  function closePluginModal() {
    pluginModalOpen = false;
    if (aboutPanelOpen) closeAboutPanel();
    if (urlInstallOpen) closeUrlInstallDialog();
    if (localInstallOpen) closeLocalInstallDialog();
    if (pluginSiteDialogOpen) closeSiteUrlDialog();
    if (loginPanelOpen) closePluginLoginPanel();
    if (authExpiredDialogOpen) closeAuthExpiredDialog();
    pluginModal.classList.remove('open');
  }

  async function installPluginFromCode(code, source) {
    if (!code || !String(code).trim()) throw new Error('插件代码为空');
    const plugin = installPlugin(code, source ? { source: source } : undefined);
    if (activePluginName === plugin.name) {
      showPluginMsg('已安装并启用：' + getPluginTitle(plugin));
    } else {
      showPluginMsg('已安装：' + getPluginTitle(plugin));
    }
    return plugin;
  }

  function initPluginUI() {
    if (!settingsBtn) return;

    // 底部中间：站点切换
    siteSwitchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (siteSheetOpen) closeSiteSheet();
      else openSiteSheet();
    });
    siteSheetCloseBtn.addEventListener('click', closeSiteSheet);
    siteSheetOverlay.addEventListener('click', closeSiteSheet);

    // 底部右侧：设置（插件安装与管理）
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (pluginModalOpen) closePluginModal();
      else openPluginModal();
    });

    pluginCloseBtn.addEventListener('click', closePluginModal);

    // 关于网页（插件接口说明）
    if (pluginAboutBtn) pluginAboutBtn.addEventListener('click', openAboutPanel);
    if (aboutCloseBtn) aboutCloseBtn.addEventListener('click', closeAboutPanel);

    // URL 安装弹窗
    if (pluginUrlEntry) pluginUrlEntry.addEventListener('click', openUrlInstallDialog);
    if (pluginUrlCancelBtn) pluginUrlCancelBtn.addEventListener('click', closeUrlInstallDialog);
    if (pluginUrlOverlay) pluginUrlOverlay.addEventListener('click', closeUrlInstallDialog);
    if (pluginUrlConfirmBtn) pluginUrlConfirmBtn.addEventListener('click', confirmUrlInstall);
    if (pluginUrlInput) {
      pluginUrlInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmUrlInstall();
        }
      });
    }

    // 本地安装弹窗
    if (pluginLocalEntry) pluginLocalEntry.addEventListener('click', openLocalInstallDialog);
    if (pluginLocalCancelBtn) pluginLocalCancelBtn.addEventListener('click', closeLocalInstallDialog);
    if (pluginLocalOverlay) pluginLocalOverlay.addEventListener('click', closeLocalInstallDialog);
    if (pluginLocalConfirmBtn) pluginLocalConfirmBtn.addEventListener('click', confirmLocalInstall);
    if (pluginFilePathInput) pluginFilePathInput.addEventListener('click', () => pluginFileInput.click());
    if (pluginFileInput) {
      pluginFileInput.addEventListener('change', () => {
        const file = pluginFileInput.files && pluginFileInput.files[0];
        if (!file) return;
        selectedPluginFile = file;
        pluginFilePathInput.value = file.name;
        pluginFileInput.value = '';
      });
    }

    // 站源网址弹窗
    if (pluginSiteCancelBtn) pluginSiteCancelBtn.addEventListener('click', closeSiteUrlDialog);
    if (pluginSiteOverlay) pluginSiteOverlay.addEventListener('click', closeSiteUrlDialog);
    if (pluginSiteSaveBtn) pluginSiteSaveBtn.addEventListener('click', saveSiteUrlDialog);
    if (pluginSiteInput) {
      pluginSiteInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveSiteUrlDialog();
        }
      });
    }

    // 插件登录面板
    if (pluginLoginCloseBtn) pluginLoginCloseBtn.addEventListener('click', closePluginLoginPanel);

    // 登录过期弹窗
    if (authExpiredCancelBtn) authExpiredCancelBtn.addEventListener('click', closeAuthExpiredDialog);
    if (authExpiredOverlay) authExpiredOverlay.addEventListener('click', closeAuthExpiredDialog);
    if (authExpiredLoginBtn) {
      authExpiredLoginBtn.addEventListener('click', () => {
        const n = authExpiredName;
        closeAuthExpiredDialog();
        if (n) openPluginLogin(n);
      });
    }

    renderPluginList();
    renderSiteSheetList();
    renderActivePluginLabel();
  }

  // ============================================================
  //  第十三部分补充：搜索面板、用户主页、站点名长按刷新
  // ============================================================
  const searchBtn = document.getElementById('searchBtn');
  const searchPanel = document.getElementById('searchPanel');
  const searchBackBtn = document.getElementById('searchBackBtn');
  const searchInput = document.getElementById('searchInput');
  const searchSubmitBtn = document.getElementById('searchSubmitBtn');
  const searchResults = document.getElementById('searchResults');
  const searchHistoryEl = document.getElementById('searchHistory');
  const profilePanel = document.getElementById('profilePanel');
  const profileBackBtn = document.getElementById('profileBackBtn');
  const profileBody = document.getElementById('profileBody');
  const categoryBar = document.getElementById('categoryBar');
  const feedContextBar = document.getElementById('feedContextBar');
  const feedContextBackBtn = document.getElementById('feedContextBackBtn');
  const feedContextPill = document.getElementById('feedContextPill');
  const feedContextText = document.getElementById('feedContextText');

  let feedContextActive = false;
  let searchPanelOpen = false;
  let profilePanelOpen = false;
  let searchToken = 0; // 搜索请求令牌，新搜索作废旧请求
  let profileToken = 0; // 用户主页请求令牌
  let searchState = {
    keyword: '',
    offset: 0,
    hasMore: true,
    loading: false
  };
  const SEARCH_HISTORY_KEY = 'search-history';
  const SEARCH_HISTORY_MAX = 20;
  let searchHistoryList = [];
  let profileState = {
    author: '',
    info: null,
    offset: 0,
    hasMore: true,
    loading: false
  };
  let profileGridEl = null; // 用户主页作品网格容器
  let profileWorksEl = null; // “作品”统计数字节点

  /** 归一化插件/宿主返回：数组 或 { list, hasMore } */
  function parseListResult(result) {
    if (Array.isArray(result)) return {
      list: result,
      hasMore: true
    };
    if (result && Array.isArray(result.list)) {
      return {
        list: result.list,
        hasMore: result.hasMore !== undefined ? !!result.hasMore : true
      };
    }
    return null;
  }

  /** 统一调用数据接口：当前插件（含登录态处理），未实现返回 null */
  async function callDataChain(method, params) {
    // 当前插件实现了该接口（auth 注入 + AUTH_EXPIRED 自动登录重试）
    if (activePlugin && typeof activePlugin[method] === 'function') {
      try {
        const r = await callPluginWithAuthRetry(method, params);
        if (r !== null && r !== undefined) return r;
      } catch (e) {
        if (isAuthExpired(e)) throw e; // 已标记过期并弹重登，向上传递
        printlog(method + ' 插件调用失败：' + e.message);
      }
    }
    return null;
  }

  /** 创建视频卡片（用于搜索/用户主页网格） */
  function createVideoCard(video, onClick) {
    const card = document.createElement('button');
    card.className = 'video-card';
    const img = document.createElement('img');
    img.className = 'card-cover';
    img.src = video.poster || 'https://picsum.photos/seed/card/720/1280';
    img.alt = video.title || '';
    img.loading = 'lazy';
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = video.title || '未命名作品';
    const author = document.createElement('div');
    author.className = 'card-author';
    author.textContent = video.author || '';
    meta.append(title, author);
    card.append(img, meta);
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(video);
    });
    return card;
  }

  /** 容器触底自动加载（搜索面板 / 用户主页共用） */
  function bindInfiniteScroll(el, canLoad, onLoad) {
    if (!el) return;
    el.addEventListener('scroll', () => {
      if (!canLoad()) return;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) {
        onLoad();
      }
    });
  }

  /** 播放指定视频：置入当前分类数据头部并重载 */
  function playSpecificVideo(raw, source) {
    const v = normalizeVideo(raw);
    if (!v) return;
    printlog('播放指定视频：' + (v.title || v.id));

    // 暂停所有视频，作废在途加载并复位来源字段
    pauseAllVideos();
    resetFeedState();

    // 记录 feed 数据来源（搜索/用户主页），后续加载沿用对应接口
    feedSource = source || null;
    feedOffset = 0;
    feedHasMore = true;
    if (feedSource) showFeedContext(feedSource);

    const store = categoryStorage[currentCategory];
    if (store) {
      store.videoData = [v];
      store.likeStates = [{
        liked: false,
        count: v.likes
      }];
      store.commentsData = [v.comments.slice()];
      store.favStates = [v.favs || 0];
      store.favActiveStates = [false];
      store.shareCounts = [v.shares || 0];
      store.loadCounter = 1;
      store.activeIndex = 0;
      store.hasMore = true;
    }
    mountCurrentCategoryData();
    clearSlideContainer();
    renderAllSlides();

    const swiper = window.mySwiper;
    if (swiper) {
      swiper.update();
      swiper.slideTo(0, 0);
    }
    const firstVid = swiperWrapper.querySelector('.swiper-slide video');
    if (firstVid) playVideo(firstVid);
    recordHistory('browse', v);

    // 追加更多后续视频
    loadMoreVideos();
  }

  // ---------- feed 来源条（搜索/用户主页进入播放后的返回入口） ----------
  /** 显示来源条，隐藏分类栏 */
  function showFeedContext(source) {
    feedContextActive = true;
    if (feedContextText) {
      feedContextText.textContent = source.type === 'search' ?
        '搜索：' + (source.keyword || '') :
        (source.author || '用户主页');
    }
    if (feedContextBar) feedContextBar.classList.add('open');
    if (categoryBar) categoryBar.classList.add('context-hidden');
  }

  function hideFeedContext() {
    feedContextActive = false;
    if (feedContextBar) feedContextBar.classList.remove('open');
    if (categoryBar) categoryBar.classList.remove('context-hidden');
  }

  /** 返回来源页：搜索 → 搜索面板；用户 → 用户主页 */
  function returnToFeedContextSource() {
    const source = feedSource;
    if (!source) {
      hideFeedContext();
      return;
    }
    if (source.type === 'search') openSearchPanel(false);
    else if (source.type === 'user') reopenUserProfile();
  }

  /** 重新打开用户主页（保留已加载内容） */
  function reopenUserProfile() {
    if (!profileState || !profileState.author) return;
    profilePanelOpen = true;
    profilePanel.classList.add('open');
  }

  // ---------- 搜索 ----------
  function openSearchPanel(focusInput) {
    searchPanelOpen = true;
    searchPanel.classList.add('open');
    if (focusInput !== false && searchInput) setTimeout(() => searchInput.focus(), 100);
  }

  function closeSearchPanel() {
    searchPanelOpen = false;
    searchPanel.classList.remove('open');
    hideSearchHistory();
    if (searchInput) searchInput.blur();
    // 返回最顶层（主 feed）时隐藏来源条
    if (feedContextActive) hideFeedContext();
  }

  // ---------- 搜索历史 ----------
  function loadSearchHistory() {
    try {
      const raw = pluginStorageGet(SEARCH_HISTORY_KEY);
      if (!raw) return;
      const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(arr)) {
        searchHistoryList = arr
          .filter(x => typeof x === 'string' && x.trim())
          .slice(0, SEARCH_HISTORY_MAX);
      }
    } catch (e) {
      printlog('加载搜索历史失败：' + e.message);
    }
  }

  function saveSearchHistory() {
    try {
      pluginStoragePut(SEARCH_HISTORY_KEY, JSON.stringify(searchHistoryList));
    } catch (e) {
      printlog('保存搜索历史失败：' + e.message);
    }
  }

  /** 记录一次搜索关键词（去重并置顶） */
  function recordSearchKeyword(keyword) {
    const kw = String(keyword || '').trim();
    if (!kw) return;
    searchHistoryList = [kw].concat(searchHistoryList.filter(x => x !== kw)).slice(0, SEARCH_HISTORY_MAX);
    saveSearchHistory();
  }

  function hideSearchHistory() {
    if (searchHistoryEl) searchHistoryEl.classList.remove('open');
  }

  /** 点击搜索框时渲染历史搜索记录 */
  function renderSearchHistory() {
    if (!searchHistoryEl) return;
    if (!searchHistoryList.length) {
      searchHistoryEl.innerHTML = '';
      searchHistoryEl.classList.remove('open');
      return;
    }
    searchHistoryEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'search-history-head';
    const title = document.createElement('span');
    title.textContent = '历史搜索';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'search-history-clear';
    clearBtn.textContent = '清空';
    clearBtn.addEventListener('click', () => {
      searchHistoryList = [];
      saveSearchHistory();
      renderSearchHistory();
    });
    head.append(title, clearBtn);

    const list = document.createElement('div');
    list.className = 'search-history-list';
    searchHistoryList.forEach(kw => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'search-history-item';
      item.textContent = kw;
      item.addEventListener('click', () => {
        if (searchInput) searchInput.value = kw;
        hideSearchHistory();
        performSearch(kw, 0);
      });
      list.append(item);
    });

    searchHistoryEl.append(head, list);
    searchHistoryEl.classList.add('open');
  }

  /** 从顶部搜索按钮进入时重置为全新搜索页（清空上次结果与输入） */
  function resetSearchPage() {
    searchToken++;
    searchState = {
      keyword: '',
      offset: 0,
      hasMore: true,
      loading: false
    };
    if (searchInput) searchInput.value = '';
    if (searchResults) searchResults.innerHTML = '';
    hideSearchHistory();
  }

  /** 搜索面板的状态提示（同一时刻只保留一个） */
  function showSearchStatus(text) {
    if (!searchResults) return null;
    const old = searchResults.querySelector('.search-status');
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'search-status';
    el.textContent = text;
    searchResults.append(el);
    return el;
  }

  function removeSearchStatus() {
    if (!searchResults) return;
    const el = searchResults.querySelector('.search-status');
    if (el) el.remove();
  }

  /**
   * 搜索（支持滚动加载）
   * @param {string} keyword 关键词
   * @param {number} offset  偏移；0/缺省=新搜索，其余=追加
   */
  async function performSearch(keyword, offset) {
    const kw = String(keyword || '').trim();
    if (!kw) {
      if (searchInput) searchInput.focus();
      return;
    }

    const isNew = !offset;
    if (isNew) {
      searchToken++;
      searchState = {
        keyword: kw,
        offset: 0,
        hasMore: true,
        loading: false
      };
      searchResults.innerHTML = '';
      hideSearchHistory();
      recordSearchKeyword(kw);
      showSearchStatus('搜索中...');
    } else {
      if (searchState.loading || !searchState.hasMore) return;
      if (!searchResults.querySelector('.grid-2')) return;
      showSearchStatus('加载更多...');
    }

    const token = searchToken;
    searchState.loading = true;
    try {
      const params = {
        keyword: searchState.keyword,
        key: currentCategory,
        offset: searchState.offset,
        siteUrl: getActiveSiteUrl()
      };
      const result = await callDataChain('searchVideo', params);
      if (token !== searchToken) return; // 已发起新搜索，丢弃过期结果

      const parsed = parseListResult(result);
      if (!parsed) throw new Error('插件返回格式不支持（应为数组或 { list, hasMore }）');
      const list = parsed.list.map(normalizeVideo).filter(Boolean);
      searchState.offset += parsed.list.length;
      searchState.hasMore = parsed.hasMore && list.length > 0;

      removeSearchStatus();
      if (isNew && list.length === 0) {
        showSearchStatus('未找到“' + searchState.keyword + '”相关内容');
        return;
      }

      let grid = searchResults.querySelector('.grid-2');
      if (!grid) {
        grid = document.createElement('div');
        grid.className = 'grid-2';
        searchResults.append(grid);
      }

      const source = {
        type: 'search',
        keyword: searchState.keyword
      };
      list.forEach(v => {
        grid.append(createVideoCard(v, (video) => {
          closeSearchPanel();
          setTimeout(() => playSpecificVideo(video, source), 0);
        }));
      });
      printlog('搜索“' + searchState.keyword + '”返回 ' + list.length + ' 个结果（offset ' + params.offset + '）');
    } catch (err) {
      if (token !== searchToken) return;
      removeSearchStatus();
      if (isAuthExpired(err)) {
        if (isNew) showSearchStatus('登录已过期，请重新登录');
      } else if (isNew) {
        showSearchStatus('搜索失败：' + err.message);
      }
      printlog('搜索失败：' + err.message);
    } finally {
      if (token === searchToken) searchState.loading = false;
    }
  }

  // ---------- 用户主页 ----------
  function openUserProfile(author, video) {
    const token = ++profileToken;
    const authorName = author || (video && video.author) || '@未知用户';
    profileState = {
      author: authorName,
      info: null,
      video: video,
      offset: 0,
      hasMore: true,
      loading: false
    };
    profileGridEl = null;
    profileWorksEl = null;
    profilePanelOpen = true;
    profilePanel.classList.add('open');

    profileBody.innerHTML = '';
    const loading = document.createElement('div');
    loading.className = 'search-status';
    loading.textContent = '加载中...';
    profileBody.append(loading);

    loadUserProfileAsync(token, true);
  }

  /** 渲染用户信息区（仅首批） */
  function renderProfileHeader() {
    const info = profileState.info || {};
    const authorName = profileState.author;

    const userDiv = document.createElement('div');
    userDiv.className = 'profile-user';
    const avatarImg = document.createElement('img');
    avatarImg.src = info.avatar || 'https://picsum.photos/seed/user/100/100';
    avatarImg.alt = info.name || authorName;
    avatarImg.loading = 'lazy';
    const userText = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.className = 'profile-name';
    nameEl.textContent = info.name || authorName;
    const descEl = document.createElement('div');
    descEl.className = 'profile-desc';
    descEl.textContent = info.desc || '';
    userText.append(nameEl, descEl);
    userDiv.append(avatarImg, userText);
    profileBody.append(userDiv);

    const stats = document.createElement('div');
    stats.className = 'profile-stats';
    [{
      label: '粉丝',
      value: info.fans,
      key: 'fans'
    }, {
      label: '获赞',
      value: info.likes,
      key: 'likes'
    }, {
      label: '作品',
      value: profileState.offset,
      key: 'works'
    }].forEach(s => {
      const stat = document.createElement('div');
      stat.className = 'stat';
      const b = document.createElement('b');
      b.textContent = String(s.value === undefined ? 0 : s.value);
      if (s.key === 'works') profileWorksEl = b;
      const span = document.createElement('span');
      span.textContent = s.label;
      stat.append(b, span);
      stats.append(stat);
    });
    profileBody.append(stats);

    const gridTitle = document.createElement('div');
    gridTitle.className = 'profile-grid-title';
    gridTitle.textContent = '作品列表';
    profileBody.append(gridTitle);
  }

  /**
   * 拉取用户主页作品（支持滚动加载）
   * @param {number} token   请求令牌
   * @param {boolean} first  是否首批（需拉用户信息并渲染头部）
   */
  async function loadUserProfileAsync(token, first) {
    if (profileState.loading) return;
    if (!first && !profileState.hasMore) return;
    profileState.loading = true;

    // 首批：拉取用户信息
    if (first) {
      try {
        const raw = await callDataChain('getUserInfo', {
          author: profileState.author,
          video: profileState.video,
          siteUrl: getActiveSiteUrl()
        });
        if (token !== profileToken) return;
        if (raw && typeof raw === 'object') profileState.info = raw;
      } catch (e) {
        printlog('getUserInfo 失败：' + e.message);
      }
      if (token !== profileToken) return;

      if (!profileState.info) {
        const v = profileState.video || {};
        profileState.info = {
          name: profileState.author,
          avatar: v.avatar || 'https://picsum.photos/seed/user/100/100',
          desc: '这位用户很懒，什么都没有留下～',
          fans: Math.floor(Math.random() * 100000) + 100,
          likes: Math.floor(Math.random() * 500000) + 1000
        };
      }
    }

    let list = [];
    let hasMore = false;
    try {
      const raw = await callDataChain('getUserVideos', {
        author: profileState.author,
        info: profileState.info,
        offset: profileState.offset,
        video: profileState.video,
        siteUrl: getActiveSiteUrl()
      });
      if (token !== profileToken) return;
      const parsed = parseListResult(raw);
      if (parsed) {
        list = parsed.list.map(normalizeVideo).filter(Boolean);
        hasMore = parsed.hasMore;
        profileState.offset += parsed.list.length;
      } else if (first) {
        // 插件未实现：用当前 feed 中同作者视频兜底
        list = videoData.filter(v => v.author === profileState.author).map(normalizeVideo).filter(Boolean);
        profileState.offset += list.length;
      }
    } catch (e) {
      if (token !== profileToken) return;
      printlog('getUserVideos 失败：' + e.message);
      if (first) {
        if (isAuthExpired(e)) {
          profileBody.innerHTML = '';
          const st = document.createElement('div');
          st.className = 'search-status';
          st.textContent = '登录已过期，请重新登录';
          profileBody.append(st);
          profileState.loading = false;
          return;
        }
        list = videoData.filter(v => v.author === profileState.author).map(normalizeVideo).filter(Boolean);
      }
    }
    if (token !== profileToken) return;

    profileState.hasMore = !!hasMore && list.length > 0;

    const statusEl = profileBody.querySelector('.search-status');
    if (statusEl) statusEl.remove();

    if (first) {
      profileBody.innerHTML = '';
      renderProfileHeader();
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'search-status';
        empty.textContent = '暂无作品';
        profileBody.append(empty);
        profileState.loading = false;
        return;
      }
      profileGridEl = document.createElement('div');
      profileGridEl.className = 'grid-3 profile-videos';
      profileBody.append(profileGridEl);
    }

    const source = {
      type: 'user',
      author: profileState.author,
      info: profileState.info
    };
    if (profileGridEl) {
      list.forEach(v => {
        profileGridEl.append(createVideoCard(v, (video) => {
          closeUserProfile();
          setTimeout(() => playSpecificVideo(video, source), 0);
        }));
      });
    }
    if (profileWorksEl) profileWorksEl.textContent = String(profileState.offset);
    profileState.loading = false;
  }

  function closeUserProfile() {
    profilePanelOpen = false;
    profilePanel.classList.remove('open');
    // 返回最顶层（主 feed）时隐藏来源条
    if (feedContextActive) hideFeedContext();
  }

  // ============================================================
  //  第十三部分补充二：历史记录（浏览 / 喜欢 / 收藏）
  // ============================================================
  const HISTORY_KEY = 'history-records';
  const HISTORY_MAX = 200;
  const historyBtn = document.getElementById('historyBtn');
  const historyPanel = document.getElementById('historyPanel');
  const historyBackBtn = document.getElementById('historyBackBtn');
  const historyTabs = document.getElementById('historyTabs');
  const historyFilter = document.getElementById('historyFilter');
  const historyContent = document.getElementById('historyContent');

  let historyPanelOpen = false;
  let historyData = {
    browse: [],
    like: [],
    fav: []
  };
  let historyState = {
    tab: 'browse',
    site: 'all'
  };
  let historySaveTimer = null;

  /** 启动时读取历史数据（内存为后续事实来源） */
  function loadHistoryData() {
    try {
      const raw = pluginStorageGet(HISTORY_KEY);
      if (!raw) return;
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!obj || typeof obj !== 'object') return;
      historyData = {
        browse: Array.isArray(obj.browse) ? obj.browse : [],
        like: Array.isArray(obj.like) ? obj.like : [],
        fav: Array.isArray(obj.fav) ? obj.fav : []
      };
    } catch (e) {
      printlog('历史数据读取失败：' + e.message);
    }
  }

  function scheduleSaveHistory() {
    if (historySaveTimer) clearTimeout(historySaveTimer);
    historySaveTimer = setTimeout(() => {
      historySaveTimer = null;
      try {
        pluginStoragePut(HISTORY_KEY, JSON.stringify(historyData));
      } catch (e) {}
    }, 300);
  }

  /** 只保留展示/回放所需字段 */
  function snapshotVideo(v) {
    if (!v) return null;
    return {
      id: v.id,
      src: v.src,
      hlsSrc: v.hlsSrc,
      poster: v.poster,
      avatar: v.avatar,
      author: v.author,
      title: v.title,
      tags: Array.isArray(v.tags) ? v.tags.slice() : [],
      time: v.time,
      startTime: v.startTime,
      likes: v.likes,
      comments: Array.isArray(v.comments) ? v.comments.slice(0, 20) : [],
      favs: v.favs,
      shares: v.shares
    };
  }

  /** 记录一条历史（按 站点+id 去重，新的放最前） */
  function recordHistory(type, video) {
    if (!video) return;
    const list = historyData[type];
    if (!Array.isArray(list)) return;
    const site = getCurrentSiteName();
    const key = site + '|' + video.id;
    const idx = list.findIndex(r => r && r.key === key);
    if (idx >= 0) list.splice(idx, 1);
    list.unshift({
      key: key,
      site: site,
      ts: Date.now(),
      video: snapshotVideo(video)
    });
    if (list.length > HISTORY_MAX) list.length = HISTORY_MAX;
    scheduleSaveHistory();
  }

  /** 取消喜欢/收藏时移除对应记录 */
  function removeHistory(type, video) {
    if (!video) return;
    const list = historyData[type];
    if (!Array.isArray(list)) return;
    const site = getCurrentSiteName();
    const key = site + '|' + video.id;
    const idx = list.findIndex(r => r && r.key === key);
    if (idx >= 0) {
      list.splice(idx, 1);
      scheduleSaveHistory();
    }
  }

  /** 把各分类缓存里已点赞的视频补录进“喜欢” */
  function syncLikesFromStates() {
    const site = getCurrentSiteName();
    Object.keys(categoryStorage).forEach(function(cat) {
      if (cat === 'saveTime') return;
      const store = categoryStorage[cat];
      if (!store || !Array.isArray(store.videoData)) return;
      const likes = Array.isArray(store.likeStates) ? store.likeStates : [];
      store.videoData.forEach(function(v, i) {
        if (!likes[i] || !likes[i].liked || !v) return;
        const key = site + '|' + v.id;
        const exists = historyData.like.some(function(r) {
          return r && r.key === key;
        });
        if (!exists) {
          historyData.like.push({
            key: key,
            site: site,
            ts: Date.now(),
            video: snapshotVideo(v)
          });
        }
      });
    });
    scheduleSaveHistory();
  }

  function openHistoryPanel() {
    historyPanelOpen = true;
    historyPanel.classList.add('open');
    syncLikesFromStates();
    renderHistoryPanel();
  }

  function closeHistoryPanel() {
    historyPanelOpen = false;
    historyPanel.classList.remove('open');
  }

  function createHistoryChip(label, value) {
    const chip = document.createElement('button');
    chip.className = 'history-chip' + (historyState.site === value ? ' active' : '');
    chip.textContent = label;
    chip.addEventListener('click', () => {
      historyState.site = value;
      renderHistoryPanel();
    });
    return chip;
  }

  function renderHistoryPanel() {
    if (!historyPanel) return;

    if (historyTabs) {
      Array.prototype.forEach.call(historyTabs.querySelectorAll('.history-tab'), function(btn) {
        btn.classList.toggle('active', btn.dataset.tab === historyState.tab);
      });
    }

    const records = historyData[historyState.tab] || [];

    // 站源筛选：全部 + 记录中出现过的站点名
    const sites = [];
    records.forEach(function(r) {
      if (r && r.site && sites.indexOf(r.site) < 0) sites.push(r.site);
    });
    if (historyState.site !== 'all' && sites.indexOf(historyState.site) < 0) {
      historyState.site = 'all';
    }
    if (historyFilter) {
      historyFilter.innerHTML = '';
      historyFilter.append(createHistoryChip('全部', 'all'));
      sites.forEach(function(s) {
        historyFilter.append(createHistoryChip(s, s));
      });
    }

    if (!historyContent) return;
    historyContent.innerHTML = '';
    const list = historyState.site === 'all' ?
      records :
      records.filter(function(r) {
        return r && r.site === historyState.site;
      });

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'search-status';
      empty.textContent = historyState.tab === 'browse' ?
        '暂无浏览记录' :
        (historyState.tab === 'like' ? '暂无喜欢的视频' : '暂无收藏的视频');
      historyContent.append(empty);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'grid-2';
    list.forEach(function(r) {
      const v = normalizeVideo(r.video);
      if (!v) return;
      const card = createVideoCard(v, function(video) {
        closeHistoryPanel();
        setTimeout(() => playSpecificVideo(video), 0);
      });
      const badge = document.createElement('span');
      badge.className = 'history-site-badge';
      badge.textContent = r.site || '';
      card.append(badge);
      grid.append(card);
    });
    historyContent.append(grid);
  }

  function initHistoryUI() {
    if (historyBtn) {
      historyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (historyPanelOpen) closeHistoryPanel();
        else openHistoryPanel();
      });
    }
    if (historyBackBtn) historyBackBtn.addEventListener('click', closeHistoryPanel);
    if (historyTabs) {
      historyTabs.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.history-tab') : null;
        if (!btn) return;
        const tab = btn.dataset.tab;
        if (!tab || tab === historyState.tab) return;
        historyState.tab = tab;
        historyState.site = 'all';
        renderHistoryPanel();
      });
    }
  }

  /** 站点名长按 500ms 刷新当前分类内容 */
  function bindSiteNameLongPress() {
    if (!siteNameLabel) return;
    let timer = null;
    let pressed = false;

    siteNameLabel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pressed = false;
      timer = setTimeout(() => {
        pressed = true;
        try {
          if (navigator.vibrate) navigator.vibrate(30);
        } catch (err) {}
        refreshCurrentCategoryData();
      }, LONG_PRESS_DELAY);
    });
    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    siteNameLabel.addEventListener('pointerup', cancel);
    siteNameLabel.addEventListener('pointercancel', cancel);
    siteNameLabel.addEventListener('pointerleave', cancel);
    // 长按后屏蔽紧随的 click，避免误触发
    siteNameLabel.addEventListener('click', (e) => {
      if (pressed) {
        e.preventDefault();
        pressed = false;
      }
    });
  }

  function initSearchAndProfileUI() {
    // 顶部搜索按钮
    if (searchBtn) {
      searchBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (searchPanelOpen) closeSearchPanel();
        else {
          resetSearchPage();
          openSearchPanel();
        }
      });
    }
    if (searchBackBtn) searchBackBtn.addEventListener('click', closeSearchPanel);
    if (searchSubmitBtn) searchSubmitBtn.addEventListener('click', () => performSearch(searchInput.value, 0));
    if (searchInput) {
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          performSearch(searchInput.value, 0);
        }
      });
      // 点击/聚焦搜索框显示历史搜索
      searchInput.addEventListener('focus', renderSearchHistory);
      searchInput.addEventListener('click', renderSearchHistory);
      searchInput.addEventListener('input', () => {
        if (String(searchInput.value || '').trim()) hideSearchHistory();
        else renderSearchHistory();
      });
    }
    loadSearchHistory();

    // 用户主页返回
    if (profileBackBtn) profileBackBtn.addEventListener('click', closeUserProfile);

    // 搜索面板触底加载
    bindInfiniteScroll(searchResults,
      () => searchPanelOpen && !searchState.loading && searchState.hasMore,
      () => performSearch(searchState.keyword, searchState.offset));

    // 用户主页触底加载
    bindInfiniteScroll(profileBody,
      () => profilePanelOpen && !profileState.loading && profileState.hasMore,
      () => loadUserProfileAsync(profileToken, false));

    // 站点名长按刷新
    bindSiteNameLongPress();

    // feed 来源条：返回上一页
    if (feedContextBackBtn) feedContextBackBtn.addEventListener('click', returnToFeedContextSource);
    if (feedContextPill) feedContextPill.addEventListener('click', returnToFeedContextSource);

    // ESC 关闭（优先级：登录过期 > 登录面板 > 评论 > 历史 > 用户主页 > 搜索 > 站点弹层 > 插件面板 > 来源条）
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (authExpiredDialogOpen) {
        closeAuthExpiredDialog();
        return;
      }
      if (loginPanelOpen) {
        closePluginLoginPanel();
        return;
      }
      if (panelOpen) {
        closeCommentPanel();
        return;
      }
      if (historyPanelOpen) {
        closeHistoryPanel();
        return;
      }
      if (profilePanelOpen) {
        closeUserProfile();
        return;
      }
      if (searchPanelOpen) {
        closeSearchPanel();
        return;
      }
      if (urlInstallOpen) {
        closeUrlInstallDialog();
        return;
      }
      if (localInstallOpen) {
        closeLocalInstallDialog();
        return;
      }
      if (pluginSiteDialogOpen) {
        closeSiteUrlDialog();
        return;
      }
      if (aboutPanelOpen) {
        closeAboutPanel();
        return;
      }
      if (pluginModalOpen) {
        closePluginModal();
        return;
      }
      if (siteSheetOpen) {
        closeSiteSheet();
        return;
      }
      if (feedContextActive) returnToFeedContextSource();
    });
  }

  // ============================================================
  //  第十四部分：键盘快捷键
  // ============================================================
  function bindEvents() {
    // 评论面板事件
    closePanelBtn.addEventListener('click', closeCommentPanel);
    overlay.addEventListener('click', closeCommentPanel);
    sendBtn.addEventListener('click', sendComment);
    commentInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendComment();
      }
    });
    // 评论列表触底加载下一页
    bindInfiniteScroll(commentList,
      () => panelOpen && !commentState.loading && commentState.hasMore,
      () => loadComments(false));

    // 全局快捷键
    document.addEventListener('keydown', (e) => {
      if (panelOpen || pluginModalOpen || siteSheetOpen || searchPanelOpen || profilePanelOpen || historyPanelOpen || loginPanelOpen || authExpiredDialogOpen) return;
      if (e.key === 'z' || e.key === 'Z') {
        // 点赞当前视频
        const slide = swiperWrapper.querySelector(`.swiper-slide[data-index="${activeIndex}"]`);
        if (slide) {
          const likeBtn = slide.querySelector('.btn-like');
          if (likeBtn) likeBtn.click();
        }
      }
      if (e.key === 'x' || e.key === 'X') {
        // 打开评论
        openCommentPanel(activeIndex);
      }
      if (e.key === ' ' || e.key === 'Space') {
        // 播放/暂停
        e.preventDefault();
        const slide = swiperWrapper.querySelector(`.swiper-slide[data-index="${activeIndex}"]`);
        if (slide) {
          const vid = slide.querySelector('video');
          if (vid) {
            const hint = slide.querySelector('.play-toggle-hint');
            ensureVideoInitialized(vid).then(() => {
              if (vid.paused) {
                vid.play().catch(() => {});
                updatePlayToggleHint(hint, false);
              } else {
                vid.pause();
                updatePlayToggleHint(hint, true);
              }
            });
          }
        }
      }
    });

    // 桌面端「继续下滑」检测（touchStart/touchEnd 不覆盖鼠标滚轮与键盘）：
    // 滚轮向下 / 方向键、PageDown 触发下一个 且已停在最后一个时，提示已经到底
    const isTypingTarget = (e) => {
      const t = e.target;
      return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    swiperWrapper.addEventListener('wheel', (e) => {
      if (e.deltaY <= 0) return;
      const sw = window.mySwiper;
      if (sw && sw.isEnd) showReachEndTip();
    }, { passive: true });
    document.addEventListener('keydown', (e) => {
      if (isTypingTarget(e)) return;
      if (e.key !== 'ArrowDown' && e.key !== 'PageDown') return;
      const sw = window.mySwiper;
      if (sw && sw.isEnd) showReachEndTip();
    });

    // ========== 全屏状态监听：区分视频全屏/网页全屏，控制Swiper和UI ==========
    document.addEventListener('fullscreenchange', () => {
      const fsEl = document.fullscreenElement;
      const swiper = window.mySwiper;
      const video = document.querySelector('.swiper-slide-active video');

      if (!fsEl) {
        // 🔴 退出全屏（ESC或浏览器手势）→ 重置所有状态
        isImmersive = false;
        document.body.classList.remove('video-fullscreen');
        if (swiper) swiper.enable();
        if (screen.orientation?.unlock) {
          screen.orientation.unlock();
        }
      } else if (fsEl === document.documentElement) {
        // 🟡 进入/处于网页全屏（但此处只处理进入，切换由toggle控制）
        // 注意：此分支也会在toggle调用时触发，但toggle已经处理了UI和方向，此处只做补充
        // 确保Swiper启用（防止外部进入时Swiper被禁用）
        if (swiper) swiper.enable();
        // 如果进入时isImmersive为true（极少情况），这里可做修复，但toggle会保证一致性
        // 为防止意外，可强制同步状态（但不覆盖用户主动切换）
      }
      // 无需处理视频全屏，因为已废弃
    });

  }

  /**
   * 读取当前启用插件的 config 声明
   * 插件声明方式：registerShortVideoPlugin({ ..., config: {
   *   maxVideos, preloadThreshold, preloadCount,
   *   categories, defaultCategory, storageTime
   * }})
   */
  function getActivePluginConfig() {
    const p = activePlugin;
    if (p && p.config && typeof p.config === 'object' && !Array.isArray(p.config)) {
      return p.config;
    }
    return {};
  }

  /**
   * 应用插件 config 中的非分类配置（切换插件时复用）；
   * 分类不走这里（涉及存储结构重建，由 refreshCategoriesFromPlugin / initCustomConfig 处理）
   */
  function applyPluginConfig() {
    const cfg = getActivePluginConfig();
    if (cfg.maxVideos !== undefined) MAX_VIDEOS = parseInt(cfg.maxVideos, 10) || MAX_VIDEOS;
    if (cfg.preloadThreshold !== undefined) PRELOAD_THRESHOLD = parseInt(cfg.preloadThreshold, 10) || PRELOAD_THRESHOLD;
    if (cfg.preloadCount !== undefined) PRELOAD_COUNT = parseInt(cfg.preloadCount, 10) || PRELOAD_COUNT;
    if (cfg.storageTime !== undefined) STORAGE_TIME = parseInt(cfg.storageTime, 10) || 0;
  }

  /**
   * 启动时应用插件 config 的数值配置（maxVideos/preload/storageTime）。
   * 分类与默认分类不走这里：分类由 getCategories 提供、
   * 在 refreshCategoriesFromPlugin 装配时一并处理 defaultCategory。
   * 须在 initPlugins() 之后调用（依赖 activePlugin）。
   */
  function initCustomConfig() {
    applyPluginConfig();
  }

  // ============================================================
  //  第十五部分：启动应用
  // ============================================================
  // 获取 DOM 引用
  const swiperWrapper = document.querySelector('.swiper-wrapper');
  const panel = document.getElementById('commentPanel');
  const overlay = document.getElementById('panelOverlay');
  const commentList = document.getElementById('commentList');
  const commentInput = document.getElementById('commentInput');
  const sendBtn = document.getElementById('sendCommentBtn');
  const closePanelBtn = document.getElementById('closePanelBtn');
  const commentCountSpan = document.getElementById('commentCount');
  const loadingMore = document.getElementById('loadingMore');
  const globalLoader = document.getElementById('global-loader');

  try {

    // 0. 加载已安装插件并选择当前插件（其 config 供 initCustomConfig 读取，
    //    不触发 setActivePlugin 重载路径，可安全前置）
    initPlugins();

    // 0.1 应用插件 config 数值配置（maxVideos/preload/storageTime）
    initCustomConfig();

    // 0.2 加载历史记录（浏览/喜欢/收藏，与分类无关）
    loadHistoryData();

    // 1. 初始化与分类无关的 UI
    initPluginUI();
    initSearchAndProfileUI();
    initHistoryUI();
    bindEvents();

    // 2. CATEGORIES 初始为空：从插件 getCategories 拉取分类并装配
    //    （存储结构/标签栏/挂载数据在 refreshCategoriesFromPlugin 内重建），
    //    就绪后再构建依赖分类的 UI 并加载首屏数据
    Promise.resolve(refreshCategoriesFromPlugin()).then(function() {
      // 2.1 渲染 slide 容器（此时 videoData 已挂载，可能为空）
      renderAllSlides();

      // 2.2 初始化 Swiper
      initSwiper();

      // 2.3 初始化分类 UI
      initCategoryUI();

      // 2.4 加载初始视频（异步，首屏）
      if (videoData.length === 0)
        loadMoreVideos();

      printlog('🚀 启动完成，当前分类：' + currentCategory + '，视频数：' + videoData.length);
    }).catch(function(e) {
      printlog('加载插件分类失败：' + e.message);
    });

  } catch (err) {
    printlog(err.message)
  }

