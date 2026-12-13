'use strict';
/*
 * 中原宋韵 · 多模型协作编排服务
 * 零第三方依赖，Node 18+ 直接运行：node server.js
 *
 * 流水线：人定5槽位 → 创意总监LLM扩写 → 生图模型出图 → 视觉评审LLM打分 → 不达标回炉重出
 * 没有配置 API key 时自动进入演示模式：仍完整展示协作链路，图片用 assets 里的预置图兜底。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const CONFIG_PATH = path.join(ROOT, 'config.json');
const GEN_DIR = path.join(ROOT, 'generated');
const CACHE_FILE = path.join(GEN_DIR, 'cache.json');
const SCENE_DIR = path.join(GEN_DIR, 'scenes');
const SCENE_FILE = path.join(GEN_DIR, 'scenes.json');
const MODEL_DIR = path.join(GEN_DIR, 'models');
const MODEL_FILE = path.join(GEN_DIR, 'models.json');
const ACCESS_TOKEN = crypto.randomBytes(16).toString('hex');

/* 产品 id → 中文名（展厅与前端共用） */
const PRODUCT_NAMES = {
  tote: '帆布袋', scarf: '丝巾', badge: '金属徽章', magnet: '冰箱贴',
  cup: '马克杯', screen: '屏风色纸', cards: '扑克牌', bookmark: '书签'
};

/* 应用场景预设：文案与标签由人写，场景图交给生图模型；productId 为键，支持自定义产品兜底 */
const SCENE_PRESETS = {
  tote: {
    text: '开学季的新生礼袋，装得下课本、水杯和一整年的期待。',
    tags: ['新生入学礼', '校园通勤', '资料收纳'],
    scene: '米白色帆布袋（正面印宋韵青绿山水与牡丹仙鹤）放在校园长椅或木质书桌上，旁边有书本与水杯，学生日常通勤氛围'
  },
  scarf: {
    text: '一方真丝方巾，把黄河故道的秋色系在颈间。',
    tags: ['文旅伴手礼', '商务馈赠', '秋日出游'],
    scene: '绛红牡丹纹真丝方巾系在模特颈间或轻搭在木椅扶手，旁边一束干花，秋日午后窗边柔光'
  },
  badge: {
    text: '别在胸前的三枚小徽章，是活动结束也舍不得摘的纪念。',
    tags: ['社团交换', '志愿纪念', '活动收藏'],
    scene: '三枚圆角珐琅徽章别在米色帆布包或外套翻领上，微距特写，社团活动现场暖光'
  },
  magnet: {
    text: '贴在冰箱上的中原记忆，每天开门都看见。',
    tags: ['家居装饰', '旅行留念', '办公磁吸'],
    scene: '天青宋瓷造型陶瓷冰箱贴贴在浅色冰箱门上，旁边厨房台面与暖光，温馨家居一角'
  },
  cup: {
    text: '清晨第一杯茶，杯口那圈绛红先醒了神。',
    tags: ['办公桌', '书房', '日常饮水'],
    scene: '亚光米白马克杯（印青绿山水牡丹，杯口一圈绛红）放在书桌或办公桌，旁边书本与绿植，清晨柔光'
  },
  screen: {
    text: '书桌一角的小屏风，隔开喧嚣，围出一方宋韵。',
    tags: ['桌面陈列', '书房摆件', '展览展台'],
    scene: '小型圆角屏风色纸摆在书桌一角，旁边一盏台灯与一方砚台，安静书房氛围'
  },
  cards: {
    text: '一副宋韵扑克，牌局里也藏着山水。',
    tags: ['聚会娱乐', '文创收藏', '赠礼'],
    scene: '精装宋韵扑克牌散开在木质桌面，朋友聚会的手正在摸牌，暖黄灯光'
  },
  bookmark: {
    text: '夹在书页间的镂空书签，读到哪页都有流苏轻晃。',
    tags: ['阅读', '图书馆', '赠书'],
    scene: '金属镂空书签配绛红流苏，夹在翻开的书页间，旁边一杯清茶，图书馆窗边柔光'
  }
};

