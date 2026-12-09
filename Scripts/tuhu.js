/**
 * 脚本名称：途虎养车
 * 活动规则：每日签到可获取积分奖励
 * 脚本说明：重写抓取 cl-gateway 域名的 Authorization 头即可获取 Token，支持多账号，兼容 NE / Node.js 环境。
 * 环境变量：TUHU_TOKEN（必填，JSON 数组）、TUHU_BLACKBOX、TUHU_BLACKBOX_API、CODESERVER_ADDRESS、CODESERVER_FUN
 * 更新时间：2026-12-09（修复 Token 抓取域名 / 修正登录接口 / 移除无用的 blackbox 依赖）
 * 脚本作者：@FoKit，修复blackBox by @Sliverkiss，DSbox 修正 by @haoyu592

# BoxJs订阅：https://raw.githubusercontent.com/FoKit/Scripts/main/boxjs/fokit.boxjs.json

-------------- Quantumult X 配置 --------------
[MITM]
hostname = cl-gateway.tuhu.cn, api.tuhu.cn

[rewrite_local]
^https:\/\/cl-gateway\.tuhu\.cn\/ url script-request-header https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/tuhu.js

[task_local]
17 7 * * * https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/tuhu.js, tag=途虎养车, img-url=https://raw.githubusercontent.com/FoKit/Scripts/main/images/tuhu.png, enabled=true

------------------ Surge 配置 -----------------
[MITM]
hostname = cl-gateway.tuhu.cn, api.tuhu.cn

[Script]
途虎养车# = type=http-request,pattern=^https:\/\/cl-gateway\.tuhu\.cn\/,requires-body=0,max-size=0,script-path=https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/tuhu.js
途虎养车 = type=cron,cronexp=17 7 * * *,timeout=120,script-path=https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/tuhu.js,script-update-interval=0

*/

const $ = new Env('途虎养车');
$.is_debug = ($.isNode() ? (process.env['IS_DEBUG'] || process.env['IS_DEDUG']) : $.getdata('is_debug')) || 'false';  // 调试模式
$.token = ($.isNode() ? process.env['TUHU_TOKEN'] : $.getdata('tuhu_token')) || '';  // Token（JSON 数组字符串）
$.blackbox = ($.isNode() ? process.env['TUHU_BLACKBOX'] : $.getdata('tuhu_blackbox')) || '';  // blackbox（实测非必需，留空即可）
$.bbApi = ($.isNode() ? process.env['TUHU_BLACKBOX_API'] : $.getdata('tuhu_blackbox_api')) || '';  // 可选：第三方取码地址
$.tokenArr = (() => {
    const raw = $.toObj($.token);
    if (Array.isArray(raw)) return raw.filter(Boolean);
    return typeof $.token === 'string' && $.token.trim() ? [$.token.trim()] : [];  // 兼容直接填裸 token
})();
$.appid = 'wx27d20205249c56a3';  // 小程序 appId
$.messages = [];


// 统一提取错误信息（响应可能是 JSON 对象，也可能是一段 JSON 字符串）
function errMsg(res) {
    if (!res) return '请求无响应';
    if (typeof res === 'string') return res;
    return res.message || $.toStr(res);
}

// 主函数
async function main() {
    // 可选：配置了 CodeServer 才走「取码换 Token」，否则直接用 TUHU_TOKEN
    await getWxCode();
    for (let i = 0; i < ($.codeList || []).length; i++) {
        $.token = '';
        $.wx_code = $.codeList[i];
        await getToken();
        if (!$.token) continue;
        const tk = $.token.startsWith('Bearer ') ? $.token : 'Bearer ' + $.token;
        $.tokenArr.includes(tk) || $.tokenArr.push(tk);
    }

    if (!$.tokenArr.length) throw new Error('未找到 Token 变量 ❌ 请在环境变量 TUHU_TOKEN 中填入 ["Bearer xxx"]');
    $.log(`找到 ${$.tokenArr.length} 个 Token 变量 ✅`);

    for (let i = 0; i < $.tokenArr.length; i++) {
        $.log(`----- 账号 [${i + 1}] 开始执行 -----`);
        // 初始化
        $.mobile = '';
        $.nickname = '';
        $.is_login = true;
        $.token = String($.tokenArr[i]).startsWith('Bearer ') ? $.tokenArr[i] : 'Bearer ' + $.tokenArr[i];  // 补充 Bearer

        // 用户信息
        await whoami();
        if (!$.is_login) continue;  // 无效 token 跳出

        // 每日签到（blackbox 实测非必需，仅在显式配置了取码地址时才请求）
        if ($.bbApi) await getBlackBox();
        const taskMap = [
            { "name": "软件", "type": "app" },
            { "name": "微信", "type": "wxapp" }
        ];
        for (const item of taskMap) {
            await checkin(item['type'], item['name']);
        }

        // 用户积分 / 签到进度
        await getIntegral();
    }
    $.log(`----- 所有账号执行完成 -----`);
}

