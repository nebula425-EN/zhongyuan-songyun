'use strict';
/*
 * 应用场景预跑脚本：给 8 类产品的展厅场景图提前生成好，现场点开秒出。
 * 用法（先启动 server.js，再另开窗口）：node scene-prewarm.js
 * 需要 config.json 已填 key。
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

  const gal = await get('/api/gallery');
  // 每个产品取一张代表图，用它的槽位做场景图风格参考
  const picked = {};
  for (const it of gal.items) {
    if (it.productId && !picked[it.productId] && gal.presets[it.productId]) {
      picked[it.productId] = it;
    }
  }
  const ids = Object.keys(picked);
  if (!ids.length) { console.error('没有找到带预设的产品图，请先预热产品图'); process.exit(1); }

  console.log('开始预跑 ' + ids.length + ' 个产品的应用场景图（每个约 10-20 秒）...\n');
  let ok = 0, fail = 0;
  for (const pid of ids) {
    const it = picked[pid];
    const slots = { theme: it.theme, style: '', palette: '', elements: [] };
    // 从 prompt 里粗略还原配色/元素留给服务端 preset 处理；这里只带 theme
    try {
      const r = await post('/api/scene', { productId: pid, productName: it.productName, slots, force: false }, cfg.token);
      if (r.status === 200 && r.body.image) { ok++; console.log('✓ ' + it.productName + ' — ' + r.body.image + (r.body.cached ? '（已有）' : '')); }
      else { fail++; console.log('✗ ' + it.productName + ' — ' + JSON.stringify(r.body).slice(0, 120)); }
    } catch (e) { fail++; console.log('✗ ' + it.productName + ' — ' + e.message); }
  }
  console.log('\n完成：成功 ' + ok + '，失败 ' + fail + '。去展厅点产品看场景图。');
})();