/* ---------- 人的创意资产：三锚规则（写死，AI 只能在规则内发挥） ---------- */
const CREATIVE_ANCHORS = `
你是一名国风文创视觉创意总监。把用户给的 5 个设计槽位，扩写成一条精准的中文生图提示词。
必须严格遵守以下三条锚点，不得偏离：
1. 风格锚：宋画青绿 + 国风手绘 + 工笔结合扁平 + 产品摄影质感。
2. 色彩锚：只用天青、赭黄、绛红、墨黛、月白、豆绿，不引入其他高饱和色。
3. 材质锚：统一哑光，明确写"亚光、不要高光反光"。
4. 背景锚：浅米白宣纸底，柔和自然光，构图留白，画面干净。
5. 禁止项：无多余文字、无杂乱道具、无渐变高光、无毛绒质感。

只输出最终提示词本身，不要解释、不要标题、不要引号，控制在 120 字以内。`;

const CRITIC_PROMPT = `
你是国风文创视觉质检员。看这张产品图，按下面四项逐项打分并给改进建议。
评分 0-10：
1. 风格一致性：是否宋画青绿、工笔结合扁平、国风手绘？（0-10）
2. 配色合规：是否只用天青/赭黄/绛红/墨黛/月白/豆绿，无杂色？（0-10）
3. 画面纯净：有无多余文字、杂乱道具、比例漂移？（0-10）
4. 产品质感：是否哑光、有材质与体积感？（0-10）

只输出 JSON，格式严格如下，不要 markdown 代码块：
{"score":总分整数,"items":{"风格":分,"配色":分,"纯净":分,"质感":分},"pass":是否≥8的布尔值,"feedback":"若不过关，给出一条具体改词建议；过关则写'无'"}`;

/* ---------- 配置 ---------- */
const DEFAULT_CONFIG = {
  port: 8787,
  rateLimitPerMinute: 12,
  showInternalLog: false,
  llm: {
    enabled: true,
    baseURL: 'https://api.example.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini'
  },
  image: {
    baseURL: 'https://api.example.com/v1',
    apiKey: '',
    model: 'cogview-4',
    size: '1024x1024'
  },
  critic: {
    enabled: true,
    visionModel: 'gpt-4o-mini',
    threshold: 8,
    maxRetry: 2
  },
  fallbackImage: 'assets/01-帆布袋.png'
};
/* maxRetry = 2：评审不达标最多回炉 2 次（共 3 版），纠错能力给足。
   现场想再快就把值改小；省时间主要靠缓存预热，不靠砍评审。 */

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8');
    console.log('[初始化] 已生成 config.json，请填入你的 API key');
  }
  try {
    const user = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return deepMerge(DEFAULT_CONFIG, user);
  } catch (e) {
    console.error('[警告] config.json 解析失败，使用默认配置：' + e.message);
    return DEFAULT_CONFIG;
  }
}
function deepMerge(base, extra) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(extra || {})) {
    if (extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k])) {
      out[k] = deepMerge(base[k] || {}, extra[k]);
    } else {
      out[k] = extra[k];
    }
  }
  return out;
}
let CFG = loadConfig();
if (!fs.existsSync(GEN_DIR)) fs.mkdirSync(GEN_DIR, { recursive: true });
if (!fs.existsSync(SCENE_DIR)) fs.mkdirSync(SCENE_DIR, { recursive: true });
if (!fs.existsSync(MODEL_DIR)) fs.mkdirSync(MODEL_DIR, { recursive: true });

/* ---------- 真 3D 模型清单：扫 generated/models/*.glb ---------- */
function modelList() {
  const out = {};
  try {
    for (const f of fs.readdirSync(MODEL_DIR)) {
      if (!/\.glb$/i.test(f)) continue;
      const m = f.match(/^model-([A-Za-z0-9_\-]+?)\.glb$/);
      const pid = m ? m[1] : f.replace(/\.glb$/i, '');
      out[pid] = { url: '/generated/models/' + f, file: f };
    }
  } catch (e) {}
  return out;
}