// 获取 Token（微信 code 换会话，需 CodeServer 配合）
async function getToken() {
    // 构造请求
    const options = {
        // 注意：登录接口是 cl-user-auth-login/login/authSilentSign，
        // 不要用 cl-common-api/api/member/getSignInInfo —— 那是查询签到进度的，永远拿不到 userSession
        url: `https://cl-gateway.tuhu.cn/cl-user-auth-login/login/authSilentSign`,
        headers: {
            'Content-Type': 'application/json',
            'channel': `wechat-miniprogram`   // 该头必填，缺失网关直接返回 10009 channel不能为空
        },
        body: $.toStr({
            channel: "WXAPP",
            code: $.wx_code
        })
    }

    // 发起请求
    const result = await Request(options)
    if (result?.code == "10000") {
        const { userSession } = result.data || {};
        if (!userSession) return $.log(`❌ 登录成功但响应中没有 userSession: ${$.toStr(result).slice(0, 300)}`);
        $.token = userSession;
        $.log(`✅ 成功获取 Token: ${hideSensitiveData(userSession, 8, 4)}`);
    } else {
        // 60007 = code 无效/已使用/过期（微信 code 一次性、5 分钟、且必须与 appid 匹配）
        $.log(`❌ 获取 Token 失败: ${errMsg(result)}`);
    }
}


// 获取用户信息
async function whoami() {
    let msg = ''
    // 构造请求
    const options = {
        url: `https://cl-gateway.tuhu.cn/cl-user-info-site/userAccount/getCurrentUserInfo`,
        headers: {
            'Authorization': $.token,
            'authType': 'oauth',
            'Content-Type': 'application/json'
        },
        body: `{}`
    }

    // 发起请求
    const result = await Request(options);
    if (result?.code == 10000 && result?.data) {
        const { nickName, mobile } = result.data;
        $.nickname = nickName || '';
        $.mobile = mobile || '';
        msg += `\n当前用户: ${$.nickname || '未知'}${$.mobile ? ` (${hideSensitiveData(String($.mobile), 3, 4)})` : ''}`;
    } else {
        // 任何非 10000 都视为登录态不可用，避免拿坏 token 继续签到刷风控
        $.is_login = false;
        msg += `\n当前用户: 登录态无效 ❌ ${errMsg(result)}`;
    }
    $.messages.push(msg.trim()), $.log(msg);
}


// 每日签到
async function checkin(type, name) {
    let msg = '';
    // 构造请求（实测：authType 是鉴权开关，blackbox / version / channel=iOS 均不校验）
    let opt = {
        url: `https://cl-gateway.tuhu.cn/cl-common-api/api/dailyCheckIn/userCheckIn`,
        "_method": "post",
        headers: {
            'Authorization': $.token,
            'Content-Type': 'application/json',
            "authType": "oauth",
            'api_level': `2`,
            'channel': `wechat-miniprogram`,
        },
        body: $.toStr({
            "channel": type
        })
    };
    if ($.blackbox) opt.headers['blackbox'] = $.blackbox;

    var result = await Request(opt);
    if (result?.data?.rewardIntegral) {
        msg += `${name}任务: 签到成功, 积分 +${result?.data?.rewardIntegral}, 连续签到: ${result?.data?.continuousDays}/7天 ✅`;
    } else if (result?.code == 10000) {
        msg += `${name}任务: 已完成或无奖励 (${result?.message || '成功'})`;
    } else {
        msg += `${name}任务: 签到失败, ${errMsg(result)}`;
    }

    $.messages.push(msg), $.log(msg);
}

