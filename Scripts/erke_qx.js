/*
脚本名称：鸿星尔克签到
平台：Quantumult X / Surge / Loon / Node.js
签到方式：本地 MD5 算签，不过期、不用重放
更新时间：2026-12-08

============ Quantumult X 配置 =============
[MITM]
hostname = hope.demogic.com

[rewrite_local]
^https:\/\/hope\.demogic\.com\/gic-wx-app\/(get-member-asset\.json|sign\/member_sign\.json) url script-request-header https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/erke_qx.js

[task_local]
0 9 * * * https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/erke_qx.js, tag=鸿星尔克签到, enabled=true

============ Surge 配置 =============
[MITM]
hostname = %APPEND% hope.demogic.com
[Script]
鸿星尔克Cookie = type=http-request,pattern=^https:\/\/hope\.demogic\.com\/gic-wx-app\/(get-member-asset\.json|sign\/member_sign\.json),script-path=https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/erke_qx.js
鸿星尔克签到 = type=cron,cronexp="0 9 * * *",script-path=https://raw.githubusercontent.com/haoyu592/DSbox/main/Scripts/erke_qx.js

============ 使用说明 =============
1. 配好 MITM 证书 + 上面两条规则
2. 打开鸿星尔克小程序（进一次签到页或积分页），脚本自动提取字段存入 erke_Cookie
3. 每天 9:00 自动签到，已签到会自动跳过
4. 调试：prefs 里新增 erke_debug = true，可打印原始响应

============ 账号数据格式 =============
抓包只保留 7 个字段，旧格式（含 assetUrl/params/headers）读取时自动压缩：
{"account_name":"账号1b7b6b","member_id":"...","enterprise_id":"...",
 "unionid":"...","openid":"...","wx_openid":"...","user_agent":""}
- account_name 可手动改成好认的名字
- user_agent 留空则用脚本内置 UA
- 多账号用 @ 分隔
*/

const $ = new Env('鸿星尔克签到');

// ================= 配置区 =================
const PREFS_KEY = 'erke_Cookie'; // prefs 存储 key（抓包自动写入）
const LEGACY_KEYS = ['erke_data']; // 旧 key，读到后自动迁移到 PREFS_KEY
const DEBUG_KEY = 'erke_debug';  // 置 true 打印原始响应

const APPID = 'wxa1f1fa3785a47c7d';
const SECRET = 'damogic8888';
const API_HOST = 'https://hope.demogic.com';
const ASSET_PATH = '/gic-wx-app/get-member-asset.json';
const SIGN_PATH = '/gic-wx-app/sign/member_sign.json';
const GIC_WXA_VERSION = '3.9.105';

const LAUNCH_OPTIONS = JSON.stringify({
  path: 'pages/authorize/authorize', query: {}, scene: 1103,
  referrerInfo: {}, mode: 'default', apiCategory: 'default'
});
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.81(0x18005126) NetType/4G Language/zh_CN';

// 手动兜底账号（留空则只用抓包数据）
const ACCOUNTS = [];

const DEBUG = String($.getdata(DEBUG_KEY) || '').toLowerCase() === 'true';

