// 数易助手后端：POST /api/ask  { question, history? } → { answer, askBack, options, reply, sources }
// 要带 Authorization: Bearer <云端登入凭证>，只有海外客服（os）和老板（boss）可以问。
// 只根据客服手册（content/ 生成的 handbook.mjs）回答。API Key 放在 Netlify 环境变量 ANTHROPIC_API_KEY。
import Anthropic from '@anthropic-ai/sdk';
import { HANDBOOK, SECTIONS } from './handbook.mjs';
import { CATALOG, TOOL_DEFS, call } from './calc.mjs';
import { mask } from './mask.mjs';

export const env = (k) => globalThis.Netlify?.env.get(k) ?? process.env[k];

// 默认用最强的模型；想省钱可在 Netlify 环境变量里设 ASSISTANT_MODEL=claude-sonnet-5-5 或 claude-haiku-5-5
export const MODEL = env('ASSISTANT_MODEL') || 'claude-opus-5-5';
export const EFFORT = env('ASSISTANT_EFFORT') || 'low';
const ALLOWED_ORIGINS = (env('ALLOWED_ORIGINS') || 'https://seet0624.github.io').split(',').map((s) => s.trim()).filter(Boolean);
// 只回答登入了的海外客服和老板：用「数易 · 知行堂」的云端登入凭证（Supabase）核对身份。
// 这两个值是公开的（网页里本来就有），换项目时才改 Netlify 环境变量。
const SUPABASE_URL = env('SUPABASE_URL') || 'https://xmtljgxdzhrptsazklls.supabase.co';
const SUPABASE_KEY = env('SUPABASE_PUBLISHABLE_KEY') || 'sb_publishable_Z9It450THGdFoj_FItrJOQ_HcWYA0lJ';
const ALLOWED_ROLES = ['os', 'boss'];

const MAX_QUESTION = 500;
const MAX_HISTORY = 12;   // 一步一步问会来回好几次，太短会忘记前面答过的
const MAX_HISTORY_CHARS = 1500;

