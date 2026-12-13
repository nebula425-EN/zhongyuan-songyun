'use strict';
/*
 * 赛前预热脚本：把常用组合提前生成好存进缓存，比赛现场点击即秒出。
 * 用法（先启动 server.js，再另开一个窗口运行）：node prewarm.js
 * 需要已在 config.json 填好 key。
 */
const http = require('http');

const PORT = 8787;
const PRESETS = [
  { theme: '黄河故道 · 牡丹', product: 'tote',     style: '宋画青绿', elements: ['牡丹', '仙鹤'],   palette: '天青', craft: '丝印' },
  { theme: '黄河故道 · 牡丹', product: 'scarf',    style: '国风手绘', elements: ['牡丹', '祥云'],   palette: '绛红', craft: '丝印' },
  { theme: '龙门石窟 · 宋韵', product: 'badge',    style: '国潮插画', elements: ['龙门石窟', '牡丹'], palette: '赭黄', craft: '珐琅' },
  { theme: '嵩山少林 · 禅意', product: 'magnet',   style: '青花瓷韵', elements: ['仙鹤', '祥云'],   palette: '天青', craft: '浮雕' },
  { theme: '汴京繁华 · 清明', product: 'cup',      style: '宋画青绿', elements: ['牡丹', '黄河'],   palette: '墨黛', craft: '丝印' },
  { theme: '中原宋韵', product: 'screen',          style: '新中式留白', elements: ['宋瓷', '梅花'], palette: '月白', craft: '烫金' },
  { theme: '河洛文化 · 祥瑞', product: 'cards',    style: '国潮插画', elements: ['青铜鼎', '回纹'], palette: '赭黄', craft: '烫金' },
  { theme: '书院书香 · 中原', product: 'bookmark', style: '国风手绘', elements: ['古琴', '荷塘'],   palette: '豆绿', craft: '镂空' }
];

function post(path, body, token) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port: PORT, path, method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length,
        ...(token ? { 'x-access-token': token } : {})
      }, timeout: 300000
    }, res => {
      let out = '';
      res.on('data', c => out += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(out) }); }
        catch (e) { reject(new Error('响应非 JSON（HTTP ' + res.statusCode + '）：' + out.slice(0, 200))); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    req.write(data); req.end();
  });
}
function get(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, res => {
      let out = ''; res.on('data', c => out += c);
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

(async () => {
  console.log('检查服务与模式...');
  let cfg;
  try { cfg = await get('/api/config'); }
  catch (e) { console.error('连不上服务，请先双击 start.bat 启动 server.js'); process.exit(1); }
  if (cfg.mode !== 'live') {
    console.error('当前是演示模式（没配 key）。预热需要真实生图，请先在 config.json 填 key 并重启服务。');
    process.exit(1);
  }
  console.log('真实生图模式，开始预热 ' + PRESETS.length + ' 个组合...');
  console.log('（每个约 10-40 秒，共约 2-5 分钟，请耐心等）\n');
  const r = await post('/api/prewarm', PRESETS, cfg.token);
  if (r.status !== 200) { console.error('预热失败：', r.body); process.exit(1); }
  r.body.results.forEach((x, i) => {
    console.log((i + 1) + '. ' + x.slots.product + ' · ' + x.slots.theme + ' — ' +
      (x.ok ? '成功 ' + (x.elapsed / 1000).toFixed(1) + 's' : '失败：' + x.error));
  });
  console.log('\n完成。缓存条目：' + r.body.cacheCount + '。现在去网页点这些组合，全部秒出。');
})();
