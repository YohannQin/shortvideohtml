
/**
 * 短视频插件示例（.js）
 *
 * 安装方式：
 *   1) 页面右上角「插件」→ URL 安装 / 粘贴代码 / 选择本文件
 *   2) 宿主调用：window.ShortVideoPlugins.install(code)（code 为本文件文本）
 *
 * 插件通过 registerShortVideoPlugin() 注册，支持同步或返回 Promise。
 * 需要登录的站点可选用 doLogin / renderLogin / loginUrl / autoLogin，
 * 详见文件末尾「登录体系」说明；登录后凭据经 params.auth 注入各数据接口。
 *
 * 视频对象字段：id, src | hlsSrc, poster, author, title, tags[], time,
 *              startTime, likes, comments[{user, content}], favs, shares
 */
registerShortVideoPlugin({
  name: 'example-site',
  title: '示例站点',
  version: '1.0.0',
  description: '按站点匹配，示例实现视频列表与媒体地址获取',
  // 当前页面 URL 包含任一字符串 / 匹配正则时自动启用
  match: ['example.com'],
  // 站源网址：作为 params.siteUrl 传给各接口；也可在「设置」页修改并保存
  siteUrl: 'https://example.com',

  /**
   * 获取视频列表
   * @param {Object} params { key, category, refresh, offset, siteUrl, auth }
   *                        auth = 已保存的登录凭据（插件登录体系，见下）
   * @returns {Promise<{list: Array, hasMore: boolean}>}
   */
  async getVideoList(params) {
    const { key, offset = 0, auth } = params || {};

    // ---- 真实站点请求示例（接入真实站点时解开注释，删除下面的模拟数据） ----
    // const data = await requestApi('/feed?type=' + encodeURIComponent(key) + '&offset=' + offset, {
    //   auth: auth   // 宿主注入的登录凭据（JSON 字符串），requestApi 内部已解析为请求头
    // });
    // return {
    //   list: (data.items || []).map(mapVideo),
    //   hasMore: !!data.hasMore
    // };

    // TODO: 在这里请求目标站点接口或解析页面 HTML，替换为真实数据
    const list = [
      {
        id: 'example-' + offset,
        src: 'https://www.w3schools.com/html/mov_bbb.mp4',
        poster: 'https://picsum.photos/seed/example/720/1280',
        author: '@示例作者',
        title: '示例视频 ' + (offset + 1),
        tags: ['#示例', '#插件'],
        time: new Date().toISOString().replace('T', ' ').slice(0, 16),
        startTime: 0.1,
        likes: 128,
        comments: [{ user: '路人甲', content: '来自插件的视频' }],
        favs: 8,
        shares: 2
      }
    ];

    return { list, hasMore: true };
  },

  /**
   * 获取视频媒体地址（列表未给出 src 时用于解析）
   * @returns {Promise<{src?: string, hlsSrc?: string}> | string}
   */
  async getVideoMedia(video) {
    // ---- 二次解析示例（列表未直接给出播放地址时） ----
    // if (video.playId) {
    //   const data = await requestApi('/play/' + encodeURIComponent(video.playId));
    //   return { src: data.url, hlsSrc: data.hls };
    // }
    // TODO: 如需二次请求签名/解密，在这里实现
    return { src: video.src, hlsSrc: video.hlsSrc };
  }

  /**
   * 可选：自定义顶部分类（未实现/返回空时使用宿主默认分类）
   * @param {Object} params { siteUrl, auth }
   * @returns {Promise<Array<{key: string, name: string}> | string[]> | Array}
   *         元素支持 { key, name } 或纯字符串；key 会去重
   */
  // async getCategories(params) {
  //   // TODO: 请求目标站点分类接口（或写死站点分类）
  //   // const data = await requestApi('/categories', { auth: params.auth });
  //   // return (data.list || []).map(function (c) { return { key: c.id, name: c.title }; });
  //   return [
  //     { key: 'recommend', name: '推荐' },
  //     { key: 'hot',       name: '热门' },
  //     { key: 'movie',     name: '影视' }
  //   ];
  //   // 分类对应 getVideoList 的 params.key，插件侧用它请求不同分类的数据
  // }

  /**
   * 可选：滑到某个视频时动态更新信息
   * 返回要更新的字段对象，或 null 表示不更新
   */
  // async getVideoInfo(video) {
  //   return null;
  // }

  /**
   * 可选：搜索接口（顶部搜索按钮，结果双列展示）
   * @param {Object} params { keyword, offset, key, siteUrl }
   * @returns {Promise<Array | {list: Array, hasMore: boolean}>}
   */
  // async searchVideo(params) {
  //   const { keyword, offset = 0, auth } = params || {};
  //   // TODO: 请求站点搜索接口并映射为视频对象
  //   // const data = await requestApi('/search?wd=' + encodeURIComponent(keyword) + '&offset=' + offset, {
  //   //   auth: auth
  //   // });
  //   // return { list: (data.items || []).map(mapVideo), hasMore: !!data.hasMore };
  //   return { list: [], hasMore: false };
  // }

  /**
   * 可选：用户信息（点击作者名/头像进入用户主页时调用）
   * @param {Object} params { author, video, siteUrl }
   * @returns {Promise<{name, avatar, desc, fans, likes}>}
   */
  // async getUserInfo(params) {
  //   return { name: params.author, avatar: '', desc: '', fans: 0, likes: 0 };
  // }

  /**
   * 可选：用户视频列表（用户主页作品区，支持滚动加载）
   * @param {Object} params { author, info, offset, siteUrl, auth }
   * @returns {Promise<Array | {list: Array, hasMore: boolean}>}
   */
  // async getUserVideos(params) {
  //   const { author, offset = 0, auth } = params || {};
  //   // const data = await requestApi('/user/videos?name=' + encodeURIComponent(author) + '&offset=' + offset, {
  //   //   auth: auth
  //   // });
  //   // return { list: (data.items || []).map(mapVideo), hasMore: !!data.hasMore };
  //   return { list: [], hasMore: false };
  // }

  // ===================== 登录体系（需要登录的站点按需解开注释） =====================
  //
  // 方式一：声明式表单（简单账号密码）
  //   loginFields 定义宿主表单字段，doLogin 收集输入后请求站点登录接口；
  //   失败抛错（宿主表单负责展示），内部复用文件底部的 loginByPassword。
  //   勾选「自动登录」时账密随凭据保存（明文落盘），供 autoLogin 重放。

  /**
   * 声明式登录表单字段
   * @type {Array<{key: string, label: string, type: string, placeholder: string}>}
   *   key         提交到 values 的键名
   *   label       表单标签文字
   *   type        input 原生 type（text / password 等）
   *   placeholder 输入框占位提示
   */
  // loginFields: [
  //   { key: 'account', label: '账号', type: 'text', placeholder: '请输入账号' },
  //   { key: 'password', label: '密码', type: 'password', placeholder: '请输入密码' }
  // ],

  /**
   * 账号密码登录（方式一，配 loginFields 使用）
   * @param {Object} values 表单值，键为 loginFields 各字段的 key
   *   如 { account: 'xxx', password: 'yyy' }
   * @param {Object} options
   * @param {Object} options.ctx 登录上下文（LoginCtx，见文件底部说明）
   * @param {boolean} options.rememberAccount 用户是否勾选「记住账号」
   * @param {boolean} options.autoLogin 用户是否勾选「自动登录」（勾选时账密随凭据落盘）
   * @returns {Promise<boolean>} 登录成功返回 true；失败抛错（宿主表单负责展示）
   */
  // async doLogin(values, options) {
  //   return loginByPassword(values.account, values.password, !!options.autoLogin, options.ctx);
  // },
  //
  // 方式二：自定义登录界面（验证码 / 扫码 / 短信等）
  //   插件往 container 里渲染自己的 UI，拿到凭据后调 ctx.saveAuth(...)，成功后 ctx.close()。
  //
  /**
   * 自定义登录界面（方式二）
   * @param {HTMLElement} container 宿主提供的登录面板容器，插件往里渲染自己的表单 UI
   * @param {Object} ctx 登录上下文（LoginCtx，见文件底部说明）
   * @returns {Promise<void>} 无需返回值；拿到凭据后 ctx.saveAuth(...) + ctx.close()
   */
  // async renderLogin(container, ctx) {
  //   container.innerHTML = '<div>自定义登录表单...</div>';
  //   // ... 拿到 token 后：
  //   ctx.saveAuth(JSON.stringify({ token: 'xxx' }));
  //   ctx.close();
  // },
  //
  // 方式三：网页登录
  //   点「登录」打开登录页，登录态由系统 WebView 保存；
  //   各数据接口的 fetch 请加 credentials: 'include' 携带 Cookie。
  // loginUrl: 'https://example.com/login',
  //
  // ===================== 登录过期处理（按需解开注释） =====================
  //
  // 1. 检测：数据接口发现登录失效（HTTP 401 / 业务码等）时抛出：
  //    throw new Error('AUTH_EXPIRED:登录已过期');
  //    （requestApi 已内置 401/403/40100 → AUTH_EXPIRED 的映射）
  //    宿主会先尝试 autoLogin 续期，失败后弹「重新登录」。
  //
  /**
   * 主动探测登录态（可选，启动/启用插件时调用）
   * @param {Object} params
   * @param {string} params.siteUrl 站源网址
   * @param {string} params.auth 已保存的登录凭据 JSON 字符串（可能为空）
   * @returns {Promise<boolean>} true=有效；false 或抛 AUTH_EXPIRED 视为过期
   */
  // async checkAuth(params) {
  //   const data = await requestApi('/user', { auth: params.auth });
  //   return !!data;
  // },
  //
  // 2. 自动续期（可选）：refreshToken 优先静默换新；不可用时用保存的账密重放登录。
  //    宿主在 autoLogin 成功后会自动重放失败的那次请求，用户全程无感。
  //
  /**
   * 自动续期（可选）
   * @param {Object} ctx 登录上下文（LoginCtx，见文件底部说明）
   * @returns {Promise<boolean>} true=续期成功（宿主自动重放原请求）；
   *   false=续期失败（宿主弹「重新登录」）
   */
  // async autoLogin(ctx) {
  //   const saved = JSON.parse(ctx.getAuth() || '{}');
  //   // 1) 优先用 refreshToken 换新 token（不碰账密，更安全）
  //   if (saved.refreshToken) {
  //     const data = await requestApi('/token', {
  //       method: 'POST',
  //       body: { refreshToken: saved.refreshToken }
  //     });
  //     if (data && data.token) {
  //       ctx.saveAuth(JSON.stringify(Object.assign({}, saved, { token: data.token })));
  //       return true;
  //     }
  //   }
  //   // 2) refreshToken 不可用 → 复用 loginByPassword（doLogin 同款）重放账密登录
  //   if (saved.account && saved.password) {
  //     try {
  //       // keepAuth = true：沿用保存的账密，下次仍可自动登录
  //       return !!(await loginByPassword(saved.account, saved.password, true, ctx));
  //     } catch (e) {
  //       return false;   // 密码被改/账号被封 → 弹手动重登
  //     }
  //   }
  //   return false;   // 没有任何可用原料 → 宿主弹「重新登录」
  // },
  //
  // 注意：账密自动登录的前提是用户在登录表单勾选了「自动登录」（账密明文落盘）；
  // 有验证码/风控的站点纯账密重放可能失败，这类站点请改用 renderLogin 自定义登录界面。
});