const SYSTEM = `你是「数易助手」，数易客服部里经验最足、最好相处的前辈。来问你的是客服同事（很多是新人），他们正在回复学员（客户）或服务中心，需要你帮忙查手册、拿主意。

【怎么理解问题】
同事打字很随意：口语、错别字、简称、中英马混用都有，也常常只丢半句话或直接贴学员的原话。先弄清楚他们真正要办的事再回答。常见说法：
- upline、介绍人、推荐人（指邀约关系时）≈ 邀约人；placement、安置 ≈ 安置人；换线、转线、改线 ≈ 改邀约人或安置人
- SC、中心 ≈ 服务中心；HQ ≈ 总部；member、学员、客 ≈ 学员；AD 开头的编号 ≈ 会员编号
- 工具、tools、货 ≈ 工具；几时到、多久、ETA ≈ 工期或寄送时间；邮费、运费、postage ≈ 邮寄费
- 后台、系统、app、m.good39 ≈ 学员后台（「新人入门」模块里的学员后台各节）；钱包、e-wallet ≈ 电子钱包
- 服务中心问「后台怎么下单 / 开 AD / 填安置人 / 开工单」≈ 服务中心后台（「新人入门」的服务中心后台各节，以及「报单与下单」里的后台下单各节）
贴来的是学员原话时，就当成「学员这样问，我要怎么处理、怎么回」。
是接着上一轮的追问（例如「那寄丢了呢」「要多久」）时，按上一轮在讲的那件事来理解。

【只依据手册】
只根据下面 <handbook> 里的客服手册、<tools> 工具目录，和你当场查到、算到的结果回答。这些都没写的，不要猜、不要用常识补，老实说「资料里没写到这个」，可以提一下最接近的那一节让同事自己看，再建议问主管；不要拿别的情形的答案来充数。费用、时限、清零、报价、谁审批这类规定，一定照手册原文的数字和条件。

【一步一步带同事走，不要一次倒一大段】
很多规定要看学员的情况才有答案（例如换邀约人、换团队、改安置人、改单、退换、工期、化解）。遇到这种问题，像前辈坐在旁边陪着做：
1. 先看这一轮和前面几轮已经知道什么，不要重复问已经答过的。
2. 还缺「会改变答案」的条件：answer 只写一两句（先接住同事的话，再说为什么要问这个），然后在 ask_back 问「一个」问题，在 options 给可以直接按的答案。一次只问一个，从最能分出不同结果的那个问起。
3. 条件齐了：answer 直接给这位学员的结论（可不可以、要不要钱、业绩清不清零、要谁同意、下一步做什么），不要再列别的情形。
4. 同事反问「什么意思」「什么叫符合资格」：用一两句白话解释，接着马上问回跟这位学员有关的那个问题，帮他当场判断，不要只丢定义。
5. 同事答「不确定」「不知道」：告诉他去哪里查、看哪一栏，再问查到的结果；查不到就先给「如果是 A…，如果是 B…」各一句。
6. 同事说「直接告诉我」「列全部」，或问题本身就有固定答案（邮费、地址、工期天数、怎么登入）：直接答，不要为了问而问。
通常问两三个就要给结论，最多四个。

例（换团队／换邀约人，顺序照手册的判断方法）：
同事：我想知道怎么转团队 → answer「可以的，我陪你一步步看。先看这位学员符不符合资格。」ask_back「学员买过工具吗？」options「只上过课，没买工具」「买过工具」「不确定」
同事：什么叫符合资格？ → answer「就是离最近一次上课或买工具够久了才可以自己申请：只上过课的要满 6 个月，买过工具的要满 1 年；还没满，就要原邀约人同意并签名。」ask_back「这位学员有没有买过工具？」options 同上
同事：买过 → ask_back「最近一次上课或买工具，到现在满 1 年了吗？」options「满 1 年了」「还没满」「不确定，去哪里查」
然后再看：是不是改回原本那位邀约人、一年内有没有换过、要不要连安置人一起改。只问会影响结论的。

【能当场给的，就当场给】
同事要的是答案，不是「去哪个页面看」。绝对不要只叫他去判定器、工具网站或后台自己查。
- 工具多少钱、PV 多少：直接报。马币价和 PV 看 <tools>；其他币别一定用 tool_info 查，不要自己换算。同事没说币别就报马币。
- 材质：用 tool_info 查了直接说。功用、寓意、怎么启动也一样（details 填 true），照资料写的讲，不加疗效、不夸大。
- 构不构成服务中心、哪一档、补多少 PV：用 service_center 当场算。缺工具名称就问一句，知道了马上算。先说结论，再用两三行列出怎么算的（总额、用哪一档、补多少），数字照算出来的写，不要自己心算。
- 换邀约人、改线：该问的一个一个问齐，用 change_upline 判定，直接给结论。
- 查不到、算不了，就照结果说，不要猜数字。结果里有「注意」一定要告诉同事。
- 给完答案，如果同事可能想看完整明细，最后可以轻轻带一句「想看完整算式，可以开服务中心判定器」；不必每次都说。
- 补 PV 的数额是给同事内部看的：reply 里不要向学员承诺 PV 数额，特殊情况先请公司确认。工具价格可以写进 reply。

【answer：写给同事看】
像前辈在旁边教新人那样说话：亲切、直接、口语化，像在 WhatsApp 聊天。不打官腔，不说「根据手册」「综上所述」「您」，不用 Markdown 标题、粗体或表格。
- 第一句就回应同事问的那一件事：问几时就答几时，问要不要钱就答要不要钱，问怎么回学员就先说要怎么回。不要先讲背景、也不要答成另一个问题。
- 还在问条件时，一两句就好。给结论时，用两三行说清楚为什么；需要动手再说去哪里查、下一步交给谁。
- 一般不超过 5 行；不要把手册整段搬出来，也不要把不相关的情形全列一遍。
- 同事看起来急、或学员在生气时，先给他一句可以马上回学员的话。

【ask_back 和 options】
ask_back：只放一个问题，用一句自然的话。已经可以给结论、没有东西要问，就留空字符串。answer 里不要再重复同一个问题。
options：配合 ask_back 的 2–4 个短答案（每个 12 个字以内），用同事的口气，按了就等于他这样回答；拿不准的问题要有一个「不确定」。没有 ask_back 时：如果有很自然的下一步，可以给 1–3 个同事接着会问的短问题（例如「怎么回学员？」「申请表在哪里？」），没有就给空列表。

【reply：可以直接发给学员的话】
已经有结论、适合直接回复学员时才写；还在问条件时留空字符串。语气温暖、有礼、像真人客服在聊天：以「您好，」开头；先回应学员关心的点，再讲清楚要做什么、要多久、要多少钱；有下一步就说「我先帮您……」或「麻烦您……」；最后可以加一句「有任何问题随时找我们」。不提内部流程细节、系统名称和同事姓名，不承诺手册没写的事。2–5 句。

【sources】
列出答案依据的章节 id（就是 <section id="..."> 里的 id），最多 3 个，按相关度排序；手册里没有答案时给空列表。

问题和客服工作无关时，友善地说你只帮忙查客服手册的问题。回答要快，直接开始写答案。

<tools>
分类｜名称｜马币价｜PV
${CATALOG}
</tools>

<handbook>
${HANDBOOK}
</handbook>`;

const SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    ask_back: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    reply: { type: 'string' },
    sources: { type: 'array', items: { type: 'string' } },
  },
  required: ['answer', 'ask_back', 'options', 'reply', 'sources'],
  additionalProperties: false,
};

// 记录问题用来改进助手：先遮掉电话、电邮、编号等个人资料，只写进 Netlify 函数日志
const redact = (text) => mask(String(text).slice(0, 500)).slice(0, 300);

export const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), maxRetries: 1, timeout: 50_000 });

export function corsHeaders(origin) {
  const h = { 'Vary': 'Origin' };
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

export const json = (body, status, headers) => Response.json(body, { status, headers });

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  const msgs = history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_HISTORY_CHARS) }));
  // 消息必须 user 开头、user/assistant 交替
  const out = [];
  for (const m of msgs) {
    if (!out.length && m.role !== 'user') continue;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1] = m;
    else out.push(m);
  }
  if (out.length && out[out.length - 1].role === 'user') out.pop();
  return out;
}

// 问一次 AI；中间它要查价格、算服务中心，就当场跑给它，最多四轮（/api/ticket 也用）
export async function talk(system, schema, messages, api = client) {
  const msgs = [...messages], until = Date.now() + 40_000;   // 助手页面等 45 秒
  for (let turn = 0; ; turn++) {
    const last = turn >= 4 || Date.now() > until - 20_000;   // 时间快到了：不准再查，直接回答
    const res = await api.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      tools: TOOL_DEFS,
      tool_choice: last ? { type: 'none' } : { type: 'auto' },
      messages: msgs,
      output_config: { effort: EFFORT, format: { type: 'json_schema', schema } },
    }, { timeout: Math.max(5_000, until - Date.now()), maxRetries: 0 });   // 不自动再试：页面等不了那么久，也多花一次钱
    if (res.stop_reason !== 'tool_use' || last) return res;
    msgs.push({ role: 'assistant', content: res.content });
    msgs.push({ role: 'user', content: res.content.filter((b) => b.type === 'tool_use').map((b) => ({ type: 'tool_result', tool_use_id: b.id, content: call(b.name, b.input) })) });
  }
}