// ================= MD5 =================
function md5(str) {
  function cmn(q, a, b, x, s, t) {
    a = (a + q + x + t) | 0;
    return (((a << s) | (a >>> (32 - s))) + b) | 0;
  }
  function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
  function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
  function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
  function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }

  function md5cycle(x, k) {
    let [a, b, c, d] = x;
    a = ff(a, b, c, d, k[0], 7, -680876936);  d = ff(d, a, b, c, k[1], 12, -389564586);
    c = ff(c, d, a, b, k[2], 17, 606105819);  b = ff(b, c, d, a, k[3], 22, -1044525330);
    a = ff(a, b, c, d, k[4], 7, -176418897);  d = ff(d, a, b, c, k[5], 12, 1200080426);
    c = ff(c, d, a, b, k[6], 17, -1473231341); b = ff(b, c, d, a, k[7], 22, -45705983);
    a = ff(a, b, c, d, k[8], 7, 1770035416);  d = ff(d, a, b, c, k[9], 12, -1958414417);
    c = ff(c, d, a, b, k[10], 17, -42063);    b = ff(b, c, d, a, k[11], 22, -1990404162);
    a = ff(a, b, c, d, k[12], 7, 1804603682); d = ff(d, a, b, c, k[13], 12, -40341101);
    c = ff(c, d, a, b, k[14], 17, -1502002290); b = ff(b, c, d, a, k[15], 22, 1236535329);
    a = gg(a, b, c, d, k[1], 5, -165796510);  d = gg(d, a, b, c, k[6], 9, -1069501632);
    c = gg(c, d, a, b, k[11], 14, 643717713); b = gg(b, c, d, a, k[0], 20, -373897302);
    a = gg(a, b, c, d, k[5], 5, -701558691);  d = gg(d, a, b, c, k[10], 9, 38016083);
    c = gg(c, d, a, b, k[15], 14, -660478335); b = gg(b, c, d, a, k[4], 20, -405537848);
    a = gg(a, b, c, d, k[9], 5, 568446438);   d = gg(d, a, b, c, k[14], 9, -1019803690);
    c = gg(c, d, a, b, k[3], 14, -187363961); b = gg(b, c, d, a, k[8], 20, 1163531501);
    a = gg(a, b, c, d, k[13], 5, -1444681467); d = gg(d, a, b, c, k[2], 9, -51403784);
    c = gg(c, d, a, b, k[7], 14, 1735328473); b = gg(b, c, d, a, k[12], 20, -1926607734);
    a = hh(a, b, c, d, k[5], 4, -378558);     d = hh(d, a, b, c, k[8], 11, -2022574463);
    c = hh(c, d, a, b, k[11], 16, 1839030562); b = hh(b, c, d, a, k[14], 23, -35309556);
    a = hh(a, b, c, d, k[1], 4, -1530992060); d = hh(d, a, b, c, k[4], 11, 1272893353);
    c = hh(c, d, a, b, k[7], 16, -155497632); b = hh(b, c, d, a, k[10], 23, -1094730640);
    a = hh(a, b, c, d, k[13], 4, 681279174);  d = hh(d, a, b, c, k[0], 11, -358537222);
    c = hh(c, d, a, b, k[3], 16, -722521979); b = hh(b, c, d, a, k[6], 23, 76029189);
    a = hh(a, b, c, d, k[9], 4, -640364487);  d = hh(d, a, b, c, k[12], 11, -421815835);
    c = hh(c, d, a, b, k[15], 16, 530742520); b = hh(b, c, d, a, k[2], 23, -995338651);
    a = ii(a, b, c, d, k[0], 6, -198630844);  d = ii(d, a, b, c, k[7], 10, 1126891415);
    c = ii(c, d, a, b, k[14], 15, -1416354905); b = ii(b, c, d, a, k[5], 21, -57434055);
    a = ii(a, b, c, d, k[12], 6, 1700485571); d = ii(d, a, b, c, k[3], 10, -1894986606);
    c = ii(c, d, a, b, k[10], 15, -1051523);  b = ii(b, c, d, a, k[1], 21, -2054922799);
    a = ii(a, b, c, d, k[8], 6, 1873313359);  d = ii(d, a, b, c, k[15], 10, -30611744);
    c = ii(c, d, a, b, k[6], 15, -1560198380); b = ii(b, c, d, a, k[13], 21, 1309151649);
    a = ii(a, b, c, d, k[4], 6, -145523070);  d = ii(d, a, b, c, k[11], 10, -1120210379);
    c = ii(c, d, a, b, k[2], 15, 718787259);  b = ii(b, c, d, a, k[9], 21, -343485551);
    x[0] = (a + x[0]) | 0; x[1] = (b + x[1]) | 0;
    x[2] = (c + x[2]) | 0; x[3] = (d + x[3]) | 0;
  }
  function md5blk(s) {
    const blks = [];
    for (let i = 0; i < 64; i += 4) {
      blks[i >> 2] = s.charCodeAt(i) + (s.charCodeAt(i + 1) << 8) +
        (s.charCodeAt(i + 2) << 16) + (s.charCodeAt(i + 3) << 24);
    }
    return blks;
  }
  function md51(s) {
    const n = s.length;
    const state = [1732584193, -271733879, -1732584194, 271733878];
    let i;
    for (i = 64; i <= n; i += 64) md5cycle(state, md5blk(s.substring(i - 64, i)));
    s = s.substring(i - 64);
    const tail = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (i = 0; i < s.length; i++) tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
    tail[i >> 2] |= 0x80 << ((i % 4) << 3);
    if (i > 55) { md5cycle(state, tail); for (let j = 0; j < 16; j++) tail[j] = 0; }
    tail[14] = n * 8;
    md5cycle(state, tail);
    return state;
  }
  const hex_chr = '0123456789abcdef'.split('');
  function rhex(n) {
    let s = '';
    for (let j = 0; j < 4; j++) s += hex_chr[(n >> (j * 8 + 4)) & 0x0F] + hex_chr[(n >> (j * 8)) & 0x0F];
    return s;
  }
  const x = md51(unescape(encodeURIComponent(str)));
  return rhex(x[0]) + rhex(x[1]) + rhex(x[2]) + rhex(x[3]);
}

