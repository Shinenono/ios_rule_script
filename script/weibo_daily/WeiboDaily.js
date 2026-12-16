// 微博 · 每日签到与积分 | Surge iOS | 1.1.1
// 仅供本人已登录的单账号。配合微博签到模块使用，勿将 Cookie 写入文件。
// 绑定时仅使用指定微博任务页的请求。定时执行只向 m.weibo.cn 发起 HTTPS 请求。
// 登录资料与状态保存在 Surge 的脚本存储中。运行「微博清除绑定」可移除。
(function () {
  'use strict';
  const BASE = 'https://m.weibo.cn';
  const ROOT = '/c/checkin';
  const SIGN = ROOT + '/ug/v2/signin/signin';
  const TASK = ROOT + '/getTask';
  const CLAIM = ROOT + '/ug/score/claim';
  const VIEW = '/api/container/getIndex';
  const CONFIG = '/api/config';
  const DETAIL = '/statuses/show';
  const ACTIONS = {
    like: {path: '/api/attitudes/create', name: '点赞', codes: ['act_like'], labels: ['限时点赞有礼','点赞'], max: 1},
    comment: {path: '/api/comments/create', name: '评论', codes: ['comment'], labels: ['评论'], max: 1},
    repost: {path: '/api/statuses/repost', name: '转发', codes: ['repost'], labels: ['转发微博'], max: 2},
    follow: {path: '/api/friendships/create', name: '关注', codes: ['follow'], labels: ['关注'], max: 2}
  };
  const LOCAL = Symbol('localError');
  const KEY = 'weiboDailyLocalV1';
  const BIND = /^https:\/\/m\.weibo\.cn\/c\/checkin\/(?:getTask|ug\/v2\/signin\/signin)\/?(?:\?|$)/;
  const input = typeof $argument === 'string' ? $argument.split('&') : [];
  const mode = input[0];
  const isPanel = typeof $input !== 'undefined' && $input && $input.purpose === 'panel';
  let completion = {};
  const byTimer = typeof $cronexp !== 'undefined' && typeof $trigger === 'undefined';
  const intercepted = typeof $request !== 'undefined';
  const options = {visit: input.includes('visit=1'), claim: input.includes('claim=1'), actions: input.includes('actions=1')};
  const clock = () => new Date(Date.now() + 28800000).toISOString();
  const day = () => clock().slice(0, 10);
  const stamp = () => clock().slice(5, 16).replace('T', ' ');
  const text = v => typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  const obj = v => v && typeof v === 'object' && !Array.isArray(v);
  const yes = v => v === true || v === 1 || v === '1' || v === 'true';
  const no = v => v === false || v === 0 || v === '0' || v === 'false';
  const validToken = v => typeof v === 'string' && /^[A-Za-z0-9._%+~=-]{1,256}$/.test(v);
  const validSub = v => typeof v === 'string' && /^[A-Za-z0-9._~+/%=-]{8,2048}$/.test(v);
  const safeAgent = v => typeof v === 'string' && /^[\x20-\x7e]{1,512}$/.test(v) ? v : '';
  const success = j => !!j && yes(j.ok) && !no(j.success) && !no(j.data && j.data.success);
  const number = v => /^\d{1,10}$/.test(text(v)) ? text(v) : '';
  const daily = () => ({date: day(), signed: '', points: '', views: [], claims: []});
  const id = () => String(Date.now()) + '-' + Math.random().toString(36).slice(2);
  function read() {
    const s = $persistentStore.read(KEY);
    if (!s) return {};
    const v = JSON.parse(s);
    if (!obj(v)) throw Error('storage');
    return v;
  }
  function save(v) {
    if (!$persistentStore.write(JSON.stringify(v), KEY)) throw Error('storage');
  }
  function note(title, detail) {
    console.log('[微博] ' + title + '\n' + detail);
    try { $notification.post('微博 · 每日签到与积分', title, detail); } catch (_) {}
  }
  function decode(v) {
    try { return decodeURIComponent(v); } catch (_) { return ''; }
  }
  function field(raw, key) {
    const item = raw.split('&').find(s => s.startsWith(key + '='));
    return item ? decode(item.slice(key.length + 1)) : '';
  }
  function header(h, k) {
    const name = Object.keys(h || {}).find(x => x.toLowerCase() === k);
    return name ? text(h[name]) : '';
  }
  function cookie(line, key) {
    const entry = line.split(';').map(s => s.trim()).find(s => s.startsWith(key + '='));
    return entry ? entry.slice(key.length + 1) : '';
  }
  function pickParams(raw) {
    const out = {};
    for (const k of ['from', 'aid', 'luicode', 'ua', 'v3revision', 'hash']) {
      const v = field(raw, k);
      if (/^[a-zA-Z0-9._~%+,=-]{1,220}$/.test(v) && (k !== 'hash' || v === 'task')) out[k] = v;
    }
    return out;
  }
  function actionPlan() {
    const raw = field(input.join('&'), 'plan');
    if (!raw || raw === '0') return {items: []};
    try {
      if (raw.length > 8000) throw Error('plan');
      const p = JSON.parse(raw), items = [];
      if (!obj(p) || Object.keys(p).some(k => !Object.prototype.hasOwnProperty.call(ACTIONS, k))) throw Error('plan');
      for (const kind of ['follow','like','comment','repost'].filter(k => Object.prototype.hasOwnProperty.call(p, k))) {
        const arr = p[kind];
        if (!Array.isArray(arr) || arr.length > ACTIONS[kind].max) throw Error('plan');
        for (const x of arr) {
          if (!obj(x) || Object.keys(x).some(k => !['id','text'].includes(k)) ||
              typeof x.id !== 'string' || !/^[1-9]\d{4,19}$/.test(x.id)) throw Error('plan');
          const needsText = kind === 'comment' || kind === 'repost';
          if (needsText && (typeof x.text !== 'string' || !x.text.trim() || x.text.length > 280)) throw Error('plan');
          if (!needsText && x.text !== undefined) throw Error('plan');
          if (needsText) encodeURIComponent(x.text); // 拒绝不完整的 Unicode 字符。
          if (!items.some(y => y.kind === kind && y.id === x.id)) items.push({kind, id: x.id, text: needsText ? x.text : ''});
        }
      }
      return {items};
    } catch (_) { return {items: [], invalid: true}; }
  }
  function bind() {
    if (!['bind', 'bind-once'].includes(mode) || !BIND.test($request.url) || $request.method !== 'GET') return;
    const v = read();
    const remaining = v.until - Date.now();
    const armed = remaining > 0 && remaining <= 180000;
    const firstBinding = mode === 'bind-once' && !v.session;
    if (!(armed || firstBinding) || v.lock > Date.now()) return;
    const h = $request.headers;
    const line = header(h, 'cookie');
    const sub = cookie(line, 'SUB');
    const raw = $request.url.split('?')[1] || '';
    const token = field(raw, 'st') || decode(cookie(line, 'XSRF-TOKEN'));
    if (!validSub(sub)) {
      if (!v.warned) {
        v.warned = true;
        save(v);
        note('未读到微博登录状态', '请确认已登录本人的微博 App，再重新进入任务中心。');
      }
      return;
    }
    // 开启临时模块可首次绑定。已有会话仅在手动开启重绑窗口后替换。
    save({session: {sub, token: validToken(token) ? token : '',
      agent: safeAgent(header(h, 'user-agent')), params: pickParams(raw)},
      boundAt: stamp(), today: daily(), actionHistory: obj(v.actionHistory) ? v.actionHistory : {}});
    note('登录状态已保存，尚未验证', '请关闭「微博 · 临时绑定」。已保存登录状态，定时运行结果请在微博核对。');
  }
  function status(v) {
    const lines = [];
    if (v.until > Date.now()) lines.push('等待打开微博任务中心，剩余 ' + Math.ceil((v.until - Date.now()) / 1000) + ' 秒');
    if (v.session) lines.push('绑定于 ' + v.boundAt + '（北京时间）');
    if (v.lock > Date.now()) lines.push('正在执行');
    if (v.paused) lines.push(v.paused + '，请到微博确认后重新绑定');
    if (v.last) lines.push(v.last);
    if (!lines.length) lines.push('启用新版临时绑定模块，再打开微博任务中心即可首次绑定。');
    note(v.session ? '已保存登录状态' : '尚未绑定', lines.join('\n'));
  }
  function arm(v) {
    if (v.lock > Date.now()) return note('正在执行', '请等本轮结束后再绑定。');
    v.until = Date.now() + 180000;
    delete v.warned;
    save(v);
    note('已开启 3 分钟绑定窗口', '请打开本人的微博「我 → 签到 / 任务中心」。首个匹配的登录状态会替换原绑定。');
  }
  // 日志只输出内置文字、计数和白名单状态字段，不输出原始响应或 URL。
  class Stop extends Error {
    constructor(reason, pause) { super(reason); this.pause = pause; }
  }
  function checkServer(j) {
    if (!obj(j)) return;
    const msg = [j.msg, j.message, j.error, j.errmsg, j.data && j.data.msg, j.data && j.data.message].map(text).join(' ');
    if (['20016','20017','10023'].includes(text(j.errno || j.error_code)))
      throw new Stop('微博限制操作频率', true);
    if (/安全验证|账号异常|操作频繁|频繁操作|访问频次|验证码|风险验证|访问受限|风控|访问频繁|验证身份|人机验证|请求过于频繁|captcha/i.test(msg))
      throw new Stop('微博要求验证或限制访问', true);
    if (/未登录|未登陆|需要登[录陆]|重新登[录陆]|请先登[录陆]|登[录陆](?:状态|信息)?已?(?:失效|过期)|身份过期|not logged in|invalid (?:st|token)|(?:st|token) (?:invalid|expired)/i.test(msg))
      throw new Stop('登录状态已失效', true);
  }
  function msgOf(j) {
    return [j.msg, j.message, j.errmsg, j.data && j.data.msg, j.data && j.data.message].map(text).join(' ');
  }
  function signResult(j) {
    const d = obj(j.data) ? j.data : {};
    const a = d.sign_in || d.signin || {};
    const msg = msgOf(j);
    if (/未签到|签到失败|明日再试|签到异常|暂不可签到/.test(msg) || no(a.signed) || no(a.is_signed) || no(a.is_sign)) return '';
    if (/已经?签到|重复签到|今日签过|今天签过/.test(msg)) return '今天已签到';
    if (!success(j)) return '';
    const count = number(a.continuous);
    if (Number(count) > 0) return '已签到 · 连续 ' + count + ' 天';
    if (yes(a.signed) || yes(a.is_signed) || yes(a.is_sign) || Number(number(a.dayth)) > 0 ||
        /签到成功/.test(msg)) return '已签到';
    return '';
  }
  function claimResult(j) {
    const msg = msgOf(j), d = obj(j.data) ? j.data : {};
    if (/未完成|领取失败|未达到|未满足|不足|不可领取|未达标|尚未|不能领取|暂时无法|未领取/.test(msg) || no(d.success)) return '';
    if (/已经?领取|已领过|重复领取|已发放/.test(msg)) return 'old';
    if (!success(j)) return '';
    if (yes(d.claimed) || yes(d.is_claimed) || yes(d.received) || yes(d.success) ||
        Number(number(d.score)) > 0 || Number(number(d.points)) > 0 ||
        /领取成功|已到账|发放成功|领取积分成功/.test(msg)) return 'new';
    return '';
  }
  function getList(j) {
    if (!success(j) || !obj(j.data)) return null;
    const d = j.data, a = d.actions;
    const lists = [a && a.daily, d.daily_tasks, d.task_list, d.tasks && d.tasks.daily, d.tasks, d.daily];
    for (const list of lists) {
      if (Array.isArray(list)) {
        if (list.length && !list.some(t => obj(t) && ['ename','name','title','action_id','actionId','task_name'].some(k => t[k] != null))) continue;
        return list.filter(obj).slice(0, 100);
      }
    }
    return null;
  }
  function taskInfo(t) {
    const label = [t.name, t.title, t.task_name].map(text).join(' ').trim();
    const code = text(t.ename || t.task_key).toLowerCase();
    const button = obj(t.button) ? t.button : {};
    const buf = [t.button_text, t.btn_text, t.button, t.status_text, t.status, button.text, button.title, t.action_text]
      .map(text).join(' ').trim();
    // getTask 日常列表：任务页与本机诊断对照确认 status=3 为已领取。
    // 未确认的其他数值不据此推断为可领取。
    const claimed = (t.status === 3 || t.status === '3') || [t.claimed,t.is_claimed,t.received,t.is_received,t.has_received,t.is_receive]
      .some(yes) || /已领取|已领过|已发放|已到账|已兑换|\bclaimed\b/i.test(buf);
    const block = /去完成|未完成|不可领取|暂不可领|已失效|已过期|明日再来/.test(buf);
    const can = [t.can_claim, t.can_receive, t.claimable, t.canClaim];
    const ready = !block && (can.some(yes) ||
      /(?:^|\s)(?:可领取|待领取|立即领取|领取|领奖|去领取|领取积分|领积分|领取奖励|claimable|claim)(?:\s|$)/i.test(buf));
    const done = claimed || ready || (!block && (yes(t.completed) || yes(t.is_finished) || yes(t.finished) ||
      yes(t.status) || /已完成|\bcompleted\b|\bfinished\b/i.test(buf)));
    const todo = !done && ([t.status,t.completed,t.is_finished,t.finished].some(no) ||
      /(?:^|\s)(?:未完成|去完成|去点赞|点赞|去评论|评论|去转发|转发|去关注|关注)(?:\s|$)/.test(buf));
    const action = number(t.action_id) || number(t.actionId);
    const key = action || (ready || claimed ? number(t.id) : '');
    const unsafe = /支付|购买|提现|兑换|转账|抽奖|开通|消费|捐赠|充值|绑定银行卡|下单|授权|贷款|借钱|投保|领券|分享得现金/.test(label + ' ' + buf);
    const claim = !unsafe && !claimed && !block && !can.some(no) &&
      (ready || (done && !!action)) && Number(key) > 0 ? key : '';
    let view = null;
    if (!done && !unsafe && !/签到|打卡|小组件|摸个鱼|观看|停留|[0-9]+\s*(?:秒|分钟)|视频|直播|广告|点赞|打榜|关注|转发|评论|邀请|下载|分享|答题|游戏|短剧/.test(label)) {
      if (code === 'hot_search' || /^(?:去|逛|看|访问|浏览|查看|逛逛|刷)?(?:微博)?热搜(?:榜)?$/.test(label))
        view = {id: '106003type=25&t=3&disable_hot=1&filter_type=realtimehot', name: '热搜'};
      else if (code === 'hot_weibo' || /^(?:去|看|访问|浏览|查看|刷)?热门微博$/.test(label))
        view = {id: '102803', name: '热门微博'};
      else if (code === 'fishery_visit' || /^(?:访问|浏览|逛逛|查看|去逛)/.test(label)) {
        // 只提取微博页面的数字 containerid，永远不请求任务下发的原始网址。
        for (const link of [t.scheme,t.url,t.link,t.jump_url,button.scheme,button.url]) {
          const url = text(link);
          let cid = '';
          if (/^(?:sinaweibo:\/\/pageinfo|https:\/\/m\.weibo\.cn\/(?:p\/index|api\/container\/getIndex))\?/.test(url))
            cid = field(url.split('?')[1], 'containerid');
          const m = /^https:\/\/m\.weibo\.cn\/p\/(\d{6,18})(?:[?#]|$)/.exec(url);
          if (m) cid = m[1];
          if (/^\d{6,18}$/.test(cid)) {
            view = {id: cid, name: code === 'fishery_visit' ? '渔场入口' : '微博页面'};
            break;
          }
        }
      }
    }
    const kinds = [['渔场签到',/渔场签到/], ['小组件',/小组件/], ['游戏',/摸个鱼|游乐园/],
      ['浏览',/hot_search|hot_weibo|访问|浏览|热搜|渔场/], ['点赞',/act_like|点赞/],
      ['评论',/comment|评论/], ['转发',/repost|转发/], ['关注',/follow|关注/], ['答题',/daily_answer|答题/],
      ['视频',/shortplay|liveshow|视频|短剧|直播/], ['通知',/push|通知/], ['打卡',/daka|打卡/]];
    const category = kinds.find(k => k[1].test(code + ' ' + label));
    return {claim, key, done, todo, claimed, ready, view, code, label, category: category ? category[0] : '其他'};
  }

  function taskDiagnostic(list, source) {
    // 只保留固定字段。未知文本、任务名、链接、会话和用户标识均不保存。
    const labels = ['答题挑战赛','限时点赞有礼','参与发博打卡','关注','转发微博','评论',
      '看短剧','看直播','摸个鱼','添加任务桌面小组件','微博渔场签到','开启通知','看热搜'];
    const fields = ['status','state','claimed','is_claimed','received','is_received','has_received',
      'is_receive','can_claim','can_receive','claimable','canClaim','completed','is_finished','finished',
      'button_text','btn_text','status_text','action_text','progress','current','total','count',
      'finish_count','total_count','target_count'];
    const words = ['已领取','已完成','未完成','待领取','领取','去领取','去完成','已失效',
      '去答题','去点赞','去打卡','关注','转发','评论','看短剧','看直播','摸个鱼','去添加','去签到',
      'claim','claimable','claimed','completed','finished','true','false'];
    function scalar(x) {
      if (typeof x === 'boolean') return String(x);
      if ((typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 10000) ||
          (typeof x === 'string' && /^(?:\d{1,4}|\d{1,4}\/\d{1,4})$/.test(x))) return String(x);
      if (typeof x === 'string' && words.includes(x)) return x;
      return x === null ? 'null' : Array.isArray(x) ? '[数组]' : obj(x) ? '[对象]' : '[其他值省略]';
    }
    const lines = ['[微博任务诊断 v1.1.1]', '北京时间 ' + stamp() + '，来源 ' + source,
      '日常任务 ' + list.length + ' 项；合作任务暂未处理。以下是接口状态快照，数字含义尚需核对。'];
    list.forEach((t, i) => {
      const row = taskInfo(t), name = labels.includes(row.label) ? row.label : row.category;
      const flags = [];
      for (const k of fields) if (Object.prototype.hasOwnProperty.call(t, k)) flags.push(k + '=' + scalar(t[k]));
      if (Object.prototype.hasOwnProperty.call(t, 'button')) {
        if (obj(t.button)) {
          for (const k of ['text','title','status','state'])
            if (Object.prototype.hasOwnProperty.call(t.button, k)) flags.push('button.' + k + '=' + scalar(t.button[k]));
        } else flags.push('button=' + scalar(t.button));
      }
      const state = row.claimed ? '识别为已领取' : row.ready ? '识别为待领取' : row.done ? '识别为已完成' : '未识别到完成标记';
      const supported = Object.values(ACTIONS).some(a => a.codes.includes(row.code) || a.labels.includes(row.label));
      const action = row.claimed ? '无需领取' : row.claim ? '可尝试领奖' : row.view ? '可尝试浏览' :
        supported ? '支持配置互动' : '未执行任务动作';
      const hasId = !!(number(t.action_id) || number(t.actionId) || number(t.id));
      lines.push((i + 1) + '. ' + name + ' | ' + state + ' | ' + action + '\n   ' +
        (flags.join(', ') || '没有匹配的状态字段') + '; 数字任务编号=' + (hasId ? '有' : '无'));
    });
    return lines.join('\n');
  }

  // 每次发起请求前确认绑定未被清除、没有跨天、没有另一个执行实例接手。
  async function run(v) {
    if (!v.session || !validSub(v.session.sub)) {
      if (!byTimer) status(v);
      else console.log('[微博] 尚未绑定，本轮跳过');
      return;
    }
    if (v.lock > Date.now() || v.until > Date.now() || v.paused) {
      if (!byTimer) status(v);
      else console.log('[微博] 运行中、正在绑定或已暂停，本轮跳过');
      return;
    }
    const started = Date.now();
    if (!v.today || v.today.date !== day()) v.today = daily();
    const s = v.session, d = v.today;
    const previous = d.signed;
    const owner = v.owner = id();
    v.lock = started + 110000;
    save(v);
    function active() { return read().owner === owner; }
    function checkpoint() {
      if (!active()) throw new Stop('绑定已变更', false);
      save(v);
    }
    async function request(method, path, args, beforeSend) {
      if (!active()) throw new Stop('绑定已变更', false);
      if (day() !== d.date || Date.now() - started > 83000) throw new Stop('本轮到时，剩余项目待下次检查', false);
      if (!(method === 'get' ? [CONFIG, SIGN, TASK, CLAIM, VIEW, DETAIL].includes(path) :
          method === 'post' && Object.values(ACTIONS).some(x => x.path === path))) throw new Stop('请求已阻止', false);
      const q = Object.keys(args).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(args[k])).join('&');
      const headers = {
        'Accept': 'application/json, text/plain, */*',
        'Referer': BASE + ROOT,
        'X-Requested-With': 'XMLHttpRequest',
        'Cookie': 'SUB=' + s.sub
      };
      if (safeAgent(s.agent)) headers['User-Agent'] = s.agent;
      if (validToken(s.token)) {
        headers['Cookie'] += '; XSRF-TOKEN=' + s.token;
        headers['X-XSRF-TOKEN'] = s.token;
      }
      if (method === 'post') {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        headers['Origin'] = BASE;
        headers['Referer'] = BASE + (path === ACTIONS.repost.path ? '/compose/repost' :
          path === ACTIONS.follow.path ? '/u/' + args.uid : '/detail/' + args.id);
      }
      const req = {url: BASE + path + (method === 'get' && q ? '?' + q : ''), headers, timeout: 6,
        'auto-redirect': false, 'auto-cookie': false, insecure: false};
      if (method === 'post') req.body = q;
      if (beforeSend) beforeSend();
      const r = await new Promise(resolve => {
        $httpClient[method](req, (err, response, data) => {
          resolve({err: !!err, status: Number(response && response.status), body: data});
        });
      });
      const code = r.status;
      if (code === 401 || code === 403 || code === 429) throw new Stop('微博限制访问（HTTP ' + code + '）', true);
      if (code >= 300 && code < 400) throw new Stop('微博要求跳转，请核对登录状态', true);
      if (r.err || !code || code >= 500) throw new Stop('网络或服务异常，未确认的操作请到微博核对', false);
      if (code !== 200) return {ok: 0, [LOCAL]: 'HTTP ' + code};
      if (typeof r.body !== 'string' || r.body.length > 3000000) return {ok: 0, [LOCAL]: '响应异常'};
      if (/^\s*</.test(r.body) && /验证码|人机验证|安全验证|passport\.weibo|微博登录|visitor system/i.test(r.body))
        throw new Stop('微博返回登录或验证页', true);
      let j;
      try { j = JSON.parse(r.body); } catch (_) {}
      if (!obj(j)) return {ok: 0, [LOCAL]: '返回格式变化'};
      checkServer(j);
      return j;
    }
    const get = (path, args) => request('get', path, args);

    const info = [];
    let issue = '', phase = '登录检查', diagnosticUpdated = false;
    const plan = actionPlan();
    async function taskList() {
      const p = {v3revision: s.params.v3revision || '1'};
      if (s.params.aid) p.aid = s.params.aid;
      p.st = s.token;
      const response = await get(TASK, p);
      const list = getList(response);
      v.diagnostic = list === null ? '[微博任务诊断 v1.1.1]\n北京时间 ' + stamp() + '，本轮未识别到日常任务列表' : taskDiagnostic(list, '任务列表');
      diagnosticUpdated = true;
      checkpoint();
      return response;
    }
    async function interact(rows) {
      if (!options.actions) return rows;
      if (plan.invalid) { info.push('互动配置格式错误，本轮不执行互动'); return rows; }
      if (!plan.items.length) { info.push('自动互动待配置，请填写指定微博、博主及文案'); return rows; }
      const history = v.actionHistory = obj(v.actionHistory) ? v.actionHistory : {};
      for (const item of plan.items) {
        const spec = ACTIONS[item.kind];
        const matches = r => spec.codes.includes(r.code) || spec.labels.includes(r.label);
        const row = rows.find(matches);
        if (!row || row.done) continue;
        if (!row.todo) { info.push(spec.name + '任务状态不明，请查看任务诊断'); continue; }
        const key = item.kind + ':' + item.id, record = history[key];
        const permanent = item.kind === 'like' || item.kind === 'follow';
        if (record && (record.date === day() || ['pending','uncertain'].includes(record.state) ||
            permanent && ['accepted','existing'].includes(record.state))) {
          info.push(spec.name + '目标已处理或待核对，跳过重复操作');
          continue;
        }
        const used = Object.keys(history).filter(k => k.startsWith(item.kind + ':') && history[k].date === day()).length;
        if (used >= spec.max) { info.push(spec.name + '已达今日配置上限'); continue; }
        if (Object.keys(history).length >= 2000 && !record) {
          info.push('本机互动记录已满，暂停新增互动'); break;
        }
        phase = spec.name + '任务';
        if (item.kind === 'like') {
          const detail = await get(DETAIL, {id: item.id});
          const post = obj(detail.data) ? detail.data : {};
          if (!success(detail) || text(post.idstr || post.mid || post.id) !== item.id) {
            info.push('点赞目标未验证，本轮跳过'); continue;
          }
          if (yes(post.attitudes_status)) {
            history[key] = {date: day(), state: 'existing'}; checkpoint();
            info.push('指定微博已经点赞，请配置新的目标'); continue;
          }
          if (!post.user || !yes(post.user.following)) {
            info.push('点赞任务要求关注博文，尚未确认已关注该作者'); continue;
          }
        }
        const args = {st: s.token};
        if (item.kind === 'follow') args.uid = item.id;
        else { args.id = item.id; if (item.kind !== 'like') args.mid = item.id; }
        if (item.kind === 'like') args.attitude = 'heart';
        if (item.kind === 'comment' || item.kind === 'repost') args.content = item.text;
        if (item.kind === 'repost') args.dualPost = '0';
        // 发送前持久化。超时或进程被终止后不能自动重发公开内容。
        const reply = await request('post', spec.path, args, () => {
          history[key] = {date: day(), state: 'pending'};
          checkpoint();
        });
        const accepted = success(reply);
        const rejected = no(reply.ok) && !reply[LOCAL];
        history[key].state = accepted ? 'accepted' : rejected ? 'rejected' : 'uncertain';
        checkpoint();
        info.push(spec.name + (accepted ? '接口已接受，正在复查任务' : rejected ? '未被接口接受，本轮不重试' : '结果待核对，不自动重发'));
        await new Promise(resolve => setTimeout(resolve, 1500));
        phase = '复查' + spec.name + '进度';
        const refreshed = getList(await taskList());
        if (refreshed === null) {
          info.push('任务进度无法复查，停止后续互动');
          return []; // 不用旧状态继续互动或领奖。
        }
        rows = refreshed.map(taskInfo);
        const confirmed = rows.find(matches);
        info.push(spec.name + (confirmed && confirmed.done ? '任务已确认完成' : '任务尚未确认完成'));
        if (!accepted) break;
      }
      return rows;
    }
    async function tasks(sign) {
      phase = '任务列表';
      const response = await taskList();
      let list = getList(response);
      let fromSign = false;
      if (list === null && sign) {
        list = getList(sign);
        fromSign = list !== null;
      }
      if (list === null) {
        info.push('未读到任务列表' + (response[LOCAL] ? '（' + response[LOCAL] + '）' : '') + '，请在微博核对');
        return;
      }
      if (fromSign) {
        v.diagnostic = taskDiagnostic(list, '签到页');
        diagnosticUpdated = true;
        checkpoint();
        info.push('使用签到页附带的任务列表');
      }
      if (!list.length) { info.push('当次任务列表为空'); return; }

      let rows = list.map(taskInfo);
      rows = await interact(rows);
      const seen = new Set(d.views), visited = [];
      if (options.visit) {
        phase = '浏览任务';
        for (const row of rows) {
          const item = row.view;
          if (!item || seen.has(item.id) || visited.length >= 3) continue;
          seen.add(item.id);
          const j = await get(VIEW, {containerid: item.id, openApp: '0'});
          const got = success(j) && obj(j.data) && Array.isArray(j.data.cards) && j.data.cards.length > 0;
          if (got) { d.views.push(item.id); checkpoint(); }
          visited.push({row, got});
        }
        if (visited.length) {
          phase = '复查浏览进度';
          const after = getList(await taskList());
          if (after !== null) rows = after.map(taskInfo);
          for (const x of visited) {
            const old = x.row;
            const eq = t => old.key && t.key ? old.key === t.key :
              old.code && t.code ? old.code === t.code : old.label && old.label === t.label;
            const credited = after !== null && rows.some(t => eq(t) && t.done);
            info.push(old.view.name + (credited ? '任务已完成' : x.got ? '已访问，微博尚未确认完成' : '未读到内容'));
          }
        }
      }
      let claimed = 0, already = 0, attempted = 0, extra = 0;
      const pending = [], handled = new Set(d.claims);
      if (options.claim) {
        phase = '领取积分';
        for (const row of rows) {
          const key = row.claim;
          if (!key || handled.has(key)) continue;
          handled.add(key);
          if (attempted >= 5) { extra++; continue; }
          attempted++;
          const r = claimResult(await get(CLAIM, {action_id: key, st: s.token}));
          if (r) {
            if (r === 'new') claimed++; else already++;
            d.claims.push(key);
            checkpoint();
          } else pending.push(key);
        }
        if (pending.length) {
          phase = '复查领取状态';
          const updated = getList(await taskList());
          if (updated !== null) {
            rows = updated.map(taskInfo);
            for (const key of pending) {
              if (rows.some(r => r.key === key && r.claimed)) {
                d.claims.push(key); already++;
              }
            }
            checkpoint();
          }
        }
      }
      const unconfirmed = attempted - claimed - already;
      if (attempted) {
        const parts = [];
        if (claimed) parts.push('领取成功 ' + claimed + ' 项');
        if (already) parts.push('显示已领取 ' + already + ' 项');
        if (unconfirmed) parts.push('领取待核对 ' + unconfirmed + ' 项');
        info.push(parts.join('，'));
      } else if (options.claim) info.push('没有识别到新的可领积分');
      if (extra) info.push('另有 ' + extra + ' 项待下次检查');
      const manual = rows.filter(x => !x.done || (x.ready && !x.claimed && (!x.claim || !options.claim)));
      const receivedCount = rows.filter(x => x.claimed).length;
      const names = Array.from(new Set(manual.map(x => x.category))).slice(0, 5).join('、');
      info.push('列表 ' + rows.length + ' 项' + (receivedCount ? '，已领取 ' + receivedCount + ' 项' : '') + (manual.length ?
        '，请在微博查看 ' + manual.length + ' 项（' + names + '）' : ''));
      info.push('发博打卡、答题、计时观看、游戏及合作任务尚未接入');
    }
    try {
      const cfg = await get(CONFIG, {});
      const c = obj(cfg.data) ? cfg.data : {};
      if (no(c.login)) throw new Stop('登录状态已失效', true);
      if (!success(cfg) || !yes(c.login)) throw new Stop('无法确认登录' + (cfg[LOCAL] ? '（' + cfg[LOCAL] + '）' : ''), false);
      if (validToken(c.st)) s.token = c.st;
      if (!validToken(s.token)) throw new Stop('缺少验证参数，请重新进入任务中心', true);
      checkpoint();
      let sign;
      if (!previous) {
        phase = '每日签到';
        sign = await get(SIGN, Object.assign({v3revision: '1', hash: 'task'}, s.params, {st: s.token}));
        d.signed = signResult(sign);
        if (success(sign) && obj(sign.data)) {
          const p = sign.data.header && sign.data.header.points;
          d.points = number(obj(p) ? p.value : p);
        }
        if (!d.signed) info.push('签到未确认' + (sign[LOCAL] ? '（' + sign[LOCAL] + '）' : '') + '，请在微博核对');
        checkpoint();
      }
      if (options.visit || options.claim || options.actions) await tasks(sign);
      else info.push('仅签到模式');
    } catch (e) {
      if (!active()) return;
      issue = phase + '未完成，' + (e instanceof Stop ? e.message : '脚本运行异常');
      if (e instanceof Stop && e.pause) {
        v.paused = e.message;
        issue += '。已暂停，请到微博确认后重新绑定';
      }
    } finally {
      if (active()) {
        const title = d.signed || (issue ? '签到未确认' : '请核对签到');
        if (previous) info.unshift('今日已确认，跳过重复签到');
        if (d.points) info.push('签到页积分快照 ' + d.points);
        if (issue) info.unshift(issue);
        v.last = stamp() + '  ' + title + '\n' + info.join('\n');
        delete v.owner; delete v.lock;
        save(v);
        note(title, info.join('\n'));
        if (diagnosticUpdated) console.log(v.diagnostic);
      }
    }
  }

  function panelResult(v) {
    const lines = ['点右上角刷新按钮执行签到与任务'];
    let style = 'info';
    if (!v.session) {
      lines.push('尚未绑定，请启用临时绑定模块并打开微博任务中心');
    } else if (v.lock > Date.now()) {
      lines.push('正在执行，请稍候');
    } else if (v.until > Date.now()) {
      lines.push('正在等待重新绑定，请先打开微博任务中心');
    } else if (v.paused) {
      lines.push(v.paused + '，请在微博确认后重新绑定');
      style = 'alert';
    }
    if (v.last) {
      lines.push('最近记录（北京时间）' + String(v.last));
      if (style === 'info' && !(v.lock > Date.now()) && !(v.until > Date.now())) {
        style = /未完成|未确认|待核对/.test(v.last) ? 'alert' :
          v.today && v.today.date === day() && v.today.signed ? 'good' : 'info';
      }
    }
    return {title: '微博 · 手动签到', content: lines.join('\n'), style};
  }

  async function main() {
    if (intercepted) return bind();
    if (mode === 'clear') {
      if ($persistentStore.read(KEY) !== null && !$persistentStore.write(null, KEY))
        throw Error('storage');
      if ($persistentStore.read(KEY)) throw Error('storage');
      return note('已清除本机绑定及记录', '不会退出微博 App。停用时请同时关闭两个模块。');
    }
    const v = read();
    if (mode === 'plan') {
      const p = actionPlan();
      if (p.invalid) return note('互动配置格式错误', '请检查模块 plan 参数，尚未发送互动请求。');
      const counts = Object.keys(ACTIONS).map(k => ACTIONS[k].name + ' ' + p.items.filter(x => x.kind === k).length + ' 项');
      return note(options.actions ? '自动互动已开启' : '自动互动已关闭',
        counts.join('，') + (p.items.length ? '\n仅对配置对象执行，任务完成后停止该类操作。' : '\n尚未配置互动对象和文案。'));
    }
    if (mode === 'diagnose') {
      console.log(v.diagnostic || '[微博任务诊断 v1.1.1]\n尚无快照，请先运行「微博签到与任务」');
      return;
    }
    if (mode === 'panel-run') {
      // 进入策略组或自动刷新时只显示本机记录，点按刷新才发起签到。
      if (!isPanel || (typeof $trigger !== 'undefined' && $trigger === 'button')) await run(v);
      completion = panelResult(read());
      return;
    }
    if (mode === 'arm') return arm(v);
    if (mode === 'run') return run(v);
    if (['bind', 'bind-once'].includes(mode)) return note('请打开微博任务中心', '此脚本由微博页面请求触发，无须手动执行。');
    return status(v);
  }
  main().catch(() => {
    if (mode === 'panel-run') completion = {title: '微博 · 手动签到',
      content: '操作未完成，请检查脚本存储和配置', style: 'error'};
    note('操作未完成', '请检查 Surge 脚本存储和配置。必要时运行「微博清除绑定」后再绑定。');
  }).finally(() => $done(completion));
})();
