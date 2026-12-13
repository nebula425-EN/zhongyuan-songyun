'use strict';
/*
 * 3D 立体全貌图预跑：给 8 类产品各出一张「产品立起来的 3D 立体渲染图」。
 * 用法（先启动 server.js，再另开窗口）：node threed-prewarm.js
 */
const http = require('http');
const PORT = 8787;

function get(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, res => {
      let out = ''; res.on('data', c => out += c);
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
function post(path, body, token) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port: PORT, path, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'x-access-token': token },
      timeout: 300000
    }, res => {
      let out = ''; res.on('data', c => out += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(out) }); } catch (e) { reject(new Error('响应非 JSON')); } });
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    req.write(data); req.end();
  });
}

(async () => {
  let cfg;
  try { cfg = await get('/api/config'); }
  catch (e) { console.error('连不上服务，请先启动 server.js'); process.exit(1); }
  if (cfg.mode !== 'live') { console.error('当前为演示模式，先在 config.json 填 key'); process.exit(1); }

  const gal = await get('/api/gallery');
  const picked = {};
  for (const it of gal.items) {
    if (it.productId && !picked[it.productId]) picked[it.productId] = it;
  }
  const ids = Object.keys(picked);
  if (!ids.length) { console.error('没有产品图，请先跑 prewarm.js'); process.exit(1); }

  console.log('开始预跑 ' + ids.length + ' 张 3D 立体全貌图…\n');
  let ok = 0, fail = 0;
  for (const pid of ids) {
    const it = picked[pid];
    const slots = { theme: it.theme, style: it.style, palette: it.palette, elements: it.elements };
    try {
      const r = await post('/api/threed', { productId: pid, productName: it.productName, slots, force: false }, cfg.token);
      if (r.status === 200 && r.body.image) { ok++; console.log('✓ ' + it.productName + ' — ' + r.body.image + (r.body.cached ? '（已有）' : '')); }
      else { fail++; console.log('✗ ' + it.productName + ' — ' + JSON.stringify(r.body).slice(0, 120)); }
    } catch (e) { fail++; console.log('✗ ' + it.productName + ' — ' + e.message); }
  }
  console.log('\n完成：成功 ' + ok + '，失败 ' + fail + '。');
})();