// ================= 时间与签名 =================

// GMT+8 时间字符串，与设备时区无关
function getGmt8Time() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())} ${p(now.getUTCHours())}:${p(now.getUTCMinutes())}:${p(now.getUTCSeconds())}`;
}

function calculateSign(memberId, timestamp) {
  const random = Math.floor(Math.random() * 10000000);
  const transId = APPID + timestamp;
  const signStr = `timestamp=${timestamp}transId=${transId}secret=${SECRET}random=${random}memberId=${memberId}`;
  return { sign: md5(signStr), timestamp, transId, random, appid: APPID };
}

// ================= 参数解析 =================

function parseQuery(qs) {
  const out = {};
  if (!qs) return out;
  String(qs).split('&').forEach((kv) => {
    if (!kv) return;
    const i = kv.indexOf('=');
    const k = i < 0 ? kv : kv.slice(0, i);
    const v = i < 0 ? '' : kv.slice(i + 1);
    try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); }
    catch (e) { out[k] = v; }
  });
  return out;
}

// 只取签到需要的 7 个字段；memberId 缺省或为 -1 视为无效
function pickFields(p) {
  const s = (a, b) => {
    const v = p && (p[a] !== undefined ? p[a] : p[b]);
    return v === undefined || v === null ? '' : String(v).trim();
  };
  const member_id = s('member_id', 'memberId');
  const enterprise_id = s('enterprise_id', 'enterpriseId');
  if (!member_id || member_id === '-1' || !enterprise_id) return null;
  return {
    account_name: s('account_name', 'accountName') || `账号${member_id.slice(-6)}`,
    member_id,
    enterprise_id,
    unionid: s('unionid'),
    openid: s('openid'),
    wx_openid: s('wx_openid', 'wxOpenid'),
    user_agent: s('user_agent', 'userAgent')
  };
}

// 判断是否为需要压缩的旧格式（含 url / params / headers / signBody 等冗余字段）
function isLegacyEntry(entry) {
  return !!entry && typeof entry === 'object' &&
    !!(entry.params || entry.assetUrl || entry.signUrl || entry.signBody || entry.headers);
}

// 兼容四种存量格式：纯 URL / 旧版 {params:{...}} / 扁平驼峰 / 精简下划线
function extractAccount(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const q = entry.indexOf('?');
    return pickFields(parseQuery(q >= 0 ? entry.slice(q + 1) : ''));
  }
  if (typeof entry !== 'object') return null;
  if (entry.params && typeof entry.params === 'object') {
    // params 里没有备注名时沿用外层的
    const merged = Object.assign({ account_name: entry.account_name }, entry.params);
    return pickFields(merged);
  }
  return pickFields(entry);
}

function saveAccounts(list) {
  const val = list.map((a) => JSON.stringify(a)).join('@');
  const ok = $.setdata(val, PREFS_KEY);
  if (DEBUG) console.log(`[写入] prefs[${PREFS_KEY}] ${val.length} 字节 → ${ok === false ? '失败' : '成功'}\n${val.slice(0, 600)}`);
}

function loadAccounts() {
  let text = String($.getdata(PREFS_KEY) || '').trim();
  let needMigrate = false;

  // 新 key 没数据时回退读旧 key，读到就搬到新 key
  if (!text) {
    for (const k of LEGACY_KEYS) {
      const old = String($.getdata(k) || '').trim();
      if (old) {
        text = old;
        needMigrate = true;
        console.log(`从旧 key「${k}」读取账号数据，准备迁移到「${PREFS_KEY}」`);
        break;
      }
    }
  }

  if (DEBUG) console.log(`[读取] prefs[${PREFS_KEY}] ${text.length} 字节\n${text.slice(0, 600) || '(空)'}`);
  const list = [];
  let needCompact = false;

  const push = (entry) => {
    const acc = extractAccount(entry);
    if (!acc || list.some((it) => it.member_id === acc.member_id)) return;
    list.push(acc);
    if (isLegacyEntry(entry)) needCompact = true;
  };

  // 整体是 JSON 数组
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) arr.forEach(push);
    } catch (e) { /* 落到分段解析 */ }
  }

  // 单对象 / @ 分隔的多个对象或 URL
  if (!list.length && text) {
    text.split('@').forEach((seg) => {
      const s = seg.trim();
      if (!s) return;
      if (s.startsWith('{')) {
        try { push(JSON.parse(s)); } catch (e) { /* 脏数据跳过 */ }
      } else if (/^https?:\/\//.test(s)) {
        push(s);
      }
    });
  }

  // 旧数据自动瘦身，避免 prefs 里堆无用字段
  if ((needCompact || needMigrate) && list.length) {
    saveAccounts(list);
    console.log(`已把 ${list.length} 个账号写入「${PREFS_KEY}」${needCompact ? '（并压缩为精简格式）' : ''}`);
  }

  if (list.length) {
    if (DEBUG) console.log(`prefs 读到 ${list.length} 个账号`);
    return list;
  }
  if (ACCOUNTS.length) return ACCOUNTS.map(pickFields).filter(Boolean);
  return [];
}

// ================= 抓包写入 =================
function captureRequest() {
  const url = ($request && $request.url) || '';
  const body = ($request && typeof $request.body === 'string') ? $request.body : '';

  const qIdx = url.indexOf('?');
  const params = parseQuery(qIdx >= 0 ? url.slice(qIdx + 1) : '');
  if (body) {
    try {
      const o = JSON.parse(body);
      if (o && typeof o === 'object') Object.assign(params, o);
    } catch (e) {
      Object.assign(params, parseQuery(body));
    }
  }

  const acc = pickFields(params);
  if (!acc) {
    console.log('⚠️ 抓到请求但缺少 memberId/enterpriseId，未保存');
    return;
  }

  const list = loadAccounts();
  const idx = list.findIndex((it) => it.member_id === acc.member_id);
  if (idx >= 0) {
    // 保留用户手动改过的备注名
    acc.account_name = list[idx].account_name || acc.account_name;
    list[idx] = acc;
  } else {
    list.push(acc);
  }
  saveAccounts(list);
  $.msg($.name, '', `🎉 账号「${acc.account_name}」参数已保存（共 ${list.length} 个）`);
  console.log(`已保存账号 ${acc.account_name} / ${acc.member_id}`);
}

// ================= 请求 =================

function sanitizeUrl(u) {
  if (!u || typeof u !== 'string') return '';
  let s = u.trim().replace(/\s+/g, '%20').replace(/#.*$/, '').replace(/[?&]+$/, '');
  if (!/^https?:\/\/[^/]+/i.test(s)) return '';
  if (/[^\x21-\x7E]/.test(s)) return '';
  return s;
}

function encodeQuery(obj) {
  return Object.keys(obj)
    .filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== '')
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(obj[k]))}`)
    .join('&');
}