// ===================== 登录辅助函数（文件内共享，按需解开注释） =====================

/**
 * 登录上下文 LoginCtx（doLogin / renderLogin / checkAuth / autoLogin 共用）
 * @typedef {Object} LoginCtx
 * @property {function(): string} getAuth 读取已保存的登录凭据（JSON 字符串，未登录为空串）
 * @property {function(string): void} saveAuth 保存登录凭据（JSON 字符串，插件自定义结构，建议含 token/refreshToken）
 * @property {function(): void} clearAuth 清除登录凭据（登出时调用）
 * @property {function(): void} close 关闭登录面板（renderLogin / doLogin 成功后调用）
 * @property {function(string): void} openUrl 打开外部网页（系统浏览器或 WebView）
 * @property {Object} java 宿主桥对象（window.java，可用 java.log 打日志）
 */

/**
 * 账密登录：doLogin 与 autoLogin 共用同一份"请求登录接口 + 保存凭据"逻辑
 * @param {string} account 用户账号（来自登录表单 / 保存的凭据）
 * @param {string} password 用户密码（来自登录表单 / 保存的凭据）
 * @param {boolean} keepAuth 是否将账密随凭据保存（明文落盘），
 *   供下次 autoLogin 直接重放；仅用户勾选「自动登录」时传 true
 * @param {Object} ctx 登录上下文（LoginCtx，见上）
 * @returns {Promise<boolean>} 登录成功返回 true；失败抛错（调用方决定弹错还是转 false）
 */