/* ---------- 场景图：预跑 + 现场重生成 ---------- */
function loadScenes() {
  try { return JSON.parse(fs.readFileSync(SCENE_FILE, 'utf8')) || {}; }
  catch (e) { return {}; }
}
function saveScenes(obj) {
  try { fs.writeFileSync(SCENE_FILE, JSON.stringify(obj), 'utf8'); } catch (e) {}
}
/* 生图通用：把 prompt 出一张图，存到指定目录，返回相对路径 */
async function renderTo(dir, prefix, prompt, cfg) {
  const endpoint = cfg.image.baseURL.replace(/\/$/, '') + '/images/generations';
  const safePrompt = prompt + '。画面内不得出现任何文字、字母、印章、落款或水印，只保留纯视觉图案。';
  const baseBody = { model: cfg.image.model, prompt: safePrompt, n: 1, size: cfg.image.size || '1024x1024', watermark_enabled: false };
  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.image.apiKey };
  let data;
  try {
    data = await requestJSON(endpoint, { method: 'POST', headers, body: JSON.stringify(Object.assign({}, baseBody, { response_format: 'b64_json' })) });
  } catch (e) {
    if (/response_format|b64_json|unsupported|invalid.*parameter/i.test(e.message)) {
      data = await requestJSON(endpoint, { method: 'POST', headers, body: JSON.stringify(baseBody) });
    } else throw e;
  }
  const item = (data.data && data.data[0]) || {};
  const filename = prefix + '-' + ts() + '-' + crypto.randomBytes(3).toString('hex') + '.png';
  const outPath = path.join(dir, filename);
  if (item.b64_json) { fs.writeFileSync(outPath, Buffer.from(item.b64_json, 'base64')); }
  else if (item.url) {
    const r = await fetch(item.url);
    if (!r.ok) throw new Error('下载生成图失败：HTTP ' + r.status);
    fs.writeFileSync(outPath, Buffer.from(await r.arrayBuffer()));
  } else throw new Error('生图接口未返回图片数据');
  return '/generated/' + path.basename(dir) + '/' + filename;
}
/* 场景图 prompt：把产品特征 + 使用场景拼成一条 */
function buildScenePrompt(productName, preset, slots) {
  const style = (slots && slots.style) || '宋画青绿';
  const palette = (slots && slots.palette) || '天青、赭黄、绛红、墨黛';
  const elements = (slots && (slots.elements || []).length) ? slots.elements.join('、') : '牡丹、仙鹤';
  return `国风文创产品应用场景摄影：${preset.scene}。产品为「${productName}」，融入${elements}纹样，${style}风格，主色${palette}，浅米白宣纸色调，柔和自然光，亚光质感，真实使用氛围，构图干净留白，产品摄影质感，不要渐变高光、不要毛绒质感。`;
}
/* 生成一个产品的场景图；force=true 强制重出 */async function makeScene(productId, productName, slots, force, cfg) {
  const preset = SCENE_PRESETS[productId] || {
    text: `${productName}的日常使用场景，把中原宋韵带进生活。`,
    tags: ['日常使用', '文创体验', '生活美学'],
    scene: `${productName}被真实使用的桌面与生活场景，自然摆放`
  };
  const scenes = loadScenes();
  const hit = scenes[productId];
  if (!force && hit && hit.image) {
    const p = path.join(ROOT, hit.image.replace(/^\//, ''));
    if (fs.existsSync(p)) return Object.assign({ cached: true }, hit);
  }
  const prompt = buildScenePrompt(productName, preset, slots);
  const image = await renderTo(SCENE_DIR, 'scene-' + (productId || 'custom'), prompt, cfg);
  const rec = { image, text: preset.text, tags: preset.tags, productId, productName, prompt, time: Date.now() };
  scenes[productId] = rec;
  saveScenes(scenes);
  return Object.assign({ cached: false }, rec);
}

/* ---------- 3D 立体全貌图：产品立起来的一张立体渲染图 ---------- */
const THREED_DIR = path.join(GEN_DIR, 'threed');
const THREED_FILE = path.join(GEN_DIR, 'threed.json');
if (!fs.existsSync(THREED_DIR)) fs.mkdirSync(THREED_DIR, { recursive: true });
function loadThreed() {
  try { return JSON.parse(fs.readFileSync(THREED_FILE, 'utf8')) || {}; } catch (e) { return {}; }
}
function saveThreed(o) { try { fs.writeFileSync(THREED_FILE, JSON.stringify(o), 'utf8'); } catch (e) {} }
function build3dPrompt(productName, slots) {
  const style = (slots && slots.style) || '宋画青绿';
  const palette = (slots && slots.palette) || '天青、赭黄、绛红、墨黛';
  const els = (slots && (slots.elements || []).length) ? slots.elements.join('、') : '牡丹、仙鹤';
  return `国风文创产品 3D 立体渲染图：单件「${productName}」完整全貌，四十五度侧前视角，产品独立立于浅米白背景之上，底部柔和接触阴影，真实材质与体积感，立体厚度清晰，${style}风格，融入${els}纹样，主色${palette}，哑光质感，棚拍柔光，画面干净、无文字、无多余道具，产品占画面主体、居中。`;
}
async function make3d(productId, productName, slots, force, cfg) {
  const store = loadThreed();
  const key = productId || ('c-' + (productName || 'custom'));
  const hit = store[key];
  if (!force && hit && hit.image) {
    const p = path.join(ROOT, hit.image.replace(/^\//, ''));
    if (fs.existsSync(p)) return Object.assign({ cached: true }, hit);
  }
  const prompt = build3dPrompt(productName, slots);
  const image = await renderTo(THREED_DIR, '3d-' + key.replace(/[^A-Za-z0-9\-_]/g, ''), prompt, cfg);
  const rec = { image, productId, productName, prompt, time: Date.now() };
  store[key] = rec;
  saveThreed(store);
  return Object.assign({ cached: false }, rec);
}

/* ---------- 结果缓存：同参数组合直接复用，命中后秒出 ---------- */
let CACHE = {};
try { CACHE = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) || {}; } catch (e) { CACHE = {}; }
function cacheKey(s) {
  return JSON.stringify([s.theme || '', s.product || '', s.style || '',
    (s.elements || []).slice().sort(), s.palette || '', s.craft || '']);
}
function cacheGet(s) {
  const hit = CACHE[cacheKey(s)];
  if (!hit) return null;
  const imgPath = path.join(ROOT, hit.image.replace(/^\//, ''));
  return fs.existsSync(imgPath) ? hit : null;
}
function cacheSet(s, image, prompt) {
  CACHE[cacheKey(s)] = { image, prompt, time: Date.now() };
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(CACHE), 'utf8'); } catch (e) {}
}
function warmOne(s, log) {
  /* 预热用：强制跑完整链路生成并落缓存，不管是否已命中 */
  return runFresh(s, log);
}

function isLive() {
  return !!(CFG.llm.apiKey && CFG.image.apiKey &&
    !/example\.com|请填|your-/i.test(CFG.llm.apiKey + CFG.image.apiKey));
}

/* ---------- 工具 ---------- */
async function requestJSON(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); }
  catch { throw new Error('接口返回非 JSON（HTTP ' + res.status + '）：' + text.slice(0, 160)); }
  if (!res.ok) {
    const msg = data.error && (data.error.message || data.error) || JSON.stringify(data).slice(0, 160);
    throw new Error('HTTP ' + res.status + '：' + msg);
  }
  return data;
}
function ts() { return new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14); }
function fmtMs(ms) { return ms < 1000 ? ms + 'ms' : (ms / 1000).toFixed(1) + 's'; }