function buildHeaders(enterpriseId, ua) {
  return {
    'User-Agent': ua || UA,
    'Content-Type': 'application/json;charset=UTF-8',
    'sign': enterpriseId,
    'channelEntrance': 'wx_app',
    'Referer': `https://servicewechat.com/${APPID}/96/page-frame.html`,
    'Accept-Language': 'zh-CN,zh;q=0.9'
  };
}

function request(opts, method) {
  return new Promise((resolve, reject) => {
    const url = sanitizeUrl(opts.url);
    if (!url) return reject(new Error(`URL 非法: ${String(opts.url).slice(0, 80)}`));
    const fn = method === 'POST' ? $.post : $.get;
    fn.call($, Object.assign({}, opts, { url, timeout: 20000 }), (err, resp, data) => {
      if (err) return reject(new Error(`请求失败: ${typeof err === 'string' ? err : (err.errMsg || err.message || err)}`));
      if (DEBUG) console.log(`[${method}] ${url}\n${String(data).slice(0, 400)}`);
      try { resolve(JSON.parse(data)); }
      catch (e) { reject(new Error(`响应非 JSON: ${String(data).slice(0, 150)}`)); }
    });
  });
}

// 资产查询：3 个参数即可，免签名，永不过期
async function fetchAsset(acc) {
  const qs = encodeQuery({
    dataIconKeyList: 'D007,D021,D022',
    memberId: acc.member_id,
    enterpriseId: acc.enterprise_id
  });
  const resp = await request({ url: `${API_HOST}${ASSET_PATH}?${qs}`, headers: { 'User-Agent': acc.user_agent || UA } }, 'GET');
  const r = (resp && resp.result) || null;
  if (!r) throw new Error(pickMsg(resp) || '资产接口无 result');
  return {
    points: Number(r.D007) || 0,
    signed: String(r.D021) === '1',
    streak: Number(r.D022) || 0
  };
}