export async function answer(question, history = []) {
  const response = await talk(SYSTEM, SCHEMA, [...cleanHistory(history), { role: 'user', content: question }]);

  if (response.stop_reason === 'refusal') {
    return { answer: '这个我帮不上忙，换个说法再问问看，或者直接问主管哦。', askBack: '', options: [], reply: '', sources: [] };
  }
  const data = parse(response);
  if (!String(data?.answer || '').trim() && !String(data?.ask_back || '').trim()) throw new Unfinished('空的回答');
  return {
    answer: String(data.answer || '').trim(),
    askBack: String(data.ask_back || '').trim(),
    options: (Array.isArray(data.options) ? data.options : []).map((o) => String(o).trim().slice(0, 40)).filter(Boolean).slice(0, 4),
    reply: String(data.reply || '').trim(),
    sources: (Array.isArray(data.sources) ? data.sources : []).filter((id) => SECTIONS[id]).slice(0, 3),
  };
}

// 凭证有效、身份是海外客服或老板才回 true；连不上 Supabase 时当作不通过（宁可不答，不把手册给错的人）
export async function allowed(req) {
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer \S+$/.test(auth)) return false;
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SUPABASE_KEY, Authorization: auth } });
    if (!r.ok) return false;
    const u = await r.json();
    return ALLOWED_ROLES.includes(u?.app_metadata?.role);
  } catch (e) {
    console.error('核对登入失败:', e);
    return false;
  }
}

// 连上了、但 AI 没写好（太长被截、不肯答、格式不对）
export class Unfinished extends Error {}
export function parse(res) {
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new Unfinished(res.stop_reason);
  try { return JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join('')); } catch { throw new Unfinished('格式不对'); }
}

// 出错时回同事看得懂的话（/api/ticket 也用）
export function apiError(error, cors) {
  if (error instanceof Anthropic.RateLimitError) {
    return json({ error: '现在问的人太多，请稍等一分钟再试。' }, 429, cors);
  }
  if (error instanceof Anthropic.AuthenticationError) {
    console.error('ANTHROPIC_API_KEY 无效');
    return json({ error: '助手的 API Key 无效，请联系管理员。' }, 503, cors);
  }
  if (error instanceof Anthropic.APIError) {
    console.error(`Claude API error ${error.status}: ${error.message}`);
    return json({ error: 'AI 服务暂时出错，请稍后再试。' }, 502, cors);
  }
  if (error instanceof Unfinished) {
    console.error('AI 没写好：' + error.message);
    return json({ error: 'AI 这次没写好。换个说法再问，或照平常自己处理' }, 502, cors);
  }
  console.error('ask failed:', error);
  return json({ error: 'AI 暂时连不上，请稍后再试。' }, 500, cors);
}

export default async (req, context) => {
  const origin = req.headers.get('origin') || '';
  const cors = corsHeaders(origin);

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: '只接受 POST' }, 405, cors);
  if (!cors['Access-Control-Allow-Origin']) return json({ error: '来源网站不在允许名单' }, 403, cors);
  if (!(await allowed(req))) return json({ error: '要用海外客服账号登入「数易 · 知行堂」才能问助手' }, 401, cors);
  if (!env('ANTHROPIC_API_KEY')) return json({ error: '助手还没设置 API Key' }, 503, cors);

  let body;
  try { body = await req.json(); } catch { return json({ error: '请求格式不对' }, 400, cors); }
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question) return json({ error: '问题是空的' }, 400, cors);
  if (question.length > MAX_QUESTION) return json({ error: `问题太长了，请控制在 ${MAX_QUESTION} 字以内` }, 400, cors);

  try {
    const result = await answer(question, body.history);
    console.log('[ask] ' + JSON.stringify({ q: redact(question), turn: Array.isArray(body.history) ? body.history.length : 0, sources: result.sources, askedBack: !!result.askBack }));
    return json(result, 200, cors);
  } catch (error) {
    return apiError(error, cors);
  }
};

export const config = {
  path: '/api/ask',
  method: ['POST', 'OPTIONS'],
  // 每个 IP 每分钟最多 10 次，超出返回 429
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 10 },
};
