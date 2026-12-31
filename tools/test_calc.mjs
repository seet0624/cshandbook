// 先 node tools/build_handbook.mjs，再 node tools/test_calc.mjs —— 助手当场查价、判定（不连 AI）
import assert from 'node:assert';
process.env.ANTHROPIC_API_KEY ||= 'test';
const { TOOLS, find, toolInfo, serviceCenter, changeUpline, call, CALLS } = await import('../netlify/functions/ask/calc.mjs');
const { talk } = await import('../netlify/functions/ask/ask.mjs');
const { ServiceCenter } = await import('../netlify/functions/ask/judge.mjs');
const { loadContent } = await import('./build_handbook.mjs');
const one = (n, c = 'MYR') => toolInfo({ names: [n], currency: c, details: false })[0].工具[0];
const sc0 = (n, c) => serviceCenter({ currency: c, items: [{ name: n, qty: 1 }], total: 0 });
// 价格、材质
assert.ok(one('天解').价格 === 'MYR 67,000' && one('天解手表', 'SGD').价格 === 'SGD 22,333' && /316 钢/.test(one('天解').材质));
assert.ok(one('天富女款').价格 === 'MYR 31,500' && one('天富手表（男）').价格 === 'MYR 39,861' && one('crown ring').名称 === '皇冠戒指' && /没写/.test(one('幸福戒指').材质));
assert.ok(one('kai fu').价格 === 'MYR 7,110' && one('开复').PV === 740 && one('开复', 'SGD').价格 === 'SGD 2,370' && one('数字幸福手链', 'CAD').价格 === 'CAD 338' && one('天富手表（男）', 'CNY').价格 === 'CNY 75,790');   // 2027-01-01 价目表
assert.ok(/不要猜/.test(toolInfo({ names: ['没有这个'], currency: 'MYR' })[0].结果) && find('').length === 0);
assert.deepEqual(TOOLS.filter((t) => find(t.n).length !== 1 || find(t.n)[0] !== t).map((t) => t.n), []);
assert.deepEqual(TOOLS.filter((t) => !t.facts.length).map((t) => t.n), ['企业名正言顺']);   // 工具网站没有这一件
// 汇率表（content/汇率与工期.js）跟服务中心判定器一样，改一边忘了另一边就报错
const fx = Object.fromEntries(loadContent().fx.map((x) => [x.c, x.r]));
assert.deepEqual(new ServiceCenter().D0.cur.filter((x) => fx[x.c] !== x.r).map((x) => `${x.c} 判定器 ${x.r}、汇率表 ${fx[x.c]}`), []);
// 服务中心：跟手册 6.3 的例子一样
const sc = (items, currency = 'MYR', total = 0) => serviceCenter({ currency, items, total });
assert.equal(sc([{ name: '天晋手表', qty: 1 }]).补PV美金, '4,630.56');
assert.ok(/50% 工具（天晋手表）[\s\S]*30% 工具（开泰戒指）/.test(sc([{ name: '天晋', qty: 1 }, { name: '开泰戒指', qty: 1 }]).算式));
assert.ok(/未达/.test(sc([{ name: '天解手表', qty: 1 }], 'SGD').判定) && /139,000 档/.test(sc([{ name: '天解手表', qty: 3 }]).判定));
assert.ok(sc([], 'MYR', 108675).补PV_30比例.includes('2778.33') && sc([]).算不了 && sc([{ name: '天富', qty: 1 }]).可能是.length === 2);
for (const qty of [0, -1, 100, 1.5, null]) assert.ok(/数量/.test(sc([{ name: '天解手表', qty }]).算不了), String(qty));
assert.ok(sc(Array(21).fill({ name: '天解手表', qty: 1 })).算不了 && sc([{ name: '天解手表', qty: 3 }], 'MYR', 5000).算不了);
assert.ok(!find('开泰手表').length && !find('天晋戒指').length && !find('天星手表男款').length && !find('瑞启女款').length && one('幸福手链').名称 === '数字幸福手链' && find('幸福').length === 2 && toolInfo({ names: ['开运手表'], currency: 'MYR' })[0].相近的[0] === '开运吊坠' && sc([{ name: '天解戒指', qty: 1 }]).算不了 && toolInfo({ names: Array(13).fill('天解'), currency: 'MYR' }).查不了 && toolInfo({ names: Array(12).fill('天解'), currency: 'MYR' }).length === 12);
// 改线
const up = (x) => changeUpline({ scope: 'in', change: 'inv', ret: 'gt6', due: 'ok', tools: 'yes', recent: 'no', ...x });
assert.ok(up({}).费用 === 'RM600 手续费' && /原邀约人签名/.test(up({ due: 'early' }).需谁同意) && up({ recent: 'yes' }).费用 === '不受理' && /免费/.test(up({ tools: 'no' }).费用));
assert.ok(/^清零/.test(up({}).业绩及级别) && /不用清零/.test(up({ tools: 'no' }).业绩及级别) && up({ change: 'ret', ret: 'lt6' }).业绩及级别 === '不清零' && up({ scope: 'new', change: 'ret' }).判不了);
assert.ok(/没有这个工具/.test(call('rm', {})) && /算不了/.test(call('service_center', { currency: 'MYR', items: [null], total: 0 })));
// 跟 AI 来回：查完把结果交回去；一直查也会停下来回答
const seen = [], api = (stop) => ({ beta: { messages: { create: async (q) => { seen.push(q); return stop(seen.length, q); } } } });
const use = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'tool_info', input: { names: ['天解'], currency: 'MYR', details: false } }] }, end = { stop_reason: 'end_turn', content: [] };
assert.equal(await talk('s', {}, [{ role: 'user', content: 'q' }], api((n) => (n === 1 ? use : end))), end);
assert.ok(seen[1].messages[2].content[0].tool_use_id === 'a' && /67,000/.test(seen[1].messages[2].content[0].content) && seen[1].messages.length === 3);
seen.length = 0; await talk('s', {}, [{ role: 'user', content: 'q' }], api((n, q) => (q.tool_choice.type === 'none' ? end : use))); assert.equal(seen.length, 5);
for (const c of Object.values(CALLS)) assert.ok(c.strict && c.input_schema.additionalProperties === false);
console.log('全部通过');