async function memberSign(acc) {
  const ts = getGmt8Time();
  const s = calculateSign(acc.member_id, ts);
  const body = JSON.stringify({
    source: 'wxapp',
    memberId: acc.member_id,
    cliqueId: '-1',
    cliqueMemberId: '-1',
    useClique: 0,
    enterpriseId: acc.enterprise_id,
    unionid: acc.unionid,
    openid: acc.openid,
    wxOpenid: acc.wx_openid,
    sign: s.sign,
    random: s.random,
    appid: s.appid,
    transId: s.transId,
    timestamp: s.timestamp,
    gicWxaVersion: GIC_WXA_VERSION,
    launchOptions: LAUNCH_OPTIONS
  });
  if (DEBUG) console.log(`签到参数: timestamp=${ts} random=${s.random} sign=${s.sign}`);
  return request({ url: `${API_HOST}${SIGN_PATH}`, headers: buildHeaders(acc.enterprise_id, acc.user_agent), body }, 'POST');
}

// ================= 结果判定 =================
function pickMsg(o) {
  if (!o) return '';
  return o.message || o.errmsg || o.msg || o.errMsg || o.desc || '';
}

function pickCode(o) {
  if (!o) return '';
  for (const k of ['code', 'errcode', 'errCode']) {
    if (o[k] !== undefined && o[k] !== null) return String(o[k]);
  }
  return '';
}

function judgeSign(resp) {
  const code = pickCode(resp);
  const msg = pickMsg(resp);
  if (code === '0' || code === '0000') return { status: 'ok', msg };
  if (code === '1001' || /已经签到|已签到|重复签到|不能重复/.test(msg)) return { status: 'signed', msg };
  if (/签名/.test(msg)) return { status: 'signInvalid', msg };
  return { status: 'fail', msg, code };
}

// ================= 主流程 =================
async function runAccount(no, acc) {
  const lines = [];
  try {
    let before;
    try {
      before = await fetchAsset(acc);
    } catch (e) {
      lines.push(`❌ 资产查询失败: ${e.message}`);
      return lines;
    }
    lines.push(`🎉 当前积分: ${before.points}`);
    lines.push(`📅 今日状态: ${before.signed ? '已签到' : '未签到'}｜连签 ${before.streak} 天`);

    if (before.signed) {
      lines.push('✅ 今日已签到，无需重复');
      return lines;
    }

    const resp = await memberSign(acc);
    const r = judgeSign(resp);
    if (DEBUG) console.log(`签到返回: ${JSON.stringify(resp)}`);

    if (r.status === 'ok') {
      lines.push(`🎉 签到成功${r.msg ? ': ' + r.msg : ''}`);
    } else if (r.status === 'signed') {
      lines.push(`✅ 今日已签到（${r.msg || '服务端已记录'}）`);
    } else if (r.status === 'signInvalid') {
      lines.push(`❌ 签到失败: ${r.msg}`);
      lines.push('⚠️ 签名校验未通过，密钥或算法可能已变更，需要重新取密钥');
    } else {
      lines.push(`❌ 签到失败: ${r.msg || '未知返回'} (code=${r.code || '无'})`);
    }

    try {
      const after = await fetchAsset(acc);
      lines.push(`🎉 最新积分: ${after.points}${after.points - before.points > 0 ? ` (+${after.points - before.points})` : ''}`);
      lines.push(`📅 今日状态: ${after.signed ? '已签到' : '未签到'}｜连签 ${after.streak} 天`);
    } catch (e) {
      lines.push(`⚠️ 状态刷新失败: ${e.message}`);
    }
  } catch (e) {
    lines.push(`❌ 执行异常: ${e && e.message ? e.message : e}`);
  }
  return lines;
}