// 获取用户积分 / 签到进度（走网关 getSignInInfo，替代已失效的 api.tuhu.cn 老接口）
async function getIntegral() {
    let msg = ''
    // 构造请求
    const options = {
        url: `https://cl-gateway.tuhu.cn/cl-common-api/api/member/getSignInInfo`,
        "_method": "post",
        headers: {
            'Authorization': $.token,
            'authType': 'oauth',
            'Content-Type': 'application/json',
            'channel': `wechat-miniprogram`,
            'api_level': `2`,
        },
        body: $.toStr({ "channel": "WXAPP" })
    }

    // 发起请求
    const result = await Request(options);
    if (result?.code == 10000 && result?.data) {
        const { userIntegral, userIntegralInYuan, continuousDays, totalContinuousDays, signInStatus } = result.data;
        msg += `积分: ${userIntegral} 分（约可抵现 ${userIntegralInYuan || (userIntegral / 100).toFixed(2)} 元）`;
        msg += `, 今日${signInStatus ? '已签' : '未签'}, 连续 ${continuousDays}/7 天, 累计 ${totalContinuousDays} 天`;
    } else {
        msg += `❌ 积分查询失败: ${errMsg(result)}`;
    }
    $.messages.push(msg), $.log(msg);
}

// 脚本执行入口
if (typeof $request !== `undefined`) {
    GetCookie();
    $.done();
} else {
    !(async () => {
        await main();  // 主函数
    })()
        .catch((e) => $.messages.push(e.message || e) && $.logErr(e))
        .finally(async () => {
            await sendMsg($.messages.join('\n').trimStart().trimEnd());  // 推送通知
            $.done();
        })
}


// 抓取 Token（重写命中 cl-gateway.tuhu.cn 的任意请求即可）
function GetCookie() {
    try {
        debug($request.headers);
        const headers = ObjectKeys2LowerCase($request.headers);
        $.newToken = String(headers['authorization'] || '').trim();
        if (!$.newToken) return $.log(`⚠️ 该请求没有 authorization 头，跳过（${$request.url}）`);

        if (headers['blackbox']) {
            $.setdata(headers['blackbox'], 'tuhu_blackbox');
            $.log(`blackbox: ${headers['blackbox']}`);
        }

        // 去掉 Bearer 前缀后比较，避免 "Bearer x" 与 "x" 被当成两个账号
        const bare = (t) => String(t).replace(/^Bearer\s+/i, '');
        if ($.tokenArr.some(t => bare(t) === bare($.newToken))) {
            return $.log(`无需更新 Token: ${hideSensitiveData(bare($.newToken), 8, 4)}`);
        }

        $.tokenArr.push($.newToken);
        $.setdata($.toStr($.tokenArr), 'tuhu_token');
        $.log(`✅ 已新增 Token: ${hideSensitiveData(bare($.newToken), 8, 4)}（当前共 ${$.tokenArr.length} 个）`);
        $.msg($.name, ``, `Token 获取成功。🎉 当前共 ${$.tokenArr.length} 个账号`);
    } catch (e) {
        $.log("❌ 签到数据获取失败"), $.log(e);
    }
}

// 可选：从第三方服务取 blackBox（默认关闭，实测签到接口不校验该头）
async function getBlackBox() {
    try {
        const result = await Request({ url: $.bbApi });
        if (result?.blackBox) $.blackbox = result.blackBox;
    } catch (e) {
        $.log("❌ blackBox获取失败"), $.log(e);
    }
}