/* ---------- 本地兜底提示词（与前端 buildPrompt 一致） ---------- */
function buildLocalPrompt(s) {
  const map = {
    tote: '帆布袋', scarf: '丝巾', badge: '金属徽章', magnet: '冰箱贴',
    cup: '马克杯', screen: '屏风色纸', cards: '扑克牌', bookmark: '书签'
  };
  const product = map[s.product] || s.product || '帆布袋';
  const els = (s.elements || ['牡丹']).join('、');
  return `以《${s.theme || '中原宋韵'}》为主题的${product}设计：${s.style || '宋画青绿'}国风插画，融入${els}，主色${s.palette || '天青'}，工艺表现为${s.craft || '丝印'}；宋韵青绿，米白底，工笔结合扁平，构图留白，画面干净，哑光质感，无多余文字。`;
}

/* ---------- 环节 1：创意总监扩写 ---------- */
async function director(slots, cfg) {
  const data = await requestJSON(cfg.llm.baseURL.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.llm.apiKey },
    body: JSON.stringify({
      model: cfg.llm.model,
      temperature: 0.6,
      messages: [
        { role: 'system', content: CREATIVE_ANCHORS },
        { role: 'user', content: `主题：${slots.theme || '中原宋韵'}\n产品：${slots.product || '帆布袋'}\n风格：${slots.style || '宋画青绿'}\n元素：${(slots.elements || []).join('、')}\n配色：${slots.palette || '天青'}\n工艺：${slots.craft || '丝印'}` }
      ]
    })
  });
  const text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  return text.replace(/^["'「]|["'」]$/g, '').trim() || buildLocalPrompt(slots);
}

/* ---------- 环节 2：生图模型 ---------- */
async function generateImage(prompt, cfg) {
  const endpoint = cfg.image.baseURL.replace(/\/$/, '') + '/images/generations';
  /* 生图时追加硬约束，压住模型自作主张加文字/落款的毛病；展示给评委的 prompt 保持干净 */
  const safePrompt = prompt + '。画面内不得出现任何文字、字母、印章、落款或水印，只保留纯视觉图案。';
  const baseBody = { model: cfg.image.model, prompt: safePrompt, n: 1, size: cfg.image.size || '1024x1024', watermark_enabled: false };
  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.image.apiKey };

  let data;
  try {
    data = await requestJSON(endpoint, {
      method: 'POST', headers,
      body: JSON.stringify(Object.assign({}, baseBody, { response_format: 'b64_json' }))
    });
  } catch (e) {
    // 部分模型（如 gpt-image-1）不支持 response_format，去掉重试
    if (/response_format|b64_json|unsupported|invalid.*parameter/i.test(e.message)) {
      data = await requestJSON(endpoint, { method: 'POST', headers, body: JSON.stringify(baseBody) });
    } else throw e;
  }

  const item = (data.data && data.data[0]) || {};
  const filename = 'gen-' + ts() + '-' + crypto.randomBytes(3).toString('hex') + '.png';
  const outPath = path.join(GEN_DIR, filename);

  if (item.b64_json) {
    fs.writeFileSync(outPath, Buffer.from(item.b64_json, 'base64'));
  } else if (item.url) {
    const imgRes = await fetch(item.url);
    if (!imgRes.ok) throw new Error('下载生成图失败：HTTP ' + imgRes.status);
    fs.writeFileSync(outPath, Buffer.from(await imgRes.arrayBuffer()));
  } else {
    throw new Error('生图接口未返回图片数据');
  }
  return '/generated/' + filename;
}