async function main() {
  console.log(`======== ${$.name} 开始 ========`);
  const accounts = loadAccounts();
  if (!accounts.length) {
    $.msg($.name, '尚无账号参数', '请先打开鸿星尔克小程序（进签到页或积分页）抓取一次');
    $.done();
    return;
  }

  let msg = '';
  for (let i = 0; i < accounts.length; i++) {
    const lines = await runAccount(i + 1, accounts[i]);
    console.log(`-------- 账号 ${i + 1} --------\n${lines.join('\n')}`);
    msg += `账号 ${i + 1}\n${lines.join('\n')}\n\n`;
  }

  $.msg($.name, '', msg.trim());
  console.log(`======== ${$.name} 结束 ========`);
  $.done();
}

// 入口：rewrite 触发抓包，task 触发签到
if (typeof $request !== 'undefined' && $request && $request.url) {
  captureRequest();
  $.done();
} else {
  main().catch((e) => {
    console.error(`执行失败: ${e && e.stack ? e.stack : e}`);
    $.done();
  });
}

// ================= Env 兼容层 =================
function Env(name) {
  const isNode = typeof module !== 'undefined' && !!module.exports;
  const isQuanX = typeof $task !== 'undefined';
  const isSurgeLoon = typeof $httpClient !== 'undefined';

  function nodeRequest(opts, method, callback) {
    const http = require('http');
    const https = require('https');
    const u = new URL(opts.url);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request({
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + u.search,
      method,
      headers: Object.assign({}, opts.headers || {})
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => callback(null, { status: res.statusCode, headers: res.headers }, data));
    });
    req.on('error', (e) => callback(e, null, null));
    if (method === 'POST' && opts.body) req.write(opts.body);
    req.end();
  }

  function request(opts, method, callback) {
    opts = typeof opts === 'string' ? { url: opts } : opts;
    if (isQuanX) {
      const t = { url: opts.url, headers: opts.headers || {} };
      if (method === 'POST') t.body = opts.body || '';
      $task.fetch(t).then(
        (resp) => callback(null, { status: resp.statusCode, headers: resp.headers }, resp.body),
        (err) => callback(err, null, null)
      );
    } else if (isSurgeLoon) {
      $httpClient[method === 'POST' ? 'post' : 'get'](opts, (err, resp, body) => callback(err, resp, body));
    } else if (isNode) {
      nodeRequest(opts, method, callback);
    } else {
      callback(new Error('未知运行环境'), null, null);
    }
  }

  function getdata(k) {
    if (isQuanX) return $prefs.valueForKey(k);
    if (isSurgeLoon) return $persistentStore.read(k);
    return typeof process !== 'undefined' && process.env ? (process.env[k] || null) : null;
  }
  function setdata(v, k) {
    if (isQuanX) return $prefs.setValueForKey(v, k);
    if (isSurgeLoon) return $persistentStore.write(v, k);
    return false;
  }
  function msg(title, subtitle, body) {
    const args = [String(title || ''), String(subtitle || ''), String(body || '')];
    if (isQuanX) $notify(...args);
    else if (isSurgeLoon) $notification.post(...args);
    console.log('\n==============📣系统通知📣==============\n' + args.filter(Boolean).join('\n'));
  }
  function done() {
    if (isQuanX || isSurgeLoon) $done();
  }

  return {
    name,
    log: (...a) => console.log(a.join('\n')),
    logErr: (e) => console.log('错误:', e && e.stack ? e.stack : e),
    get: (opts, cb) => request(opts, 'GET', cb),
    post: (opts, cb) => request(opts, 'POST', cb),
    getdata,
    setdata,
    msg,
    done
  };
}
