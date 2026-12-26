/**
 * 短视频插件示例（.js）—— 含完整演示数据实现
 *
 * 安装方式：
 *   1) 页面右上角「插件」→ URL 安装 / 粘贴代码 / 选择本文件
 *   2) 宿主调用：window.ShortVideoPlugins.install(code)（code 为本文件文本）
 *
 * 插件通过 registerShortVideoPlugin() 注册，支持同步或返回 Promise。
 * 本文件开箱即用：内置模拟数据 + 公共测试视频，安装后可直接体验全部功能
 * （分类/列表/搜索/用户主页/评论）。接入真实站点时，
 * 将各接口内的模拟数据替换为 requestApi 请求（每个接口均有注释示例）。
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
  description: '演示插件：内置模拟数据 + 公共测试视频，可体验分类/搜索/用户主页/评论',
  // 当前页面 URL 包含任一字符串 / 匹配正则时自动启用
  match: ['example.com'],
  // 站源网址：作为 params.siteUrl 传给各接口；也可在「设置」页修改并保存
  siteUrl: 'https://example.com',

  /**
   * 可选：插件配置（配置的唯一入口，切换插件时自动生效）
   * @type {Object}
   * maxVideos         每分类缓存视频数上限
   * preloadThreshold  预加载阈值（滑到倒数第 N 个时预加载下一页）
   * preloadCount      预加载数量
   * storageTime       缓存有效期（小时），0 为不过期
   * defaultCategory   默认分类 key（须在 getCategories 返回的分类内，否则回落第一个）
   */
  // config: {
  //   maxVideos: 30,
  //   preloadThreshold: 3,
  //   preloadCount: 2,
  //   storageTime: 24,
  //   defaultCategory: 'recommend'
  // },

  /**
   * 自定义顶部分类（分类的唯一来源，页面初始为空；
   * 未实现/返回空时退化为单个「推荐」占位分类）
   * @param {Object} params { siteUrl, auth }
   * @returns {Promise<Array<{key: string, name: string}> | string[]> | Array}
   *         元素支持 { key, name } 或纯字符串；key 会去重
   */
  async getCategories(params) {
    // ---- 真实站点请求示例（接入真实站点时解开注释，删除下面的模拟数据） ----
    // const data = await requestApi('/categories', { auth: params.auth });
    // return (data.list || []).map(function (c) { return { key: c.id, name: c.title }; });

    // 演示分类（与 getVideoList 的 catMap 一一对应）
    return [{
      key: 'recommend',
      name: '推荐'
    }, {
      key: 'hot',
      name: '热门'
    }, {
      key: 'tech',
      name: '科技'
    }, {
      key: 'life',
      name: '生活'
    }, {
      key: 'music',
      name: '音乐'
    }, {
      key: 'game',
      name: '游戏'
    }];
  },

  /**
   * 获取视频列表
   * @param {Object} params { key, category, refresh, offset, siteUrl, auth }
   *   category 为 getCategories 返回的分类字典项 { key, name }（未找到为 null），取名称用 params.category?.name           
   *                        auth = 已保存的登录凭据（插件登录体系，见下）
   * @returns {Promise<{list: Array, hasMore: boolean}>}
   */
  async getVideoList(params) {
    const p = typeof params === 'string' ? JSON.parse(params || '{}') : (params || {});
    const offset = p.offset || 0;

    // ---- 真实站点请求示例（接入真实站点时解开注释，删除下面的模拟数据） ----
    // const data = await requestApi('/feed?type=' + encodeURIComponent(p.key) + '&offset=' + offset, {
    //   auth: p.auth   // 宿主注入的登录凭据（JSON 字符串），requestApi 内部已解析为请求头
    // });
    // return {
    //   list: (data.items || []).map(mapVideo),
    //   hasMore: !!data.hasMore
    // };

    // 演示数据：批量生成模拟视频
    const batchSize = offset === 0 ? 4 : (2 + Math.floor(Math.random() * 3));
    const catMap = {
      recommend: {
        author: '@推荐君',
        title: '精选内容',
        tags: ['#推荐', '#热门']
      },
      hot: {
        author: '@热榜君',
        title: '今日最火 🔥',
        tags: ['#热门', '#爆款']
      },
      tech: {
        author: '@极客',
        title: 'AI 新突破',
        tags: ['#AI', '#科技']
      },
      life: {
        author: '@生活家',
        title: '日常 vlog',
        tags: ['#Vlog', '#日常']
      },
      music: {
        author: '@音乐人',
        title: '即兴演奏 🎹',
        tags: ['#音乐', '#钢琴']
      },
      game: {
        author: '@游戏王',
        title: '精彩操作',
        tags: ['#游戏', '#吃鸡']
      }
    };
    const catInfo = catMap[p.key] || catMap.recommend;
    const baseAuthors = ['@萌宠日记', '@光影捕手', '@技术流', '@美食家', '@旅行者'];
    const baseTitles = ['悠闲午后', '城市夜景', '多彩生活', '烘焙时光', '海边日落'];

    const list = [];
    for (let i = 0; i < batchSize; i++) {
      const idx = offset + i;
      const useHLS = Math.random() > 0.5;
      const src = useHLS ?
        'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' :
        'https://www.w3schools.com/html/mov_bbb.mp4';
      const now = new Date();
      const timeStr = now.toISOString().replace('T', ' ').slice(0, 16);
      const author = i === 0 ? catInfo.author : baseAuthors[i % baseAuthors.length];
      const title = i === 0 ? catInfo.title : baseTitles[i % baseTitles.length] + ` ${i}`;
      const tags = i === 0 ? catInfo.tags.slice() : ['#新鲜', '#推荐'].slice(0, 1 + i % 2);

      list.push({
        id: Date.now() + idx,
        src: src,
        poster: `https://picsum.photos/seed/${Date.now() + idx}/720/1280`,
        author: author,
        title: title,
        tags: tags,
        time: timeStr,
        startTime: Math.random() * 5,
        likes: Math.floor(Math.random() * 300) + 50,
        comments: [{
          user: '路人甲',
          content: '前排围观'
        }, {
          user: '小可爱',
          content: '太棒了！'
        }]
      });
    }
    return {
      list: list,
      hasMore: true
    };
  },

  /**
   * 获取视频媒体地址（列表未给出 src 时用于解析）
   * @returns {Promise<{src?: string, hlsSrc?: string}> | string}
   */
  getVideoMedia(video) {
    // ---- 二次解析示例（列表未直接给出播放地址时） ----
    // if (video.playId) {
    //   const data = await requestApi('/play/' + encodeURIComponent(video.playId));
    //   return { src: data.url, hlsSrc: data.hls };
    // }
    return {
      src: video.src,
      hlsSrc: video.hlsSrc
    };
  },

  /**
   * 搜索接口（顶部搜索按钮，结果双列展示）
   * @param {Object} params { keyword, offset, key, siteUrl, auth }
   * @returns {Promise<Array | {list: Array, hasMore: boolean}>}
   */
  async searchVideo(params) {
    const p = typeof params === 'string' ? JSON.parse(params || '{}') : (params || {});
    const kw = (p.keyword || '').trim();
    const offset = p.offset || 0;

    // ---- 真实站点请求示例 ----
    // const data = await requestApi('/search?wd=' + encodeURIComponent(kw) + '&offset=' + offset, {
    //   auth: p.auth
    // });
    // return { list: (data.items || []).map(mapVideo), hasMore: !!data.hasMore };

    // 演示数据：按关键词生成模拟结果
    const count = 6;
    const list = [];
    for (let i = 0; i < count; i++) {
      const idx = offset + i;
      const useHLS = Math.random() > 0.5;
      list.push({
        id: 'search-' + (kw || 'kw') + '-' + idx,
        src: useHLS ?
          'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' :
          'https://www.w3schools.com/html/mov_bbb.mp4',
        poster: `https://picsum.photos/seed/search-${encodeURIComponent(kw || 'kw')}-${idx}/720/1280`,
        author: '@搜索达人',
        title: (kw ? '【' + kw + '】' : '') + '相关视频 ' + (idx + 1),
        tags: kw ? ['#' + kw, '#搜索'] : ['#搜索'],
        time: new Date().toISOString().replace('T', ' ').slice(0, 16),
        startTime: 0.1,
        likes: Math.floor(Math.random() * 500) + 20,
        comments: [{
          user: '路人甲',
          content: '搜出来的视频'
        }]
      });
    }
    return {
      list: list,
      hasMore: true
    };
  },

  /**
   * 用户信息（点击作者名/头像进入用户主页时调用）
   * @param {Object} params { author, video, siteUrl }
   * @returns {Promise<{name, avatar, desc, fans, likes}>}
   */
  async getUserInfo(params) {
    const p = typeof params === 'string' ? JSON.parse(params || '{}') : (params || {});
    const v = p.video || {};
    // ---- 真实站点请求示例 ----
    // const data = await requestApi('/user?name=' + encodeURIComponent(p.author));
    // return { name: data.nickname, avatar: data.avatar, desc: data.bio, fans: data.fans, likes: data.likes };
    return {
      name: p.author || v.author || '@未知用户',
      avatar: v.avatar || 'https://picsum.photos/seed/user/100/100',
      desc: '这位用户很懒，什么都没有留下～',
      fans: Math.floor(Math.random() * 100000) + 100,
      likes: Math.floor(Math.random() * 500000) + 1000
    };
  },

  /**
   * 用户视频列表（用户主页作品区，支持滚动加载）
   * @param {Object} params { author, info, offset, siteUrl, auth }
   * @returns {Promise<Array | {list: Array, hasMore: boolean}>}
   */
  async getUserVideos(params) {
    const p = typeof params === 'string' ? JSON.parse(params || '{}') : (params || {});
    const author = p.author || (p.video && p.video.author) || '@未知用户';
    const offset = p.offset || 0;

    // ---- 真实站点请求示例 ----
    // const data = await requestApi('/user/videos?name=' + encodeURIComponent(author) + '&offset=' + offset, {
    //   auth: p.auth
    // });
    // return { list: (data.items || []).map(mapVideo), hasMore: !!data.hasMore };

    // 演示数据
    const count = 9;
    const list = [];
    for (let i = 0; i < count; i++) {
      const idx = offset + i;
      const useHLS = Math.random() > 0.5;
      list.push({
        id: 'user-' + author + '-' + idx,
        src: useHLS ?
          'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' :
          'https://www.w3schools.com/html/mov_bbb.mp4',
        poster: `https://picsum.photos/seed/user-${encodeURIComponent(author)}-${idx}/720/1280`,
        author: author,
        title: 'TA 的作品 ' + (idx + 1),
        tags: ['#作品'],
        time: new Date().toISOString().replace('T', ' ').slice(0, 16),
        startTime: 0.1,
        likes: Math.floor(Math.random() * 1000) + 10,
        comments: [{
          user: '粉丝',
          content: '支持！'
        }]
      });
    }
    return {
      list: list,
      hasMore: true
    };
  },

  /**
   * 评论列表（点击评论按钮时调用，底部半屏面板展示，触底翻页）
   * @param {Object} params { video, offset, limit, siteUrl, auth }
   * @returns {Promise<Array | {list: Array, hasMore: boolean, total?: number}>}
   *          评论项字段：{ user, content, avatar?, time?, likes? }
   */
  async getComments(params) {
    const p = typeof params === 'string' ? JSON.parse(params || '{}') : (params || {});
    const v = p.video || {};
    const offset = p.offset || 0;
    const limit = p.limit || 20;

    // ---- 真实站点请求示例 ----
    // const data = await requestApi('/comments?vid=' + encodeURIComponent(v.id) +
    //   '&offset=' + offset + '&limit=' + limit, { auth: p.auth });
    // return {
    //   list: (data.items || []).map(function (c) {
    //     return { user: c.nickname, content: c.text, avatar: c.avatar, time: c.createTime, likes: c.likeCount };
    //   }),
    //   hasMore: !!data.hasMore,
    //   total: data.total
    // };

    // 演示数据：视频自带评论 + 生成的模拟评论（offset 分页）
    const total = 46;
    const seed = (Array.isArray(v.comments) ? v.comments : []).map(function(c) {
      return {
        user: c.user || '匿名用户',
        content: c.content || ''
      };
    });
    const names = ['小可爱', '路人甲', '光影捕手', '技术流', '美食家', '旅行者', '夜猫子'];
    const texts = [
      '前排围观', '太棒了！', '这个必须点赞', '学到了学到了',
      '画面好美', '求出处', '已经三连', '笑死我了'
    ];
    const list = [];
    for (let i = 0; i < limit && offset + i < total; i++) {
      const idx = offset + i;
      if (idx < seed.length) {
        list.push(seed[idx]);
      } else {
        list.push({
          user: names[idx % names.length],
          content: texts[idx % texts.length] + ' ' + (idx + 1),
          time: Date.now() - (idx + 1) * 3600 * 1000,
          likes: (idx * 7) % 99
        });
      }
    }
    return {
      list: list,
      hasMore: offset + list.length < total,
      total: total
    };
  },

  /**
   * 可选：滑到某个视频时动态更新信息
   * 返回要更新的字段对象，或 null 表示不更新
   */
  // async getVideoInfo(video) {
  //   return null;
  // }

  /**
   * 可选：发送评论（未实现时宿主仅本地保存）
   * @param {Object} params { video, content, siteUrl, auth }
   * @returns {Promise<boolean|Object>} 失败请抛错（宿主会提示并撤回该条评论）
   */
  // async addComment(params) {
  //   const { video, content, auth } = params || {};
  //   await requestApi('/comments', {
  //     method: 'POST',
  //     auth: auth,
  //     body: { vid: video.id, content: content }
  //   });
  //   return true;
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