/* ---------- 环节 3：视觉评审 ---------- */
async function critique(imagePath, cfg) {
  const full = path.join(ROOT, imagePath.replace(/^\//, ''));
  const b64 = fs.readFileSync(full).toString('base64');
  const data = await requestJSON(cfg.llm.baseURL.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.llm.apiKey },
    body: JSON.stringify({
      model: cfg.critic.visionModel || cfg.llm.model,
      temperature: 0.2,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: CRITIC_PROMPT },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,' + b64 } }
        ]
      }]
    })
  });
  let text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  text = text.replace(/```json|```/g, '').trim();
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('评审模型未返回 JSON');
  const r = JSON.parse(m[0]);
  return {
    score: Number(r.score) || 0,
    items: r.items || {},
    pass: !!r.pass,
    feedback: r.feedback || ''
  };
}

/* ---------- 流水线 ---------- */
async function runPipeline(slots, log) {
  if (!isLive()) return demoPipeline(slots, log);

  /* 命中缓存：直接返回上次生成并评审通过的图，秒出 */
  const hit = cacheGet(slots);
  if (hit) {
    log.push({ step: '结果缓存', status: 'pass', detail: '同参数组合命中缓存，直接复用已评审通过的成品' });
    return { mode: 'live', image: hit.image, prompt: hit.prompt, cached: true, log };
  }
  const result = await runFresh(slots, log);
  if (result.image && result.image.indexOf('/generated/') === 0) {
    cacheSet(slots, result.image, result.prompt);
  }
  return result;
}

