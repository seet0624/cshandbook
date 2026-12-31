// 助手可以当场查的三样：工具资料（价格、材质…）、服务中心判定、改线判定。
// 计算一律跑判定器自己的程序（judge.mjs 由 build 从 判定器/ 搬来），不让 AI 心算。
import { ServiceCenter, Upline, FACTS } from './judge.mjs';

const D = new ServiceCenter().D0;
export const CURRENCIES = D.cur;

// 价格只看判定器；工具资料补材质、寓意、启动方法
export const TOOLS = D.tools.map((t, i) => ({
  i, n: t.n, c: t.c, pv: t.pv, price: Object.fromEntries(D.cur.map((c, k) => [c.c, t.p[k] || 0])),
  facts: FACTS.filter((x) => x.n === t.n || (bare(x.n) === bare(t.n) && !(/（[男女]款）/.test(x.n) && /（[男女]款）/.test(t.n)))),
}));

function bare(s) { return String(s).toLowerCase().replace(/（.*?）|\(.*?\)|[\s·・]/g, ''); }
const stem = (s) => bare(s).replace(/(手链|手表|吊坠|戒指|耳环|平衡牌|风水门牌|风水桌牌|桌牌|牌|命名)$/, '') || bare(s);
const names = (t) => [t.n, ...t.facts.flatMap((f) => [f.site, f.en])];

// 同事打的名字对到工具：先全名，再看包含（去掉「手表/戒指」这些字）。
// 说了是哪一类、男款女款，对到的就一定要是那一类、那一款；「开泰手表」不能拿开泰戒指来充数
export function find(name) {
  const text = String(name ?? '').replace(/[男女]款?/g, ''), q = bare(text), k = stem(text); if (!q) return [];
  const kind = (q.match(/手链|手表|吊坠|戒指|耳环/) || [])[0], sex = (String(name).match(/[男女]/) || [])[0];
  const right = (t) => (!kind || t.c === kind) && (!sex || !/[男女]款/.test(t.n) || t.n.includes(sex + '款'));
  for (const same of [(t) => t.n === name, (t) => names(t).some((n) => bare(n) === q), (t) => k.length > 1 && names(t).some((n) => bare(n).includes(k))]) {
    const hit = TOOLS.filter((t) => right(t) && same(t)); if (hit.length) return hit;
  }
  return [];
}
const none = (name) => { const k = stem(String(name ?? '').replace(/[男女]款?/g, '')), near = k.length > 1 ? TOOLS.filter((t) => names(t).some((n) => bare(n).includes(k))).slice(0, 4).map((t) => t.n) : []; return near.length ? { 结果: '没有这一件，不要直接报价；请同事确认是不是说错种类或款式', 相近的: near } : { 结果: '资料里没有这件工具，不要猜；请同事确认名称' }; };

const num = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const cur = (code) => D.cur.find((c) => c.c === code) || D.cur[0];

export function toolInfo({ names: list, currency, details }) {
  if ((Array.isArray(list) ? list : []).length > 12) return { 查不了: '一次最多查 12 件，请分开查' };
  return (Array.isArray(list) ? list : []).map((name) => {
    const hit = find(name);
    if (!hit.length) return { 问: name, ...none(name) };
    if (hit.length > 6) return { 问: name, 结果: '太多件符合，请同事说清楚是哪一件', 可能是: hit.map((t) => t.n) };
    return { 问: name, 工具: hit.map((t) => {
      const c = cur(currency), o = { 名称: t.n, 价格: t.price[c.c] ? c.c + ' ' + num(t.price[c.c]) : '没有 ' + c.c + ' 的价格', PV: t.pv || '没写' };
      o.材质 = t.facts.filter((f) => f.material).map((f) => (t.facts.length > 1 ? f.site + '：' : '') + f.material).join('\n') || '资料里没写';
      if (details) t.facts.slice(0, 1).forEach((f) => { o.功用与寓意 = f.uses.join('\n').slice(0, 2500) || '没写'; o.启动方法 = f.start.join('\n').slice(0, 2500) || '没写'; });
      return o;
    }) };
  });
}

