// node tools/build_tool_facts.mjs <shuyitoolguidance 资料夹> <internalanalysis/numera 资料夹>
// 抄出每件工具的材质、寓意、启动方法 → 工具资料/工具网站.json。
// 这个仓库是公开的，工具网站的仓库是私人的：只收「公开的 numera/ 里本来就有的字」和「判定器里本来就有的工具」，其他的一律不抄，只在这里列出来。
// 价格不抄（以判定器为准），只核对两边是否一样。
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const scripts = (d) => fs.readdirSync(path.join(d, 'assets')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(d, 'assets', f), 'utf8'));
function site(d, needs) {
  const w = {}, files = scripts(d); w.window = w; vm.createContext(w);
  for (const need of needs) { const s = files.find((x) => x.includes(need)); if (!s) throw new Error(d + ' 里找不到 ' + need); vm.runInContext(s, w); }
  return w;
}
if (!process.argv[3]) throw new Error('要给两个资料夹：工具网站、公开的 numera');
const base = ['window.PRODUCTS =', 'window.EFFICACY ='], w = site(process.argv[2], [...base, 'window.PRICING =']);
const o = site(process.argv[3], base), open = JSON.stringify([o.PRODUCTS, o.EFFICACY, o.EFFICACY_CAT, o.EFFICACY_GROUPS]), pub = (t) => (t && open.includes(JSON.stringify(t).slice(1, -1)) ? t : '');
const D = JSON.parse(fs.readFileSync(path.join(root, '判定器', '服务中心判定器.dc.html'), 'utf8').match(/D0 = (\{.*\});/)[1]);
// 网站的叫法 → 判定器的叫法
const SAME = { 鸿运手表: '流年鸿运手表（男款/女款）', '165 平衡牌': '165平衡牌', '57 桌牌': '57风水门牌', '96 牌': '96风水门牌', '63 桌牌': '63风水桌牌', 名正言顺: '名正言顺命名' };
const bare = (s) => s.replace(/（.*?）/g, ''), left = [], odd = [];
const out = w.PRODUCTS.map((p) => {
  const n = SAME[p.nameZh] || p.nameZh, all = D.tools.filter((t) => t.n === n || (bare(t.n) === bare(n) && !(/（[男女]款）/.test(t.n) && /（[男女]款）/.test(n))));
  if (!all.length) { left.push('整件不抄（判定器没有）：' + p.id); return null; }
  const e = w.efficacyFor(p), pr = w.PRICING[p.id] || { price: {} };
  if (all.some((t) => t.pv !== pr.pv || D.cur.some((c, i) => pr.price[c.c] && Math.abs(pr.price[c.c] - (t.p[i] || 0)) > 0.011))) odd.push(p.nameZh);
  if (p.materialZh && !pub(p.materialZh)) left.push('材质不抄（还没公开）：' + p.nameZh);
  return {
    n, site: pub(p.nameZh) || n, en: pub(p.nameEn) || o.PRODUCTS.find((x) => x.id === p.id)?.nameEn || '', material: pub(p.materialZh),
    uses: [e?.lead?.zh, ...(e?.uses || []).map((u) => u.zh)].filter(pub),
    start: (p.activation || []).filter((a) => pub(a.bodyZh)).map((a) => [a.titleZh, a.bodyZh, (a.rulesZh || []).filter((r) => pub(r.value)).map((r) => r.label + '：' + r.value).join('；'), pub(a.warnZh)].filter(Boolean).join('　')),
  };
}).filter(Boolean);
fs.writeFileSync(path.join(root, '工具资料', '工具网站.json'), '[\n' + out.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n');
console.log([out.length + ' 件工具 → 工具资料/工具网站.json', ...left, odd.length ? '价格或 PV 跟判定器不同，要问公司：' + odd.join('、') : '价格都跟判定器一样'].join('\n'));