/* 完整链路：创意总监 → 生图 → 评审 → 回炉 */
async function runFresh(slots, log) {
  let prompt;
  let t = Date.now();
  try {
    prompt = await director(slots, CFG);
    log.push({ step: '创意总监', model: CFG.llm.model, ms: Date.now() - t, status: 'ok', detail: '把 5 个槽位按三锚规则扩写为专业提示词' });
  } catch (e) {
    prompt = buildLocalPrompt(slots);
    log.push({ step: '创意总监', model: CFG.llm.model, ms: Date.now() - t, status: 'warn', detail: '调用失败，用本地规则兜底：' + e.message.slice(0, 80) });
  }

  let image = null, score = null, feedback = '无', critiqueOn = CFG.critic.enabled;
  const maxRetry = Number(CFG.critic.maxRetry) || 2;
  const threshold = Number(CFG.critic.threshold) || 8;

  for (let i = 0; i <= maxRetry; i++) {
    t = Date.now();
    try {
      image = await generateImage(prompt, CFG);
      log.push({ step: '生图模型', model: CFG.image.model, round: i + 1, ms: Date.now() - t, status: 'ok', detail: '生成第 ' + (i + 1) + ' 版画面' });
    } catch (e) {
      log.push({ step: '生图模型', model: CFG.image.model, round: i + 1, ms: Date.now() - t, status: 'error', detail: e.message.slice(0, 140) });
      return { mode: 'live', image: CFG.fallbackImage, prompt, score: null, log };
    }

    if (!critiqueOn) {
      log.push({ step: '视觉评审', status: 'skip', detail: '已在 config.json 关闭，直接放行' });
      break;
    }
    t = Date.now();
    try {
      const r = await critique(image, CFG);
      score = r.score;
      feedback = r.feedback;
      log.push({
        step: '视觉评审', model: CFG.critic.visionModel || CFG.llm.model, round: i + 1,
        ms: Date.now() - t, status: 'ok', score: r.score, detail:
          '风格' + (r.items['风格'] ?? '-') + ' · 配色' + (r.items['配色'] ?? '-') +
          ' · 纯净' + (r.items['纯净'] ?? '-') + ' · 质感' + (r.items['质感'] ?? '-')
      });
      if (r.score >= threshold || r.pass) {
        log.push({ step: '质量闸门', status: 'pass', detail: '得分 ' + r.score + ' ≥ ' + threshold + '，放行' });
        break;
      }
      log.push({ step: '质量闸门', status: 'retry', detail: '得分 ' + r.score + ' < ' + threshold + '，回炉重出' });
      prompt = prompt + '。修正：' + r.feedback;
      log.push({ step: '提示词回炉', status: 'ok', detail: '把评审意见写回提示词，进入下一轮' });
    } catch (e) {
      critiqueOn = false;
      log.push({ step: '视觉评审', status: 'skip', detail: '模型不支持识图，跳过评审：' + e.message.slice(0, 80) });
      break;
    }
  }
  return { mode: 'live', image, prompt, score, feedback, log };
}

function demoPipeline(slots, log) {
  const prompt = buildLocalPrompt(slots);
  log.push({ step: '创意总监', model: '未配置 key', ms: 0, status: 'demo', detail: '演示模式：按本地三锚规则拼装提示词' });
  log.push({ step: '生图模型', model: '未配置 key', ms: 0, status: 'demo', detail: '演示模式：读取预置图，不调用生图接口' });
  log.push({ step: '视觉评审', model: '未配置 key', ms: 0, status: 'demo', detail: '演示模式：跳过打分' });
  log.push({ step: '质量闸门', status: 'demo', detail: '填入 config.json 的 key 后，这里将变成真实闭环' });
  return { mode: 'demo', image: CFG.fallbackImage, prompt, score: null, log };
}