// 获取微信 Code
async function getWxCode() {
    try {
        $.codeList = [];
        $.codeServer = ($.isNode() ? process.env["CODESERVER_ADDRESS"] : $.getdata("@codeServer.address")) || '';
        $.codeFuc = ($.isNode() ? process.env["CODESERVER_FUN"] : $.getdata("@codeServer.fun")) || '';
        if (!$.codeServer) return $.log(`⚠️ 未配置微信 Code Server。`);

        // ⚠️ CODESERVER_FUN 是直接 eval 的任意代码，只填自己写的；不确定就留空走 HTTP 取码
        $.codeList = ($.codeFuc
            ? (eval($.codeFuc), await WxCode($.appid))
            : (await Request(`${$.codeServer}/?wxappid=${$.appid}`))?.split("|"))
            .filter(item => item.length === 32);
        $.log(`♻️ 获取到 ${$.codeList.length} 个微信 Code:\n${$.codeList}`);
    } catch (e) {
        $.logErr(`❌ 获取微信 Code 失败！`);
    }
}


/**
 * 数据脱敏
 * @param {string} string - 传入字符串
 * @param {number} head_length - 前缀展示字符数，默认为 2
 * @param {number} foot_length - 后缀展示字符数，默认为 2
 * @returns {string} - 返回字符串
 */
function hideSensitiveData(string, head_length = 2, foot_length = 2) {
    try {
        let star = '';
        for (var i = 0; i < string.length - head_length - foot_length; i++) {
            star += '*';
        }
        return string.substring(0, head_length) + star + string.substring(string.length - foot_length);
    } catch (e) {
        return string;
    }
}


/**
 * 对象属性转小写
 * @param {object} obj - 传入 $request.headers
 * @returns {object} 返回转换后的对象
 */
function ObjectKeys2LowerCase(obj) {
    const _lower = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]))
    return new Proxy(_lower, {
        get: function (target, propKey, receiver) {
            return Reflect.get(target, propKey.toLowerCase(), receiver)
        },
        set: function (target, propKey, value, receiver) {
            return Reflect.set(target, propKey.toLowerCase(), value, receiver)
        }
    })
}


/**
 * 请求函数二次封装
 * @param {(object|string)} options - 构造请求内容，可传入对象或 Url
 * @returns {(object|string)} - 根据 options['respType'] 传入的 {status|headers|rawBody} 返回对象或字符串，默认为 body
 */
async function Request(options) {
    try {
        options = options.url ? options : { url: options };
        const _method = options?._method || ('body' in options ? 'post' : 'get');
        const _respType = options?._respType || 'body';
        const _timeout = options?._timeout || 15e3;
        let timer = null;
        const timeoutTask = new Promise((_, reject) => {
            timer = setTimeout(() => reject(`❌ 请求超时： ${options['url']}`), _timeout);
        });
        const requestTask = new Promise((resolve, reject) => {
            debug(options, '[Request]');
            $[_method.toLowerCase()](options, (error, response, data) => {
                debug(response, '[response]');
                error && $.log($.toStr(error));
                if (_respType !== 'all') {
                    resolve($.toObj(response?.[_respType], response?.[_respType]));
                } else {
                    resolve(response);
                }
            })
        });
        try {
            return await Promise.race([timeoutTask, requestTask]);
        } finally {
            clearTimeout(timer);  // 避免定时器泄漏，Node 下不留悬挂的 setTimeout
        }
    } catch (err) {
        $.logErr(err);
    }
}


// 发送消息
async function sendMsg(message) {
    if (!message) return;
    try {
        if ($.isNode()) {
            try {
                var notify = require('./sendNotify');
            } catch (e) {
                var notify = require('./utils/sendNotify');
            }
            await notify.sendNotify($.name, message);
        } else {
            $.msg($.name, '', message);
        }
    } catch (e) {
        $.log(`\n\n----- ${$.name} -----\n${message}`);
    }
}


/**
 * DEBUG
 * @param {*} content - 传入内容
 * @param {*} title - 标题
 */
function debug(content, title = "debug") {
    let start = `\n----- ${title} -----\n`;
    let end = `\n----- ${$.time('HH:mm:ss')} -----\n`;
    if ($.is_debug === 'true') {
        if (typeof content == "string") {
            $.log(start + content + end);
        } else if (typeof content == "object") {
            $.log(start + $.toStr(content) + end);
        }
    }
}

// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise((e, a) => { s.call(this, t, (t, s, r) => { t ? a(t) : e(s) }) }) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; const a = this.getdata(t); if (a) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise(e => { this.get({ url: t }, (t, s, a) => e(a)) }) } runScript(t, e) { return new Promise(s => { let a = this.getdata("@chavy_boxjs_userCfgs.httpapi"); a = a ? a.replace(/\n/g, "").trim() : a; let r = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); r = r ? 1 * r : 20, r = e && e.timeout ? e.timeout : r; const [i, o] = a.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: r }, headers: { "X-Key": i, Accept: "*/*" }, timeout: r }; this.post(n, (t, e, a) => s(a)) }).catch(t => this.logErr(t)) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), a = !s && this.fs.existsSync(e); if (!s && !a) return {}; { const a = s ? t : e; try { return JSON.parse(this.fs.readFileSync(a)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), a = !s && this.fs.existsSync(e), r = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, r) : a ? this.fs.writeFileSync(e, r) : this.fs.writeFileSync(t, r) } } lodash_get(t, e, s) { const a = e.replace(/\[(\d+)\]/g, ".$1").split("."); let r = t; for (const t of a) if (r = Object(r)[t], void 0 === r) return s; return r } lodash_set(t, e, s) { return Object(t) !== t ? t : (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce((t, s, a) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[a + 1]) >> 0 == +e[a + 1] ? [] : {}, t)[e[e.length - 1]] = s, t) } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, a] = /^@(.*?)\.(.*?)$/.exec(t), r = s ? this.getval(s) : ""; if (r) try { const t = JSON.parse(r); e = t ? this.lodash_get(t, a, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, a, r] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(a), o = a ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, r, t), s = this.setval(JSON.stringify(e), a) } catch (e) { const i = {}; this.lodash_set(i, r, t), s = this.setval(JSON.stringify(i), a) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, (t, s, a) => { !t && s && (s.body = a, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, a) }); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then(t => { const { statusCode: s, statusCode: a, headers: r, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: a, headers: r, body: i, bodyBytes: o }, i, o) }, t => e(t && t.error || "UndefinedError")); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", (t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } }).then(t => { const { statusCode: a, statusCode: r, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: a, statusCode: r, headers: i, rawBody: o, body: n }, n) }, t => { const { message: a, response: r } = t; e(a, r, r && s.decode(r.rawBody, this.encoding)) }) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, (t, s, a) => { !t && s && (s.body = a, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, a) }); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then(t => { const { statusCode: s, statusCode: a, headers: r, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: a, headers: r, body: i, bodyBytes: o }, i, o) }, t => e(t && t.error || "UndefinedError")); break; case "Node.js": let a = require("iconv-lite"); this.initGotEnv(t); const { url: r, ...i } = t; this.got[s](r, i).then(t => { const { statusCode: s, statusCode: r, headers: i, rawBody: o } = t, n = a.decode(o, this.encoding); e(null, { status: s, statusCode: r, headers: i, rawBody: o, body: n }, n) }, t => { const { message: s, response: r } = t; e(s, r, r && a.decode(r.rawBody, this.encoding)) }) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let a = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in a) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? a[e] : ("00" + a[e]).substr(("" + a[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let a = t[s]; null != a && "" !== a && ("object" == typeof a && (a = JSON.stringify(a)), e += `${s}=${a}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", a = "", r) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: { let e = t.url || t.openUrl || t["open-url"]; return { url: e } } case "Loon": { let e = t.openUrl || t.url || t["open-url"], s = t.mediaUrl || t["media-url"]; return { openUrl: e, mediaUrl: s } } case "Quantumult X": { let e = t["open-url"] || t.url || t.openUrl, s = t["media-url"] || t.mediaUrl, a = t["update-pasteboard"] || t.updatePasteboard; return { "open-url": e, "media-url": s, "update-pasteboard": a } } case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, a, i(r)); break; case "Quantumult X": $notify(e, s, a, i(r)); break; case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), a && t.push(a), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise(e => setTimeout(e, t)) } done(t = {}) { const e = (new Date).getTime(), s = (e - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${s} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
