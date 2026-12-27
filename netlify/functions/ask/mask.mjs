// 送给 AI、写进日志以前先遮掉电邮、证件／学员编号、电话和户口。日期、金额、PV 留着，看期限和报价要用。
// 知行堂 handbook/mail/mail.js 的 Mail.mask 是同一套，改一边要改两边（两边的考题用同一批假样本）。不用 (?<!…)：旧 iPhone 会整个档读不到。
const DATE = /(\b(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]20\d{2})\b)/;
const MONEY = /^(RM|MYR|USD|SGD|CNY|RMB|HKD|TWD|NTD|NT|IDR|RP|VND|PHP|THB|BND|AUD|PV)$/i;
export const mask = (s) => String(s ?? '')
  .replace(/[０-９Ａ-Ｚａ-ｚ＠．－＋＿]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\u2010-\u2015\u2212]/g, '-')
  .replace(/[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g, '[电邮]')
  .split(DATE).map((x, i) => (i % 2 ? x : x
    .replace(/(^|[^A-Za-z])([A-Za-z]{1,8})([-_ ]?)(\d{4,})([A-Za-z]{0,3})(?![A-Za-z0-9])/g, (all, pre, a, gap, n, z) => (!z && (MONEY.test(a) || (gap === ' ' && /^20\d\d$/.test(n))) ? all : pre + '[编号]'))
    .replace(/(^|[^\d.,])((?:\+\d{0,3}|0)\d{1,3}(?:[./]\d{2,4}){2,4})(?!\d)/g, '$1[号码]')
    .replace(/\+?\d[\d\s()-]{6,}\d/g, '[号码]'))).join('');
export const noDate = (s, f) => String(s).split(DATE).map((x, i) => (i % 2 ? x : f(x))).join('');