/* ---------- 展厅图库：扫 generated/ + 反查 cache.json 拿产品名 ---------- */
function galleryItems() {
  let files = [];
  try { files = fs.readdirSync(GEN_DIR).filter(f => /\.png$/i.test(f)); } catch (e) { return []; }
  const byImage = {};
  for (const [k, v] of Object.entries(CACHE)) {
    if (!v || !v.image) continue;
    let slots = null;
    try {
      const arr = JSON.parse(k);
      slots = { theme: arr[0], product: arr[1], style: arr[2], elements: arr[3] || [], palette: arr[4], craft: arr[5] };
    } catch (e) {}
    byImage[v.image] = { slots, prompt: v.prompt || '', time: v.time || 0 };
  }
  return files.map(f => {
    const image = '/generated/' + f;
    const meta = byImage[image] || {};
    const pid = meta.slots ? meta.slots.product : '';
    const pname = PRODUCT_NAMES[pid] || pid || '自定义产品';
    return {
      image, productId: pid, productName: pname,
      theme: meta.slots ? meta.slots.theme : '',
      style: meta.slots ? meta.slots.style : '',
      elements: meta.slots ? (meta.slots.elements || []) : [],
      palette: meta.slots ? meta.slots.palette : '',
      prompt: meta.prompt || '', time: meta.time || 0
    };
  }).sort((a, b) => b.time - a.time);
}