export function serviceCenter({ currency, items, total }) {
  const c = cur(currency), j = new ServiceCenter(), sel = {};
  const list = Array.isArray(items) ? items : [];
  // 数字不对就说算不了，不自己改成别的数字去算
  if (list.length && total > 0) return { 算不了: '工具和总额只能给一个：知道工具就把 total 填 0' };
  if (list.length > 20) return { 算不了: '一次最多算 20 种工具，请同事用服务中心判定器' };
  if (!(total > 0)) {
    for (const it of list) {
      if (!Number.isInteger(it?.qty) || it.qty < 1 || it.qty > 99) return { 算不了: `「${it?.name}」的数量是 ${it?.qty}，只能算 1 到 99 件的整数，请跟同事确认` };
      const hit = find(it.name), q = it.qty;
      if (hit.length !== 1) return { 算不了: hit.length ? `「${it.name}」有几件符合，请同事说是哪一件` : `没有「${it.name}」这一件，请同事确认`, 可能是: hit.length ? hit.slice(0, 6).map((t) => t.n) : none(it.name).相近的 || [] };
      if (!hit[0].price[c.c]) return { 算不了: `「${hit[0].n}」没有 ${c.c} 的价格` };
      sel[hit[0].i] = (sel[hit[0].i] || 0) + q;
    }
    if (!Object.keys(sel).length) return { 算不了: '还不知道是哪些工具，或总额多少' };
  }
  let sums = ''; j.copy = (t) => { sums = t; };
  // 只给总额时不知道是哪种工具：50% 和 30% 都算，让同事对照
  const run = (mRatio) => { j.state = { ...j.state, cur: c.c, sel, manual: total > 0 ? String(total) : '', mRatio }; const v = j.renderVals(); if (v.hasTier) v.onCopy(); return v; };
  const v = run(0.5), out = { 币别: c.c, 工具总额: v.fTotal, 判定: v.hasTier ? '构成服务中心：' + v.tierLabel + '，' + v.tierPrice + ' 档' : v.vNoTier, 说明: v.vReason };
  if (v.selRows.length && !(total > 0)) out.工具 = v.selRows.map((r) => `${r.n} ${r.unit} × ${r.qty} ＝ ${r.amt}（${r.rt}）`);
  if (v.hasTier) {
    if (total > 0) { out.补PV_50比例 = sums; run(0.3); out.补PV_30比例 = sums; out.要确认 = '只知道总额：要问是哪种工具，才知道用 50% 还是 30%'; }
    else { out.补PV美金 = v.fPv; out.算式 = sums; }
  } else out.离下一档 = v.progNote;
  return out;
}

export function changeUpline(st) {
  if ((st?.change === 'ret' && st.scope !== 'in') || (st?.change === 'place' && st.scope === 'new')) return { 判不了: '这两个条件不能一起选（归还原邀约人只在团队内部；去新团队不能只改安置人），请再问同事一次' };
  const r = new Upline().decide(st || {});
  return { 情形: r.kase + ' ' + r.title, 结论: r.summary, 费用: r.fee[0], 业绩及级别: r.reset[0], 需谁同意: r.agree[0], 步骤: r.steps.map((s) => s.t + '（' + s.who + '）' + (s.d ? '，' + s.d : '')), 要核对: r.checklist.map((x) => x[0]) };
}

const S = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const CUR = { type: 'string', enum: D.cur.map((c) => c.c), description: '币别；同事没说就用 MYR；非洲 54 国用 USD' };
export const CALLS = {
  tool_info: { run: toolInfo, strict: true, description: '查工具的价格、PV、材质；details=true 时再给功用寓意和启动方法。名称照同事打的给就好，会自动对。', input_schema: S({ names: { type: 'array', items: { type: 'string' } }, currency: CUR, details: { type: 'boolean' } }, ['names', 'currency', 'details']) },
  service_center: { run: serviceCenter, strict: true, description: '算构不构成服务中心、哪一档、要补多少 PV（跟「服务中心判定器」同一套）。知道工具就填 items、total 填 0；只知道总额就填 total、items 给空列表。', input_schema: S({ currency: CUR, items: { type: 'array', items: S({ name: { type: 'string' }, qty: { type: 'integer' } }, ['name', 'qty']) }, total: { type: 'number' } }, ['currency', 'items', 'total']) },
  change_upline: { run: changeUpline, strict: true, description: '条件问齐后，判定换邀约人／安置人／团队的费用、清零、要谁同意和步骤（跟「改线判定器」同一套）。', input_schema: S({
    scope: { type: 'string', enum: ['new', 'in', 'acct'], description: 'new 改去新团队；in 团队内部调整；acct 自己户口 1 和 2 之间' },
    change: { type: 'string', enum: ['inv', 'both', 'place', 'ret'], description: 'inv 只改邀约人；both 邀约人和安置人；place 只改安置人；ret 归还原邀约人' },
    ret: { type: 'string', enum: ['lt6', 'gt6'], description: '归还原邀约人：未满半年 lt6，超过 gt6；不是归还就填 gt6' },
    due: { type: 'string', enum: ['ok', 'early'], description: '申请期限已满 ok，未满 early' },
    tools: { type: 'string', enum: ['yes', 'no'], description: '学员买过工具吗' },
    recent: { type: 'string', enum: ['yes', 'no'], description: '一年内换过邀约人吗' } }, ['scope', 'change', 'ret', 'due', 'tools', 'recent']) },
};
export const TOOL_DEFS = Object.entries(CALLS).map(([name, { run, ...d }]) => ({ name, ...d }));

export function call(name, input) {
  try { return JSON.stringify(CALLS[name] ? CALLS[name].run(input || {}) : { 错误: '没有这个工具' }); }
  catch (e) { console.error('当场计算失败', name, e); return JSON.stringify({ 错误: '这次算不出来，请同事用判定器算' }); }
}

// 放进提示词的目录：有哪些工具、马币价、PV。其他币别和材质用 tool_info 查
export const CATALOG = TOOLS.map((t) => `${t.c}｜${t.n}｜${t.price.MYR ? 'RM' + num(t.price.MYR) : '没有价格'}｜PV ${t.pv || '没写'}`).join('\n');
