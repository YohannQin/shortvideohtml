  // ============================================================
  //  第一部分：配置与常量
  // ============================================================
  let MAX_VIDEOS = 10; // 最多保留的视频数量（循环队列）
  let PRELOAD_THRESHOLD = 5; // 距离末尾多少时触发加载更多
  let PRELOAD_COUNT = 2; // 预加载后续视频个数
  const PRELOAD_DELAY = 300; // 预加载延迟（毫秒）

  /**
   * 统一日志输出（console.log）
   * @param {*} msg 日志内容
   */
  function printlog(msg) {
    console.log(msg);
  }

  /**
   * 轻量提示气泡（替代 alert，不打断交互）
   * @param {string} msg 提示文字
   */
  let toastTimer = null;

  function showToast(msg) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  /** 是否运行在宿主 App 容器内（Android 平台或 WebView 标记，UA 被宿主改写时也能命中 Android） */
  function isHostWebView() {
    const ua = navigator.userAgent || '';
    return /Android/i.test(ua) || /;\s*wv\b/i.test(ua);
  }

  /** 复制文本到剪贴板（优先异步 API，失败退回 textarea + execCommand） */
  async function copyText(text) {
    // Android WebView 内 navigator.clipboard.writeText 会导致渲染进程被杀
    //（RESULT_CODE_KILLED_BAD_MESSAGE，宿主白屏/闪退），宿主容器内跳过异步剪贴板 API
    if (!isHostWebView()) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        printlog('clipboard.writeText 失败：' + e.message);
      }
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  /**
   * 分享视频：复制「标题 + 视频播放地址」到剪贴板
   * （宿主容器内 navigator.share 会导致渲染进程被杀——RESULT_CODE_KILLED_BAD_MESSAGE，
   *   系统分享已整体移除，分享即复制）
   * @returns {Promise<boolean>} true=已复制；false=复制失败
   */
  async function shareVideo(video) {
    // 播放地址可能尚未解析（插件 getVideoMedia 惰性获取），先确保拿到 src/hlsSrc
    if (video && !video._mediaResolved) {
      await resolveVideoMedia(video);
    }
    const url = (video && (video.src || video.hlsSrc)) || location.href;
    const title = (video && video.title) || '';
    const text = (title ? title + ' ' : '') + url;
    const ok = await copyText(text);
    showToast(ok ? '已复制：' + text : '复制失败，请手动复制：' + text);
    return ok;
  }

  // ============================================================
  //  第二部分：分类定义
  // ============================================================
  // 分类初始为空，由插件 getCategories 提供（refreshCategoriesFromPlugin 统一装配）
  let CATEGORIES = [];
  // 插件未提供分类时的最小回退（占位单分类，保证页面可用）
  const FALLBACK_CATEGORIES = [{
    key: 'recommend',
    name: '推荐'
  }];

  let currentCategory = ''; // 当前选中的分类（分类装配完成后才有值）

  // ============================================================
  //  第三部分：数据存储（按分类隔离）
  // ============================================================
  let categoryStorage = {};

  // 数据持久化：统一使用浏览器 localStorage（宿主 source/cache 未实现）
  let STORAGE_TIME = 0; // 分类缓存过期时间（小时），0 = 不过期

  function dataGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function dataPut(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      printlog('本地存储写入失败：' + e.message);
    }
  }

  function dataRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {}
  }

  function getDateDiffHours(base) {
    const now = Date.now()
    return ((now - base) / (1000 * 60 * 60)).toFixed(1)
  }

  function categoryStorageCacheGet() {
    let data = null;
    let dataStr = dataGet('category-data')
    if (!dataStr) {
      return null
    }

    try {
      data = JSON.parse(dataStr)
      if (data.saveTime && STORAGE_TIME && getDateDiffHours(data.saveTime) > STORAGE_TIME) {
        return null
      }
    } catch (err) {
      printlog(err.message)
      return null
    }

    return data
  }

  function categoryStorageCachePut() {
    categoryStorage['saveTime'] = Date.now()
    let dataStr = JSON.stringify(categoryStorage)

    dataPut('category-data', dataStr)
  }

  /**
   * 用 updates 更新 base，只更新 base 中已有的 key，直接修改原对象
   * @param {Object} base - 原始对象（会被修改）
   * @param {Object} updates - 新数据对象
   * @returns {Object} 返回修改后的 base
   */

  function mergeKeepKeysMutate(base, updates) {
    if (!updates) return base;

    for (const key of Object.keys(base)) {
      if (Object.prototype.hasOwnProperty.call(updates, key)) {
        base[key] = updates[key];
      }
    }
    return base;
  }
  /**
   * 初始化所有分类的存储结构（数据为空，待后续动态加载）
   */
  function initCategoryStorage() {

    CATEGORIES.forEach(cat => {
      categoryStorage[cat.key] = {
        videoData: [], // 视频元数据列表
        likeStates: [], // 点赞状态（{ liked, count }）
        commentsData: [], // 评论列表（每个视频一个数组）
        favStates: [], // 收藏数（每个视频一个数字）
        favActiveStates: [], // 收藏选中态（每个视频一个布尔）
        shareCounts: [], // 分享数（每个视频一个数字）
        loadCounter: 0, // 该分类的加载计数器（用于生成唯一ID）
        activeIndex: 0, // 最后播放的 slide 索引
        hasMore: true // 是否还有更多数据（插件可返回）
      };
    });

    const cacheData = categoryStorageCacheGet();
    categoryStorage = mergeKeepKeysMutate(categoryStorage, cacheData)

    // 兼容旧缓存：favActiveStates 是后加字段，补齐/裁剪到与视频列表等长
    Object.keys(categoryStorage).forEach(key => {
      if (key === 'saveTime') return;
      const store = categoryStorage[key];
      if (!store || typeof store !== 'object' || !Array.isArray(store.videoData)) return;
      if (!Array.isArray(store.favActiveStates)) store.favActiveStates = [];
      while (store.favActiveStates.length < store.videoData.length) store.favActiveStates.push(false);
      if (store.favActiveStates.length > store.videoData.length) store.favActiveStates.length = store.videoData.length;
    });
  }

  // 当前分类的数据引用（全局变量，便于快速访问）
  let videoData = [];
  let likeStates = [];
  let commentsData = [];
  let favStates = [];
  let favActiveStates = [];
  let shareCounts = [];
  let loadCounter = 0;
  let activeIndex = 0;

  /**
   * 挂载当前分类的数据到全局变量
   */

  function mountCurrentCategoryData() {
    const data = categoryStorage[currentCategory];
    if (!data) return;
    videoData = data.videoData;
    likeStates = data.likeStates;
    commentsData = data.commentsData;
    favStates = data.favStates;
    favActiveStates = data.favActiveStates || [];
    shareCounts = data.shareCounts;
    loadCounter = data.loadCounter || 0;
    activeIndex = data.activeIndex || 0;
    // 重置 slide 上下文数组（与当前数据对齐）
    slideContexts = [];
  }

  /**
   * 保存当前分类的数据（包括 activeIndex）到存储
   */
  function saveCurrentCategoryData() {
    if (categoryStorage[currentCategory]) {
      const store = categoryStorage[currentCategory];
      store.videoData = videoData;
      store.likeStates = likeStates;
      store.commentsData = commentsData;
      store.favStates = favStates;
      store.favActiveStates = favActiveStates;
      store.shareCounts = shareCounts;
      store.loadCounter = loadCounter;
      // 从 Swiper 实例获取当前索引
      if (window.mySwiper) {
        store.activeIndex = window.mySwiper.activeIndex;
      } else {
        store.activeIndex = activeIndex;
      }
    }
  }

  // ============================================================
  //  第四部分：辅助函数
  // ============================================================
  function formatTime(seconds) {
    if (isNaN(seconds) || !isFinite(seconds)) return '00:00';
    const total = Math.floor(seconds);
    const hours = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  // ============================================================
  //  第四部分补充：插件系统
  //  插件为 .js 文件，通过 registerShortVideoPlugin({...}) 注册
  //  约定方法：
  //    getVideoList(params)  -> 数组 | { list, hasMore } | JSON 字符串 | Promise
  //    getVideoMedia(video)  -> 地址字符串 | { src, hlsSrc } | JSON 字符串 | Promise
  //    getVideoInfo(video)   -> 更新对象 | JSON 字符串 | Promise（可选）
  //    match                 -> 字符串/正则/数组/函数，用于按当前页面 URL 自动匹配
  // ============================================================
  const PLUGIN_MANIFEST_KEY = 'plugin-manifest';
  const PLUGIN_ACTIVE_KEY = 'plugin-active';
  const PLUGIN_CODE_PREFIX = 'plugin-code:';
  const PLUGIN_SITE_PREFIX = 'plugin-site:';
  const PLUGIN_SOURCE_PREFIX = 'plugin-source:';
  const PLUGIN_SHEET_VISIBLE_PREFIX = 'plugin-sheet:';
  const PLUGIN_AUTH_PREFIX = 'plugin-auth:';
  const PLUGIN_AUTH_TIME_PREFIX = 'plugin-auth-time:';
  const PLUGIN_AUTH_USER_PREFIX = 'plugin-auth-user:';

  let pluginRegistry = {}; // name -> 插件定义
  let pluginManifest = []; // 已安装插件名列表（含内置）
  let activePlugin = null; // 当前启用的插件对象
  let activePluginName = null; // 当前启用的插件名
  let expiredAuthNames = {}; // name -> true（会话内标记登录已过期）
  let autoLoginPromises = {}; // name -> in-flight Promise（并发去重）

  // 插件存储：统一使用浏览器 localStorage（键前缀 sv_）
  function pluginStorageGet(key) {
    return dataGet('sv_' + key);
  }

  function pluginStoragePut(key, value) {
    dataPut('sv_' + key, value);
  }

  function pluginStorageRemove(key) {
    dataRemove('sv_' + key);
  }

  function registerShortVideoPlugin(def) {
    if (!def || typeof def !== 'object' || !def.name) {
      throw new Error('插件格式错误：缺少 name');
    }
    const name = String(def.name);
    const plugin = Object.assign({}, pluginRegistry[name] || {}, def);
    // 支持 siteUrl / url 指定站源网址
    if (!plugin.siteUrl && (def.siteUrl || def.url)) plugin.siteUrl = String(def.siteUrl || def.url);
    pluginRegistry[name] = plugin;
    return plugin;
  }
  // 暴露给插件文件调用
  window.registerShortVideoPlugin = registerShortVideoPlugin;

  /**
   * 执行插件代码并捕获注册结果
   * 支持两种写法：
   *   1) registerShortVideoPlugin({...})
   *   2) window.__SHORTVIDEO_PLUGIN__ = {...}
   */
  function evaluatePluginCode(code) {
    let captured = null;
    const register = (def) => {
      captured = registerShortVideoPlugin(def);
      return captured;
    };
    // eslint-disable-next-line no-new-func
    const runner = new Function('registerShortVideoPlugin', 'window', 'console', code + '\n;return window.__SHORTVIDEO_PLUGIN__ || null;');
    const exported = runner(register, window, console);
    if (!captured && exported && exported.name) {
      captured = registerShortVideoPlugin(exported);
    }
    if (!captured) {
      throw new Error('插件未调用 registerShortVideoPlugin，也未设置 window.__SHORTVIDEO_PLUGIN__');
    }
    return captured;
  }

  function getPluginTitle(plugin) {
    return (plugin && (plugin.title || plugin.name)) || '未命名插件';
  }

  /** 站源网址：插件注册的 siteUrl（可被设置页覆盖） */
  function getPluginSiteUrl(name) {
    const key = name || activePluginName;
    const p = key ? pluginRegistry[key] : null;
    if (!p) return '';
    return p.siteUrl ? String(p.siteUrl) : '';
  }

  /** 实际传给插件的 siteUrl：插件站源网址，缺省用当前页面地址 */
  function getActiveSiteUrl() {
    const url = getPluginSiteUrl(activePluginName);
    return url || location.href;
  }

  /** 保存插件站源网址（设置页） */
  function savePluginSiteUrl(name, url) {
    const p = pluginRegistry[name];
    if (!p) return;
    const v = String(url || '').trim();
    const old = p.siteUrl || '';
    if (v) pluginStoragePut(PLUGIN_SITE_PREFIX + name, v);
    else pluginStorageRemove(PLUGIN_SITE_PREFIX + name);
    p.siteUrl = v;
    if (pluginSiteEl && name === activePluginName) {
      pluginSiteEl.textContent = v || location.href;
    }
    showPluginMsg(v ? '已保存站源网址：' + v : '已清除站源网址');
    if (v !== old && name === activePluginName) resetAndReloadForPlugin();
  }

  // ---------- 插件登录态（凭据托管 / 过期检测 / 自动登录） ----------

  /** 登录过期约定：插件抛出以 AUTH_EXPIRED 开头的错误 */
  function isAuthExpired(err) {
    if (!err) return false;
    return String(err.message || err).indexOf('AUTH_EXPIRED') === 0;
  }

  /** 读取插件已保存的登录凭据 */
  function getPluginAuth(name) {
    const key = name || activePluginName;
    if (!key) return '';
    const v = pluginStorageGet(PLUGIN_AUTH_PREFIX + key);
    return (v === null || v === undefined) ? '' : String(v);
  }

  function getPluginAuthTime(name) {
    const key = name || activePluginName;
    if (!key) return 0;
    const t = parseInt(pluginStorageGet(PLUGIN_AUTH_TIME_PREFIX + key), 10);
    return isNaN(t) ? 0 : t;
  }

  /** 保存/清除插件凭据（清除传空串），同时记录登录时间并刷新卡片状态 */
  function setPluginAuth(name, auth) {
    const key = name || activePluginName;
    if (!key) return;
    const v = (auth === undefined || auth === null) ? '' : String(auth);
    if (v) {
      pluginStoragePut(PLUGIN_AUTH_PREFIX + key, v);
      pluginStoragePut(PLUGIN_AUTH_TIME_PREFIX + key, String(Date.now()));
    } else {
      pluginStorageRemove(PLUGIN_AUTH_PREFIX + key);
      pluginStorageRemove(PLUGIN_AUTH_TIME_PREFIX + key);
    }
    delete expiredAuthNames[key];
    renderPluginList();
  }

  function clearPluginAuth(name) {
    setPluginAuth(name, '');
  }

  /** 卡片登录状态文案：已过期 / 已登录 时间 / 未登录 */
  function getAuthStateText(name) {
    const key = name || activePluginName;
    if (!key) return '';
    if (expiredAuthNames[key]) return '已过期';
    if (!getPluginAuth(key)) return '未登录';
    const t = getPluginAuthTime(key);
    const d = new Date(t || Date.now());
    const pad = (x) => String(x).padStart(2, '0');
    return '已登录 ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /** 标记登录过期并弹出重登对话框 */
  function markAuthExpired(name) {
    const key = name || activePluginName;
    if (!key || expiredAuthNames[key]) return;
    expiredAuthNames[key] = true;
    renderPluginList();
    showAuthExpiredDialog(key);
  }

  /** 打开外部页面 */
  function openExternalUrl(url) {
    try {
      window.open(url, '_blank');
    } catch (e) {
      printlog('打开登录页失败：' + e.message);
    }
  }

  /** 传给插件登录相关接口的 ctx */
  function buildAuthCtx(name) {
    const key = name || activePluginName;
    return {
      getAuth: function() {
        return getPluginAuth(key);
      },
      saveAuth: function(v) {
        setPluginAuth(key, v);
      },
      clearAuth: function() {
        clearPluginAuth(key);
      },
      close: function() {
        closePluginLoginPanel();
      },
      openUrl: openExternalUrl
    };
  }

  /** 自动登录：in-flight Promise 复用，并发过期只触发一次刷新 */
  function ensureAutoLogin(name) {
    const key = name || activePluginName;
    const p = key ? pluginRegistry[key] : null;
    if (!p || typeof p.autoLogin !== 'function' || key !== activePluginName) {
      return Promise.resolve(false);
    }
    if (!autoLoginPromises[key]) {
      autoLoginPromises[key] = (async () => {
        try {
          const r = await invokePlugin('autoLogin', buildAuthCtx(key));
          printlog('自动登录：' + (r ? '成功' : '失败'));
          return !!r;
        } catch (e) {
          printlog('自动登录异常：' + e.message);
          return false;
        } finally {
          delete autoLoginPromises[key];
        }
      })();
    }
    return autoLoginPromises[key];
  }

  /** 给接口参数注入当前插件凭据（params.auth） */
  function withAuthParams(params) {
    if (!params || typeof params !== 'object') return params;
    const p = Object.assign({}, params);
    p.auth = getPluginAuth(activePluginName);
    return p;
  }

  /** 调当前插件接口：auth 注入 + AUTH_EXPIRED 自动登录后重试一次 */
  async function callPluginWithAuthRetry(method, params) {
    try {
      const r = await invokePlugin(method, withAuthParams(params));
      if (r !== null && r !== undefined) return r;
    } catch (e) {
      if (isAuthExpired(e)) {
        const ok = await ensureAutoLogin(activePluginName);
        if (ok) {
          const r2 = await invokePlugin(method, withAuthParams(params));
          if (r2 !== null && r2 !== undefined) return r2;
        } else {
          markAuthExpired(activePluginName);
        }
      }
      throw e;
    }
    return null;
  }

  /** 主动探测登录态（启动/启用插件时）：checkAuth 返回 false 或抛 AUTH_EXPIRED 视为过期 */
  function runAuthCheck(name) {
    const key = name || activePluginName;
    const p = key ? pluginRegistry[key] : null;
    if (!p || typeof p.checkAuth !== 'function' || key !== activePluginName) return;
    const auth = getPluginAuth(key);
    if (!auth) return;
    invokePlugin('checkAuth', withAuthParams({
        siteUrl: getActiveSiteUrl()
      }))
      .then(function(r) {
        if (r === false) return handleAuthCheckFail(key);
      })
      .catch(function(e) {
        if (isAuthExpired(e)) return handleAuthCheckFail(key);
        printlog('checkAuth 网络异常（不改登录态）：' + e.message);
      });
  }

  async function handleAuthCheckFail(key) {
    const ok = await ensureAutoLogin(key);
    if (!ok) markAuthExpired(key);
  }

  // ---------- 插件自定义分类（getCategories） ----------

  /** 归一化插件返回的分类：元素支持 {key,name} 或字符串，key 去重 */
  function normalizeCategories(list) {
    const seen = {};
    const cats = [];
    list.forEach((c, i) => {
      let key = '',
        name = '';
      if (typeof c === 'string') {
        key = c;
        name = c;
      } else if (c && typeof c === 'object') {
        key = (c.key !== undefined && c.key !== null) ? String(c.key) : '';
        name = (c.name !== undefined && c.name !== null) ? String(c.name) : key;
      }
      if (!key) key = 'cat-' + i;
      if (!name) name = key;
      if (seen[key]) return;
      seen[key] = true;
      cats.push({
        key: key,
        name: name
      });
    });
    return cats;
  }

  function categoriesSame(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].key !== b[i].key || a[i].name !== b[i].name) return false;
    }
    return true;
  }

  /**
   * 从当前插件拉取分类列表（getCategories）并完成装配；分类的唯一来源。
   * 插件未实现/返回为空/失败时回退占位单分类（FALLBACK_CATEGORIES），保证页面可用。
   * 分类发生变化时重建存储结构、标签栏并清空 slide 容器，返回 true；无变化返回 false。
   */
  async function refreshCategoriesFromPlugin() {
    const p = activePlugin;
    let cats = null;
    if (p && typeof p.getCategories === 'function') {
      try {
        let r = await callPluginWithAuthRetry('getCategories', {
          siteUrl: getActiveSiteUrl()
        });
        if (typeof r === 'string') {
          try {
            r = JSON.parse(r);
          } catch (e) {}
        }
        if (Array.isArray(r) && r.length) cats = normalizeCategories(r);
      } catch (e) {
        printlog('获取插件分类失败：' + e.message);
      }
    }
    // 回退链：getCategories 结果 → 占位单分类（CATEGORIES 初始为空，由本函数装配）
    const next = (cats && cats.length) ? cats : FALLBACK_CATEGORIES.map(c => ({ key: c.key, name: c.name }));
    if (categoriesSame(next, CATEGORIES)) return false;

    printlog('分类更新：' + next.map(c => c.key).join(','));
    CATEGORIES = next;
    // 当前分类选择优先级：仍在列表内的当前分类 → 插件 config.defaultCategory → 第一个
    if (!CATEGORIES.some(c => c.key === currentCategory)) {
      const defCat = getActivePluginConfig().defaultCategory;
      currentCategory = (defCat !== undefined && CATEGORIES.some(c => c && c.key === defCat)) ?
        defCat : CATEGORIES[0].key;
    }

    // 重建存储/标签/挂载数据，并清空 slide 容器（与 resetAndReloadForPlugin 一致的清理）
    initCategoryStorage();
    renderCategoryTabs();
    resetFeedState(); // 作废在途请求并退出搜索/用户来源模式
    mountCurrentCategoryData();
    activeIndex = 0;
    clearSlideContainer(); // 销毁 HLS 实例后清空 DOM 与 slideContexts
    if (window.mySwiper) window.mySwiper.update();
    return true;
  }

  /** 判断插件是否匹配当前页面 */
  function pluginMatches(plugin, url) {
    const m = plugin && plugin.match;
    if (!m) return false;
    if (typeof m === 'function') {
      try {
        return !!m(url);
      } catch (e) {
        return false;
      }
    }
    if (typeof m === 'string') return url.indexOf(m) !== -1;
    if (Array.isArray(m)) {
      return m.some(item => {
        if (typeof item === 'string') return url.indexOf(item) !== -1;
        if (item instanceof RegExp) return item.test(url);
        return false;
      });
    }
    return false;
  }

  /** 统一调用插件方法，兼容同步返回与 Promise，自动解析 JSON 字符串 */
  async function invokePlugin(method, ...args) {
    if (!activePlugin || typeof activePlugin[method] !== 'function') return null;
    let ret = activePlugin[method](...args);
    if (ret && typeof ret.then === 'function') ret = await ret;
    if (typeof ret === 'string') {
      const s = ret.trim();
      if (s && (s.charAt(0) === '{' || s.charAt(0) === '[')) {
        try {
          return JSON.parse(s);
        } catch (e) {}
      }
    }
    return ret;
  }

  /** 通用确认弹窗：message 提示文字，onOk 继续回调，onCancel 取消回调 */
  function confirmDialog(message, onOk, onCancel) {
    const mask = document.createElement('div');
    mask.className = 'confirm-mask';
    const box = document.createElement('div');
    box.className = 'confirm-box';
    const msg = document.createElement('div');
    msg.className = 'confirm-msg';
    msg.textContent = message;
    const row = document.createElement('div');
    row.className = 'confirm-row';
    const closeMask = () => mask.remove();
    const btnCancel = document.createElement('button');
    btnCancel.className = 'confirm-btn';
    btnCancel.textContent = '取消';
    btnCancel.addEventListener('click', () => {
      closeMask();
      if (onCancel) onCancel();
    });
    const btnOk = document.createElement('button');
    btnOk.className = 'confirm-btn primary';
    btnOk.textContent = '继续';
    btnOk.addEventListener('click', () => {
      closeMask();
      if (onOk) onOk();
    });
    row.append(btnCancel, btnOk);
    box.append(msg, row);
    mask.append(box);
    document.body.append(mask);
  }

  /**
   * 版本比较（按 . 分段数值比较，缺失段按 0）
   * 数值段全等视为同版本（如 2.0 与 2）；双方均无数字时按字符串比较
   * @returns {number} -1 表示 a<b，0 相等，1 表示 a>b
   */
  function compareVersions(a, b) {
    const sa = String(a === undefined || a === null ? '' : a).trim();
    const sb = String(b === undefined || b === null ? '' : b).trim();
    if (sa === sb) return 0;
    const pa = (sa.match(/\d+/g) || []).map(Number);
    const pb = (sb.match(/\d+/g) || []).map(Number);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const na = pa[i] || 0;
      const nb = pb[i] || 0;
      if (na !== nb) return na < nb ? -1 : 1;
    }
    if (pa.length || pb.length) return 0; // 数值段全等（如 2.0 与 2、1.0.0 与 1.0.0-beta）
    return sa < sb ? -1 : (sa > sb ? 1 : 0); // 双方均无数字（如 beta/alpha）才按字符串
  }

  /** 预检插件代码：在临时注册表中执行，获取定义而不污染真实注册表 */
  function peekPluginDef(code) {
    const realRegistry = pluginRegistry;
    pluginRegistry = {};
    try {
      return evaluatePluginCode(code);
    } finally {
      pluginRegistry = realRegistry;
    }
  }

  /** 从代码安装（覆盖同 name）；低版本/同版本安装弹窗确认（options.force 跳过确认） */
  function installPlugin(code, options) {
    options = options || {};
    if (!code || !String(code).trim()) throw new Error('插件代码为空');

    // 预检：低版本/同版本覆盖需用户确认
    const next = peekPluginDef(String(code));
    const prev = pluginRegistry[next.name];
    if (prev && !options.force && compareVersions(next.version, prev.version) <= 0) {
      const same = compareVersions(next.version, prev.version) === 0;
      confirmDialog(
        '已安装「' + getPluginTitle(prev) + '」v' + (prev.version || '0') +
        '，本次安装为 v' + (next.version || '0') +
        (same ? '（版本相同）' : '（版本较低）') + '，是否继续覆盖安装？',
        function() {
          installPlugin(code, (options && options.source) ? { force: true, source: options.source } : { force: true });
        },
        function() {
          showPluginMsg('已取消安装');
        }
      );
      return null;
    }

    const plugin = evaluatePluginCode(String(code));
    // 保留设置页已保存的站源网址覆盖
    const savedSite = pluginStorageGet(PLUGIN_SITE_PREFIX + plugin.name);
    if (savedSite !== null && savedSite !== undefined && String(savedSite).trim()) {
      plugin.siteUrl = String(savedSite).trim();
    }
    if (!pluginManifest.includes(plugin.name)) {
      pluginManifest.push(plugin.name);
    }
    pluginStoragePut(PLUGIN_CODE_PREFIX + plugin.name, String(code));
    // 记录安装来源（URL 安装显示网址，本地安装显示文件路径），重装未提供来源时保留旧记录
    if (options && options.source) {
      pluginStoragePut(PLUGIN_SOURCE_PREFIX + plugin.name, String(options.source));
    }
    pluginStoragePut(PLUGIN_MANIFEST_KEY, JSON.stringify(pluginManifest));
    renderPluginList();
    renderSiteSheetList();
    if (!activePluginName) {
      setActivePlugin(plugin.name);
    } else {
      showPluginMsg('已安装：' + getPluginTitle(plugin));
    }
    printlog('插件已安装：' + plugin.name);
    return plugin;
  }

  function uninstallPlugin(name) {
    delete pluginRegistry[name];
    pluginManifest = pluginManifest.filter(n => n !== name);
    pluginStorageRemove(PLUGIN_CODE_PREFIX + name);
    pluginStorageRemove(PLUGIN_SITE_PREFIX + name);
    pluginStorageRemove(PLUGIN_SOURCE_PREFIX + name);
    pluginStorageRemove(PLUGIN_SHEET_VISIBLE_PREFIX + name);
    pluginStorageRemove(PLUGIN_AUTH_PREFIX + name);
    pluginStorageRemove(PLUGIN_AUTH_TIME_PREFIX + name);
    pluginStorageRemove(PLUGIN_AUTH_USER_PREFIX + name);
    delete expiredAuthNames[name];
    pluginStoragePut(PLUGIN_MANIFEST_KEY, JSON.stringify(pluginManifest));
    if (activePluginName === name) {
      // 卸载的是当前插件：切换到剩余的第一个已安装插件，无插件则停用
      setActivePlugin(pluginManifest.length ? pluginManifest[0] : null);
    } else {
      renderPluginList();
      renderActivePluginLabel();
      showPluginMsg('已卸载：' + name);
    }
  }

  /** 启用插件并重置数据重新加载 */
  function setActivePlugin(name) {
    if (name && !pluginRegistry[name]) throw new Error('插件不存在：' + name);
    const changed = activePluginName !== name;
    activePluginName = name || null;
    activePlugin = name ? pluginRegistry[name] : null;
    pluginStoragePut(PLUGIN_ACTIVE_KEY, name || '');
    renderPluginList();
    renderActivePluginLabel();
    if (changed) {
      // 先应用插件 config（maxVideos/preload 参数/缓存时长），再刷新插件分类（getCategories 可能改变分类结构），最后清空重载
      applyPluginConfig();
      Promise.resolve(refreshCategoriesFromPlugin()).catch(function() {}).then(function() {
        resetAndReloadForPlugin();
        showPluginMsg('已启用：' + getPluginTitle(activePlugin));
        runAuthCheck(activePluginName);
      });
    }
  }

  /** 清空分类存储（onlyCurrent=true 时只清当前分类） */
  function resetCategoryStores(onlyCurrent) {
    const keys = onlyCurrent ? [currentCategory] : Object.keys(categoryStorage);
    keys.forEach(key => {
      if (key === 'saveTime') return;
      const store = categoryStorage[key];
      if (!store || typeof store !== 'object' || !Array.isArray(store.videoData)) return;
      store.videoData = [];
      store.likeStates = [];
      store.commentsData = [];
      store.favStates = [];
      store.favActiveStates = [];
      store.shareCounts = [];
      store.loadCounter = 0;
      store.activeIndex = 0;
      store.hasMore = true;
    });
  }

  /**
   * 清空分类数据并重新加载
   * @param {boolean} onlyCurrent true=只清当前分类（长按刷新）；false=清全部分类（切换插件）
   */
  function resetAndReloadFeed(onlyCurrent) {
    pauseAllVideos();
    resetFeedState();
    resetCategoryStores(onlyCurrent);
    mountCurrentCategoryData();
    clearSlideContainer();
    if (window.mySwiper) window.mySwiper.update();
    activeIndex = 0;
    loadMoreVideos(true);
  }

  /** 切换插件后清空所有分类数据并重新加载 */
  function resetAndReloadForPlugin() {
    resetAndReloadFeed(false);
  }

  /** 启动时加载已安装插件并选择当前插件 */
  function initPlugins() {
    pluginManifest = [];
    const rawManifest = pluginStorageGet(PLUGIN_MANIFEST_KEY);
    if (rawManifest) {
      try {
        JSON.parse(rawManifest).forEach(name => {
          if (name && !pluginManifest.includes(name)) pluginManifest.push(name);
        });
      } catch (e) {
        printlog('插件清单解析失败：' + e.message);
      }
    }

    pluginManifest.forEach(name => {
      const code = pluginStorageGet(PLUGIN_CODE_PREFIX + name);
      if (!code) return;
      try {
        evaluatePluginCode(code);
      } catch (e) {
        printlog('插件加载失败 ' + name + '：' + e.message);
      }
    });

    // 清理清单中的陈旧条目（无对应代码/注册的，如已移除的内置演示）
    pluginManifest = pluginManifest.filter(name => pluginRegistry[name]);
    pluginStoragePut(PLUGIN_MANIFEST_KEY, JSON.stringify(pluginManifest));

    // 应用设置页保存的站源网址（覆盖插件内注册的 siteUrl）
    Object.keys(pluginRegistry).forEach(name => {
      const savedSite = pluginStorageGet(PLUGIN_SITE_PREFIX + name);
      if (savedSite !== null && savedSite !== undefined && String(savedSite).trim()) {
        pluginRegistry[name].siteUrl = String(savedSite).trim();
      }
    });

    // 选择启用插件：上次启用 > 当前页面匹配
    let saved = pluginStorageGet(PLUGIN_ACTIVE_KEY);
    let target = saved && pluginRegistry[saved] ? saved : null;
    if (!target) {
      for (let i = 0; i < pluginManifest.length; i++) {
        const p = pluginRegistry[pluginManifest[i]];
        if (p && pluginMatches(p, location.href)) {
          target = pluginManifest[i];
          break;
        }
      }
    }

    activePluginName = target || null;
    activePlugin = target ? pluginRegistry[target] : null;
    if (target) pluginStoragePut(PLUGIN_ACTIVE_KEY, target);
    printlog('当前插件：' + (activePluginName || '无'));
    // 启动时主动探测登录态（插件实现 checkAuth 时）
    runAuthCheck(activePluginName);
  }

  /** 视频字段归一化，兼容插件返回的简化数据 */
  function normalizeVideo(v) {
    if (!v || typeof v !== 'object') return null;
    const video = Object.assign({}, v);
    video.id = (video.id !== undefined && video.id !== null) ? video.id : (Date.now() + Math.random());
    video.tags = Array.isArray(video.tags) ? video.tags : (video.tags ? [String(video.tags)] : []);
    video.comments = Array.isArray(video.comments) ? video.comments : [];
    video.likes = parseInt(video.likes, 10) || 0;
    video.favs = parseInt(video.favs, 10) || 0;
    video.shares = parseInt(video.shares, 10) || 0;
    return video;
  }

  /**
   * 暴露给宿主/外部脚本的插件 API
   *   window.ShortVideoPlugins.register(def)
   *   window.ShortVideoPlugins.install(code, { force })  安装 .js 代码；
   *     同名且版本 <= 已安装版本时弹窗确认（force:true 跳过确认直接覆盖），
   *     冲突等待用户选择期间返回 null
   *   window.ShortVideoPlugins.uninstall(name)
   *   window.ShortVideoPlugins.activate(name)                 启用插件（传 null 停用）
   *   window.ShortVideoPlugins.list() / getActive()
   */
  window.ShortVideoPlugins = {
    register: registerShortVideoPlugin,
    install: installPlugin,
    uninstall: uninstallPlugin,
    activate: setActivePlugin,
    list: function() {
      return pluginManifest.map(function(name) {
        const p = pluginRegistry[name] || {};
        return {
          name: name,
          title: getPluginTitle(p),
          version: p.version || '',
          active: name === activePluginName,
          siteUrl: getPluginSiteUrl(name)
        };
      });
    },
    getActive: function() {
      return activePluginName;
    }
  };

  // ============================================================
  //  第五部分：视频初始化、销毁与预加载
  // ============================================================

  /**
   * 初始化单个视频元素（支持 HLS 与普通 MP4）
   * @param {HTMLVideoElement} videoEl
   * @param {Object} videoObj - 包含 src, startTime 等字段
   * @returns {Hls|null} 若使用 HLS 则返回实例，否则 null
   */
  function initVideo(videoEl, videoObj) {
    const source = videoObj.hlsSrc || videoObj.src;
    const isHLS = videoObj.hlsSrc || (videoObj.src && videoObj.src.toLowerCase().includes('.m3u8'));
    // 自定义起始时间（默认 0.1 秒，避开首帧黑屏）
    const startTime = (videoObj.startTime !== undefined && !isNaN(videoObj.startTime)) ?
      videoObj.startTime :
      0.1;

    printlog(videoObj.title + '：' + source)
    const onLoaded = function() {
      videoEl.removeEventListener('loadedmetadata', onLoaded);
      if (videoEl.duration && !isNaN(videoEl.duration)) {
        videoEl.currentTime = Math.min(startTime, videoEl.duration);
      }
    };

    if (isHLS && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        preload: false
      });
      hls.loadSource(source);
      hls.attachMedia(videoEl);
      videoEl._hls = hls;
      videoEl.addEventListener('loadedmetadata', onLoaded);
      hls.on(Hls.Events.ERROR, (event, data) => {
        if (data.fatal) hls.recoverMediaError();
      });
      return hls;
    }

    // HLS 不可用或普通视频：直接交给原生播放器
    if (isHLS && !videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      printlog('当前环境不支持 HLS 播放：' + (videoObj.title || videoObj.id));
    }
    videoEl.src = source;
    videoEl.load();
    videoEl.addEventListener('loadedmetadata', onLoaded);
    return null;
  }

  /**
   * 获取视频动态信息：由当前插件 getVideoInfo 提供
   * 支持同步返回与 Promise
   */
  async function fetchAndUpdateVideoInfo(videoElement, videoObj) {
    try {
      if (videoObj._hasFetch) return null;

      let res = null;
      if (activePlugin && typeof activePlugin.getVideoInfo === 'function') {
        res = await invokePlugin('getVideoInfo', videoObj);
      }

      if (res && typeof res === 'object') {
        videoObj._hasFetch = true;
        return res;
      }
    } catch (err) {
      printlog('获取视频信息异常：' + err.message);
    }
    return null;
  }

  /**
   * 解析视频媒体地址：优先当前插件 getVideoMedia
   * 支持返回地址字符串 / { src, hlsSrc } / Promise
   * @returns {Promise<boolean>} 是否已获得可播放地址
   */
  async function resolveVideoMedia(videoObj) {
    if (videoObj._mediaResolved) return !!(videoObj.src || videoObj.hlsSrc);

    if (activePlugin && typeof activePlugin.getVideoMedia === 'function') {
      try {
        let media = await invokePlugin('getVideoMedia', videoObj);
        if (typeof media === 'string') media = {
          src: media
        };
        if (media && typeof media === 'object') {
          if (media.src) videoObj.src = media.src;
          if (media.hlsSrc) videoObj.hlsSrc = media.hlsSrc;
          if (media.type) videoObj.type = media.type;
          if (media.poster) videoObj.poster = media.poster;
          if (media.startTime !== undefined) videoObj.startTime = media.startTime;
        }
      } catch (err) {
        printlog('获取视频媒体失败：' + err.message);
      }
    }
    videoObj._mediaResolved = !!(videoObj.src || videoObj.hlsSrc);
    return videoObj._mediaResolved;
  }

  /**
   * 确保视频已初始化（若未初始化则执行 initVideo）
   * 支持异步：先取动态信息，再解析媒体地址，最后初始化播放器
   * @param {HTMLVideoElement} videoElement
   * @returns {Promise<HTMLVideoElement>}
   */
  async function ensureVideoInitialized(videoElement) {
    if (!videoElement) return null;

    const videoObj = videoElement._videoData;
    if (!videoObj) return videoElement;

    // 动态信息刷新：每次就绪前都尝试（内部按 _hasFetch 只成功一次）
    // 注意：必须放在"已初始化"早退之前，否则滑回旧 slide 不再刷新
    const updates = await fetchAndUpdateVideoInfo(videoElement, videoObj);
    if (updates) {
      Object.assign(videoObj, updates);
      const slide = videoElement.closest('.swiper-slide');
      if (slide) {
        const index = parseInt(slide.dataset.index, 10);
        if (!isNaN(index) && index >= 0 && index < videoData.length) {
          updateSlide(index, updates);
        }
      }
    }

    // 已初始化：只刷新信息，不重复初始化播放器
    if (videoElement._hls || videoElement.src) return videoElement;
    if (videoElement._initializing) return videoElement._initPromise;

    videoElement._initializing = true;
    videoElement._initPromise = (async () => {
      try {
        // 媒体地址解析
        const hasMedia = await resolveVideoMedia(videoObj);
        if (!hasMedia) {
          printlog('缺少视频媒体地址：' + (videoObj.title || videoObj.id));
          return videoElement;
        }

        initVideo(videoElement, videoObj);
      } catch (err) {
        printlog('视频初始化异常：' + err.message);
      } finally {
        videoElement._initializing = false;
      }
      return videoElement;
    })();

    return videoElement._initPromise;
  }

  /**
   * 更新播放/暂停提示图标（抖音样式）
   * 暂停 → 持续显示播放三角；恢复播放 → 短暂显示暂停双竖条后淡出
   */
  function updatePlayToggleHint(hint, paused) {
    if (!hint) return;
    clearTimeout(hint._hideTimer);
    hint.classList.toggle('is-playing', !paused);
    hint.classList.add('show');
    if (!paused) {
      hint._hideTimer = setTimeout(() => hint.classList.remove('show'), 320);
    }
  }

  /** 静默隐藏播放/暂停提示（自动播放/切回 slide 时用，避免残留三角） */
  function hidePlayToggleHint(videoElement) {
    const container = videoElement && videoElement.parentElement;
    const hint = container ? container.querySelector('.play-toggle-hint') : null;
    if (!hint) return;
    clearTimeout(hint._hideTimer);
    hint.classList.remove('show');
  }

  /** 初始化并播放指定视频（等待媒体地址就绪） */
  async function playVideo(videoElement) {
    if (!videoElement) return;
    await ensureVideoInitialized(videoElement);
    if (!videoElement.src && !videoElement._hls) return;
    try {
      await videoElement.play();
    } catch (e) {
      // 无用户手势时浏览器的自动播放策略会拒绝有声播放，静音重试一次
      if (e && e.name === 'NotAllowedError' && !videoElement.muted) {
        videoElement.muted = true;
        try {
          await videoElement.play();
        } catch (e2) {}
      }
    }
    hidePlayToggleHint(videoElement);
  }

  /**
   * 销毁视频资源（释放内存）
   * @param {HTMLVideoElement} videoElement
   */
  function destroyVideo(videoElement) {
    if (videoElement._hls) {
      videoElement._hls.destroy();
      delete videoElement._hls;
    }
    videoElement.removeAttribute('src');
    videoElement.load();
  }

  /**
   * 预加载后续几个视频
   * @param {Swiper} swiper
   */
  function preloadNextVideos(swiper) {
    const total = swiper.slides.length;
    for (let i = 1; i <= PRELOAD_COUNT; i++) {
      const idx = swiper.activeIndex + i;
      if (idx < total) {
        const slide = swiper.slides[idx];
        const vid = slide.querySelector('video');
        if (vid) ensureVideoInitialized(vid);
      }
    }
  }

  /** 暂停所有 slide 中的视频 */
  function pauseAllVideos() {
    document.querySelectorAll('.swiper-slide video').forEach(v => {
      try {
        v.pause();
      } catch (e) {}
    });
  }

  /** 销毁并清空所有 slide（释放 HLS/媒体资源），调用前应先停止播放 */
  function clearSlideContainer() {
    swiperWrapper.querySelectorAll('video').forEach(destroyVideo);
    swiperWrapper.innerHTML = '';
    slideContexts = [];
  }

  /** 隐藏 feed 加载指示（全局遮罩 + 底部加载条） */
  function stopFeedLoading() {
    globalLoader.style.display = 'none';
    loadingMore.classList.remove('show');
  }

  // ============================================================
  //  第六部分：Slide DOM 上下文管理（用于高效更新）
  // ============================================================
  let slideContexts = []; // 存储每个 slide 的可更新 DOM 引用

  /**
   * 更新指定索引的 slide 的 UI 与数据
   * @param {number} index - slide 索引
   * @param {Object} updates - 包含要更新的字段
   */
  function updateSlide(index, updates) {
    const ctx = slideContexts[index];
    if (!ctx) return;

    // 更新 DOM 与数据层
    if (updates.author !== undefined) {
      ctx.authorEl.textContent = updates.author;
      videoData[index].author = updates.author;
    }
    if (updates.title !== undefined) {
      ctx.titleEl.textContent = updates.title;
      videoData[index].title = updates.title;
    }
    if (updates.tags !== undefined) {
      ctx.tagsEl.innerHTML = '';
      if (Array.isArray(updates.tags)) {
        updates.tags.forEach(tag => {
          const span = document.createElement('span');
          span.textContent = tag;
          ctx.tagsEl.append(span);
        });
      }
      videoData[index].tags = updates.tags;
    }
    if (updates.time !== undefined) {
      ctx.timeEl.textContent = updates.time;
      videoData[index].time = updates.time;
    }
    if (updates.avatar !== undefined) {
      ctx.avatarImg.src = updates.avatar;
    }
    if (updates.likes !== undefined) {
      const newCount = parseInt(updates.likes, 10);
      if (!isNaN(newCount) && newCount >= 0) {
        likeStates[index].count = newCount;
        ctx.likeCountEl.textContent = newCount;
      }
    }
    if (updates.faved !== undefined) {
      // 插件返回的收藏态应作用于收藏按钮（此前误写到点赞按钮）
      const faved = !!updates.faved;
      favActiveStates[index] = faved;
      if (ctx.favBtn) ctx.favBtn.classList.toggle('active', faved);
    }
    if (updates.favs !== undefined) {
      const newCount = parseInt(updates.favs, 10);
      if (!isNaN(newCount) && newCount >= 0) {
        favStates[index] = newCount;
        ctx.favCountEl.textContent = newCount;
      }
    }

    // 保存数据
    saveCurrentCategoryData();
    categoryStorageCachePut();
  }

  // ============================================================
  //  第七部分：创建 Slide 元素（保存所有可更新元素的引用）
  // ============================================================
  let isImmersive = false;
  // 默认占位图（1x1 透明 PNG）
  const DEFAULT_POSTER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8//8/AwAI/AL+hI2jLwAAAABJRU5ErkJggg==';

  function createSlideElement(video, index) {
    const slide = document.createElement('div');
    slide.className = 'swiper-slide';
    slide.dataset.index = index;

    const container = document.createElement('div');
    container.className = 'video-container';

    // ----- 视频元素 -----
    const vid = document.createElement('video');
    vid.muted = false;
    vid.playsInline = true;
    vid.preload = 'metadata';
    vid.dataset.id = video.id;
    vid.loop = true;
    vid._videoData = video;

    vid.poster = video.poster || DEFAULT_POSTER;

    // ----- 播放/暂停提示（抖音样式：白色实心大图标，无圆形底色） -----
    const hint = document.createElement('div');
    hint.className = 'play-toggle-hint';
    hint.innerHTML = `
      <svg class="icon-play" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M8 5.14v13.72c0 .8.87 1.3 1.56.9l11.16-6.86a1.05 1.05 0 0 0 0-1.8L9.56 4.24A1.05 1.05 0 0 0 8 5.14z"/>
      </svg>
      <svg class="icon-pause" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/>
        <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>
      </svg>
    `;
    container.append(hint);

    // ========== 双击全屏与单击播放/暂停逻辑 ==========
    let clickTimer = null;
    const DOUBLE_CLICK_DELAY = 300; // 双击时间阈值（毫秒）

    // 全屏切换函数（根据视频尺寸决定方向，并处理视频全屏/网页全屏切换）
    async function toggleFullscreen() {
      const container = document.querySelector('.swiper-slide-active .video-container');
      if (!container) return;

      const fsEl = document.fullscreenElement;

      if (!fsEl) {
        // 无全屏 → 进入网页全屏（竖屏）
        try {
          await document.documentElement.requestFullscreen();
          isImmersive = false;
          document.body.classList.remove('video-fullscreen');
          if (screen.orientation?.lock) {
            await screen.orientation.lock('portrait');
          }
        } catch (err) {
          console.warn('进入网页全屏失败:', err);
        }
      } else if (fsEl === document.documentElement) {
        // 已处于网页全屏 → 切换沉浸模式
        if (isImmersive) {
          // ========== 退出沉浸模式（横屏→竖屏） ==========
          // ① 记录当前方向是否为横屏（在锁竖屏之前）
          const wasLandscape = screen.orientation &&
            screen.orientation.type &&
            screen.orientation.type.startsWith('landscape');

          // ② 锁定竖屏（并等待完成）
          try {
            await screen.orientation?.lock('portrait');
          } catch (e) {}

          // ③ 显示 UI 元素
          document.body.classList.remove('video-fullscreen');

          // ④ 如果之前是横屏，执行暴力回退（退出全屏再重新进入）
          if (wasLandscape) {
            try {
              await document.exitFullscreen();
              setTimeout(() => {
                document.documentElement.requestFullscreen();
              }, 50);

            } catch (e) {
              console.warn('暴力回退失败:', e);
            }
          }

          // ⑤ 更新状态
          isImmersive = false;

        } else {
          // ========== 进入沉浸模式（竖屏→横/竖） ==========
          // 根据视频尺寸锁定方向
          const video = container.querySelector('video');
          let targetOrientation = 'landscape';
          if (video && video.videoWidth && video.videoHeight) {
            targetOrientation = video.videoWidth > video.videoHeight ? 'landscape' : 'portrait';
          }
          try {
            await screen.orientation?.lock(targetOrientation);
          } catch (e) {}

          // 隐藏 UI
          document.body.classList.add('video-fullscreen');
          isImmersive = true;
        }
      }
    }

    // ---- 标记用于区分单击与滑动 ----
    let hasSwipedHorizontally = false; // 用于阻止 click 事件

    vid.addEventListener('click', (e) => {
      // 如果发生了水平滑动，则忽略本次点击
      if (hasSwipedHorizontally) {
        hasSwipedHorizontally = false;
        return;
      }

      // 点击进度条区域不处理
      const progressBar = container.querySelector('.progress-bar');
      if (progressBar) {
        const rect = progressBar.getBoundingClientRect();
        if (e.clientY >= rect.top) return;
      }

      // 双击检测
      if (clickTimer) {
        // 第二次点击 → 双击
        clearTimeout(clickTimer);
        clickTimer = null;
        toggleFullscreen();
        return;
      }

      // 第一次点击 → 启动定时器，等待可能第二次点击
      clickTimer = setTimeout(async () => {
        clickTimer = null;
        // 执行单击操作：播放/暂停
        await ensureVideoInitialized(vid);
        if (vid.paused) {
          vid.play().catch(() => {});
          updatePlayToggleHint(hint, false);
        } else {
          vid.pause();
          updatePlayToggleHint(hint, true);
        }
      }, DOUBLE_CLICK_DELAY);
    });

    // ----- 覆盖层（信息与操作按钮） -----
    const overlayDiv = document.createElement('div');
    overlayDiv.className = 'slide-overlay';

    // ---- 左下角信息 ----
    const topInfo = document.createElement('div');
    topInfo.className = 'top-info';
    const authorLine = document.createElement('div');
    authorLine.className = 'author';
    authorLine.textContent = video.author;
    const titleLine = document.createElement('div');
    titleLine.className = 'title';
    titleLine.textContent = video.title;
    const tagsLine = document.createElement('div');
    tagsLine.className = 'tags';
    video.tags.forEach(tag => {
      const span = document.createElement('span');
      span.textContent = tag;
      tagsLine.append(span);
    });
    const timeLine = document.createElement('div');
    timeLine.className = 'time';
    timeLine.textContent = video.time;
    topInfo.append(authorLine, titleLine, tagsLine, timeLine);

    // ---- 右侧操作栏 ----
    const actions = document.createElement('div');
    actions.className = 'actions';

    // 头像
    const avatarWrap = document.createElement('div');
    avatarWrap.className = 'action-avatar';
    const avatarLink = document.createElement('a');
    avatarLink.className = 'avatar-link';
    avatarLink.href = 'javascript:void(0)';
    const avatarImg = document.createElement('img');
    avatarImg.src = video.avatar || 'https://picsum.photos/seed/default/100/100';
    avatarImg.alt = 'avatar';
    avatarImg.width = 48;
    avatarImg.height = 48;
    avatarImg.loading = 'lazy';
    avatarImg.decoding = 'async';
    avatarLink.append(avatarImg);
    avatarWrap.append(avatarLink);
    actions.append(avatarWrap);

    // 点击作者名/头像 → 打开用户主页
    authorLine.addEventListener('click', (e) => {
      e.stopPropagation();
      openUserProfile(video.author, video);
    });
    avatarLink.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openUserProfile(video.author, video);
    });

    // 点赞
    const likeBtn = document.createElement('button');
    likeBtn.className = 'btn-like';
    const likeState = likeStates[index];
    likeBtn.innerHTML = `
      <span class="icon">
        <svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" stroke="currentColor" stroke-width="2" fill="none"/></svg>
      </span>
      <span class="count">${likeState.count}</span>
    `;
    if (likeState.liked) likeBtn.classList.add('active');
    const likeCountEl = likeBtn.querySelector('.count');
    likeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const state = likeStates[index];
      if (!state.liked) {
        state.count += 1;
        state.liked = true;
        likeBtn.classList.add('active');
      } else {
        state.count -= 1;
        state.liked = false;
        likeBtn.classList.remove('active');
      }
      likeCountEl.textContent = state.count;
      if (state.liked) recordHistory('like', video);
      else removeHistory('like', video);
      saveCurrentCategoryData();
    });
    actions.append(likeBtn);

    // 评论（点击打开评论面板）
    const commentBtn = document.createElement('button');
    commentBtn.className = 'btn-comment';
    const commentCount = commentsData[index].length;
    commentBtn.innerHTML = `
      <span class="icon">
        <svg viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" stroke="currentColor" stroke-width="2" fill="none"/></svg>
      </span>
      <span class="count">${commentCount}</span>
    `;
    commentBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openCommentPanel(index);
    });
    actions.append(commentBtn);

    // 收藏
    const favBtn = document.createElement('button');
    favBtn.className = 'btn-fav';
    const favCount = favStates[index] || 0;
    favBtn.innerHTML = `
      <span class="icon">
        <svg viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" stroke="currentColor" stroke-width="2" fill="none"/></svg>
      </span>
      <span class="count">${favCount}</span>
    `;
    const favCountEl = favBtn.querySelector('.count');
    if (favActiveStates[index]) favBtn.classList.add('active');
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const current = parseInt(favCountEl.textContent, 10) || 0;
      const nowActive = !favBtn.classList.contains('active');
      const newCount = Math.max(0, nowActive ? current + 1 : current - 1);
      favBtn.classList.toggle('active', nowActive);
      favCountEl.textContent = newCount;
      favStates[index] = newCount;
      favActiveStates[index] = nowActive;
      if (nowActive) recordHistory('fav', video);
      else removeHistory('fav', video);
      saveCurrentCategoryData();
    });
    actions.append(favBtn);

    // 分享
    const shareBtn = document.createElement('button');
    shareBtn.className = 'btn-share';
    const shareCount = shareCounts[index] || 0;
    shareBtn.innerHTML = `
      <span class="icon">
        <svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="6" cy="12" r="3" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="18" cy="19" r="3" stroke="currentColor" stroke-width="2" fill="none"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49" stroke="currentColor" stroke-width="2"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" stroke="currentColor" stroke-width="2"/></svg>
      </span>
      <span class="count">${shareCount}</span>
    `;
    const shareCountEl = shareBtn.querySelector('.count');
    shareBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      // 分享失败/取消时不计数；成功触发或已复制链接才 +1
      Promise.resolve(shareVideo(video)).then(shared => {
        if (!shared) return;
        const current = parseInt(shareCountEl.textContent, 10) || 0;
        const newCount = current + 1;
        shareCountEl.textContent = newCount;
        shareCounts[index] = newCount;
        saveCurrentCategoryData();
      }).catch(err => {
        printlog('分享异常：' + (err && err.message));
        showToast('分享失败：' + (err && err.message ? err.message : '未知错误'));
      });
    });
    actions.append(shareBtn);

    // 静音
    const muteBtn = document.createElement('button');
    muteBtn.className = 'btn-mute';
    muteBtn.innerHTML = `
      <span class="icon">
        <svg viewBox="0 0 24 24" id="mute-icon">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" stroke="currentColor" stroke-width="2" fill="none"/>
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" stroke="currentColor" stroke-width="2" fill="none"/>
        </svg>
      </span>
    `;
    muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const v = container.querySelector('video');
      v.muted = !v.muted;
      const svg = muteBtn.querySelector('#mute-icon');
      if (v.muted) {
        svg.innerHTML = `<path d="M11 5L6 9H2v6h4l5 4V5z" stroke="currentColor" stroke-width="2" fill="none"/><line x1="23" y1="9" x2="17" y2="15" stroke="currentColor" stroke-width="2"/><line x1="17" y1="9" x2="23" y2="15" stroke="currentColor" stroke-width="2"/>`;
      } else {
        svg.innerHTML = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" stroke="currentColor" stroke-width="2" fill="none"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" stroke="currentColor" stroke-width="2" fill="none"/>`;
      }
    });
    actions.append(muteBtn);

    // 全屏按钮（保留，直接调用toggleFullscreen）
    const fsBtn = document.createElement('button');
    fsBtn.className = 'btn-fullscreen';
    fsBtn.innerHTML = `
      <span class="icon">
        <svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" stroke="currentColor" stroke-width="2" fill="none"/></svg>
      </span>
    `;
    fsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFullscreen();
    });
    actions.append(fsBtn);

    // ---- 进度条（支持拖拽） ----
    const progressBar = document.createElement('div');
    progressBar.className = 'progress-bar';
    const progressTime = document.createElement('div');
    progressTime.className = 'progress-time';
    progressTime.textContent = '00:00 / 00:00';
    progressBar.append(progressTime);
    const track = document.createElement('div');
    track.className = 'progress-track';
    progressBar.append(track);
    const progressPlayed = document.createElement('div');
    progressPlayed.className = 'progress-played';
    progressBar.append(progressPlayed);
    const handle = document.createElement('div');
    handle.className = 'progress-handle';
    progressPlayed.append(handle);

    // ----- 跑马灯加载指示器（默认显示，canplay后隐藏） -----
    const loadingBar = document.createElement('div');
    loadingBar.className = 'progress-loading';
    loadingBar.style.display = 'block';
    progressBar.append(loadingBar);

    // ========== 公共进度更新（鼠标拖拽 / 全屏滑动 / 结束时复用） ==========
    function applySeekPercent(percent) {
      percent = Math.min(1, Math.max(0, percent));
      progressPlayed.style.width = (percent * 100) + '%';
      if (vid.duration && !isNaN(vid.duration)) {
        progressTime.textContent = `${formatTime(percent * vid.duration)} / ${formatTime(vid.duration)}`;
      }
      return percent;
    }

    // ---- 鼠标拖拽进度 ----
    let isDragging = false;
    let uiShown = false;
    let startPercent = 0;
    let offsetPercent = 0;
    let lastX = 0;

    const onDragStart = (e) => {
      e.preventDefault();
      e.stopPropagation();
      isDragging = true;
      uiShown = false;
      ensureVideoInitialized(vid);
      if (vid.duration && !isNaN(vid.duration)) {
        startPercent = vid.currentTime / vid.duration;
      } else {
        startPercent = 0;
      }
      offsetPercent = 0;
      let clientX = e.clientX;
      if (e.type.startsWith('touch')) {
        clientX = e.touches[0].clientX;
      }
      lastX = clientX;

      document.addEventListener('mousemove', onDragMove);
      document.addEventListener('mouseup', onDragEnd);
      document.addEventListener('touchmove', onDragMove, {
        passive: false
      });
      document.addEventListener('touchend', onDragEnd);
    };

    const onDragMove = (e) => {
      if (!isDragging) return;
      e.preventDefault();
      let clientX = e.clientX;
      if (e.type.startsWith('touch')) {
        clientX = e.touches[0].clientX;
      }
      if (clientX === lastX) return;

      const rect = progressBar.getBoundingClientRect();
      const barWidth = rect.width;
      if (barWidth === 0) return;

      const deltaX = clientX - lastX;
      const deltaPercent = deltaX / barWidth;
      let newOffset = offsetPercent + deltaPercent;
      let newTotal = startPercent + newOffset;
      if (newTotal < 0) {
        newOffset = -startPercent;
      } else if (newTotal > 1) {
        newOffset = 1 - startPercent;
      }
      offsetPercent = newOffset;
      lastX = clientX;

      applySeekPercent(startPercent + offsetPercent);

      if (!uiShown) {
        uiShown = true;
        progressBar.classList.add('dragging');
        progressTime.classList.add('show');
        topInfo.classList.add('hidden');
        actions.classList.add('hidden');
      }
    };

    const onDragEnd = (e) => {
      if (!isDragging) return;
      isDragging = false;
      uiShown = false;
      progressBar.classList.remove('dragging');
      progressTime.classList.remove('show');
      topInfo.classList.remove('hidden');
      actions.classList.remove('hidden');

      document.removeEventListener('mousemove', onDragMove);
      document.removeEventListener('mouseup', onDragEnd);
      document.removeEventListener('touchmove', onDragMove);
      document.removeEventListener('touchend', onDragEnd);

      const clamped = applySeekPercent(startPercent + offsetPercent);
      if (vid.duration && !isNaN(vid.duration)) {
        vid.currentTime = clamped * vid.duration;
      }
    };

    // 只保留鼠标拖拽；触摸由容器统一处理（全屏/底部区域水平滑动）
    progressBar.addEventListener('mousedown', onDragStart);

    // ---- 全屏水平滑动快进/快退（新增） ----
    let touchStartX = 0,
      touchStartY = 0;
    let isHorizontalSwipe = false;
    let isCategorySwipe = false; // 非全屏时，左右滑动用于切换分类

    let isBottomSeekArea = false; // 非全屏时，起始于视口底部 20% 区域 → 左右滑调进度
    container.addEventListener('touchstart', (e) => {
      const touch = e.touches[0];
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      isHorizontalSwipe = false;
      isCategorySwipe = false;
      hasSwipedHorizontally = false;
      isBottomSeekArea = touch.clientY > window.innerHeight * 0.8;
    }, {
      passive: true
    });

    container.addEventListener('touchmove', (e) => {
      const touch = e.touches[0];
      const deltaX = touch.clientX - touchStartX;
      const deltaY = touch.clientY - touchStartY;

      // 判断为水平滑动：水平位移 > 垂直位移，且超过阈值（10px）
      if (!isHorizontalSwipe && Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 10) {
        isHorizontalSwipe = true;
        hasSwipedHorizontally = true; // 标记，用于屏蔽单击

        // 非全屏：左右滑动切换分类（但底部 20% 区域为调进度）；全屏：左右滑动快进/快退
        const inFullscreen = !!document.fullscreenElement || document.body.classList.contains('video-fullscreen');
        if (!inFullscreen && !isBottomSeekArea) {
          isCategorySwipe = true;
          return;
        }

        // 阻止 Swiper 的垂直滚动
        e.preventDefault();
        // 显示拖拽 UI
        progressBar.classList.add('dragging');
        topInfo.classList.add('hidden');
        actions.classList.add('hidden');
        progressTime.classList.add('show');
        // 记录起始进度（当前视频进度）
        if (vid.duration && !isNaN(vid.duration)) {
          startPercent = vid.currentTime / vid.duration;
        } else {
          startPercent = 0;
        }
        offsetPercent = 0;
        lastX = touch.clientX;
      }

      if (isHorizontalSwipe) {
        if (isCategorySwipe) return;
        e.preventDefault(); // 继续阻止滚动
        const clientX = touch.clientX;
        const rect = progressBar.getBoundingClientRect();
        const barWidth = rect.width;
        if (barWidth === 0) return;

        const deltaX = clientX - lastX;
        const deltaPercent = deltaX / barWidth;
        let newOffset = offsetPercent + deltaPercent;
        let newTotal = startPercent + newOffset;
        if (newTotal < 0) newOffset = -startPercent;
        else if (newTotal > 1) newOffset = 1 - startPercent;
        offsetPercent = newOffset;
        lastX = clientX;

        applySeekPercent(startPercent + offsetPercent);
      }
    }, {
      passive: false
    });

    container.addEventListener('touchend', (e) => {
      if (isCategorySwipe) {
        const touch = (e.changedTouches && e.changedTouches[0]) || null;
        const totalDx = touch ? (touch.clientX - touchStartX) : 0;
        if (Math.abs(totalDx) > 60) {
          const dir = totalDx > 0 ? -1 : 1;
          // 延后切换，避免在触摸手势中销毁 Swiper
          setTimeout(() => switchCategoryByOffset(dir), 0);
        }
        isCategorySwipe = false;
        isHorizontalSwipe = false;
        return;
      }
      if (isHorizontalSwipe) {
        // 应用最终进度
        const clamped = applySeekPercent(startPercent + offsetPercent);
        if (vid.duration && !isNaN(vid.duration)) {
          vid.currentTime = clamped * vid.duration;
        }
        // 恢复 UI
        progressBar.classList.remove('dragging');
        topInfo.classList.remove('hidden');
        actions.classList.remove('hidden');
        progressTime.classList.remove('show');
        isHorizontalSwipe = false;
      }
      // 注意：hasSwipedHorizontally 保持 true，直到 click 事件消费掉
    });

    // 组装 DOM
    overlayDiv.append(topInfo, actions);
    container.append(vid, overlayDiv, progressBar);
    slide.append(container);

    // ---- 保存所有可更新元素的引用到 context ----
    const ctx = {
      authorEl: authorLine,
      titleEl: titleLine,
      tagsEl: tagsLine,
      timeEl: timeLine,
      avatarImg: avatarImg,
      likeBtn: likeBtn,
      likeCountEl: likeCountEl,
      favBtn: favBtn,
      favCountEl: favCountEl,
    };
    slideContexts[index] = ctx;

    // ---- 视频事件（包括跑马灯控制） ----
    vid.addEventListener('timeupdate', () => {
      if (vid.duration && !isDragging && !isHorizontalSwipe && !isNaN(vid.duration)) {
        const pct = (vid.currentTime / vid.duration) * 100;
        progressPlayed.style.width = pct + '%';
      }
    });

    // 以媒体真实状态兜底同步提示图标（如自动播放被拒、缓冲失败等）
    vid.addEventListener('play', () => {
      // 用户主动恢复播放时保留 320ms 的暂停图标反馈；其余情况立即隐藏
      if (hint.classList.contains('is-playing')) return;
      clearTimeout(hint._hideTimer);
      hint.classList.remove('show');
    });
    vid.addEventListener('pause', () => {
      if (!vid.ended) updatePlayToggleHint(hint, true);
    });

    // ----- 跑马灯控制 -----
    const showLoading = () => {
      loadingBar.style.display = 'block';
    };
    const hideLoading = () => {
      loadingBar.style.display = 'none';
    };

    vid.addEventListener('loadstart', showLoading);
    vid.addEventListener('waiting', showLoading);
    vid.addEventListener('canplay', hideLoading);
    vid.addEventListener('playing', hideLoading);

    return slide;
  }

  // ============================================================
  //  第八部分：渲染、追加与移除 Slide
  // ============================================================

  /**
   * 根据当前 videoData 重新渲染所有 slide
   */
  function renderAllSlides() {
    swiperWrapper.innerHTML = '';
    slideContexts = [];
    videoData.forEach((v, i) => {
      const slide = createSlideElement(v, i);
      swiperWrapper.append(slide);
    });
  }

  /**
   * 追加新视频到列表末尾
   * @param {Array} newVideos - 新视频对象数组
   */
  function appendSlides(newVideos) {
    const startIndex = videoData.length;
    newVideos.forEach((v, offset) => {
      const idx = startIndex + offset;
      likeStates.push({
        liked: false,
        count: v.likes
      });
      commentsData.push(v.comments.slice());
      favStates.push(v.favs || 0);
      favActiveStates.push(false);
      shareCounts.push(v.shares || 0);
      const slide = createSlideElement(v, idx);
      swiperWrapper.append(slide);
    });
    videoData = videoData.concat(newVideos);
    saveCurrentCategoryData();
    categoryStorageCachePut();
  }

  /**
   * 移除最旧的 slide（循环队列）
   * @param {Swiper} swiper
   */
  function removeOldestSlide(swiper) {
    if (!swiper || swiper.slides.length === 0) return;

    // 销毁第一个 slide 的视频资源
    const slide = swiper.slides[0];
    const video = slide ? slide.querySelector('video') : null;
    if (video) destroyVideo(video);

    swiper.removeSlide(0);

    // 同步数据
    videoData.shift();
    likeStates.shift();
    commentsData.shift();
    favStates.shift();
    favActiveStates.shift();
    shareCounts.shift();
    slideContexts.shift();

    // 更新剩余 slide 的 data-index
    const slides = swiper.slides;
    for (let i = 0; i < slides.length; i++) {
      slides[i].dataset.index = i;
    }
    saveCurrentCategoryData();
  }

  // ============================================================
  //  第九部分：加载更多（模拟异步请求）
  // ============================================================
  let isLoading = false; // 防止重复加载
  let loadToken = 0; // 加载令牌，切换分类/插件时作废旧请求
  let feedSource = null; // 主 feed 数据来源：null=分类推荐 | {type:'search',keyword} | {type:'user',author,info}
  let feedOffset = 0; // 来源模式下已从对应接口取到的偏移
  let feedHasMore = true; // 来源模式下是否还有更多

  // 统一重置 feed 来源状态：作废在途请求、复位来源字段、隐藏加载 UI
  function resetFeedState() {
    loadToken++;
    isLoading = false;
    feedSource = null;
    feedOffset = 0;
    feedHasMore = true;
    hideFeedContext();
    stopFeedLoading();
  }

  async function loadMoreVideos(refresh = false) {
    printlog('loadMoreVideos ++');

    if (isLoading) return;
    isLoading = true;

    const requestToken = ++loadToken;
    const requestCategory = currentCategory;
    const requestOffset = feedSource ? feedOffset : videoData.length;
    const isInitial = videoData.length === 0;
    if (isInitial) {
      globalLoader.style.display = 'flex';
    } else {
      const exhausted = feedSource ? !feedHasMore : categoryStorage[currentCategory].hasMore === false;
      if (exhausted && refresh === false) {
        isLoading = false;
        return;
      }
      loadingMore.classList.add('show');
    }

    // 模拟网络延迟已随内置演示插件移除（真实插件请求耗时由其自身决定）
    const mockDelay = 0;
    setTimeout(async () => {
      // 分类/插件已切换，丢弃过期请求
      if (requestToken !== loadToken) return;

      let newVideos = [];
      let hasMore = true;

      try {
        const params = {
          key: requestCategory,
          category: requestCategory,
          refresh: refresh,
          offset: requestOffset,
          siteUrl: getActiveSiteUrl()
        };

        let result = null;
        if (feedSource && feedSource.type === 'search') {
          // 搜索来源：继续用 searchVideo 拉取后续结果
          result = await callDataChain('searchVideo', {
            keyword: feedSource.keyword,
            key: requestCategory,
            offset: requestOffset,
            siteUrl: getActiveSiteUrl()
          });
        } else if (feedSource && feedSource.type === 'user') {
          // 用户主页来源：继续用 getUserVideos 拉取该用户后续作品
          result = await callDataChain('getUserVideos', {
            author: feedSource.author,
            info: feedSource.info,
            offset: requestOffset,
            siteUrl: getActiveSiteUrl()
          });
        } else if (activePlugin && typeof activePlugin.getVideoList === 'function') {
          // 当前插件（auth 注入 + 登录过期自动重试）
          result = await callPluginWithAuthRetry('getVideoList', params);
        }

        if (Array.isArray(result)) {
          newVideos = result;
        } else if (result && Array.isArray(result.list)) {
          newVideos = result.list;
          if (result.hasMore !== undefined) hasMore = !!result.hasMore;
        } else if (result === null || result === undefined) {
          newVideos = [];
        } else {
          throw new Error('插件返回格式不支持（应为数组或 { list, hasMore }）');
        }
      } catch (err) {
        if (requestToken !== loadToken) return;
        globalLoader.style.display = 'none';
        loadingMore.classList.remove('show');
        isLoading = false;
        if (isAuthExpired(err)) {
          // 登录过期已标记并弹重登对话框，这里不再弹错误
          printlog('登录已过期：' + err.message);
          return;
        }
        printlog('loadMoreVideos执行异常：' + err.message);
        showToast('加载视频失败：' + err.message);
        return;
      }

      // 异步返回后再次校验，避免写入已切换分类的数据
      if (requestToken !== loadToken) return;

      newVideos = newVideos.map(normalizeVideo).filter(Boolean);
      const receivedCount = newVideos.length; // 去重前数量，用于推进来源偏移
      if (newVideos.length === 0) hasMore = false;

      if (feedSource) {
        // 来源模式：推进偏移，并按 id 去重（点击进入的那条已在 feed 头部）
        feedOffset = requestOffset + receivedCount;
        feedHasMore = hasMore;
        const existingIds = new Set(videoData.map(x => String(x.id)));
        newVideos = newVideos.filter(x => !existingIds.has(String(x.id)));
      } else {
        categoryStorage[requestCategory].hasMore = hasMore;
      }
      printlog('加载视频数量：' + newVideos.length);

      appendSlides(newVideos);

      const swiper = window.mySwiper;
      if (swiper) {
        swiper.update();
        if (isInitial) {
          activeIndex = 0;
          swiper.slideTo(0, 0);
        } else {
          if (activeIndex >= videoData.length) activeIndex = videoData.length - 1;
          swiper.slideTo(activeIndex, 0);
        }
        const currentSlide = swiper.slides[swiper.activeIndex];
        if (currentSlide) {
          const vid = currentSlide.querySelector('video');
          if (vid) playVideo(vid);
        }

        if (isInitial) {
          setTimeout(() => {
            preloadNextVideos(swiper);
          }, PRELOAD_DELAY);
        }
      } else {
        initSwiper();
        if (window.mySwiper && window.mySwiper.slides.length > 0) {
          const firstVid = window.mySwiper.slides[0].querySelector('video');
          if (firstVid) playVideo(firstVid);
        }
      }

      globalLoader.style.display = 'none';
      loadingMore.classList.remove('show');
      isLoading = false;
      printlog(`✅ 加载 ${newVideos.length} 个，当前总数 ${videoData.length}`);
    }, mockDelay);
  }

  // ============================================================
  //  第十部分：评论面板功能（底部半屏，评论数据来自插件 getComments）
  //    插件接口：
  //      getComments({ video, offset, limit, siteUrl, auth })
  //        → Array | { list, hasMore, total }（评论项 {user, content, avatar?, time?, likes?}）
  //      addComment({ video, content, siteUrl, auth })  可选：发送评论
  //    插件未实现 getComments 时回退视频自带 comments 字段
  // ============================================================
  let panelOpen = false;
  const COMMENT_PAGE_SIZE = 20;

  // 当前评论面板的会话状态（打开/切换视频时重置）
  let commentState = {
    video: null,
    index: -1,
    list: [],
    offset: 0,
    hasMore: true,
    loading: false,
    total: 0,
    token: 0,
    fromPlugin: false
  };

  /** 评论项字段归一化，兼容插件常见的命名 */
  function normalizeComment(c) {
    if (!c || typeof c !== 'object') return null;
    const user = c.user || c.userName || c.nickname || c.author || '匿名用户';
    const content = c.content !== undefined ? c.content :
      (c.text !== undefined ? c.text : (c.comment || ''));
    if (content === '' || content === null || content === undefined) return null;
    return {
      user: String(user),
      content: String(content),
      avatar: c.avatar || c.avatarUrl || '',
      time: c.time || c.createTime || '',
      likes: parseInt(c.likes, 10) || 0
    };
  }

  /**
   * 评论时间友好显示：
   * 1 分钟内=刚刚，1 小时内=N 分钟前，1 天内=N 小时前，7 天内=N 天前，
   * 更早只显示日期（YYYY-MM-DD）；无法解析时原样展示（截取到分钟）
   */
  function formatCommentTime(t) {
    if (t === undefined || t === null || t === '') return '';
    const raw = String(t);
    let ms = NaN;
    // 数字时间戳：13 位毫秒 / 10 位秒（Date.parse 不接受纯数字字符串）
    if (typeof t === 'number' || /^\d{10,}$/.test(raw)) {
      const num = Number(t);
      ms = raw.length === 10 ? num * 1000 : num;
    } else {
      ms = Date.parse(raw);
      if (isNaN(ms) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(raw)) {
        // 'YYYY-MM-DD HH:mm:ss'（iOS 不认空格分隔）→ 'T' 分隔后再试
        ms = Date.parse(raw.slice(0, 19).replace(' ', 'T'));
      }
    }
    if (isNaN(ms)) return raw.replace('T', ' ').slice(0, 16);

    const diff = Date.now() - ms;
    if (diff < 60000) return '刚刚';
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return mins + '分钟前';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + '小时前';
    const days = Math.floor(hours / 24);
    if (days <= 7) return days + '天前';
    const d = new Date(ms);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + mm + '-' + dd;
  }

  function renderCommentStatus(text) {
    commentList.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'comment-status';
    el.textContent = text;
    commentList.appendChild(el);
  }

  /** 渲染评论列表（全部使用 textContent，避免插件返回内容注入 HTML） */
  function renderComments(comments, loading) {
    commentList.innerHTML = '';
    if (!comments || comments.length === 0) {
      renderCommentStatus(loading ? '评论加载中...' : '还没有评论，快来抢沙发吧');
      return;
    }
    comments.forEach(c => {
      const item = document.createElement('div');
      item.className = 'comment-item';

      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      if (c.avatar) {
        const img = document.createElement('img');
        img.src = c.avatar;
        img.alt = '';
        img.loading = 'lazy';
        avatar.appendChild(img);
      } else {
        avatar.textContent = String(c.user || '?').charAt(0).toUpperCase();
      }

      const contentDiv = document.createElement('div');
      contentDiv.className = 'content';
      const userEl = document.createElement('div');
      userEl.className = 'user';
      userEl.textContent = c.user;
      const textEl = document.createElement('div');
      textEl.className = 'text';
      textEl.textContent = c.content;
      contentDiv.append(userEl, textEl);

      // 评论时间（相对时间，插件未提供则不显示）
      const timeText = formatCommentTime(c.time);
      if (timeText) {
        const timeEl = document.createElement('div');
        timeEl.className = 'comment-time';
        timeEl.textContent = timeText;
        contentDiv.append(timeEl);
      }

      item.append(avatar, contentDiv);
      commentList.append(item);
    });
    if (loading) {
      const more = document.createElement('div');
      more.className = 'comment-status';
      more.textContent = '加载中...';
      commentList.appendChild(more);
    }
  }

  /** 同步评论数：面板标题 + 侧边评论按钮 */
  function refreshCommentCount() {
    const st = commentState;
    const count = st.total || st.list.length;
    commentCountSpan.textContent = count;
    const slide = swiperWrapper.querySelector(`.swiper-slide[data-index="${st.index}"]`);
    if (slide) {
      const btn = slide.querySelector('.btn-comment .count');
      if (btn) btn.textContent = count;
    }
  }

  /** 拉取评论：reset=true 从第 0 页重新加载 */
  async function loadComments(reset) {
    const st = commentState;
    if (!st.video) return;
    if (reset) {
      st.offset = 0;
      st.hasMore = true;
      st.total = 0;
    }
    if (st.loading || !st.hasMore) return;

    st.loading = true;
    const token = st.token;
    const requestOffset = st.offset;

    // 已有内容时在列表底部显示加载中
    if (st.list.length > 0) renderComments(st.list, true);

    try {
      const result = await callDataChain('getComments', {
        video: st.video,
        offset: requestOffset,
        limit: COMMENT_PAGE_SIZE,
        siteUrl: getActiveSiteUrl()
      });
      if (token !== st.token) return;

      const fromPlugin = result !== null && result !== undefined;
      let rawList = [];
      let hasMore = false;
      let total = 0;
      if (Array.isArray(result)) {
        rawList = result;
        hasMore = result.length >= COMMENT_PAGE_SIZE;
      } else if (fromPlugin && Array.isArray(result.list)) {
        rawList = result.list;
        hasMore = result.hasMore !== undefined ? !!result.hasMore : rawList.length >= COMMENT_PAGE_SIZE;
        total = parseInt(result.total, 10) || 0;
      }

      let items;
      if (fromPlugin) {
        items = rawList.map(normalizeComment).filter(Boolean);
      } else {
        // 插件未实现评论接口：回退视频自带评论，且只能加载一次
        items = (Array.isArray(st.video.comments) ? st.video.comments : [])
          .map(normalizeComment).filter(Boolean);
        hasMore = false;
      }

      st.fromPlugin = fromPlugin;
      // 本地刚发、尚未持久化到站点的评论保留在列表里
      const localOnly = reset ?
        (commentsData[st.index] || []).filter(c => c && c._local) :
        [];
      if (reset) {
        st.list = items.concat(localOnly);
      } else {
        st.list = st.list.concat(items);
      }
      st.offset = requestOffset + rawList.length;
      st.hasMore = hasMore;
      if (total) st.total = total;

      // 评论列表同步到缓存（评论数展示与持久化用）
      commentsData[st.index] = st.list.slice();
      saveCurrentCategoryData();
    } catch (err) {
      if (token !== st.token) return;
      if (isAuthExpired(err)) {
        st.loading = false;
        renderComments(st.list, false);
        return;
      }
      printlog('加载评论失败：' + err.message);
      st.loading = false;
      renderComments(st.list, false);
      showToast('评论加载失败：' + err.message);
      return;
    }

    st.loading = false;
    renderComments(st.list, false);
    refreshCommentCount();
  }

  function openCommentPanel(index) {
    activeIndex = index;
    const video = videoData[index];
    if (!video) return;

    // 新会话：作废上一次的评论请求
    commentState = {
      video: video,
      index: index,
      list: [],
      offset: 0,
      hasMore: true,
      loading: false,
      total: 0,
      token: commentState.token + 1,
      fromPlugin: false
    };

    commentCountSpan.textContent = commentsData[index] ? commentsData[index].length : 0;
    renderCommentStatus('评论加载中...');
    panel.classList.add('open');
    overlay.classList.add('active');
    panelOpen = true;
    commentInput.value = '';

    loadComments(true);
  }

  function closeCommentPanel() {
    panel.classList.remove('open');
    overlay.classList.remove('active');
    panelOpen = false;
    // 关闭时作废在途请求，避免回写到已切换的视频
    commentState.token++;
    commentState.loading = false;
  }

  async function sendComment() {
    const text = commentInput.value.trim();
    if (!text) return;
    const st = commentState;
    if (!st.video) return;

    const local = {
      user: '我',
      content: text,
      time: Date.now(),
      _local: true
    };
    st.list.push(local);
    commentsData[st.index] = st.list.slice();
    renderComments(st.list, st.loading);
    refreshCommentCount();
    commentInput.value = '';
    commentList.scrollTop = commentList.scrollHeight;
    saveCurrentCategoryData();

    // 插件未实现 addComment 时仅本地保存
    if (!(activePlugin && typeof activePlugin.addComment === 'function')) return;
    try {
      await callPluginWithAuthRetry('addComment', {
        video: st.video,
        content: text,
        siteUrl: getActiveSiteUrl()
      });
    } catch (e) {
      if (isAuthExpired(e)) return; // 已弹重新登录，保留本地评论
      // 发送失败：撤回乐观插入的评论
      const i = st.list.indexOf(local);
      if (i !== -1) st.list.splice(i, 1);
      commentsData[st.index] = st.list.slice();
      renderComments(st.list, st.loading);
      refreshCommentCount();
      saveCurrentCategoryData();
      showToast('评论发送失败：' + e.message);
    }
  }