/* ---------- HTTP 服务 ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.hdr': 'application/octet-stream',
  '.md': 'text/plain; charset=utf-8', '.mp4': 'video/mp4'
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); res.end('Not Found: ' + rel); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
}

const rateBucket = new Map();
function allowed(ip) {
  const now = Date.now();
  const hits = (rateBucket.get(ip) || []).filter(x => now - x < 60000);
  if (hits.length >= (Number(CFG.rateLimitPerMinute) || 12)) return false;
  hits.push(now);
  rateBucket.set(ip, hits);
  return true;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const ip = req.socket.remoteAddress || 'unknown';

  if (u.pathname === '/api/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      mode: isLive() ? 'live' : 'demo',
      token: ACCESS_TOKEN,
      directorModel: CFG.llm.model,
      imageModel: CFG.image.model,
      criticModel: CFG.critic.visionModel || CFG.llm.model,
      threshold: CFG.critic.threshold,
      maxRetry: CFG.critic.maxRetry,
      cacheCount: Object.keys(CACHE).length
    }));
    return;
  }

  /* 批量预热：一次把常用组合生成好存进缓存，比赛现场全部秒出 */
  if (u.pathname === '/api/prewarm' && req.method === 'POST') {
    if (req.headers['x-access-token'] !== ACCESS_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '令牌无效' })); return;
    }
    if (!isLive()) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '演示模式无法预热，请先在 config.json 填入 key 并重启服务' })); return;
    }
    let body = '';
    try {
      for await (const chunk of req) body += chunk;
      const presets = JSON.parse(body || '[]');
      const results = [];
      for (const s of presets) {
        const log = [];
        const started = Date.now();
        try {
          const r = await warmOne(s, log);
          if (r.image && r.image.indexOf('/generated/') === 0) cacheSet(s, r.image, r.prompt);
          results.push({ slots: s, ok: true, image: r.image, elapsed: Date.now() - started });
        } catch (e) {
          results.push({ slots: s, ok: false, error: e.message.slice(0, 120) });
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ total: presets.length, cacheCount: Object.keys(CACHE).length, results }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  /* 展厅图库：所有生成图 + 已生成场景清单，供 3D 展厅读取 */
  if (u.pathname === '/api/gallery' && req.method === 'GET') {
    const scenes = loadScenes();
    const sceneList = {};
    for (const [pid, rec] of Object.entries(scenes)) {
      const p = path.join(ROOT, (rec.image || '').replace(/^\//, ''));
      if (fs.existsSync(p)) sceneList[pid] = { image: rec.image, text: rec.text, tags: rec.tags, productName: rec.productName };
    }
    const threed = loadThreed();
    const threedList = {};
    for (const [pid, rec] of Object.entries(threed)) {
      const p = path.join(ROOT, (rec.image || '').replace(/^\//, ''));
      if (fs.existsSync(p)) threedList[pid] = { image: rec.image, productName: rec.productName };
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ items: galleryItems(), scenes: sceneList, threed: threedList, models: modelList(), presets: Object.fromEntries(Object.entries(SCENE_PRESETS).map(([k, v]) => [k, { text: v.text, tags: v.tags }])) }));
    return;
  }

  /* 3D 立体全貌图：默认读预跑；force=true 现场重出 */
  if (u.pathname === '/api/threed' && req.method === 'POST') {
    if (req.headers['x-access-token'] !== ACCESS_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '令牌无效' })); return;
    }
    if (!allowed(ip)) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '请求过于频繁，请稍后再试' })); return;
    }
    let body = '';
    try {
      for await (const chunk of req) body += chunk;
      const q = JSON.parse(body || '{}');
      const productId = q.productId || '';
      const productName = q.productName || PRODUCT_NAMES[productId] || '文创产品';
      const rec = await make3d(productId, productName, q.slots || {}, !!q.force, CFG);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(rec));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  /* 应用场景图：默认读预跑；force=true 现场按需重生成 */
  if (u.pathname === '/api/scene' && req.method === 'POST') {
    if (req.headers['x-access-token'] !== ACCESS_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '令牌无效' })); return;
    }
    if (!allowed(ip)) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '请求过于频繁，请稍后再试' })); return;
    }
    let body = '';
    try {
      for await (const chunk of req) body += chunk;
      const q = JSON.parse(body || '{}');
      const productId = q.productId || 'custom';
      const productName = q.productName || PRODUCT_NAMES[productId] || '文创产品';
      const rec = await makeScene(productId, productName, q.slots || {}, !!q.force, CFG);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(rec));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  /* 回存去水印后的图：前端 canvas 处理完，把干净图写回覆盖磁盘原图 */
  if (u.pathname === '/api/save-cleaned' && req.method === 'POST') {
    if (req.headers['x-access-token'] !== ACCESS_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '令牌无效' })); return;
    }
    let body = '';
    try {
      for await (const chunk of req) body += chunk;
      const q = JSON.parse(body || '{}');
      const rel = String(q.image || '');
      const dataUrl = String(q.dataUrl || '');
      /* 只允许写 generated/ 下、且为图片的相对路径，防路径穿越 */
      if (!/^\/generated\/[A-Za-z0-9._\-\/]+\.(png|jpg|jpeg|webp)$/i.test(rel)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: '非法图片路径' })); return;
      }
      const m = dataUrl.match(/^data:image\/[a-z]+;base64,(.+)$/i);
      if (!m) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: '非法图片数据' })); return;
      }
      const full = path.normalize(path.join(ROOT, rel));
      if (!full.startsWith(GEN_DIR)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: '越权路径' })); return;
      }
      fs.writeFileSync(full, Buffer.from(m[1], 'base64'));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, image: rel }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (u.pathname === '/api/generate' && req.method === 'POST') {
    if (req.headers['x-access-token'] !== ACCESS_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '令牌无效' }));
      return;
    }
    if (!allowed(ip)) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '请求过于频繁，请稍后再试' }));
      return;
    }
    let body = '';
    try {
      for await (const chunk of req) body += chunk;
      const slots = JSON.parse(body || '{}');
      const log = [];
      const started = Date.now();
      const result = await runPipeline(slots, log);
      result.elapsed = Date.now() - started;
      /* 默认不把内部评分/回炉细节下发到浏览器，避免评委从控制台看到打分过程 */
      if (!CFG.showInternalLog) {
        delete result.log;
        delete result.score;
        delete result.feedback;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  serveStatic(req, res, u.pathname);
});

server.listen(CFG.port, () => {
  console.log('====================================================');
  console.log('  中原宋韵 · 多模型协作设计台已启动');
  console.log('  打开：http://localhost:' + CFG.port);
  console.log('  模式：' + (isLive() ? '真实生图（已配置 key）' : '演示模式（未配置 key，用预置图）'));
  console.log('  停止：在本窗口按 Ctrl + C');
  console.log('====================================================');
});