// async function loginByPassword(account, password, keepAuth, ctx) {
//   const resp = await fetch('https://example.com/api/login', {
//     method: 'POST',
//     headers: { 'Content-Type': 'application/json' },
//     body: JSON.stringify({ account: account, password: password })
//   });
//   if (resp.status === 401 || resp.status === 403) throw new Error('AUTH_EXPIRED:账号或密码错误');
//   if (!resp.ok) throw new Error('登录接口失败：HTTP ' + resp.status);
//   const data = await resp.json();
//   if (!data.token) throw new Error('账号或密码错误');
//   ctx.saveAuth(JSON.stringify({
//     token: data.token,
//     refreshToken: data.refreshToken || '',
//     account: keepAuth ? account : '',
//     password: keepAuth ? password : ''
//   }));
//   return true;
// }

/**
 * ===================== 网络请求辅助函数（示例，可按站点习惯改写） =====================
 *
 * requestApi：统一的站点接口请求封装
 *   - 15s 超时（AbortController），超时抛「请求超时」
 *   - params.auth（宿主注入的凭据 JSON）自动解析为 Authorization: Bearer 头
 *   - Cookie 登录（loginUrl 方式）的站点改用 credentials: 'include' 携带 WebView Cookie
 *   - HTTP 401/403 或业务码 40100 → 抛 'AUTH_EXPIRED:...'，宿主自动走 autoLogin/重登
 *   - 业务码非 0 → 抛错并由宿主在界面展示
 *
 * @param {string} path   接口路径，如 '/feed?type=hot&offset=0'
 * @param {Object} options { method, body, auth, headers, timeout }
 * @returns {Promise<Object>} 站点接口返回的 JSON
 */
async function requestApi(path, options = {}) {
  const url = (options.baseUrl || 'https://example.com/api') + path;
  let authObj = {};
  if (options.auth) {
    try { authObj = JSON.parse(options.auth) || {}; } catch (e) { authObj = {}; }
  }
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, options.timeout || 15000);
  try {
    const resp = await fetch(url, {
      method: options.method || 'GET',
      headers: Object.assign(
        { 'Content-Type': 'application/json' },
        authObj.token ? { Authorization: 'Bearer ' + authObj.token } : {},
        authObj.cookie ? { Cookie: authObj.cookie } : {},
        options.headers || {}
      ),
      // Cookie 登录的站点（loginUrl 方式）解开下一行，让 fetch 携带 WebView Cookie：
      // credentials: 'include',
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    // HTTP 层登录失效 → 触发宿主 autoLogin / 重新登录弹窗
    if (resp.status === 401 || resp.status === 403) {
      throw new Error('AUTH_EXPIRED:登录已过期');
    }
    if (!resp.ok) throw new Error('接口请求失败：HTTP ' + resp.status);
    const data = await resp.json();
    // 业务层错误码（按站点实际返回结构调整）
    if (data.code !== undefined && data.code !== 0) {
      if (data.code === 40100) throw new Error('AUTH_EXPIRED:' + (data.msg || '登录已过期'));
      throw new Error('业务错误：' + (data.msg || data.code));
    }
    return data;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('请求超时：' + url);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * mapVideo：站点接口返回的视频对象 → 宿主视频对象的字段映射示例
 * 站点字段名几乎必然不同，按实际接口返回结构逐项替换右边的取值即可。
 */
function mapVideo(item) {
  return {
    id: String(item.id || item.vid),
    src: item.videoUrl || '',
    hlsSrc: item.hlsUrl || '',
    poster: item.cover || item.poster || '',
    author: '@' + String(item.nickname || item.author || '').replace(/^@+/, ''),
    title: item.title || item.desc || '',
    tags: (item.tags || []).map(function (t) { return t.indexOf('#') === 0 ? t : '#' + t; }),
    time: (item.createTime || '').replace('T', ' ').slice(0, 16),
    startTime: 0,                                  // 从第 0 秒起播（可设 0.1 跳过首帧黑屏）
    likes: item.likeCount || 0,
    comments: (item.comments || []).map(function (c) {
      return { user: c.userName, content: c.text };
    }),
    favs: item.collectCount || 0,
    shares: item.shareCount || 0
  };
}
